/**
 * Test Lab store (Zustand) - completely separate from the game store.
 *
 * - The configuration is persisted under its own key; run SUMMARIES under
 *   'realms.labRuns.v1' (last 10). Nothing here touches the human game history.
 * - Full per-match results of the current run are kept in memory only.
 * - Results stream in from the worker pool and are flushed into the store in
 *   batches (and the aggregate is recomputed at most about once per second)
 *   so the interface stays responsive.
 * - The run lives outside React, so it keeps going while other pages are open.
 *   Closing or reloading the tab mid-run saves what finished as a stopped run.
 */
import { create } from 'zustand';
import type { SimMatchSummary } from '../engine/simulation';
import { getVariant } from '../engine/variants';
import { buildJob, defaultConfig, newId, randomSeed, sanitizeConfig, variantObjectives } from './config';
import { SimWorkerPool } from './pool';
import { configRules, recordFromRun, type CurrentRun } from './runView';
import { summarizeResults } from './stats';
import { LAB_RUNS_KEY, MAX_SAVED_RUNS, loadLabConfig, loadRunHistory, saveLabConfig, saveRunHistory } from './storage';
import type { LabConfig, LabRunRecord, RunStatus } from './types';

export type LabView = 'results' | 'watch';

export interface LabStoreState {
  config: LabConfig;
  run: CurrentRun | null;
  history: LabRunRecord[];
  /** Saved run shown in the results area (null = the current run). */
  selectedHistoryId: string | null;
  view: LabView;

  updateConfig(patch: Partial<LabConfig>): void;
  resetConfig(): void;
  startRun(): void;
  stopRun(): void;
  setView(view: LabView): void;
  selectHistory(id: string | null): void;
  deleteHistory(id: string): void;
  clearHistory(): void;
  /** Copy a saved run's settings into the form, with its seed fixed (reproduces the run). */
  reuseConfig(id: string): void;
}

/* ------------------------------------------------------------------ */
/* Streaming plumbing (module level - not React state)                 */
/* ------------------------------------------------------------------ */

const FLUSH_MS = 250;
const SUMMARY_MS = 900;

