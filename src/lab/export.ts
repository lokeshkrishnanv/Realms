/**
 * CSV / JSON downloads for Test Lab runs (Blob + temporary object URL).
 */
import type { SimMatchSummary } from '../engine/simulation';
import { coordName, dimOf, squareLabel } from '../engine/board';
import { getVariant } from '../engine/variants';
import { DIFFICULTY_LABELS, DIMENSION_NAMES, PIECE_NAMES, PIECE_TYPES, type Square } from '../types/game';
import { depthCap, nodeBudget, variantObjectives } from './config';
import { fileStamp } from './format';
import { abilityCounts, recruitCounts, summarizeResults } from './stats';
import type { RunView } from './runView';

export function downloadText(filename: string, text: string, mime: string): void {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function baseName(view: RunView): string {
  const c = view.config;
  const v = view.variant;
  // The brief's rules need no tag; every other ruleset is named, and experiments say so.
  const rules = v.kind === 'original' ? '' : v.kind === 'experimental' ? `-${v.id}-experimental` : `-${v.id}`;
  // A partial sample is marked in the name too: the CSV itself has no status column.
  const status = view.status === 'completed' ? '' : view.status === 'running' ? '-in-progress' : `-${view.status}`;
  return `realms-lab-${fileStamp(view.startedAt)}-${c.blue}-vs-${c.purple}-${c.budget}-${view.completed}m${rules}${status}`;
}

/** "surface_d5": a node in a column name. */
function nodeKey(sq: Square): string {
  return `${DIMENSION_NAMES[dimOf(sq)]}_${coordName(sq)}`.toLowerCase();
}

/**
 * One CSV row per match. The columns follow the run: one "captured_" column per
 * piece type and one pair of "node" columns per objective node, named by square
 * (node1_surface_d5_blue_captures), so a four-node ruleset with Rams lines up as
 * well as the brief's three nodes and six piece types.
 */
export function resultsCSV(results: SimMatchSummary[], objectives: Square[]): string {
  const nodes = objectives.length ? objectives : (results[0]?.stats.objectives ?? []);
  const header = [
    'match',
    'seed',
    'blue',
    'purple',
    'first_player',
    'winner',
    'reason',
    'plies',
    'captures',
    'blue_captures',
    'purple_captures',
    'objective_changes',
    'blue_shifts',
    'purple_shifts',
    'blue_gate_shifts',
    'purple_gate_shifts',
    'blue_pushes',
    'purple_pushes',
    'blue_shields',
    'purple_shields',
    'blue_recruits',
    'purple_recruits',
    'blue_pieces_left',
    'purple_pieces_left',
    ...PIECE_TYPES.map((t) => `captured_${PIECE_NAMES[t].toLowerCase()}`),
    ...nodes.flatMap((sq, i) => [`node${i + 1}_${nodeKey(sq)}_blue_captures`, `node${i + 1}_${nodeKey(sq)}_purple_captures`]),
    'compute_ms',
    'moves',
  ];
  const esc = (v: string | number) => {
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = results.map((r) => {
    const s = r.stats;
    const a = abilityCounts(r);
    const rc = recruitCounts(r);
    return [
      r.index + 1,
      r.seed,
      r.labels[0],
      r.labels[1],
      r.firstPlayer === 0 ? 'Blue' : 'Purple',
      r.winner === null ? 'Draw' : r.winner === 0 ? 'Blue' : 'Purple',
      r.reason,
      r.plies,
      s.captures.total,
      s.captures.byPlayer[0],
      s.captures.byPlayer[1],
      s.objectiveChanges,
      s.shifts[0],
      s.shifts[1],
      a.gateShifts[0],
      a.gateShifts[1],
      a.pushes[0],
      a.pushes[1],
      s.shieldActivations[0],
      s.shieldActivations[1],
      rc.bySide[0],
      rc.bySide[1],
      s.piecesRemaining[0],
      s.piecesRemaining[1],
      ...PIECE_TYPES.map((t) => s.captures.byType[t] ?? 0),
      ...nodes.flatMap((_, i) => [s.nodeCaptures[i]?.[0] ?? 0, s.nodeCaptures[i]?.[1] ?? 0]),
      r.computeMs,
      r.moves.join(' | '),
    ]
      .map(esc)
      .join(',');
  });
  return [header.join(','), ...rows].join('\n');
}

/** Resolved configuration as written to exports (human readable extras included). */
export function exportConfig(view: RunView) {
  const c = view.config;
  const variant = getVariant(c.variantId);
  const v = view.variant;
  return {
    ...c,
    variant: {
      id: v.id,
      name: v.name,
      kind: v.kind,
      official: v.kind === 'original',
      recommended: v.kind === 'recommended',
      experimental: v.kind === 'experimental',
      objectives: (view.extras.objectives.length ? view.extras.objectives : variantObjectives(variant)).map(squareLabel),
      nodesToWin: view.nodesToWin,
      army: Object.fromEntries(PIECE_TYPES.filter((t) => view.army[t] > 0).map((t) => [PIECE_NAMES[t], view.army[t]])),
      rules: variant.id === v.id ? variant.rules : null,
      changes: v.changes,
      ...(v.history ? { history: v.history } : {}),
    },
    ai: {
      blue: { difficulty: DIFFICULTY_LABELS[c.blue], nodesPerMove: nodeBudget(c.blue, c.budget), maxDepth: depthCap(c.blue) },
      purple: { difficulty: DIFFICULTY_LABELS[c.purple], nodesPerMove: nodeBudget(c.purple, c.budget), maxDepth: depthCap(c.purple) },
    },
    status: view.status,
    requestedMatches: view.requested,
    completedMatches: view.completed,
    failedMatches: view.failed,
    workers: view.workers,
    startedAt: new Date(view.startedAt).toISOString(),
    endedAt: view.endedAt ? new Date(view.endedAt).toISOString() : null,
  };
}

export function exportCSV(view: RunView): boolean {
  if (!view.results || view.results.length === 0) return false;
  const sorted = [...view.results].sort((a, b) => a.index - b.index);
  downloadText(`${baseName(view)}.csv`, resultsCSV(sorted, view.extras.objectives), 'text/csv');
  return true;
}

export function exportJSON(view: RunView): void {
  const results = view.results ? [...view.results].sort((a, b) => a.index - b.index) : [];
  // While a run is live the on-screen aggregate is refreshed periodically; recompute it so
  // the exported aggregate always describes exactly the exported results.
  const fresh =
    view.results && results.length > 0 && results.length !== view.aggregate.matches
      ? summarizeResults(results, view.extras.objectives, view.rules)
      : null;
  const payload = {
    config: exportConfig(view),
    aggregate: fresh?.aggregate ?? view.aggregate,
    balanceReport: fresh?.findings ?? view.findings,
    extras: fresh?.extras ?? view.extras,
    results,
    ...(view.results ? {} : { note: 'Saved run summary: per-match results are only kept in memory for the current run.' }),
  };
  downloadText(`${baseName(view)}.json`, JSON.stringify(payload, null, 2), 'application/json');
}
