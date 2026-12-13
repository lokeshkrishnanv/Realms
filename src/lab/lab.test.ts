/**
 * Test Lab logic (no UI): ruleset classification, configuration limits, the
 * jobs sent to the workers, run statistics on real simulated matches, the run
 * record round trip, exports and persistence - which must never touch the
 * human game history.
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { SearchEngine, WIN_SCORE } from '../engine/ai';
import { parseSquare } from '../engine/board';
import { createMatch, tryAction, type MatchState } from '../engine/game';
import { runSimulatedMatch, type SimMatchSummary } from '../engine/simulation';
import { RULE_VARIANTS, defaultRulesetId, getVariant } from '../engine/variants';
import { MoveKind, PIECE_TYPES, PieceType } from '../types/game';
import { armyOf, buildJob, defaultConfig, firstPlayerFor, matchSeed, nodesNeeded, sanitizeConfig, variantObjectives, variantRules } from './config';
import { exportConfig, resultsCSV } from './export';
import { formatEval, int, pct, typeset } from './format';
import { recordFromRun, viewFromRecord, viewFromRun, type CurrentRun } from './runView';
import { abilityCounts, lengthHistogram, niceBinSize, outcomeByReason, summarizeResults } from './stats';
import {
  LAB_CONFIG_KEY,
  LAB_RUNS_KEY,
  LEGACY_LAB_CONFIG_KEY,
  MAX_SAVED_RUNS,
  loadLabConfig,
  loadRunHistory,
  saveLabConfig,
  saveRunHistory,
} from './storage';
import type { LabConfig, LabRunRecord } from './types';
import { describeVariant, ruleTags, rulesName, rulesPhrase, variantGroups, variantKind } from './variantInfo';

/* ------------------------------------------------------------------ */
/* Rulesets                                                            */
/* ------------------------------------------------------------------ */

describe('ruleset presentation', () => {
  it('classifies every variant from its data: recommended, the brief, experiments', () => {
    for (const v of RULE_VARIANTS) {
      const kind = variantKind(v);
      if (v.official) expect(kind).toBe('original');
      else if (v.recommended) expect(kind).toBe('recommended');
      else if (!v.playable) expect(kind).toBe('experimental');
    }
    expect(variantKind(getVariant(defaultRulesetId()))).toBe('recommended');
    // One ruleset is played; the older ones are retired (named only for runs saved under them).
    expect(defaultRulesetId()).toBe('standard');
    expect(variantKind(getVariant('standard'))).toBe('recommended');
    for (const id of ['standard-three', 'official', 'balanced', 'standard-no-recharge']) expect(variantKind(getVariant(id))).toBe('retired');
  });

  it('offers only the Standard rules for testing', () => {
    const { main, experimental } = variantGroups();
    expect(main.map((v) => v.id)).toEqual(['standard']);
    expect(experimental).toEqual([]);
    expect(main.length + experimental.length).toBe(RULE_VARIANTS.length);
  });

  it('names rulesets without doubling "rules" and flags experiments', () => {
    expect(rulesName(describeVariant('standard'))).toBe('Standard rules');
    // Runs saved under retired rulesets keep their names, marked as retired.
    expect(rulesName(describeVariant('standard-three'))).toBe('Standard rules, any three nodes (retired)');
    expect(rulesName(describeVariant('official'))).toBe('Original rules (retired)');
    expect(rulesName(describeVariant('balanced'))).toBe('Balanced rules (retired)');
    expect(rulesName(describeVariant('gone-for-good', { name: 'Old layout', official: false }))).toBe('Old layout rules (retired)');
    expect(rulesPhrase('Original rules')).toBe('Original rules');
  });

  it('says that Balanced was the default before Standard', () => {
    expect(describeVariant('balanced').history).toMatch(/default ruleset before Standard/);
    expect(describeVariant('standard').history).toBe('');
    expect(describeVariant('official').history).toBe('');
  });

  it('reads rule tags and changes from the variant data', () => {
    const balanced = getVariant('balanced');
    expect(ruleTags(balanced)).toEqual(['Progress = captures only']);
    expect(ruleTags(getVariant('standard'))).toEqual(['Shifter gate', 'Rams', 'Recruitment', 'Progress = captures only']);
    expect(ruleTags(getVariant('standard-three'))).toEqual(['Any 3 of 4 nodes win', 'Shifter gate', 'Rams', 'Recruitment', 'Progress = captures only']);
    expect(ruleTags(getVariant('standard-norecruit'))).toEqual(['Shifter gate', 'Rams', 'Progress = captures only']);
    expect(ruleTags(getVariant('official'))).toEqual([]);
    expect(describeVariant('balanced').changes).toEqual(balanced.changes);
    expect(describeVariant('standard').changes).toEqual(getVariant('standard').changes);
    expect(describeVariant('official').changes).toEqual([]);
  });

  it('keeps the saved name of a run whose ruleset no longer exists', () => {
    const d = describeVariant('retired-variant', { name: 'Retired layout', official: false });
    expect(d).toMatchObject({ name: 'Retired layout', kind: 'retired', changes: [], history: '' });
  });
});

