/**
 * Recruitment (Standard rules, releases 4 and 6).
 *  - A capture puts the captured piece in the capturer's reserve (per player, per type).
 *  - Recruiting spends the whole turn: a reserve piece is deployed on an empty
 *    square of the player's deployment zone (Blue ranks 1-2, Purple ranks 7-8,
 *    never on a node) and joins their army with its own type.
 *  - Since release 6 a recruit returns to the board it was captured on (the
 *    `sameBoard` option); the either-board version stays a rule option.
 *  - It counts for its new owner everywhere: army size, elimination, nodes,
 *    move generation, the AI, hashing, undo, saved games and replays.
 *  - The adjustable parts (zone depth, nodes, recruitable types) are rule options.
 */
import { describe, expect, it } from 'vitest';
import { WIN_THRESHOLD, chooseMove } from '../engine/ai';
import { dimOf, parseSquare, rankOf } from '../engine/board';
import { createMatch, deserializeMatch, playMove, serializeMatch, tryAction, undoMoves } from '../engine/game';
import { computeMatchStats } from '../engine/analysis';
import { Position, type PieceSetup, type ReserveSetup } from '../engine/gameState';
import { getLegalMoves, isLegalMove } from '../engine/moveGeneration';
import { encodeMove, moveKind, moveTo, recruitMove, recruitType } from '../engine/moves';
import { describeMove, moveNotation } from '../engine/notation';
import { validateAction, validateEncodedMove } from '../engine/validation';
import { getVariant, identifyRuleset } from '../engine/variants';
import { canStillWin, findImmediateWin, getTerminalResult, hasWon, objectiveOwners } from '../engine/victory';
import { BLUE, MoveKind, PURPLE, PieceType, SHADOW, SURFACE, type Player, type RulesConfig } from '../types/game';

const { Core, Guard, Tower, Lancer, Shifter, Warden, Ram } = PieceType;
const sq = (code: string) => parseSquare(code);
const pc = (type: PieceType, owner: Player, at: string): PieceSetup => ({ type, owner, square: sq(at) });
const STANDARD: Partial<RulesConfig> = getVariant('standard').rules;
/** Standard as played in release 5: a recruit may go on either board. */
const ANY_BOARD: Partial<RulesConfig> = getVariant('standard-any-board').rules;
const onShadow = (type: PieceType): ReserveSetup => ({ type, board: SHADOW });
const build = (pieces: PieceSetup[], opts: { turn?: Player; reserves?: [ReserveSetup[], ReserveSetup[]]; rules?: Partial<RulesConfig> } = {}) =>
  Position.fromSetup({ pieces, turn: opts.turn ?? BLUE, reserves: opts.reserves, rules: opts.rules ?? STANDARD });
const recruits = (pos: Position) => getLegalMoves(pos).filter((m) => moveKind(m) === MoveKind.Recruit);
const expectIllegal = (res: ReturnType<typeof validateAction>, reason: string | RegExp) => {
  expect(res.legal).toBe(false);
  if (!res.legal) expect(res.reason).toMatch(reason);
};

describe('the reserve', () => {
  it('a capture puts the captured piece in the capturer’s reserve, by type, and only there', () => {
    const pos = build([pc(Tower, BLUE, 'Su:A1'), pc(Guard, PURPLE, 'Su:A3'), pc(Core, BLUE, 'Su:H1'), pc(Core, PURPLE, 'Su:H8')]);
    expect(pos.reserveTotal(BLUE)).toBe(0);
    pos.makeMove(encodeMove(sq('Su:A1'), sq('Su:A3')));
    expect(pos.reserveCount(BLUE, Guard)).toBe(1);
    expect(pos.reserveTotal(BLUE)).toBe(1);
    expect(pos.reserveTotal(PURPLE)).toBe(0);
    expect(pos.liveCount[PURPLE]).toBe(1);
    // Undo takes it back out of the reserve.
    pos.unmakeMove();
    expect(pos.reserveTotal(BLUE)).toBe(0);
    expect(pos.liveCount[PURPLE]).toBe(2);
  });

  it('keeps separate reserves for Blue and Purple, counting each type', () => {
    const pos = build([pc(Core, BLUE, 'Su:H1'), pc(Core, PURPLE, 'Su:H8')], { reserves: [[Guard, Guard, Tower], [Lancer]] });
    expect([pos.reserveCount(BLUE, Guard), pos.reserveCount(BLUE, Tower), pos.reserveCount(BLUE, Lancer)]).toEqual([2, 1, 0]);
    expect([pos.reserveCount(PURPLE, Lancer), pos.reserveTotal(PURPLE)]).toEqual([1, 1]);
    // Reserve pieces are off the boards and still belong to the side they were captured from.
    const blueReserve = pos.capturedPieces().filter((p) => p.owner === PURPLE);
    expect(blueReserve.map((p) => p.type).sort()).toEqual([Guard, Guard, Tower].sort());
  });
});

