/**
 * Objectives, victory and all other ways a match ends.
 *
 * Spec (authoritative):
 *  - Objective nodes: Surface D4, Surface E4, Shadow D4.
 *  - A player controls a node only when one of their pieces occupies it (influence, proximity and
 *    protection do not count). Occupying all three simultaneously wins immediately; the game ends
 *    right after the winning move. Capturing the Core alone does not win.
 *  - Draws: mutual agreement; threefold repetition of the identical complete position (placement +
 *    side to move + each player's shield charge + any active shield); 100 consecutive half-moves
 *    without a capture or objective change.
 *  - A side with no legal action must pass; if neither player can act the game is drawn.
 */
import { describe, expect, it } from 'vitest';
import {
  IllegalMoveError,
  NO_MOVE,
  OFFICIAL_OBJECTIVES,
  OFFICIAL_SETUP,
  PASS_MOVE,
  Position,
  agreeDraw,
  canStillWin,
  controlledCount,
  createMatch,
  encodeMove,
  findAllImmediateWins,
  findImmediateWin,
  getActiveShield,
  getLegalMoves,
  getTerminalResult,
  hasAnyAction,
  hasWon,
  isCapture,
  isLegalMove,
  makeRules,
  makeSquare,
  moveFor,
  moveFrom,
  moveKind,
  moveTo,
  objectiveOwners,
  parseSquare,
  pieceCanReach,
  playMove,
  resign,
  resultSummary,
  shieldMove,
  squareLabel,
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
import { BLUE, MoveKind, PURPLE, PieceType, SHADOW, type Dimension, type Move, type Player } from '../types/game';

const { Core, Guard, Tower, Lancer, Shifter, Warden } = PieceType;

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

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

function raiseShield(m: MatchState): MatchState {
  const res = validateAction(m.position, { type: 'shield' });
  if (!res.legal) throw new Error(`Shield unexpectedly illegal: ${res.reason}`);
  return playMove(m, res.move);
}

function expectIllegal(res: ValidationResult, reason?: RegExp): void {
  expect(res.legal).toBe(false);
  if (!res.legal && reason) expect(res.reason).toMatch(reason);
}

const sortedMoves = (xs: Move[]): Move[] => [...xs].sort((a, b) => a - b);

function positionKey(pos: Position): string {
  return `${pos.hashLo}:${pos.hashHi}`;
}

/** Everything that identifies a position's state, for exact before/after comparisons. */
function snapshot(pos: Position) {
  return {
    board: Array.from(pos.board),
    pSq: Array.from(pos.pSq),
    turn: pos.turn,
    shieldAvail: Array.from(pos.shieldAvail),
    shieldOwner: pos.shieldOwner,
    shieldCenter: pos.shieldCenter,
    halfmoveClock: pos.halfmoveClock,
    ply: pos.ply,
    hash: positionKey(pos),
    repetitions: pos.repetitionCount(),
    moves: pos.moveList(),
  };
}

function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Plays a list of [from, to] moves, asserting the game is still running after each one. */
function playAllOngoing(m: MatchState, moves: [string, string][]): MatchState {
  for (const [from, to] of moves) {
    m = play(m, from, to);
    expect(m.result, `after ${from}-${to}`).toBeNull();
  }
  return m;
}

/** Brute force: every legal action of `player` (as if it were their turn) that leaves them on every node. */
function bruteForceWins(pos: Position, player: Player): Move[] {
  const probe =
    player === pos.turn
      ? pos.clone()
      : Position.fromSetup({
          pieces: pos.livePieces().map((p) => ({ type: p.type, owner: p.owner, square: p.square })),
          turn: player,
          shieldAvailable: [pos.shieldAvail[0] === 1, pos.shieldAvail[1] === 1],
        });
  const wins: Move[] = [];
  for (const m of getLegalMoves(probe)) {
    probe.makeMove(m);
    if (hasWon(probe, player)) wins.push(m);
    probe.unmakeMove();
  }
  return sortedMoves(wins);
}

/* ------------------------------------------------------------------ */
/* Objectives                                                          */
/* ------------------------------------------------------------------ */

describe('objective nodes', () => {
  it('are Surface D4, Surface E4 and Shadow D4', () => {
    expect([...OFFICIAL_OBJECTIVES]).toEqual([sq('Su:D4'), sq('Su:E4'), sq('Sh:D4')]);
    expect(OFFICIAL_OBJECTIVES.map(squareLabel)).toEqual(['Surface D4', 'Surface E4', 'Shadow D4']);
    expect(makeRules().objectives).toEqual([sq('Su:D4'), sq('Su:E4'), sq('Sh:D4')]);

    const pos = Position.initial();
    expect(Array.from(pos.objectives)).toEqual([sq('Su:D4'), sq('Su:E4'), sq('Sh:D4')]);
    expect(Array.from(pos.objMask).reduce((a, b) => a + b, 0)).toBe(3);
    expect(pos.objMask[sq('Sh:E4')]).toBe(0); // Shadow E4 is NOT a node
  });

  it('are all unoccupied in the official start', () => {
    const pos = Position.initial();
    expect(objectiveOwners(pos)).toEqual([-1, -1, -1]);
    expect(controlledCount(pos, BLUE)).toBe(0);
    expect(controlledCount(pos, PURPLE)).toBe(0);
    expect(createMatch({ now: 0 }).result).toBeNull();
  });
});

describe('objective control is occupancy only', () => {
  it('adjacent pieces, attacks and shield protection do not control a node', () => {
    const pieces = [
      piece(Guard, BLUE, 'Su:D3'),
      piece(Guard, BLUE, 'Su:E3'),
      piece(Guard, BLUE, 'Su:D5'),
      piece(Guard, BLUE, 'Su:E5'),
      piece(Tower, BLUE, 'Su:A4'), // attacks Surface D4 along rank 4
      piece(Lancer, BLUE, 'Sh:C2'), // attacks Shadow D4
      piece(Guard, BLUE, 'Sh:D3'),
      piece(Warden, BLUE, 'Sh:C5'), // its active shield covers Shadow D4
      piece(Core, PURPLE, 'Su:H8'),
    ];
    const pos = newPosition(pieces, {
      turn: PURPLE,
      shieldAvailable: [false, true],
      activeShield: { owner: BLUE, center: sq('Sh:C5') },
    });
    // Sanity: Blue really does attack / surround the nodes.
    expect(pieceCanReach(pos, pos.board[sq('Su:A4')], sq('Su:D4'))).toBe(true);
    expect(pieceCanReach(pos, pos.board[sq('Sh:C2')], sq('Sh:D4'))).toBe(true);
    expect(getActiveShield(pos)!.zone).toContain(sq('Sh:D4'));

    expect(objectiveOwners(pos)).toEqual([-1, -1, -1]);
    expect(controlledCount(pos, BLUE)).toBe(0);
    expect(hasWon(pos, BLUE)).toBe(false);
    expect(getTerminalResult(pos)).toBeNull();
  });

  it('reports the occupant of each node, index-aligned with the objectives', () => {
    const pos = newPosition([
      piece(Guard, BLUE, 'Su:D4'),
      piece(Lancer, PURPLE, 'Su:E4'),
      piece(Core, BLUE, 'Su:A1'),
      piece(Core, PURPLE, 'Su:H8'),
    ]);
    expect(objectiveOwners(pos)).toEqual([BLUE, PURPLE, -1]);
    expect(controlledCount(pos, BLUE)).toBe(1);
    expect(controlledCount(pos, PURPLE)).toBe(1);
  });

  it('follows occupancy as pieces arrive, leave and are captured', () => {
    let m = newMatch([
      piece(Guard, BLUE, 'Su:D3'),
      piece(Core, BLUE, 'Su:A1'),
      piece(Lancer, PURPLE, 'Su:C6'),
      piece(Core, PURPLE, 'Su:H8'),
    ]);
    m = play(m, 'Su:D3', 'Su:D4'); // Blue arrives
    expect(objectiveOwners(m.position)).toEqual([BLUE, -1, -1]);
    m = play(m, 'Su:C6', 'Su:D4'); // Purple Lancer captures on the node
    expect(objectiveOwners(m.position)).toEqual([PURPLE, -1, -1]);
    expect(controlledCount(m.position, BLUE)).toBe(0);
    m = play(m, 'Su:A1', 'Su:A2');
    m = play(m, 'Su:D4', 'Su:E2'); // Purple leaves the node
    expect(objectiveOwners(m.position)).toEqual([-1, -1, -1]);
  });
});

/* ------------------------------------------------------------------ */
/* Winning                                                             */
/* ------------------------------------------------------------------ */

describe('victory by occupying all three nodes', () => {
  const BLUE_ABOUT_TO_WIN = [
    piece(Guard, BLUE, 'Su:D4'),
    piece(Core, BLUE, 'Su:E4'),
    piece(Guard, BLUE, 'Sh:D3'),
    piece(Core, PURPLE, 'Su:H8'),
    piece(Guard, PURPLE, 'Sh:H1'),
  ];

  it('Blue wins immediately when it occupies the third node', () => {
    let m = newMatch(BLUE_ABOUT_TO_WIN);
    expect(m.result).toBeNull();
    expect(controlledCount(m.position, BLUE)).toBe(2);
    const win = mv('Sh:D3', 'Sh:D4');
    expect(findImmediateWin(m.position, BLUE)).toBe(win);

    m = playMove(m, win);
    expect(m.result).toEqual({ winner: BLUE, reason: 'objectives' });
    expect(getTerminalResult(m.position)).toEqual({ winner: BLUE, reason: 'objectives' });
    expect(hasWon(m.position, BLUE)).toBe(true);
    expect(controlledCount(m.position, BLUE)).toBe(3);
    expect(m.records[0].wonGame).toBe(true);
    expect(m.records[0].notation.endsWith('#')).toBe(true);
    expect(m.endedAt).not.toBeNull();
    expect(resultSummary(m.result)).toBe('Blue wins by controlling all objective nodes');
  });

  it('the same move through tryAction also ends the game', () => {
    const res = tryAction(newMatch(BLUE_ABOUT_TO_WIN), { type: 'move', from: sq('Sh:D3'), to: sq('Sh:D4') });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.match.result).toEqual({ winner: BLUE, reason: 'objectives' });
  });

  it('a win on the 100th half-move without progress is still a win (it is an objective change)', () => {
    const m = playMove(newMatch(BLUE_ABOUT_TO_WIN, { halfmoveClock: 99 }), mv('Sh:D3', 'Sh:D4'));
    expect(m.result).toEqual({ winner: BLUE, reason: 'objectives' });
    expect(m.position.halfmoveClock).toBe(0);
  });

  it('Purple wins the same way', () => {
    let m = newMatch(
      [
        piece(Guard, PURPLE, 'Su:D4'),
        piece(Guard, PURPLE, 'Sh:D4'),
        piece(Lancer, PURPLE, 'Su:C3'),
        piece(Core, BLUE, 'Su:A1'),
        piece(Guard, BLUE, 'Sh:H8'),
      ],
      { turn: PURPLE },
    );
    m = play(m, 'Su:C3', 'Su:E4');
    expect(m.result).toEqual({ winner: PURPLE, reason: 'objectives' });
    expect(resultSummary(m.result)).toBe('Purple wins by controlling all objective nodes');
  });

  it('a capture on the last node wins', () => {
    let m = newMatch([
      piece(Guard, BLUE, 'Su:D4'),
      piece(Guard, BLUE, 'Sh:D4'),
      piece(Lancer, BLUE, 'Su:F2'),
      piece(Core, BLUE, 'Su:A1'),
      piece(Guard, PURPLE, 'Su:E4'),
      piece(Core, PURPLE, 'Su:H8'),
    ]);
    expect(objectiveOwners(m.position)).toEqual([BLUE, PURPLE, BLUE]);
    const win = mv('Su:F2', 'Su:E4');
    expect(isCapture(m.position, win)).toBe(true);
    expect(findImmediateWin(m.position, BLUE)).toBe(win);
    const victim = m.position.board[sq('Su:E4')];

    m = playMove(m, win);
    expect(m.result).toEqual({ winner: BLUE, reason: 'objectives' });
    expect(m.position.pSq[victim]).toBe(-1);
    expect(m.records[0].captured).toMatchObject({ type: Guard, owner: PURPLE, square: sq('Su:E4') });
  });

  it('a shield-protected occupant cannot be captured for the win until the shield has expired', () => {
    let m = newMatch(
      [
        piece(Guard, BLUE, 'Su:D4'),
        piece(Guard, BLUE, 'Su:E4'),
        piece(Lancer, BLUE, 'Sh:C2'),
        piece(Core, BLUE, 'Su:A1'),
        piece(Guard, PURPLE, 'Sh:D4'),
        piece(Warden, PURPLE, 'Sh:E5'),
        piece(Core, PURPLE, 'Su:H8'),
      ],
      { turn: BLUE, shieldAvailable: [true, false], activeShield: { owner: PURPLE, center: sq('Sh:E5') } },
    );
    const capture = mv('Sh:C2', 'Sh:D4');
    expect(isLegalMove(m.position, capture)).toBe(false);
    expect(findImmediateWin(m.position, BLUE)).toBe(NO_MOVE);
    expect(findAllImmediateWins(m.position, BLUE)).toEqual([]);
    expectIllegal(validateMove(m.position, sq('Sh:C2'), sq('Sh:D4')), /shield/i);

    m = play(m, 'Su:A1', 'Su:A2'); // Blue completes a move: Purple's shield expires
    expect(getActiveShield(m.position)).toBeNull();
    m = play(m, 'Su:H8', 'Su:H7'); // Purple
    expect(findImmediateWin(m.position, BLUE)).toBe(capture);
    m = playMove(m, capture);
    expect(m.result).toEqual({ winner: BLUE, reason: 'objectives' });
  });

  it('a Shifter dimension shift onto the last node wins', () => {
    let m = newMatch([
      piece(Guard, BLUE, 'Su:D4'),
      piece(Guard, BLUE, 'Sh:D4'),
      piece(Shifter, BLUE, 'Sh:E4'), // Shadow E4 is not a node; its mirror Surface E4 is
      piece(Core, BLUE, 'Su:A1'),
      piece(Core, PURPLE, 'Su:H8'),
      piece(Guard, PURPLE, 'Sh:H1'),
    ]);
    const shift = encodeMove(sq('Sh:E4'), sq('Su:E4'), MoveKind.Shift);
    expect(findImmediateWin(m.position, BLUE)).toBe(shift);
    expect(validateMove(m.position, sq('Sh:E4'), sq('Su:E4'))).toEqual({ legal: true, move: shift });
    m = playMove(m, shift);
    expect(m.result).toEqual({ winner: BLUE, reason: 'objectives' });
    expect(m.records[0]).toMatchObject({ kind: MoveKind.Shift, wonGame: true });
  });

  it('a shift cannot capture its way to victory, and vacating a node to take another is not a win', () => {
    let m = newMatch([
      piece(Guard, BLUE, 'Su:D4'),
      piece(Guard, BLUE, 'Sh:D4'),
      piece(Shifter, BLUE, 'Sh:E4'),
      piece(Core, BLUE, 'Su:A1'),
      piece(Guard, PURPLE, 'Su:E4'), // blocks the shift
      piece(Core, PURPLE, 'Su:H8'),
    ]);
    expect(isLegalMove(m.position, encodeMove(sq('Sh:E4'), sq('Su:E4'), MoveKind.Shift))).toBe(false);
    expect(findImmediateWin(m.position, BLUE)).toBe(NO_MOVE);
    expect(bruteForceWins(m.position, BLUE)).toEqual([]);

    m = play(m, 'Su:D4', 'Su:E4'); // the D4 Guard captures on E4 but leaves D4 empty
    expect(objectiveOwners(m.position)).toEqual([-1, BLUE, BLUE]);
    expect(m.result).toBeNull();
  });

  it('holding only two nodes is not a win, however long it lasts', () => {
    let m = newMatch([
      piece(Guard, BLUE, 'Su:D4'),
      piece(Core, BLUE, 'Su:E4'),
      piece(Tower, BLUE, 'Su:A1'),
      piece(Guard, PURPLE, 'Sh:D4'),
      piece(Core, PURPLE, 'Su:H8'),
    ]);
    expect(m.result).toBeNull();
    expect(hasWon(m.position, BLUE)).toBe(false);
    m = playAllOngoing(m, [
      ['Su:A1', 'Su:A2'],
      ['Su:H8', 'Su:H7'],
      ['Su:A2', 'Su:A3'],
      ['Su:H7', 'Su:G7'],
      ['Su:A3', 'Su:B3'],
    ]);
    expect(controlledCount(m.position, BLUE)).toBe(2);
    expect(getTerminalResult(m.position)).toBeNull();
  });

  it('capturing the Core alone does not win, and a side without its Core can still win', () => {
    let m = newMatch([
      piece(Guard, BLUE, 'Su:C7'),
      piece(Core, BLUE, 'Su:A1'),
      piece(Core, PURPLE, 'Su:C8'),
      piece(Guard, PURPLE, 'Su:D4'),
      piece(Guard, PURPLE, 'Su:E4'),
      piece(Lancer, PURPLE, 'Sh:C2'),
    ]);
    m = play(m, 'Su:C7', 'Su:C8'); // Blue captures the Purple Core
    expect(m.records[0].captured).toMatchObject({ type: Core, owner: PURPLE });
    expect(m.position.findPiece(PURPLE, Core)).toBe(-1);
    expect(m.result).toBeNull();
    expect(getTerminalResult(m.position)).toBeNull();
    expect(getLegalMoves(m.position).length).toBeGreaterThan(0);

    m = play(m, 'Sh:C2', 'Sh:D4'); // Purple, Core-less, completes the nodes
    expect(m.result).toEqual({ winner: PURPLE, reason: 'objectives' });
  });

  it('there is no check: a player may ignore a threat to its Core or step into one', () => {
    const pieces = [
      piece(Core, BLUE, 'Su:E1'),
      piece(Guard, BLUE, 'Su:A1'),
      piece(Lancer, PURPLE, 'Su:F3'), // attacks Su:E1 and Su:D2
      piece(Core, PURPLE, 'Su:H8'),
    ];
    const pos = newPosition(pieces);
    expect(isLegalMove(pos, mv('Su:A1', 'Su:A2'))).toBe(true); // ignores the attacked Core
    expect(isLegalMove(pos, mv('Su:E1', 'Su:D2'))).toBe(true); // Core steps onto an attacked square
    let m = newMatch(pieces);
    m = play(m, 'Su:A1', 'Su:A2');
    m = play(m, 'Su:F3', 'Su:E1');
    expect(m.records[1].captured).toMatchObject({ type: Core, owner: BLUE });
    expect(m.result).toBeNull();
    expect(getLegalMoves(m.position).length).toBeGreaterThan(0);
  });

  it('losing both Cores ends nothing either', () => {
    let m = newMatch([
      piece(Guard, BLUE, 'Su:C7'),
      piece(Core, BLUE, 'Su:A1'),
      piece(Core, PURPLE, 'Su:C8'),
      piece(Guard, PURPLE, 'Su:A2'),
    ]);
    m = play(m, 'Su:C7', 'Su:C8');
    m = play(m, 'Su:A2', 'Su:A1');
    expect(m.position.findPiece(BLUE, Core)).toBe(-1);
    expect(m.position.findPiece(PURPLE, Core)).toBe(-1);
    expect(m.result).toBeNull();
  });

  it('accepts no further action once the game has ended', () => {
    const won = playMove(newMatch(BLUE_ABOUT_TO_WIN), mv('Sh:D3', 'Sh:D4'));
    const reply = mv('Su:H8', 'Su:H7'); // legal for Purple as a move, but the game is over
    expect(() => playMove(won, reply)).toThrow(IllegalMoveError);
    expect(() => playMove(won, reply)).toThrow(/already over/i);
    const t = tryAction(won, { type: 'move', from: sq('Su:H8'), to: sq('Su:H7') });
    expect(t.ok).toBe(false);
    expect(tryAction(won, { type: 'pass' }).ok).toBe(false);
    expect(tryAction(won, { type: 'shield' }).ok).toBe(false);
    // Resigning or agreeing a draw cannot overwrite the result.
    expect(resign(won, BLUE)).toBe(won);
    expect(agreeDraw(won)).toBe(won);
    expect(won.result).toEqual({ winner: BLUE, reason: 'objectives' });
  });

  it('a set-up position where a player already holds every node is immediately decided', () => {
    const pieces = [
      piece(Guard, BLUE, 'Su:D4'),
      piece(Guard, BLUE, 'Su:E4'),
      piece(Guard, BLUE, 'Sh:D4'),
      piece(Core, PURPLE, 'Su:H8'),
    ];
    for (const turn of [BLUE, PURPLE] as Player[]) {
      expect(getTerminalResult(newPosition(pieces, { turn }))).toEqual({ winner: BLUE, reason: 'objectives' });
      const m = newMatch(pieces, { turn });
      expect(m.result).toEqual({ winner: BLUE, reason: 'objectives' });
      expect(() => playMove(m, getLegalMoves(m.position)[0])).toThrow(IllegalMoveError);
    }
  });
});

