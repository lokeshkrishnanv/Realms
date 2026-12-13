/**
 * Hand-drawn charts for the Test Lab (no chart library).
 *
 * Every colour is a design token, so both themes work: team marks use
 * var(--team-blue) / var(--team-purple), draws and neutral series
 * var(--text-3), objective-related series the brass var(--accent). Gridlines
 * are solid hairlines in var(--line); axis text is 11px var(--text-3). SVG
 * paint is set through `style`, where CSS variables always resolve.
 *
 * The two team colours sit close together for colour-blind readers (checked
 * with the data-viz palette validator: protan / deutan dE below 1, normal
 * vision dE about 10), so team identity never rests on colour alone:
 *  - Blue always comes first: left, top, or the bottom of a stack.
 *  - Versus charts put Blue left of a centre axis and Purple right of it,
 *    under labelled column headers, with every value printed.
 *  - Outcome bars keep the draws between the two teams, and each one has a
 *    legend or printed figures; the larger charts have a table view.
 *
 * Mark specs: bars at most 24px thick with a 4px rounded data end and a square
 * baseline, 2px gaps between touching marks, text in text tokens (never the
 * series colour) and a hover / focus tooltip wherever a value is not printed.
 */
import { useCallback, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';

export const CHART_COLORS = {
  blue: 'var(--team-blue)',
  purple: 'var(--team-purple)',
  draw: 'var(--text-3)',
  objective: 'var(--accent)',
  neutral: 'var(--text-3)',
  empty: 'var(--line-strong)',
  line: 'var(--text-2)',
  grid: 'var(--line)',
  axis: 'var(--line-strong)',
  tick: 'var(--text-3)',
  surface: 'var(--bg-elev)',
} as const;

const fill = (color: string): CSSProperties => ({ fill: color });
const stroke = (color: string): CSSProperties => ({ stroke: color });

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

/** Width of an element, kept up to date with a ResizeObserver. */
export function useElementWidth<T extends HTMLElement>(): [(node: T | null) => void, number] {
  const [width, setWidth] = useState(0);
  const observer = useRef<ResizeObserver | null>(null);
  const ref = useCallback((node: T | null) => {
    observer.current?.disconnect();
    observer.current = null;
    if (!node) return;
    setWidth(Math.floor(node.getBoundingClientRect().width));
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w !== undefined) setWidth(Math.floor(w));
    });
    ro.observe(node);
    observer.current = ro;
  }, []);
  return [ref, width];
}

/** Rounded "nice" axis ticks from 0 to at least `max`. */
export function niceTicks(max: number, count = 4, integer = true): number[] {
  if (!(max > 0)) return [0, 1];
  const raw = max / count;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const n = raw / pow;
  let step = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * pow;
  if (integer) step = Math.max(1, Math.ceil(step));
  const ticks: number[] = [];
  for (let v = 0; v < max + step - 1e-9; v += step) ticks.push(Number(v.toFixed(6)));
  if (ticks.length < 2) ticks.push(step);
  return ticks;
}

/** Rect path with rounded top corners (column data end) and a square baseline. */
function roundedTopPath(x: number, y: number, w: number, h: number, r: number): string {
  const rr = Math.max(0, Math.min(r, w / 2, h));
  return `M${x},${y + h}V${y + rr}A${rr},${rr} 0 0 1 ${x + rr},${y}H${x + w - rr}A${rr},${rr} 0 0 1 ${x + w},${y + rr}V${y + h}Z`;
}

/* ------------------------------------------------------------------ */
/* Tooltip, legend, swatch                                             */
/* ------------------------------------------------------------------ */

export interface TipState {
  /** Anchor in container pixels. */
  x: number;
  y: number;
  content: ReactNode;
}

export function ChartTooltip({ tip, width }: { tip: TipState | null; width: number }) {
  if (!tip) return null;
  const align = tip.x < width * 0.25 ? 'left' : tip.x > width * 0.75 ? 'right' : 'center';
  const shift = align === 'left' ? '-12px' : align === 'right' ? 'calc(-100% + 12px)' : '-50%';
  return (
    <div
      role="tooltip"
      className="pointer-events-none absolute z-20 w-max max-w-[260px] rounded-[5px] border border-line-strong bg-elev-2 px-2.5 py-2 text-xs text-fg-2 shadow-[var(--shadow-2)]"
      style={{ left: tip.x, top: tip.y - 8, transform: `translate(${shift}, -100%)` }}
    >
      {tip.content}
    </div>
  );
}

