// @vitest-environment jsdom
/**
 * The Test Lab run report on real simulated matches under the default
 * Standard rules (here without recruitment, where eliminations are common in
 * short Easy matches): seven piece types, wins by elimination told apart from wins
 * on the nodes, gate crossings, four nodes, and the matches table's Ending
 * filter. A run saved before the Ram (six piece types, Balanced) still opens.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { SearchEngine } from '../../engine/ai';
import { runSimulatedMatch, type SimMatchSummary } from '../../engine/simulation';
import { getVariant } from '../../engine/variants';
import { buildJob, defaultConfig, variantObjectives, variantRules } from '../../lab/config';
import { useLabStore } from '../../lab/labStore';
import { recordFromRun, type CurrentRun } from '../../lab/runView';
import { summarizeResults } from '../../lab/stats';
import { normalizeRecord } from '../../lab/storage';
import type { LabConfig, LabRunRecord } from '../../lab/types';
import { ResultsView } from './ResultsView';

const config: LabConfig = {
  ...defaultConfig(),
  matches: 4,
  blue: 'easy',
  purple: 'easy',
  firstMover: 'alternate',
  budget: 'fast',
  openingPlies: 2,
  maxPlies: 160,
  seed: 4242, // under the Standard formation these four Easy matches include a win by elimination
  seedMode: 'fixed',
  variantId: 'standard-norecruit',
};
const rules = variantRules(getVariant('standard-norecruit'));
const objectives = variantObjectives(getVariant('standard-norecruit'));
let results: SimMatchSummary[] = [];

beforeAll(() => {
  const engines: [SearchEngine, SearchEngine] = [new SearchEngine(16), new SearchEngine(16)];
  results = Array.from({ length: config.matches }, (_, i) => {
    const job = buildJob(config, 'report-test', i);
    return runSimulatedMatch(
      {
        configs: job.configs,
        rules: job.rules,
        maxPlies: job.maxPlies,
        openingRandomPlies: job.openingRandomPlies,
        openingMargin: job.openingMargin,
        seed: job.seed,
        engines,
      },
      job.index,
      job.labels,
    );
  });
});

afterEach(() => {
  cleanup();
  act(() => useLabStore.setState({ run: null, history: [], selectedHistoryId: null }));
});

function completedRun(): CurrentRun {
  const s = summarizeResults(results, objectives, rules);
  return {
    id: 'report-run',
    config,
    total: results.length,
    startedAt: Date.UTC(2026, 11, 10, 12, 0, 0),
    endedAt: Date.UTC(2026, 11, 10, 12, 0, 9),
    status: 'completed',
    results,
    failures: [],
    ...s,
    aggregatedCount: results.length,
    workers: 2,
    error: null,
    storageWarning: null,
  };
}

const rowHeaders = (table: HTMLElement) => within(table).getAllByRole('rowheader').map((h) => h.textContent);

describe('Test Lab run report', () => {
  it('reports a run with recruitment: per match, by type, and with against without', () => {
    // Two short Easy matches under the Standard rules, which have recruitment.
    const cfg: LabConfig = { ...config, variantId: 'standard', matches: 2, maxPlies: 120 };
    const engines: [SearchEngine, SearchEngine] = [new SearchEngine(16), new SearchEngine(16)];
    const run = Array.from({ length: 2 }, (_, i) => {
      const job = buildJob(cfg, 'recruit-test', i);
      return runSimulatedMatch(
        { configs: job.configs, rules: job.rules, maxPlies: job.maxPlies, openingRandomPlies: job.openingRandomPlies, openingMargin: job.openingMargin, seed: job.seed, engines },
        job.index,
        job.labels,
      );
    });
    const stdRules = variantRules(getVariant('standard'));
    const s = summarizeResults(run, variantObjectives(getVariant('standard')), stdRules);
    const r = s.extras.recruitment!;
    const recruits = run.reduce((n, m) => n + m.stats.recruits[0] + m.stats.recruits[1], 0);
    expect(recruits).toBeGreaterThan(0);
    // The lab reads recruitments from the move lists; they agree with the engine's own counts.
    expect(Math.round((r.perMatch[0] + r.perMatch[1]) * run.length)).toBe(recruits);
    expect(r.byType.reduce((a, b) => a + b, 0)).toBe(recruits);
    expect(r.matchesWith).toBe(run.filter((m) => m.stats.recruits[0] + m.stats.recruits[1] > 0).length);

    const live: CurrentRun = { ...completedRun(), id: 'recruit-run', config: cfg, total: run.length, results: run, ...s, aggregatedCount: run.length };
    act(() => useLabStore.setState({ run: live, history: [], selectedHistoryId: null, view: 'results' }));
    render(<ResultsView />);
    expect(screen.getByRole('heading', { name: /Recruitment/ })).toBeTruthy();
    expect(screen.getByText('Matches with a recruitment')).toBeTruthy();
    expect(screen.getByRole('table', { name: /Recruitments by piece type/ })).toBeTruthy();
    expect(screen.getByText('With at least one recruitment')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/undefined|NaN/);
  });

  it('reports a Standard run: the Ram, elimination, gate crossings and four nodes', () => {
    // These seeded matches include a win by elimination: the report must count it as decisive, with its winner.
    const eliminations = results.filter((r) => r.reason === 'elimination');
    expect(eliminations.length).toBeGreaterThan(0);
    const blueEliminations = eliminations.filter((r) => r.winner === 0).length;

    act(() => useLabStore.setState({ run: completedRun(), history: [], selectedHistoryId: null, view: 'results' }));
    render(<ResultsView />);

    const endings = screen.getByRole('table', { name: /How the matches ended/ });
    const elimination = within(endings).getByText('Elimination').closest('tr')!;
    expect(elimination.textContent).toContain(`Blue ${blueEliminations} · Purple ${eliminations.length - blueEliminations}`);

    // Seven piece types: the Ram is listed with the pieces lost and the actions made.
    const captures = screen.getByRole('table', { name: /Pieces captured across all matches/ });
    expect(rowHeaders(captures)).toHaveLength(7);
    expect(within(captures).getByText('Ram')).toBeTruthy();
    const share = screen.getByRole('table', { name: /Share of all actions/ });
    expect(rowHeaders(share)).toHaveLength(7);
    const note = screen.getByText(/each side starts with/);
    expect(note.textContent).toContain('each side starts with two Guards, Lancers, Wardens and Rams but one Core, Tower and Shifter (11 pieces).');
    expect(screen.getByText(/Share of the army \(11 pieces per side\)/)).toBeTruthy();

    // Abilities under the Standard rules: gate crossings and Ram pushes.
    const abilities = screen.getByRole('table', { name: /Abilities used/ });
    expect(rowHeaders(abilities)).toEqual(['Dimension shifts', 'Gate crossings', 'Ram pushes', 'Warden shields', 'Captures made']);

    // Four nodes, two per board, all four needed.
    const nodes = screen.getByRole('table', { name: /took control of each objective node/ });
    expect(rowHeaders(nodes)).toEqual(['Surface D5', 'Surface E4', 'Shadow D4', 'Shadow E5']);
    expect(screen.getByText(/A side wins by occupying all four nodes at once/)).toBeTruthy();

    // The findings give the draw reasons only, in words (the engine lists every ending, wins included, by id).
    const drawn = results.filter((r) => r.winner === null);
    if (drawn.length / results.length > 0.6) {
      const caps = drawn.filter((r) => r.reason === 'move-cap').length;
      const finding = screen.getByText(/ended without a winner/);
      expect(finding.textContent).toContain(`ended without a winner (simulation length cap: ${caps}`);
      expect(finding.textContent).not.toMatch(/elimination \d|move-cap/);
    }

    // The matches table shows the elimination games on their own.
    const matches = screen.getByRole('table', { name: /Per-match results/ });
    expect(within(matches).getAllByRole('row')).toHaveLength(results.length + 1);
    fireEvent.change(screen.getByRole('combobox', { name: /Ending/ }), { target: { value: 'elimination' } });
    expect(within(matches).getAllByRole('row')).toHaveLength(eliminations.length + 1);
    expect(within(matches).getAllByText('Elimination')).toHaveLength(eliminations.length);

    expect(document.body.textContent).not.toMatch(/undefined|NaN/);
  });

  it('opens a run saved before the Ram: no Ram row, the eight-piece army, and Balanced named as the earlier default', () => {
    // A summary as the lab saved it before: six piece types, three nodes, Balanced, none of the newer extras.
    const s = summarizeResults(results, objectives, rules);
    const six = (v: number[]) => v.slice(0, 6);
    const balancedNodes = variantObjectives(getVariant('balanced'));
    const current = recordFromRun(completedRun())!;
    const old = {
      ...current,
      id: 'saved-before-the-ram',
      config: { ...config, variantId: 'balanced' },
      variantName: 'Balanced',
      aggregate: {
        ...s.aggregate,
        capturedByType: six(s.aggregate.capturedByType),
        lostByType: [six(s.aggregate.lostByType[0]), six(s.aggregate.lostByType[1])],
        pieceMoveShare: six(s.aggregate.pieceMoveShare),
        nodeCaptures: s.aggregate.nodeCaptures.slice(0, 3),
        nodeHoldShare: s.aggregate.nodeHoldShare.slice(0, 3),
        reasons: { objectives: 1, 'no-progress': 3 },
      },
      extras: {
        objectives: balancedNodes,
        avgDepth: s.extras.avgDepth,
        firstMover: s.extras.firstMover,
        lengths: s.extras.lengths,
        avgComputeMs: s.extras.avgComputeMs,
        avgObjectiveChanges: s.extras.avgObjectiveChanges,
        capturesPerMatch: s.extras.capturesPerMatch,
      },
    } as LabRunRecord;
    const saved = normalizeRecord(old);
    act(() => useLabStore.setState({ run: null, history: [saved], selectedHistoryId: saved.id, view: 'results' }));
    render(<ResultsView />);

    expect(screen.getAllByText(/Saved summary/).length).toBeGreaterThan(0);
    expect(screen.getByText(/The default ruleset before Standard, with three nodes/)).toBeTruthy();
    const captures = screen.queryByRole('table', { name: /Pieces captured across all matches/ });
    if (captures) expect(within(captures).queryByText('Ram')).toBeNull();
    expect(within(screen.getByRole('table', { name: /Share of all actions/ })).queryByText('Ram')).toBeNull();
    expect(screen.getByText(/Share of the army \(8 pieces per side\)/)).toBeTruthy();
    const abilities = screen.getByRole('table', { name: /Abilities used/ });
    expect(rowHeaders(abilities)).toEqual(['Dimension shifts', 'Warden shields', 'Captures made']);
    // A run without recruitment says so in the Recruitment section.
    expect(screen.getByText(/These rules have no recruitment/)).toBeTruthy();
    expect(rowHeaders(screen.getByRole('table', { name: /took control of each objective node/ }))).toEqual([
      'Surface D4',
      'Surface D5',
      'Shadow D5',
    ]);
    expect(screen.getByText(/A side wins by occupying all three nodes at once/)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/undefined|NaN/);
  });
});
