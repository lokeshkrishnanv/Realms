/**
 * AI-versus-AI match runner shared by the Test Lab (Web Workers) and the
 * Node scripts (scripts/simulate.ts, scripts/tune.ts).
 */
import { PIECE_NAMES, PIECE_TYPES, RESULT_REASON_LABELS, type Difficulty, type Player, type ResultReason, type RulesConfig } from '../types/game';

/** Ways a match can end without a winner. */
const DRAW_REASONS: readonly ResultReason[] = ['no-progress', 'repetition', 'agreement', 'stalemate', 'move-cap'];
import { SearchEngine, getAIConfig, type AIConfig } from './ai';
import { computeMatchStats, type MatchStats } from './analysis';
import { adjudicate, createMatch, playMove, type MatchState } from './game';
import { startingSetup, type PositionSetup } from './gameState';

/** Per-difficulty search budgets for simulations (node limits keep runs fast and reproducible). */
export type SimBudget = 'fast' | 'standard' | 'thorough';

export const SIM_BUDGET_LABELS: Record<SimBudget, string> = {
  fast: 'Fast',
  standard: 'Standard',
  thorough: 'Thorough',
};

const HARD_NODES: Record<SimBudget, number> = { fast: 40_000, standard: 150_000, thorough: 600_000 };
const MEDIUM_NODES: Record<SimBudget, number> = { fast: 8_000, standard: 25_000, thorough: 60_000 };

/** AI configuration used for one side of a simulated match. */
export function simAIConfig(difficulty: Difficulty, budget: SimBudget, seed: number): AIConfig {
  switch (difficulty) {
    case 'easy':
      return getAIConfig('easy', { timeLimitMs: 0, nodeLimit: 20_000, seed });
    case 'medium':
      return getAIConfig('medium', { timeLimitMs: 0, nodeLimit: MEDIUM_NODES[budget], seed });
    case 'hard':
      return getAIConfig('hard', { timeLimitMs: 0, nodeLimit: HARD_NODES[budget], seed });
  }
}

export interface SimMatchOptions {
  /** AI configuration for Blue and for Purple. */
  configs: [AIConfig, AIConfig];
  rules?: Partial<RulesConfig>;
  /** Optional custom starting setup (e.g. piece-handicap experiments); defaults to the official setup. */
  setup?: PositionSetup;
  /** Adjudicate as a draw ('move-cap') after this many half-moves. */
  maxPlies: number;
  /**
   * For this many opening half-moves, pick randomly among moves within
   * `openingMargin` of the best (so repeated matches are not identical).
   */
  openingRandomPlies: number;
  openingMargin: number;
  seed: number;
  /** Engines to use (one per side). Created if omitted. */
  engines?: [SearchEngine, SearchEngine];
  onMove?: (match: MatchState) => void;
}

/** Compact, serialisable summary of one simulated match. */
export interface SimMatchSummary {
  index: number;
  seed: number;
  winner: Player | null;
  reason: ResultReason;
  plies: number;
  firstPlayer: Player;
  labels: [string, string];
  stats: MatchStats;
  /** Notation of every move, for export. */
  moves: string[];
  /** The moving AI's evaluation after each half-move, from Blue's perspective. */
  evals: number[];
  computeMs: number;
  avgDepth: [number, number];
}

export function runSimulatedMatch(opts: SimMatchOptions, index = 0, labels: [string, string] = ['Blue AI', 'Purple AI']): SimMatchSummary {
  const t0 = Date.now();
  const engines = opts.engines ?? [new SearchEngine(18), new SearchEngine(18)];
  engines[0].reset();
  engines[1].reset();
  let match = opts.setup
    ? createMatch({ setup: { ...opts.setup, rules: { ...opts.setup.rules, ...opts.rules } }, now: 0 })
    : createMatch({ rules: opts.rules, now: 0 });
  const depthSum = [0, 0];
  const depthCount = [0, 0];
  let clock = 0;
  while (!match.result) {
    if (match.records.length >= opts.maxPlies) {
      match = adjudicate(match, { winner: null, reason: 'move-cap' }, clock);
      break;
    }
    const pos = match.position;
    const side = pos.turn;
    const base = opts.configs[side];
    const seed = (opts.seed * 7919 + match.records.length * 104729 + side) >>> 0;
    const opening = match.records.length < opts.openingRandomPlies;
    const cfg: AIConfig = opening
      ? {
          ...base,
          maxDepth: Math.min(base.maxDepth, 3),
          multiPV: true,
          varietyMargin: opts.openingMargin,
          blunderChance: 0,
          nodeLimit: 0,
          timeLimitMs: 0,
          seed,
        }
      : { ...base, seed };
    const res = engines[side].search(pos, cfg);
    depthSum[side] += res.depth;
    depthCount[side]++;
    clock += 1;
    match = playMove(match, res.move, {
      now: clock,
      evaluation: side === 0 ? res.score : -res.score,
      searchDepth: res.depth,
    });
    opts.onMove?.(match);
  }
  const stats = computeMatchStats(match, clock);
  return {
    index,
    seed: opts.seed,
    winner: match.result!.winner,
    reason: match.result!.reason,
    plies: match.records.length,
    firstPlayer: match.rules.firstPlayer,
    labels,
    stats,
    moves: match.records.map((r) => r.notation),
    evals: match.records.map((r) => r.evaluation ?? 0),
    computeMs: Date.now() - t0,
    avgDepth: [
      depthCount[0] ? depthSum[0] / depthCount[0] : 0,
      depthCount[1] ? depthSum[1] / depthCount[1] : 0,
    ],
  };
}

