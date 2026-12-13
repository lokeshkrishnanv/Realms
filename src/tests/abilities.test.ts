/**
 * Special abilities: the Warden shield and the Shifter dimension shift.
 *
 * Spec (authoritative):
 *  - Each player has one Warden shield activation per match. Activating it consumes the turn.
 *  - The Warden and friendly pieces on its eight surrounding squares are protected, on the
 *    Warden's current dimension only. Protected pieces cannot be captured by the opponent.
 *  - The shield expires after the opponent completes their next move.
 *  - Shifter: travels to the identical coordinate on the opposite board; the destination must
 *    be empty; a dimension shift cannot capture. Only the Shifter can change dimension.
 */
import { describe, expect, it } from 'vitest';
import {
  IllegalMoveError,
  PASS_MOVE,
  Position,
  canCaptureAt,
  canLandOn,
  canShift,
  checkShieldActivation,
  coordName,
  createMatch,
  dimOf,
  encodeMove,
  getActiveShield,
  getLegalMoves,
  getLegalMovesFrom,
  getTerminalResult,
  isLegalMove,
  isProtectedFrom,
  mirrorSquare,
  moveFor,
  moveFrom,
  moveKind,
  moveTo,
  objectiveOwners,
  parseSquare,
  playMove,
  protectedPieces,
  shieldMove,
  squareCode,
  tryAction,
  undoMoves,
  validateAction,
  validateEncodedMove,
  validateMove,
  type MatchState,
  type PieceSetup,
  type PositionSetup,
  type ValidationResult,
} from '../engine';
import { BLUE, MoveKind, PURPLE, PieceType, SURFACE, type Move, type Player } from '../types/game';

const { Core, Guard, Tower, Lancer, Shifter, Warden } = PieceType;

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

/** 'Su:D4' / 'Sh:D4' -> square index. Throws on a typo so a test can never silently use -1. */
function sq(text: string): number {
  const s = parseSquare(text);
  if (s < 0) throw new Error(`Bad square in test: ${text}`);
  return s;
}

function piece(type: PieceType, owner: Player, square: string): PieceSetup {
  return { type, owner, square: sq(square) };
}

type Extra = Omit<PositionSetup, 'pieces'>;

function newPosition(pieces: PieceSetup[], extra: Extra = {}): Position {
  return Position.fromSetup({ pieces, ...extra });
}

function newMatch(pieces: PieceSetup[], extra: Extra = {}): MatchState {
  return createMatch({ setup: { pieces, ...extra }, now: 0 });
}

function mv(from: string, to: string): Move {
  return moveFor(sq(from), sq(to));
}

function play(m: MatchState, from: string, to: string): MatchState {
  return playMove(m, mv(from, to));
}

/** Raise the side-to-move's shield through the validator (throws if it is not legal). */
function raiseShield(m: MatchState): MatchState {
  const res = validateAction(m.position, { type: 'shield' });
  if (!res.legal) throw new Error(`Shield unexpectedly illegal: ${res.reason}`);
  return playMove(m, res.move);
}

function expectIllegal(res: ValidationResult, reason?: RegExp): void {
  expect(res.legal).toBe(false);
  if (!res.legal && reason) expect(res.reason).toMatch(reason);
}

function expectLegal(res: ValidationResult): Move {
  if (!res.legal) throw new Error(`Expected a legal action, got: ${res.reason}`);
  return res.move;
}

const sorted = (xs: number[]): number[] => [...xs].sort((a, b) => a - b);

/** Squares of the given piece ids, sorted. */
function squaresOf(pos: Position, ids: number[]): number[] {
  return sorted(ids.map((id) => pos.pSq[id]));
}

/** Every legal capture of the side to move, as readable 'Sh:G6xSh:F6' labels. */
function captureLabels(pos: Position): string[] {
  return getLegalMoves(pos)
    .filter((m) => moveKind(m) === MoveKind.Normal && pos.board[moveTo(m)] >= 0)
    .map((m) => `${squareCode(moveFrom(m))}x${squareCode(moveTo(m))}`)
    .sort();
}

function shieldMovesOf(pos: Position): Move[] {
  return getLegalMoves(pos).filter((m) => moveKind(m) === MoveKind.Shield);
}

/** Deterministic PRNG so the random-playout tests are reproducible. */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/* ------------------------------------------------------------------ */
/* Shield: activation                                                  */
/* ------------------------------------------------------------------ */