describe('recruiting', () => {
  const pieces = [pc(Core, BLUE, 'Su:H1'), pc(Guard, BLUE, 'Su:D1'), pc(Core, PURPLE, 'Su:A8'), pc(Lancer, PURPLE, 'Sh:G8')];

  it('deploys a reserve piece on Surface or Shadow, changing its owner and using the whole turn', () => {
    for (const at of ['Su:C2', 'Sh:F1']) {
      // A Tower captured on that board.
      const m0 = createMatch({ setup: { pieces, rules: STANDARD, reserves: [[{ type: Tower, board: dimOf(sq(at)) }], []] } });
      const res = tryAction(m0, { type: 'recruit', pieceType: Tower, to: sq(at) });
      expect(res.ok).toBe(true);
      if (!res.ok) continue;
      const pos = res.match.position;
      const id = pos.board[sq(at)];
      expect(pos.piece(id)).toMatchObject({ type: Tower, owner: BLUE, square: sq(at) });
      // Captured from Purple, it now belongs to Blue: the original owner has lost it.
      expect(m0.position.pOwner[id]).toBe(PURPLE);
      expect(pos.liveCount).toEqual(Int8Array.from([3, 2]));
      expect(pos.reserveTotal(BLUE)).toBe(0);
      // The recruitment was the whole turn.
      expect(pos.turn).toBe(PURPLE);
      const rec = res.match.records[0];
      expect(rec).toMatchObject({ kind: MoveKind.Recruit, player: BLUE, pieceId: id, pieceType: Tower, from: sq(at), to: sq(at), captured: null });
    }
  });

  it('the recruit cannot move, capture or act during the turn it is deployed: it acts on its owner’s next turn', () => {
    let m = createMatch({ setup: { pieces: [...pieces, pc(Guard, PURPLE, 'Su:C3')], rules: STANDARD, reserves: [[Tower], []] } });
    const res = tryAction(m, { type: 'recruit', pieceType: Tower, to: sq('Su:C1') });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    m = res.match;
    // Purple to move: the new Blue Tower has no actions now, and Blue cannot act again before Purple does.
    const blocked = tryAction(m, { type: 'move', from: sq('Su:C1'), to: sq('Su:C3') });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.reason).toMatch(/belongs to Blue\. It is Purple's turn/);
    expect(getLegalMoves(m.position).filter((mv) => (mv & 127) === sq('Su:C1'))).toEqual([]);
    // After Purple's move the Tower moves and captures like any Blue Tower.
    m = playMove(m, encodeMove(sq('Su:A8'), sq('Su:A7')));
    expect(isLegalMove(m.position, encodeMove(sq('Su:C1'), sq('Su:C3')))).toBe(true);
    m = playMove(m, encodeMove(sq('Su:C1'), sq('Su:C3')));
    expect(m.records[2].captured).toMatchObject({ type: Guard, owner: PURPLE });
    expect(m.position.reserveCount(BLUE, Guard)).toBe(1);
  });

  it('one move per recruitable type and free square of the zone; nothing when the reserve is empty', () => {
    // Captured on the Surface: Blue's zone there is ranks 1-2 = 16 squares, two of them occupied (H1, D1); two types.
    const pos = build(pieces, { reserves: [[Guard, Guard, Tower], []] });
    const list = recruits(pos);
    expect(list).toHaveLength(2 * 14);
    for (const m of list) {
      expect(rankOf(moveTo(m))).toBeLessThanOrEqual(1);
      expect(dimOf(moveTo(m))).toBe(SURFACE);
      expect(pos.board[moveTo(m)]).toBe(-1);
      expect([Guard, Tower]).toContain(recruitType(m));
    }
    // On either board (the release-5 rules): both boards' zones, 32 squares less the two occupied.
    expect(recruits(build(pieces, { reserves: [[Guard, Guard, Tower], []], rules: ANY_BOARD }))).toHaveLength(2 * 30);
    expect(recruits(build(pieces))).toEqual([]);
    expectIllegal(validateAction(build(pieces), { type: 'recruit', pieceType: Guard, to: sq('Su:C2') }), /Your reserve is empty/);
    expectIllegal(validateAction(pos, { type: 'recruit', pieceType: Lancer, to: sq('Su:C2') }), 'There is no Lancer in your reserve to recruit.');
  });

  it('refuses squares outside the zone, occupied squares and objective nodes, explaining each', () => {
    const pos = build(pieces, { reserves: [[Guard], []] });
    expectIllegal(
      validateAction(pos, { type: 'recruit', pieceType: Guard, to: sq('Su:C3') }),
      'Blue deploys recruits only on ranks 1 and 2 of the board where the piece was captured, never on an objective node.',
    );
    expectIllegal(
      validateAction(build(pieces, { reserves: [[Guard], []], rules: ANY_BOARD }), { type: 'recruit', pieceType: Guard, to: sq('Su:C3') }),
      'Blue deploys recruits only on ranks 1 and 2 of either board, never on an objective node.',
    );
    expectIllegal(validateAction(pos, { type: 'recruit', pieceType: Guard, to: sq('Sh:C8') }), /only on ranks 1 and 2/);
    expectIllegal(validateAction(pos, { type: 'recruit', pieceType: Guard, to: sq('Su:D1') }), 'Surface D1 is occupied. A recruit is deployed onto an empty square.');
    expectIllegal(validateAction(pos, { type: 'recruit', pieceType: Guard, to: 999 }), /not on either board/);
    expectIllegal(validateAction(pos, { type: 'recruit', pieceType: 9 as PieceType, to: sq('Su:C2') }), /Unknown piece type/);
    // Purple's zone is ranks 7 and 8.
    const purple = build(pieces, { turn: PURPLE, reserves: [[], [onShadow(Guard)]] });
    expect(validateAction(purple, { type: 'recruit', pieceType: Guard, to: sq('Sh:B7') }).legal).toBe(true);
    expectIllegal(
      validateAction(purple, { type: 'recruit', pieceType: Guard, to: sq('Su:C2') }),
      'Purple deploys recruits only on ranks 7 and 8 of the board where the piece was captured, never on an objective node.',
    );
    // A zone deep enough to reach the nodes still never deploys onto one.
    const deep = build(pieces, { reserves: [[Guard], []], rules: { ...STANDARD, recruitment: { zoneRanks: 4 } } });
    expectIllegal(validateAction(deep, { type: 'recruit', pieceType: Guard, to: sq('Su:E4') }), 'A recruit cannot be deployed directly onto an objective node.');
    expect(validateAction(deep, { type: 'recruit', pieceType: Guard, to: sq('Su:F4') }).legal).toBe(true);
  });

  it('is unavailable where the rules have no recruitment (the Original rules)', () => {
    const pos = build(pieces, { reserves: [[Guard], []], rules: getVariant('official').rules });
    expect(recruits(pos)).toEqual([]);
    expectIllegal(validateAction(pos, { type: 'recruit', pieceType: Guard, to: sq('Su:C2') }), /These rules have no recruitment/);
    expect(validateEncodedMove(pos, recruitMove(Guard, sq('Su:C2'))).legal).toBe(false);
  });

  it('refuses malformed recruitments from saved or network data', () => {
    const pos = build(pieces, { reserves: [[Guard], []] });
    expect(validateEncodedMove(pos, recruitMove(Guard, sq('Su:C2'))).legal).toBe(true);
    // From and to disagree: refused even though deploying a Guard on C2 is legal.
    const odd = (sq('Su:B2') | (sq('Su:C2') << 7) | (MoveKind.Recruit << 14) | (Guard << 17)) >>> 0;
    expect(validateEncodedMove(pos, odd)).toEqual({ legal: false, reason: 'Malformed recruitment.' });
    expect(validateEncodedMove(pos, recruitMove(Tower, sq('Su:C2'))).legal).toBe(false);
  });

  it('a player who can recruit is never forced to pass', () => {
    // Blue's only piece, a Warden on A1, has no move: B2 holds a Purple Guard inside Purple's active shield, and Blue's charge is spent.
    const boxed = (reserves: [PieceType[], PieceType[]]) =>
      Position.fromSetup({
        pieces: [pc(Warden, BLUE, 'Su:A1'), pc(Guard, PURPLE, 'Su:B2'), pc(Warden, PURPLE, 'Su:C3'), pc(Core, PURPLE, 'Sh:H8')],
        rules: STANDARD,
        turn: BLUE,
        shieldAvailable: [false, false],
        activeShield: { owner: PURPLE, center: sq('Su:C3') },
        reserves,
      });
    expect(getLegalMoves(boxed([[], []]))).toEqual([encodeMove(0, 0, MoveKind.Pass)]);
    const pos = boxed([[Guard], []]);
    const moves = getLegalMoves(pos);
    expect(moves.length).toBe(14); // every free square of Blue's Surface zone, where the Guard was taken (A1 and B2 are occupied)
    expect(moves.every((m) => moveKind(m) === MoveKind.Recruit)).toBe(true);
    expectIllegal(validateAction(pos, { type: 'pass' }), /only pass when you have no other legal action/);
  });

  it('only the listed types can be recruited when the rules restrict them', () => {
    const pos = build(pieces, { reserves: [[Core, Guard], []], rules: { ...STANDARD, recruitment: { types: [Guard] } } });
    expect(new Set(recruits(pos).map(recruitType))).toEqual(new Set([Guard]));
    expectIllegal(validateAction(pos, { type: 'recruit', pieceType: Core, to: sq('Su:C2') }), 'A Core cannot be recruited under these rules.');
  });
});

