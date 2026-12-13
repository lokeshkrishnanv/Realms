/**
 * "Game flow": one lane per objective node, along one half-move axis, showing
 * who held each node after every half-move. (No evaluation is shown anywhere
 * in the app.)
 *
 * Side is always carried by position as well as colour (cobalt and amethyst
 * are close for protan / deutan readers): Blue's hold on a node is a bar above
 * the lane's baseline; Purple's is below.
 *
 * Hand-written SVG in pixel space. Hover (or arrow keys when focused) shows a
 * readout for any half-move; click / Enter pins it on the boards.
 */
import { memo, useMemo, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import { coordName, dimOf, squareLabel } from '../../engine/board';
import type { MoveRecord } from '../../engine/game';
import { DIMENSION_CODES, PLAYER_NAMES, type Player, type Square } from '../../types/game';
import { NodeMark } from '../Board/BoardShell';
import { ACCENT, AXIS_COLOR, GRID_COLOR, LABEL_TEXT, STRONG_TEXT, TEAM_COLORS } from './chartTheme';
import { moveNumber } from './format';
import { useElementWidth } from './hooks';
import { HoldKey, Swatch } from './parts';

/* Layout (px) */
const PAD_R = 12;
const PAD_T = 28;
const LANE_H = 24;
const LANE_GAP = 6;
const BAR_H = 7;
const AXIS_H = 30;

const X_STEPS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500];

function diamondPath(x: number, y: number, r: number): string {
  return `M${x} ${y - r}L${x + r} ${y}L${x} ${y + r}L${x - r} ${y}Z`;
}

function ownerWord(o: number | undefined): string {
  return o === 0 || o === 1 ? PLAYER_NAMES[o] : 'unoccupied';
}

interface Run {
  start: number;
  end: number;
  owner: number;
}

/** Consecutive half-moves with the same occupant of one node. */
function ownerRuns(records: MoveRecord[], node: number): Run[] {
  const out: Run[] = [];
  for (const r of records) {
    const owner = r.objectivesAfter[node] ?? -1;
    const last = out[out.length - 1];
    if (last && last.owner === owner && last.end === r.ply - 1) last.end = r.ply;
    else out.push({ start: r.ply, end: r.ply, owner });
  }
  return out;
}