/* ------------------------------------------------------------------ */
/* Aggregation + balance report                                        */
/* ------------------------------------------------------------------ */

export interface SimAggregate {
  matches: number;
  wins: [number, number];
  draws: number;
  winRate: [number, number];
  drawRate: number;
  /** Win rate of whoever moved first. */
  firstMoverWinRate: number;
  avgPlies: number;
  medianPlies: number;
  minPlies: number;
  maxPlies: number;
  reasons: Record<string, number>;
  /** Times each objective node changed hands to a player (summed). [node][player] */
  nodeCaptures: number[][];
  /** Average share of half-moves each player held each node. [node][player] */
  nodeHoldShare: number[][];
  /** Captured pieces by type (both colours). */
  capturedByType: number[];
  /** Captured pieces by type, split by the colour that lost them. [player][type] */
  lostByType: number[][];
  avgCaptures: number;
  avgShifts: number;
  avgShields: number;
  shiftsPerMatch: [number, number];
  shieldsPerMatch: [number, number];
  pieceMoveShare: number[];
  /** Win rate split by colour of the winner when the winner made at least one shift vs none. */
  repeatedGameRate: number;
}

export function aggregateResults(results: SimMatchSummary[]): SimAggregate {
  const n = results.length;
  const wins: [number, number] = [0, 0];
  let draws = 0;
  let firstMoverWins = 0;
  const reasons: Record<string, number> = {};
  const k = results[0]?.stats.objectives.length ?? 3;
  const nodeCaptures = Array.from({ length: k }, () => [0, 0]);
  const holdShareSum = Array.from({ length: k }, () => [0, 0]);
  const capturedByType = PIECE_TYPES.map(() => 0);
  const lostByType = [
    PIECE_TYPES.map(() => 0),
    PIECE_TYPES.map(() => 0),
  ];
  const pieceMoves = PIECE_TYPES.map(() => 0);
  let captures = 0;
  let shifts = 0;
  let shields = 0;
  const shiftsP: [number, number] = [0, 0];
  const shieldsP: [number, number] = [0, 0];
  const plies: number[] = [];
  const signatures = new Map<string, number>();

  for (const r of results) {
    if (r.winner === null) draws++;
    else {
      wins[r.winner]++;
      if (r.winner === r.firstPlayer) firstMoverWins++;
    }
    reasons[r.reason] = (reasons[r.reason] ?? 0) + 1;
    plies.push(r.plies);
    const s = r.stats;
    for (let i = 0; i < k; i++) {
      for (const p of [0, 1]) {
        nodeCaptures[i][p] += s.nodeCaptures[i][p];
        holdShareSum[i][p] += r.plies > 0 ? s.controlPlies[i][p] / r.plies : 0;
      }
    }
    for (let t = 0; t < PIECE_TYPES.length; t++) {
      capturedByType[t] += s.captures.byType[t];
      pieceMoves[t] += s.pieceMoves[t];
    }
    for (const p of [0, 1] as const) for (const t of s.captures.lostByPlayer[p]) lostByType[p][t]++;
    captures += s.captures.total;
    shifts += s.shifts[0] + s.shifts[1];
    shields += s.shieldActivations[0] + s.shieldActivations[1];
    shiftsP[0] += s.shifts[0];
    shiftsP[1] += s.shifts[1];
    shieldsP[0] += s.shieldActivations[0];
    shieldsP[1] += s.shieldActivations[1];
    const sig = r.moves.join(' ');
    signatures.set(sig, (signatures.get(sig) ?? 0) + 1);
  }
  plies.sort((a, b) => a - b);
  const totalPieceMoves = pieceMoves.reduce((a, b) => a + b, 0) || 1;
  let duplicates = 0;
  for (const c of signatures.values()) if (c > 1) duplicates += c - 1;
  return {
    matches: n,
    wins,
    draws,
    winRate: [n ? wins[0] / n : 0, n ? wins[1] / n : 0],
    drawRate: n ? draws / n : 0,
    firstMoverWinRate: n ? firstMoverWins / n : 0,
    avgPlies: n ? plies.reduce((a, b) => a + b, 0) / n : 0,
    medianPlies: n ? plies[Math.floor(n / 2)] : 0,
    minPlies: n ? plies[0] : 0,
    maxPlies: n ? plies[n - 1] : 0,
    reasons,
    nodeCaptures,
    nodeHoldShare: holdShareSum.map((row) => row.map((v) => (n ? v / n : 0))),
    capturedByType,
    lostByType,
    avgCaptures: n ? captures / n : 0,
    avgShifts: n ? shifts / n : 0,
    avgShields: n ? shields / n : 0,
    shiftsPerMatch: [n ? shiftsP[0] / n : 0, n ? shiftsP[1] / n : 0],
    shieldsPerMatch: [n ? shieldsP[0] / n : 0, n ? shieldsP[1] / n : 0],
    pieceMoveShare: pieceMoves.map((m) => m / totalPieceMoves),
    repeatedGameRate: n ? duplicates / n : 0,
  };
}