describe('recruits count for their new owner', () => {
  it('in objective control and the win on the nodes', () => {
    // Blue holds three nodes; a recruited Tower on Surface E1 reaches the fourth (E4) next turn.
    const setup = [
      pc(Guard, BLUE, 'Su:D5'),
      pc(Guard, BLUE, 'Sh:D4'),
      pc(Guard, BLUE, 'Sh:E5'),
      pc(Core, PURPLE, 'Sh:A8'),
    ];
    let m = createMatch({ setup: { pieces: setup, rules: STANDARD, reserves: [[Tower], []] } });
    m = playMove(m, recruitMove(Tower, sq('Su:E1')));
    m = playMove(m, encodeMove(sq('Sh:A8'), sq('Sh:A7')));
    expect(findImmediateWin(m.position, BLUE)).toBe(encodeMove(sq('Su:E1'), sq('Su:E4')));
    m = playMove(m, encodeMove(sq('Su:E1'), sq('Su:E4')));
    expect(objectiveOwners(m.position)).toEqual([BLUE, BLUE, BLUE, BLUE]);
    expect(m.result).toEqual({ winner: BLUE, reason: 'objectives' });
    expect(m.records[2].wonGame).toBe(true);
  });

  it('on a node when the rules allow deploying there', () => {
    const rules = { ...STANDARD, recruitment: { zoneRanks: 4, onNodes: true } };
    const setup = [pc(Guard, BLUE, 'Su:D5'), pc(Guard, BLUE, 'Sh:D4'), pc(Guard, BLUE, 'Sh:E5'), pc(Core, PURPLE, 'Sh:A8')];
    const m = playMove(createMatch({ setup: { pieces: setup, rules, reserves: [[Lancer], []] } }), recruitMove(Lancer, sq('Su:E4')));
    expect(hasWon(m.position, BLUE)).toBe(true);
    expect(m.result).toEqual({ winner: BLUE, reason: 'objectives' });
  });

  it('in the army: a side with only a recruit left is not eliminated, and a recaptured recruit changes sides again', () => {
    let m = createMatch({
      setup: { pieces: [pc(Lancer, BLUE, 'Su:A1'), pc(Tower, PURPLE, 'Su:A4'), pc(Core, PURPLE, 'Su:H8')], rules: STANDARD, reserves: [[Guard], []] },
    });
    m = playMove(m, recruitMove(Guard, sq('Su:B1')));
    m = playMove(m, encodeMove(sq('Su:A4'), sq('Su:A1'))); // Purple's Tower takes the Lancer
    expect(m.result).toBeNull(); // Blue still has its recruited Guard
    expect(m.position.liveCount[BLUE]).toBe(1);
    expect(m.position.reserveCount(PURPLE, Lancer)).toBe(1);
    m = playMove(m, encodeMove(sq('Su:B1'), sq('Su:A1'))); // the recruit takes the Tower
    expect(m.position.reserveCount(BLUE, Tower)).toBe(1);

    // A recruit captured in turn goes into the other reserve and can change sides again.
    const pos = build([pc(Core, PURPLE, 'Su:B2'), pc(Core, BLUE, 'Su:H1'), pc(Core, PURPLE, 'Sh:H8')], { reserves: [[Guard], []] });
    pos.makeMove(recruitMove(Guard, sq('Su:B1')));
    const id = pos.board[sq('Su:B1')];
    expect(pos.pOwner[id]).toBe(BLUE);
    pos.makeMove(encodeMove(sq('Su:B2'), sq('Su:B1'))); // Purple takes it
    expect([pos.reserveCount(PURPLE, Guard), pos.reserveCount(BLUE, Guard)]).toEqual([1, 0]);
    pos.makeMove(encodeMove(sq('Su:H1'), sq('Su:H2')));
    pos.makeMove(recruitMove(Guard, sq('Su:B7')));
    expect(pos.board[sq('Su:B7')]).toBe(id);
    expect(pos.pOwner[id]).toBe(PURPLE);
  });

  it('in “can this side still win?”: a reserve can fill nodes the pieces on the boards cannot', () => {
    // Blue's only piece is a Shadow Warden on a light square: it can never stand on a (dark) Shadow node or cross.
    const lone = [pc(Warden, BLUE, 'Sh:B1'), pc(Core, PURPLE, 'Su:H8'), pc(Core, PURPLE, 'Sh:H8')];
    expect(canStillWin(build(lone, { rules: { ...STANDARD, elimination: false } }), BLUE)).toBe(false);
    expect(canStillWin(build(lone, { rules: { ...STANDARD, elimination: false }, reserves: [[Guard, Guard, Tower, Lancer], []] }), BLUE)).toBe(true);
    // Three in reserve plus a Warden that can serve no node: not enough for all four.
    expect(canStillWin(build(lone, { rules: { ...STANDARD, elimination: false }, reserves: [[Guard, Guard, Tower], []] }), BLUE)).toBe(false);
  });
});

