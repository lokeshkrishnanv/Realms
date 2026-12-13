/**
 * Test Lab configuration: defaults, limits, sanitising and job building.
 * AI settings always come from the engine (simAIConfig); rules from RULE_VARIANTS.
 */
import { simAIConfig, type SimBudget } from '../engine/simulation';
import { OFFICIAL_OBJECTIVES, makeRules, startingSetup } from '../engine/gameState';
import { RETIRED_RULESETS, RULE_VARIANTS, defaultRulesetId, getVariant, type RuleVariant } from '../engine/variants';
import { DIFFICULTIES, DIFFICULTY_LABELS, PIECE_TYPES, type Difficulty, type Player, type RulesConfig, type Square } from '../types/game';
import type { SimJob } from './protocol';
import type { FirstMoverMode, LabConfig, SeedMode } from './types';

export const SIM_BUDGETS: readonly SimBudget[] = ['fast', 'standard', 'thorough'];
export const FIRST_MOVER_MODES: readonly FirstMoverMode[] = ['blue', 'purple', 'alternate'];

/** Opening randomisation margin (evaluation units) passed to runSimulatedMatch. */
export const OPENING_MARGIN = 40;

export const LIMITS = {
  matches: { min: 1, max: 1000 },
  openingPlies: { min: 0, max: 8 },
  maxPlies: { min: 50, max: 2000 },
} as const;

const MAX_SEED = 2_147_483_647;

/** Logical processors reported by the browser (4 if unknown). */
export function hardwareThreads(): number {
  const n = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : 0;
  return Number.isFinite(n) && n > 0 ? n : 4;
}

/** Default worker count: min(8, cores - 1), at least 1. */
export function defaultWorkers(): number {
  return Math.max(1, Math.min(8, hardwareThreads() - 1));
}

/** Upper bound offered in the form. */
export function maxWorkers(): number {
  return Math.max(1, Math.min(16, hardwareThreads()));
}

export function randomSeed(): number {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c?.getRandomValues) {
    const buf = new Uint32Array(1);
    c.getRandomValues(buf);
    return buf[0] % MAX_SEED;
  }
  return Math.floor(Math.random() * MAX_SEED);
}

export function defaultConfig(): LabConfig {
  return {
    matches: 100,
    blue: 'hard',
    purple: 'hard',
    firstMover: 'blue',
    budget: 'fast',
    openingPlies: 4,
    maxPlies: 400,
    workers: defaultWorkers(),
    // The ruleset new games use (the recommended one), so results describe the game people play.
    variantId: defaultRulesetId(),
    seedMode: 'random',
    seed: 1000,
  };
}

const clampInt = (v: unknown, min: number, max: number, fallback: number): number => {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
};
const oneOf = <T extends string>(v: unknown, options: readonly T[], fallback: T): T =>
  typeof v === 'string' && (options as readonly string[]).includes(v) ? (v as T) : fallback;

/** Validate and clamp a (possibly persisted or partial) configuration. */
export function sanitizeConfig(raw: Partial<LabConfig> | null | undefined, opts: { keepRetired?: boolean } = {}): LabConfig {
  const d = defaultConfig();
  const r = raw ?? {};
  // A saved run keeps the (possibly retired) ruleset it was run under; settings to run again use a current one.
  const known = opts.keepRetired ? [...RULE_VARIANTS, ...RETIRED_RULESETS] : RULE_VARIANTS;
  return {
    matches: clampInt(r.matches, LIMITS.matches.min, LIMITS.matches.max, d.matches),
    blue: oneOf<Difficulty>(r.blue, DIFFICULTIES, d.blue),
    purple: oneOf<Difficulty>(r.purple, DIFFICULTIES, d.purple),
    firstMover: oneOf<FirstMoverMode>(r.firstMover, FIRST_MOVER_MODES, d.firstMover),
    budget: oneOf<SimBudget>(r.budget, SIM_BUDGETS, d.budget),
    openingPlies: clampInt(r.openingPlies, LIMITS.openingPlies.min, LIMITS.openingPlies.max, d.openingPlies),
    maxPlies: clampInt(r.maxPlies, LIMITS.maxPlies.min, LIMITS.maxPlies.max, d.maxPlies),
    workers: clampInt(r.workers, 1, maxWorkers(), d.workers),
    variantId: known.some((v) => v.id === r.variantId) ? (r.variantId as string) : d.variantId,
    seedMode: oneOf<SeedMode>(r.seedMode, ['random', 'fixed'], d.seedMode),
    seed: clampInt(r.seed, 0, MAX_SEED - 1, d.seed),
  };
}