/* ------------------------------------------------------------------ */
/* Configuration                                                       */
/* ------------------------------------------------------------------ */

describe('lab configuration', () => {
  it('defaults to the ruleset new games use', () => {
    expect(defaultConfig().variantId).toBe(defaultRulesetId());
    expect(defaultConfig().variantId).toBe('standard');
  });

  it("reads each ruleset's army and winning node count from the engine", () => {
    const standard = variantRules(getVariant('standard'));
    expect(armyOf(standard)[PieceType.Ram]).toBe(2);
    expect(armyOf(standard)[PieceType.Warden]).toBe(2);
    expect(armyOf(standard).reduce((a, b) => a + b, 0)).toBe(11);
    expect(armyOf(variantRules(getVariant('official')))[PieceType.Ram]).toBe(0);
    expect(armyOf(variantRules(getVariant('official'))).reduce((a, b) => a + b, 0)).toBe(8);
    expect(armyOf(standard)).toHaveLength(PIECE_TYPES.length);
    expect(nodesNeeded(standard)).toBe(4);
    expect(nodesNeeded(variantRules(getVariant('standard-three')))).toBe(3);
    expect(nodesNeeded(variantRules(getVariant('official')))).toBe(3);
  });

  it('clamps and repairs persisted values', () => {
    const c = sanitizeConfig({
      matches: 5000,
      blue: 'godlike' as never,
      purple: 'easy',
      openingPlies: -3,
      maxPlies: 10,
      variantId: 'nope',
      seed: -1,
    });
    expect(c.matches).toBe(1000);
    expect(c.blue).toBe(defaultConfig().blue);
    expect(c.purple).toBe('easy');
    expect(c.openingPlies).toBe(0);
    expect(c.maxPlies).toBe(50);
    expect(c.variantId).toBe(defaultRulesetId());
    expect(c.seed).toBe(0);
    expect(sanitizeConfig({ matches: 0 }).matches).toBe(1);
  });

  it('builds each match job from the configuration: seeds, sides, first player and ruleset', () => {
    const config: LabConfig = { ...defaultConfig(), blue: 'hard', purple: 'easy', firstMover: 'alternate', seed: 77, variantId: 'balanced' };
    const job0 = buildJob(config, 'run', 0);
    const job1 = buildJob(config, 'run', 1);
    expect(job0.seed).toBe(matchSeed(77, 0));
    expect(job1.seed).toBe(78);
    expect(job0.rules.firstPlayer).toBe(0);
    expect(job1.rules.firstPlayer).toBe(1);
    expect(job0.rules.objectives).toEqual(variantObjectives(getVariant('balanced')));
    expect(job0.rules.progressRule).toBe('capture');
    expect(job0.configs[0].nodeLimit).toBeGreaterThan(job0.configs[1].nodeLimit);
    expect(firstPlayerFor('purple', 4)).toBe(1);
    // The default ruleset's switches reach the worker: four nodes, the gate and the Rams.
    const std = buildJob({ ...config, variantId: 'standard' }, 'run', 0);
    expect(std.rules.objectives).toEqual(variantObjectives(getVariant('standard')));
    expect(std.rules.objectives).toHaveLength(4);
    expect(std.rules).toMatchObject({ shiftGate: true, rams: true, progressRule: 'capture' });
    expect(buildJob({ ...config, variantId: 'standard-three' }, 'run', 0).rules.nodesToWin).toBe(3);
  });
});

