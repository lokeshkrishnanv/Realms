import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, type LucideIcon } from 'lucide-react';
import { memo, useMemo, type KeyboardEvent } from 'react';
import { getActiveShield } from '../../engine/abilities';
import { dimOf, pushDestination, squareLabel } from '../../engine/board';
import type { MatchState } from '../../engine/game';
import { Position } from '../../engine/gameState';
import { objectiveOwners } from '../../engine/victory';
import { DIMENSION_NAMES, MoveKind, PLAYER_NAMES, type Player } from '../../types/game';
import { NodeMark } from '../Board/BoardShell';
import { MiniBoard } from '../Board/MiniBoard';
import { Button, Tooltip } from '../ui';
import { TEAM_COLORS } from './chartTheme';
import { moveLabel } from './format';
import { AnalysisSection, Swatch, TeamValues } from './parts';

/** The position after `ply` half-moves, rebuilt by replaying the recorded moves through the engine. */
function positionAt(match: MatchState, ply: number): Position {
  if (ply >= match.records.length) return match.position;
  const pos = Position.fromSetup(match.position.initialSetup);
  for (let i = 0; i < ply; i++) pos.makeMove(match.records[i].move);
  return pos;
}

/**
 * Stepper button. At either end it is marked aria-disabled rather than
 * `disabled`, so a keyboard user who steps to the first / last position keeps
 * focus on the control instead of being dropped back to the top of the page.
 */
export function StepButton({
  icon,
  label,
  hint,
  unavailable,
  onStep,
}: {
  icon: LucideIcon;
  label: string;
  hint: string;
  unavailable: boolean;
  onStep: () => void;
}) {
  return (
    <Tooltip content={hint}>
      <Button
        variant="ghost"
        icon={icon}
        onClick={unavailable ? undefined : onStep}
        aria-disabled={unavailable || undefined}
        aria-label={label}
        className="w-9 px-0! aria-disabled:cursor-not-allowed aria-disabled:opacity-35 aria-disabled:hover:bg-transparent aria-disabled:hover:text-fg-2"
      />
    </Tooltip>
  );
}

/**
 * Both boards at the selected half-move (default: the final position), with
 * the move that led there highlighted and a stepper to walk through the game.
 */
