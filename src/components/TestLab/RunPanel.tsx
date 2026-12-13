/**
 * Run console: what the next (or running) run will do, the Run / Stop
 * controls, and live progress readouts for the current run.
 */
import { Play, Square } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { SIM_BUDGET_LABELS } from '../../engine/simulation';
import { FIRST_MOVER_LABELS, matchupLabel } from '../../lab/config';
import { duration, int, num } from '../../lab/format';
import { useLabStore } from '../../lab/labStore';
import type { RunStatus } from '../../lab/types';
import { describeVariant, rulesName } from '../../lab/variantInfo';
import { Button, Stat } from '../ui';
import { Facts, SHEET_X } from './parts';
import { FOCUS_IDS, focusSoon } from './workspace';

/** Re-render every `intervalMs` while `intervalMs` is not null. */
export function useNow(intervalMs: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (intervalMs === null) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

const STATUS_TEXT: Record<RunStatus, string> = {
  running: 'Simulation running',
  completed: 'Run completed',
  stopped: 'Run stopped',
  failed: 'Run failed',
};

const FILL: Record<RunStatus, string> = {
  running: 'bg-accent',
  completed: 'bg-accent',
  stopped: 'bg-fg-3',
  failed: 'bg-bad',
};

function Message({ tone, alert = false, children }: { tone: 'bad' | 'warn'; alert?: boolean; children: ReactNode }) {
  return (
    <p
      role={alert ? 'alert' : undefined}
      className={`max-w-[80ch] border-l-2 pl-3 text-[13px] leading-relaxed ${tone === 'bad' ? 'border-bad text-bad' : 'border-warn text-fg-2'}`}
    >
      {children}
    </p>
  );
}

export function RunPanel() {
  const run = useLabStore((s) => s.run);
  const config = useLabStore((s) => s.config);
  const startRun = useLabStore((s) => s.startRun);
  const stopRun = useLabStore((s) => s.stopRun);
  const running = run?.status === 'running';
  const now = useNow(running ? 500 : null);

  // The store switches to 'running' synchronously inside startRun(), so reading it here
  // (not the last render) means a second click - even before React re-renders - is a no-op.
  // Once rendered, the button is also disabled by its loading state.
  const onRun = () => {
    if (useLabStore.getState().run?.status === 'running') return;
    startRun();
  };

  /** Settings described in the header: the running run's snapshot, otherwise the form. */
  const shown = running && run ? run.config : config;
  // The pool never starts more workers than there are matches.
  const workerCount = running && run ? run.workers : Math.max(1, Math.min(shown.workers, shown.matches));
  const variant = describeVariant(shown.variantId);
  const done = run?.results.length ?? 0;
  const failed = run?.failures.length ?? 0;
  const total = run?.total ?? config.matches;
  const finished = done + failed;
  const elapsed = run ? Math.max(0, (run.endedAt ?? now) - run.startedAt) : 0;
  const rate = elapsed > 0 ? done / (elapsed / 1000) : 0;
  const remaining = Math.max(0, total - finished);
  const etaMs = rate > 0 ? (remaining / rate) * 1000 : null;
  const progress = total > 0 ? finished / total : 0;

  return (
    <section aria-labelledby="lab-console-title" className="panel">
      <div className={`flex flex-wrap items-center justify-between gap-x-6 gap-y-4 py-5 ${SHEET_X}`}>
        <div className="min-w-0 flex-[1_1_22rem]">
          <h2 id="lab-console-title" className="display text-[22px] font-medium leading-tight text-fg">
            {run ? STATUS_TEXT[run.status] : 'Ready to run'}
          </h2>
          {/* Announced once when a run ends, not on every finished match. */}
          <p className="sr-only" aria-live="polite">
            {run && !running ? `${STATUS_TEXT[run.status]}: ${done} of ${total} matches finished.` : ''}
          </p>
          <p className="mt-1.5 text-[13px] leading-relaxed text-fg-2">
            <span className="text-fg-3">{running ? 'This run' : 'Next run'}: </span>
            <Facts
              items={[
                <>
                  <span className="num">{int(shown.matches)}</span> match{shown.matches === 1 ? '' : 'es'}
                </>,
                matchupLabel(shown),
                `${SIM_BUDGET_LABELS[shown.budget]} budget`,
                FIRST_MOVER_LABELS[shown.firstMover],
                <>
                  <span className="num">{workerCount}</span> worker{workerCount === 1 ? '' : 's'}
                </>,
                <span className={variant.kind === 'experimental' ? 'text-warn' : undefined}>{rulesName(variant)}</span>,
              ]}
            />
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
          {running && (
            <Button
              variant="danger"
              size="lg"
              icon={Square}
              onClick={() => {
                stopRun();
                // This button goes away; keep keyboard focus here, on the Run button that is ready again.
                focusSoon(FOCUS_IDS.runButton);
              }}
              title="Stop the workers now and keep the matches finished so far"
            >
              Stop
            </Button>
          )}
          <Button
            id={FOCUS_IDS.runButton}
            variant="primary"
            size="lg"
            icon={Play}
            loading={running}
            onClick={onRun}
            title={running ? 'A run is in progress' : 'Start the simulation with the current settings'}
            className="min-w-[10.5rem] max-sm:flex-1"
          >
            {/* One span: the button spaces its children with a gap, which would pull "Run 12 matches" apart. */}
            {running ? (
              <span>
                Running <span className="tabular-nums">{int(finished)} / {int(total)}</span>
              </span>
            ) : (
              <span>
                Run <span className="tabular-nums">{int(config.matches)}</span> match{config.matches === 1 ? '' : 'es'}
              </span>
            )}
          </Button>
        </div>
      </div>

      {run && (
        <div className={`space-y-5 border-t border-line pb-5 pt-4 ${SHEET_X}`}>
          <div>
            <div className="flex items-baseline justify-between gap-3 text-xs text-fg-3">
              <span>
                <span className="num text-fg-2">{int(finished)}</span> of <span className="num">{int(total)}</span> matches finished
                {failed > 0 && <span className="text-bad"> · {failed} failed</span>}
              </span>
              <span className="num text-fg-2">{num(progress * 100, 0)}%</span>
            </div>
            <div
              role="progressbar"
              aria-label="Simulation progress"
              aria-valuemin={0}
              aria-valuemax={total}
              aria-valuenow={finished}
              aria-valuetext={`${finished} of ${total} matches finished`}
              className="mt-2 h-[3px] overflow-hidden rounded-[2px] bg-fg/[0.08]"
            >
              <div
                className={`h-full rounded-[2px] transition-[width] duration-200 ease-out ${FILL[run.status]}`}
                style={{ width: `${Math.min(100, progress * 100)}%` }}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-4">
            <Stat label="Finished" value={int(done)} hint={`of ${int(total)} requested`} />
            <Stat label="Matches / sec" value={rate > 0 ? num(rate, 2) : '–'} hint={`${run.workers} worker${run.workers === 1 ? '' : 's'}`} />
            <Stat label="Elapsed" value={duration(elapsed)} hint={run.endedAt ? 'total' : 'so far'} />
            <Stat
              label="Remaining"
              value={running ? (etaMs === null ? '…' : duration(etaMs)) : '–'}
              hint={running ? (etaMs === null ? 'estimated after the first match' : 'at the current rate') : STATUS_TEXT[run.status].toLowerCase()}
            />
          </div>

          {run.error && (
            <Message tone="bad" alert>
              {run.error}
            </Message>
          )}
          {failed > 0 && !run.error && (
            <Message tone="bad">
              {failed} match{failed === 1 ? '' : 'es'} failed and {failed === 1 ? 'is' : 'are'} excluded from the results. First
              error: {run.failures[0]?.message}
            </Message>
          )}
          {run.storageWarning && <Message tone="warn">{run.storageWarning}</Message>}
          {!running && (
            <p className="text-xs leading-5 text-fg-3">
              Starting a new run replaces this run&apos;s per-match results, which are kept in memory only; its summary stays
              in Run history.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
