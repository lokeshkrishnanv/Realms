/**
 * Shared typographic parts of the Test Lab: report sections, footnotes, data
 * tables, piece / node labels and run status marks.
 */
import { Table } from 'lucide-react';
import { Fragment, type ReactNode } from 'react';
import { squareLabel } from '../../engine/board';
import type { RunStatus } from '../../lab/types';
import { DIFFICULTY_LABELS, PIECE_NAMES, type Difficulty, type PieceType } from '../../types/game';
import { NodeMark } from '../Board/BoardShell';
import { PieceToken } from '../Piece/PieceToken';
import { Button } from '../ui';

/** Horizontal padding shared by every band of the report sheet. */
export const SHEET_X = 'px-5 sm:px-7';

/** The report's sections, in order. Numbers and titles are defined once, here. */
export const REPORT_SECTIONS = {
  outcome: { n: '01', title: 'Outcome', summary: 'Win rates for Blue and Purple, draws, the first-mover split and how matches ended.' },
  findings: { n: '02', title: 'Balance findings', summary: 'Heuristic checks for imbalance, each qualified by the sample size.' },
  length: { n: '03', title: 'Match length', summary: 'Average, median and extremes, with the distribution by outcome.' },
  abilities: { n: '04', title: 'Abilities, tempo and search', summary: 'Dimension shifts, Ram pushes, Warden shields and captures per match, by side.' },
  recruitment: {
    n: '05',
    title: 'Recruitment',
    summary: 'Pieces recruited per match and by type, how many matches used it, and how those matches ended against the rest.',
  },
  nodes: { n: '06', title: 'Objective nodes', summary: 'How often each node changed hands, and who held it.' },
  captures: { n: '07', title: 'Captured pieces', summary: 'Which piece types were lost, by colour, and how many pieces were left.' },
  actions: { n: '08', title: 'Piece action share', summary: 'Which pieces made the moves, against their share of the army.' },
  matches: { n: '09', title: 'Matches', summary: 'Every match of the run, sortable, each with a move-by-move replay.' },
} as const;

export type ReportSectionKey = keyof typeof REPORT_SECTIONS;

export const sectionId = (key: ReportSectionKey) => `lab-sec-${key}`;

/** A numbered report section: "03  Match length". */
export function ReportSection({
  section,
  action,
  children,
  className = '',
}: {
  section: ReportSectionKey;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const { n, title } = REPORT_SECTIONS[section];
  const id = sectionId(section);
  return (
    <section aria-labelledby={id} className={`@container min-w-0 ${className}`}>
      <div className="mb-5 flex min-h-8 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h3 id={id} className="flex items-baseline gap-3 text-fg">
          <span aria-hidden className="num text-xs text-fg-3">
            {n}
          </span>
          <span className="display text-[19px] font-medium leading-tight">{title}</span>
        </h3>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Small uppercase label for a block inside a section. */
export function SubHead({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <h4 className={`eyebrow mb-3 ${className}`}>{children}</h4>;
}

/** Explanatory footnote under a figure. */
export function Note({ children, className = 'mt-5' }: { children: ReactNode; className?: string }) {
  return <p className={`max-w-[75ch] text-xs leading-5 text-fg-3 ${className}`}>{children}</p>;
}

/** Switches a figure to its table equivalent. */
export function TableToggle({ on, onToggle, what }: { on: boolean; onToggle: () => void; what: string }) {
  return (
    <Button
      size="sm"
      variant={on ? 'secondary' : 'ghost'}
      icon={Table}
      onClick={onToggle}
      aria-pressed={on}
      title={on ? `Show the ${what} as a chart` : `Show the ${what} as a table`}
      className="max-sm:h-9"
    >
      Table
    </Button>
  );
}

/** A plain data table: first column as row headers, numbers right-aligned in mono. */
export function DataTable({ head, rows, caption }: { head: string[]; rows: ReactNode[][]; caption: string }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-[13px]">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-line-strong text-[11px] text-fg-3">
            {head.map((h, i) => (
              <th key={h} scope="col" className={`pb-2 font-medium ${i === 0 ? 'pr-3 text-left' : 'pl-3 text-right'}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-line">
              {r.map((c, j) =>
                j === 0 ? (
                  <th key={j} scope="row" className="py-2 pr-3 text-left font-normal text-fg-2">
                    {c}
                  </th>
                ) : (
                  <td key={j} className="num py-2 pl-3 text-right text-fg">
                    {c}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The piece in both colours: for figures that combine both sides. */
export function PiecePair({ type, size = '1.375rem' }: { type: PieceType; size?: string }) {
  return (
    <span aria-hidden className="inline-flex shrink-0 items-end">
      <PieceToken type={type} owner={0} size={size} shadow={false} />
      <PieceToken type={type} owner={1} size={size} shadow={false} className="-ml-1" />
    </span>
  );
}

export function PieceLabel({ type }: { type: PieceType }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <PiecePair type={type} />
      <span className="truncate">{PIECE_NAMES[type]}</span>
    </span>
  );
}

/** Objective node name with the brass node mark. */
export function NodeLabel({ square }: { square: number }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <NodeMark className="shrink-0" />
      <span className="truncate">{squareLabel(square)}</span>
    </span>
  );
}

/** "Blue Hard vs Purple Medium" with the team names as team indicators. */
export function Matchup({ blue, purple }: { blue: Difficulty; purple: Difficulty }) {
  return (
    <>
      <span className="text-team-blue">Blue</span> {DIFFICULTY_LABELS[blue]} <span className="text-fg-3">vs</span>{' '}
      <span className="text-team-purple">Purple</span> {DIFFICULTY_LABELS[purple]}
    </>
  );
}

const STATUS_META: Record<RunStatus, { label: string; tone: string }> = {
  running: { label: 'Live', tone: 'text-accent' },
  completed: { label: 'Completed', tone: 'text-good' },
  stopped: { label: 'Stopped early', tone: 'text-fg-2' },
  failed: { label: 'Failed', tone: 'text-bad' },
};

/** Run status as a small dot and word in the status colour. */
export function StatusMark({ status }: { status: RunStatus }) {
  const m = STATUS_META[status];
  return (
    <span className={`inline-flex items-center gap-1.5 ${m.tone}`}>
      <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />
      {m.label}
    </span>
  );
}

/**
 * Joins inline facts with a middle dot. Each fact wraps as a unit (it breaks
 * inside only if it is longer than a whole line), and its separator stays at
 * the end of the line it closes, so narrow screens never split "Fast / budget".
 */
export function Facts({ items, className = '' }: { items: ReactNode[]; className?: string }) {
  const shown = items.filter((x) => x !== null && x !== false && x !== undefined && x !== '');
  return (
    <span className={className}>
      {shown.map((x, i) => {
        const more = i < shown.length - 1;
        return (
          <Fragment key={i}>
            <span className="inline-block">
              {x}
              {more && (
                <>
                  <span aria-hidden className="pl-1.5 pr-[3px] text-fg-3">
                    ·
                  </span>
                  <span className="sr-only">,</span>
                </>
              )}
            </span>
            {more && ' '}
          </Fragment>
        );
      })}
    </span>
  );
}