/** Tooltip row: a swatch in the series colour, the value, then its label. */
export function TipRow({ color, value, label }: { color?: string; value: ReactNode; label: ReactNode }) {
  return (
    <div className="flex items-center gap-2 leading-5">
      {color && <Swatch color={color} className="h-2 w-2" />}
      <span className="num font-medium text-fg">{value}</span>
      <span className="text-fg-3">{label}</span>
    </div>
  );
}

export function TipTitle({ children }: { children: ReactNode }) {
  return <div className="mb-1 text-[11px] font-medium text-fg-2">{children}</div>;
}

/** Small square key in a series colour: identity sits beside text, never in it. */
export function Swatch({ color, className = 'h-2.5 w-2.5' }: { color: string; className?: string }) {
  return <span aria-hidden className={`inline-block shrink-0 rounded-[2px] ${className}`} style={{ background: color }} />;
}

export interface LegendItem {
  color: string;
  label: ReactNode;
  value?: ReactNode;
}

export function Legend({ items, className = '' }: { items: LegendItem[]; className?: string }) {
  return (
    <ul className={`flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-fg-2 ${className}`}>
      {items.map((it, i) => (
        <li key={i} className="inline-flex items-center gap-1.5">
          <Swatch color={it.color} />
          <span>{it.label}</span>
          {it.value !== undefined && <span className="num text-fg-3">{it.value}</span>}
        </li>
      ))}
    </ul>
  );
}

export const OUTCOME_LEGEND: LegendItem[] = [
  { color: CHART_COLORS.blue, label: 'Blue wins' },
  { color: CHART_COLORS.draw, label: 'Draws' },
  { color: CHART_COLORS.purple, label: 'Purple wins' },
];

/* ------------------------------------------------------------------ */
/* Segmented bar (one whole split into parts)                          */
/* ------------------------------------------------------------------ */

export interface BarPart {
  key: string;
  label: string;
  value: number;
  color: string;
  /** Short figure for the tooltip and the accessible name, e.g. "48.0%". */
  display: string;
  /** Extra tooltip line, e.g. "48 of 100 matches". */
  detail?: string;
}

/**
 * A thin segmented bar: widths proportional to the values, a 2px gap between
 * parts, parts at zero draw nothing. Interactive bars expose every part to
 * hover and keyboard focus; static ones are a single labelled image.
 */
export function SegmentedBar({
  parts,
  ariaLabel,
  height = 8,
  interactive = true,
}: {
  parts: BarPart[];
  ariaLabel: string;
  height?: number;
  interactive?: boolean;
}) {
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const [tip, setTip] = useState<TipState | null>(null);
  const gap = 2;
  const total = parts.reduce((a, p) => a + Math.max(0, p.value), 0);
  const visible = parts.filter((p) => p.value > 0);
  const avail = Math.max(0, width - gap * Math.max(0, visible.length - 1));
  let cursor = 0;
  const blocks = visible.map((p) => {
    const w = total > 0 ? (p.value / total) * avail : 0;
    const block = { p, x: cursor, w };
    cursor += w + gap;
    return block;
  });
  const radius = height / 2;

  const tipFor = (p: BarPart, x: number, w: number): TipState => ({
    x: x + w / 2,
    y: 0,
    content: (
      <>
        <TipRow color={p.color} value={p.display} label={p.label} />
        {p.detail && <div className="mt-0.5 text-[11px] text-fg-3">{p.detail}</div>}
      </>
    ),
  });

  return (
    <div ref={ref} className="relative w-full" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} role={interactive ? 'group' : 'img'} aria-label={ariaLabel} className="block overflow-visible">
          <title>{ariaLabel}</title>
          {total === 0 && <rect x={0} y={0} width={width} height={height} rx={radius} style={fill(CHART_COLORS.empty)} />}
          {blocks.map(({ p, x, w }) =>
            interactive ? (
              <g
                key={p.key}
                tabIndex={0}
                role="img"
                aria-label={`${p.label}: ${p.display}${p.detail ? ` (${p.detail})` : ''}`}
                className="cursor-default outline-none [&:focus-visible>rect]:stroke-2 [&:hover>rect]:opacity-80"
                style={{ stroke: 'var(--focus)', strokeWidth: 0 }}
                onPointerEnter={() => setTip(tipFor(p, x, w))}
                onPointerLeave={() => setTip(null)}
                onFocus={() => setTip(tipFor(p, x, w))}
                onBlur={() => setTip(null)}
              >
                <rect x={x} y={0} width={Math.max(1, w)} height={height} rx={Math.min(radius, w / 2)} style={fill(p.color)} />
              </g>
            ) : (
              <rect key={p.key} x={x} y={0} width={Math.max(1, w)} height={height} rx={Math.min(radius, w / 2)} style={fill(p.color)} />
            ),
          )}
        </svg>
      )}
      {interactive && <ChartTooltip tip={tip} width={width} />}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Bars in tables (every value printed, so no tooltip is needed)       */
