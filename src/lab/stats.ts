/**
 * Summary numbers derived from simulated match summaries that the engine's
 * aggregateResults() does not provide (histogram, first-mover split, depth,
 * outcome by result reason, Ram pushes, gate crossings...).
 * Pure functions - no UI and no game rules.
 */
import { aggregateResults, balanceReport, type BalanceFinding, type SimAggregate, type SimMatchSummary } from '../engine/simulation';
import { DIMENSION_CODES, PIECE_LETTERS, PieceType, type Player, type RulesConfig, type Square } from '../types/game';
import { armyOf, nodesNeeded } from './config';
import type { FirstMoverSplit, LengthBin, LengthHistogram, OutcomeSplit, RecruitmentStats, RunExtras } from './types';

const NICE_STEPS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000];

/** Smallest "nice" bin size giving at most `maxBins` bins up to `maxValue`. */
export function niceBinSize(maxValue: number, maxBins = 24): number {
  for (const s of NICE_STEPS) if (Math.ceil((maxValue + 1) / s) <= maxBins) return s;
  return NICE_STEPS[NICE_STEPS.length - 1];
}

/** Histogram of match lengths, each bin split by outcome. */
export function lengthHistogram(results: SimMatchSummary[]): LengthHistogram {
  if (results.length === 0) return { binSize: 10, bins: [] };
  let min = Infinity;
  let max = 0;
  for (const r of results) {
    if (r.plies < min) min = r.plies;
    if (r.plies > max) max = r.plies;
  }
  const binSize = niceBinSize(max - min);
  const start = Math.floor(min / binSize) * binSize;
  const count = Math.floor((max - start) / binSize) + 1;
  const bins: LengthBin[] = Array.from({ length: count }, (_, i) => ({
    from: start + i * binSize,
    to: start + (i + 1) * binSize - 1,
    counts: [0, 0, 0],
  }));
  for (const r of results) {
    const b = bins[Math.min(count - 1, Math.floor((r.plies - start) / binSize))];
    b.counts[r.winner === null ? 2 : r.winner]++;
  }
  return { binSize, bins };
}

function firstMoverSplit(results: SimMatchSummary[]): FirstMoverSplit[] {
  const out: FirstMoverSplit[] = [];
  for (const fp of [0, 1] as Player[]) {
    const subset = results.filter((r) => r.firstPlayer === fp);
    if (subset.length === 0) continue;
    const wins: [number, number] = [0, 0];
    let draws = 0;
    for (const r of subset) {
      if (r.winner === null) draws++;
      else wins[r.winner]++;
    }
    out.push({ firstPlayer: fp, matches: subset.length, wins, draws });
  }
  return out;
}

/** How the matches ended: for each result reason, [Blue wins, Purple wins, draws]. */
export function outcomeByReason(results: SimMatchSummary[]): Record<string, OutcomeSplit> {
  const out: Record<string, OutcomeSplit> = {};
  for (const r of results) {
    const row = (out[r.reason] ??= [0, 0, 0]);
    row[r.winner === null ? 2 : r.winner]++;
  }
  return out;
}

/*
 * Ram pushes and gate crossings are not counted by the engine's match stats;
 * they are read from each match's move list, in the engine's notation:
 *   "Sh R E2^E3"      a Ram on E2 pushes the piece on E3 (^ = push)
 *   "Su G C4>Sh C4"   a shift; any letter but the Shifter's crossed through the gate
 * Every half-move alternates the side to move (passes and shields included), so
 * move i was made by the first player when i is even.
 */
const DIM = DIMENSION_CODES.join('|');
const SHIFT_RE = new RegExp(`^(?:${DIM}) ([A-Z]) [A-H][1-8]>`);
const PUSH_RE = new RegExp(`^(?:${DIM}) [A-Z] [A-H][1-8]\\^`);
const SHIFTER_LETTER = PIECE_LETTERS[PieceType.Shifter];
/** "Su +G C2": a Guard from the reserve recruited onto Surface C2. */
const RECRUIT_RE = new RegExp(`^(?:${DIM}) \\+([A-Z]) [A-H][1-8]`);

/** Recruitments by each side in one match, and the piece types recruited (in order). */
export function recruitCounts(r: Pick<SimMatchSummary, 'moves' | 'firstPlayer'>): { bySide: [number, number]; types: PieceType[] } {
  const bySide: [number, number] = [0, 0];
  const types: PieceType[] = [];
  r.moves.forEach((m, i) => {
    const hit = RECRUIT_RE.exec(m);
    if (!hit) return;
    const type = PIECE_LETTERS.indexOf(hit[1]);
    if (type < 0) return;
    bySide[(r.firstPlayer ^ (i & 1)) as Player]++;
    types.push(type as PieceType);
  });
  return { bySide, types };
}