/* ------------------------------------------------------------------ */
/* Threefold repetition                                                */
/* ------------------------------------------------------------------ */

describe('draw by threefold repetition', () => {
  const SHUFFLE: [string, string][] = [
    ['Su:A1', 'Su:A2'],
    ['Su:H8', 'Su:H7'],
    ['Su:A2', 'Su:A1'],
    ['Su:H7', 'Su:H8'],
  ];

  it('the third occurrence of the identical position draws (and not before)', () => {
    let m = createMatch({ now: 0 });
    const results = [];
    for (let cycle = 0; cycle < 2; cycle++) {
      for (const [from, to] of SHUFFLE) {
        m = play(m, from, to);
        results.push(m.result);
        if (m.records.length === 4) expect(m.position.repetitionCount()).toBe(2);
      }
    }
    expect(results.slice(0, 7)).toEqual([null, null, null, null, null, null, null]);
    expect(results[7]).toEqual({ winner: null, reason: 'repetition' });
    expect(m.position.repetitionCount()).toBe(3);
    expect(getTerminalResult(m.position)).toEqual({ winner: null, reason: 'repetition' });
    expect(resultSummary(m.result)).toBe('Draw: the same position occurred three times');
    expect(() => play(m, 'Su:A1', 'Su:A2')).toThrow(IllegalMoveError);
  });

  it('the side to move is part of the position identity', () => {
    let m = createMatch({ now: 0 });
    const start = m.position;
    // Triangulation: Blue's Core walks F1-E2-E1-F1 while Purple's Tower goes H8-H7-H8.
    m = playAllOngoing(m, [
      ['Su:F1', 'Su:E2'],
      ['Su:H8', 'Su:H7'],
      ['Su:E2', 'Su:E1'],
      ['Su:H7', 'Su:H8'],
      ['Su:E1', 'Su:F1'],
    ]);
    // Same placement as the start, but Purple to move: a different position.
    expect(Array.from(m.position.board)).toEqual(Array.from(start.board));
    expect(m.position.turn).toBe(PURPLE);
    expect(positionKey(m.position)).not.toBe(positionKey(start));
    expect(m.position.repetitionCount()).toBe(1);

    const cycle: [string, string][] = [
      ['Su:H8', 'Su:H7'],
      ['Su:A1', 'Su:A2'],
      ['Su:H7', 'Su:H8'],
      ['Su:A2', 'Su:A1'],
    ];
    m = playAllOngoing(m, cycle);
    // The starting placement has now been seen three times (once Blue to move, twice Purple to move): no draw.
    expect(Array.from(m.position.board)).toEqual(Array.from(start.board));
    expect(m.position.repetitionCount()).toBe(2);

    m = playAllOngoing(m, cycle.slice(0, 3));
    m = play(m, ...cycle[3]);
    expect(m.position.repetitionCount()).toBe(3);
    expect(m.result).toEqual({ winner: null, reason: 'repetition' });
  });

  it('shield charges and an active shield are part of the position identity', () => {
    let m = createMatch({ now: 0 });
    const start = m.position;
    m = playAllOngoing(m, SHUFFLE); // start position, 2nd occurrence
    expect(m.position.repetitionCount()).toBe(2);
    m = raiseShield(m); // ply 5: Blue
    m = raiseShield(m); // ply 6: Purple (Purple's shield is active during Blue's next turn)
    expect(Array.from(m.position.board)).toEqual(Array.from(start.board));
    expect(m.result).toBeNull();

    m = playAllOngoing(m, SHUFFLE); // ply 10
    // Same placement and side to move as the start for the 4th time, but the shield charges are spent:
    // a different complete position, so it is only its first occurrence.
    expect(Array.from(m.position.board)).toEqual(Array.from(start.board));
    expect(m.position.turn).toBe(BLUE);
    expect(m.position.repetitionCount()).toBe(1);

    // Ply 14 repeats ply 10. Ply 6 had the same placement, side to move and charges but an active
    // Purple shield, so it must not count: still only the 2nd occurrence, no draw.
    m = playAllOngoing(m, SHUFFLE);
    expect(m.position.repetitionCount()).toBe(2);

    // Ply 15 repeats plies 7 and 11 for the third time.
    m = play(m, 'Su:A1', 'Su:A2');
    expect(m.result).toEqual({ winner: null, reason: 'repetition' });
  });

  it('placement means piece type and owner per square: two Guards that swap squares repeat the position', () => {
    let m = newMatch([
      piece(Guard, BLUE, 'Su:A1'),
      piece(Guard, BLUE, 'Su:B2'),
      piece(Core, BLUE, 'Su:E1'),
      piece(Tower, PURPLE, 'Su:H8'),
      piece(Core, PURPLE, 'Su:E8'),
    ]);
    const start = m.position;
    const firstGuard = start.board[sq('Su:A1')];
    // The two Guards rotate round the A1-B1-B2-A2 square while Purple's Tower shuffles.
    const rotation: [string, string][] = [
      ['Su:A1', 'Su:B1'],
      ['Su:H8', 'Su:H7'],
      ['Su:B2', 'Su:A2'],
      ['Su:H7', 'Su:H8'],
      ['Su:B1', 'Su:B2'],
      ['Su:H8', 'Su:H7'],
      ['Su:A2', 'Su:A1'],
      ['Su:H7', 'Su:H8'],
    ];
    m = playAllOngoing(m, rotation);
    // Same types and owners on the same squares, but the two Guards have swapped places.
    expect(m.position.board[sq('Su:B2')]).toBe(firstGuard);
    expect(positionKey(m.position)).toBe(positionKey(start));
    expect(m.position.repetitionCount()).toBe(2);
    m = playAllOngoing(m, rotation.slice(0, 7));
    m = play(m, ...rotation[7]);
    expect(m.result).toEqual({ winner: null, reason: 'repetition' });
  });

  it('identical placements hash differently when side to move, charges or active shield differ', () => {
    const pieces = OFFICIAL_SETUP.map((p) => ({ ...p }));
    const key = (extra: Extra) => positionKey(Position.fromSetup({ pieces, ...extra }));
    const keys = [
      key({}),
      key({ turn: PURPLE }),
      key({ shieldAvailable: [false, true] }),
      key({ shieldAvailable: [true, false] }),
      key({ shieldAvailable: [false, false] }),
      key({ shieldAvailable: [true, false], activeShield: { owner: PURPLE, center: sq('Sh:H8') } }),
    ];
    expect(new Set(keys).size).toBe(keys.length);
    expect(key({})).toBe(positionKey(Position.initial()));
  });

  it('the position right after a capture counts as the first occurrence of its repetition', () => {
    let m = newMatch([
      piece(Tower, BLUE, 'Su:A1'),
      piece(Guard, BLUE, 'Su:C3'),
      piece(Tower, PURPLE, 'Su:H8'),
      piece(Guard, PURPLE, 'Su:C4'),
      piece(Core, PURPLE, 'Su:F8'),
    ]);
    m = play(m, 'Su:C3', 'Su:C4'); // ply 1: capture (Purple to move)
    const afterCapture = positionKey(m.position);
    m = playAllOngoing(m, [
      ['Su:H8', 'Su:H7'],
      ['Su:A1', 'Su:A2'],
      ['Su:H7', 'Su:H8'],
      ['Su:A2', 'Su:A1'], // ply 5: 2nd occurrence of the post-capture position
      ['Su:H8', 'Su:H7'],
      ['Su:A1', 'Su:A2'],
      ['Su:H7', 'Su:H8'],
    ]);
    m = play(m, 'Su:A2', 'Su:A1'); // ply 9: 3rd occurrence
    expect(positionKey(m.position)).toBe(afterCapture);
    expect(m.result).toEqual({ winner: null, reason: 'repetition' });
  });
});