/* ------------------------------------------------------------------ */

/** Room kept beside a bar for its value label. */
const LABEL_ROOM = '3.5rem';

const clamp01 = (x: number) => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0);

/**
 * A horizontal bar growing from its baseline, with the value at the tip.
 * `reference` draws a hairline at an expected value on the same scale.
 */
function TipBar({
  ratio,
  color,
  label,
  reverse = false,
  reference,
}: {
  ratio: number;
  color: string;
  label: string;
  reverse?: boolean;
  reference?: number;
}) {
  const r = clamp01(ratio);
  const ref = reference === undefined ? undefined : clamp01(reference);
  const style: CSSProperties = {
    width: r > 0 ? `max(2px, calc((100% - ${LABEL_ROOM}) * ${r.toFixed(4)}))` : 0,
    background: color,
  };
  // A reference beyond the tip pushes the value label past the reference line, so the two never collide.
  const push = ref !== undefined && ref > r ? ref - r : 0;
  return (
    <span className={`relative flex items-center ${reverse ? 'flex-row-reverse' : ''}`}>
      <span aria-hidden className={`h-2 shrink-0 ${reverse ? 'rounded-l-[4px]' : 'rounded-r-[4px]'}`} style={style} />
      <span aria-hidden className="shrink-0" style={{ width: push > 0 ? `calc((100% - ${LABEL_ROOM}) * ${push.toFixed(4)} + 0.5rem)` : '0.5rem' }} />
      <span className="num shrink-0 text-xs text-fg">{label}</span>
      {ref !== undefined && (
        <span
          aria-hidden
          className="absolute top-1/2 h-3.5 w-px -translate-y-1/2 bg-fg"
          style={{ left: `calc((100% - ${LABEL_ROOM}) * ${ref.toFixed(4)})` }}
        />
      )}
    </span>
  );
}

export interface BarRow {
  key: string;
  /** Row header (may include a piece or node mark). */
  name: ReactNode;
  value: number;
  /** Figure printed at the bar tip. */
  display: string;
  /** Overrides the table's series colour for this row. */
  color?: string;
  /** Trailing figure in the last column. */
  aside?: ReactNode;
  /** Expected value on the same scale, drawn as a hairline across the bar. */
  reference?: number;
}

/**
 * Ranked bars on one shared scale, laid out as a real table (caption, column
 * and row headers) so assistive technology reads it as data.
 */