describe('Warden shield - activation', () => {
  it('is a legal action of the Warden in the official start, encoded on the Warden square', () => {
    const pos = Position.initial();
    const warden = sq('Sh:A1');
    const id = pos.board[warden];
    expect(pos.pType[id]).toBe(Warden);
    expect(pos.pOwner[id]).toBe(BLUE);

    const shield = shieldMove(warden);
    expect(moveKind(shield)).toBe(MoveKind.Shield);
    expect(moveFrom(shield)).toBe(warden);
    expect(moveTo(shield)).toBe(warden);

    expect(shieldMovesOf(pos)).toEqual([shield]);
    expect(getLegalMovesFrom(pos, warden)).toContain(shield);
    expect(checkShieldActivation(pos)).toEqual({ ok: true, wardenId: id, wardenSquare: warden });
    expect(validateAction(pos, { type: 'shield' })).toEqual({ legal: true, move: shield });
    expect(validateEncodedMove(pos, shield)).toEqual({ legal: true, move: shield });
  });

  it('consumes the turn: play passes to the opponent and no piece moves', () => {
    const m0 = createMatch({ now: 0 });
    const m1 = raiseShield(m0);
    const before = m0.position;
    const after = m1.position;

    expect(after.turn).toBe(PURPLE);
    expect(after.ply).toBe(1);
    expect(Array.from(after.board)).toEqual(Array.from(before.board));
    expect(Array.from(after.pSq)).toEqual(Array.from(before.pSq));
    expect(after.livePieces()).toHaveLength(16);
    expect(Array.from(after.shieldAvail)).toEqual([0, 1]);
    expect(getActiveShield(after)).toMatchObject({ owner: BLUE, center: sq('Sh:A1') });

    expect(m1.records).toHaveLength(1);
    expect(m1.records[0]).toMatchObject({
      player: BLUE,
      kind: MoveKind.Shield,
      from: sq('Sh:A1'),
      to: sq('Sh:A1'),
      captured: null,
      objectiveChanged: false,
      wonGame: false,
    });
    expect(m1.result).toBeNull();

    // Only Purple can act now - Blue does not get a second action this turn.
    const purpleMoves = getLegalMoves(after);
    expect(purpleMoves.length).toBeGreaterThan(0);
    for (const m of purpleMoves) expect(after.pOwner[after.board[moveFrom(m)]]).toBe(PURPLE);

    // The earlier match snapshot is untouched.
    expect(before.turn).toBe(BLUE);
    expect(Array.from(before.shieldAvail)).toEqual([1, 1]);
    expect(getActiveShield(before)).toBeNull();
  });

  it('can be requested through tryAction', () => {
    const res = tryAction(createMatch({ now: 0 }), { type: 'shield' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.match.records[0].kind).toBe(MoveKind.Shield);
    expect(getActiveShield(res.match.position)?.owner).toBe(BLUE);
  });

  it("is centred on the Warden's current square (after the Warden has moved)", () => {
    let m = createMatch({ now: 0 });
    m = play(m, 'Sh:A1', 'Sh:B2'); // Blue Warden steps diagonally
    m = play(m, 'Su:H8', 'Su:H7');
    expect(validateAction(m.position, { type: 'shield' })).toEqual({ legal: true, move: shieldMove(sq('Sh:B2')) });
    // A shield "raised" from the old square is not a legal encoding.
    expect(isLegalMove(m.position, shieldMove(sq('Sh:A1')))).toBe(false);
    expectIllegal(validateEncodedMove(m.position, shieldMove(sq('Sh:A1'))), /Warden's own square/i);

    m = raiseShield(m);
    expect(getActiveShield(m.position)).toMatchObject({ owner: BLUE, center: sq('Sh:B2') });
    expect(sorted(getActiveShield(m.position)!.zone)).toEqual(
      sorted(['Sh:A1', 'Sh:B1', 'Sh:C1', 'Sh:A2', 'Sh:B2', 'Sh:C2', 'Sh:A3', 'Sh:B3', 'Sh:C3'].map(sq)),
    );
    // Blue Guard on Sh:C1 is now a neighbour of the Warden, so it is protected too.
    expect(squaresOf(m.position, protectedPieces(m.position))).toEqual(sorted([sq('Sh:B2'), sq('Sh:C1')]));
  });

  it('make/unmake of an activation restores the exact previous state', () => {
    const pos = Position.initial();
    const hash = [pos.hashLo, pos.hashHi];
    pos.makeMove(shieldMove(sq('Sh:A1')));
    expect(pos.computeHash()).toEqual([pos.hashLo, pos.hashHi]);
    expect([pos.hashLo, pos.hashHi]).not.toEqual(hash);
    pos.unmakeMove();
    expect([pos.hashLo, pos.hashHi]).toEqual(hash);
    expect(pos.turn).toBe(BLUE);
    expect(Array.from(pos.shieldAvail)).toEqual([1, 1]);
    expect(pos.shieldOwner).toBe(-1);
    expect(pos.shieldCenter).toBe(-1);
    expect(pos.halfmoveClock).toBe(0);
    expect(pos.ply).toBe(0);
  });

  it('a set-up position cannot contain an active shield owned by the side to move', () => {
    const pieces = [piece(Warden, BLUE, 'Sh:C3'), piece(Core, PURPLE, 'Su:H8')];
    expect(() => newPosition(pieces, { turn: BLUE, activeShield: { owner: BLUE, center: sq('Sh:C3') } })).toThrow();
    expect(() => newPosition(pieces, { turn: PURPLE, activeShield: { owner: BLUE, center: sq('Sh:C3') } })).not.toThrow();
  });
});

/* ------------------------------------------------------------------ */
/* Shield: which squares are protected                                 */
/* ------------------------------------------------------------------ */

describe('Warden shield - protected zone', () => {
  const CENTER = 'Sh:F6';
  const RING = ['Sh:E5', 'Sh:F5', 'Sh:G5', 'Sh:E6', 'Sh:G6', 'Sh:E7', 'Sh:F7', 'Sh:G7'];
  const TWO_AWAY = [
    'Sh:D4', 'Sh:E4', 'Sh:F4', 'Sh:G4', 'Sh:H4', 'Sh:D5', 'Sh:H5', 'Sh:D6',
    'Sh:H6', 'Sh:D7', 'Sh:H7', 'Sh:D8', 'Sh:E8', 'Sh:F8', 'Sh:G8', 'Sh:H8',
  ];
  const OTHER_BOARD = ['Su:F6', 'Su:E5', 'Su:G7'];

  /** Blue Warden on Sh:F6 with friendly pieces on every neighbour, on the full distance-2 ring
   *  and on matching Surface coordinates; Blue then raises the shield (Purple to move). */
  function shieldedRing(): Position {
    const pos = newPosition([
      piece(Warden, BLUE, CENTER),
      ...RING.map((s) => piece(Guard, BLUE, s)),
      ...TWO_AWAY.map((s) => piece(Guard, BLUE, s)),
      ...OTHER_BOARD.map((s) => piece(Guard, BLUE, s)),
      piece(Core, PURPLE, 'Su:A8'),
    ]);
    const shield = shieldMove(sq(CENTER));
    expect(isLegalMove(pos, shield)).toBe(true);
    pos.makeMove(shield);
    return pos;
  }

  it('covers exactly the Warden and the friendly pieces on its eight surrounding squares', () => {
    const pos = shieldedRing();
    const zone = sorted([CENTER, ...RING].map(sq));
    expect(squaresOf(pos, protectedPieces(pos))).toEqual(zone);

    const shield = getActiveShield(pos)!;
    expect(shield.owner).toBe(BLUE);
    expect(shield.center).toBe(sq(CENTER));
    expect(sorted(shield.zone)).toEqual(zone);

    // Exhaustive scan of every square on both boards.
    const zoneSet = new Set(zone);
    for (let s = 0; s < 128; s++) {
      expect(isProtectedFrom(pos, s, PURPLE), squareCode(s)).toBe(zoneSet.has(s));
    }
  });

  it('does not extend to friendly pieces two squares away', () => {
    const pos = shieldedRing();
    for (const s of TWO_AWAY) {
      expect(isProtectedFrom(pos, sq(s), PURPLE), s).toBe(false);
      expect(canCaptureAt(pos, PURPLE, sq(s)), s).toBe(true);
    }
  });

  it("applies only on the Warden's own board, not on the same coordinates of the other board", () => {
    const pos = shieldedRing();
    for (const s of OTHER_BOARD) {
      expect(isProtectedFrom(pos, sq(s), PURPLE), s).toBe(false);
      expect(canCaptureAt(pos, PURPLE, sq(s)), s).toBe(true);
      expect(canLandOn(pos, PURPLE, sq(s)), s).toBe(true);
    }
    for (const s of [CENTER, ...RING]) {
      expect(canCaptureAt(pos, PURPLE, sq(s)), s).toBe(false);
      expect(canLandOn(pos, PURPLE, sq(s)), s).toBe(false);
    }
  });

  it('a Warden standing on the Surface protects only Surface pieces', () => {
    const pos = newPosition([
      piece(Warden, BLUE, 'Su:C6'),
      piece(Guard, BLUE, 'Su:B5'),
      piece(Guard, BLUE, 'Su:D7'),
      piece(Guard, BLUE, 'Sh:C6'),
      piece(Guard, BLUE, 'Sh:B5'),
      piece(Core, PURPLE, 'Sh:H1'),
    ]);
    pos.makeMove(shieldMove(sq('Su:C6')));
    expect(squaresOf(pos, protectedPieces(pos))).toEqual(sorted(['Su:C6', 'Su:B5', 'Su:D7'].map(sq)));
    expect(isProtectedFrom(pos, sq('Sh:C6'), PURPLE)).toBe(false);
    expect(isProtectedFrom(pos, sq('Sh:B5'), PURPLE)).toBe(false);
    expect(getActiveShield(pos)!.zone.every((s) => dimOf(s) === SURFACE)).toBe(true);
  });

  it('a corner Warden protects only its three real neighbours (no wrap-around across files or boards)', () => {
    const zone = ['Sh:A1', 'Sh:B1', 'Sh:A2', 'Sh:B2'];
    // Squares that are adjacent to Sh:A1 in raw index arithmetic (+-1, +-7, +-8, +-9) but not on the board,
    // plus the same coordinates on the Surface.
    const decoys = ['Sh:H1', 'Sh:H2', 'Su:H8', 'Su:A8', 'Su:B8', 'Su:H7', 'Su:A1', 'Su:B1', 'Su:B2', 'Sh:C1', 'Sh:A3', 'Sh:C3'];
    const pos = newPosition([
      piece(Warden, BLUE, 'Sh:A1'),
      ...zone.slice(1).map((s) => piece(Guard, BLUE, s)),
      ...decoys.map((s) => piece(Guard, BLUE, s)),
      piece(Core, PURPLE, 'Sh:E8'),
    ]);
    pos.makeMove(shieldMove(sq('Sh:A1')));
    expect(sorted(getActiveShield(pos)!.zone)).toEqual(sorted(zone.map(sq)));
    expect(squaresOf(pos, protectedPieces(pos))).toEqual(sorted(zone.map(sq)));
    for (const s of decoys) expect(isProtectedFrom(pos, sq(s), PURPLE), s).toBe(false);
  });

  it('in the official start the Shadow A1 shield protects only the Warden (Guard on C1 is two away)', () => {
    const pos = raiseShield(createMatch({ now: 0 })).position;
    expect(sorted(getActiveShield(pos)!.zone)).toEqual(sorted(['Sh:A1', 'Sh:B1', 'Sh:A2', 'Sh:B2'].map(sq)));
    expect(squaresOf(pos, protectedPieces(pos))).toEqual([sq('Sh:A1')]);
    expect(isProtectedFrom(pos, sq('Sh:C1'), PURPLE)).toBe(false);
    expect(isProtectedFrom(pos, sq('Su:A1'), PURPLE)).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/* Shield: captures while it is active, and expiry                     */
/* ------------------------------------------------------------------ */

describe('Warden shield - captures and expiry', () => {
  /**
   * Blue Warden on Sh:F6, Blue Guards on F5, G7, E5 (inside the zone) and H6 (two away), Blue pieces on
   * Su:F6 / Su:F5 (same coordinates, other board). Purple attackers:
   *   Core Sh:G6   -> F5, F6, G7 (zone) and H6 (outside)
   *   Lancer Sh:D7 -> F6, E5 (zone)
   *   Tower Sh:B5  -> E5 (zone) along rank 5
   *   Core Su:G6   -> Su:F5, Su:F6 (other board)
   */
  const SCENE: PieceSetup[] = [
    piece(Warden, BLUE, 'Sh:F6'),
    piece(Guard, BLUE, 'Sh:F5'),
    piece(Guard, BLUE, 'Sh:G7'),
    piece(Guard, BLUE, 'Sh:E5'),
    piece(Guard, BLUE, 'Sh:H6'),
    piece(Lancer, BLUE, 'Su:F6'),
    piece(Guard, BLUE, 'Su:F5'),
    piece(Core, BLUE, 'Su:A1'),
    piece(Core, PURPLE, 'Sh:G6'),
    piece(Lancer, PURPLE, 'Sh:D7'),
    piece(Tower, PURPLE, 'Sh:B5'),
    piece(Core, PURPLE, 'Su:G6'),
  ];
  const ALL_CAPTURES = [
    'Sh:B5xSh:E5',
    'Sh:D7xSh:E5',
    'Sh:D7xSh:F6',
    'Sh:G6xSh:F5',
    'Sh:G6xSh:F6',
    'Sh:G6xSh:G7',
    'Sh:G6xSh:H6',
    'Su:G6xSu:F5',
    'Su:G6xSu:F6',
  ].sort();

  /** Blue to move; Blue raises the shield, Purple to move. */
  function shielded(): MatchState {
    return raiseShield(newMatch(SCENE, { turn: BLUE }));
  }

  it('baseline: without a shield every one of those captures is legal', () => {
    const pos = newPosition(SCENE, { turn: PURPLE });
    expect(captureLabels(pos)).toEqual(ALL_CAPTURES);
  });

  it('generated moves exclude captures of protected pieces (Core, Lancer jump and Tower alike)', () => {
    const pos = shielded().position;
    expect(captureLabels(pos)).toEqual(['Sh:G6xSh:H6', 'Su:G6xSu:F5', 'Su:G6xSu:F6']);
    for (const [from, to] of [
      ['Sh:G6', 'Sh:F6'],
      ['Sh:G6', 'Sh:F5'],
      ['Sh:G6', 'Sh:G7'],
      ['Sh:D7', 'Sh:F6'],
      ['Sh:D7', 'Sh:E5'],
      ['Sh:B5', 'Sh:E5'],
    ]) {
      expect(isLegalMove(pos, mv(from, to)), `${from}x${to}`).toBe(false);
    }
  });

  it('validateMove explains that the target is shield-protected', () => {
    const pos = shielded().position;
    expectIllegal(validateMove(pos, sq('Sh:G6'), sq('Sh:F6')), /protected by Blue's Warden shield/i);
    expectIllegal(validateMove(pos, sq('Sh:G6'), sq('Sh:F5')), /protected by Blue's Warden shield/i);
    expectIllegal(validateMove(pos, sq('Sh:D7'), sq('Sh:E5')), /protected by Blue's Warden shield/i);
    expectIllegal(validateMove(pos, sq('Sh:B5'), sq('Sh:E5')), /protected by Blue's Warden shield/i);
    expectIllegal(validateEncodedMove(pos, mv('Sh:D7', 'Sh:F6')), /shield/i);
  });

  it('playMove / tryAction refuse to capture a protected piece', () => {
    const m = shielded();
    expect(() => playMove(m, mv('Sh:G6', 'Sh:F6'))).toThrow(IllegalMoveError);
    expect(() => playMove(m, mv('Sh:G6', 'Sh:F6'))).toThrow(/shield/i);
    const res = tryAction(m, { type: 'move', from: sq('Sh:D7'), to: sq('Sh:E5') });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toMatch(/shield/i);
  });

  it('the opponent may still move onto empty squares inside the zone', () => {
    const pos = shielded().position;
    expect(isLegalMove(pos, mv('Sh:G6', 'Sh:F7'))).toBe(true);
    expect(isLegalMove(pos, mv('Sh:G6', 'Sh:G5'))).toBe(true);
    expect(isLegalMove(pos, mv('Sh:B5', 'Sh:D5'))).toBe(true);
  });

  it('a Tower cannot pass through a shielded piece to reach squares behind it', () => {
    const pieces = [
      piece(Warden, BLUE, 'Sh:F6'),
      piece(Guard, BLUE, 'Sh:D6'), // two squares west of the Warden: outside the zone
      piece(Core, BLUE, 'Su:A1'),
      piece(Tower, PURPLE, 'Sh:G6'), // inside the zone, east of the Warden
      piece(Core, PURPLE, 'Su:H8'),
    ];
    const unshielded = newPosition(pieces, { turn: PURPLE });
    expect(isLegalMove(unshielded, mv('Sh:G6', 'Sh:F6'))).toBe(true);
    const pos = raiseShield(newMatch(pieces, { turn: BLUE })).position;
    for (const target of ['Sh:F6', 'Sh:E6', 'Sh:D6']) {
      expect(isLegalMove(pos, mv('Sh:G6', target)), target).toBe(false);
    }
    expectIllegal(validateMove(pos, sq('Sh:G6'), sq('Sh:D6')), /blocked/i);
    expect(isLegalMove(pos, mv('Sh:G6', 'Sh:H6'))).toBe(true);
  });

  it("never protects the opponent's pieces, even inside the zone", () => {
    const pos = shielded().position;
    // Purple's Core on Sh:G6 stands inside Blue's zone.
    expect(isProtectedFrom(pos, sq('Sh:G6'), BLUE)).toBe(false);
    expect(protectedPieces(pos).map((id) => pos.pOwner[id])).toEqual([BLUE, BLUE, BLUE, BLUE]);
  });

  it('unprotected pieces nearby can still be captured, and the capture ends the shield', () => {
    let m = shielded();
    const victim = m.position.board[sq('Sh:H6')];
    m = play(m, 'Sh:G6', 'Sh:H6');
    expect(m.position.pSq[victim]).toBe(-1);
    expect(m.records[1].captured).toMatchObject({ type: Guard, owner: BLUE });
    expect(getActiveShield(m.position)).toBeNull();
  });

  it('expires once the opponent completes their next move; the captures are legal on the following turn', () => {
    let m = shielded();
    // During Purple's whole turn the shield holds.
    expect(getActiveShield(m.position)?.owner).toBe(BLUE);
    expect(isProtectedFrom(m.position, sq('Sh:F6'), PURPLE)).toBe(true);

    m = play(m, 'Su:G6', 'Su:H7'); // Purple completes a quiet move
    expect(getActiveShield(m.position)).toBeNull();
    expect(m.position.shieldOwner).toBe(-1);
    expect(protectedPieces(m.position)).toEqual([]);
    expect(isProtectedFrom(m.position, sq('Sh:F6'), PURPLE)).toBe(false);

    m = play(m, 'Su:A1', 'Su:A2'); // Blue
    // Purple's following turn: every former shield-blocked capture is available again.
    expect(captureLabels(m.position)).toEqual(
      ['Sh:B5xSh:E5', 'Sh:D7xSh:E5', 'Sh:D7xSh:F6', 'Sh:G6xSh:F5', 'Sh:G6xSh:F6', 'Sh:G6xSh:G7', 'Sh:G6xSh:H6'].sort(),
    );
    expect(validateMove(m.position, sq('Sh:G6'), sq('Sh:F6')).legal).toBe(true);
    m = play(m, 'Sh:G6', 'Sh:F6');
    expect(m.records[3].captured).toMatchObject({ type: Warden, owner: BLUE });
    expect(m.position.findPiece(BLUE, Warden)).toBe(-1);
  });
});

/* ------------------------------------------------------------------ */
/* Shield: charges                                                     */
/* ------------------------------------------------------------------ */

describe('Warden shield - one activation per player per match', () => {
  it('a second activation by the same player is rejected with a reason', () => {
    let m = createMatch({ now: 0 });
    m = raiseShield(m); // 1. Blue raises at Sh:A1
    m = play(m, 'Su:H8', 'Su:H7'); // 2. Purple
    const pos = m.position;
    expect(pos.turn).toBe(BLUE);
    expectIllegal(validateAction(pos, { type: 'shield' }), /already been used/i);
    expect(checkShieldActivation(pos).ok).toBe(false);
    expect(shieldMovesOf(pos)).toEqual([]);
    expect(isLegalMove(pos, shieldMove(sq('Sh:A1')))).toBe(false);
    expectIllegal(validateEncodedMove(pos, shieldMove(sq('Sh:A1'))), /already been used/i);
    const t = tryAction(m, { type: 'shield' });
    expect(t.ok).toBe(false);
    if (!t.ok) expect(t.reason).toMatch(/already been used/i);
    expect(() => playMove(m, shieldMove(sq('Sh:A1')))).toThrow(IllegalMoveError);

    // Still unavailable later on, wherever the Warden stands.
    m = play(m, 'Sh:A1', 'Sh:B2'); // 3. Blue Warden moves
    m = play(m, 'Su:H7', 'Su:H8'); // 4. Purple
    expectIllegal(validateAction(m.position, { type: 'shield' }), /already been used/i);
    expect(isLegalMove(m.position, shieldMove(sq('Sh:B2')))).toBe(false);
    expect(getLegalMovesFrom(m.position, sq('Sh:B2')).some((x) => moveKind(x) === MoveKind.Shield)).toBe(false);
  });

  it('each player has an independent charge (Blue first)', () => {
    let m = raiseShield(createMatch({ now: 0 })); // Blue
    expect(Array.from(m.position.shieldAvail)).toEqual([0, 1]);
    // Purple's charge is untouched and it may answer with its own shield.
    expect(validateAction(m.position, { type: 'shield' })).toEqual({ legal: true, move: shieldMove(sq('Sh:H8')) });
    m = raiseShield(m); // Purple
    const pos = m.position;
    expect(Array.from(pos.shieldAvail)).toEqual([0, 0]);
    // Purple completing its action ended Blue's shield; Purple's is now the active one.
    expect(getActiveShield(pos)).toMatchObject({ owner: PURPLE, center: sq('Sh:H8') });
    expect(pos.turn).toBe(BLUE);
    expectIllegal(validateAction(pos, { type: 'shield' }), /already been used/i);
  });

  it("Purple using its shield first leaves Blue's charge intact", () => {
    let m = createMatch({ now: 0 });
    m = play(m, 'Su:A1', 'Su:A2'); // Blue
    m = raiseShield(m); // Purple
    expect(Array.from(m.position.shieldAvail)).toEqual([1, 0]);
    expect(validateAction(m.position, { type: 'shield' })).toEqual({ legal: true, move: shieldMove(sq('Sh:A1')) });
    m = raiseShield(m); // Blue
    expect(Array.from(m.position.shieldAvail)).toEqual([0, 0]);
    expect(getActiveShield(m.position)).toMatchObject({ owner: BLUE, center: sq('Sh:A1') });
  });

  it('per-player charges supplied by a setup are respected', () => {
    const pieces = [
      piece(Warden, BLUE, 'Sh:C3'),
      piece(Warden, PURPLE, 'Sh:F6'),
      piece(Core, BLUE, 'Su:A1'),
      piece(Core, PURPLE, 'Su:H8'),
    ];
    expectIllegal(validateAction(newPosition(pieces, { turn: BLUE, shieldAvailable: [false, true] }), { type: 'shield' }), /already been used/i);
    expect(validateAction(newPosition(pieces, { turn: PURPLE, shieldAvailable: [false, true] }), { type: 'shield' })).toEqual({
      legal: true,
      move: shieldMove(sq('Sh:F6')),
    });
  });

  it('cannot be activated once the Warden has been captured', () => {
    const pieces = [
      piece(Warden, BLUE, 'Sh:C3'),
      piece(Core, BLUE, 'Su:A1'),
      piece(Lancer, PURPLE, 'Sh:D5'), // L-jump onto Sh:C3
      piece(Core, PURPLE, 'Su:H8'),
    ];
    // Sanity: with the Warden alive and Blue to move the shield would be legal.
    expect(validateAction(newPosition(pieces, { turn: BLUE }), { type: 'shield' }).legal).toBe(true);

    let m = newMatch(pieces, { turn: PURPLE });
    m = play(m, 'Sh:D5', 'Sh:C3');
    expect(m.records[0].captured).toMatchObject({ type: Warden, owner: BLUE });
    const pos = m.position;
    expect(pos.turn).toBe(BLUE);
    expect(pos.shieldAvail[BLUE]).toBe(1); // charge unused, but there is no Warden to raise it
    const check = checkShieldActivation(pos);
    expect(check.ok).toBe(false);
    if (!check.ok) expect(check.reason).toMatch(/captured/i);
    expectIllegal(validateAction(pos, { type: 'shield' }), /captured/i);
    expect(shieldMovesOf(pos)).toEqual([]);
    expectIllegal(validateEncodedMove(pos, shieldMove(sq('Sh:C3'))));
    expect(tryAction(m, { type: 'shield' }).ok).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/* Shield: no-progress counter and objectives                          */
/* ------------------------------------------------------------------ */

describe('Warden shield - half-move counter and objectives', () => {
  it('counts as a half-move for the no-progress counter and changes no objective', () => {
    const pieces = [
      piece(Warden, BLUE, 'Sh:B2'),
      piece(Core, BLUE, 'Su:A1'),
      piece(Guard, PURPLE, 'Su:D4'),
      piece(Core, PURPLE, 'Su:H8'),
    ];
    let m = newMatch(pieces, { halfmoveClock: 10 });
    const owners = objectiveOwners(m.position);
    expect(owners).toEqual([PURPLE, -1, -1]);
    m = raiseShield(m);
    expect(m.position.halfmoveClock).toBe(11);
    expect(objectiveOwners(m.position)).toEqual(owners);
    expect(m.records[0].objectiveChanged).toBe(false);
    expect(m.result).toBeNull();
  });

  it('does not reset the counter even when the Warden stands on an objective node', () => {
    const pieces = [piece(Warden, BLUE, 'Sh:D4'), piece(Core, BLUE, 'Su:A1'), piece(Core, PURPLE, 'Su:H8')];
    let m = newMatch(pieces, { halfmoveClock: 40 });
    m = raiseShield(m);
    expect(m.position.halfmoveClock).toBe(41);
    expect(objectiveOwners(m.position)).toEqual([-1, -1, BLUE]);
    expect(m.records[0].objectiveChanged).toBe(false);
  });

  it('an activation played as the 100th quiet half-move draws the game', () => {
    const pieces = [piece(Warden, BLUE, 'Sh:B2'), piece(Core, BLUE, 'Su:A1'), piece(Core, PURPLE, 'Su:H8')];
    let m = newMatch(pieces, { halfmoveClock: 99 });
    expect(m.result).toBeNull();
    m = raiseShield(m);
    expect(m.position.halfmoveClock).toBe(100);
    expect(m.result).toEqual({ winner: null, reason: 'no-progress' });
  });
});

/* ------------------------------------------------------------------ */
/* Shield: new match / take-back                                       */
/* ------------------------------------------------------------------ */

describe('Warden shield - restarting a match', () => {
  it('createMatch and Position.initial restore both charges', () => {
    let m = createMatch({ now: 0 });
    m = raiseShield(m); // Blue
    m = raiseShield(m); // Purple
    expect(Array.from(m.position.shieldAvail)).toEqual([0, 0]);

    const fresh = createMatch({ now: 1 });
    expect(Array.from(fresh.position.shieldAvail)).toEqual([1, 1]);
    expect(getActiveShield(fresh.position)).toBeNull();
    expect(validateAction(fresh.position, { type: 'shield' })).toEqual({ legal: true, move: shieldMove(sq('Sh:A1')) });
    const purpleTurn = play(fresh, 'Su:A1', 'Su:A2');
    expect(validateAction(purpleTurn.position, { type: 'shield' })).toEqual({ legal: true, move: shieldMove(sq('Sh:H8')) });

    const initial = Position.initial();
    expect(Array.from(initial.shieldAvail)).toEqual([1, 1]);
    expect(initial.shieldOwner).toBe(-1);

    // The finished-with-shields match itself is unchanged.
    expect(Array.from(m.position.shieldAvail)).toEqual([0, 0]);
  });

  it('undoing an activation gives the charge back', () => {
    let m = createMatch({ now: 0 });
    m = raiseShield(m); // Blue
    m = raiseShield(m); // Purple
    const one = undoMoves(m, 1);
    expect(Array.from(one.position.shieldAvail)).toEqual([0, 1]);
    expect(getActiveShield(one.position)).toMatchObject({ owner: BLUE, center: sq('Sh:A1') });
    const both = undoMoves(m, 2);
    expect(Array.from(both.position.shieldAvail)).toEqual([1, 1]);
    expect(getActiveShield(both.position)).toBeNull();
    expect(validateAction(both.position, { type: 'shield' }).legal).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* Shifter                                                             */
/* ------------------------------------------------------------------ */

describe('Shifter dimension shift', () => {
  it('needs an empty destination: a friendly piece on the mirror square blocks it (official start)', () => {
    const pos = Position.initial();
    const shifter = sq('Sh:F1');
    expect(pos.pType[pos.board[shifter]]).toBe(Shifter);
    expect(pos.pType[pos.board[sq('Su:F1')]]).toBe(Core); // Blue's own Core sits on the mirror square
    expect(canShift(pos, pos.board[shifter])).toBe(false);
    expect(getLegalMovesFrom(pos, shifter).some((m) => moveKind(m) === MoveKind.Shift)).toBe(false);
    expectIllegal(validateMove(pos, shifter, sq('Su:F1')), /occupied/i);
    expect(getLegalMoves(pos).filter((m) => moveKind(m) === MoveKind.Shift)).toEqual([]);
  });

  it('cannot capture: an enemy piece on the mirror square blocks the shift', () => {
    const pieces = [
      piece(Shifter, BLUE, 'Sh:E5'),
      piece(Core, BLUE, 'Su:A1'),
      piece(Guard, PURPLE, 'Su:E5'),
      piece(Core, PURPLE, 'Su:H8'),
    ];
    const m = newMatch(pieces);
    const pos = m.position;
    const shift = encodeMove(sq('Sh:E5'), sq('Su:E5'), MoveKind.Shift);
    expect(isLegalMove(pos, shift)).toBe(false);
    expect(getLegalMoves(pos).filter((x) => moveKind(x) === MoveKind.Shift)).toEqual([]);
    expect(canShift(pos, pos.board[sq('Sh:E5')])).toBe(false);
    expectIllegal(validateMove(pos, sq('Sh:E5'), sq('Su:E5')), /never capture/i);
    expectIllegal(validateEncodedMove(pos, shift));
    expect(() => playMove(m, shift)).toThrow(IllegalMoveError);
    // Its ordinary one-square steps on its own board are unaffected.
    const own = getLegalMovesFrom(pos, sq('Sh:E5'));
    expect(own).toHaveLength(8);
    expect(own.every((x) => moveKind(x) === MoveKind.Normal && dimOf(moveTo(x)) === dimOf(sq('Sh:E5')))).toBe(true);
  });

  it('moves to the identical coordinate on the other board, works both ways and can shift back', () => {
    const pieces = [
      piece(Shifter, BLUE, 'Sh:E5'),
      piece(Core, BLUE, 'Su:A1'),
      piece(Shifter, PURPLE, 'Su:B7'),
      piece(Core, PURPLE, 'Su:H8'),
    ];
    let m = newMatch(pieces);
    const id = m.position.board[sq('Sh:E5')];

    // Shadow -> Surface (Blue)
    expect(canShift(m.position, id)).toBe(true);
    const shift = expectLegal(validateMove(m.position, sq('Sh:E5'), sq('Su:E5')));
    expect(shift).toBe(encodeMove(sq('Sh:E5'), sq('Su:E5'), MoveKind.Shift));
    expect(getLegalMovesFrom(m.position, sq('Sh:E5'))).toContain(shift);
    m = playMove(m, shift);
    let pos = m.position;
    expect(pos.board[sq('Sh:E5')]).toBe(-1);
    expect(pos.board[sq('Su:E5')]).toBe(id);
    expect(pos.pSq[id]).toBe(sq('Su:E5'));
    expect(pos.pType[id]).toBe(Shifter);
    expect(pos.pOwner[id]).toBe(BLUE);
    expect(coordName(pos.pSq[id])).toBe('E5');
    expect(mirrorSquare(sq('Sh:E5'))).toBe(sq('Su:E5'));
    expect(m.records[0]).toMatchObject({ kind: MoveKind.Shift, captured: null, from: sq('Sh:E5'), to: sq('Su:E5') });

    // Surface -> Shadow (Purple)
    const purpleId = pos.board[sq('Su:B7')];
    m = play(m, 'Su:B7', 'Sh:B7');
    pos = m.position;
    expect(pos.board[sq('Sh:B7')]).toBe(purpleId);
    expect(pos.board[sq('Su:B7')]).toBe(-1);
    expect(m.records[1].kind).toBe(MoveKind.Shift);

    // The shifted Blue Shifter shifts straight back.
    expect(getLegalMovesFrom(pos, sq('Su:E5'))).toContain(encodeMove(sq('Su:E5'), sq('Sh:E5'), MoveKind.Shift));
    m = play(m, 'Su:E5', 'Sh:E5');
    expect(m.position.pSq[id]).toBe(sq('Sh:E5'));
    expect(m.position.board[sq('Su:E5')]).toBe(-1);
  });

  it('can only reach the identical coordinate, never another square of the other board', () => {
    const pos = newPosition([piece(Shifter, BLUE, 'Sh:E5'), piece(Core, PURPLE, 'Su:H8')]);
    const shifts = getLegalMoves(pos).filter((m) => moveKind(m) === MoveKind.Shift);
    expect(shifts).toEqual([encodeMove(sq('Sh:E5'), sq('Su:E5'), MoveKind.Shift)]);
    for (let t = 0; t < 64; t++) {
      if (t === sq('Su:E5') || pos.board[t] >= 0) continue;
      expect(isLegalMove(pos, moveFor(sq('Sh:E5'), t)), squareCode(t)).toBe(false);
      expectIllegal(validateMove(pos, sq('Sh:E5'), t), /identical coordinate/i);
    }
  });

  it('only the Shifter can change dimension', () => {
    for (const type of [Core, Guard, Tower, Lancer, Warden]) {
      const pos = newPosition([piece(type, BLUE, 'Su:C3'), piece(Core, PURPLE, 'Su:H8')]);
      const moves = getLegalMovesFrom(pos, sq('Su:C3'));
      expect(moves.length).toBeGreaterThan(0);
      expect(moves.every((m) => moveKind(m) !== MoveKind.Shift && dimOf(moveTo(m)) === SURFACE)).toBe(true);
      expectIllegal(validateMove(pos, sq('Su:C3'), sq('Sh:C3')), /cannot change dimensions/i);
      expectIllegal(validateEncodedMove(pos, encodeMove(sq('Su:C3'), sq('Sh:C3'), MoveKind.Shift)));
    }
  });

  it('a shift can occupy an objective node (and that resets the no-progress counter)', () => {
    const pieces = [
      piece(Shifter, BLUE, 'Sh:E4'),
      piece(Shifter, BLUE, 'Su:D4'),
      piece(Core, BLUE, 'Su:A1'),
      piece(Core, PURPLE, 'Su:H8'),
    ];
    let m = newMatch(pieces, { halfmoveClock: 30 });
    expect(objectiveOwners(m.position)).toEqual([BLUE, -1, -1]);

    m = play(m, 'Sh:E4', 'Su:E4'); // non-objective -> objective (Surface E4)
    expect(m.records[0].kind).toBe(MoveKind.Shift);
    expect(objectiveOwners(m.position)).toEqual([BLUE, BLUE, -1]);
    expect(m.records[0].objectiveChanged).toBe(true);
    expect(m.position.halfmoveClock).toBe(0);

    m = play(m, 'Su:H8', 'Su:H7');
    expect(m.position.halfmoveClock).toBe(1);

    m = play(m, 'Su:D4', 'Sh:D4'); // objective (Surface D4) -> objective (Shadow D4)
    expect(objectiveOwners(m.position)).toEqual([-1, BLUE, BLUE]);
    expect(m.position.halfmoveClock).toBe(0);
    expect(m.result).toBeNull();
  });

  it('a shift between non-objective squares is a quiet half-move', () => {
    const pieces = [piece(Shifter, BLUE, 'Sh:F1'), piece(Core, BLUE, 'Su:A1'), piece(Core, PURPLE, 'Su:H8')];
    let m = newMatch(pieces, { halfmoveClock: 7 });
    m = play(m, 'Sh:F1', 'Su:F1');
    expect(m.position.halfmoveClock).toBe(8);
    expect(m.records[0].objectiveChanged).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/* Invariants over many random positions                               */
/* ------------------------------------------------------------------ */

describe('ability invariants over seeded random games', () => {
  it('every generated action respects the shield, shift and dimension rules', () => {
    const problems: string[] = [];
    let shieldPlies = 0;
    let shieldsRaised = 0;
    let shiftsPlayed = 0;

    for (let game = 0; game < 8; game++) {
      const rand = lcg(0x5eed + game * 7919);
      const pos = Position.initial();
      const startHash = [pos.hashLo, pos.hashHi].join();
      const startBoard = Array.from(pos.board).join();

      for (let ply = 0; ply < 250 && !getTerminalResult(pos); ply++) {
        const us = pos.turn;
        const them = (us ^ 1) as Player;
        const where = `game ${game} ply ${ply}`;
        const moves = getLegalMoves(pos);

        if (pos.shieldOwner >= 0) {
          shieldPlies++;
          if (pos.shieldOwner !== them) problems.push(`${where}: the active shield belongs to the side to move`);
        }

        for (const m of moves) {
          const kind = moveKind(m);
          const from = moveFrom(m);
          const to = moveTo(m);
          const text = `${squareCode(from)}-${squareCode(to)} kind ${kind}`;
          if (kind === MoveKind.Pass) {
            if (moves.length !== 1) problems.push(`${where}: pass offered alongside other actions`);
            continue;
          }
          const id = pos.board[from];
          if (id < 0 || pos.pOwner[id] !== us) {
            problems.push(`${where}: ${text} does not start on a piece of the side to move`);
            continue;
          }
          const type = pos.pType[id];
          if (kind === MoveKind.Shield) {
            if (type !== Warden || to !== from || !pos.shieldAvail[us]) problems.push(`${where}: bad shield ${text}`);
          } else if (kind === MoveKind.Shift) {
            if (type !== Shifter || to !== mirrorSquare(from) || pos.board[to] >= 0) problems.push(`${where}: bad shift ${text}`);
          } else {
            if (dimOf(to) !== dimOf(from)) problems.push(`${where}: non-shift move changes dimension ${text}`);
            const occ = pos.board[to];
            if (occ >= 0 && (pos.pOwner[occ] === us || isProtectedFrom(pos, to, us))) {
              problems.push(`${where}: captures a friendly or shield-protected piece ${text}`);
            }
          }
        }

        // Bias towards raising shields so shield-active positions are well covered.
        const shields = moves.filter((m) => moveKind(m) === MoveKind.Shield);
        const choice = shields.length > 0 && rand() < 0.08 ? shields[0] : moves[Math.floor(rand() * moves.length)];
        const kind = moveKind(choice);
        pos.makeMove(choice);

        if (kind === MoveKind.Shift) {
          shiftsPlayed++;
          if (pos.lastCaptured() !== -1) problems.push(`${where}: a dimension shift captured a piece`);
        }
        if (kind === MoveKind.Shield) {
          shieldsRaised++;
          if (pos.shieldOwner !== us) problems.push(`${where}: shield not active after activation`);
        } else if (pos.shieldOwner !== -1) {
          problems.push(`${where}: a shield survived the opponent's completed move`);
        }
        const [lo, hi] = pos.computeHash();
        if (lo !== pos.hashLo || hi !== pos.hashHi) problems.push(`${where}: incremental hash drifted`);
      }

      while (pos.ply > 0) pos.unmakeMove();
      if ([pos.hashLo, pos.hashHi].join() !== startHash) problems.push(`game ${game}: unmake did not restore the hash`);
      if (Array.from(pos.board).join() !== startBoard) problems.push(`game ${game}: unmake did not restore the board`);
      if (Array.from(pos.shieldAvail).join() !== '1,1' || pos.shieldOwner !== -1) {
        problems.push(`game ${game}: unmake did not restore the shields`);
      }
    }

    expect(problems).toEqual([]);
    // Make sure the random games actually exercised the abilities.
    expect(shieldsRaised).toBeGreaterThan(0);
    expect(shieldPlies).toBeGreaterThan(0);
    expect(shiftsPlayed).toBeGreaterThan(0);
  });

  it('PASS is never offered in the official start (sanity for the generator above)', () => {
    expect(getLegalMoves(Position.initial())).not.toContain(PASS_MOVE);
  });
});