/* ------------------------------------------------------------------ */
/* 100 half-moves without progress                                     */
/* ------------------------------------------------------------------ */

describe('draw after 100 half-moves without capture or objective change', () => {
  /** A random legal move that captures nothing, touches no node and reaches a never-seen position. */
  function quietFreshMove(pos: Position, seen: Set<string>, rand: () => number): Move {
    const probe = pos.clone();
    const candidates: Move[] = [];
    for (const m of getLegalMoves(probe)) {
      const kind = moveKind(m);
      if (kind !== MoveKind.Normal && kind !== MoveKind.Shift) continue;
      if (isCapture(probe, m)) continue;
      if (probe.objMask[moveFrom(m)] || probe.objMask[moveTo(m)]) continue;
      probe.makeMove(m);
      const fresh = !seen.has(positionKey(probe));
      probe.unmakeMove();
      if (fresh) candidates.push(m);
    }
    if (candidates.length === 0) throw new Error('No quiet, unrepeated move available');
    return candidates[Math.floor(rand() * candidates.length)];
  }

  it('100 consecutive quiet half-moves from the start draw the game, 99 do not', () => {
    const rand = lcg(2024);
    let m = createMatch({ now: 0 });
    const seen = new Set<string>([positionKey(m.position)]);
    for (let i = 1; i <= 100; i++) {
      m = playMove(m, quietFreshMove(m.position, seen, rand));
      seen.add(positionKey(m.position));
      expect(m.records[i - 1].captured).toBeNull();
      expect(m.records[i - 1].objectiveChanged).toBe(false);
      expect(m.position.halfmoveClock).toBe(i);
      if (i < 100) expect(m.result, `after half-move ${i}`).toBeNull();
    }
    expect(m.result).toEqual({ winner: null, reason: 'no-progress' });
    expect(getTerminalResult(m.position)).toEqual({ winner: null, reason: 'no-progress' });
    expect(resultSummary(m.result)).toMatch(/100 half-moves/);
    expect(() => playMove(m, getLegalMoves(m.position)[0])).toThrow(IllegalMoveError);

    const back = undoMoves(m, 1);
    expect(back.result).toBeNull();
    expect(back.position.halfmoveClock).toBe(99);
  });

  const QUIET_SCENE = [
    piece(Guard, BLUE, 'Su:D3'),
    piece(Guard, BLUE, 'Su:C3'),
    piece(Core, BLUE, 'Su:A1'),
    piece(Guard, PURPLE, 'Su:C4'),
    piece(Core, PURPLE, 'Su:H8'),
  ];

  it('the 100th quiet half-move draws', () => {
    let m = newMatch(QUIET_SCENE, { halfmoveClock: 98 });
    m = play(m, 'Su:A1', 'Su:A2');
    expect(m.position.halfmoveClock).toBe(99);
    expect(m.result).toBeNull();
    m = play(m, 'Su:H8', 'Su:H7');
    expect(m.position.halfmoveClock).toBe(100);
    expect(m.result).toEqual({ winner: null, reason: 'no-progress' });
  });

  it('a capture as the would-be 100th half-move resets the counter instead', () => {
    const m = play(newMatch(QUIET_SCENE, { halfmoveClock: 99 }), 'Su:C3', 'Su:C4');
    expect(m.records[0].captured).not.toBeNull();
    expect(m.position.halfmoveClock).toBe(0);
    expect(m.result).toBeNull();
  });

  it('occupying a node as the would-be 100th half-move resets the counter instead', () => {
    const m = play(newMatch(QUIET_SCENE, { halfmoveClock: 99 }), 'Su:D3', 'Su:D4');
    expect(m.records[0].objectiveChanged).toBe(true);
    expect(m.position.halfmoveClock).toBe(0);
    expect(m.result).toBeNull();
  });

  it('counts every half-move of both players and resets on any capture or objective-control change', () => {
    let m = newMatch(
      [
        piece(Guard, BLUE, 'Su:D3'),
        piece(Guard, BLUE, 'Su:F5'),
        piece(Core, BLUE, 'Su:A1'),
        piece(Guard, PURPLE, 'Su:F6'),
        piece(Core, PURPLE, 'Su:H8'),
        piece(Guard, PURPLE, 'Sh:H1'),
      ],
      { halfmoveClock: 60 },
    );
    const steps: [string, string, number, boolean][] = [
      ['Su:A1', 'Su:A2', 61, false], // quiet
      ['Su:H8', 'Su:H7', 62, false], // quiet
      ['Su:D3', 'Su:D4', 0, true], // Blue occupies Surface D4
      ['Sh:H1', 'Sh:H2', 1, false], // quiet
      ['Su:D4', 'Su:C4', 0, true], // Blue leaves Surface D4
      ['Su:F6', 'Su:F5', 0, false], // capture
      ['Su:A2', 'Su:A3', 1, false], // quiet
      ['Su:H7', 'Su:G7', 2, false], // quiet
    ];
    for (const [from, to, clock, objectiveChanged] of steps) {
      m = play(m, from, to);
      expect(m.position.halfmoveClock, `${from}-${to}`).toBe(clock);
      expect(m.records[m.records.length - 1].objectiveChanged, `${from}-${to}`).toBe(objectiveChanged);
    }
    expect(m.records[5].captured).toMatchObject({ type: Guard, owner: BLUE });
    expect(m.result).toBeNull();
  });

  it('a set-up position that has already reached the limit is drawn at once', () => {
    expect(newMatch(QUIET_SCENE, { halfmoveClock: 100 }).result).toEqual({ winner: null, reason: 'no-progress' });
    expect(newMatch(QUIET_SCENE, { halfmoveClock: 99 }).result).toBeNull();
  });
});

