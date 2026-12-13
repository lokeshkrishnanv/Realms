/**
 * 08 Matches: every match of the current run, filterable and sortable, with a
 * replay ("Watch") for each one.
 */
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Eye } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { SimMatchSummary } from '../../engine/simulation';
import { int, reasonLabel } from '../../lab/format';
import { useLabStore } from '../../lab/labStore';
import { useSpectatorStore } from '../../lab/spectatorStore';
import { configRules } from '../../lab/runView';
import type { LabConfig } from '../../lab/types';
import { PLAYER_NAMES, type ResultReason } from '../../types/game';
import { Badge, Button, PlayerBadge, Segmented, type SegmentOption } from '../ui';
import { CHART_COLORS, Swatch } from './charts';
import { LEGIBLE_SEGMENTS } from './fields';
import { Note, ReportSection } from './parts';
import { FOCUS_IDS, focusSoon, revealWorkspace } from './workspace';

type Filter = 'all' | 'blue' | 'purple' | 'draw';
type SortKey = 'index' | 'plies' | 'captures';

const PAGE_SIZE = 20;

const SHORT_REASON: Record<ResultReason, string> = {
  objectives: 'Objectives',
  elimination: 'Elimination',
  resignation: 'Resignation',
  agreement: 'Agreement',
  repetition: 'Repetition',
  'no-progress': 'No progress',
  stalemate: 'No actions',
  'move-cap': 'Length cap',
  timeout: 'Time',
};

/** Cells hidden on narrow reports (the data stays in the CSV / JSON export). */
const WIDE = 'hidden @xl:table-cell';
/** Hidden until the report is wider still. */
const WIDER = 'hidden @3xl:table-cell';

/** Any ending, or one result reason. */
type Ending = 'any' | ResultReason;

