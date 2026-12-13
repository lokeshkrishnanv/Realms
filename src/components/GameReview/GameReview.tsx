/**
 * Game review: after a game ends, step through it on the play screen.
 *
 *   left   - every move; click one to see the position after it
 *   centre - the result, both boards at the chosen half-move, and the stepper
 */
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, RotateCcw, X } from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
import { getActiveShield } from '../../engine/abilities';
import { resultSummary, type MatchState, type MoveRecord } from '../../engine/game';
import { Position } from '../../engine/gameState';
import { useGameStore } from '../../store/gameStore';
import { isDecisive, recordSquares } from '../../store/powers';
import { DIMENSION_NAMES, PLAYER_NAMES } from '../../types/game';
import { MiniBoard } from '../Board/MiniBoard';
import { moveLabel } from '../GameAnalysis/format';
import { StepButton } from '../GameAnalysis/PositionViewer';
import { MoveCell } from '../MoveHistory/MoveHistory';
import { Button } from '../ui';
/** Height taken by everything but the boards (page padding, header, captions, stepper, the line under the boards). */
const RESERVED = 'var(--topbar-h) + 280px';

/** The position after `ply` half-moves, rebuilt by replaying the recorded moves through the engine. */
export function positionAt(match: MatchState, ply: number): Position {
  if (ply >= match.records.length) return match.position;
  const pos = Position.fromSetup(match.position.initialSetup);
  for (let i = 0; i < ply; i++) pos.makeMove(match.records[i].move);
  return pos;
}

