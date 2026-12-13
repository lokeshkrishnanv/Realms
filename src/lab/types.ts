/**
 * Data model of the Test Lab (AI-versus-AI balance testing).
 *
 * Everything here is plain JSON so it can be persisted (run history) and
 * exported. Lab data is completely separate from human games.
 */
import type { BalanceFinding, SimAggregate, SimBudget } from '../engine/simulation';
import type { Difficulty, Player, Square } from '../types/game';

/*
 * Compatibility: run summaries saved before the Ram existed have six entries in
 * the aggregate's per-piece-type arrays and no army / reasonsByOutcome extras.
 * storage.ts pads those arrays on load and runView.ts derives what is missing
 * from the run's ruleset, so the report never reads past an array.
 */

/** Who moves first in each simulated match. */
export type FirstMoverMode = 'blue' | 'purple' | 'alternate';

/** 'random' draws a fresh base seed for every run; 'fixed' reuses `seed`. */
export type SeedMode = 'random' | 'fixed';

export interface LabConfig {
  /** Matches per run (1-1000). */
  matches: number;
  /** AI difficulty of the Blue side. */
  blue: Difficulty;
  /** AI difficulty of the Purple side. */
  purple: Difficulty;
  firstMover: FirstMoverMode;
  /** Node budget per move (see simAIConfig). */
  budget: SimBudget;
  /** Randomised opening half-moves (0-8). */
  openingPlies: number;
  /** Matches longer than this are adjudicated draws ('move-cap'). */
  maxPlies: number;
  /** Parallel Web Workers. */
  workers: number;
  /** Rule variant id from RULE_VARIANTS. */
  variantId: string;
  seedMode: SeedMode;
  /** Base seed: match i uses seed + i. For a finished run this is the seed actually used. */
  seed: number;
}

export type RunStatus = 'running' | 'completed' | 'stopped' | 'failed';

/** Outcome split for the matches in which one particular colour moved first. */
export interface FirstMoverSplit {
  firstPlayer: Player;
  matches: number;
  /** Wins by [Blue, Purple]. */
  wins: [number, number];
  draws: number;
}

export interface LengthBin {
  /** Inclusive lower bound (half-moves). */
  from: number;
  /** Inclusive upper bound (half-moves). */
  to: number;
  /** Matches in this bin ending in [Blue win, Purple win, draw]. */
  counts: [number, number, number];
}

export interface LengthHistogram {
  binSize: number;
  bins: LengthBin[];
}

/** Matches that ended for one reason, split by outcome: [Blue wins, Purple wins, draws]. */
export type OutcomeSplit = [number, number, number];

/**
 * Derived summary numbers not contained in SimAggregate (kept for saved runs too).
 * The optional fields were added with the Standard rules (Rams, the Shifter gate,
 * elimination); runs saved before then do not have them.
 */
export interface RunExtras {
  /** Objective node squares, index-aligned with the aggregate's node arrays. */
  objectives: Square[];
  /** Average deepest completed search iteration per side, or null if unknown. */
  avgDepth: [number, number] | null;
  firstMover: FirstMoverSplit[];
  lengths: LengthHistogram;
  /** Average worker compute time per match (ms). */
  avgComputeMs: number;
  /** Average half-moves per match in which objective control changed. */
  avgObjectiveChanges: number;
  /** Average captures made BY [Blue, Purple] per match. */
  capturesPerMatch: [number, number];
  /** Pieces of each type one side starts with under the run's rules (index = PieceType). */
  army?: number[];
  /** Objective nodes a side must occupy at once to win. */
  nodesToWin?: number;
  /** How the matches ended, keyed by result reason. */
  reasonsByOutcome?: Record<string, OutcomeSplit>;
  /** Average Ram pushes per match by [Blue, Purple]. */
  pushesPerMatch?: [number, number];
  /** Average shifts per match by pieces other than the Shifter (through the Shifter gate), by [Blue, Purple]. */
  gateShiftsPerMatch?: [number, number];
  /** Average pieces [Blue, Purple] still had when the match ended. */
  piecesLeftPerMatch?: [number, number];
  /** Recruitment statistics (runs under rules with recruitment, or saved before it: absent). */
  recruitment?: RecruitmentStats;
}

/** How recruitment was used across a run (read from each match's move list). */
export interface RecruitmentStats {
  /** Average recruitments per match by [Blue, Purple]. */
  perMatch: [number, number];
  /** Recruitments by piece type across the run (index = PieceType). */
  byType: number[];
  /** Matches with at least one recruitment. */
  matchesWith: number;
  /** Outcomes [Blue wins, Purple wins, draws] of the matches with at least one recruitment, and of the rest. */
  outcomesWith: OutcomeSplit;
  outcomesWithout: OutcomeSplit;
  /** Average length in half-moves of the matches with at least one recruitment, and of the rest (0 when none). */
  avgPliesWith: number;
  avgPliesWithout: number;
}

/** A saved run: configuration + aggregate only (no per-match results). */
export interface LabRunRecord {
  version: 1;
  id: string;
  startedAt: number;
  endedAt: number;
  status: Exclude<RunStatus, 'running'>;
  config: LabConfig;
  variantName: string;
  variantOfficial: boolean;
  requested: number;
  completed: number;
  failed: number;
  workers: number;
  aggregate: SimAggregate;
  findings: BalanceFinding[];
  extras: RunExtras;
}
