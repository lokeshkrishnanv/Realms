/**
 * Typesetting for the player manual: chapters, numbered clauses, notes,
 * illustrated plates and the diagram boards inside them.
 *
 * Nothing in here knows a game rule - diagrams receive engine-computed squares.
 */
import { Layers } from 'lucide-react';
import {
  Children,
  Component,
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ErrorInfo,
  type ReactNode,
  type RefObject,
} from 'react';
import { FILE_LETTERS, coordName, dimOf, fileOf, rankOf } from '../../engine/board';
import { DIMENSION_CODES, DIMENSION_NAMES, PLAYER_NAMES, type Dimension, type Player, type Square } from '../../types/game';
import { NodeMark } from '../Board/BoardShell';
import { MiniBoard, type MiniBoardProps } from '../Board/MiniBoard';
import { sectionNumber, type RuleSectionMeta } from './rulesNav';

/* ------------------------------ Chapter ------------------------------ */

/** Chapter number of the section being rendered (used for clause and figure numbers). */
const ChapterContext = createContext(0);

/** Reading measure for running text. */
export const MEASURE = 'max-w-[68ch]';

/** Gives a small Segmented control 36px touch targets on phones. */
export const TOUCH_SEGMENTS = '[&>button]:min-h-9 [&>button]:min-w-9 [&>button]:justify-center sm:[&>button]:min-h-0 sm:[&>button]:min-w-0';

export function RuleSection({
  section,
  title,
  lead,
  children,
}: {
  section: RuleSectionMeta;
  /** A title that depends on the rules (e.g. "The seven pieces"); defaults to the section's own. */
  title?: string;
  lead?: ReactNode;
  children: ReactNode;
}) {
  const n = sectionNumber(section);
  return (
    <ChapterContext.Provider value={n}>
      <section
        id={section.id}
        aria-labelledby={`${section.id}-title`}
        className="scroll-mt-[calc(var(--topbar-h)+1.5rem)] border-t border-line pt-10 sm:pt-14"
      >
        <header className={`mb-8 sm:mb-10 ${MEASURE}`}>
          <p className="num text-[12px] tracking-[0.08em] text-fg-3" aria-hidden>
            {String(n).padStart(2, '0')}
          </p>
          <h2
            id={`${section.id}-title`}
            tabIndex={-1}
            className="display mt-1.5 text-[22px] font-medium leading-[1.2] text-fg outline-none sm:text-[24px]"
          >
            <span className="sr-only">Chapter {n}: </span>
            {title ?? section.title}
          </h2>
          {lead && <p className="mt-3 text-[16px] leading-[1.65] text-fg-2">{lead}</p>}
        </header>
        <div className="space-y-10 sm:space-y-12">{children}</div>
      </section>
    </ChapterContext.Provider>
  );
}

/** A titled part of a chapter. */
export function SubSection({ title, id, children, className = '' }: { title: ReactNode; id?: string; children: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <h3 id={id} className="display mb-4 text-[18px] font-medium leading-snug text-fg">
        {title}
      </h3>
      {children}
    </div>
  );
}

/** Running text at reading measure. */
export function Prose({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`${MEASURE} space-y-3 text-[15px] leading-[1.65] text-fg-2 [&_strong]:font-medium [&_strong]:text-fg ${className}`}>
      {children}
    </div>
  );
}

/* ------------------------------ Clauses ----------------------------- */

/**
 * Numbered rule clauses ("4.1", "4.2" ...), the backbone of the manual.
 * Each child is one clause; key phrases go in <strong>.
 */
export function Clauses({ children, start = 1, className = '' }: { children: ReactNode; start?: number; className?: string }) {
  const chapter = useContext(ChapterContext);
  const items = Children.toArray(children);
  return (
    <ol className={`${MEASURE} space-y-3.5 ${className}`}>
      {items.map((child, i) => (
        <li key={i} className="grid grid-cols-[2.6rem_minmax(0,1fr)] items-baseline">
          <span className="num text-[12px] text-fg-3" aria-hidden>
            {chapter}.{start + i}
          </span>
          <div className="text-[15px] leading-[1.65] text-fg-2 [&_strong]:font-medium [&_strong]:text-fg">{child}</div>
        </li>
      ))}
    </ol>
  );
}

