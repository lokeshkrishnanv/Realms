import { squareLabel } from '../../engine/board';
import { PIECE_NAMES, PLAYER_NAMES, type Player } from '../../types/game';
import { useGameView } from '../../hooks/useGame';
import { useGameStore } from '../../store/gameStore';
import { NodeMark } from '../Board/BoardShell';
import { PieceToken } from '../Piece/PieceToken';

/** Who occupies each objective node, and for how long; and how many nodes win. */
export function ObjectivePanel() {
  const match = useGameStore((s) => s.match);
  const view = useGameView();
  const pos = match.position;
  const objectives = Array.from(pos.objectives);
  const { total, need } = view.nodes;
  const goal = need === total ? `all ${total} nodes` : `any ${need} of the ${total} nodes`;
  const held: [number, number] = [0, 0];
  for (const o of view.owners) if (o !== -1) held[o]++;

  const streak = objectives.map((_, i) => {
    const owner = view.owners[i];
    if (owner === -1) return 0;
    let n = 0;
    for (let r = match.records.length - 1; r >= 0; r--) {
      if (match.records[r].objectivesAfter[i] !== owner) break;
      n++;
    }
    return n;
  });

  return (
    <div>
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-[5px] border border-line bg-line">
        {([0, 1] as Player[]).map((p) => (
          <div key={p} className="bg-elev px-3 py-2">
            <div className="eyebrow">
              {PLAYER_NAMES[p]} {p === view.humanColor ? '(you)' : '(AI)'}
            </div>
            <div className={`num mt-0.5 text-xl ${p === 0 ? 'text-team-blue' : 'text-team-purple'}`}>
              {held[p]}
              <span className="text-sm text-fg-3"> / {total}</span>
              {need < total && <span className="ml-1.5 font-sans text-xs text-fg-3">need {need}</span>}
            </div>
          </div>
        ))}
      </div>

      <ul className="mt-3 divide-y divide-line">
        {objectives.map((sq, i) => {
          const owner = view.owners[i];
          const occ = pos.board[sq];
          return (
            <li key={sq} className="flex items-center gap-3 py-2.5">
              <div className="grid h-8 w-8 shrink-0 place-items-center">
                {occ >= 0 ? (
                  <PieceToken type={pos.pType[occ] as 0} owner={pos.pOwner[occ] as Player} size="32px" />
                ) : (
                  <NodeMark className="!h-3.5 !w-3.5" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm text-fg">{squareLabel(sq)}</div>
                <div className="text-xs text-fg-3">
                  {owner === -1
                    ? 'Unoccupied'
                    : `${PLAYER_NAMES[owner]} ${PIECE_NAMES[pos.pType[occ]]}, held ${streak[i]} half-move${streak[i] === 1 ? '' : 's'}`}
                </div>
              </div>
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${owner === 0 ? 'bg-team-blue' : owner === 1 ? 'bg-team-purple' : 'bg-line-strong'}`}
                aria-hidden
              />
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-xs leading-relaxed text-fg-3">
        {view.holdMode
          ? `Only occupation counts. Occupy ${goal} and keep them through your opponent's reply to win.`
          : `Only occupation counts. Occupy ${goal} at the same moment to win.`}
        {pos.elimination && ' Capturing every enemy piece also wins.'}
      </p>
    </div>
  );
}