export const PositionViewer = memo(function PositionViewer({
  match,
  ply,
  following,
  onSelectPly,
  humanColor,
  firstPlayer,
  flipped,
}: {
  match: MatchState;
  /** Half-moves applied (0 = start position). */
  ply: number;
  /** True when no ply is pinned (shows the latest / final position). */
  following: boolean;
  /** null = follow the latest position. */
  onSelectPly: (ply: number | null) => void;
  humanColor: Player;
  /** Side that made the first move (move-number labels). */
  firstPlayer: Player;
  flipped: boolean;
}) {
  const n = match.records.length;
  const position = useMemo(() => positionAt(match, ply), [match, ply]);
  const rec = ply > 0 ? match.records[ply - 1] : null;
  // A push marks the Ram, the square the enemy was pushed from and the square it landed on.
  const highlight =
    rec && rec.kind !== MoveKind.Pass
      ? rec.kind === MoveKind.Push
        ? [rec.from, rec.to, pushDestination(rec.from, rec.to)].filter((sq) => sq >= 0)
        : [rec.from, rec.to]
      : [];
  const shield = getActiveShield(position);
  const owners = objectiveOwners(position);
  const objectives = Array.from(position.objectives);
  const atEnd = ply >= n;
  const counts = useMemo(() => {
    const c: [[number, number], [number, number]] = [
      [0, 0],
      [0, 0],
    ];
    for (const p of position.livePieces()) c[dimOf(p.square)][p.owner]++;
    return c;
  }, [position]);

  const go = (p: number) => onSelectPly(p >= n ? null : Math.max(0, p));

  const title =
    n === 0
      ? 'Start position'
      : atEnd
        ? match.result
          ? 'Final position'
          : 'Latest position'
        : ply === 0
          ? 'Start position'
          : `After ply ${ply} of ${n}`;

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (n === 0) return;
    if (e.key === 'ArrowLeft') go(ply - 1);
    else if (e.key === 'ArrowRight') go(ply + 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(n);
    else return;
    e.preventDefault();
  };

  const stepper =
    n > 0 ? (
      <div className="flex items-center" role="group" aria-label="Step through the game" onKeyDown={onKeyDown}>
        <StepButton icon={ChevronsLeft} label="Start position" hint="Start position (Home)" unavailable={ply === 0} onStep={() => go(0)} />
        <StepButton
          icon={ChevronLeft}
          label="Previous half-move"
          hint="Previous half-move (Left arrow)"
          unavailable={ply === 0}
          onStep={() => go(ply - 1)}
        />
        <span className="num min-w-[4.5rem] text-center text-sm text-fg" aria-live="polite">
          {ply}
          <span className="text-fg-3"> / {n}</span>
        </span>
        <StepButton
          icon={ChevronRight}
          label="Next half-move"
          hint="Next half-move (Right arrow)"
          unavailable={atEnd}
          onStep={() => go(ply + 1)}
        />
        <StepButton
          icon={ChevronsRight}
          label={match.result ? 'Final position' : 'Latest position'}
          hint={match.result ? 'Final position (End)' : 'Latest position, following the live game (End)'}
          unavailable={atEnd && following}
          onStep={() => go(n)}
        />
      </div>
    ) : undefined;

  return (
    <AnalysisSection
      title="Board positions"
      caption={
        <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="text-fg-2">{title}</span>
          {!following && !atEnd && (
            <button
              type="button"
              onClick={() => onSelectPly(null)}
              className="inline-flex min-h-9 items-center text-accent underline-offset-2 hover:underline sm:min-h-0"
            >
              Back to {match.result ? 'final' : 'latest'} position
            </button>
          )}
        </span>
      }
      action={stepper}
    >
      {n > 0 && (
        /* A native range input (keyboard, touch and screen readers for free) drawn as a hairline track with a brass
           fill; the fill is inset by half the thumb so it always ends under the thumb's centre. */
        <div className="relative mb-4 h-9 sm:h-6">
          <div aria-hidden className="pointer-events-none absolute inset-x-[7px] top-1/2 h-[3px] -translate-y-1/2 rounded-[2px] bg-line-strong">
            <div className="h-full rounded-[2px] bg-accent/75" style={{ width: `${(ply / n) * 100}%` }} />
          </div>
          <input
            type="range"
            min={0}
            max={n}
            step={1}
            value={ply}
            onChange={(e) => go(Number(e.target.value))}
            aria-label="Half-move shown on the boards"
            aria-valuetext={ply === 0 ? 'Start position' : `After ply ${ply} of ${n}`}
            className="absolute inset-0 m-0 h-full w-full cursor-pointer appearance-none bg-transparent [&::-moz-range-thumb]:h-3.5 [&::-moz-range-thumb]:w-3.5 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-bg [&::-moz-range-thumb]:bg-accent [&::-moz-range-track]:bg-transparent [&::-webkit-slider-runnable-track]:bg-transparent [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-bg [&::-webkit-slider-thumb]:bg-accent"
          />
        </div>
      )}

      <div className="grid grid-cols-1 gap-x-4 gap-y-5 sm:grid-cols-2">
        {([0, 1] as const).map((dim) => (
          <figure key={dim} className="min-w-0">
            <figcaption className="mb-2 flex items-baseline justify-between gap-3 px-0.5">
              <span className="display text-[15px] font-medium leading-none text-fg">{DIMENSION_NAMES[dim]}</span>
              <span className="num text-xs text-fg-2">
                <span className="sr-only">Pieces on this board: </span>
                <TeamValues values={counts[dim]} />
              </span>
            </figcaption>
            <MiniBoard
              position={position}
              dimension={dim}
              flipped={flipped}
              highlight={highlight}
              zone={shield ? shield.zone : []}
              zoneOwner={shield?.owner ?? 0}
              showTitle={false}
            />
          </figure>
        ))}
      </div>

      <div className="mt-4 border-t border-line pt-3">
        {rec ? (
          <p className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
            <span className="num text-xs text-fg-3">{moveLabel(rec.ply, rec.player, firstPlayer)}</span>
            <span className="inline-flex items-center gap-1.5 self-center text-xs text-fg-2">
              <Swatch color={TEAM_COLORS[rec.player]} />
              {rec.player === humanColor ? 'You' : 'AI'}
            </span>
            <span className="num text-sm text-fg">{rec.notation}</span>
            <span className="text-[13px] text-fg-3">{rec.description}</span>
          </p>
        ) : (
          <p className="text-[13px] text-fg-2">
            Starting layout. {PLAYER_NAMES[firstPlayer]} moves first{firstPlayer === humanColor ? ', and that is you.' : '.'}
          </p>
        )}
        <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs" aria-label="Objective nodes in this position">
          {objectives.map((sq, i) => (
            <li key={sq} className="inline-flex items-center gap-1.5 text-fg-3">
              <NodeMark />
              {squareLabel(sq)}
              <span className="inline-flex items-center gap-1.5 text-fg-2">
                {owners[i] === -1 ? (
                  'empty'
                ) : (
                  <>
                    <Swatch color={TEAM_COLORS[owners[i] as Player]} />
                    {PLAYER_NAMES[owners[i] as Player]}
                  </>
                )}
              </span>
            </li>
          ))}
          {shield && (
            <li className="inline-flex items-center gap-1.5 text-fg-2">
              <Swatch color={TEAM_COLORS[shield.owner]} />
              {PLAYER_NAMES[shield.owner]} shield up around {squareLabel(shield.center)}
            </li>
          )}
        </ul>
      </div>
    </AnalysisSection>
  );
});
