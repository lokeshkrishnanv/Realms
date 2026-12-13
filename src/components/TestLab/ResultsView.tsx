/**
 * The run report: one sheet for the current run (live while it runs) or a
 * saved run summary. While a run has not finished its first match the sheet is
 * drawn as a skeleton with the footprint of the report that will replace it.
 */
import { FileBraces, FileSpreadsheet, X } from 'lucide-react';
import { useMemo } from 'react';
import { squareLabel } from '../../engine/board';
import { SIM_BUDGET_LABELS } from '../../engine/simulation';
import { FIRST_MOVER_LABELS, nodeBudget } from '../../lab/config';
import { exportCSV, exportJSON } from '../../lab/export';
import { dateTime, duration, int, typeset } from '../../lab/format';
import { useLabStore } from '../../lab/labStore';
import { viewFromRecord, viewFromRun, type RunView } from '../../lab/runView';
import { rulesName, rulesPhrase } from '../../lab/variantInfo';
import { Button, Skeleton } from '../ui';
import { FindingsSection } from './BalanceReport';
import { MatchTable } from './MatchTable';
import { Facts, Matchup, Note, REPORT_SECTIONS, ReportSection, SHEET_X, StatusMark, type ReportSectionKey } from './parts';
import { AbilitiesSection, ActionShareSection, CapturesSection, LengthSection, NodesSection, OutcomeSection, RecruitmentSection } from './ResultCards';
import { FOCUS_IDS, focusSoon } from './workspace';

const BAND = `${SHEET_X} py-7`;
/** Second cell of a two-column band: a rule above when stacked, beside when side by side. */
const SECOND = 'border-t border-line @3xl:border-l @3xl:border-t-0';

export function ResultsView() {
  const run = useLabStore((s) => s.run);
  const history = useLabStore((s) => s.history);
  const selectedId = useLabStore((s) => s.selectedHistoryId);

  const view: RunView | null = useMemo(() => {
    if (selectedId) {
      const rec = history.find((h) => h.id === selectedId);
      if (rec) return viewFromRecord(rec);
    }
    return run ? viewFromRun(run) : null;
  }, [run, history, selectedId]);

  if (!view) {
    if (run?.status === 'running') return <ReportSkeleton workers={run.workers} />;
    // A run that ended without a single finished match (stopped at once, or every match failed).
    return <EmptyReport ended={run !== null} hasHistory={history.length > 0} />;
  }

  return (
    <article key={view.id} aria-labelledby="lab-report-title" className="panel @container animate-fade-in">
      <ReportHeader view={view} />
      <OutcomeSection view={view} className={`border-t border-line ${BAND}`} />
      <FindingsSection view={view} className={`border-t border-line ${BAND}`} />
      <div className="grid border-t border-line @3xl:grid-cols-2">
        <LengthSection view={view} className={BAND} />
        <AbilitiesSection view={view} className={`${SECOND} ${BAND}`} />
      </div>
      <RecruitmentSection view={view} className={`border-t border-line ${BAND}`} />
      <NodesSection view={view} className={`border-t border-line ${BAND}`} />
      <div className="grid border-t border-line @3xl:grid-cols-2">
        <CapturesSection view={view} className={BAND} />
        <ActionShareSection view={view} className={`${SECOND} ${BAND}`} />
      </div>
      {view.results ? (
        <MatchTable results={view.results} config={view.config} className={`border-t border-line ${BAND}`} />
      ) : (
        <ReportSection section="matches" className={`border-t border-line ${BAND}`}>
          <p className="max-w-[72ch] text-[13px] leading-relaxed text-fg-2">
            Saved runs keep only their settings and aggregates, so per-match results are not available here. To get them
            back, use Re-use settings in Run history: it loads this run&apos;s settings with its seed (
            <span className="num">{view.config.seed}</span>) fixed, so running them again replays exactly these matches.
          </p>
        </ReportSection>
      )}
    </article>
  );
}