/* ------------------------------------------------------------------ */
/* Statistics on real simulated matches                                */
/* ------------------------------------------------------------------ */

describe('run statistics', () => {
  // The default ruleset: four nodes, the Shifter gate and two Rams a side.
  const config: LabConfig = {
    ...defaultConfig(),
    matches: 4,
    blue: 'easy',
    purple: 'easy',
    firstMover: 'alternate',
    budget: 'fast',
    openingPlies: 2,
    maxPlies: 160,
    seed: 4242,
    seedMode: 'fixed',
    variantId: 'standard',
  };
  const rules = variantRules(getVariant('standard'));
  const objectives = variantObjectives(getVariant('standard'));
  let results: SimMatchSummary[] = [];
  /** The final match state of each result, to check what the lab reads from the notation. */
  const finals: MatchState[] = [];

  beforeAll(() => {
    const engines: [SearchEngine, SearchEngine] = [new SearchEngine(16), new SearchEngine(16)];
    results = Array.from({ length: config.matches }, (_, i) => {
      const job = buildJob(config, 'test-run', i);
      return runSimulatedMatch(
        {
          configs: job.configs,
          rules: job.rules,
          maxPlies: job.maxPlies,
          openingRandomPlies: job.openingRandomPlies,
          openingMargin: job.openingMargin,
          seed: job.seed,
          engines,
          onMove: (m) => {
            finals[i] = m;
          },
        },
        job.index,
        job.labels,
      );
    });
  });

  it('summarises every match: outcome shares, lengths, first-mover split', () => {
    const { aggregate: a, extras } = summarizeResults(results, objectives, rules);
    expect(a.matches).toBe(4);
    expect(a.wins[0] + a.wins[1] + a.draws).toBe(4);
    expect(a.winRate[0] + a.winRate[1] + a.drawRate).toBeCloseTo(1, 9);
    expect(a.minPlies).toBeLessThanOrEqual(a.avgPlies);
    expect(a.avgPlies).toBeLessThanOrEqual(a.maxPlies);
    expect(a.maxPlies).toBeLessThanOrEqual(config.maxPlies);
    expect(extras.objectives).toEqual(objectives);
    // Four nodes, all four needed; eleven pieces a side, two of them Rams.
    expect(a.nodeCaptures).toHaveLength(4);
    expect(a.nodeHoldShare).toHaveLength(4);
    expect(extras.nodesToWin).toBe(4);
    expect(extras.army?.[PieceType.Ram]).toBe(2);
    // Every per-type array covers all seven piece types.
    expect(a.capturedByType).toHaveLength(PIECE_TYPES.length);
    expect(a.lostByType[0]).toHaveLength(PIECE_TYPES.length);
    expect(a.pieceMoveShare).toHaveLength(PIECE_TYPES.length);
    expect(a.pieceMoveShare[PieceType.Ram]).toBeGreaterThan(0);
    // Alternating first player: two matches each.
    expect(extras.firstMover.map((s) => [s.firstPlayer, s.matches])).toEqual([
      [0, 2],
      [1, 2],
    ]);
    const binned = extras.lengths.bins.reduce((n, b) => n + b.counts[0] + b.counts[1] + b.counts[2], 0);
    expect(binned).toBe(4);
    // Pieces left at the end, averaged: recruits can take a side past the eleven it starts with, never past all 22.
    expect(extras.piecesLeftPerMatch![0]).toBeLessThanOrEqual(22);
    expect(extras.piecesLeftPerMatch![0]).toBeGreaterThan(0);
    expect(extras.piecesLeftPerMatch![0] + extras.piecesLeftPerMatch![1]).toBeLessThanOrEqual(22);
    // Standard has recruitment: the run counts it.
    expect(extras.recruitment).toBeDefined();
  });

  it('splits every ending by outcome, so wins by elimination are told apart from wins on the nodes', () => {
    const { aggregate: a, extras } = summarizeResults(results, objectives, rules);
    const split = extras.reasonsByOutcome!;
    for (const [reason, count] of Object.entries(a.reasons)) {
      expect(split[reason][0] + split[reason][1] + split[reason][2]).toBe(count);
    }
    const wins = Object.values(split).reduce((w, s) => [w[0] + s[0], w[1] + s[1]], [0, 0]);
    expect(wins).toEqual(a.wins);
    // Synthetic endings: elimination is a decisive reason like the nodes.
    const fake = (winner: 0 | 1 | null, reason: SimMatchSummary['reason']) => ({ ...results[0], winner, reason });
    expect(outcomeByReason([fake(0, 'elimination'), fake(1, 'elimination'), fake(0, 'objectives'), fake(null, 'repetition')])).toEqual({
      elimination: [1, 1, 0],
      objectives: [1, 0, 0],
      repetition: [0, 0, 1],
    });
  });

  it("counts Ram pushes and gate crossings from the notation exactly as the engine's records do", () => {
    let pushes = 0;
    let gate = 0;
    results.forEach((r, i) => {
      const counted = abilityCounts(r);
      const expected = { pushes: [0, 0], gateShifts: [0, 0] };
      for (const rec of finals[i].records) {
        if (rec.kind === MoveKind.Push) expected.pushes[rec.player]++;
        if (rec.kind === MoveKind.Shift && rec.pieceType !== PieceType.Shifter) expected.gateShifts[rec.player]++;
      }
      expect(counted).toEqual(expected);
      pushes += counted.pushes[0] + counted.pushes[1];
      gate += counted.gateShifts[0] + counted.gateShifts[1];
    });
    const { extras } = summarizeResults(results, objectives, rules);
    expect(extras.pushesPerMatch![0] + extras.pushesPerMatch![1]).toBeCloseTo(pushes / results.length, 9);
    expect(extras.gateShiftsPerMatch![0] + extras.gateShiftsPerMatch![1]).toBeCloseTo(gate / results.length, 9);
    // Hand-written notation: a push, a gate crossing and the Shifter's own shift.
    expect(abilityCounts({ firstPlayer: 1, moves: ['Sh R E7^E6', 'Su G C4>Sh C4', 'Sh S F1>Su F1', 'Su T A1-A3'] })).toEqual({
      pushes: [0, 1],
      gateShifts: [1, 0],
    });
    // A real push, in the engine's own notation: Blue's Ram drives Purple's Guard back, then moves.
    const sq = (code: string) => parseSquare(code);
    let m = createMatch({
      now: 0,
      setup: {
        pieces: [
          { type: PieceType.Ram, owner: 0, square: sq('Su:D4') },
          { type: PieceType.Core, owner: 0, square: sq('Su:A1') },
          { type: PieceType.Guard, owner: 1, square: sq('Su:D5') },
          { type: PieceType.Core, owner: 1, square: sq('Su:H8') },
        ],
        rules,
      },
    });
    for (const action of [
      { type: 'push', from: sq('Su:D4'), target: sq('Su:D5') },
      { type: 'move', from: sq('Su:H8'), to: sq('Su:H7') },
      { type: 'move', from: sq('Su:D4'), to: sq('Su:D5') },
    ] as const) {
      const next = tryAction(m, action);
      if (!next.ok) throw new Error(next.reason);
      m = next.match;
    }
    expect(m.records[0].kind).toBe(MoveKind.Push);
    expect(abilityCounts({ firstPlayer: 0, moves: m.records.map((r) => r.notation) })).toEqual({ pushes: [1, 0], gateShifts: [0, 0] });
  });

  it('exports one CSV column per piece type and per node, aligned with every row', () => {
    const csv = resultsCSV(results, objectives);
    const [header, ...rows] = csv.split('\n');
    const cols = header.split(',');
    expect(cols).toContain('captured_ram');
    expect(cols.filter((c) => c.startsWith('captured_'))).toHaveLength(PIECE_TYPES.length);
    expect(cols).toEqual(expect.arrayContaining(['node1_surface_d5_blue_captures', 'node4_shadow_e5_purple_captures', 'blue_pushes', 'purple_gate_shifts']));
    expect(rows).toHaveLength(results.length);
    rows.forEach((row, i) => {
      // Notation and labels contain no commas, so every cell lines up with its header.
      const cells = row.split(',');
      expect(cells.length).toBe(cols.length);
      expect(cells[cols.indexOf('reason')]).toBe(results[i].reason);
      expect(Number(cells[cols.indexOf('captured_ram')])).toBe(results[i].stats.captures.byType[PieceType.Ram]);
      expect(Number(cells[cols.indexOf('blue_pieces_left')])).toBe(results[i].stats.piecesRemaining[0]);
    });
  });

  it('replays deterministically: the same job gives the same match', () => {
    const job = buildJob(config, 'again', 1);
    const again = runSimulatedMatch(
      {
        configs: job.configs,
        rules: job.rules,
        maxPlies: job.maxPlies,
        openingRandomPlies: job.openingRandomPlies,
        openingMargin: job.openingMargin,
        seed: job.seed,
      },
      job.index,
      job.labels,
    );
    expect(again.moves).toEqual(results[1].moves);
    expect(again.winner).toBe(results[1].winner);
  });

  it('keeps a stopped run as a labelled partial sample and exports its ruleset', () => {
    const partial = results.slice(0, 3);
    const s = summarizeResults(partial, objectives, rules);
    const run: CurrentRun = {
      id: 'stopped-run',
      config,
      total: 100,
      startedAt: 1,
      endedAt: 2,
      status: 'stopped',
      results: partial,
      failures: [],
      aggregate: s.aggregate,
      findings: s.findings,
      extras: s.extras,
      aggregatedCount: 3,
      workers: 2,
      error: null,
      storageWarning: null,
    };
    const rec = recordFromRun(run)!;
    expect(rec).toMatchObject({ status: 'stopped', requested: 100, completed: 3, variantName: 'Standard', variantOfficial: false });
    const saved = viewFromRecord(rec);
    expect(saved.results).toBeNull();
    expect(saved.variant.kind).toBe('recommended');
    expect(saved.nodesToWin).toBe(4);
    expect(saved.army[PieceType.Ram]).toBe(2);
    expect(saved.rules).toMatchObject({ shiftGate: true, rams: true });
    const live = viewFromRun(run)!;
    const exported = exportConfig(live);
    expect(exported.variant).toMatchObject({ id: 'standard', kind: 'recommended', recommended: true, experimental: false, official: false });
    expect(exported.variant.objectives).toEqual(['Surface D5', 'Surface E4', 'Shadow D4', 'Shadow E5']);
    expect(exported.variant).toMatchObject({ nodesToWin: 4, army: { Core: 1, Guard: 2, Tower: 1, Lancer: 2, Shifter: 1, Warden: 2, Ram: 2 } });
    expect(exported).toMatchObject({ status: 'stopped', requestedMatches: 100, completedMatches: 3 });
  });

  it('bins match lengths on a readable scale', () => {
    expect(niceBinSize(9)).toBe(1);
    expect(niceBinSize(400)).toBe(20);
    const h = lengthHistogram(results);
    expect(h.bins[0].from).toBeLessThanOrEqual(Math.min(...results.map((r) => r.plies)));
    expect(h.bins[h.bins.length - 1].to).toBeGreaterThanOrEqual(Math.max(...results.map((r) => r.plies)));
  });
});