/* ------------------------------------------------------------------ */
/* Agreement and resignation                                           */
/* ------------------------------------------------------------------ */

describe('draw by agreement and resignation', () => {
  it('agreeDraw ends the match as a draw without mutating the input', () => {
    let m = createMatch({ now: 0 });
    m = play(m, 'Su:A1', 'Su:A2');
    const drawn = agreeDraw(m, 1234);
    expect(drawn.result).toEqual({ winner: null, reason: 'agreement' });
    expect(drawn.endedAt).toBe(1234);
    expect(m.result).toBeNull();
    expect(m.endedAt).toBeNull();
    expect(resultSummary(drawn.result)).toBe('Draw by mutual agreement');
    expect(() => play(drawn, 'Su:H8', 'Su:H7')).toThrow(IllegalMoveError);
    expect(tryAction(drawn, { type: 'move', from: sq('Su:H8'), to: sq('Su:H7') }).ok).toBe(false);
    expect(agreeDraw(drawn)).toBe(drawn);
    expect(resign(drawn, BLUE)).toBe(drawn);
  });

  it('resign hands the win to the opponent, whoever is to move', () => {
    const m = createMatch({ now: 0 });
    const blueResigns = resign(m, BLUE, 5);
    expect(blueResigns.result).toEqual({ winner: PURPLE, reason: 'resignation' });
    expect(blueResigns.endedAt).toBe(5);
    expect(resultSummary(blueResigns.result)).toBe('Purple wins by resignation');
    expect(resign(m, PURPLE).result).toEqual({ winner: BLUE, reason: 'resignation' });
    expect(m.result).toBeNull();

    expect(() => play(blueResigns, 'Su:A1', 'Su:A2')).toThrow(IllegalMoveError);
    expect(tryAction(blueResigns, { type: 'shield' }).ok).toBe(false);
    expect(agreeDraw(blueResigns)).toBe(blueResigns);
    expect(resign(blueResigns, PURPLE)).toBe(blueResigns);
  });
});