export function BarTable({
  rows,
  caption,
  columns,
  max,
  color = CHART_COLORS.neutral,
}: {
  rows: BarRow[];
  caption: string;
  /** [row header, bar column, trailing column]. */
  columns: [string, string, string?];
  max?: number;
  color?: string;
}) {
  const scaleMax = max ?? Math.max(1e-9, ...rows.map((r) => Math.max(r.value, r.reference ?? 0)));
  const aside = columns[2];
  return (
    <table className="w-full table-fixed border-collapse text-[13px]">
      <caption className="sr-only">{caption}</caption>
      <colgroup>
        <col className="w-[44%]" />
        <col />
        {aside !== undefined && <col className="w-[4.25rem]" />}
      </colgroup>
      <thead>
        <tr className="border-b border-line text-[11px] text-fg-3">
          <th scope="col" className="pb-2 pr-3 text-left font-medium">
            {columns[0]}
          </th>
          <th scope="col" className="pb-2 text-left font-medium">
            {columns[1]}
          </th>
          {aside !== undefined && (
            <th scope="col" className="pb-2 text-right font-medium">
              {aside}
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key}>
            <th scope="row" className="py-[7px] pr-3 text-left align-middle font-normal text-fg-2">
              {r.name}
            </th>
            <td className="py-[7px] align-middle">
              <TipBar
                ratio={r.value / scaleMax}
                color={r.color ?? color}
                label={r.display}
                reference={r.reference === undefined ? undefined : r.reference / scaleMax}
              />
            </td>
            {aside !== undefined && <td className="num py-[7px] text-right align-middle text-xs text-fg-3">{r.aside}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export interface VersusRow {
  key: string;
  name: ReactNode;
  /** [Blue, Purple]. */
  values: [number, number];
  display: [string, string];
  aside?: ReactNode;
}

/**
 * Blue versus Purple on one shared scale: Blue grows left from a centre axis,
 * Purple grows right, each with its value at the tip. Side, column header and
 * printed value identify the team, so the chart never relies on colour.
 */
export function VersusChart({
  rows,
  caption,
  columns,
  max,
}: {
  rows: VersusRow[];
  caption: string;
  /** [row header, Blue column, Purple column, trailing column]. */
  columns: [string, string, string, string?];
  max?: number;
}) {
  const scaleMax = max ?? Math.max(1e-9, ...rows.flatMap((r) => r.values));
  const aside = columns[3];
  return (
    <table className="w-full table-fixed border-collapse text-[13px]">
      <caption className="sr-only">{caption}</caption>
      <colgroup>
        <col className="w-[34%]" />
        <col />
        <col />
        {aside !== undefined && <col className="w-[3.75rem]" />}
      </colgroup>
      <thead>
        <tr className="text-[11px] text-fg-3">
          <th scope="col" className="pb-2 pr-3 text-left font-medium">
            {columns[0]}
          </th>
          <th scope="col" className="pb-2 pr-2.5 text-right font-medium">
            <span className="inline-flex items-center gap-1.5">
              {columns[1]}
              <Swatch color={CHART_COLORS.blue} className="h-2 w-2" />
            </span>
          </th>
          <th scope="col" className="pb-2 pl-2.5 text-left font-medium">
            <span className="inline-flex items-center gap-1.5">
              <Swatch color={CHART_COLORS.purple} className="h-2 w-2" />
              {columns[2]}
            </span>
          </th>
          {aside !== undefined && (
            <th scope="col" className="pb-2 text-right font-medium">
              {aside}
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key}>
            <th scope="row" className="py-[7px] pr-3 text-left align-middle font-normal text-fg-2">
              {r.name}
            </th>
            <td className="border-r border-line-strong py-[7px] align-middle">
              <TipBar reverse ratio={r.values[0] / scaleMax} color={CHART_COLORS.blue} label={r.display[0]} />
            </td>
            <td className="py-[7px] align-middle">
              <TipBar ratio={r.values[1] / scaleMax} color={CHART_COLORS.purple} label={r.display[1]} />
            </td>
            {aside !== undefined && <td className="num py-[7px] text-right align-middle text-xs text-fg-3">{r.aside}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/* ------------------------------------------------------------------ */
/* Stacked column chart (histogram)                                    */
/* ------------------------------------------------------------------ */

export interface ColumnSegment {
  key: string;
  label: string;
  value: number;
  color: string;
}

export interface ColumnDatum {
  key: string;
  /** Tooltip title, e.g. "40-49 half-moves". */
  title: string;
  /** Axis tick shown at the left edge of the column. */
  tick: string;
  segments: ColumnSegment[];
}

/**
 * Stacked columns sharing one baseline (bottom to top in segment order).
 * Keyboard: focus the chart and use the arrow keys to read each column.
 */
export function StackedColumns({
  data,
  endTick,
  height = 200,
  ariaLabel,
  yLabel,
}: {
  data: ColumnDatum[];
  /** Label for the right edge of the last column. */
  endTick?: string;
  height?: number;
  ariaLabel: string;
  yLabel: string;
}) {
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  // Top margin leaves room for the axis title above the highest tick label.
  const margin = { top: 22, right: 8, bottom: 24, left: 34 };
  const plotW = Math.max(0, width - margin.left - margin.right);
  const plotH = height - margin.top - margin.bottom;
  const totals = data.map((d) => d.segments.reduce((a, s) => a + s.value, 0));
  const ticks = niceTicks(Math.max(1, ...totals), 4);
  const yMax = ticks[ticks.length - 1];
  const slot = data.length ? plotW / data.length : 0;
  const barW = Math.max(2, Math.min(24, slot - 3));
  const yOf = (v: number) => margin.top + plotH - (v / yMax) * plotH;
  const labelEvery = Math.max(1, Math.ceil(34 / Math.max(1, slot)));
  const gap = 2;

  const tip: TipState | null =
    active !== null && data[active]
      ? {
          x: margin.left + active * slot + slot / 2,
          y: yOf(totals[active]),
          content: (
            <>
              <TipTitle>{data[active].title}</TipTitle>
              <TipRow value={totals[active]} label="matches" />
              {[...data[active].segments].reverse().map((s) => (
                <TipRow key={s.key} color={s.color} value={s.value} label={s.label} />
              ))}
            </>
          ),
        }
      : null;

  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    if (data.length === 0) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => (a === null ? 0 : Math.min(data.length - 1, a + 1)));
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => (a === null ? 0 : Math.max(0, a - 1)));
    } else if (e.key === 'Escape') {
      setActive(null);
    }
  };

  return (
    <div ref={ref} className="relative w-full" style={{ height }}>
      {width > 0 && (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={`${ariaLabel}. Use the arrow keys to read each column.`}
          tabIndex={0}
          onKeyDown={onKey}
          onFocus={() => setActive((a) => a ?? 0)}
          onBlur={() => setActive(null)}
          onPointerLeave={() => setActive(null)}
          className="block rounded-[4px]"
        >
          <title>{ariaLabel}</title>
          {ticks.map((t) => (
            <g key={t}>
              <line
                x1={margin.left}
                x2={width - margin.right}
                y1={yOf(t)}
                y2={yOf(t)}
                strokeWidth={1}
                shapeRendering="crispEdges"
                style={stroke(t === 0 ? CHART_COLORS.axis : CHART_COLORS.grid)}
              />
              <text x={margin.left - 8} y={yOf(t)} textAnchor="end" dominantBaseline="central" fontSize={11} className="num" style={fill(CHART_COLORS.tick)}>
                {t}
              </text>
            </g>
          ))}
          <text x={0} y={10} fontSize={11} style={fill(CHART_COLORS.tick)}>
            {yLabel}
          </text>

          {data.map((d, i) => {
            const cx = margin.left + i * slot + (slot - barW) / 2;
            let acc = 0;
            const segs = d.segments.filter((s) => s.value > 0);
            return (
              <g key={d.key} opacity={active !== null && active !== i ? 0.45 : 1}>
                {segs.map((s, j) => {
                  const top = yOf(acc + s.value);
                  const bottom = yOf(acc) - (acc > 0 ? gap : 0);
                  acc += s.value;
                  const h = bottom - top;
                  if (h < 0.75) return null;
                  return j === segs.length - 1 ? (
                    <path key={s.key} d={roundedTopPath(cx, top, barW, h, 4)} style={fill(s.color)} />
                  ) : (
                    <rect key={s.key} x={cx} y={top} width={barW} height={h} style={fill(s.color)} />
                  );
                })}
                {/* Hit target: the whole column slot. */}
                <rect
                  x={margin.left + i * slot}
                  y={margin.top}
                  width={Math.max(1, slot)}
                  height={plotH}
                  fill="transparent"
                  onPointerEnter={() => setActive(i)}
                  onPointerMove={() => setActive(i)}
                />
              </g>
            );
          })}

          {data.map((d, i) =>
            i % labelEvery === 0 ? (
              <text
                key={`t-${d.key}`}
                x={margin.left + i * slot}
                y={height - 6}
                textAnchor={i === 0 ? 'start' : 'middle'}
                fontSize={11}
                className="num"
                style={fill(CHART_COLORS.tick)}
              >
                {d.tick}
              </text>
            ) : null,
          )}
          {endTick && data.length > 0 && (data.length % labelEvery === 0 || labelEvery === 1) && (
            <text x={margin.left + data.length * slot} y={height - 6} textAnchor="end" fontSize={11} className="num" style={fill(CHART_COLORS.tick)}>
              {endTick}
            </text>
          )}
        </svg>
      )}
      <ChartTooltip tip={tip} width={width} />
    </div>
  );
}