describe('rule options', () => {
  it('with `once`, a recruit captured again leaves the game for good; undo brings it back', () => {
    const rules = { ...STANDARD, recruitment: { once: true } };
    const pos = build([pc(Core, PURPLE, 'Su:B2'), pc(Core, BLUE, 'Su:H1'), pc(Core, PURPLE, 'Sh:H8')], { reserves: [[Guard], []], rules });
    pos.makeMove(recruitMove(Guard, sq('Su:B1')));
    const id = pos.board[sq('Su:B1')];
    pos.makeMove(encodeMove(sq('Su:B2'), sq('Su:B1'))); // Purple takes its old Guard back...
    expect(pos.reserveTotal(PURPLE)).toBe(0); // ...but it does not go into Purple's reserve
    expect(pos.gone[id]).toBe(1);
    expect(pos.reservePieceId(PURPLE, Guard)).toBe(-1);
    expect([pos.hashLo, pos.hashHi]).toEqual(pos.computeHash());
    pos.unmakeMove();
    expect(pos.gone[id]).toBe(0);
    expect(pos.board[sq('Su:B1')]).toBe(id);
    expect(pos.pOwner[id]).toBe(BLUE);
    // A piece captured for the first time still goes into the reserve.
    const first = build([pc(Tower, BLUE, 'Su:A1'), pc(Guard, PURPLE, 'Su:A3'), pc(Core, BLUE, 'Su:H1'), pc(Core, PURPLE, 'Su:H8')], { rules });
    first.makeMove(encodeMove(sq('Su:A1'), sq('Su:A3')));
    expect(first.reserveCount(BLUE, Guard)).toBe(1);
    // A rule option, not a ruleset of its own.
    expect(identifyRuleset(rules, { exact: true })).toBeNull();
  });

  it('with `once`, random games keep the hash, the reserves and the pieces in step', () => {
    const rules = { ...STANDARD, recruitment: { once: true } };
    let seed = 777;
    const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);
    for (let game = 0; game < 12; game++) {
      const pos = Position.initial(rules);
      let plies = 0;
      for (; plies < 200 && !getTerminalResult(pos); plies++) {
        const moves = getLegalMoves(pos);
        const lively = moves.filter((m) => moveKind(m) === MoveKind.Recruit || (moveKind(m) === MoveKind.Normal && pos.board[moveTo(m)] >= 0));
        pos.makeMove(lively.length && rnd() < 0.7 ? lively[Math.floor(rnd() * lively.length)] : moves[Math.floor(rnd() * moves.length)]);
        expect([pos.hashLo, pos.hashHi]).toEqual(pos.computeHash());
        let waiting = 0;
        for (let id = 0; id < pos.pieceCount; id++) if (pos.pSq[id] < 0 && !pos.gone[id]) waiting++;
        expect(pos.reserveTotal(BLUE) + pos.reserveTotal(PURPLE)).toBe(waiting);
      }
      while (plies-- > 0) pos.unmakeMove();
      expect([pos.hashLo, pos.hashHi]).toEqual(pos.computeHash());
      expect(pos.reserveTotal(BLUE) + pos.reserveTotal(PURPLE)).toBe(0);
    }
  });

  it('a recruited Shifter is a gate for its new owner, even after their own Shifter is lost', () => {
    // Blue's own Shifter is in Purple's reserve; Blue recruits Purple's Shifter next to its Guard.
    const pos = build([pc(Guard, BLUE, 'Su:C2'), pc(Core, PURPLE, 'Su:H8'), pc(Core, BLUE, 'Su:H1')], { reserves: [[Shifter], [Shifter]] });
    pos.makeMove(recruitMove(Shifter, sq('Su:D2')));
    pos.makeNullMove();
    const cross = encodeMove(sq('Su:C2'), sq('Sh:C2'), MoveKind.Shift);
    expect(isLegalMove(pos, cross)).toBe(true);
    expect(validateAction(pos, { type: 'move', from: sq('Su:C2'), to: sq('Sh:C2') }).legal).toBe(true);
  });
});