function ReviewMoves({ records, ply, onSelect }: { records: MoveRecord[]; ply: number; onSelect: (ply: number) => void }) {
  const result = useGameStore((s) => s.match.result);
  const current = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    current.current?.scrollIntoView?.({ block: 'nearest' });
  }, [ply]);

  const rows: [MoveRecord, MoveRecord | undefined][] = [];
  for (let i = 0; i < records.length; i += 2) rows.push([records[i], records[i + 1]]);
  const cell = (rec: MoveRecord | undefined) =>
    rec ? (
      <button
        type="button"
        ref={rec.ply === ply ? current : undefined}
        onClick={() => onSelect(rec.ply)}
        aria-current={rec.ply === ply ? 'step' : undefined}
        aria-label={`Show the position after ${moveLabel(rec.ply, rec.player, records[0].player)} ${rec.notation}`}
        className="min-w-0 rounded-[3px] text-left hover:bg-elev-2"
      >
        <MoveCell rec={rec} latest={rec.ply === ply} decisive={isDecisive(rec, records, result)} />
      </button>
    ) : (
      <span />
    );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="mb-2 flex items-baseline justify-between">
        <h2 className="panel-title">Moves</h2>
        <span className="num text-[11px] text-fg-3">{records.length} half-moves</span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pr-1">
        <button
          type="button"
          ref={ply === 0 ? current : undefined}
          onClick={() => onSelect(0)}
          aria-current={ply === 0 ? 'step' : undefined}
          aria-label="Show the start position"
          className={`mb-px w-full rounded-[3px] px-1.5 py-[3px] text-left text-[13px] text-fg-2 hover:bg-elev-2 ${ply === 0 ? 'bg-accent-soft' : ''}`}
        >
          Start position
        </button>
        <ol className="space-y-px" aria-label="Moves of the game">
          {rows.map((r, i) => (
            <li key={i} className="grid grid-cols-[1.8rem_1fr_1fr] items-center">
              <span className="num text-right text-[12px] text-fg-3">{i + 1}.</span>
              {cell(r[0])}
              {cell(r[1])}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

export function GameReview() {
  const match = useGameStore((s) => s.match);
  const reviewPly = useGameStore((s) => s.reviewPly);
  const setReviewPly = useGameStore((s) => s.setReviewPly);
  const endReview = useGameStore((s) => s.endReview);
  const openDialog = useGameStore((s) => s.openDialog);
  const humanColor = useGameStore((s) => s.humanColor);
  const flipped = useGameStore((s) => s.settings.orientToPlayer && s.humanColor === 1);

  const n = match.records.length;
  const ply = Math.min(reviewPly ?? 0, n);
  const result = match.result!;
  const position = useMemo(() => positionAt(match, ply), [match, ply]);
  const rec = ply > 0 ? match.records[ply - 1] : null;
  const highlight = rec ? recordSquares(rec) : [];
  const shield = getActiveShield(position);
  const firstPlayer = match.records[0]?.player ?? match.position.initialSetup.turn ?? match.rules.firstPlayer;

  const won = result.winner === humanColor;
  const title = result.winner === null ? 'Draw' : won ? 'You won' : 'You lost';
  const tone = result.winner === null ? 'text-fg' : won ? 'text-good' : 'text-bad';
  const go = (p: number) => setReviewPly(p);

  return (
    <div className="grid gap-x-6 gap-y-5 lg:grid-cols-[224px_minmax(0,1fr)] xl:h-[calc(100dvh-var(--topbar-h)-2rem)] xl:grid-cols-[244px_minmax(0,1fr)]">
      <aside aria-label="Moves" className="relative hidden min-h-[320px] lg:block lg:border-r lg:border-line">
        <div className="absolute inset-y-0 left-0 right-6">
          <ReviewMoves records={match.records} ply={ply} onSelect={go} />
        </div>
      </aside>

      <section aria-label="Game review" className="flex min-w-0 flex-col gap-4">
        <header className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-3">
          <div>
            <div className="eyebrow">Game review</div>
            <h1 className={`display mt-1 text-[26px] font-medium leading-none ${tone}`}>{title}</h1>
            <p className="mt-1.5 text-sm text-fg-2">{resultSummary(result, match.rules)}</p>
          </div>
          <div className="flex gap-2">
            <Button variant="ghost" icon={X} onClick={endReview}>
              Close review
            </Button>
            <Button variant="primary" icon={RotateCcw} onClick={() => openDialog('new-game')}>
              Rematch
            </Button>
          </div>
        </header>

        {/* Both boards side by side; on a phone they stack. */}
        <div
          className="mx-auto grid w-full grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2"
          style={{ maxWidth: `calc((100dvh - (${RESERVED})) * 2 + 16px)` }}
        >
          {([0, 1] as const).map((dim) => (
            <div key={dim} className="contents">
              <span
                className={`display col-start-1 px-0.5 text-[15px] font-medium leading-none text-fg ${
                  dim === 0 ? 'row-start-1' : 'row-start-3 sm:col-start-2 sm:row-start-1'
                }`}
              >
                {DIMENSION_NAMES[dim]}
              </span>
              <div className={`col-start-1 min-w-0 ${dim === 0 ? 'row-start-2' : 'row-start-4 sm:col-start-2 sm:row-start-2'}`}>
                <MiniBoard
                  position={position}
                  dimension={dim}
                  flipped={flipped}
                  highlight={highlight}
                  zone={shield ? shield.zone : []}
                  zoneOwner={shield?.owner ?? 0}
                  showTitle={false}
                />
              </div>
            </div>
          ))}
        </div>

        <div className="mx-auto w-full" style={{ maxWidth: `calc((100dvh - (${RESERVED})) * 2 + 16px)` }}>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <div className="flex items-center" role="group" aria-label="Step through the game">
              <StepButton icon={ChevronsLeft} label="Start position" hint="Start position (Home)" unavailable={ply === 0} onStep={() => go(0)} />
              <StepButton icon={ChevronLeft} label="Previous half-move" hint="Previous half-move (Left arrow)" unavailable={ply === 0} onStep={() => go(ply - 1)} />
              <span className="num min-w-[4.5rem] text-center text-sm text-fg" aria-live="polite">
                {ply}
                <span className="text-fg-3"> / {n}</span>
              </span>
              <StepButton icon={ChevronRight} label="Next half-move" hint="Next half-move (Right arrow)" unavailable={ply >= n} onStep={() => go(ply + 1)} />
              <StepButton icon={ChevronsRight} label="Final position" hint="Final position (End)" unavailable={ply >= n} onStep={() => go(n)} />
            </div>
            {n > 0 && (
              <input
                type="range"
                min={0}
                max={n}
                step={1}
                value={ply}
                onChange={(e) => go(Number(e.target.value))}
                aria-label="Half-move shown on the boards"
                aria-valuetext={ply === 0 ? 'Start position' : `After half-move ${ply} of ${n}`}
                className="h-6 min-w-[160px] flex-1 cursor-pointer accent-accent"
              />
            )}
          </div>

          <div className="mt-3 space-y-1 border-t border-line pt-3">
            {rec ? (
              <p className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                <span className="num text-xs text-fg-3">{moveLabel(rec.ply, rec.player, firstPlayer)}</span>
                <span className={`text-xs ${rec.player === 0 ? 'text-team-blue' : 'text-team-purple'}`}>
                  {rec.player === humanColor ? 'You' : 'AI'}
                </span>
                <span className="num text-sm text-fg">{rec.notation}</span>
                <span className="text-[13px] text-fg-3">{rec.description}</span>
              </p>
            ) : (
              <p className="text-[13px] text-fg-2">
                Starting layout. {PLAYER_NAMES[firstPlayer]} moves first{firstPlayer === humanColor ? ', and that was you.' : '.'}
              </p>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