/* ------------------------------- Notes ------------------------------ */

const NOTE_TONES = {
  neutral: { bar: 'border-line-strong', title: 'text-fg-3' },
  key: { bar: 'border-accent', title: 'text-accent-strong' },
  warn: { bar: 'border-bad/70', title: 'text-bad' },
} as const;

export type NoteTone = keyof typeof NOTE_TONES;

/** A marginal note: a hairline rule, a small label and a short paragraph. */
export function Note({
  tone = 'neutral',
  title,
  children,
  className = '',
}: {
  tone?: NoteTone;
  title?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const t = NOTE_TONES[tone];
  return (
    <div role="note" className={`${MEASURE} border-l-2 ${t.bar} py-0.5 pl-4 ${className}`}>
      {title && <p className={`eyebrow mb-1 ${t.title}`}>{title}</p>}
      <div className="text-[14px] leading-[1.6] text-fg-2 [&_strong]:font-medium [&_strong]:text-fg">{children}</div>
    </div>
  );
}

/* ------------------------------- Plates ----------------------------- */

/**
 * An illustrated plate: optional controls, the illustration, and a numbered
 * caption ("Fig. 4.2") with the key to its markers.
 */
export function Plate({
  n,
  title,
  caption,
  legend,
  header,
  controls,
  children,
  className = '',
}: {
  /** Figure number within the chapter. */
  n: number;
  title: ReactNode;
  caption?: ReactNode;
  legend?: ReactNode;
  /** A heading row above the illustration (e.g. what the plate shows and its status). */
  header?: ReactNode;
  controls?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const chapter = useContext(ChapterContext);
  return (
    <figure className={`panel flex min-w-0 flex-col ${className}`}>
      {header && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-b border-line px-3 py-3 sm:px-5">
          {header}
        </div>
      )}
      {controls && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 border-b border-line px-3 py-3 sm:px-5">{controls}</div>
      )}
      <div className="flex-1 px-3 py-4 sm:px-6 sm:py-6">{children}</div>
      <figcaption className="border-t border-line px-3 py-3.5 sm:px-5">
        {/* A caption keeps a reading measure even when the plate is wide. */}
        <p className="max-w-[78ch] text-[13px] leading-[1.6] text-fg-2">
          <span className="num mr-2 text-[11px] uppercase tracking-[0.1em] text-fg-3">
            Fig. {chapter}.{n}
          </span>
          <span className="font-medium text-fg">{title}</span>
          {caption && <> {caption}</>}
        </p>
        {legend && <div className="mt-2.5">{legend}</div>}
      </figcaption>
    </figure>
  );
}

/* ------------------------------ Markers ----------------------------- */

/**
 * Diagram markers are inked for the board they sit on, not for the page theme:
 * the pale Surface takes the light palette and the dark Shadow takes the dark
 * one, so every marker keeps its contrast in both themes. The vocabulary
 * matches the play board: ink dots, ink capture rings, a brass shift ring.
 */
export const BOARD_INK: Record<Dimension, string> = { 0: 'theme-light', 1: 'theme-dark' };

export type MarkKind = 'move' | 'capture' | 'blocked' | 'shift' | 'highlight' | 'push' | 'pushed' | 'gate' | 'deploy';