export function MatchTable({ results, config, className = '' }: { results: SimMatchSummary[]; config: LabConfig; className?: string }) {
  const rules = useMemo(() => configRules(config), [config]);
  const label = (r: string) => reasonLabel(r, rules);
  const replay = useSpectatorStore((s) => s.replay);
  const setView = useLabStore((s) => s.setView);
  const [filter, setFilter] = useState<Filter>('all');
  const [ending, setEnding] = useState<Ending>('any');
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'index', dir: 1 });
  const [page, setPage] = useState(0);

  /** How the matches ended, most common first (elimination, objectives, the draw rules, the length cap). */
  const endings = useMemo(() => {
    const c = new Map<ResultReason, number>();
    for (const r of results) c.set(r.reason, (c.get(r.reason) ?? 0) + 1);
    return [...c.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]));
  }, [results]);
  // A reason that no longer occurs (a new run replaced the results) falls back to every ending.
  const activeEnding: Ending = ending !== 'any' && endings.some(([r]) => r === ending) ? ending : 'any';
  const ended = useMemo(() => (activeEnding === 'any' ? results : results.filter((r) => r.reason === activeEnding)), [results, activeEnding]);

  const counts = useMemo(() => {
    const c = { all: ended.length, blue: 0, purple: 0, draw: 0 };
    for (const r of ended) {
      if (r.winner === null) c.draw++;
      else if (r.winner === 0) c.blue++;
      else c.purple++;
    }
    return c;
  }, [ended]);

  const filtered = useMemo(() => {
    const keep = ended.filter((r) =>
      filter === 'all' ? true : filter === 'draw' ? r.winner === null : r.winner === (filter === 'blue' ? 0 : 1),
    );
    const val = (r: SimMatchSummary) => (sort.key === 'index' ? r.index : sort.key === 'plies' ? r.plies : r.stats.captures.total);
    return keep.sort((a, b) => (val(a) - val(b)) * sort.dir || a.index - b.index);
  }, [ended, filter, sort]);

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  const rows = filtered.slice(current * PAGE_SIZE, current * PAGE_SIZE + PAGE_SIZE);

  const option = (value: Filter, name: string, count: number, title: string): SegmentOption<Filter> => ({
    value,
    title,
    label: (
      <span className="whitespace-nowrap">
        {name} <span className="num pl-0.5 text-fg-2">{int(count)}</span>
      </span>
    ),
  });
  const filterOptions: SegmentOption<Filter>[] = [
    option('all', 'All', counts.all, 'Every match'),
    option('blue', 'Blue', counts.blue, 'Matches won by Blue'),
    option('purple', 'Purple', counts.purple, 'Matches won by Purple'),
    option('draw', 'Draws', counts.draw, 'Drawn matches'),
  ];

  const toggleSort = (key: SortKey) => {
    setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: key === 'index' ? 1 : -1 }));
    setPage(0);
  };

  const sortHeader = (key: SortKey, label: string, align: 'left' | 'right' = 'right') => {
    const active = sort.key === key;
    const Icon = !active ? ArrowUpDown : sort.dir === 1 ? ArrowUp : ArrowDown;
    return (
      <th
        scope="col"
        aria-sort={active ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}
        className={`pb-2 font-medium ${align === 'left' ? 'pr-3 text-left' : 'pl-3 text-right'}`}
      >
        <button
          type="button"
          onClick={() => toggleSort(key)}
          className={`inline-flex h-6 items-center gap-1 rounded-[4px] transition-colors hover:text-fg max-sm:h-9 max-sm:min-w-9 ${active ? 'text-fg-2' : ''}`}
        >
          {label}
          <Icon className="h-3 w-3" aria-hidden />
          <span className="sr-only">, sort</span>
        </button>
      </th>
    );
  };

  const watch = (r: SimMatchSummary) => {
    replay(config, r);
    setView('watch');
    revealWorkspace();
    focusSoon(FOCUS_IDS.spectatorPlay);
  };

  return (
    <ReportSection section="matches" className={className}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Segmented
            size="sm"
            ariaLabel="Filter matches by result"
            value={filter}
            onChange={(v) => {
              setFilter(v);
              setPage(0);
            }}
            options={filterOptions}
            className={`max-w-full overflow-x-auto max-sm:[&>button]:h-9 ${LEGIBLE_SEGMENTS}`}
          />
          <label className="inline-flex items-center gap-2 text-xs text-fg-3">
            Ending
            <select
              value={activeEnding}
              onChange={(e) => {
                setEnding(e.target.value as Ending);
                setPage(0);
              }}
              title="Show only the matches that ended this way"
              className="h-8 max-w-[15rem] cursor-pointer rounded-[5px] border border-line bg-sunken px-2 text-xs text-fg transition-colors duration-150 hover:border-line-strong max-sm:h-9"
            >
              <option value="any">Any ({int(results.length)})</option>
              {endings.map(([r, c]) => (
                <option key={r} value={r}>
                  {label(r)} ({int(c)})
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="text-xs text-fg-3">Sort by number, half-moves or captures from the column headers.</p>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[13px]">
          <caption className="sr-only">Per-match results of the current run</caption>
          <thead>
            <tr className="border-b border-line-strong text-[11px] text-fg-3">
              {sortHeader('index', '#', 'left')}
              <th scope="col" className={`${WIDE} pb-2 pr-3 text-left font-medium`}>
                First
              </th>
              <th scope="col" className="pb-2 pr-3 text-left font-medium">
                Result
              </th>
              {sortHeader('plies', 'Half-moves')}
              {sortHeader('captures', 'Captures')}
              <th scope="col" className={`${WIDE} pb-2 pl-3 text-right font-medium`} title="Dimension shifts: Blue / Purple">
                Shifts B / P
              </th>
              <th scope="col" className={`${WIDE} pb-2 pl-3 text-right font-medium`} title="Warden shield activations: Blue / Purple">
                Shields B / P
              </th>
              <th scope="col" className={`${WIDER} pb-2 pl-3 text-right font-medium`} title="Pieces each side had left at the end: Blue / Purple">
                Left B / P
              </th>
              <th scope="col" className="pb-2 pl-3 text-right font-medium">
                <span className="sr-only">Replay</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-8 text-center text-fg-3">
                  No match has this result yet.
                </td>
              </tr>
            ) : (
              rows.map((r) => {
                const s = r.stats;
                return (
                  <tr key={r.index} className="border-b border-line transition-colors duration-150 hover:bg-fg/[0.03]">
                    <td className="num py-1.5 pr-3 text-fg-3">{r.index + 1}</td>
                    <td className={`${WIDE} py-1.5 pr-3 text-fg-2`}>
                      <span className="inline-flex items-center gap-1.5">
                        <Swatch color={r.firstPlayer === 0 ? CHART_COLORS.blue : CHART_COLORS.purple} className="h-2 w-2" />
                        {PLAYER_NAMES[r.firstPlayer]}
                      </span>
                    </td>
                    <td className="py-1.5 pr-3">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        {r.winner === null ? <Badge tone="neutral">Draw</Badge> : <PlayerBadge player={r.winner}>{PLAYER_NAMES[r.winner]}</PlayerBadge>}
                        <span className="text-fg-3" title={label(r.reason)}>
                          {SHORT_REASON[r.reason] ?? r.reason}
                        </span>
                      </span>
                    </td>
                    <td className="num py-1.5 pl-3 text-right text-fg">{r.plies}</td>
                    <td
                      className="num py-1.5 pl-3 text-right text-fg"
                      title={`Blue captured ${s.captures.byPlayer[0]}, Purple captured ${s.captures.byPlayer[1]}`}
                    >
                      {s.captures.total}
                    </td>
                    <td className={`${WIDE} num py-1.5 pl-3 text-right text-fg-2`}>
                      {s.shifts[0]} / {s.shifts[1]}
                    </td>
                    <td className={`${WIDE} num py-1.5 pl-3 text-right text-fg-2`}>
                      {s.shieldActivations[0]} / {s.shieldActivations[1]}
                    </td>
                    <td className={`${WIDER} num py-1.5 pl-3 text-right text-fg-2`}>
                      {s.piecesRemaining[0]} / {s.piecesRemaining[1]}
                    </td>
                    <td className="py-1 pl-3 text-right">
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={Eye}
                        onClick={() => watch(r)}
                        title={`Replay match ${r.index + 1} move by move (seed ${r.seed})`}
                        aria-label={`Watch match ${r.index + 1}`}
                        className="max-sm:h-9 max-sm:min-w-9"
                      >
                        <span className="hidden @md:inline">Watch</span>
                      </Button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-fg-3">
        <span className="num">
          {filtered.length === 0
            ? '0 matches'
            : `${int(current * PAGE_SIZE + 1)}–${int(Math.min(filtered.length, (current + 1) * PAGE_SIZE))} of ${int(filtered.length)}`}
        </span>
        <div className="flex items-center gap-2">
          <Button size="sm" icon={ChevronLeft} onClick={() => setPage(Math.max(0, current - 1))} disabled={current === 0} aria-label="Previous page" className="max-sm:h-9">
            <span className="hidden sm:inline">Previous</span>
          </Button>
          <span className="num min-w-[4.5rem] text-center text-fg-2">
            {current + 1} / {pages}
          </span>
          <Button size="sm" onClick={() => setPage(Math.min(pages - 1, current + 1))} disabled={current >= pages - 1} aria-label="Next page" className="max-sm:h-9">
            <span className="hidden sm:inline">Next</span>
            <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden />
          </Button>
        </div>
      </div>
      <Note className="mt-4">Watch replays a match from its seed in a worker: the AIs play the identical game again, move by move.</Note>
    </ReportSection>
  );
}
