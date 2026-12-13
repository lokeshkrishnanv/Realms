import { Ability, BASE_PIECE_VALUES, DIFFICULTY_LABELS, PIECE_NAMES, PLAYER_NAMES, PieceType, type Player } from '../../types/game';
import { useGameView, type ReserveEntry } from '../../hooks/useGame';
import { useGameStore } from '../../store/gameStore';
import { NodeMark } from '../Board/BoardShell';
import { PieceToken } from '../Piece/PieceToken';
import { Spinner, Tooltip } from '../ui';
import { PlayerClock } from './PlayerClock';
import { BoardTags, boardsText } from './ReserveBoards';

/**
 * A player's bar (above the boards for the opponent, below for you): identity,
 * whose turn it is, their clock in a timed game, captured material (under recruitment: the reserve, by type
 * and count; yours can be clicked to recruit), nodes held, shield charge and alerts.
 */
export function PlayerBar({ player }: { player: Player }) {
  const pos = useGameStore((s) => s.match.position);
  const result = useGameStore((s) => s.match.result);
  const humanColor = useGameStore((s) => s.humanColor);
  const difficulty = useGameStore((s) => s.difficulty);
  const thinking = useGameStore((s) => s.ai.thinking);
  const startRecruit = useGameStore((s) => s.startRecruit);
  const recruitType = useGameStore((s) => s.recruitType);
  const view = useGameView();
  const isHuman = player === humanColor;
  const active = !view.isOver && view.turn === player;
  const opponent = (player ^ 1) as Player;
  // Pieces this player has captured = pieces the opponent lost.
  const captured = view.lost[opponent];
  const capturedValue = captured.reduce((s, p) => s + BASE_PIECE_VALUES[p.type], 0);
  const lostValue = view.lost[player].reduce((s, p) => s + BASE_PIECE_VALUES[p.type], 0);
  const lead = capturedValue - lostValue;
  const nodes = view.owners.filter((o) => o === player).length;
  const { total, need } = view.nodes;
  // "all 4 nodes" (Standard) or "3 of the 4 nodes" (any three).
  const goal = need === total ? `all ${total} nodes` : `${need} of the ${total} nodes`;
  const wardenAlive = pos.findPiece(player, PieceType.Warden) >= 0;
  const shieldActive = view.activeShield?.owner === player;
  const shieldWait = pos.abilityWait(player, Ability.Shield);
  const shieldText = shieldActive
    ? 'Shield raised'
    : pos.shieldAvail[player] && wardenAlive && shieldWait > 0
      ? `Shield in ${shieldWait}`
    : pos.shieldAvail[player] && wardenAlive
      ? 'Shield ready'
      : pos.shieldAvail[player]
        ? pos.initialSetup.pieces.filter((p) => p.owner === player && p.type === PieceType.Warden).length > 1
          ? 'Wardens lost'
          : 'Warden lost'
        : 'Shield spent';
  const threat = view.threats[player] && !active && !view.isOver;

  let status: string;
  if (view.isOver) status = result?.winner === player ? 'Won' : '';
  else if (active) status = isHuman ? 'Your move' : thinking ? 'Thinking' : 'To move';
  else status = '';

  return (
    <div
      className={`relative flex min-h-[52px] items-center gap-3 rounded-[6px] border px-3 py-2 transition-colors duration-200 ${
        active ? 'border-line-strong bg-elev' : 'border-transparent'
      }`}
      aria-label={`${isHuman ? 'You' : 'AI'}, ${PLAYER_NAMES[player]}`}
    >
      {active && <span className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-accent" aria-hidden />}
      <div className="h-10 w-10 shrink-0">
        <PieceToken type={PieceType.Core} owner={player} size="40px" />
      </div>
      <div className="min-w-0">
        <div className="flex items-baseline gap-2">
          <span className="display truncate text-[17px] font-medium leading-tight text-fg">
            {isHuman ? 'You' : `${DIFFICULTY_LABELS[difficulty]} AI`}
          </span>
          <span className={`text-xs font-medium ${player === 0 ? 'text-team-blue' : 'text-team-purple'}`}>{PLAYER_NAMES[player]}</span>
        </div>
        <div className="flex h-[18px] items-center gap-1.5 text-xs text-fg-3" aria-live="polite">
          {active && !isHuman && thinking && <Spinner className="h-3 w-3 text-fg-2" />}
          {status && <span className={active ? 'text-fg-2' : ''}>{status}</span>}
          {!status && !view.isOver && <span>Waiting</span>}
        </div>
      </div>

      <div className="ml-auto flex min-w-0 items-center gap-4">
        {view.recruitment ? (
          <ReserveStrip
            reserve={view.reserves[player]}
            capturedFrom={opponent}
            mine={isHuman}
            canRecruit={isHuman && view.isHumanTurn}
            chosen={isHuman ? recruitType : null}
            onPick={(t) => startRecruit(t)}
          />
        ) : (
        <div className="hidden min-w-0 items-center gap-0.5 sm:flex" aria-label={`Captured by ${isHuman ? 'you' : 'the AI'}`}>
          {captured.length === 0 ? (
            <span className="text-xs text-fg-3">No captures</span>
          ) : (
            captured.map((p, i) => (
              <span key={`${p.id}-${i}`} className="-ml-1 first:ml-0">
                <PieceToken type={p.type} owner={p.owner} size="22px" shadow={false} />
              </span>
            ))
          )}
          {lead > 0 && <span className="num ml-1.5 text-xs text-fg-2">+{lead}</span>}
        </div>
        )}
        <Tooltip content={`Objective nodes occupied right now. Occupying ${goal} at once wins.`}>
          <span className="num inline-flex items-center gap-1 text-sm text-fg-2" tabIndex={0}>
            <NodeMark />
            {nodes}/{total}
            {need < total && <span className="ml-0.5 font-sans text-xs text-fg-3">need {need}</span>}
          </span>
        </Tooltip>
        <Tooltip
          content={
            pos.abilityCooldown
              ? `A Warden can raise a one-turn shield once every ${pos.abilityCooldown} moves${shieldWait > 0 ? `: ready again after ${shieldWait} more move${shieldWait === 1 ? '' : 's'}` : ''}`
              : 'The Warden can raise a one-turn shield once per match'
          }
        >
          <span
            tabIndex={0}
            className={`hidden text-xs md:inline ${shieldActive ? 'text-accent' : pos.shieldAvail[player] && wardenAlive ? 'text-fg-2' : 'text-fg-3'}`}
          >
            {shieldText}
          </span>
        </Tooltip>
        <PlayerClock player={player} />
      </div>

      {threat && (
        <div className="absolute inset-x-3 -bottom-2.5 z-10 translate-y-full rounded-[5px] border border-bad/40 bg-elev px-2.5 py-1.5 text-xs text-bad shadow-[var(--shadow-2)]" role="alert">
          {view.holdMode
            ? isHuman
              ? `You hold ${goal}. If the AI cannot break it on its reply, you win.`
              : `The AI holds ${goal}. Capture one of those pieces now or lose.`
            : isHuman
              ? `You threaten to occupy ${goal} next move.`
              : `The AI threatens to occupy ${goal} next move. Stop it.`}
        </div>
      )}
    </div>
  );
}

/**
 * A player's reserve under recruitment: each captured piece type with its count,
 * drawn in the colours it was captured in. On your turn your own entries are
 * buttons that start recruiting that piece.
 */
function ReserveStrip({
  reserve,
  capturedFrom,
  mine,
  canRecruit,
  chosen,
  onPick,
}: {
  reserve: ReserveEntry[];
  capturedFrom: Player;
  mine: boolean;
  canRecruit: boolean;
  chosen: PieceType | null;
  onPick: (type: PieceType) => void;
}) {
  const label = mine ? 'Your reserve' : "The AI's reserve";
  const sameBoard = reserve.some((e) => e.sameBoard);
  const where = sameBoard ? ' of the board where it was captured (Su Surface, Sh Shadow)' : '';
  const help = mine
    ? `Enemy pieces you captured. On your turn, recruit one (R) to deploy it on your first two ranks${where}; it joins your army.`
    : `Pieces the AI captured from you. It can spend a turn to deploy one on its first two ranks${where}.`;
  return (
    <div className="hidden min-w-0 items-center gap-1 sm:flex" role="group" aria-label={label}>
      <Tooltip content={help}>
        <span tabIndex={0} className="eyebrow mr-0.5 text-[10px] text-fg-3">
          Reserve
        </span>
      </Tooltip>
      {reserve.length === 0 ? (
        <span className="text-xs text-fg-3">empty</span>
      ) : (
        reserve.map((e) => {
          const content = (
            <>
              <PieceToken type={e.type} owner={capturedFrom} size="22px" />
              {e.count > 1 && <span className="num text-[11px] text-fg-2">×{e.count}</span>}
              <BoardTags entry={e} />
            </>
          );
          const text = `${e.count} ${PIECE_NAMES[e.type]}${e.count === 1 ? '' : 's'}${boardsText(e)}`;
          return canRecruit ? (
            <button
              key={e.type}
              type="button"
              aria-label={`Recruit a ${PIECE_NAMES[e.type]} (${text} in reserve)`}
              title={`Recruit a ${PIECE_NAMES[e.type]}`}
              onClick={() => onPick(e.type)}
              className={`flex items-center rounded-[4px] px-0.5 transition-colors duration-150 ${
                chosen === e.type ? 'bg-accent-soft ring-1 ring-accent/70' : 'hover:bg-fg/[0.06]'
              }`}
            >
              {content}
            </button>
          ) : (
            <span key={e.type} className="flex items-center px-0.5" aria-label={text} role="img">
              {content}
            </span>
          );
        })
      )}
    </div>
  );
}