/* ------------------------------------------------------------------ */
/* Forced pass and stalemate                                           */
/* ------------------------------------------------------------------ */

describe('forced pass when a player has no legal action', () => {
  // Blue's only piece is a Warden on Sh:A1. Its single diagonal step, Sh:B2, holds a Purple Warden
  // protected by Purple's active shield; Blue's own shield is spent.
  const BOXED_IN = [piece(Warden, BLUE, 'Sh:A1'), piece(Warden, PURPLE, 'Sh:B2'), piece(Core, PURPLE, 'Su:H8')];
  const PURPLE_SHIELD = { owner: PURPLE as Player, center: sq('Sh:B2') };

  it('the only legal action is a pass, validated by validateAction', () => {
    let m = newMatch(BOXED_IN, { turn: BLUE, shieldAvailable: [false, false], activeShield: PURPLE_SHIELD });
    const pos = m.position;
    expect(m.result).toBeNull();
    expect(getLegalMoves(pos)).toEqual([PASS_MOVE]);
    expect(hasAnyAction(pos, BLUE)).toBe(false);
    expect(hasAnyAction(pos, PURPLE)).toBe(true);
    expect(validateAction(pos, { type: 'pass' })).toEqual({ legal: true, move: PASS_MOVE });
    expect(validateEncodedMove(pos, PASS_MOVE)).toEqual({ legal: true, move: PASS_MOVE });
    expectIllegal(validateMove(pos, sq('Sh:A1'), sq('Sh:B2')), /shield/i);
    expectIllegal(validateAction(pos, { type: 'shield' }), /already been used/i);

    const res = tryAction(m, { type: 'pass' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    m = res.match;
    expect(m.records[0]).toMatchObject({ kind: MoveKind.Pass, player: BLUE, pieceId: -1, notation: 'pass', captured: null });
    expect(m.position.turn).toBe(PURPLE);
    expect(m.position.halfmoveClock).toBe(1);
    // Blue completed its move (the pass), so Purple's shield has expired.
    expect(getActiveShield(m.position)).toBeNull();
    expect(m.result).toBeNull();
    // Purple has real moves and therefore may not pass.
    expectIllegal(validateAction(m.position, { type: 'pass' }), /only pass/i);
  });

  it('capturing the last enemy piece wins by elimination', () => {
    let m = newMatch(BOXED_IN, { turn: BLUE, shieldAvailable: [false, false], activeShield: PURPLE_SHIELD });
    m = playMove(m, PASS_MOVE);
    m = play(m, 'Sh:B2', 'Sh:A1'); // Purple captures Blue's last piece
    expect(m.position.liveCount[BLUE]).toBe(0);
    expect(m.result).toEqual({ winner: PURPLE, reason: 'elimination' });
    expect(resultSummary(m.result)).toBe('Purple wins by capturing every enemy piece');
  });

  it('with elimination switched off, a player with no pieces left keeps passing while the opponent plays on', () => {
    let m = newMatch(BOXED_IN, { turn: BLUE, shieldAvailable: [false, false], activeShield: PURPLE_SHIELD, rules: { elimination: false } });
    m = playMove(m, PASS_MOVE);
    m = play(m, 'Sh:B2', 'Sh:A1'); // Purple captures Blue's last piece
    expect(m.position.livePieces().filter((p) => p.owner === BLUE)).toEqual([]);
    expect(getLegalMoves(m.position)).toEqual([PASS_MOVE]);
    expect(m.result).toBeNull();
    m = playMove(m, PASS_MOVE);
    expect(m.position.turn).toBe(PURPLE);
    expect(m.result).toBeNull();
  });

  it('positions reached through forced passes count towards threefold repetition', () => {
    // Blue has no pieces and must pass every turn (elimination off); Purple shuffles its Tower.
    let m = newMatch([piece(Tower, PURPLE, 'Su:H8'), piece(Core, PURPLE, 'Su:A8')], { rules: { elimination: false } });
    const results = [];
    for (let cycle = 0; cycle < 2; cycle++) {
      m = playMove(m, PASS_MOVE);
      results.push(m.result);
      m = play(m, 'Su:H8', 'Su:H7');
      results.push(m.result);
      m = playMove(m, PASS_MOVE);
      results.push(m.result);
      m = play(m, 'Su:H7', 'Su:H8');
      results.push(m.result);
    }
    expect(results.slice(0, 7)).toEqual([null, null, null, null, null, null, null]);
    expect(results[7]).toEqual({ winner: null, reason: 'repetition' });
  });

  it('passing is illegal while any other action exists', () => {
    const m = createMatch({ now: 0 });
    expectIllegal(validateAction(m.position, { type: 'pass' }), /only pass when you have no other legal action/i);
    expect(isLegalMove(m.position, PASS_MOVE)).toBe(false);
    expectIllegal(validateEncodedMove(m.position, PASS_MOVE), /only pass/i);
    expect(() => playMove(m, PASS_MOVE)).toThrow(IllegalMoveError);
    expect(tryAction(m, { type: 'pass' }).ok).toBe(false);
  });

  it('an unused shield is a legal action, so a boxed-in Warden with its charge cannot pass', () => {
    const m = newMatch(BOXED_IN, { turn: BLUE, shieldAvailable: [true, false], activeShield: PURPLE_SHIELD });
    expect(getLegalMoves(m.position)).toEqual([shieldMove(sq('Sh:A1'))]);
    expectIllegal(validateAction(m.position, { type: 'pass' }), /only pass/i);
  });

  it('if neither player can act the game is drawn (stalemate)', () => {
    // 32 Blue Wardens fill every dark Shadow square: each diagonal step lands on a friendly piece.
    const pieces: PieceSetup[] = [];
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) if ((f + r) % 2 === 0) pieces.push({ type: Warden, owner: BLUE, square: makeSquare(SHADOW, f, r) });
    }
    expect(pieces).toHaveLength(32);
    const stuck = newMatch(pieces, { shieldAvailable: [false, false], rules: { elimination: false } });
    expect(getLegalMoves(stuck.position)).toEqual([PASS_MOVE]);
    expect(stuck.result).toEqual({ winner: null, reason: 'stalemate' });

    // With the shield charge still available Blue has an action (a shield activation), so play goes on...
    const live = newMatch(pieces, { shieldAvailable: [true, false], rules: { elimination: false } });
    expect(live.result).toBeNull();
    const liveMoves = getLegalMoves(live.position);
    expect(liveMoves.length).toBeGreaterThan(0);
    expect(liveMoves.every((x) => moveKind(x) === MoveKind.Shield)).toBe(true);
    expectIllegal(validateAction(live.position, { type: 'pass' }), /only pass/i);
    // ...until it is spent and nobody can act any more.
    expect(raiseShield(live).result).toEqual({ winner: null, reason: 'stalemate' });
  });
});