/* ------------------------------------------------------------------ */
/* Header                                                              */
/* ------------------------------------------------------------------ */

/** "Surface D4, Surface D5 and Shadow D5". */
function nodeList(squares: number[]): string {
  const names = squares.map(squareLabel);
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** What the rules of a run were, when they are not the brief's. */
function RulesNote({ view }: { view: RunView }) {
  const v = view.variant;
  if (v.kind === 'original') return null;
  const experimental = v.kind === 'experimental';
  const name = rulesPhrase(v.name);
  return (
    <p
      className={`mt-5 max-w-[80ch] border-l-2 pl-3 text-[13px] leading-relaxed text-fg-2 ${experimental ? 'border-warn' : 'border-line-strong'}`}
    >
      <span className={`font-medium ${experimental ? 'text-warn' : 'text-fg'}`}>
        {experimental ? `Experimental rules: ${v.name}.` : v.kind === 'recommended' ? `${name}, the default for new games.` : `${name}.`}
      </span>{' '}
      {v.history && <>{v.history} </>}
      {/* The engine's list of changes names the nodes; without it, name them here. */}
      {v.changes.length > 0 ? <>Changes from the brief: {typeset(v.changes.join(' '))} </> : <>Objective nodes {nodeList(view.extras.objectives)}. </>}
      {experimental && 'These results do not describe the game as it is played.'}
    </p>
  );
}

function ReportHeader({ view }: { view: RunView }) {
  const selectHistory = useLabStore((s) => s.selectHistory);
  const hasCurrent = useLabStore((s) => s.run !== null && s.run.aggregate !== null);
  const c = view.config;
  const elapsed = view.endedAt ? view.endedAt - view.startedAt : null;
  const v = view.variant;

  return (
    <header className={`${SHEET_X} pb-6 pt-6`}>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
        <div className="min-w-0 flex-[1_1_22rem]">
          <p className="eyebrow flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span>Run report</span>
            <StatusMark status={view.status} />
            {view.source === 'saved' && <span>Saved summary</span>}
            <span className={v.kind === 'experimental' ? 'text-warn' : undefined}>{rulesName(v)}</span>
          </p>
          <h2 id={FOCUS_IDS.reportTitle} tabIndex={-1} className="display mt-2 text-[26px] font-medium leading-tight text-fg">
            <Matchup blue={c.blue} purple={c.purple} />
          </h2>
          <p className="mt-2.5 text-[13px] leading-relaxed text-fg-2">
            <Facts
              items={[
                <>
                  <span className="num">{int(view.completed)}</span>
                  {view.completed !== view.requested && (
                    <>
                      {' '}
                      of <span className="num">{int(view.requested)}</span>
                    </>
                  )}{' '}
                  match{view.requested === 1 ? '' : 'es'}
                  {view.failed > 0 && <span className="text-bad"> ({view.failed} failed)</span>}
                </>,
                <>
                  {SIM_BUDGET_LABELS[c.budget]} budget, <span className="num">{int(nodeBudget(c.blue, c.budget))}</span> /{' '}
                  <span className="num">{int(nodeBudget(c.purple, c.budget))}</span> nodes per move
                </>,
                FIRST_MOVER_LABELS[c.firstMover],
                <>
                  random opening <span className="num">{c.openingPlies}</span>
                </>,
                <>
                  cap <span className="num">{int(c.maxPlies)}</span>
                </>,
                <>
                  seed <span className="num">{c.seed}</span>
                </>,
              ]}
            />
          </p>
          <p className="mt-1 text-xs text-fg-3">
            <Facts
              items={[
                `Started ${dateTime(view.startedAt)}`,
                elapsed !== null ? `took ${duration(elapsed)}` : null,
                `${view.workers} worker${view.workers === 1 ? '' : 's'}`,
                view.status === 'running'
                  ? `figures cover the ${int(view.aggregate.matches)} match${view.aggregate.matches === 1 ? '' : 'es'} aggregated so far`
                  : null,
                view.status === 'stopped' ? 'stopped before every match was played: a partial sample' : null,
              ]}
            />
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {view.source === 'saved' && (
            <Button
              size="sm"
              icon={X}
              onClick={() => {
                selectHistory(null);
                focusSoon(FOCUS_IDS.reportTitle, FOCUS_IDS.reportEmpty);
              }}
              title="Stop viewing this saved run"
              className="max-sm:h-9"
            >
              {hasCurrent ? 'Back to current run' : 'Close'}
            </Button>
          )}
          {view.results && view.results.length > 0 && (
            <Button size="sm" icon={FileSpreadsheet} onClick={() => exportCSV(view)} title="Download one CSV row per match" className="max-sm:h-9">
              CSV
            </Button>
          )}
          <Button
            size="sm"
            icon={FileBraces}
            onClick={() => exportJSON(view)}
            title={view.results ? 'Download the settings, aggregate and every match as JSON' : 'Download this saved summary (settings and aggregate) as JSON'}
            className="max-sm:h-9"
          >
            JSON
          </Button>
        </div>
      </div>
      <RulesNote view={view} />
    </header>
  );
}

/* ------------------------------------------------------------------ */
/* Waiting for the first result                                        */
/* ------------------------------------------------------------------ */

function SkeletonHeading() {
  return (
    <div className="mb-5 flex min-h-8 items-center gap-3">
      <Skeleton className="h-3 w-4" />
      <Skeleton className="h-5 w-40" />
    </div>
  );
}

function SkeletonFigure({ divider = false }: { divider?: boolean }) {
  return (
    <div className={divider ? '@2xl:border-l @2xl:border-line @2xl:pl-6' : ''}>
      <Skeleton className="h-[18px] w-24" />
      <Skeleton className="mt-2.5 h-[34px] w-28 sm:h-[38px]" />
      <Skeleton className="mt-2 h-4 w-32" />
    </div>
  );
}

const BAR_WIDTHS = ['w-[72%]', 'w-[44%]', 'w-[26%]'];

function SkeletonRows({ rows, className = '' }: { rows: number; className?: string }) {
  return (
    <div className={`space-y-[14px] ${className}`}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3">
          <Skeleton className="h-4 w-[36%] shrink-0" />
          <div className="min-w-0 flex-1">
            <Skeleton className={`h-2 ${BAR_WIDTHS[i % BAR_WIDTHS.length]}`} />
          </div>
        </div>
      ))}
    </div>
  );
}

