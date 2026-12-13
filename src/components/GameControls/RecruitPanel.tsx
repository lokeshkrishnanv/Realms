/**
 * Recruit mode, in the slot under the special powers (where the selected piece
 * is described otherwise): the chosen reserve piece as it will join the
 * player's army, where it may go, the rest of the reserve to choose from, a
 * board switch (deployment squares can be on both boards) and Cancel. The
 * deployment squares themselves are marked on the boards; a click there deploys.
 */
import { X } from 'lucide-react';
import { resolveRecruitment, zoneRanksText } from '../../engine/recruitment';
import { useGameView } from '../../hooks/useGame';
import { useGameStore } from '../../store/gameStore';
import { PIECE_NAMES, PLAYER_NAMES } from '../../types/game';
import { PieceToken } from '../Piece/PieceToken';
import { BoardTags, reserveText } from '../PlayerPanel/ReserveBoards';
import { Button } from '../ui';
import { BoardViewSwitch } from './TopBar';

export function RecruitPanel() {
  const view = useGameView();
  const rules = useGameStore((s) => s.match.position.rules);
  const startRecruit = useGameStore((s) => s.startRecruit);
  const cancel = useGameStore((s) => s.cancelRecruit);
  const recruit = view.recruit;
  if (!recruit) return null;
  const human = view.humanColor;
  const reserve = view.reserves[human];
  const r = resolveRecruitment(rules.recruitment);
  const zone = r ? zoneRanksText(human, r.zoneRanks) : 'your home ranks';
  const name = PIECE_NAMES[recruit.type];
  const entry = reserve.find((e) => e.type === recruit.type);
  // Under the same-board rule a recruit goes back to the board it was captured on.
  const where = !entry?.sameBoard
    ? 'of either board'
    : entry.shadow === 0
      ? 'of the Surface, where it was captured'
      : entry.surface === 0
        ? 'of the Shadow, where it was captured'
        : 'of the board where each was captured (you took one on each)';

  return (
    <section aria-label="Recruit" className="flex min-h-[44px] animate-fade-in flex-wrap items-center gap-x-5 gap-y-2 px-1">
      <div className="flex min-w-0 flex-1 basis-[22rem] items-center gap-3">
        {/* The piece as it will join your army: your colours. */}
        <span className="h-11 w-11 shrink-0 animate-recruit-in" key={recruit.type}>
          <PieceToken type={recruit.type} owner={human} size="100%" />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-medium leading-tight text-fg">
            Recruit a {name}
            <span className="font-normal text-fg-3">
              {'  ·  '}
              {recruit.targets.size} square{recruit.targets.size === 1 ? '' : 's'}
            </span>
          </p>
          <p className="mt-0.5 text-xs leading-snug text-fg-2">
            Click a marked square on {zone} {where}. It joins your army as a {PLAYER_NAMES[human]} {name} and can act
            from your next turn.
          </p>
        </div>
      </div>

      {reserve.length > 1 && (
        <div role="radiogroup" aria-label="Piece to recruit" className="flex items-center gap-1">
          {reserve.map((e) => {
            const chosen = e.type === recruit.type;
            return (
              <button
                key={e.type}
                type="button"
                role="radio"
                aria-checked={chosen}
                aria-label={`${PIECE_NAMES[e.type]}, ${reserveText(e)}`}
                title={`${PIECE_NAMES[e.type]} (${reserveText(e)})`}
                onClick={() => startRecruit(e.type)}
                className={`flex h-9 items-center gap-0.5 rounded-[5px] border px-1.5 transition-colors duration-150 ${
                  chosen ? 'border-accent/70 bg-accent-soft' : 'border-line hover:border-line-strong hover:bg-elev-2'
                }`}
              >
                <PieceToken type={e.type} owner={human} size="26px" />
                {e.count > 1 && <span className="num text-[11px] text-fg-2">×{e.count}</span>}
                <BoardTags entry={e} />
              </button>
            );
          })}
        </div>
      )}

      <div className="ml-auto flex items-center gap-2">
        <BoardViewSwitch />
        <Button size="sm" variant="ghost" icon={X} onClick={cancel} title="Cancel recruiting (Esc)" className="min-h-9 sm:min-h-0">
          Cancel
        </Button>
      </div>
    </section>
  );
}