/** Recruitment across a run: how often, which pieces, and how matches with recruitment ended compared with the rest. */
export function recruitmentStats(results: SimMatchSummary[]): RecruitmentStats {
  const n = results.length;
  const per: [number, number] = [0, 0];
  const byType = Array.from({ length: PieceType.Ram + 1 }, () => 0);
  const outcomesWith: OutcomeSplit = [0, 0, 0];
  const outcomesWithout: OutcomeSplit = [0, 0, 0];
  let pliesWith = 0;
  let pliesWithout = 0;
  let matchesWith = 0;
  for (const r of results) {
    const c = recruitCounts(r);
    per[0] += c.bySide[0];
    per[1] += c.bySide[1];
    for (const t of c.types) byType[t]++;
    const outcome = r.winner === null ? 2 : r.winner;
    if (c.types.length > 0) {
      matchesWith++;
      outcomesWith[outcome]++;
      pliesWith += r.plies;
    } else {
      outcomesWithout[outcome]++;
      pliesWithout += r.plies;
    }
  }
  return {
    perMatch: [n ? per[0] / n : 0, n ? per[1] / n : 0],
    byType,
    matchesWith,
    outcomesWith,
    outcomesWithout,
    avgPliesWith: matchesWith ? pliesWith / matchesWith : 0,
    avgPliesWithout: n - matchesWith ? pliesWithout / (n - matchesWith) : 0,
  };
}

/** Ram pushes and gate crossings (shifts by pieces other than the Shifter) by each side in one match. */
export function abilityCounts(r: Pick<SimMatchSummary, 'moves' | 'firstPlayer'>): { pushes: [number, number]; gateShifts: [number, number] } {
  const pushes: [number, number] = [0, 0];
  const gateShifts: [number, number] = [0, 0];
  r.moves.forEach((m, i) => {
    const side = (r.firstPlayer ^ (i & 1)) as Player;
    if (PUSH_RE.test(m)) pushes[side]++;
    else {
      const shift = SHIFT_RE.exec(m);
      if (shift && shift[1] !== SHIFTER_LETTER) gateShifts[side]++;
    }
  });
  return { pushes, gateShifts };
}

/**
 * `fallbackObjectives` names the nodes when there are no results yet; `rules`
 * (the run's ruleset) gives the starting army and the nodes needed to win.
 */
export function computeExtras(results: SimMatchSummary[], fallbackObjectives: Square[], rules?: Partial<RulesConfig>): RunExtras {
  const n = results.length;
  let depthSum: [number, number] = [0, 0];
  let depthN = 0;
  let compute = 0;
  let objectiveChanges = 0;
  const captures: [number, number] = [0, 0];
  const pushes: [number, number] = [0, 0];
  const gateShifts: [number, number] = [0, 0];
  const left: [number, number] = [0, 0];
  for (const r of results) {
    if (Array.isArray(r.avgDepth) && r.avgDepth.length === 2) {
      depthSum = [depthSum[0] + r.avgDepth[0], depthSum[1] + r.avgDepth[1]];
      depthN++;
    }
    compute += r.computeMs;
    objectiveChanges += r.stats.objectiveChanges;
    captures[0] += r.stats.captures.byPlayer[0];
    captures[1] += r.stats.captures.byPlayer[1];
    left[0] += r.stats.piecesRemaining[0];
    left[1] += r.stats.piecesRemaining[1];
    const a = abilityCounts(r);
    for (const p of [0, 1] as const) {
      pushes[p] += a.pushes[p];
      gateShifts[p] += a.gateShifts[p];
    }
  }
  const perMatch = (v: [number, number]): [number, number] => [n ? v[0] / n : 0, n ? v[1] / n : 0];
  const objectives = results[0]?.stats.objectives ? [...results[0].stats.objectives] : [...fallbackObjectives];
  const extras: RunExtras = {
    objectives,
    avgDepth: depthN > 0 ? [depthSum[0] / depthN, depthSum[1] / depthN] : null,
    firstMover: firstMoverSplit(results),
    lengths: lengthHistogram(results),
    avgComputeMs: n ? compute / n : 0,
    avgObjectiveChanges: n ? objectiveChanges / n : 0,
    capturesPerMatch: perMatch(captures),
    reasonsByOutcome: outcomeByReason(results),
    pushesPerMatch: perMatch(pushes),
    gateShiftsPerMatch: perMatch(gateShifts),
    piecesLeftPerMatch: perMatch(left),
  };
  if (rules) {
    extras.army = armyOf(rules);
    extras.nodesToWin = nodesNeeded({ ...rules, objectives });
  }
  if (rules?.recruitment) extras.recruitment = recruitmentStats(results);
  return extras;
}

export interface RunSummary {
  aggregate: SimAggregate;
  findings: BalanceFinding[];
  extras: RunExtras;
}

/** Aggregate + balance report + extras for a set of finished matches (ordered by index). */
export function summarizeResults(results: SimMatchSummary[], fallbackObjectives: Square[], rules?: Partial<RulesConfig>): RunSummary {
  const sorted = [...results].sort((a, b) => a.index - b.index);
  const aggregate = aggregateResults(sorted);
  return {
    aggregate,
    findings: balanceReport(aggregate, sorted, rules),
    extras: computeExtras(sorted, fallbackObjectives, rules),
  };
}