function FlowTooltip({
  rec,
  objectives,
  humanColor,
  left,
  width,
}: {
  rec: MoveRecord;
  objectives: Square[];
  humanColor: Player;
  left: number;
  width: number;
}) {
  return (
    <div
      className="pointer-events-none absolute top-0 z-10 rounded-[5px] border border-line-strong bg-elev-2 px-3 py-2.5 text-xs shadow-[var(--shadow-2)]"
      style={{ left, width }}
      aria-hidden
    >
      <div className="flex items-center justify-between gap-2">
        <span className="eyebrow">
          Ply {rec.ply} &middot; move {moveNumber(rec.ply)}
        </span>
        <span className="inline-flex items-center gap-1.5 text-[11px] text-fg-2">
          <Swatch color={TEAM_COLORS[rec.player]} shape="line" />
          {PLAYER_NAMES[rec.player]} {rec.player === humanColor ? '(you)' : '(AI)'}
        </span>
      </div>
      <div className="num mt-1.5 text-[13px] text-fg">{rec.notation}</div>
      <div className="mt-0.5 text-[11px] leading-snug text-fg-3">{rec.description}</div>
      <ul className="mt-2 space-y-0.5 border-t border-line pt-2">
        {objectives.map((sq, i) => {
          const o = rec.objectivesAfter[i];
          return (
            <li key={sq} className="flex items-center justify-between gap-2 text-[11px]">
              <span className="inline-flex items-center gap-1.5 text-fg-3">
                <NodeMark />
                {squareLabel(sq)}
              </span>
              <span className="inline-flex items-center gap-1.5 text-fg-2">
                {o === 0 || o === 1 ? (
                  <>
                    <Swatch color={TEAM_COLORS[o]} shape="line" />
                    {PLAYER_NAMES[o]}
                  </>
                ) : (
                  <span className="text-fg-3">Unoccupied</span>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export const GameFlowChart = memo(function GameFlowChart({
  records,
  objectives,
  humanColor,
  selectedPly,
  onSelectPly,
}: {
  records: MoveRecord[];
  objectives: Square[];
  humanColor: Player;
  /** Pinned half-move (drawn as a brass marker), or null. */
  selectedPly: number | null;
  onSelectPly: (ply: number) => void;
}) {
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const [hoverState, setHover] = useState<number | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const n = records.length;
  const k = objectives.length;
  // A live game can shrink (undo) while the pointer rests on the chart.
  const hover = hoverState !== null && hoverState <= n ? hoverState : null;

  const runs = useMemo(() => objectives.map((_, i) => ownerRuns(records, i)), [records, objectives]);

  /* ---------------------------- geometry ---------------------------- */
  const compact = width > 0 && width < 560;
  const gutter = compact ? 64 : 104;
  const lanesTop = PAD_T + 12;
  const laneY = (i: number) => Math.round(lanesTop + i * (LANE_H + LANE_GAP) + LANE_H / 2) + 0.5;
  const lanesBottom = lanesTop + k * LANE_H + Math.max(0, k - 1) * LANE_GAP;
  const axisY = Math.round(lanesBottom + 8) + 0.5;
  const height = axisY + AXIS_H;
  const plotL = gutter;
  const plotR = Math.max(plotL + 40, width - PAD_R);
  const plotW = plotR - plotL;
  const bw = plotW / Math.max(1, n);
  const cx = (ply: number) => plotL + (ply - 0.5) * bw;
  const nodeName = (sq: Square) => (compact ? `${DIMENSION_CODES[dimOf(sq)]} ${coordName(sq)}` : squareLabel(sq));

  const step = X_STEPS.find((s) => s * bw >= 30) ?? 1000;
  const xTicks: number[] = [];
  if (n > 0) {
    // Mark the first half-move too, unless the first regular tick would crowd it.
    if (step >= 5 || step >= n) xTicks.push(1);
    for (let p = step; p <= n; p += step) if (p > 1 || !xTicks.includes(1)) xTicks.push(p);
  }
  const sel = selectedPly !== null && selectedPly >= 1 && selectedPly <= n ? selectedPly : null;

  /* --------------------------- interaction -------------------------- */
  const plyAt = (clientX: number, target: Element): number | null => {
    if (n === 0) return null;
    const x = clientX - target.getBoundingClientRect().left;
    if (x < plotL - 6 || x > plotR + 6) return null;
    return Math.min(n, Math.max(1, Math.ceil((x - plotL) / bw)));
  };

  const readout = (ply: number): string => {
    const r = records[ply - 1];
    if (!r) return '';
    const parts = [`Ply ${ply}, ${PLAYER_NAMES[r.player]} ${r.player === humanColor ? '(you)' : '(AI)'}: ${r.description}`];
    parts.push(`${objectives.map((sq, i) => `${squareLabel(sq)} ${ownerWord(r.objectivesAfter[i])}`).join(', ')}.`);
    return parts.join(' ');
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (n === 0) return;
    const clamp = (p: number) => Math.min(n, Math.max(1, p));
    const base = clamp(hover ?? selectedPly ?? n);
    let next: number;
    switch (e.key) {
      case 'ArrowRight':
        next = hover === null ? base : clamp(base + 1);
        break;
      case 'ArrowLeft':
        next = hover === null ? base : clamp(base - 1);
        break;
      case 'Home':
        next = 1;
        break;
      case 'End':
        next = n;
        break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        onSelectPly(base);
        setAnnouncement(`Showing the position after ply ${base} on the boards.`);
        return;
      case 'Escape':
        setHover(null);
        return;
      default:
        return;
    }
    e.preventDefault();
    setHover(next);
    setAnnouncement(readout(next));
  };

  const onPointerMove = (e: PointerEvent<SVGSVGElement>) => setHover(plyAt(e.clientX, e.currentTarget));
  const onClick = (e: MouseEvent<SVGSVGElement>) => {
    const p = plyAt(e.clientX, e.currentTarget);
    if (p !== null) onSelectPly(p);
  };

  /* ----------------------------- tooltip ---------------------------- */
  const hoverRec = hover !== null ? records[hover - 1] : undefined;
  const tipW = Math.max(180, Math.min(260, width - 8));
  let tipLeft = 0;
  if (hover !== null) {
    const x = cx(hover);
    tipLeft = x + 18;
    if (tipLeft + tipW > width) tipLeft = x - 18 - tipW;
    tipLeft = Math.max(0, Math.min(width - tipW, tipLeft));
  }

  const summary = `Game flow chart: who held each of the ${k} objective nodes across ${n} half-moves.`;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-fg-2">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <HoldKey player={0} />
            Blue holds the node
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <HoldKey player={1} />
            Purple holds the node
          </span>
        </div>
      </div>

      <div
        ref={ref}
        tabIndex={0}
        role="group"
        aria-roledescription="chart"
        aria-label={`${summary} Use the left and right arrow keys to inspect half-moves; press Enter to show that position on the boards.`}
        onKeyDown={onKeyDown}
        onBlur={() => setHover(null)}
        className="relative w-full rounded-[4px]"
        style={{ height }}
      >
        {width > 0 && (
          <svg
            width={width}
            height={height}
            aria-hidden
            className="absolute inset-0 block cursor-crosshair touch-pan-y select-none"
            onPointerMove={onPointerMove}
            onPointerLeave={() => setHover(null)}
            onClick={onClick}
          >
            {/* Section caption */}
            <text x={0} y={lanesTop - 16} fontSize={10.5} fontWeight={600} letterSpacing="0.12em" fill={LABEL_TEXT}>
              NODE CONTROL
            </text>

            {/* Objective control lanes: Blue holds above the baseline, Purple holds below */}
            {objectives.map((sq, i) => {
              const cy = laneY(i);
              return (
                <g key={sq}>
                  <path d={diamondPath(4.5, cy, 4)} fill={ACCENT} />
                  <text x={14} y={cy + 4} fontSize={11.5} fill={STRONG_TEXT}>
                    {nodeName(sq)}
                  </text>
                  <line x1={plotL} x2={plotR} y1={cy} y2={cy} stroke={AXIS_COLOR} strokeWidth={1} shapeRendering="crispEdges" />
                  {runs[i].map((r) =>
                    r.owner === 0 || r.owner === 1 ? (
                      <rect
                        key={r.start}
                        x={plotL + (r.start - 1) * bw}
                        y={r.owner === 0 ? cy - 1.5 - BAR_H : cy + 1.5}
                        width={Math.max(1, (r.end - r.start + 1) * bw)}
                        height={BAR_H}
                        rx={1.5}
                        fill={TEAM_COLORS[r.owner]}
                      />
                    ) : null,
                  )}
                </g>
              );
            })}

            {/* Half-move axis */}
            <line x1={plotL} x2={plotR} y1={axisY} y2={axisY} stroke={GRID_COLOR} strokeWidth={1} shapeRendering="crispEdges" />
            {xTicks.map((p) => (
              <g key={p}>
                <line x1={cx(p)} x2={cx(p)} y1={axisY} y2={axisY + 4} stroke={AXIS_COLOR} strokeWidth={1} />
                <text x={cx(p)} y={axisY + 17} textAnchor="middle" fontSize={11} fill={LABEL_TEXT} className="font-mono">
                  {p}
                </text>
              </g>
            ))}
            <text x={0} y={axisY + 17} fontSize={11} fill={LABEL_TEXT}>
              Half-move
            </text>

            {/* Pinned half-move */}
            {sel !== null && (
              <g pointerEvents="none">
                <line x1={cx(sel)} x2={cx(sel)} y1={lanesTop - 8} y2={axisY} stroke={ACCENT} strokeWidth={1.5} />
                <path d={`M${cx(sel) - 5} ${lanesTop - 16}L${cx(sel) + 5} ${lanesTop - 16}L${cx(sel)} ${lanesTop - 8}Z`} fill={ACCENT} />
              </g>
            )}

            {/* Crosshair */}
            {hover !== null && (
              <g pointerEvents="none">
                {bw >= 6 && (
                  <rect
                    x={plotL + (hover - 1) * bw}
                    y={lanesTop - LANE_H / 2}
                    width={bw}
                    height={lanesBottom - lanesTop + LANE_H / 2}
                    fill="var(--text)"
                    fillOpacity={0.05}
                  />
                )}
                <line x1={cx(hover)} x2={cx(hover)} y1={lanesTop - LANE_H / 2} y2={axisY} stroke="var(--text-3)" strokeWidth={1} />
              </g>
            )}
          </svg>
        )}

        {hoverRec && width > 0 && (
          <FlowTooltip
            rec={hoverRec}
            objectives={objectives}
            humanColor={humanColor}
            left={tipLeft}
            width={tipW}
          />
        )}
        <div className="sr-only" aria-live="polite">
          {announcement}
        </div>
      </div>
    </div>
  );
});