describe('a recruit returns to the board it was captured on', () => {
  const kings = [pc(Core, BLUE, 'Su:H1'), pc(Core, PURPLE, 'Su:A8')];

  it('a piece taken on the Shadow is deployed only on the Shadow, one taken on the Surface only on the Surface', () => {
    const pos = build([pc(Tower, BLUE, 'Sh:A1'), pc(Guard, PURPLE, 'Sh:A3'), ...kings]);
    pos.makeMove(encodeMove(sq('Sh:A1'), sq('Sh:A3')));
    expect([pos.reserveOn(BLUE, Guard, SHADOW), pos.reserveOn(BLUE, Guard, SURFACE)]).toEqual([1, 0]);
    pos.makeMove(encodeMove(sq('Su:A8'), sq('Su:A7')));
    const list = recruits(pos);
    expect(list.length).toBe(16); // all of Blue's Shadow ranks 1-2 (the Tower has left A1)
    expect(list.every((m) => dimOf(moveTo(m)) === SHADOW)).toBe(true);
    expectIllegal(
      validateAction(pos, { type: 'recruit', pieceType: Guard, to: sq('Su:C2') }),
      'Your Guard was captured on the Shadow, so it can only be deployed on the Shadow: a recruit returns to the board where it was taken.',
    );
    expect(validateAction(pos, { type: 'recruit', pieceType: Guard, to: sq('Sh:C2') }).legal).toBe(true);
  });

  it('with one taken on each board, each board takes the one captured there', () => {
    const pos = build(kings, { reserves: [[Guard, onShadow(Guard)], []] });
    const targets = recruits(pos).map(moveTo);
    expect(targets.some((s) => dimOf(s) === SURFACE) && targets.some((s) => dimOf(s) === SHADOW)).toBe(true);
    const shadowGuard = pos.reservePieceId(BLUE, Guard, SHADOW);
    const surfaceGuard = pos.reservePieceId(BLUE, Guard, SURFACE);
    expect(shadowGuard).not.toBe(surfaceGuard);
    expect([pos.capturedOn[shadowGuard], pos.capturedOn[surfaceGuard]]).toEqual([SHADOW, SURFACE]);
    let m = createMatch({ setup: { pieces: kings, rules: STANDARD, reserves: [[Guard, onShadow(Guard)], []] } });
    m = playMove(m, recruitMove(Guard, sq('Sh:C2')));
    expect(m.records[0].pieceId).toBe(shadowGuard);
    expect(m.position.board[sq('Sh:C2')]).toBe(shadowGuard);
    // The Guard left is the Surface one: the Shadow is closed to it now.
    expect([m.position.reserveOn(BLUE, Guard, SURFACE), m.position.reserveOn(BLUE, Guard, SHADOW)]).toEqual([1, 0]);
  });

  it('what counts is where the piece was captured, not where it started', () => {
    // A Purple Guard starts on the Surface, crosses through its Shifter's gate, and is taken in the Shadow.
    let m = createMatch({
      setup: {
        pieces: [pc(Guard, PURPLE, 'Su:C7'), pc(Shifter, PURPLE, 'Su:D7'), pc(Tower, BLUE, 'Sh:C4'), ...kings],
        rules: STANDARD,
        turn: PURPLE,
      },
    });
    m = playMove(m, encodeMove(sq('Su:C7'), sq('Sh:C7'), MoveKind.Shift));
    m = playMove(m, encodeMove(sq('Sh:C4'), sq('Sh:C7')));
    expect(m.position.reserveOn(BLUE, Guard, SHADOW)).toBe(1);
    expect(m.position.reserveOn(BLUE, Guard, SURFACE)).toBe(0);
  });

  it('where a reserve piece was taken is part of the position, under this rule only', () => {
    const a = build(kings, { reserves: [[Guard], []] });
    const b = build(kings, { reserves: [[onShadow(Guard)], []] });
    expect(`${a.hashLo}:${a.hashHi}`).not.toBe(`${b.hashLo}:${b.hashHi}`);
    expect([b.hashLo, b.hashHi]).toEqual(b.computeHash());
    const c = build(kings, { reserves: [[Guard], []], rules: ANY_BOARD });
    const d = build(kings, { reserves: [[onShadow(Guard)], []], rules: ANY_BOARD });
    expect(`${c.hashLo}:${c.hashHi}`).toBe(`${d.hashLo}:${d.hashHi}`);
    expect(recruits(d).some((mv) => dimOf(moveTo(mv)) === SURFACE)).toBe(true);
  });

  it('a player whose reserve can only return to a full board cannot recruit', () => {
    // Blue's Shadow ranks 1-2 are full; its one reserve piece was taken on the Shadow.
    const wall = Array.from({ length: 16 }, (_, i) => pc(i === 0 ? Core : Guard, BLUE, `Sh:${'ABCDEFGH'[i % 8]}${i < 8 ? 1 : 2}`));
    const pos = build([...wall, pc(Core, PURPLE, 'Su:A8')], { reserves: [[onShadow(Tower)], []] });
    expect(recruits(pos)).toEqual([]);
    expect(recruits(build([...wall, pc(Core, PURPLE, 'Su:A8')], { reserves: [[Tower], []] })).length).toBe(16);
  });
});

