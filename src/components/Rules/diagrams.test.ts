/**
 * The player manual's diagrams are computed by the engine under the rules of the
 * game in progress. These tests pin down, for every playable ruleset, that each
 * scenario still demonstrates what its caption says it does.
 */
import { describe, expect, it } from 'vitest';
import { dimOf, mirrorSquare, pushDestination } from '../../engine/board';
import { STANDARD_SETUP, makeRules, startingSetup } from '../../engine/gameState';
import { getLegalMovesFrom } from '../../engine/moveGeneration';
import { moveKind, moveTo } from '../../engine/moves';
import { getVariant, playableRulesets } from '../../engine/variants';
import { getTerminalResult } from '../../engine/victory';
import { BLUE, MoveKind, PURPLE, PieceType } from '../../types/game';
import {
  armySize,
  buildCaptureDemo,
  buildCounterExample,
  buildGateDemo,
  buildIllegalExamples,
  buildPieceDiagram,
  buildPieceDiagrams,
  buildPushDemo,
  buildRepetitionExample,
  buildShieldAnatomy,
  buildShieldTimeline,
  buildShieldedPush,
  buildShiftDemo,
  buildWinScenarios,
  coordinateExamples,
  needPhrase,
  pieceTypesIn,
  playableRulesetFacts,
  rulesGroupLabel,
  rulesLabel,
  rulesetGroupName,
  setupIsPointSymmetric,
  sharedRulesetFacts,
  sortSquares,
  sq,
  startingLayout,
  startingSquares,
  verdictText,
  wardenColourFacts,
  wardenFacts,
  winNeed,
  buildRecruitDemo,
} from './diagrams';

const RULESETS = playableRulesets().map((v) => [v.name, makeRules(v.rules)] as const);

