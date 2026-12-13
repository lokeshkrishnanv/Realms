/**
 * A uniform, read-only view of either the current (in-memory) run or a saved
 * run summary, so the result components do not care where data comes from.
 */
import type { BalanceFinding, SimAggregate, SimMatchSummary } from '../engine/simulation';
import { getVariant } from '../engine/variants';
import type { RulesConfig } from '../types/game';
import { armyOf, nodesNeeded, variantRules } from './config';
import type { LabConfig, LabRunRecord, RunExtras, RunStatus } from './types';
import { describeVariant, type VariantDisplay } from './variantInfo';

export interface RunView {
  id: string;
  source: 'current' | 'saved';
  status: RunStatus;
  config: LabConfig;
  /** The ruleset the run used: name, kind (recommended / the brief / experimental) and changes. */
  variant: VariantDisplay;
  /**
   * The rules the run was played under, objective nodes included. For a saved
   * run whose ruleset no longer exists only the nodes are known; every other
   * switch then reads as the brief's.
   */
  rules: Partial<RulesConfig>;
  /** Pieces of each type one side started with (index = PieceType). */
  army: number[];
  /** Objective nodes a side had to occupy at once to win. */
  nodesToWin: number;
  startedAt: number;
  endedAt: number | null;
  requested: number;
  completed: number;
  failed: number;
  workers: number;
  aggregate: SimAggregate;
  findings: BalanceFinding[];
  extras: RunExtras;
  /** Full per-match results - only for the current run. */
  results: SimMatchSummary[] | null;
}

export interface CurrentRun {
  id: string;
  config: LabConfig;
  total: number;
  startedAt: number;
  endedAt: number | null;
  status: RunStatus;
  results: SimMatchSummary[];
  failures: { index: number; message: string }[];
  /** Snapshot computed from the first `aggregatedCount` results (refreshed periodically while running). */
  aggregate: SimAggregate | null;
  findings: BalanceFinding[];
  extras: RunExtras | null;
  aggregatedCount: number;
  workers: number;
  error: string | null;
  /** Set when the summary could not be written to localStorage. */
  storageWarning: string | null;
}

/**
 * What a report needs to know about the rules of a run. The run's own record
 * wins (extras written since the Standard rules); otherwise it is read from
 * the ruleset, when the run's ruleset still exists under the same name.
 */
function resolveRules(config: LabConfig, variant: VariantDisplay, extras: RunExtras): Pick<RunView, 'rules' | 'army' | 'nodesToWin'> {
  const known = getVariant(config.variantId);
  const objectives = [...extras.objectives];
  const rules: Partial<RulesConfig> =
    known.id === config.variantId && known.name === variant.name
      ? { ...variantRules(known), ...(objectives.length ? { objectives } : {}) }
      : { objectives };
  // nodesNeeded/armyOf normalise through the engine, which needs at least one node.
  const nodes = rules.objectives?.length ? nodesNeeded(rules) : 0;
  return {
    rules,
    army: extras.army ? [...extras.army] : armyOf(rules),
    nodesToWin: extras.nodesToWin ?? nodes,
  };
}

export function viewFromRun(run: CurrentRun): RunView | null {
  if (!run.aggregate || !run.extras) return null;
  const variant = describeVariant(run.config.variantId);
  return {
    id: run.id,
    source: 'current',
    status: run.status,
    config: run.config,
    variant,
    ...resolveRules(run.config, variant, run.extras),
    startedAt: run.startedAt,
    endedAt: run.endedAt,
    requested: run.total,
    completed: run.results.length,
    failed: run.failures.length,
    workers: run.workers,
    aggregate: run.aggregate,
    findings: run.findings,
    extras: run.extras,
    results: run.results,
  };
}

export function viewFromRecord(rec: LabRunRecord): RunView {
  const variant = describeVariant(rec.config.variantId, { name: rec.variantName, official: rec.variantOfficial });
  return {
    id: rec.id,
    source: 'saved',
    status: rec.status,
    config: rec.config,
    variant,
    ...resolveRules(rec.config, variant, rec.extras),
    startedAt: rec.startedAt,
    endedAt: rec.endedAt,
    requested: rec.requested,
    completed: rec.completed,
    failed: rec.failed,
    workers: rec.workers,
    aggregate: rec.aggregate,
    findings: rec.findings,
    extras: rec.extras,
    results: null,
  };
}

export function recordFromRun(run: CurrentRun): LabRunRecord | null {
  if (!run.aggregate || !run.extras || run.results.length === 0) return null;
  const variant = getVariant(run.config.variantId);
  return {
    version: 1,
    id: run.id,
    startedAt: run.startedAt,
    endedAt: run.endedAt ?? Date.now(),
    status: run.status === 'running' ? 'stopped' : run.status,
    config: run.config,
    variantName: variant.name,
    variantOfficial: variant.official,
    requested: run.total,
    completed: run.results.length,
    failed: run.failures.length,
    workers: run.workers,
    aggregate: run.aggregate,
    findings: run.findings,
    extras: run.extras,
  };
}

/** Variant rules for a configuration (the rules a new run would play). */
export function configRules(config: Pick<LabConfig, 'variantId'>): Partial<RulesConfig> {
  return variantRules(getVariant(config.variantId));
}
