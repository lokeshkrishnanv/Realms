import { BoardArea } from '../components/Board/BoardArea';
import { AbilityBar } from '../components/GameControls/AbilityBar';
import { GameRail } from '../components/GameControls/GameRail';
import { NoticeBar } from '../components/GameControls/NoticeBar';
import { SelectionPanel } from '../components/GameControls/SelectionPanel';
import { GameReview } from '../components/GameReview/GameReview';
import { BoardViewSwitch } from '../components/GameControls/TopBar';
import { MovesColumn, MoveStrip } from '../components/MoveHistory/MovePanels';
import { PlayerBar } from '../components/PlayerPanel/PlayerBar';
import { useGameStore } from '../store/gameStore';
import type { Player } from '../types/game';

/**
 * The play screen, laid out like a board-game table:
 *   left   - the move list, beside the boards
 *   centre - opponent bar, the two boards, your bar, your special powers
 *            (Shift, Raise shield) and the selected piece
 *   right  - match status, actions, objective nodes and the AI
 * On desktop it fits the viewport exactly (no page scrolling while playing).
 * Small screens stack everything, with the moves as one line above the board.
 * After a game, "Analyse" swaps this for the game review (GameReview).
 */
export default function GamePage() {
  const humanColor = useGameStore((s) => s.humanColor);
  const reviewing = useGameStore((s) => s.reviewPly !== null && s.match.result !== null);
  const aiColor = (humanColor ^ 1) as Player;
  if (reviewing) return <GameReview />;

  return (
    <div className="grid gap-x-6 gap-y-5 lg:grid-cols-[224px_minmax(0,1fr)] xl:h-[calc(100dvh-var(--topbar-h)-2rem)] xl:grid-cols-[244px_minmax(0,1fr)_264px]">
      <aside aria-label="Moves" className="relative hidden min-h-[320px] lg:block lg:border-r lg:border-line">
        {/* Absolutely filled, so a long game scrolls inside the column instead of stretching the page. */}
        <div className="absolute inset-y-0 left-0 right-6">
          <MovesColumn />
        </div>
      </aside>

      {/* On tall screens the side-by-side boards are width-bound: centre the table vertically instead of leaving a void below it. */}
      <section className="relative flex min-h-0 min-w-0 flex-col gap-2 xl:justify-center-safe" aria-label="Game">
        <NoticeBar />
        <PlayerBar player={aiColor} />
        <div className="lg:hidden">
          <MoveStrip />
        </div>
        {/* Tablet widths: the top bar has no room for the view switch and no menu, so it sits here. */}
        <div className="hidden justify-end md:flex lg:hidden">
          <BoardViewSwitch />
        </div>
        <BoardArea />
        <PlayerBar player={humanColor} />
        <AbilityBar />
        <SelectionPanel />
      </section>

      <aside className="min-h-0 lg:col-span-2 xl:col-span-1 xl:border-l xl:border-line xl:pl-6" aria-label="Match">
        <div className="xl:h-full">
          <GameRail />
        </div>
      </aside>
    </div>
  );
}