describe.each(RULESETS)('manual diagrams under the %s', (_name, rules) => {
  const nodes = new Set(rules.objectives);
  const { need, total } = winNeed(rules);
  const sorted = (list: readonly number[]) => [...list].sort((a, b) => a - b);

  it('draws every position with this ruleset’s own nodes', () => {
    const positions = [
      buildShiftDemo(false, rules).before,
      buildCaptureDemo(rules).before,
      buildShieldAnatomy(rules).position,
      buildPushDemo(rules).before,
      buildGateDemo(rules).position,
      ...buildWinScenarios(rules).map((s) => s.position),
    ];
    for (const p of positions) expect(sorted([...p.objectives])).toEqual(sorted(rules.objectives));
  });

  it('pieces: one entry per piece type in the armies, and the Ram’s pushes are the engine’s', () => {
    expect(buildPieceDiagrams(rules).map((d) => d.type)).toEqual(pieceTypesIn(rules));
    expect(pieceTypesIn(rules)).toHaveLength(rules.rams ? 7 : 6);

    const ram = buildPieceDiagram(PieceType.Ram, rules);
    const focus = ram.analysis.focus;
    const engine = getLegalMovesFrom(ram.position, focus).filter((m) => moveKind(m) === MoveKind.Push);
    expect(sorted(ram.analysis.pushes.map((p) => p.target))).toEqual(sorted(engine.map(moveTo)));
    for (const p of ram.analysis.pushes) {
      expect(p.to).toBe(pushDestination(focus, p.target));
      expect(ram.position.board[p.to]).toBe(-1);
    }
    expect(ram.analysis.pushes.map((p) => [p.target, p.to])).toEqual([
      [sq('Su:C4'), sq('Su:B4')],
      [sq('Su:E5'), sq('Su:F6')],
    ]);
    expect(ram.analysis.refusedPushes).toEqual([
      { target: sq('Su:D5'), reason: 'Surface D6 is occupied, so the piece in front of it cannot be pushed.' },
    ]);
    // The friend on E3 can be neither moved onto nor pushed; every enemy beside the Ram can be captured.
    expect(ram.analysis.blocked).toEqual([sq('Su:E3')]);
    expect(ram.analysis.captures).toEqual(sortSquares([sq('Su:C4'), sq('Su:D5'), sq('Su:E5')]));
    expect(ram.caption).toContain('2 pushes (C4 to B4 and E5 to F6)');
  });

  it('push demo: the Ram drives a node holder off its node without capturing it', () => {
    const p = buildPushDemo(rules);
    expect(nodes.has(p.target)).toBe(true);
    expect(p.to).toBe(pushDestination(p.ram, p.target));
    expect(p.after.board[p.ram]).toBe(p.before.board[p.ram]);
    expect(p.after.board[p.target]).toBe(-1);
    expect(p.after.board[p.to]).toBe(p.before.board[p.target]);
    expect([...p.after.liveCount]).toEqual([...p.before.liveCount]);
    expect(p.notation).toMatch(/^Su R [A-H]\d\^[A-H]\d$/);
    expect(p.nodeChanges).toHaveLength(1);
    // A push is not a capture: only the brief's counter (a node changed hands) resets.
    expect(p.clockAfter).toBe(rules.progressRule === 'capture' ? p.clockBefore + 1 : 0);
  });

  it('gate demo: who may cross next to the Shifter, judged by the engine', () => {
    const g = buildGateDemo(rules);
    const at = (code: string) => g.candidates.find((c) => c.square === sq(code))!;
    expect(dimOf(g.shifter)).toBe(1);
    expect(g.gate).toHaveLength(8);
    expect(at('Sh:E4').check.legal).toBe(true); // the Shifter's own shift
    if (rules.shiftGate) {
      expect(at('Sh:D3')).toMatchObject({ type: PieceType.Ram, beside: true, check: { legal: true } });
      expect(at('Sh:E3')).toMatchObject({ type: PieceType.Warden, beside: true, check: { legal: true } });
      expect(at('Sh:F5')).toMatchObject({
        beside: true,
        check: { legal: false, reason: 'Surface F5 is occupied. A dimension shift needs an empty destination and can never capture.' },
      });
      expect(at('Sh:C2')).toMatchObject({
        beside: false,
        check: { legal: false, reason: 'A Lancer can cross to the other board only while it stands next to its own Shifter.' },
      });
      expect(at('Sh:D5')).toMatchObject({
        owner: PURPLE,
        beside: false,
        check: { legal: false, reason: 'A Guard can cross to the other board only while it stands next to its own Shifter.' },
      });
      expect(g.crossings).toEqual(sortSquares([sq('Su:D3'), sq('Su:E3'), sq('Su:E4')]));
      expect(g.refused).toEqual([sq('Su:F5')]);
    } else {
      expect(g.crossings).toEqual([sq('Su:E4')]);
      for (const c of g.candidates.filter((x) => x.type !== PieceType.Shifter)) expect(c.check.legal).toBe(false);
    }
  });

  it('shift demo: the Shifter completes the nodes needed, and an occupied destination is refused', () => {
    const open = buildShiftDemo(false, rules);
    expect(nodes.has(open.to)).toBe(true);
    expect(open.from).toBe(mirrorSquare(open.to));
    expect(nodes.has(open.from)).toBe(false);
    expect(open.held).toHaveLength(need - 1);
    expect(getTerminalResult(open.before)).toBeNull();
    expect(open.check.legal).toBe(true);
    expect(open.result).toEqual({ winner: BLUE, reason: 'objectives' });
    const blocked = buildShiftDemo(true, rules);
    expect(blocked.check.legal).toBe(false);
    expect(blocked.after).toBeNull();
  });

  it('win explorer: only the nodes needed, or capturing every piece, wins', () => {
    const list = buildWinScenarios(rules);
    expect(list.map((s) => s.id)).toEqual(['complete', 'surround', 'core', 'short', 'elimination']);
    const byId = Object.fromEntries(list.map((s) => [s.id, s]));
    for (const s of list) expect(s.need).toBe(need);

    expect(byId.complete.result).toEqual({ winner: BLUE, reason: 'objectives' });
    expect(byId.complete.blueNodes).toBe(need);
    expect(byId.complete.lateAttackers.length).toBeGreaterThan(0);
    // With fewer nodes needed than exist, Purple holds the rest and Blue still wins.
    if (need < total) expect(byId.complete.owners).toContain(PURPLE);

    expect(byId.surround.result).toBeNull();
    expect(byId.surround.blueNodes).toBe(need - 1);
    expect(byId.surround.surrounded).not.toBeNull();
    expect(byId.surround.owners[rules.objectives.indexOf(byId.surround.surrounded!)]).toBe(-1);
    expect(byId.surround.surroundCount).toBeGreaterThanOrEqual(4);
    expect(byId.surround.threat).not.toBeNull();

    expect(byId.core.result).toBeNull();
    expect(byId.core.owners).toContain(PURPLE);
    expect(byId.core.offBoard).toEqual([{ type: PieceType.Core, owner: PURPLE }]);

    expect(byId.short.result).toBeNull();
    expect(byId.short.blueNodes).toBe(need - 1);
    expect(byId.short.threatMove?.capture).toBe(true);
    expect(byId.short.parry).not.toBeNull();

    expect(byId.elimination.result).toEqual({ winner: BLUE, reason: 'elimination' });
    expect(byId.elimination.verdict).toBe('Blue wins by capturing every enemy piece');
    expect(byId.elimination.blueNodes).toBe(0);
    expect(byId.elimination.position.liveCount[PURPLE]).toBe(0);
    expect(byId.elimination.offBoard).toHaveLength(startingSetup(rules).filter((p) => p.owner === PURPLE).length);
  });

  it('the verdict names how many nodes won', () => {
    const verdict = verdictText({ winner: BLUE, reason: 'objectives' }, rules);
    expect(verdict).toBe(
      need < total ? 'Blue wins by occupying three of the four objective nodes' : 'Blue wins by controlling all objective nodes',
    );
    expect(needPhrase({ need, total })).toBe(need < total ? 'any three of the four' : `all ${total === 4 ? 'four' : 'three'}`);
  });

  it('shield timeline: the shield saves the Shifter on a Shadow node for exactly one enemy move', () => {
    const t = buildShieldTimeline(rules);
    expect(t.holderOnNode).toBe(true);
    expect(dimOf(t.holder)).toBe(1);
    expect(t.threats).toContain(t.holder);
    expect(t.cancelled).toEqual([t.holder]);
    expect(t.exposedAgain).toEqual([t.holder]);
    expect(t.stillCapturable.length).toBeGreaterThan(0);
    expect(t.steps.map((s) => s.shieldActive)).toEqual([false, true, false]);
    if (rules.abilityCooldown) {
      // The shield recharges instead of running out: after Purple's reply Blue waits four more moves.
      expect(t.steps[2].charges).toEqual([true, true]);
      expect(t.steps[2].waits).toEqual([rules.abilityCooldown - 1, 0]);
    } else {
      expect(t.steps[2].charges).toEqual([false, true]);
    }
  });

  it('the shield stops a push as well as a capture', () => {
    expect(buildShieldedPush(rules)?.reason).toBe("That Guard is protected by Blue's Warden shield.");
  });

  it('capture demo takes a node and resets the counter', () => {
    const c = buildCaptureDemo(rules);
    expect(nodes.has(c.to)).toBe(true);
    expect(c.nodeChanges).toHaveLength(1);
    expect(c.clockBefore).toBeGreaterThan(0);
    expect(c.clockAfter).toBe(0);
  });

  it('setup: the starting tables come from the engine’s setup for these rules', () => {
    const pieces = (player: 0 | 1) => startingLayout(player, rules).reduce((n, e) => n + e.squares[0].length + e.squares[1].length, 0);
    const formation = rules.formation === 'standard';
    expect(pieces(BLUE)).toBe(formation ? 11 : 8);
    expect(pieces(PURPLE)).toBe(formation ? 11 : 8);
    // The second Warden stands on the Surface: six pieces there, five in the Shadow.
    expect(armySize(rules)).toEqual(formation ? { total: 11, surface: 6, shadow: 5 } : { total: 8, surface: 4, shadow: 4 });
    expect(startingLayout(BLUE, rules).map((e) => e.type)).toEqual(pieceTypesIn(rules));
    expect(setupIsPointSymmetric(rules)).toBe(true);
    expect(startingSquares(PieceType.Ram, rules).map((p) => p.square)).toEqual(
      formation ? STANDARD_SETUP.filter((p) => p.type === PieceType.Ram).map((p) => p.square) : [],
    );
  });

  it('recruitment example: built by the engine where the rules have recruitment, absent elsewhere', () => {
    const d = buildRecruitDemo(rules);
    if (!rules.recruitment) {
      expect(d).toBeNull();
      return;
    }
    expect(d).not.toBeNull();
    const demo = d!;
    expect(demo.reserves[0].map((e) => e.type)).toEqual([PieceType.Guard, PieceType.Tower]);
    expect(demo.targets).toContain(demo.to);
    expect(demo.before.board[demo.to]).toBe(-1);
    expect(demo.after.piece(demo.after.board[demo.to])).toMatchObject({ type: PieceType.Tower, owner: BLUE });
    // Every target is an empty square of Blue's first two ranks, never a node.
    for (const t of demo.targets) {
      expect(((t >> 3) & 7) <= 1).toBe(true);
      expect(demo.before.board[t]).toBe(-1);
      expect(nodes.has(t)).toBe(false);
    }
    expect(demo.reaches === null || nodes.has(demo.reaches)).toBe(true);
    expect(demo.notation).toMatch(/^(Su|Sh) \+T [A-H][12]$/);
  });

  it('every other example still builds', () => {
    expect(buildShieldAnatomy(rules).capturable.length).toBeGreaterThan(0);
    expect(buildRepetitionExample(rules).result?.reason).toBe('repetition');
    const illegal = buildIllegalExamples(rules);
    expect(illegal.length).toBeGreaterThan(4);
    expect(illegal.some((e) => e.reason === 'A Ram can only push an enemy piece.')).toBe(!!rules.rams);
    expect(illegal.some((e) => e.reason.includes('only while it stands next to its own Shifter'))).toBe(!!rules.shiftGate);
    expect(coordinateExamples(rules.objectives)).toEqual(expect.arrayContaining(['F1', 'C8']));
    for (const o of rules.objectives) expect(coordinateExamples(rules.objectives)).toContain(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'][o & 7] + (((o >> 3) & 7) + 1));
    // The brief's Wardens are all on dark squares; the Standard formation has one on each colour.
    expect(wardenColourFacts(rules).startsDark).toBe(rules.formation !== 'standard');
    expect(new Set(wardenFacts(rules).map((w) => w.dark)).size).toBe(rules.formation === 'standard' ? 2 : 1);
  });
});

describe('ruleset comparison', () => {
  it('a Warden can hold only the nodes of its own square colour', () => {
    expect(wardenColourFacts(makeRules(getVariant('official').rules)).nodeSameColour).toBe(true);
    expect(wardenColourFacts(makeRules(getVariant('balanced').rules)).nodeSameColour).toBe(false);
    // Standard: the Surface Warden is on a light square like both Surface nodes, the Shadow Warden on a dark one like
    // both Shadow nodes; through the gate a Warden keeps its colour, so it can never hold the other board's nodes.
    const standard = wardenFacts(makeRules(getVariant('standard').rules));
    expect(standard.map((w) => [w.board, w.dark])).toEqual([
      [0, false],
      [1, true],
    ]);
    for (const w of standard) {
      expect(w.ownNodes).toEqual(w.boardNodes);
      expect(w.otherNodes).toEqual([]);
      expect(w.twin).not.toBeNull();
    }
    expect(standard[0].ownNodes).toEqual([sq('Su:D5'), sq('Su:E4')]);
    expect(standard[1].ownNodes).toEqual([sq('Sh:D4'), sq('Sh:E5')]);
  });

  it('what every game shares: one ruleset, so everything', () => {
    const shared = sharedRulesetFacts(playableRulesetFacts());
    expect(shared).toMatchObject({
      setup: true,
      movement: true,
      firstPlayer: BLUE,
      immediateWin: true,
      elimination: true,
      repetitionLimit: 3,
      noProgressLimit: 100,
    });
  });

  it('ruleset facts come from the rules the engine builds', () => {
    const byId = Object.fromEntries(playableRulesetFacts().map((f) => [f.variant.id, f]));
    expect(Object.keys(byId)).toEqual(['standard']);
    expect(byId.standard).toMatchObject({ need: 4, total: 4, gate: true, elimination: true, perSide: 11, ramsPerSide: 2, captureOnlyCounter: true, recruitment: true });
    expect(byId.standard.layout).toEqual({ surface: [sq('Su:D5'), sq('Su:E4')], shadow: [sq('Sh:D4'), sq('Sh:E5')] });
  });

  it('counter example: only a capture resets the counter', () => {
    const ex = buildCounterExample();
    expect(ex).not.toBeNull();
    expect(ex!.columns.map((c) => c.rulesets.map((f) => f.variant.id))).toEqual([['standard']]);
    const col = (i: number) => ex!.rows.map((r) => r.clocks[i]);
    expect(col(0)).toEqual([41, 42, 43, 44, 0]);
    expect(ex!.rows.map((r) => r.event)).toEqual(['onto the node', null, 'off the node', null, 'capture']);
  });

  it('names rulesets the way running text needs them', () => {
    expect(rulesLabel('Standard')).toBe('Standard rules');
    expect(rulesLabel('Standard, any three nodes')).toBe('Standard rules (any three nodes)');
    expect(rulesLabel('Original rules')).toBe('Original rules');
    // Retired rulesets keep their names, for games saved under them.
    const [standard, three, original] = ['standard', 'standard-three', 'official'].map(getVariant);
    expect(rulesGroupLabel([standard, three])).toBe('Standard rules (both versions)');
    expect(rulesGroupLabel([original])).toBe('Original rules');
    expect(rulesetGroupName([standard, three])).toBe('Standard (both versions)');
    expect(rulesetGroupName([standard, original])).toBe('Standard and Original rules');
  });
});