describe('hashing, undo, history and replay', () => {
  it('positions differing only in their reserves are different positions', () => {
    const pieces = [pc(Core, BLUE, 'Su:H1'), pc(Core, PURPLE, 'Su:A8')];
    const a = build(pieces);
    const b = build(pieces, { reserves: [[Guard], []] });
    const c = build(pieces, { reserves: [[], [Guard]] });
    const d = build(pieces, { reserves: [[Guard, Guard], []] });
    const hashes = new Set([a, b, c, d].map((p) => `${p.hashLo}:${p.hashHi}`));
    expect(hashes.size).toBe(4);
    // Without recruitment a reserve changes nothing about the position.
    const off = getVariant('official').rules;
    expect(build(pieces, { rules: off }).hashLo).toBe(build(pieces, { rules: off, reserves: [[Guard], []] }).hashLo);
  });

  it('make/unmake keeps the incremental hash, reserves and ownership exact over random Standard games', () => {
    let seed = 12345;
    const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);
    let recruited = 0;
    for (let game = 0; game < 30; game++) {
      const pos = Position.initial(STANDARD);
      const snapshots: string[] = [];
      const snap = () =>
        `${pos.hashLo}|${pos.hashHi}|${Array.from(pos.board)}|${Array.from(pos.pOwner)}|${Array.from(pos.reserve)}|${Array.from(pos.reserveShadow)}|${Array.from(pos.liveCount)}`;
      for (let ply = 0; ply < 160 && !getTerminalResult(pos); ply++) {
        const moves = getLegalMoves(pos);
        // Prefer captures and recruitments so reserves fill and empty often.
        const lively = moves.filter((m) => moveKind(m) === MoveKind.Recruit || (moveKind(m) === MoveKind.Normal && pos.board[moveTo(m)] >= 0));
        const pick = lively.length && rnd() < 0.7 ? lively[Math.floor(rnd() * lively.length)] : moves[Math.floor(rnd() * moves.length)];
        if (moveKind(pick) === MoveKind.Recruit) recruited++;
        snapshots.push(snap());
        pos.makeMove(pick);
        const [lo, hi] = pos.computeHash();
        expect([pos.hashLo, pos.hashHi]).toEqual([lo, hi]);
        let total = 0;
        for (let id = 0; id < pos.pieceCount; id++) if (pos.pSq[id] < 0) total++;
        expect(pos.reserveTotal(BLUE) + pos.reserveTotal(PURPLE)).toBe(total);
        // Each reserve's Shadow count matches the pieces in it that were taken on the Shadow.
        for (const holder of [BLUE, PURPLE] as const) {
          for (let t = 0; t <= Ram; t++) {
            let shadow = 0;
            for (let id = 0; id < pos.pieceCount; id++) {
              if (pos.pSq[id] < 0 && pos.pOwner[id] !== holder && pos.pType[id] === t && pos.capturedOn[id] === SHADOW) shadow++;
            }
            expect(pos.reserveOn(holder, t as PieceType, SHADOW)).toBe(shadow);
          }
        }
      }
      while (snapshots.length) {
        pos.unmakeMove();
        expect(snap()).toBe(snapshots.pop());
      }
    }
    expect(recruited).toBeGreaterThan(20);
  });

  it('undo, saved games and replays restore recruitments exactly', () => {
    const pieces = [pc(Tower, BLUE, 'Sh:A1'), pc(Guard, PURPLE, 'Sh:A3'), pc(Core, BLUE, 'Su:H1'), pc(Core, PURPLE, 'Su:H8')];
    let m = createMatch({ setup: { pieces, rules: STANDARD } });
    m = playMove(m, encodeMove(sq('Sh:A1'), sq('Sh:A3'))); // Blue captures the Guard in the Shadow
    m = playMove(m, encodeMove(sq('Su:H8'), sq('Su:G8')));
    m = playMove(m, recruitMove(Guard, sq('Sh:C2'))); // ...and recruits it there
    expect(m.position.piece(m.position.board[sq('Sh:C2')])).toMatchObject({ type: Guard, owner: BLUE });
    expect(m.records[2].notation).toBe('Sh +G C2');
    expect(m.records[2].description).toBe('Blue recruits a Guard captured from Purple onto Shadow C2.');

    // Undo the recruitment: the Guard is back in Blue's reserve, owned by Purple again.
    const undone = undoMoves(m, 1);
    expect(undone.position.board[sq('Sh:C2')]).toBe(-1);
    expect(undone.position.reserveCount(BLUE, Guard)).toBe(1);
    expect(undone.position.reserveOn(BLUE, Guard, SHADOW)).toBe(1);
    expect(undone.position.turn).toBe(BLUE);

    // Saved and replayed (re-validated move by move): the same position and history.
    const back = deserializeMatch(JSON.parse(JSON.stringify(serializeMatch(m))));
    expect(Array.from(back.position.board)).toEqual(Array.from(m.position.board));
    expect(Array.from(back.position.pOwner)).toEqual(Array.from(m.position.pOwner));
    expect(back.position.hashLo).toBe(m.position.hashLo);
    expect(back.records.map((r) => r.notation)).toEqual(['Sh T A1xA3', 'Su C H8-G8', 'Sh +G C2']);

    // A setup that starts with reserves is saved with them, with the board each piece was taken on.
    const withReserve = createMatch({ setup: { pieces, rules: STANDARD, reserves: [[Lancer, onShadow(Guard)], [Ram]] } });
    const saved = JSON.parse(JSON.stringify(serializeMatch(withReserve)));
    expect(saved.setup.reserves).toEqual([[Lancer, { type: Guard, board: SHADOW }], [Ram]]);
    const restored = deserializeMatch(saved).position;
    expect(restored.reserveCount(PURPLE, Ram)).toBe(1);
    expect([restored.reserveOn(BLUE, Guard, SHADOW), restored.reserveOn(BLUE, Guard, SURFACE), restored.reserveOn(BLUE, Lancer, SURFACE)]).toEqual([1, 0, 1]);
    // Setups without reserves serialise exactly as before.
    expect('reserves' in serializeMatch(createMatch({ rules: STANDARD })).setup).toBe(false);

    // Match statistics count the recruitment.
    const stats = computeMatchStats(m, 0);
    expect(stats.recruits).toEqual([1, 0]);
    expect(stats.recruitsByType[Guard]).toBe(1);
    expect(stats.firstRecruitPly).toBe(3);
  });

  it('notation and description from the position before the move', () => {
    const pos = build([pc(Core, BLUE, 'Su:H1'), pc(Core, PURPLE, 'Su:A8')], { turn: PURPLE, reserves: [[], [Shifter]] });
    const m = recruitMove(Shifter, sq('Sh:E7'));
    expect(moveNotation(pos, m)).toBe('Sh +S E7');
    expect(describeMove(pos, m)).toBe('Purple recruits a Shifter captured from Blue onto Shadow E7.');
  });

  it('names games saved under earlier Standard rules by the release they were played under', () => {
    // Release 3: the formation, no recruitment, no recharge.
    const release3 = { ...STANDARD };
    delete (release3 as { recruitment?: unknown }).recruitment;
    delete (release3 as { abilityCooldown?: unknown }).abilityCooldown;
    expect(identifyRuleset(release3)?.id).toBe('standard-norecruit');
    // Release 4: recruitment on either board, no recharge.
    const release4: Partial<RulesConfig> = { ...STANDARD, recruitment: {} };
    delete (release4 as { abilityCooldown?: unknown }).abilityCooldown;
    expect(identifyRuleset(release4)?.id).toBe('standard-no-recharge');
    // Release 5: recharge, recruits on either board.
    const release5: Partial<RulesConfig> = { ...STANDARD, recruitment: {} };
    expect(identifyRuleset(release5)?.id).toBe('standard-any-board');
    expect(identifyRuleset(STANDARD)?.id).toBe('standard');
    expect(identifyRuleset({ ...getVariant('standard-three').rules })?.id).toBe('standard-three');
    // None of them is played any more.
    for (const r of [release3, release4, release5]) expect(identifyRuleset(r)?.playable).toBe(false);
  });
});

