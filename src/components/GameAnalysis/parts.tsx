/**
 * Small presentational pieces shared by the Game Analysis components.
 */
import { useId, type ReactNode } from 'react';
import { PLAYER_NAMES, type Player } from '../../types/game';
import { TEAM_COLORS, ownerColor } from './chartTheme';
import { OUTCOME_WORD, type Outcome } from './format';

/* ------------------------------------------------------------------ */
/* Sections                                                            */
/* ------------------------------------------------------------------ */

/**
 * One titled block of the analysis: a hairline rule, a serif heading, an
 * optional one-line caption and an optional control on the right.
 */
export function AnalysisSection({
  title,
  caption,
  action,
  level = 3,
  className = '',
  children,
}: {
  title: ReactNode;
  caption?: ReactNode;
  action?: ReactNode;
  level?: 2 | 3;
  className?: string;
  children: ReactNode;
}) {
  const id = useId();
  const Heading = level === 2 ? 'h2' : 'h3';
  return (
    <section aria-labelledby={id} className={`min-w-0 border-t border-line pt-5 ${className}`}>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <Heading id={id} className="display text-[19px] font-medium leading-tight text-fg">
            {title}
          </Heading>
          {caption && <div className="mt-1 max-w-[72ch] text-[13px] leading-snug text-fg-3">{caption}</div>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Keys and legends                                                    */
/* ------------------------------------------------------------------ */

/** Colour key for a mark (dot, square or short line). Identity never relies on text colour. */
export function Swatch({
  color,
  shape = 'dot',
  className = '',
}: {
  color: string;
  shape?: 'dot' | 'square' | 'line';
  className?: string;
}) {
  const geometry =
    shape === 'line' ? 'h-[2px] w-3.5 rounded-[1px]' : shape === 'square' ? 'h-2.5 w-2.5 rounded-[2px]' : 'h-2 w-2 rounded-full';
  return <span aria-hidden className={`inline-block shrink-0 ${geometry} ${className}`} style={{ background: color }} />;
}

/** One legend entry: key + label. */
export function LegendItem({
  color,
  shape = 'square',
  children,
}: {
  color: string;
  shape?: 'dot' | 'square' | 'line';
  children: ReactNode;
}) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <Swatch color={color} shape={shape} />
      {children}
    </span>
  );
}

/**
 * Key for the node-control lanes: Blue holds are drawn above the lane's
 * baseline, Purple holds below it (position carries the side, colour repeats it).
 */
export function HoldKey({ player }: { player: Player }) {
  return (
    <svg width="14" height="12" viewBox="0 0 14 12" aria-hidden className="shrink-0">
      <line x1="0" x2="14" y1="6" y2="6" stroke="var(--line-strong)" strokeWidth="1" shapeRendering="crispEdges" />
      <rect x="1" y={player === 0 ? 0.5 : 7} width="12" height="4.5" rx="1" fill={TEAM_COLORS[player]} />
    </svg>
  );
}

/**
 * Who held each objective node, as one tiny glyph per node: a block above the
 * baseline for Blue, below it for Purple, the bare baseline when unoccupied.
 */
export function NodeStateMarks({ owners, className = '' }: { owners: readonly (number | undefined)[]; className?: string }) {
  const w = owners.length * 10 - 3;
  return (
    <svg width={w} height="14" viewBox={`0 0 ${w} 14`} aria-hidden className={`shrink-0 ${className}`}>
      {owners.map((o, i) => {
        const x = i * 10;
        return (
          <g key={i}>
            <rect x={x} y="6.5" width="7" height="1" fill="var(--text-3)" opacity="0.7" />
            {(o === 0 || o === 1) && <rect x={x} y={o === 0 ? 0.5 : 8.5} width="7" height="5" rx="1" fill={ownerColor(o)} />}
          </g>
        );
      })}
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Values                                                              */
/* ------------------------------------------------------------------ */

/**
 * A Blue / Purple pair of numbers, always in that order, each keyed with its
 * team dot (screen readers hear the names; hovering shows them).
 */
export function TeamValues({
  values,
  suffix,
  format = String,
}: {
  values: readonly [number, number];
  suffix?: ReactNode;
  format?: (v: number) => string;
}) {
  return (
    <span
      className="inline-flex flex-wrap items-baseline gap-x-3 gap-y-0.5"
      title={`${PLAYER_NAMES[0]} ${format(values[0])}, ${PLAYER_NAMES[1]} ${format(values[1])}`}
    >
      {([0, 1] as const).map((p) => (
        <span key={p} className="inline-flex items-center gap-1.5">
          <Swatch color={TEAM_COLORS[p]} className="self-center" />
          <span className="sr-only">{PLAYER_NAMES[p]} </span>
          <span>
            {format(values[p])}
            {suffix && <span className="text-xs font-normal text-fg-3">{suffix}</span>}
          </span>
        </span>
      ))}
    </span>
  );
}

/** Small steady dot marking a game that is still being played. */
export function LiveDot({ className = '' }: { className?: string }) {
  return <span aria-hidden className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-good ${className}`} />;
}

const OUTCOME_MARK: Record<Outcome, { letter: string; cls: string }> = {
  win: { letter: 'W', cls: 'border-good/40 text-good' },
  loss: { letter: 'L', cls: 'border-bad/40 text-bad' },
  draw: { letter: 'D', cls: 'border-line-strong text-fg-2' },
  ongoing: { letter: '', cls: 'border-good/40' },
  unknown: { letter: '?', cls: 'border-dashed border-line-strong text-fg-3' },
};

/** Square W / L / D mark (a steady dot for a game in progress, "?" for an unreadable saved result). */
export function OutcomeMark({ outcome }: { outcome: Outcome }) {
  const m = OUTCOME_MARK[outcome];
  return (
    <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-[4px] border font-mono text-xs font-medium ${m.cls}`}>
      {outcome === 'ongoing' ? <LiveDot /> : <span aria-hidden>{m.letter}</span>}
      <span className="sr-only">{OUTCOME_WORD[outcome]}</span>
    </span>
  );
}