/** The report's footprint while the workers play their first matches. */
function ReportSkeleton({ workers }: { workers: number }) {
  return (
    <article aria-busy="true" aria-labelledby="lab-report-waiting" className="panel @container">
      <header className={`${SHEET_X} pb-6 pt-6`}>
        <h2 id="lab-report-waiting" className="eyebrow">
          Run report · waiting for the first match
        </h2>
        <Skeleton className="mt-2 h-8 w-72 max-w-full" />
        <Skeleton className="mt-2.5 h-5 w-[34rem] max-w-full" />
        <p role="status" className="mt-1 text-xs text-fg-3">
          {workers === 1 ? 'The worker is' : `Each of the ${workers} workers is`} playing a full match; the report appears when
          one finishes and refreshes as the run continues.
        </p>
      </header>

      <div className={`border-t border-line ${BAND} @container`}>
        <SkeletonHeading />
        <div className="grid grid-cols-2 gap-x-6 gap-y-7 @2xl:grid-cols-4">
          <SkeletonFigure />
          <SkeletonFigure />
          <SkeletonFigure />
          <SkeletonFigure divider />
        </div>
        <Skeleton className="mt-7 h-2 w-full" />
        <div className="mt-9 grid gap-x-12 gap-y-9 @3xl:grid-cols-2">
          <div>
            <Skeleton className="mb-3 h-3 w-28" />
            <Skeleton className="h-4 w-[90%]" />
            <Skeleton className="mt-1.5 h-4 w-[70%]" />
          </div>
          <div>
            <Skeleton className="mb-3 h-3 w-40" />
            <SkeletonRows rows={3} />
          </div>
        </div>
      </div>

      <div className={`border-t border-line ${BAND} @container`}>
        <SkeletonHeading />
        <div className="grid gap-x-12 gap-y-6 @3xl:grid-cols-[minmax(0,17rem)_minmax(0,1fr)]">
          <div className="space-y-2">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-[85%]" />
            <Skeleton className="h-4 w-[60%]" />
          </div>
          <div className="divide-y divide-line border-y border-line">
            {[0, 1].map((i) => (
              <div key={i} className="grid gap-x-5 gap-y-1.5 py-4 @xl:grid-cols-[6rem_minmax(0,1fr)]">
                <Skeleton className="h-4 w-16" />
                <div>
                  <Skeleton className="h-5 w-[55%]" />
                  <Skeleton className="mt-2 h-4 w-[90%]" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="grid border-t border-line @3xl:grid-cols-2">
        <div className={`${BAND} @container`}>
          <SkeletonHeading />
          <div className="grid grid-cols-2 gap-x-4 gap-y-4 @md:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="border-l border-line py-1 pl-3">
                <Skeleton className="h-3 w-14" />
                <Skeleton className="mt-1.5 h-6 w-12" />
              </div>
            ))}
          </div>
          <Skeleton className="mt-6 h-[200px] w-full" />
        </div>
        <div className={`${SECOND} ${BAND} @container`}>
          <SkeletonHeading />
          <SkeletonRows rows={3} />
          <div className="mt-7 grid grid-cols-2 gap-x-4 gap-y-5">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="border-l border-line py-1 pl-3">
                <Skeleton className="h-3 w-20" />
                <Skeleton className="mt-1.5 h-6 w-16" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </article>
  );
}