export const SEED_LIMITS = { min: 0, max: MAX_SEED - 1 } as const;

/** Seed of match `index` in a run with base seed `base`. */
export function matchSeed(base: number, index: number): number {
  return (base + index) % MAX_SEED;
}

/** First player of match `index`. */
export function firstPlayerFor(mode: FirstMoverMode, index: number): Player {
  if (mode === 'blue') return 0;
  if (mode === 'purple') return 1;
  return (index % 2) as Player;
}

export function variantObjectives(variant: RuleVariant): Square[] {
  return [...(variant.rules.objectives ?? OFFICIAL_OBJECTIVES)];
}

/** A ruleset's rules as the lab plays them (objective nodes always spelled out). */
export function variantRules(variant: RuleVariant): Partial<RulesConfig> {
  return { ...variant.rules, objectives: variantObjectives(variant) };
}

/**
 * Pieces of each type one side starts with under `rules` (index = PieceType),
 * read from the engine's starting setup: the two sides mirror each other.
 */
export function armyOf(rules: Partial<RulesConfig>): number[] {
  const setup = startingSetup(rules);
  return PIECE_TYPES.map((t) => setup.filter((p) => p.owner === 0 && p.type === t).length);
}

/** Objective nodes a side must occupy at once to win under `rules` (the engine's normalisation). */
export function nodesNeeded(rules: Partial<RulesConfig>): number {
  const r = makeRules(rules);
  return Math.min(r.objectives.length, r.nodesToWin ?? r.objectives.length);
}

export function sideLabels(config: Pick<LabConfig, 'blue' | 'purple'>): [string, string] {
  return [`Blue ${DIFFICULTY_LABELS[config.blue]}`, `Purple ${DIFFICULTY_LABELS[config.purple]}`];
}

/** "Hard vs Medium" */
export function matchupLabel(config: Pick<LabConfig, 'blue' | 'purple'>): string {
  return `${DIFFICULTY_LABELS[config.blue]} vs ${DIFFICULTY_LABELS[config.purple]}`;
}

export const FIRST_MOVER_LABELS: Record<FirstMoverMode, string> = {
  blue: 'Blue moves first',
  purple: 'Purple moves first',
  alternate: 'Alternating first move',
};

/** Node budget per move for a difficulty under a simulation budget. */
export function nodeBudget(difficulty: Difficulty, budget: SimBudget): number {
  return simAIConfig(difficulty, budget, 0).nodeLimit;
}

/** Maximum search depth (plies) of a difficulty preset. */
export function depthCap(difficulty: Difficulty): number {
  return simAIConfig(difficulty, 'fast', 0).maxDepth;
}

/**
 * Build the job for match `index` of a run. `overrides` let the spectator pick
 * an explicit seed / first player; a replay passes nothing and gets the exact
 * job the batch run used.
 */
export function buildJob(
  config: LabConfig,
  runId: string,
  index: number,
  overrides: { seed?: number; firstPlayer?: Player } = {},
): SimJob {
  const variant = getVariant(config.variantId);
  const seed = overrides.seed ?? matchSeed(config.seed, index);
  const firstPlayer = overrides.firstPlayer ?? firstPlayerFor(config.firstMover, index);
  return {
    runId,
    index,
    seed,
    configs: [simAIConfig(config.blue, config.budget, seed), simAIConfig(config.purple, config.budget, seed + 1)],
    labels: sideLabels(config),
    rules: { ...variantRules(variant), firstPlayer },
    maxPlies: config.maxPlies,
    openingRandomPlies: config.openingPlies,
    openingMargin: OPENING_MARGIN,
  };
}

export function newId(prefix = 'lab'): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `${prefix}-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}`;
}