describe('the AI and recruitment', () => {
  it('never deploys illegally, at every level, in random positions with reserves', () => {
    let seed = 99;
    const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    for (let game = 0; game < 6; game++) {
      const pos = Position.initial(STANDARD);
      for (let ply = 0; ply < 60 && !getTerminalResult(pos); ply++) {
        const moves = getLegalMoves(pos);
        const caps = moves.filter((m) => moveKind(m) === MoveKind.Normal && pos.board[moveTo(m)] >= 0);
        pos.makeMove(caps.length ? caps[0] : moves[Math.floor(rnd() * moves.length)]);
      }
      if (getTerminalResult(pos)) continue;
      for (const level of ['easy', 'medium', 'hard'] as const) {
        const res = chooseMove(pos, level, { timeLimitMs: 0, nodeLimit: 4000, seed: game });
        expect(isLegalMove(pos, res.move)).toBe(true);
        expect(validateEncodedMove(pos, res.move).legal).toBe(true);
      }
    }
  });

  it('recruits to block an immediate loss when nothing else can', () => {
    // Purple holds three nodes; its Tower on Surface E1 threatens E4 through E2 and E3.
    // Blue cannot capture the Tower or any occupant, and its pieces cannot reach E2 or E3: only a recruit on E2 blocks.
    const pieces = [
      pc(Guard, PURPLE, 'Su:D5'),
      pc(Guard, PURPLE, 'Sh:D4'),
      pc(Guard, PURPLE, 'Sh:E5'),
      pc(Tower, PURPLE, 'Su:E1'),
      pc(Core, BLUE, 'Sh:A8'),
    ];
    const pos = build(pieces, { reserves: [[Guard], []] });
    expect(findImmediateWin(pos.clone(), PURPLE)).not.toBe(-1);
    for (const level of ['medium', 'hard'] as const) {
      const res = chooseMove(pos, level, { timeLimitMs: 0, nodeLimit: 20000, seed: 1 });
      expect(res.move).toBe(recruitMove(Guard, sq('Su:E2')));
    }
  });

  it('recruits a piece that creates a winning threat when that wins by force', () => {
    // Blue holds three nodes; only a recruit can reach the fourth (Surface E4) next turn, and Purple cannot stop it.
    const pieces = [pc(Guard, BLUE, 'Su:D5'), pc(Guard, BLUE, 'Sh:D4'), pc(Guard, BLUE, 'Sh:E5'), pc(Core, PURPLE, 'Sh:A8')];
    const pos = build(pieces, { reserves: [[Tower], []] });
    for (const level of ['medium', 'hard'] as const) {
      const res = chooseMove(pos, level, { timeLimitMs: 0, nodeLimit: 20000, seed: 2 });
      expect(moveKind(res.move)).toBe(MoveKind.Recruit);
      expect(res.score).toBeGreaterThan(WIN_THRESHOLD);
      const after = pos.clone();
      after.makeMove(res.move);
      after.makeNullMove();
      expect(findImmediateWin(after, BLUE)).not.toBe(-1);
    }
  });

  it('prefers a better normal move: an immediate win, or a free capture of the most valuable piece', () => {
    // An immediate win on the nodes beats any recruitment.
    const win = build([pc(Guard, BLUE, 'Su:D5'), pc(Guard, BLUE, 'Sh:D4'), pc(Guard, BLUE, 'Sh:E5'), pc(Guard, BLUE, 'Su:E3'), pc(Core, PURPLE, 'Sh:A8')], {
      reserves: [[Tower, Lancer], []],
    });
    expect(chooseMove(win, 'medium', { timeLimitMs: 0, nodeLimit: 20000, seed: 3 }).move).toBe(encodeMove(sq('Su:E3'), sq('Su:E4')));
    // A hanging enemy Core is taken rather than a Guard recruited.
    const capture = build(
      [pc(Tower, BLUE, 'Su:A1'), pc(Core, PURPLE, 'Su:A3'), pc(Guard, PURPLE, 'Sh:H8'), pc(Lancer, PURPLE, 'Sh:G8'), pc(Core, BLUE, 'Sh:A1')],
      { reserves: [[Guard], []] },
    );
    for (const level of ['medium', 'hard'] as const) {
      expect(chooseMove(capture, level, { timeLimitMs: 0, nodeLimit: 20000, seed: 4 }).move).toBe(encodeMove(sq('Su:A1'), sq('Su:A3')));
    }
  });

  it('recruits a waiting reserve piece in a quiet position instead of shuffling', () => {
    const quiet = build([pc(Core, BLUE, 'Su:B1'), pc(Guard, BLUE, 'Sh:F1'), pc(Core, PURPLE, 'Su:G8'), pc(Guard, PURPLE, 'Sh:C8')], {
      reserves: [[Tower], []],
    });
    const res = chooseMove(quiet, 'medium', { timeLimitMs: 0, nodeLimit: 20000, seed: 5 });
    expect(moveKind(res.move)).toBe(MoveKind.Recruit);
    expect(recruitType(res.move)).toBe(Tower);
  });
});