let pool: SimWorkerPool | null = null;
let activeRunId: string | null = null;
let pendingResults: SimMatchSummary[] = [];
let pendingFailures: { index: number; message: string }[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let lastSummaryAt = 0;
let summaryDirty = false;

function clearFlushTimer(): void {
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
}

function scheduleFlush(delay = FLUSH_MS): void {
  if (flushTimer !== null) return;
  flushTimer = setTimeout(flush, delay);
}

function objectivesOf(config: LabConfig) {
  return variantObjectives(getVariant(config.variantId));
}

/** Move buffered results into the store; refresh the aggregate when due. */
function flush(): void {
  flushTimer = null;
  const run = useLabStore.getState().run;
  if (!run || run.id !== activeRunId || run.status !== 'running') {
    pendingResults = [];
    pendingFailures = [];
    return;
  }
  let next: CurrentRun = run;
  if (pendingResults.length > 0 || pendingFailures.length > 0) {
    next = {
      ...run,
      results: pendingResults.length ? run.results.concat(pendingResults) : run.results,
      failures: pendingFailures.length ? run.failures.concat(pendingFailures) : run.failures,
    };
    if (pendingResults.length > 0) summaryDirty = true;
    pendingResults = [];
    pendingFailures = [];
  }
  if (summaryDirty && next.results.length > 0) {
    const now = Date.now();
    const wait = lastSummaryAt + SUMMARY_MS - now;
    if (wait <= 0 || next.aggregate === null) {
      const s = summarizeResults(next.results, objectivesOf(next.config), configRules(next.config));
      next = { ...next, ...s, aggregatedCount: next.results.length };
      lastSummaryAt = now;
      summaryDirty = false;
    } else {
      scheduleFlush(wait);
    }
  }
  if (next !== run) useLabStore.setState({ run: next });
}

function finalize(status: Exclude<RunStatus, 'running'>, error: string | null = null): void {
  pool?.terminate();
  pool = null;
  clearFlushTimer();
  const state = useLabStore.getState();
  const run = state.run;
  activeRunId = null;
  if (!run || run.status !== 'running') {
    pendingResults = [];
    pendingFailures = [];
    return;
  }
  const results = run.results.concat(pendingResults);
  const failures = run.failures.concat(pendingFailures);
  pendingResults = [];
  pendingFailures = [];
  summaryDirty = false;

  let finalStatus = status;
  let finalError = error;
  if (results.length === 0 && status === 'completed') {
    finalStatus = 'failed';
    finalError = failures.length
      ? `Every match failed. First error: ${failures[0].message}`
      : 'No matches were played.';
  }
  const summary = results.length > 0 ? summarizeResults(results, objectivesOf(run.config), configRules(run.config)) : null;
  const next: CurrentRun = {
    ...run,
    results,
    failures,
    status: finalStatus,
    endedAt: Date.now(),
    error: finalError,
    aggregate: summary?.aggregate ?? null,
    findings: summary?.findings ?? [],
    extras: summary?.extras ?? null,
    aggregatedCount: results.length,
    storageWarning: null,
  };

  let history = state.history;
  const record = recordFromRun(next);
  if (record) {
    const wanted = [record, ...state.history.filter((h) => h.id !== record.id)].slice(0, MAX_SAVED_RUNS);
    const saved = saveRunHistory(wanted);
    history = saved.ok ? saved.stored : wanted;
    if (!saved.ok) {
      next.storageWarning =
        'This run summary could not be written to browser storage (full or unavailable). It stays visible until you reload the page.';
    }
  }
  useLabStore.setState({ run: next, history });
}

/* ------------------------------------------------------------------ */
/* Store                                                               */
/* ------------------------------------------------------------------ */

export const useLabStore = create<LabStoreState>()((set, get) => ({
  config: loadLabConfig() ?? defaultConfig(),
  run: null,
  history: loadRunHistory(),
  selectedHistoryId: null,
  view: 'results',

  updateConfig: (patch) => {
    const config = sanitizeConfig({ ...get().config, ...patch });
    set({ config });
    saveLabConfig(config);
  },

  resetConfig: () => {
    const config = defaultConfig();
    set({ config });
    saveLabConfig(config);
  },

  startRun: () => {
    const s = get();
    if (s.run?.status === 'running') return;
    const base = sanitizeConfig(s.config);
    const config: LabConfig = { ...base, seed: base.seedMode === 'random' ? randomSeed() : base.seed };
    const id = newId('run');
    const jobs = Array.from({ length: config.matches }, (_, i) => buildJob(config, id, i));
    const workers = Math.max(1, Math.min(config.workers, jobs.length));

    pool?.terminate();
    clearFlushTimer();
    pendingResults = [];
    pendingFailures = [];
    summaryDirty = false;
    lastSummaryAt = 0;
    activeRunId = id;

    set({
      run: {
        id,
        config,
        total: jobs.length,
        startedAt: Date.now(),
        endedAt: null,
        status: 'running',
        results: [],
        failures: [],
        aggregate: null,
        findings: [],
        extras: null,
        aggregatedCount: 0,
        workers,
        error: null,
        storageWarning: null,
      },
      selectedHistoryId: null,
      view: 'results',
    });

    const p = new SimWorkerPool(workers, {
      onResult: (summary) => {
        if (activeRunId !== id) return;
        pendingResults.push(summary);
        scheduleFlush();
      },
      onJobError: (index, message) => {
        if (activeRunId !== id) return;
        pendingFailures.push({ index, message });
        scheduleFlush();
      },
      onFatal: (message) => {
        if (activeRunId === id) finalize('failed', message);
      },
      onDrained: () => {
        if (activeRunId === id) finalize('completed');
      },
    });
    pool = p;
    p.run(jobs);
  },

  stopRun: () => {
    if (get().run?.status !== 'running') return;
    finalize('stopped');
  },

  setView: (view) => set({ view }),

  selectHistory: (id) => {
    const run = get().run;
    set({ selectedHistoryId: id !== null && run?.id === id ? null : id, view: 'results' });
  },

  deleteHistory: (id) => {
    const wanted = get().history.filter((h) => h.id !== id);
    const saved = saveRunHistory(wanted);
    set({
      history: saved.ok ? saved.stored : wanted,
      selectedHistoryId: get().selectedHistoryId === id ? null : get().selectedHistoryId,
    });
  },

  clearHistory: () => {
    saveRunHistory([]);
    set({ history: [], selectedHistoryId: null });
  },

  reuseConfig: (id) => {
    const rec = get().history.find((h) => h.id === id);
    if (!rec) return;
    // rec.config.seed is the seed the run actually used: pin it so running these settings
    // again reproduces the same matches (searches use node budgets, so play is deterministic).
    const config = sanitizeConfig({ ...rec.config, seedMode: 'fixed', workers: get().config.workers });
    set({ config });
    saveLabConfig(config);
  },
}));

if (typeof window !== 'undefined') {
  // Another tab saved or cleared runs: reload the list so this tab never overwrites them
  // with a stale copy when its own run finishes.
  window.addEventListener('storage', (e) => {
    if (e.key === LAB_RUNS_KEY || e.key === null) useLabStore.setState({ history: loadRunHistory() });
  });
  // Closing or reloading the tab mid-run: keep the summary of the matches finished so far
  // (saved as a stopped run) instead of losing the whole run.
  window.addEventListener('pagehide', () => {
    if (useLabStore.getState().run?.status === 'running') finalize('stopped');
  });
}
