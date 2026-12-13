import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { markReady } from '../../app/readiness';
import { dimOf } from '../../engine/board';
import { useGameView } from '../../hooks/useGame';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { hasWebGL } from '../../hooks/useWebGL';
import { Segmented } from '../ui';
import { useGameStore } from '../../store/gameStore';
import { recordSquares } from '../../store/powers';
import { DIMENSION_NAMES, MoveKind, PIECE_NAMES, type Dimension } from '../../types/game';
import { Board } from './Board';
import { BoardShell } from './BoardShell';
import { MiniBoard } from './MiniBoard';

const Board3D = lazy(() => import('../Board3D/Board3D'));

/** Placeholder with exactly the board's footprint while the 3D renderer loads. */
export function BoardSkeleton() {
  return (
    <div className="relative aspect-square w-full" aria-hidden>
      <div className="skeleton absolute inset-[3%]" />
    </div>
  );
}

function OneBoard({ dimension }: { dimension: Dimension }) {
  const renderer = useGameStore((s) => s.settings.boardRenderer);
  const use3D = renderer === '3d' && hasWebGL();
  const onReady = useCallback(() => markReady('board'), []);
  return (
    <BoardShell dimension={dimension}>
      {use3D ? (
        <Suspense fallback={<BoardSkeleton />}>
          <Board3D dimension={dimension} onReady={onReady} />
        </Suspense>
      ) : (
        <Board2D dimension={dimension} />
      )}
    </BoardShell>
  );
}

function Board2D({ dimension }: { dimension: Dimension }) {
  // The flat board is ready as soon as it mounts.
  useEffect(() => markReady('board'), []);
  return <Board dimension={dimension} />;
}

/**
 * Vertical space taken by everything on the play screen except the boards
 * themselves: page padding (32), both player bars (2 x 58), the board headers
 * (28), the special power buttons (65 with two-line details), the selection
 * panel (53 with two lines of description), the gaps between them (4 x 8) and
 * 2px to spare.
 */
const RESERVED = 'var(--topbar-h) + 328px';

/**
 * The centre of the play screen: both boards side by side, or one board with a
 * preview of the other dimension. Boards are sized from the available height
 * as well as the width, so the play screen never needs to scroll on desktop.
 */
export function BoardArea() {
  const boardView = useGameStore((s) => s.boardView);
  const setBoardView = useGameStore((s) => s.setBoardView);
  const position = useGameStore((s) => s.match.position);
  const flipped = useGameStore((s) => s.settings.orientToPlayer && s.humanColor === 1);
  const renderer = useGameStore((s) => s.settings.boardRenderer);
  const camera = useGameStore((s) => s.settings.camera3d);
  const view = useGameView();
  const phone = useMediaQuery('(max-width: 767px)');
  const [phoneDim, setPhoneDim] = useState<Dimension>(0);
  const aspect = renderer === '3d' && hasWebGL() && camera === 'angled' ? 4 / 3 : 1;

  if (boardView === 'both' && phone) {
    // Phones show one board at a time with a quick switch, instead of a long scroll.
    return (
      <div className="space-y-2">
        <Segmented<string>
          ariaLabel="Board"
          size="sm"
          // Phones only: 36px touch targets.
          className="[&>button]:h-9"
          value={String(phoneDim)}
          onChange={(v) => setPhoneDim(Number(v) as Dimension)}
          options={[
            { value: '0', label: 'Surface' },
            { value: '1', label: 'Shadow' },
          ]}
        />
        <OneBoard dimension={phoneDim} />
      </div>
    );
  }

  if (boardView === 'both') {
    return (
      <div className="mx-auto grid w-full gap-x-6 gap-y-5 md:grid-cols-2" style={{ maxWidth: `calc((100dvh - (${RESERVED})) * ${2 * aspect} + 24px)` }}>
        <OneBoard dimension={0} />
        <OneBoard dimension={1} />
      </div>
    );
  }

  const dim: Dimension = boardView === 'surface' ? 0 : 1;
  const other: Dimension = dim === 0 ? 1 : 0;
  const rec = view.lastRecord;
  const lastOnOther = rec !== null && rec.kind !== MoveKind.Pass && (dimOf(rec.to) === other || dimOf(rec.from) === other);
  const shiftToOther = view.selection?.shiftTarget != null && dimOf(view.selection.shiftTarget) === other;
  const shifting = view.selection ? PIECE_NAMES[view.selection.piece.type] : '';
  const switchTo = () => setBoardView(other === 0 ? 'surface' : 'shadow');

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_180px]">
      <div className="mx-auto w-full" style={{ maxWidth: `calc((100dvh - (${RESERVED})) * ${aspect})` }}>
        <OneBoard dimension={dim} />
      </div>
      <div className="space-y-2">
        <button type="button" onClick={switchTo} className="group block w-full max-w-[220px] text-left lg:max-w-none" title={`Switch to the ${DIMENSION_NAMES[other]} board`}>
          <MiniBoard position={position} dimension={other} flipped={flipped} highlight={lastOnOther && rec ? recordSquares(rec) : []} />
          <span className="mt-1.5 block text-xs text-fg-3 transition-colors group-hover:text-fg">View {DIMENSION_NAMES[other]}</span>
        </button>
        {lastOnOther && (
          <p className="border-l-2 border-accent pl-2 text-xs text-fg-2">
            {rec?.player === view.humanColor ? 'Your last move' : "The AI's last move"} was on the {DIMENSION_NAMES[other]} board.
          </p>
        )}
        {shiftToOther && (
          <p className="border-l-2 border-accent pl-2 text-xs text-fg-2">
            This {shifting} can cross to the {DIMENSION_NAMES[other]} board: use the Shift button below the board.
          </p>
        )}
      </div>
    </div>
  );
}