/* ------------------------------------------------------------------ */
/* Nothing to show                                                     */
/* ------------------------------------------------------------------ */

/** The report's table of contents: what each section will measure. */
function ReportOutline() {
  return (
    <ol aria-label="Sections of a run report" className="divide-y divide-line border-y border-line">
      {(Object.keys(REPORT_SECTIONS) as ReportSectionKey[]).map((key) => {
        const s = REPORT_SECTIONS[key];
        return (
          <li key={key} className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-3 py-3 @xl:grid-cols-[2rem_13rem_minmax(0,1fr)]">
            <span aria-hidden className="num pt-px text-xs text-fg-3">
              {s.n}
            </span>
            <span className="text-[13px] font-medium text-fg">{s.title}</span>
            <span className="col-start-2 text-[13px] leading-relaxed text-fg-3 @xl:col-start-3">{s.summary}</span>
          </li>
        );
      })}
    </ol>
  );
}

function EmptyReport({ ended, hasHistory }: { ended: boolean; hasHistory: boolean }) {
  return (
    <section aria-labelledby="lab-report-empty" className={`panel @container ${SHEET_X} py-7`}>
      <h2 id={FOCUS_IDS.reportEmpty} tabIndex={-1} className="display text-[22px] font-medium leading-tight text-fg">
        {ended ? 'No results from the last run' : 'No run yet'}
      </h2>
      <p className="mt-2 max-w-[62ch] text-sm leading-relaxed text-fg-2">
        {ended
          ? 'The run ended before any match finished; the run console above says why. Adjust the configuration and run again.'
          : 'Set up the experiment in the configuration and press Run. The report builds here as matches finish:'}
      </p>
      {!ended && (
        <div className="mt-6">
          <ReportOutline />
        </div>
      )}
      {hasHistory && <Note className="mt-5">Saved runs can be reopened from Run history.</Note>}
    </section>
  );
}