/* ------------------------------------------------------------------ */
/* findImmediateWin / findAllImmediateWins                             */
/* ------------------------------------------------------------------ */

describe('findImmediateWin / findAllImmediateWins', () => {
  it('returns NO_MOVE when two or more nodes are missing', () => {
    const pos = Position.initial();
    expect(findImmediateWin(pos, BLUE)).toBe(NO_MOVE);
    expect(findImmediateWin(pos, PURPLE)).toBe(NO_MOVE);
    const one = newPosition([piece(Guard, BLUE, 'Su:D4'), piece(Guard, BLUE, 'Su:E3'), piece(Core, PURPLE, 'Su:H8')]);
    expect(findImmediateWin(one, BLUE)).toBe(NO_MOVE);
    expect(findAllImmediateWins(one, BLUE)).toEqual([]);
  });

  it('returns NO_MOVE when every node is already held', () => {
    const pos = newPosition(
      [piece(Guard, BLUE, 'Su:D4'), piece(Guard, BLUE, 'Su:E4'), piece(Guard, BLUE, 'Sh:D4'), piece(Core, PURPLE, 'Su:H8')],
      { turn: PURPLE },
    );
    expect(findImmediateWin(pos, BLUE)).toBe(NO_MOVE);
  });

  it('lists every winning move, ignoring pieces whose move would vacate a node', () => {
    const pos = newPosition([
      piece(Shifter, BLUE, 'Su:D4'), // could shift to Shadow D4 but would vacate Surface D4
      piece(Guard, BLUE, 'Su:E4'),
      piece(Guard, BLUE, 'Sh:D3'),
      piece(Lancer, BLUE, 'Sh:C2'),
      piece(Warden, BLUE, 'Sh:C5'),
      piece(Tower, BLUE, 'Sh:D7'),
      piece(Core, PURPLE, 'Su:H8'),
    ]);
    const expected = sortedMoves([mv('Sh:D3', 'Sh:D4'), mv('Sh:C2', 'Sh:D4'), mv('Sh:C5', 'Sh:D4'), mv('Sh:D7', 'Sh:D4')]);
    expect(sortedMoves(findAllImmediateWins(pos, BLUE))).toEqual(expected);
    expect(expected).toContain(findImmediateWin(pos, BLUE));
    expect(bruteForceWins(pos, BLUE)).toEqual(expected);
    // The shift is legal - it just does not win.
    expect(isLegalMove(pos, encodeMove(sq('Su:D4'), sq('Sh:D4'), MoveKind.Shift))).toBe(true);
  });

  it('does not count a piece already standing on a node', () => {
    const pos = newPosition([
      piece(Shifter, BLUE, 'Su:D4'),
      piece(Guard, BLUE, 'Sh:D4'),
      piece(Core, BLUE, 'Su:A1'),
      piece(Core, PURPLE, 'Su:H8'),
    ]);
    expect(isLegalMove(pos, mv('Su:D4', 'Su:E4'))).toBe(true);
    expect(findImmediateWin(pos, BLUE)).toBe(NO_MOVE);
    expect(bruteForceWins(pos, BLUE)).toEqual([]);
  });

  it('respects Tower blocking', () => {
    const base = [piece(Guard, BLUE, 'Su:E4'), piece(Guard, BLUE, 'Sh:D4'), piece(Tower, BLUE, 'Su:A4'), piece(Core, PURPLE, 'Su:H8')];
    expect(findImmediateWin(newPosition(base), BLUE)).toBe(mv('Su:A4', 'Su:D4'));
    const blocked = newPosition([...base, piece(Guard, PURPLE, 'Su:B4')]);
    expect(findImmediateWin(blocked, BLUE)).toBe(NO_MOVE);
    expect(bruteForceWins(blocked, BLUE)).toEqual([]);
  });

  it("detects the opponent's threat even when it is not their turn", () => {
    const pos = newPosition(
      [
        piece(Guard, PURPLE, 'Su:D4'),
        piece(Guard, PURPLE, 'Su:E4'),
        piece(Lancer, PURPLE, 'Sh:C2'),
        piece(Core, BLUE, 'Su:A1'),
      ],
      { turn: BLUE },
    );
    expect(findImmediateWin(pos, PURPLE)).toBe(mv('Sh:C2', 'Sh:D4'));
    expect(findImmediateWin(pos, BLUE)).toBe(NO_MOVE);
  });

  it('agrees with brute force on 1500 random positions around the nodes', () => {
    const rand = lcg(31337);
    const randomType = (): PieceType => Math.floor(rand() * 6) as PieceType;
    const mismatches: string[] = [];
    let positionsWithWin = 0;

    for (let trial = 0; trial < 1500; trial++) {
      const pieces: PieceSetup[] = [];
      const used = new Set<number>();
      const add = (type: PieceType, owner: Player, square: number) => {
        if (used.has(square)) return;
        used.add(square);
        pieces.push({ type, owner, square });
      };
      const turn: Player = rand() < 0.5 ? BLUE : PURPLE;
      const other = (turn ^ 1) as Player;
      const holder: Player = rand() < 0.7 ? turn : other;
      const nodes = [...OFFICIAL_OBJECTIVES];
      for (let i = nodes.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [nodes[i], nodes[j]] = [nodes[j], nodes[i]];
      }
      const held = rand() < 0.85 ? 2 : 1;
      for (let i = 0; i < held; i++) add(randomType(), holder, nodes[i]);
      for (let i = held; i < 3; i++) if (rand() < 0.35) add(randomType(), (holder ^ 1) as Player, nodes[i]);
      const extras = 4 + Math.floor(rand() * 12);
      for (let k = 0; k < extras; k++) {
        const dim = (rand() < 0.5 ? 0 : 1) as Dimension;
        add(randomType(), rand() < 0.5 ? BLUE : PURPLE, makeSquare(dim, 1 + Math.floor(rand() * 6), 1 + Math.floor(rand() * 5)));
      }
      const otherWarden = pieces.find((p) => p.owner === other && p.type === Warden);
      const activeShield = otherWarden && rand() < 0.6 ? { owner: other, center: otherWarden.square } : null;
      const pos = Position.fromSetup({ pieces, turn, shieldAvailable: [rand() < 0.5, rand() < 0.5], activeShield });
      if (hasWon(pos, BLUE) || hasWon(pos, PURPLE)) continue;

      for (const player of [turn, other]) {
        const brute = bruteForceWins(pos, player);
        const all = sortedMoves(findAllImmediateWins(pos, player));
        const first = findImmediateWin(pos, player);
        if (brute.length > 0) positionsWithWin++;
        const firstOk = first === NO_MOVE ? brute.length === 0 : brute.includes(first);
        if (!firstOk || all.join() !== brute.join()) {
          mismatches.push(
            `trial ${trial} player ${player} turn ${turn}: brute [${brute.join()}] all [${all.join()}] first ${first} ` +
              JSON.stringify({ pieces, activeShield }),
          );
        }
      }
    }
    expect(mismatches.slice(0, 5)).toEqual([]);
    expect(positionsWithWin).toBeGreaterThan(100); // the sample really exercises winning positions
  });
});