/* ------------------------------------------------------------------ */
/* Persistence                                                         */
/* ------------------------------------------------------------------ */

class MemoryStorage {
  data = new Map<string, string>();
  quota = Infinity;
  get length() {
    return this.data.size;
  }
  key(i: number) {
    return [...this.data.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    if (v.length > this.quota) throw new DOMException('quota', 'QuotaExceededError');
    this.data.set(k, v);
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
  clear() {
    this.data.clear();
  }
}

describe('lab persistence', () => {
  const g = globalThis as { localStorage?: unknown };
  afterEach(() => {
    delete g.localStorage;
  });

  const fakeRecord = (id: string, startedAt: number) => {
    const s = summarizeResults([], []);
    return {
      version: 1 as const,
      id,
      startedAt,
      endedAt: startedAt + 1,
      status: 'completed' as const,
      config: defaultConfig(),
      variantName: 'Balanced',
      variantOfficial: false,
      requested: 1,
      completed: 1,
      failed: 0,
      workers: 1,
      aggregate: s.aggregate,
      findings: s.findings,
      extras: s.extras,
    };
  };

  it('stores runs and the configuration under the lab keys only', () => {
    const mem = new MemoryStorage();
    g.localStorage = mem;
    mem.setItem('realms.humanGames.v1', '[{"human":true}]');
    saveRunHistory([fakeRecord('a', 1), fakeRecord('b', 2)]);
    saveLabConfig({ ...defaultConfig(), matches: 37 });
    expect(loadRunHistory().map((r) => r.id)).toEqual(['a', 'b']);
    expect(loadLabConfig()?.matches).toBe(37);
    expect([...mem.data.keys()].sort()).toEqual([LAB_CONFIG_KEY, LAB_RUNS_KEY, 'realms.humanGames.v1'].sort());
    expect(mem.getItem('realms.humanGames.v1')).toBe('[{"human":true}]');
  });

  it('keeps at most the newest runs, dropping the oldest when storage is full', () => {
    const mem = new MemoryStorage();
    g.localStorage = mem;
    const many = Array.from({ length: MAX_SAVED_RUNS + 3 }, (_, i) => fakeRecord(`r${i}`, i));
    expect(saveRunHistory(many).stored).toHaveLength(MAX_SAVED_RUNS);
    mem.quota = JSON.stringify(many.slice(0, 2)).length + 10;
    const res = saveRunHistory(many.slice(0, 5));
    expect(res.ok).toBe(true);
    expect(res.stored.map((r) => r.id)).toEqual(['r0', 'r1']);
  });

  it('moves settings saved under the old default (Balanced) to the new default, keeping every other setting', () => {
    const mem = new MemoryStorage();
    g.localStorage = mem;
    mem.setItem(LEGACY_LAB_CONFIG_KEY, JSON.stringify({ ...defaultConfig(), variantId: 'balanced', matches: 37, blue: 'medium' }));
    const migrated = loadLabConfig()!;
    expect(migrated).toMatchObject({ variantId: 'standard', matches: 37, blue: 'medium' });
    expect(mem.getItem(LEGACY_LAB_CONFIG_KEY)).toBeNull();
    expect(JSON.parse(mem.getItem(LAB_CONFIG_KEY)!).variantId).toBe('standard');
    // Any retired ruleset in saved settings opens on Standard, the only one tested now.
    mem.clear();
    mem.setItem(LEGACY_LAB_CONFIG_KEY, JSON.stringify({ ...defaultConfig(), variantId: 'official' }));
    expect(loadLabConfig()?.variantId).toBe('standard');
    saveLabConfig({ ...defaultConfig(), variantId: 'balanced' });
    expect(loadLabConfig()?.variantId).toBe('standard');
  });

  it('opens runs saved before the Ram: per-type arrays are padded and the ruleset supplies the army', () => {
    const mem = new MemoryStorage();
    g.localStorage = mem;
    const six = (v: number) => [v, v, v, v, v, v];
    const s = summarizeResults([], [0, 1, 2]);
    const old = {
      ...fakeRecord('old', 5),
      config: { ...defaultConfig(), variantId: 'balanced' },
      aggregate: { ...s.aggregate, capturedByType: six(1), lostByType: [six(0), six(1)], pieceMoveShare: six(1 / 6) },
      extras: { ...s.extras, objectives: variantObjectives(getVariant('balanced')) },
    } as unknown as LabRunRecord;
    delete (old.extras as Partial<typeof old.extras>).army;
    delete (old.extras as Partial<typeof old.extras>).nodesToWin;
    mem.setItem(LAB_RUNS_KEY, JSON.stringify([old]));
    const [loaded] = loadRunHistory();
    expect(loaded.aggregate.capturedByType).toEqual([1, 1, 1, 1, 1, 1, 0]);
    expect(loaded.aggregate.lostByType[1]).toEqual([1, 1, 1, 1, 1, 1, 0]);
    expect(loaded.aggregate.pieceMoveShare).toHaveLength(PIECE_TYPES.length);
    const view = viewFromRecord(loaded);
    expect(view.army[PieceType.Ram]).toBe(0);
    expect(view.army.reduce((a, b) => a + b, 0)).toBe(8);
    expect(view.nodesToWin).toBe(3);
    expect(view.variant).toMatchObject({ id: 'balanced', kind: 'retired' });
    expect(view.variant.history).toMatch(/before Standard/);
  });

  it('ignores corrupt saved data', () => {
    const mem = new MemoryStorage();
    g.localStorage = mem;
    mem.setItem(LAB_RUNS_KEY, '{not json');
    mem.setItem(LAB_CONFIG_KEY, '"oops"');
    expect(loadRunHistory()).toEqual([]);
    expect(loadLabConfig()?.variantId).toBe(defaultRulesetId());
  });
});

/* ------------------------------------------------------------------ */
/* Display formatting                                                  */
/* ------------------------------------------------------------------ */

describe('lab formatting', () => {
  it('typesets engine sentences without changing their words', () => {
    expect(typeset('Only 12 matches - findings are indicative. Sampling margin is about +/-28.3%.')).toBe(
      'Only 12 matches – findings are indicative. Sampling margin is about ±28.3%.',
    );
    // Hyphens inside words and numbers stay hyphens.
    expect(typeset('100-move counter, half-moves, -40')).toBe('100-move counter, half-moves, -40');
  });

  it('writes evaluations with true signs and forced wins in half-moves', () => {
    expect(formatEval(135.4)).toBe('+135');
    expect(formatEval(-40)).toBe('−40');
    expect(formatEval(0)).toBe('0');
    expect(formatEval(WIN_SCORE - 5)).toBe('Blue forces a win in 5 half-moves');
    expect(formatEval(-(WIN_SCORE - 1))).toBe('Purple forces a win in 1 half-move');
    expect(formatEval(undefined)).toBe('–');
  });

  it('shows missing numbers as a dash, not "NaN"', () => {
    expect(pct(Number.NaN)).toBe('–');
    expect(int(Number.POSITIVE_INFINITY)).toBe('–');
    expect(pct(0.4567)).toBe('45.7%');
    expect(int(12345)).toBe('12,345');
  });
});