export type BalanceSeverity = 'ok' | 'info' | 'warning' | 'critical';

export interface BalanceFinding {
  severity: BalanceSeverity;
  title: string;
  detail: string;
}

/**
 * Heuristic balance report. Thresholds are deliberately conservative and the
 * report states its sample size - small samples produce "info" level notes only.
 */
/** How many pieces of each type a side starts with under these rules, e.g. "Each side starts with 2 Guards, 2 Lancers, ... and 1 Core." */
function armyNote(rules?: Partial<RulesConfig>): string {
  const blue = startingSetup(rules).filter((p) => p.owner === 0);
  const parts = PIECE_TYPES.map((t) => [t, blue.filter((p) => p.type === t).length] as const)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([t, n]) => `${n} ${PIECE_NAMES[t]}${n === 1 ? '' : 's'}`);
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts.join('');
  return `Each side starts with ${list}.`;
}

export function balanceReport(agg: SimAggregate, results: SimMatchSummary[], rules?: Partial<RulesConfig>): BalanceFinding[] {
  const out: BalanceFinding[] = [];
  const n = agg.matches;
  if (n === 0) return out;
  const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
  const small = n < 30;
  const sev = (s: BalanceSeverity): BalanceSeverity => (small && s !== 'ok' ? 'info' : s);
  // 95% margin of error for a proportion around 50%.
  const moe = 1.96 * Math.sqrt(0.25 / n);

  const decisive = agg.wins[0] + agg.wins[1];
  if (decisive > 0) {
    const blueShare = agg.wins[0] / decisive;
    const gap = Math.abs(blueShare - 0.5);
    if (gap > 0.2) {
      const fav = blueShare > 0.5 ? 'Blue' : 'Purple';
      out.push({
        severity: sev('critical'),
        title: `${fav} wins far more often`,
        detail: `${fav} took ${pct(Math.max(blueShare, 1 - blueShare))} of decisive games (${decisive} decisive of ${n}). ` +
          `Note: the official objectives (Surface D4/E4, Shadow D4) sit on rank 4 - one rank closer to Blue's back rank than to Purple's - and Blue also moves first. ` +
          `Sampling margin is about +/-${pct(moe)}.`,
      });
    } else if (gap > 0.1) {
      const fav = blueShare > 0.5 ? 'Blue' : 'Purple';
      out.push({
        severity: sev('warning'),
        title: `${fav} has an edge`,
        detail: `${fav} won ${pct(Math.max(blueShare, 1 - blueShare))} of decisive games. Sampling margin is about +/-${pct(moe)}.`,
      });
    } else {
      out.push({
        severity: 'ok',
        title: 'Win rates are within 10 points of even',
        detail: `Blue ${pct(agg.winRate[0])}, Purple ${pct(agg.winRate[1])}, draws ${pct(agg.drawRate)}.`,
      });
    }
    // First-mover advantage (only meaningful if both orders were tested or first player != Blue).
    const firstPlayers = new Set(results.map((r) => r.firstPlayer));
    if (agg.firstMoverWinRate / Math.max(1e-9, decisive / n) > 0.7 && firstPlayers.size > 1) {
      out.push({
        severity: sev('warning'),
        title: 'Strong first-move advantage',
        detail: `The player who moved first won ${pct(agg.firstMoverWinRate)} of all matches.`,
      });
    }
  }

  if (agg.drawRate > 0.6) {
    out.push({
      severity: sev('warning'),
      title: 'Most matches are drawn',
      detail: `${pct(agg.drawRate)} of matches ended without a winner (${DRAW_REASONS.filter((r) => agg.reasons[r])
        .map((r) => `${RESULT_REASON_LABELS[r].toLowerCase()}: ${agg.reasons[r]}`)
        .join(', ')}). The objective nodes may be too hard to hold at the same time.`,
    });
  }
  if ((agg.reasons['move-cap'] ?? 0) / n > 0.15) {
    out.push({
      severity: sev('warning'),
      title: 'Matches stall',
      detail: `${pct((agg.reasons['move-cap'] ?? 0) / n)} of matches hit the simulation length cap.${
        rules && rules.progressRule !== 'capture'
          ? ' Under these rules stepping on and off a node resets the 100 half-move counter, so a game can drag on.'
          : ''
      }`,
    });
  }
  if (agg.avgPlies < 30) {
    out.push({
      severity: sev('warning'),
      title: 'Matches end very quickly',
      detail: `Average length is ${agg.avgPlies.toFixed(1)} half-moves. The objectives may be too easy to seize.`,
    });
  }
  if (agg.avgPlies > 250) {
    out.push({
      severity: sev('info'),
      title: 'Matches are long',
      detail: `Average length is ${agg.avgPlies.toFixed(1)} half-moves.`,
    });
  }
  if (agg.repeatedGameRate > 0.2) {
    out.push({
      severity: sev('warning'),
      title: 'Matches are repetitive',
      detail: `${pct(agg.repeatedGameRate)} of matches exactly duplicated an earlier match. Increase opening randomisation to diversify.`,
    });
  }

  // Dimension shifting.
  if (agg.avgShifts < 0.5) {
    out.push({
      severity: sev('warning'),
      title: 'Dimension shifting is underused',
      detail: `Only ${agg.avgShifts.toFixed(2)} shifts per match on average. The Shifter's mobility between boards may not be worth a tempo.`,
    });
  } else if (agg.avgShifts > 12) {
    out.push({
      severity: sev('warning'),
      title: 'Dimension shifting may be overpowered',
      detail: `${agg.avgShifts.toFixed(1)} shifts per match on average.`,
    });
  } else {
    out.push({
      severity: 'ok',
      title: 'Dimension shifting sees regular use',
      detail: `${agg.avgShifts.toFixed(2)} shifts per match on average.`,
    });
  }

  if (agg.avgShields < 0.1) {
    out.push({
      severity: sev('info'),
      title: 'The Warden shield is rarely used',
      detail: `${agg.avgShields.toFixed(2)} activations per match. A one-move shield that costs a turn may be too weak.`,
    });
  }

  // Objective accessibility.
  agg.nodeHoldShare.forEach((row, i) => {
    const total = row[0] + row[1];
    if (total < 0.05) {
      out.push({
        severity: sev('warning'),
        title: `Objective #${i + 1} is rarely occupied`,
        detail: `It was held during only ${pct(total)} of half-moves.`,
      });
    }
    if (row[0] > 3 * row[1] + 0.1 || row[1] > 3 * row[0] + 0.1) {
      const fav = row[0] > row[1] ? 'Blue' : 'Purple';
      out.push({
        severity: sev('warning'),
        title: `Objective #${i + 1} favours ${fav}`,
        detail: `Blue held it ${pct(row[0])} of the time vs Purple ${pct(row[1])}.`,
      });
    }
  });

  // Piece power: pieces that are almost never captured yet move a lot, or vice versa.
  const totalCaptured = agg.capturedByType.reduce((a, b) => a + b, 0);
  if (totalCaptured > 0) {
    const maxIdx = agg.capturedByType.indexOf(Math.max(...agg.capturedByType));
    out.push({
      severity: 'info',
      title: `${PIECE_NAMES[maxIdx]}s are captured most often`,
      detail: `${agg.capturedByType[maxIdx]} of ${totalCaptured} captures (${pct(agg.capturedByType[maxIdx] / totalCaptured)}). ${armyNote(rules)}`,
    });
  }
  const moveShareMax = Math.max(...agg.pieceMoveShare);
  if (moveShareMax > 0.4) {
    const idx = agg.pieceMoveShare.indexOf(moveShareMax);
    out.push({
      severity: sev('warning'),
      title: `${PIECE_NAMES[idx]}s dominate play`,
      detail: `${pct(moveShareMax)} of all actions were made by ${PIECE_NAMES[idx]}s. This piece may be excessively powerful (or the others too weak).`,
    });
  }
  if (small) {
    out.push({
      severity: 'info',
      title: 'Small sample',
      detail: `Only ${n} matches - findings are indicative. Run at least 100 matches before drawing conclusions.`,
    });
  }
  return out;
}