export function MarkerGlyph({ kind, angle = 0 }: { kind: MarkKind; /** Screen direction of a push, clockwise from up. */ angle?: number }) {
  // A push is drawn as on the play board: an arrow in a soft disc where the piece lands, and a
  // chevron at the edge of the piece being pushed, both pointing the way it travels.
  const turn = angle ? `rotate(${angle} 50 50)` : undefined;
  return (
    <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden>
      {kind === 'move' && <circle cx="50" cy="50" r="13" fill="var(--text)" fillOpacity="0.55" />}
      {kind === 'push' && (
        <g transform={turn}>
          <circle cx="50" cy="50" r="27" fill="var(--text)" fillOpacity="0.13" stroke="var(--text)" strokeOpacity="0.5" strokeWidth="2.5" />
          <path
            d="M50 64.5 L50 37.8 M39 48.3 L50 37.2 L61 48.3"
            fill="none"
            stroke="var(--text)"
            strokeOpacity="0.82"
            strokeWidth="5.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      )}
      {kind === 'pushed' && (
        <g transform={turn}>
          <path d="M38 17 L50 6 L62 17" fill="none" stroke="var(--bg-elev)" strokeOpacity="0.75" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M38 17 L50 6 L62 17" fill="none" stroke="var(--text)" strokeOpacity="0.9" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      )}
      {kind === 'gate' && (
        <rect x="6" y="6" width="88" height="88" fill="var(--accent)" fillOpacity="0.1" stroke="var(--accent)" strokeWidth="6" strokeDasharray="14 9" />
      )}
      {kind === 'capture' && (
        <circle cx="50" cy="50" r="42" fill="none" stroke="var(--text)" strokeOpacity="0.72" strokeWidth="6" />
      )}
      {kind === 'deploy' && (
        <>
          {/* The play board's deployment marker: a brass plus in a dashed circle. */}
          <circle cx="50" cy="50" r="27" fill="var(--accent)" fillOpacity="0.16" stroke="var(--accent)" strokeWidth="4" strokeDasharray="8 6" />
          <path d="M50 38 L50 62 M38 50 L62 50" stroke="var(--accent)" strokeWidth="6" strokeLinecap="round" />
        </>
      )}
      {kind === 'blocked' && (
        <>
          <path d="M33 33 L67 67 M67 33 L33 67" stroke="var(--bg-elev)" strokeOpacity="0.75" strokeWidth="15" strokeLinecap="round" />
          <path d="M33 33 L67 67 M67 33 L33 67" stroke="var(--bad)" strokeWidth="8" strokeLinecap="round" />
        </>
      )}
      {kind === 'shift' && (
        <>
          {/* The play board's shift marker, a pale brass disc with the layers mark, drawn a little larger for small diagrams. */}
          <circle cx="50" cy="50" r="26" fill="var(--accent)" fillOpacity="0.16" stroke="var(--accent)" strokeWidth="5" />
          <Layers x={33} y={33} width={34} height={34} color="var(--accent)" strokeWidth={2.25} />
        </>
      )}
      {kind === 'highlight' && (
        <rect
          x="4"
          y="4"
          width="92"
          height="92"
          fill="var(--accent)"
          fillOpacity="0.16"
          stroke="var(--accent)"
          strokeOpacity="0.9"
          strokeWidth="5"
        />
      )}
    </svg>
  );
}

/* ------------------------------ Diagrams ---------------------------- */

/** Shared empty marker list (never mutated), so defaults keep a stable identity between renders. */
const NO_SQUARES: readonly Square[] = [];

/** Row/column of a square in MiniBoard's display grid (row 0 = top), mirroring MiniBoard's own layout. */
function displayCell(square: Square, flipped: boolean): { row: number; col: number } {
  const file = fileOf(square);
  const rank = rankOf(square);
  return flipped ? { row: rank, col: 7 - file } : { row: 7 - rank, col: file };
}

/** A set of squares on one board as one grid rectangle when it forms one, else as single cells. */
function blockShape(squares: readonly Square[], dimension: Dimension, flipped: boolean) {
  const cells = squares.filter((s) => dimOf(s) === dimension).map((s) => displayCell(s, flipped));
  if (cells.length === 0) return null;
  const rows = cells.map((c) => c.row);
  const cols = cells.map((c) => c.col);
  const r0 = Math.min(...rows);
  const r1 = Math.max(...rows);
  const c0 = Math.min(...cols);
  const c1 = Math.max(...cols);
  const solid = cells.length === (r1 - r0 + 1) * (c1 - c0 + 1);
  return solid ? { rect: { r0, r1, c0, c1 }, cells: [] } : { rect: null, cells };
}

/** Distance of MiniBoard's square grid from the left, right and bottom edges of the board frame. */
interface GridInsets {
  left: number;
  right: number;
  bottom: number;
}

/**
 * Measures where MiniBoard's 8 x 8 square grid sits inside its frame. Only the
 * frame insets are stored (they do not change with the board's width), and the
 * overlay is anchored with left/right/bottom plus a 1:1 aspect ratio, so it stays
 * aligned through resizes, zoom and print without re-measuring. Null when the
 * grid cannot be found - callers then fall back to MiniBoard's own markers.
 */
function useSquareGridInsets(wrap: RefObject<HTMLDivElement | null>): GridInsets | null {
  const [insets, setInsets] = useState<GridInsets | null>(null);
  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const measure = () => {
      const grid = el.firstElementChild?.querySelector<HTMLElement>('.grid-cols-8');
      const outer = el.getBoundingClientRect();
      const inner = grid?.getBoundingClientRect();
      if (!grid || !inner || inner.width === 0 || Math.abs(inner.width - inner.height) > 1) {
        setInsets(null);
        return;
      }
      const next = { left: inner.left - outer.left, right: outer.right - inner.right, bottom: outer.bottom - inner.bottom };
      setInsets((prev) =>
        prev &&
        Math.abs(prev.left - next.left) < 0.5 &&
        Math.abs(prev.right - next.right) < 0.5 &&
        Math.abs(prev.bottom - next.bottom) < 0.5
          ? prev
          : next,
      );
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    // Only needed if the frame itself changes (e.g. late font loading); cheap either way.
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [wrap]);
  return insets;
}

export interface DiagramBoardProps extends Omit<MiniBoardProps, 'dots' | 'crosses' | 'highlight' | 'zone' | 'showTitle'> {
  /** Accessible description of the whole diagram. */
  label: string;
  /** Small note beside the board's name, e.g. "before". */
  note?: ReactNode;
  /** Hide the board-name line above the diagram. */
  bare?: boolean;
  caption?: ReactNode;
  /** Empty squares the piece can move to. */
  dots?: readonly Square[];
  /** Enemy pieces that can be captured: ringed, as on the play board. */
  rings?: readonly Square[];
  /** Squares the piece may not use. */
  crosses?: readonly Square[];
  /** Dimension-shift destinations: the play board's brass shift ring. */
  shifts?: readonly Square[];
  /** Squares to frame (a move's from and to squares, a coordinate). */
  highlight?: readonly Square[];
  /** Squares covered by an active shield. */
  zone?: readonly Square[];
  /** Ram pushes: the piece on `from` would be driven onto `to`. */
  pushes?: readonly { from: Square; to: Square }[];
  /** The squares around a Shifter that form its gate (drawn as a dashed brass outline). */
  gate?: readonly Square[];
  /** Squares a recruit may be deployed on (the play board's brass plus). */
  deploys?: readonly Square[];
}

const NO_PUSHES: readonly { from: Square; to: Square }[] = [];

/**
 * A MiniBoard drawn as part of a plate: the board's name above it, an optional
 * sub-caption below, and every marker drawn on an overlay aligned with its
 * squares, so markers stay legible on top of the pieces on both boards.
 */
export function DiagramBoard({
  label,
  note,
  bare = false,
  caption,
  className = '',
  dots = NO_SQUARES,
  crosses = NO_SQUARES,
  rings = NO_SQUARES,
  shifts = NO_SQUARES,
  highlight = NO_SQUARES,
  zone = NO_SQUARES,
  zoneOwner = 0,
  pushes = NO_PUSHES,
  gate = NO_SQUARES,
  deploys = NO_SQUARES,
  showCoordinates = true,
  ...board
}: DiagramBoardProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const box = useSquareGridInsets(wrapRef);
  const { dimension, flipped = false } = board;

  const marks = useMemo(() => {
    const here = (s: Square) => dimOf(s) === dimension;
    const out: { square: Square; kind: MarkKind; angle?: number }[] = [];
    for (const square of highlight) if (here(square)) out.push({ square, kind: 'highlight' });
    for (const square of dots) if (here(square)) out.push({ square, kind: 'move' });
    for (const square of rings) if (here(square)) out.push({ square, kind: 'capture' });
    for (const square of shifts) if (here(square)) out.push({ square, kind: 'shift' });
    for (const square of crosses) if (here(square)) out.push({ square, kind: 'blocked' });
    for (const square of deploys) if (here(square)) out.push({ square, kind: 'deploy' });
    for (const p of pushes) {
      if (!here(p.from) || !here(p.to)) continue;
      // Screen direction of the push (clockwise from up), as on the play board.
      const a = displayCell(p.from, flipped);
      const b = displayCell(p.to, flipped);
      const angle = (Math.atan2(Math.sign(b.col - a.col), -Math.sign(b.row - a.row)) * 180) / Math.PI;
      out.push({ square: p.to, kind: 'push', angle }, { square: p.from, kind: 'pushed', angle });
    }
    return out;
  }, [highlight, dots, rings, shifts, crosses, deploys, pushes, dimension, flipped]);

  /** The shield zone as one rectangle when it is one (it always is on the board), else per square. */
  const zoneShape = useMemo(() => blockShape(zone, dimension, flipped), [zone, dimension, flipped]);
  /** The Shifter gate: the block of squares around the Shifter (the Shifter's own square included). */
  const gateShape = useMemo(() => blockShape(gate, dimension, flipped), [gate, dimension, flipped]);

  const zoneTone = zoneOwner === 0 ? 'border-team-blue bg-team-blue/25' : 'border-team-purple bg-team-purple/25';
  const gateTone = 'border-2 border-dashed border-accent bg-accent/10';
  const hasOverlay = marks.length > 0 || zoneShape !== null || gateShape !== null || showCoordinates;

  return (
    <div className={`min-w-0 ${className}`}>
      {!bare && (
        <div className="mb-2 flex items-baseline justify-between gap-3">
          <span className="display text-[15px] font-medium leading-none text-fg">{DIMENSION_NAMES[dimension]}</span>
          {note && <span className="truncate text-[12px] leading-none text-fg-3">{note}</span>}
        </div>
      )}
      <div ref={wrapRef} role="img" aria-label={label} className="relative">
        <MiniBoard
          {...board}
          showTitle={false}
          showCoordinates={showCoordinates && !box}
          zoneOwner={zoneOwner}
          dots={box ? undefined : [...dots, ...rings, ...shifts]}
          crosses={box ? undefined : [...crosses]}
          highlight={box ? undefined : [...highlight]}
          zone={box ? undefined : [...zone]}
        />
        {box && hasOverlay && (
          <div
            aria-hidden
            className={`pointer-events-none absolute grid aspect-square grid-cols-8 grid-rows-8 ${BOARD_INK[dimension]}`}
            style={{ left: box.left, right: box.right, bottom: box.bottom }}
          >
            {/* Coordinates, inked for the board like the markers so they read on the pale and the dark board alike. */}
            {showCoordinates &&
              Array.from({ length: 8 }, (_, i) => (
                <span key={`rank-${i}`} className="relative" style={{ gridRow: i + 1, gridColumn: 1 }}>
                  <span className="num absolute left-[7%] top-[5%] text-[8px] leading-none text-fg opacity-85 sm:text-[9px]">
                    {flipped ? i + 1 : 8 - i}
                  </span>
                </span>
              ))}
            {showCoordinates &&
              Array.from({ length: 8 }, (_, i) => (
                <span key={`file-${i}`} className="relative" style={{ gridRow: 8, gridColumn: i + 1 }}>
                  <span className="num absolute bottom-[5%] right-[8%] text-[8px] leading-none text-fg opacity-85 sm:text-[9px]">
                    {FILE_LETTERS[flipped ? 7 - i : i]}
                  </span>
                </span>
              ))}
            {zoneShape?.rect && (
              <span
                className={`border-2 ${zoneTone}`}
                style={{
                  gridRow: `${zoneShape.rect.r0 + 1} / ${zoneShape.rect.r1 + 2}`,
                  gridColumn: `${zoneShape.rect.c0 + 1} / ${zoneShape.rect.c1 + 2}`,
                }}
              />
            )}
            {zoneShape?.cells.map(({ row, col }) => (
              <span key={`z-${row}-${col}`} className={zoneTone} style={{ gridRow: row + 1, gridColumn: col + 1 }} />
            ))}
            {gateShape?.rect && (
              <span
                className={`rounded-[2px] ${gateTone}`}
                style={{
                  gridRow: `${gateShape.rect.r0 + 1} / ${gateShape.rect.r1 + 2}`,
                  gridColumn: `${gateShape.rect.c0 + 1} / ${gateShape.rect.c1 + 2}`,
                }}
              />
            )}
            {gateShape?.cells.map(({ row, col }) => (
              <span key={`g-${row}-${col}`} className={gateTone} style={{ gridRow: row + 1, gridColumn: col + 1 }} />
            ))}

            {marks.map(({ square, kind, angle }) => {
              const { row, col } = displayCell(square, flipped);
              return (
                <span key={`${kind}-${square}-${angle ?? 0}`} className="relative" style={{ gridRow: row + 1, gridColumn: col + 1 }}>
                  <MarkerGlyph kind={kind} angle={angle} />
                </span>
              );
            })}
          </div>
        )}
      </div>
      {caption && <p className="mt-2.5 text-[13px] leading-[1.55] text-fg-2">{caption}</p>}
    </div>
  );
}

/* ------------------------------- Legend ----------------------------- */

export type LegendKey = 'move' | 'capture' | 'blocked' | 'shift' | 'zone' | 'node' | 'highlight' | 'push' | 'gate' | 'deploy';

const LEGEND_TEXT: Record<LegendKey, string> = {
  move: 'Legal move',
  capture: 'Capture',
  blocked: 'Not allowed',
  shift: 'Shift destination',
  zone: 'Shield zone',
  node: 'Objective node',
  highlight: 'Marked square',
  push: 'Push: where the piece is driven',
  gate: 'Next to the Shifter',
  deploy: 'Deployment square',
};

const SQUARE_TONE: Record<Dimension, { light: string; dark: string }> = {
  0: { light: 'sq-surface-light', dark: 'sq-surface-dark' },
  1: { light: 'sq-shadow-light', dark: 'sq-shadow-dark' },
};

/** One square of a board with a marker on it, drawn exactly as on the diagrams. */
export function MarkerSwatch({
  kind,
  dimension,
  zoneOwner = 0,
  className = 'h-4 w-4',
}: {
  kind: LegendKey;
  dimension: Dimension;
  zoneOwner?: Player;
  className?: string;
}) {
  // A shift lands on the other board, so its swatch is a square of the other board.
  const dim: Dimension = kind === 'shift' ? (dimension === 0 ? 1 : 0) : dimension;
  const tone = kind === 'node' ? SQUARE_TONE[dim].dark : SQUARE_TONE[dim].light;
  return (
    <span className={`relative inline-block shrink-0 overflow-hidden rounded-[2px] ${tone} ${BOARD_INK[dim]} ${className}`} aria-hidden>
      {kind === 'zone' && (
        <span className={`absolute inset-0 border ${zoneOwner === 0 ? 'border-team-blue bg-team-blue/25' : 'border-team-purple bg-team-purple/25'}`} />
      )}
      {kind === 'node' && (
        <>
          <span className="objective-node absolute inset-[12%]" />
          <span className="absolute inset-0 grid place-items-center text-[9px] leading-none">
            <NodeMark />
          </span>
        </>
      )}
      {kind !== 'zone' && kind !== 'node' && <MarkerGlyph kind={kind} />}
    </span>
  );
}

/** Key for the diagram markers. Swatches are drawn with the diagrams' own marker glyphs. */
export function DiagramLegend({
  keys,
  dimension = 0,
  zoneOwner = 0,
  labels,
  className = '',
}: {
  keys: readonly LegendKey[];
  dimension?: Dimension;
  zoneOwner?: Player;
  /** Override the default wording of individual keys. */
  labels?: Partial<Record<LegendKey, ReactNode>>;
  className?: string;
}) {
  return (
    <ul className={`flex flex-wrap gap-x-5 gap-y-1.5 text-[12px] text-fg-3 ${className}`} aria-label="Key">
      {keys.map((k) => (
        <li key={k} className="flex items-center gap-2">
          <MarkerSwatch kind={k} dimension={dimension} zoneOwner={zoneOwner} />
          {labels?.[k] ?? LEGEND_TEXT[k]}
        </li>
      ))}
    </ul>
  );
}

/* --------------------------- Error boundary -------------------------- */

/**
 * Keeps one section's failure (e.g. an engine change that makes an example
 * position invalid) from taking down the whole manual - or the app.
 */
export class SectionBoundary extends Component<{ section: RuleSectionMeta; children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(`Rules page: section "${this.props.section.title}" failed to render.`, error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <RuleSection section={this.props.section}>
        <Note tone="warn" title="This chapter could not be generated">
          Its examples are computed by the game engine, which rejected them ({this.state.error.message}). The other chapters
          are unaffected.
        </Note>
      </RuleSection>
    );
  }
}

/* ---------------------------- Inline marks --------------------------- */

/** Objective node in running text: brass diamond, board name, coordinate. */
export function NodeChip({ square, short = false }: { square: Square; short?: boolean }) {
  const dim = dimOf(square);
  return (
    <span className="inline-flex items-baseline gap-1.5 whitespace-nowrap text-fg">
      <NodeMark className="self-center" />
      <span>{short ? DIMENSION_CODES[dim] : DIMENSION_NAMES[dim]}</span>
      <span className="num text-[0.93em]">{coordName(square)}</span>
    </span>
  );
}

/** Compact square reference: "Su D4" / "Sh D4", with the board name spelled out for screen readers. */
export function SquareChip({ square, long = false }: { square: Square; long?: boolean }) {
  const dim = dimOf(square);
  return (
    <span className="num inline-flex items-baseline gap-1 whitespace-nowrap rounded-[4px] border border-line bg-fg/[0.03] px-1.5 text-[12px] leading-[20px] text-fg">
      <span aria-hidden className={dim === 0 ? 'text-dim-surface' : 'text-dim-shadow'}>
        {long ? DIMENSION_NAMES[dim] : DIMENSION_CODES[dim]}
      </span>
      <span className="sr-only">{DIMENSION_NAMES[dim]} </span>
      {coordName(square)}
    </span>
  );
}

/** "Blue" / "Purple" in the team colour. */
export function PlayerName({ player }: { player: Player }) {
  return <span className={`font-medium ${player === 0 ? 'text-team-blue' : 'text-team-purple'}`}>{PLAYER_NAMES[player]}</span>;
}

/** Board name in the board's colour. */
export function BoardName({ dimension }: { dimension: Dimension }) {
  return (
    <span className={`font-medium ${dimension === 0 ? 'text-dim-surface' : 'text-dim-shadow'}`}>{DIMENSION_NAMES[dimension]}</span>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}

/** Move notation snippet. */
export function Notation({ children }: { children: ReactNode }) {
  return (
    <code className="num whitespace-nowrap rounded-[4px] bg-fg/[0.06] px-1.5 py-0.5 text-[12.5px] text-fg">{children}</code>
  );
}