/* ------------------------------------------------------------------ */
/* canStillWin                                                         */
/* ------------------------------------------------------------------ */

describe('canStillWin', () => {
  // These cases test the node-matching part alone (elimination off); elimination is covered below.
  const withPurpleCore = (...pieces: PieceSetup[]) => newPosition([...pieces, piece(Core, PURPLE, 'Su:H8')], { rules: { elimination: false } });

  it('is true for both players in the official start', () => {
    const pos = Position.initial();
    expect(canStillWin(pos, BLUE)).toBe(true);
    expect(canStillWin(pos, PURPLE)).toBe(true);
  });

  const CASES: { name: string; pieces: PieceSetup[]; expected: boolean }[] = [
    {
      name: 'two Surface pieces and one Shadow piece',
      pieces: [piece(Core, BLUE, 'Su:A1'), piece(Guard, BLUE, 'Su:B1'), piece(Lancer, BLUE, 'Sh:A1')],
      expected: true,
    },
    { name: 'only two pieces', pieces: [piece(Core, BLUE, 'Su:A1'), piece(Guard, BLUE, 'Su:B1')], expected: false },
    {
      name: 'three Surface pieces and no Shifter',
      pieces: [piece(Core, BLUE, 'Su:A1'), piece(Guard, BLUE, 'Su:B1'), piece(Tower, BLUE, 'Su:C1')],
      expected: false,
    },
    {
      name: 'four Shadow pieces and no Shifter',
      pieces: [piece(Guard, BLUE, 'Sh:A1'), piece(Guard, BLUE, 'Sh:B1'), piece(Lancer, BLUE, 'Sh:C1'), piece(Tower, BLUE, 'Sh:D1')],
      expected: false,
    },
    {
      name: 'two Surface pieces and a Surface Shifter',
      pieces: [piece(Core, BLUE, 'Su:A1'), piece(Guard, BLUE, 'Su:B1'), piece(Shifter, BLUE, 'Su:C1')],
      expected: true,
    },
    {
      name: 'one Shadow piece and two Shifters',
      pieces: [piece(Guard, BLUE, 'Sh:A1'), piece(Shifter, BLUE, 'Sh:B1'), piece(Shifter, BLUE, 'Su:C1')],
      expected: true,
    },
    {
      name: "Shadow Warden off Shadow D4's colour",
      pieces: [piece(Core, BLUE, 'Su:A1'), piece(Shifter, BLUE, 'Su:B1'), piece(Warden, BLUE, 'Sh:A2')],
      expected: false,
    },
    {
      name: "Shadow Warden on Shadow D4's colour",
      pieces: [piece(Core, BLUE, 'Su:A1'), piece(Shifter, BLUE, 'Su:B1'), piece(Warden, BLUE, 'Sh:B2')],
      expected: true,
    },
  ];

  it.each(CASES)('$name -> $expected', ({ pieces, expected }) => {
    expect(canStillWin(withPurpleCore(...pieces), BLUE)).toBe(expected);
  });

  it('with elimination on, a side that can still reach every enemy piece can still win', () => {
    const pos = newPosition([piece(Core, BLUE, 'Su:A1'), piece(Guard, BLUE, 'Su:B1'), piece(Core, PURPLE, 'Su:H8')]);
    expect(canStillWin(pos, BLUE)).toBe(true);
    // ...but not when the enemy's pieces sit on a board it can never reach (no piece there, no Shifter).
    const split = newPosition([piece(Core, BLUE, 'Su:A1'), piece(Guard, BLUE, 'Su:B1'), piece(Core, PURPLE, 'Sh:H8')]);
    expect(canStillWin(split, BLUE)).toBe(false);
  });

  it('a lone Core cannot win', () => {
    const pos = withPurpleCore(piece(Core, BLUE, 'Su:A1'), piece(Guard, BLUE, 'Su:B1'), piece(Lancer, BLUE, 'Sh:A1'));
    expect(canStillWin(pos, PURPLE)).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/* undoMoves                                                           */
/* ------------------------------------------------------------------ */

describe('undoMoves', () => {
  it('restores the exact earlier state, including shield charges, captures and the counter', () => {
    let m = createMatch({ now: 0 });
    const snaps = [snapshot(m.position)];
    const script: (() => MatchState)[] = [
      () => raiseShield(m), // 1. Blue shield
      () => play(m, 'Su:A7', 'Su:B5'), // 2. Purple Lancer
      () => play(m, 'Su:H2', 'Su:G4'), // 3. Blue Lancer
      () => play(m, 'Su:B5', 'Su:A3'), // 4. Purple Lancer into the Tower's file
      () => play(m, 'Su:A1', 'Su:A3'), // 5. Blue Tower captures
      () => raiseShield(m), // 6. Purple shield
      () => play(m, 'Su:G4', 'Su:E5'), // 7. Blue
      () => play(m, 'Su:H8', 'Su:H7'), // 8. Purple
    ];
    for (const step of script) {
      m = step();
      snaps.push(snapshot(m.position));
    }
    expect(m.records[4].captured).toMatchObject({ type: Lancer, owner: PURPLE });
    const n = m.records.length;
    for (let k = 0; k <= n; k++) {
      const u = undoMoves(m, k);
      expect(u.records, `undo ${k}`).toHaveLength(n - k);
      expect(snapshot(u.position), `undo ${k}`).toEqual(snaps[n - k]);
      expect(u.result).toBeNull();
    }
    // Clamping.
    expect(snapshot(undoMoves(m, 1000).position)).toEqual(snaps[0]);
    expect(undoMoves(m, -3).records).toHaveLength(n);
    // The input match is not modified.
    expect(snapshot(m.position)).toEqual(snaps[n]);
  });

  it('matches the replayed history on a random game', () => {
    const rand = lcg(99);
    let m = createMatch({ now: 0 });
    const snaps = [snapshot(m.position)];
    for (let i = 0; i < 80 && !m.result; i++) {
      const moves = getLegalMoves(m.position);
      m = playMove(m, moves[Math.floor(rand() * moves.length)]);
      snaps.push(snapshot(m.position));
    }
    const n = m.records.length;
    for (const k of [1, 2, 3, 7, 20, n]) {
      if (k > n) continue;
      expect(snapshot(undoMoves(m, k).position), `undo ${k}`).toEqual(snaps[n - k]);
    }
  });

  it('undoing a winning move clears the result and lets play continue differently', () => {
    const start = newMatch([
      piece(Guard, BLUE, 'Su:D4'),
      piece(Core, BLUE, 'Su:E4'),
      piece(Guard, BLUE, 'Sh:D3'),
      piece(Core, PURPLE, 'Su:H8'),
      piece(Guard, PURPLE, 'Sh:H1'),
    ]);
    const won = play(start, 'Sh:D3', 'Sh:D4');
    expect(won.result).toEqual({ winner: BLUE, reason: 'objectives' });

    const back = undoMoves(won, 1, 42);
    expect(back.result).toBeNull();
    expect(back.endedAt).toBeNull();
    expect(back.records).toHaveLength(0);
    expect(snapshot(back.position)).toEqual(snapshot(start.position));
    const other = play(back, 'Sh:D3', 'Sh:C3');
    expect(other.result).toBeNull();
    expect(won.result).toEqual({ winner: BLUE, reason: 'objectives' }); // original untouched
  });

  it('undoing the repeating move clears a repetition draw', () => {
    let m = createMatch({ now: 0 });
    for (let i = 0; i < 2; i++) {
      m = play(m, 'Su:A1', 'Su:A2');
      m = play(m, 'Su:H8', 'Su:H7');
      m = play(m, 'Su:A2', 'Su:A1');
      m = play(m, 'Su:H7', 'Su:H8');
    }
    expect(m.result).toEqual({ winner: null, reason: 'repetition' });
    const back = undoMoves(m, 1);
    expect(back.result).toBeNull();
    expect(back.position.repetitionCount()).toBe(2);
    // Taking back and replaying the same move draws again.
    expect(play(back, 'Su:H7', 'Su:H8').result).toEqual({ winner: null, reason: 'repetition' });
  });
});
