/**
 * AI tests (src/engine/ai.ts).
 *
 * Every search here uses a node budget with timeLimitMs 0 (reproducible and fast)
 * unless the test is specifically about the wall-clock limit.
 *
 * Tactical positions are hand-built with Position.fromSetup. Each test first
 * checks its own premise by brute force (e.g. "the shield is the ONLY move that
 * stops the immediate loss") so a failure points at the AI, not at the fixture.
 */
import { describe, expect, it } from 'vitest';
import { MoveKind, PieceType, type Difficulty, type Player, type ResultReason, type RulesConfig } from '../types/game';
import { parseSquare } from '../engine/board';
import { NO_MOVE, PASS_MOVE, moveKind, moveTo, shieldMove } from '../engine/moves';
import { Position, type PieceSetup, type PositionSetup } from '../engine/gameState';
import { getLegalMoves, isLegalMove, moveFor } from '../engine/moveGeneration';
import {
  canStillWin,
  controlledCount,
  findAllImmediateWins,
  findImmediateWin,
  getTerminalResult,
  hasWon,
} from '../engine/victory';
import { validateEncodedMove } from '../engine/validation';
import { getActiveShield, isProtectedFrom } from '../engine/abilities';
import { createMatch, playMove, type MatchState } from '../engine/game';
import {
  DIFFICULTY_PRESETS,
  SearchEngine,
  WIN_THRESHOLD,
  assessDrawOffer,
  chooseMove,
  createRng,
  getAIConfig,
  pliesToResult,
  type AIConfig,
  type SearchProgress,
  type SearchResult,
} from '../engine/ai';
import { aggregateResults, balanceReport, runSimulatedMatch, simAIConfig } from '../engine/simulation';

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const BLUE: Player = 0;
const PURPLE: Player = 1;
const { Core, Guard, Tower, Lancer, Shifter, Warden } = PieceType;
const DIFFICULTIES: readonly Difficulty[] = ['easy', 'medium', 'hard'];
/** Node budgets: enough for each preset's normal depth, small enough to keep every test fast. */
const NODES: Record<Difficulty, number> = { easy: 20_000, medium: 40_000, hard: 60_000 };
/** Smaller budget for bulk tests that run hundreds of searches (legality / defence / determinism). */
const bulkNodes = (d: Difficulty): number => Math.min(NODES[d], 25_000);

function sq(text: string): number {
  const s = parseSquare(text);
  if (s < 0) throw new Error(`Bad square in test fixture: ${text}`);
  return s;
}
function pc(type: PieceType, owner: Player, square: string): PieceSetup {
  return { type, owner, square: sq(square) };
}
function other(p: Player): Player {
  return (p ^ 1) as Player;
}
function mv(from: string, to: string): number {
  return moveFor(sq(from), sq(to));
}

function fastConfig(d: Difficulty, overrides: Partial<AIConfig> = {}): AIConfig {
  return getAIConfig(d, { timeLimitMs: 0, nodeLimit: NODES[d], ...overrides });
}
/** Search with a fresh engine so results never depend on earlier tests. */
function think(pos: Position, d: Difficulty, overrides: Partial<AIConfig> = {}): SearchResult {
  return new SearchEngine(16).search(pos, fastConfig(d, overrides));
}
function after(pos: Position, m: number): Position {
  const c = pos.clone();
  c.makeMove(m);
  return c;
}
/** Legal moves after which the opponent cannot complete every node at once (or the game is already over). */
function nonLosingMoves(pos: Position): number[] {
  const them = other(pos.turn);
  return getLegalMoves(pos).filter((m) => {
    const next = after(pos, m);
    return getTerminalResult(next) !== null || findImmediateWin(next, them) === NO_MOVE;
  });
}
/** True if the side to move can capture `victim`'s Core right now. */
function canCaptureCore(pos: Position, victim: Player): boolean {
  const id = pos.findPiece(victim, PieceType.Core);
  if (id < 0) return false;
  const coreSq = pos.pSq[id];
  return getLegalMoves(pos).some((m) => moveKind(m) === MoveKind.Normal && moveTo(m) === coreSq);
}
/** Swap the colours of every piece, the side to move, shield charges and any active shield. */
function swapColours(setup: PositionSetup): PositionSetup {
  return {
    ...setup,
    pieces: setup.pieces.map((p) => ({ ...p, owner: other(p.owner) })),
    turn: other(setup.turn ?? BLUE),
    shieldAvailable: setup.shieldAvailable ? [setup.shieldAvailable[1], setup.shieldAvailable[0]] : undefined,
    activeShield: setup.activeShield ? { ...setup.activeShield, owner: other(setup.activeShield.owner) } : null,
  };
}
/** Both colour orientations of a fixture (the rules are colour-symmetric apart from who starts). */
function bothColours(setup: PositionSetup): { label: string; setup: PositionSetup }[] {
  return [
    { label: 'AI = Blue', setup },
    { label: 'AI = Purple', setup: swapColours(setup) },
  ];
}
function snapshot(pos: Position) {
  return {
    hash: [pos.hashLo, pos.hashHi],
    ply: pos.ply,
    turn: pos.turn,
    halfmoveClock: pos.halfmoveClock,
    shield: [pos.shieldOwner, pos.shieldCenter, pos.shieldAvail[0], pos.shieldAvail[1]],
    irreversiblePly: pos.irreversiblePly,
    board: Array.from(pos.board),
    pSq: Array.from(pos.pSq),
    history: [...pos.histLo],
    moves: pos.moveList(),
  };
}
function expectLegalLine(pos: Position, line: number[], context: string): void {
  const p = pos.clone();
  for (const m of line) {
    expect(isLegalMove(p, m), `${context}: PV move ${m} must be legal`).toBe(true);
    p.makeMove(m);
  }
}

/** Random playout from the official start, stepping back if the game ended. */
function randomPlayout(seed: number, plies: number, rules?: Partial<RulesConfig>): Position {
  const rng = createRng(seed);
  const pos = Position.initial(rules);
  for (let i = 0; i < plies && getTerminalResult(pos) === null; i++) {
    const moves = getLegalMoves(pos);
    pos.makeMove(moves[Math.floor(rng() * moves.length)]);
  }
  while (getTerminalResult(pos) !== null && pos.ply > 0) pos.unmakeMove();
  return pos;
}
/** Random playout that stops right after a shield activation (so a shield is active), or null. */
function playoutUntilShield(seed: number): Position | null {
  const rng = createRng(seed);
  const pos = Position.initial();
  for (let i = 0; i < 300 && getTerminalResult(pos) === null; i++) {
    const moves = getLegalMoves(pos);
    pos.makeMove(moves[Math.floor(rng() * moves.length)]);
    if (pos.shieldOwner >= 0 && getTerminalResult(pos) === null) return pos;
  }
  return null;
}

let cachedRandomPositions: Position[] | null = null;
/** A varied, reproducible set of non-terminal positions (openings, middlegames, active shields, Purple-first). */
function randomPositions(): Position[] {
  if (cachedRandomPositions) return cachedRandomPositions;
  const out: Position[] = [];
  [0, 1, 4, 9, 16, 25, 36, 50, 70, 95, 130, 170].forEach((len, i) => out.push(randomPlayout(1000 + i, len)));
  let withShield = 0;
  for (let seed = 1; withShield < 4 && seed < 300; seed++) {
    const p = playoutUntilShield(seed);
    if (p) {
      out.push(p);
      withShield++;
    }
  }
  out.push(randomPlayout(77, 0, { firstPlayer: PURPLE }), randomPlayout(78, 21, { firstPlayer: PURPLE }));
  cachedRandomPositions = out;
  return out;
}

/** Moves after which every opponent reply leaves us an immediate win (a forced win in 3 plies). */
function forcedWinsIn3(pos: Position): number[] {
  const us = pos.turn;
  const them = other(us);
  return getLegalMoves(pos).filter((m) => {
    const a = after(pos, m);
    if (getTerminalResult(a) !== null || findImmediateWin(a, them) !== NO_MOVE) return false;
    return getLegalMoves(a).every((r) => {
      const b = after(a, r);
      return getTerminalResult(b) === null && findImmediateWin(b, us) !== NO_MOVE;
    });
  });
}

interface RushSamples {
  /** Opponent threatens an immediate win; at least one defence exists and some moves lose. */
  threatened: Position[];
  /** Side to move can complete every node right now. */
  winning: Position[];
  /** No immediate win, but a forced win in 3 plies exists (with the brute-force winning moves). */
  forced: { pos: Position; wins: number[] }[];
  /** Side to move holds a node but has neither an immediate nor a 3-ply forced win. */
  quiet: Position[];
}
let cachedRush: RushSamples | null = null;
/**
 * Objective-race positions from seeded random playouts biased towards moving onto
 * objective nodes (and never ending the game), so node threats arise naturally.
 */
function objectiveRushSamples(): RushSamples {
  if (cachedRush) return cachedRush;
  const s: RushSamples = { threatened: [], winning: [], forced: [], quiet: [] };
  const want = { threatened: 30, winning: 15, forced: 15, quiet: 15 };
  const done = () =>
    s.threatened.length >= want.threatened &&
    s.winning.length >= want.winning &&
    s.forced.length >= want.forced &&
    s.quiet.length >= want.quiet;
  for (let seed = 1; seed <= 200 && !done(); seed++) {
    const rng = createRng(seed * 7 + 3);
    const pos = Position.initial();
    for (let i = 0; i < 120 && getTerminalResult(pos) === null; i++) {
      const us = pos.turn;
      if (findImmediateWin(pos, us) !== NO_MOVE) {
        if (s.winning.length < want.winning) s.winning.push(pos.clone());
      } else if (findImmediateWin(pos, other(us)) !== NO_MOVE) {
        if (s.threatened.length < want.threatened) {
          const safe = nonLosingMoves(pos).length;
          if (safe > 0 && safe < getLegalMoves(pos).length) s.threatened.push(pos.clone());
        }
      } else if (controlledCount(pos, us) >= 1 && (s.forced.length < want.forced || s.quiet.length < want.quiet)) {
        const wins = forcedWinsIn3(pos);
        if (wins.length > 0) {
          if (s.forced.length < want.forced) s.forced.push({ pos: pos.clone(), wins });
        } else if (s.quiet.length < want.quiet && i % 3 === 0) {
          s.quiet.push(pos.clone());
        }
      }
      const playable = getLegalMoves(pos).filter((m) => {
        pos.makeMove(m);
        const over = getTerminalResult(pos) !== null;
        pos.unmakeMove();
        return !over;
      });
      if (playable.length === 0) break;
      const toNode = playable.filter((m) => pos.objMask[moveTo(m)] === 1);
      const pool = toNode.length > 0 && rng() < 0.6 ? toNode : playable;
      pos.makeMove(pool[Math.floor(rng() * pool.length)]);
    }
  }
  cachedRush = s;
  return s;
}

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

interface WinCase {
  name: string;
  setup: PositionSetup;
  win: number;
}

/** The side to move (Blue) can complete all three nodes in one move. */
const WIN_CASES: WinCase[] = [
  {
    name: 'normal move onto the last node (Guard Sh:D3 -> Sh:D4)',
    setup: {
      turn: BLUE,
      pieces: [
        pc(Guard, BLUE, 'Su:D4'),
        pc(Guard, BLUE, 'Su:E4'),
        pc(Guard, BLUE, 'Sh:D3'),
        pc(Core, BLUE, 'Su:A1'),
        pc(Warden, BLUE, 'Sh:H1'),
        pc(Core, PURPLE, 'Su:H8'),
        pc(Guard, PURPLE, 'Sh:A8'),
        pc(Lancer, PURPLE, 'Sh:H7'),
      ],
    },
    win: mv('Sh:D3', 'Sh:D4'),
  },
  {
    name: 'capture of the enemy occupant of the last node (Lancer Su:F2 x Su:E4)',
    setup: {
      turn: BLUE,
      pieces: [
        pc(Guard, BLUE, 'Su:D4'),
        pc(Guard, BLUE, 'Sh:D4'),
        pc(Lancer, BLUE, 'Su:F2'),
        pc(Core, BLUE, 'Su:A1'),
        pc(Guard, PURPLE, 'Su:E4'),
        pc(Core, PURPLE, 'Su:H8'),
        pc(Lancer, PURPLE, 'Sh:H7'),
      ],
    },
    win: mv('Su:F2', 'Su:E4'),
  },
  {
    name: 'Shifter dimension shift onto the last node (Sh:E4 > Su:E4)',
    setup: {
      turn: BLUE,
      pieces: [
        pc(Guard, BLUE, 'Su:D4'),
        pc(Guard, BLUE, 'Sh:D4'),
        pc(Shifter, BLUE, 'Sh:E4'),
        pc(Core, BLUE, 'Su:A1'),
        pc(Core, PURPLE, 'Su:H8'),
        pc(Guard, PURPLE, 'Su:E6'),
        pc(Lancer, PURPLE, 'Sh:H7'),
      ],
    },
    win: mv('Sh:E4', 'Su:E4'),
  },
];

interface ThreatCase {
  name: string;
  /** The AI (Blue in this orientation) is to move; the opponent threatens to complete every node next move. */
  setup: PositionSetup;
  /** The unique move that stops the immediate loss, or null when several exist. */
  defence: number | null;
}

const THREAT_CASES: ThreatCase[] = [
  {
    name: 'capture the attacker (Lancer Sh:C3 x Guard Sh:D5)',
    setup: {
      turn: BLUE,
      pieces: [
        pc(Guard, PURPLE, 'Su:D4'),
        pc(Guard, PURPLE, 'Su:E4'),
        pc(Guard, PURPLE, 'Sh:D5'),
        pc(Core, PURPLE, 'Su:H8'),
        pc(Lancer, BLUE, 'Sh:C3'),
        pc(Core, BLUE, 'Su:A1'),
        pc(Guard, BLUE, 'Sh:H1'),
      ],
    },
    defence: mv('Sh:C3', 'Sh:D5'),
  },
  {
    name: 'block the node a Shifter wants to shift into (Guard Su:E3 -> Su:E4)',
    setup: {
      turn: BLUE,
      pieces: [
        pc(Guard, PURPLE, 'Su:D4'),
        pc(Guard, PURPLE, 'Sh:D4'),
        pc(Shifter, PURPLE, 'Sh:E4'),
        pc(Core, PURPLE, 'Su:H8'),
        pc(Guard, BLUE, 'Su:E3'),
        pc(Core, BLUE, 'Su:A1'),
        pc(Warden, BLUE, 'Sh:H1'),
      ],
    },
    defence: mv('Su:E3', 'Su:E4'),
  },
  {
    name: 'capture an occupant of a held node (Tower Su:E1 x Su:E4)',
    setup: {
      turn: BLUE,
      pieces: [
        pc(Guard, PURPLE, 'Su:D4'),
        pc(Guard, PURPLE, 'Su:E4'),
        pc(Tower, PURPLE, 'Sh:D7'),
        pc(Core, PURPLE, 'Su:H8'),
        pc(Tower, BLUE, 'Su:E1'),
        pc(Core, BLUE, 'Su:A1'),
        pc(Warden, BLUE, 'Sh:A1'),
      ],
    },
    defence: mv('Su:E1', 'Su:E4'),
  },
  {
    name: "block a Tower's path to the node (Guard Sh:C5 -> Sh:D5)",
    setup: {
      turn: BLUE,
      pieces: [
        pc(Guard, PURPLE, 'Su:D4'),
        pc(Guard, PURPLE, 'Su:E4'),
        pc(Tower, PURPLE, 'Sh:D7'),
        pc(Core, PURPLE, 'Su:H8'),
        pc(Guard, BLUE, 'Sh:C5'),
        pc(Core, BLUE, 'Su:A1'),
        pc(Warden, BLUE, 'Sh:H2'),
      ],
    },
    defence: mv('Sh:C5', 'Sh:D5'),
  },
  {
    name: "Shifter dimension shift into a Tower's path (Su:D6 > Sh:D6)",
    setup: {
      turn: BLUE,
      pieces: [
        pc(Guard, PURPLE, 'Su:D4'),
        pc(Guard, PURPLE, 'Su:E4'),
        pc(Tower, PURPLE, 'Sh:D7'),
        pc(Core, PURPLE, 'Su:H8'),
        pc(Shifter, BLUE, 'Su:D6'),
        pc(Core, BLUE, 'Su:A1'),
        pc(Warden, BLUE, 'Sh:H2'),
      ],
    },
    defence: mv('Su:D6', 'Sh:D6'),
  },
  {
    name: "opponent's active shield protects its node occupants, so capture the attacker instead",
    setup: {
      turn: BLUE,
      shieldAvailable: [true, false],
      activeShield: { owner: PURPLE, center: sq('Su:E5') },
      pieces: [
        pc(Warden, PURPLE, 'Su:E5'),
        pc(Guard, PURPLE, 'Su:D4'),
        pc(Guard, PURPLE, 'Su:E4'),
        pc(Guard, PURPLE, 'Sh:D5'),
        pc(Core, PURPLE, 'Su:H8'),
        pc(Tower, BLUE, 'Su:E1'),
        pc(Lancer, BLUE, 'Sh:C3'),
        pc(Core, BLUE, 'Su:A1'),
      ],
    },
    defence: mv('Sh:C3', 'Sh:D5'),
  },
  {
    name: 'Shadow Warden cannot shield a Surface node, so capture an occupant instead',
    setup: {
      turn: BLUE,
      pieces: [
        pc(Guard, PURPLE, 'Su:E4'),
        pc(Guard, PURPLE, 'Sh:D4'),
        pc(Lancer, PURPLE, 'Su:F5'),
        pc(Lancer, PURPLE, 'Su:B5'),
        pc(Core, PURPLE, 'Su:H8'),
        pc(Guard, BLUE, 'Su:D4'),
        pc(Warden, BLUE, 'Sh:C3'),
        pc(Core, BLUE, 'Su:A1'),
      ],
    },
    defence: null, // Guard Su:D4 x Su:E4 or Warden Sh:C3 x Sh:D4 - never the shield.
  },
];

/**
 * Shield is the only defence: the opponent holds both Surface nodes and two Lancers
 * attack the AI's Guard on Shadow D4; the AI's Warden stands diagonally next to it.
 */
const SHIELD_ONLY: PositionSetup = {
  turn: BLUE,
  pieces: [
    pc(Guard, PURPLE, 'Su:D4'),
    pc(Guard, PURPLE, 'Su:E4'),
    pc(Lancer, PURPLE, 'Sh:F5'),
    pc(Lancer, PURPLE, 'Sh:B5'),
    pc(Core, PURPLE, 'Su:H8'),
    pc(Guard, BLUE, 'Sh:D4'),
    pc(Warden, BLUE, 'Sh:C3'),
    pc(Core, BLUE, 'Su:A1'),
  ],
};
/** Same idea, but the Warden itself occupies Shadow D4 and must shield itself. */
const SHIELD_SELF: PositionSetup = {
  turn: BLUE,
  pieces: [
    pc(Guard, PURPLE, 'Su:D4'),
    pc(Guard, PURPLE, 'Su:E4'),
    pc(Lancer, PURPLE, 'Sh:F5'),
    pc(Lancer, PURPLE, 'Sh:B5'),
    pc(Core, PURPLE, 'Su:H8'),
    pc(Warden, BLUE, 'Sh:D4'),
    pc(Core, BLUE, 'Su:A1'),
  ],
};

/**
 * Double threat: Blue holds both Surface nodes. Lancer Sh:D2 blocks Blue's Tower on
 * Sh:D1. Lancer D2-B3 or D2-F3 attacks Shadow D4 AND unmasks the Tower; Purple's
 * Guard on Sh:C2 can stop one threat (block at D2) but never both.
 */
const DOUBLE_THREAT: PositionSetup = {
  turn: BLUE,
  pieces: [
    pc(Guard, BLUE, 'Su:D4'),
    pc(Guard, BLUE, 'Su:E4'),
    pc(Tower, BLUE, 'Sh:D1'),
    pc(Lancer, BLUE, 'Sh:D2'),
    pc(Core, BLUE, 'Su:A1'),
    pc(Core, PURPLE, 'Su:H8'),
    pc(Guard, PURPLE, 'Sh:C2'),
    pc(Lancer, PURPLE, 'Su:A8'),
  ],
};

/* ------------------------------------------------------------------ */
/* Configuration                                                       */
/* ------------------------------------------------------------------ */

describe('AI configuration', () => {
  it('difficulty presets match the documented search profiles', () => {
    const { easy, medium, hard } = DIFFICULTY_PRESETS;
    expect(easy.maxDepth).toBeGreaterThanOrEqual(1);
    expect(easy.maxDepth).toBeLessThanOrEqual(2);
    expect(easy.blunderChance).toBeGreaterThan(0);
    expect(easy.multiPV).toBe(true); // required for blunders
    expect([3, 4]).toContain(medium.maxDepth);
    expect(medium.blunderChance).toBe(0);
    expect(hard.maxDepth).toBeGreaterThan(medium.maxDepth);
    expect(hard.useTT).toBe(true);
    expect(hard.blunderChance).toBe(0);
    expect(hard.evalNoise).toBe(0);
  });

  it('getAIConfig applies overrides without touching the frozen presets', () => {
    const cfg = getAIConfig('easy', { seed: 4321, nodeLimit: 77, timeLimitMs: 0 });
    expect(cfg.seed).toBe(4321);
    expect(cfg.nodeLimit).toBe(77);
    expect(cfg.timeLimitMs).toBe(0);
    expect(cfg.maxDepth).toBe(DIFFICULTY_PRESETS.easy.maxDepth);
    expect(DIFFICULTY_PRESETS.easy.seed).not.toBe(4321);
    expect(DIFFICULTY_PRESETS.easy.nodeLimit).not.toBe(77);
    expect(Object.isFrozen(DIFFICULTY_PRESETS.easy)).toBe(true);
    expect(Object.isFrozen(DIFFICULTY_PRESETS.hard)).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* Legality                                                            */
/* ------------------------------------------------------------------ */

describe('AI move legality', () => {
  it('returns a legal, validated move for every difficulty in many random positions, without mutating them', () => {
    const positions = randomPositions();
    expect(positions.length).toBeGreaterThanOrEqual(16);
    expect(positions.filter((p) => p.shieldOwner >= 0).length).toBeGreaterThanOrEqual(2);
    expect(positions.some((p) => p.turn === PURPLE)).toBe(true);

    for (const [i, pos] of positions.entries()) {
      expect(getTerminalResult(pos)).toBeNull();
      const legal = getLegalMoves(pos);
      for (const d of DIFFICULTIES) {
        const ctx = `position #${i} (ply ${pos.ply}, ${pos.turn === BLUE ? 'Blue' : 'Purple'} to move), ${d}`;
        const before = snapshot(pos);
        const res = think(pos, d, { seed: i + 1, nodeLimit: bulkNodes(d) });
        expect(legal, ctx).toContain(res.move);
        expect(validateEncodedMove(pos, res.move), ctx).toEqual({ legal: true, move: res.move });
        // The caller's position is untouched (the engine searches its own clone).
        expect(snapshot(pos), ctx).toEqual(before);
        expect(pos.computeHash(), ctx).toEqual([pos.hashLo, pos.hashHi]);
        // Reported line and root list are consistent with the chosen move.
        expect(res.pv[0], ctx).toBe(res.move);
        expectLegalLine(pos, res.pv, ctx);
        expect(res.rootMoves.map((r) => r.move), ctx).toContain(res.move);
        for (const r of res.rootMoves) expect(legal, ctx).toContain(r.move);
      }
    }
  });

  it('plays a whole AI-vs-AI game through the validating match layer (shared engine, chooseMove)', () => {
    let match = createMatch({ now: 0 });
    const sides: Difficulty[] = ['hard', 'easy'];
    for (let i = 0; i < 40 && !match.result; i++) {
      const pos = match.position;
      const d = sides[pos.turn];
      const res = chooseMove(pos, d, { timeLimitMs: 0, nodeLimit: 8_000, seed: i + 1 });
      expect(isLegalMove(pos, res.move), `ply ${i} (${d})`).toBe(true);
      match = playMove(match, res.move, { now: i + 1 }); // throws IllegalMoveError on an illegal move
    }
    expect(match.records.length).toBeGreaterThan(0);
  });

  it('passes when a forced pass is the only legal action', () => {
    // Blue's lone Core on Su:A1 is boxed in by Purple pieces inside Purple's active shield.
    const pos = Position.fromSetup({
      turn: BLUE,
      shieldAvailable: [false, false],
      activeShield: { owner: PURPLE, center: sq('Su:B2') },
      pieces: [
        pc(Core, BLUE, 'Su:A1'),
        pc(Warden, PURPLE, 'Su:B2'),
        pc(Guard, PURPLE, 'Su:A2'),
        pc(Guard, PURPLE, 'Su:B1'),
        pc(Core, PURPLE, 'Su:H8'),
      ],
    });
    expect(getLegalMoves(pos)).toEqual([PASS_MOVE]);
    for (const d of DIFFICULTIES) {
      const res = think(pos, d);
      expect(res.move).toBe(PASS_MOVE);
      expect(res.reason).toBe('only-move');
      expect(validateEncodedMove(pos, res.move).legal).toBe(true);
    }
  });

  it('plays the only legal move when there is exactly one', () => {
    // Blue's lone Core on Su:A1: A2 and B2 hold shield-protected Purple pieces, so B1 is the only move.
    const pos = Position.fromSetup({
      turn: BLUE,
      shieldAvailable: [false, false],
      activeShield: { owner: PURPLE, center: sq('Su:B2') },
      pieces: [
        pc(Core, BLUE, 'Su:A1'),
        pc(Warden, PURPLE, 'Su:B2'),
        pc(Guard, PURPLE, 'Su:A2'),
        pc(Core, PURPLE, 'Su:H8'),
      ],
    });
    expect(getLegalMoves(pos)).toEqual([mv('Su:A1', 'Su:B1')]);
    for (const d of DIFFICULTIES) {
      const res = think(pos, d);
      expect(res.move).toBe(mv('Su:A1', 'Su:B1'));
      expect(res.reason).toBe('only-move');
    }
  });
});

/* ------------------------------------------------------------------ */
/* Immediate wins                                                      */
/* ------------------------------------------------------------------ */

describe('AI recognises immediate wins', () => {
  for (const wc of WIN_CASES) {
    for (const { label, setup } of bothColours(wc.setup)) {
      it(`${wc.name} - ${label}`, () => {
        const pos = Position.fromSetup(setup);
        const us = pos.turn;
        // Premise: exactly one winning move, and it is the expected one.
        const winners = getLegalMoves(pos).filter((m) => hasWon(after(pos, m), us));
        expect(winners).toEqual([wc.win]);
        expect(getLegalMoves(pos).length).toBeGreaterThan(1);

        const runs: [Difficulty, Partial<AIConfig>][] = [
          ['easy', { seed: 1 }],
          ['easy', { seed: 2 }],
          ['easy', { seed: 3, blunderChance: 1 }],
          ['medium', { seed: 1 }],
          ['hard', { seed: 1 }],
        ];
        for (const [d, o] of runs) {
          const res = think(pos, d, o);
          expect(res.move, `${d} ${JSON.stringify(o)}`).toBe(wc.win);
          expect(res.reason, d).toBe('immediate-win');
          expect(res.score, d).toBeGreaterThan(WIN_THRESHOLD);
          expect(pliesToResult(res.score), d).toBe(1);
          if (wc.win === mv('Sh:E4', 'Su:E4')) expect(moveKind(res.move)).toBe(MoveKind.Shift);
          const next = after(pos, res.move);
          expect(getTerminalResult(next)).toEqual({ winner: us, reason: 'objectives' });
        }
        // Same through the match layer: the game ends immediately.
        const match = playMove(createMatch({ setup, now: 0 }), think(pos, 'easy').move, { now: 1 });
        expect(match.result).toEqual({ winner: us, reason: 'objectives' });
      });
    }
  }

  it('does not claim an immediate win when the last node is occupied by a shield-protected enemy', () => {
    // Like the capture case, but Purple just raised its shield around Su:E4 (Warden on Su:F5).
    const setup: PositionSetup = {
      turn: BLUE,
      shieldAvailable: [true, false],
      activeShield: { owner: PURPLE, center: sq('Su:F5') },
      pieces: [
        pc(Guard, BLUE, 'Su:D4'),
        pc(Guard, BLUE, 'Sh:D4'),
        pc(Lancer, BLUE, 'Su:F2'),
        pc(Core, BLUE, 'Su:A1'),
        pc(Guard, PURPLE, 'Su:E4'),
        pc(Warden, PURPLE, 'Su:F5'),
        pc(Core, PURPLE, 'Su:H8'),
      ],
    };
    for (const { label, setup: s } of bothColours(setup)) {
      const pos = Position.fromSetup(s);
      expect(findImmediateWin(pos, pos.turn), label).toBe(NO_MOVE);
      expect(isLegalMove(pos, mv('Su:F2', 'Su:E4')), label).toBe(false);
      for (const d of DIFFICULTIES) {
        const res = think(pos, d);
        expect(res.reason, `${label} ${d}`).not.toBe('immediate-win');
        expect(isLegalMove(pos, res.move), `${label} ${d}`).toBe(true);
        expect(hasWon(after(pos, res.move), pos.turn), `${label} ${d}`).toBe(false);
      }
    }
  });

  it('does not treat a Shifter shift onto an occupied node as a win (shifts never capture)', () => {
    // Like the shift case, but a Purple Guard already stands on Surface E4.
    const setup: PositionSetup = {
      turn: BLUE,
      pieces: [
        pc(Guard, BLUE, 'Su:D4'),
        pc(Guard, BLUE, 'Sh:D4'),
        pc(Shifter, BLUE, 'Sh:E4'),
        pc(Core, BLUE, 'Su:A1'),
        pc(Guard, PURPLE, 'Su:E4'),
        pc(Core, PURPLE, 'Su:H8'),
        pc(Lancer, PURPLE, 'Sh:H7'),
      ],
    };
    for (const { label, setup: s } of bothColours(setup)) {
      const pos = Position.fromSetup(s);
      const shift = mv('Sh:E4', 'Su:E4');
      expect(isLegalMove(pos, shift), label).toBe(false);
      expect(findImmediateWin(pos, pos.turn), label).toBe(NO_MOVE);
      for (const d of DIFFICULTIES) {
        const res = think(pos, d);
        expect(res.move, `${label} ${d}`).not.toBe(shift);
        expect(res.reason, `${label} ${d}`).not.toBe('immediate-win');
        expect(isLegalMove(pos, res.move), `${label} ${d}`).toBe(true);
        expect(hasWon(after(pos, res.move), pos.turn), `${label} ${d}`).toBe(false);
      }
    }
  });
});

/* ------------------------------------------------------------------ */
/* Preventing immediate losses                                         */
/* ------------------------------------------------------------------ */

describe('AI prevents immediate losses', () => {
  for (const tc of THREAT_CASES) {
    for (const { label, setup } of bothColours(tc.setup)) {
      it(`${tc.name} - ${label}`, () => {
        const pos = Position.fromSetup(setup);
        const us = pos.turn;
        const them = other(us);
        // Premise: the opponent threatens to win next move, we cannot win now,
        // a defence exists, and some moves do lose immediately.
        expect(findImmediateWin(pos, them)).not.toBe(NO_MOVE);
        expect(findImmediateWin(pos, us)).toBe(NO_MOVE);
        const safe = nonLosingMoves(pos);
        expect(safe.length).toBeGreaterThan(0);
        expect(safe.length).toBeLessThan(getLegalMoves(pos).length);
        if (tc.defence !== null) expect(safe).toEqual([tc.defence]);

        const runs: [Difficulty, Partial<AIConfig>][] = [
          ['easy', { seed: 1 }],
          ['easy', { seed: 7 }],
          ['medium', { seed: 1 }],
          ['hard', { seed: 1 }],
        ];
        for (const [d, o] of runs) {
          const res = think(pos, d, o);
          const next = after(pos, res.move);
          expect(findImmediateWin(next, them), `${d}: opponent must not be able to win after the AI move`).toBe(NO_MOVE);
          if (tc.defence !== null) expect(res.move, d).toBe(tc.defence);
          expect(moveKind(res.move), d).not.toBe(MoveKind.Shield);
        }
        // Through the match layer: the defence is accepted and the opponent cannot finish next move.
        const match = playMove(createMatch({ setup, now: 0 }), think(pos, 'hard').move, { now: 1 });
        expect(match.result).toBeNull();
        expect(findImmediateWin(match.position, them)).toBe(NO_MOVE);
      });
    }
  }
});

describe('AI uses the Warden shield', () => {
  const shieldCases: { name: string; setup: PositionSetup; warden: string }[] = [
    { name: "Warden next to the AI's piece on the last node", setup: SHIELD_ONLY, warden: 'Sh:C3' },
    { name: 'Warden itself standing on the last node', setup: SHIELD_SELF, warden: 'Sh:D4' },
  ];
  for (const sc of shieldCases) {
    for (const { label, setup } of bothColours(sc.setup)) {
      it(`raises the shield when it is the only way to stop an immediate loss: ${sc.name} - ${label}`, () => {
        const pos = Position.fromSetup(setup);
        const us = pos.turn;
        const them = other(us);
        const shield = shieldMove(sq(sc.warden));
        // Premise: the shield is legal and is the ONLY move that stops the immediate loss.
        expect(isLegalMove(pos, shield)).toBe(true);
        expect(findImmediateWin(pos, them)).not.toBe(NO_MOVE);
        expect(nonLosingMoves(pos)).toEqual([shield]);

        for (const d of DIFFICULTIES) {
          for (const seed of [1, 2]) {
            const res = think(pos, d, { seed });
            expect(res.move, `${d} seed ${seed}`).toBe(shield);
            const next = after(pos, res.move);
            expect(getActiveShield(next)?.owner).toBe(us);
            expect(isProtectedFrom(next, sq('Sh:D4'), them)).toBe(true);
            expect(findImmediateWin(next, them)).toBe(NO_MOVE);
            expect(next.shieldAvail[us]).toBe(0);
          }
        }
      });
    }
  }

  it('never tries to raise a shield that was already used (one activation per match)', () => {
    for (const { label, setup } of bothColours(SHIELD_ONLY)) {
      const base = Position.fromSetup(setup);
      const used: [boolean, boolean] = [true, true];
      used[base.turn] = false;
      const pos = Position.fromSetup({ ...setup, shieldAvailable: used });
      expect(nonLosingMoves(pos)).toEqual([]); // every move now loses at once
      for (const d of DIFFICULTIES) {
        const res = think(pos, d);
        expect(isLegalMove(pos, res.move), `${label} ${d}`).toBe(true);
        expect(moveKind(res.move), `${label} ${d}`).not.toBe(MoveKind.Shield);
      }
    }
  });
});

describe('AI uses the draw rules to escape an otherwise lost position', () => {
  it('claims a threefold-repetition draw instead of allowing an immediate loss', () => {
    // Purple threatens Guard Sh:D5 -> Sh:D4. Both sides shuffled (Purple declining the win);
    // Blue's Guard Sh:H1 -> Sh:H2 now recreates a position for the third time.
    const pos = Position.fromSetup({
      turn: BLUE,
      pieces: [
        pc(Guard, PURPLE, 'Su:D4'),
        pc(Guard, PURPLE, 'Su:E4'),
        pc(Guard, PURPLE, 'Sh:D5'),
        pc(Core, PURPLE, 'Su:H8'),
        pc(Guard, PURPLE, 'Su:B2'), // capture bait: taking it is a losing, irreversible move
        pc(Guard, BLUE, 'Sh:H1'),
        pc(Core, BLUE, 'Su:A1'),
      ],
    });
    const history: [string, string][] = [
      ['Sh:H1', 'Sh:H2'],
      ['Su:H8', 'Su:G8'],
      ['Sh:H2', 'Sh:G2'],
      ['Su:G8', 'Su:H8'],
      ['Sh:G2', 'Sh:H2'],
      ['Su:H8', 'Su:G8'],
      ['Sh:H2', 'Sh:H1'],
      ['Su:G8', 'Su:H8'],
    ];
    for (const [a, b] of history) {
      expect(isLegalMove(pos, mv(a, b))).toBe(true);
      pos.makeMove(mv(a, b));
      expect(getTerminalResult(pos)).toBeNull();
    }
    const drawMove = mv('Sh:H1', 'Sh:H2');
    expect(getTerminalResult(after(pos, drawMove))).toEqual({ winner: null, reason: 'repetition' });
    expect(nonLosingMoves(pos)).toEqual([drawMove]);
    for (const d of DIFFICULTIES) {
      const res = think(pos, d);
      expect(res.move, d).toBe(drawMove);
    }
  });

  it('makes the 100th quiet half-move (no-progress draw) instead of allowing an immediate loss', () => {
    const setup: PositionSetup = {
      ...SHIELD_ONLY,
      shieldAvailable: [false, true],
      halfmoveClock: 99,
      pieces: [...SHIELD_ONLY.pieces, pc(Guard, PURPLE, 'Su:B2')], // capture bait resets the clock
    };
    const pos = Position.fromSetup(setup);
    expect(getTerminalResult(pos)).toBeNull();
    for (const d of DIFFICULTIES) {
      for (const seed of [1, 2]) {
        const res = think(pos, d, { seed });
        expect(getTerminalResult(after(pos, res.move)), `${d} seed ${seed}`).toEqual({
          winner: null,
          reason: 'no-progress',
        });
      }
    }
  });
});

/* ------------------------------------------------------------------ */
/* Forced wins                                                         */
/* ------------------------------------------------------------------ */

describe('AI finds forced wins', () => {
  for (const { label, setup } of bothColours(DOUBLE_THREAT)) {
    it(`Hard recognises a forced win in 3 plies (double threat) - ${label}`, () => {
      const pos = Position.fromSetup(setup);
      const us = pos.turn;
      expect(findImmediateWin(pos, us)).toBe(NO_MOVE);
      const winning = forcedWinsIn3(pos);
      expect([...winning].sort((a, b) => a - b)).toEqual([mv('Sh:D2', 'Sh:B3'), mv('Sh:D2', 'Sh:F3')].sort((a, b) => a - b));
      // A single threat is not enough: unmasking only the Tower can be parried by Guard C2-D2.
      expect(winning).not.toContain(mv('Sh:D2', 'Sh:C4'));

      for (const d of ['hard', 'medium'] as const) {
        const res = think(pos, d);
        expect(res.score, d).toBeGreaterThan(WIN_THRESHOLD);
        expect(pliesToResult(res.score), d).toBe(3);
        expect(winning, d).toContain(res.move);
        expect(findAllImmediateWins(after(pos, res.move), us).length, d).toBeGreaterThanOrEqual(2);
      }

      // Play it out: whatever the opponent replies, Hard completes the nodes next move.
      const first = think(pos, 'hard').move;
      const a = after(pos, first);
      for (const reply of getLegalMoves(a)) {
        const b = after(a, reply);
        const res = think(b, 'hard');
        expect(res.reason).toBe('immediate-win');
        expect(hasWon(after(b, res.move), us)).toBe(true);
      }
    });
  }
});

/* ------------------------------------------------------------------ */
/* Property checks on generated objective races                        */
/* ------------------------------------------------------------------ */

describe('AI tactics on generated objective-race positions', () => {
  it('every difficulty completes the nodes whenever an immediate win exists', () => {
    const { winning } = objectiveRushSamples();
    expect(winning.length).toBeGreaterThanOrEqual(10);
    for (const [i, pos] of winning.entries()) {
      for (const d of DIFFICULTIES) {
        const res = think(pos, d, { seed: i + 1 });
        expect(hasWon(after(pos, res.move), pos.turn), `sample #${i} ${d}`).toBe(true);
        expect(['immediate-win', 'only-move'], `sample #${i} ${d}`).toContain(res.reason);
      }
    }
  });

  it('every difficulty stops the immediate threat whenever a defence exists', () => {
    const { threatened } = objectiveRushSamples();
    expect(threatened.length).toBeGreaterThanOrEqual(20);
    for (const [i, pos] of threatened.entries()) {
      const safe = nonLosingMoves(pos);
      for (const d of DIFFICULTIES) {
        const res = think(pos, d, { seed: i + 1, nodeLimit: bulkNodes(d) });
        expect(safe, `sample #${i} ${d}: ${JSON.stringify(pos.serialize())}`).toContain(res.move);
      }
    }
  });

  it('Hard and Medium report a forced win in 3 plies exactly when one exists', () => {
    const { forced, quiet } = objectiveRushSamples();
    expect(forced.length).toBeGreaterThanOrEqual(10);
    expect(quiet.length).toBeGreaterThanOrEqual(10);
    for (const d of ['hard', 'medium'] as const) {
      for (const [i, { pos, wins }] of forced.entries()) {
        const res = think(pos, d, { nodeLimit: 20_000 });
        expect(res.score, `forced #${i} ${d}`).toBeGreaterThan(WIN_THRESHOLD);
        expect(pliesToResult(res.score), `forced #${i} ${d}`).toBe(3);
        expect(wins, `forced #${i} ${d}`).toContain(res.move);
      }
      for (const [i, pos] of quiet.entries()) {
        const res = think(pos, d, { nodeLimit: 20_000 });
        const claimsWinIn3 = res.score > WIN_THRESHOLD && pliesToResult(res.score) === 3;
        expect(claimsWinIn3, `quiet #${i} ${d}: no forced win in 3 exists`).toBe(false);
      }
    }
  });
});

/* ------------------------------------------------------------------ */
/* Material sanity                                                     */
/* ------------------------------------------------------------------ */

describe('AI material sanity', () => {
  // Blue Core on Su:C3. Stepping onto the empty node Su:D4 is tempting but a Purple Lancer
  // on Su:F5 would capture the Core there for free.
  const HANG_CORE: PositionSetup = {
    turn: BLUE,
    pieces: [
      pc(Core, BLUE, 'Su:C3'),
      pc(Guard, BLUE, 'Sh:A1'),
      pc(Warden, BLUE, 'Sh:H1'),
      pc(Lancer, PURPLE, 'Su:F5'),
      pc(Core, PURPLE, 'Su:H8'),
      pc(Guard, PURPLE, 'Sh:H8'),
    ],
  };
  for (const { label, setup } of bothColours(HANG_CORE)) {
    it(`does not hang its Core to a Lancer for a node - ${label}`, () => {
      const pos = Position.fromSetup(setup);
      const us = pos.turn;
      const hang = mv('Su:C3', 'Su:D4');
      // Premise: the Core is safe now, and the tempting node move puts it en prise.
      expect(isLegalMove(pos, hang)).toBe(true);
      expect(canCaptureCore(after(pos, hang), us)).toBe(true);
      expect(canCaptureCore(after(pos, mv('Sh:A1', 'Sh:A2')), us)).toBe(false);

      for (const d of ['hard', 'medium'] as const) {
        for (const seed of [1, 2]) {
          const res = think(pos, d, { seed });
          expect(res.move, `${d} seed ${seed}`).not.toBe(hang);
          expect(canCaptureCore(after(pos, res.move), us), `${d} seed ${seed}: Core left en prise`).toBe(false);
        }
      }
    });
  }

  // Blue Lancer on Su:B1 can take an undefended Purple Tower on Su:C3; nothing else is going on.
  const FREE_PIECE: PositionSetup = {
    turn: BLUE,
    pieces: [
      pc(Lancer, BLUE, 'Su:B1'),
      pc(Core, BLUE, 'Su:H1'),
      pc(Guard, BLUE, 'Sh:A1'),
      pc(Tower, PURPLE, 'Su:C3'),
      pc(Core, PURPLE, 'Su:H8'),
      pc(Guard, PURPLE, 'Sh:H8'),
    ],
  };
  for (const { label, setup } of bothColours(FREE_PIECE)) {
    it(`captures a free, undefended piece when nothing else is at stake - ${label}`, () => {
      const pos = Position.fromSetup(setup);
      const capture = mv('Su:B1', 'Su:C3');
      // Premise: legal capture, and nothing can recapture on C3.
      expect(isLegalMove(pos, capture)).toBe(true);
      expect(pos.board[sq('Su:C3')]).toBeGreaterThanOrEqual(0);
      const replies = getLegalMoves(after(pos, capture));
      expect(replies.some((m) => moveTo(m) === sq('Su:C3'))).toBe(false);
      expect(findImmediateWin(pos, other(pos.turn))).toBe(NO_MOVE);

      for (const d of ['hard', 'medium'] as const) {
        for (const seed of [1, 2]) {
          expect(think(pos, d, { seed }).move, `${d} seed ${seed}`).toBe(capture);
        }
      }
      expect(think(pos, 'easy', { blunderChance: 0 }).move).toBe(capture);
    });
  }
});

/* ------------------------------------------------------------------ */
/* Limits, progress, depth                                             */
/* ------------------------------------------------------------------ */

describe('AI search limits and iterative deepening', () => {
  it('respects a 300 ms time limit and still returns a legal move', () => {
    for (const pos of [Position.initial(), randomPlayout(4242, 30)]) {
      const engine = new SearchEngine(18);
      const t0 = performance.now();
      const res = engine.search(pos, getAIConfig('hard', { timeLimitMs: 300, nodeLimit: 0 }));
      const elapsed = performance.now() - t0;
      expect(elapsed).toBeLessThan(1500);
      expect(res.timeMs).toBeLessThan(1500);
      expect(isLegalMove(pos, res.move)).toBe(true);
      expect(res.depth).toBeGreaterThanOrEqual(2); // iterative deepening made real progress
    }
  });

  it('respects the node limit (checked every 1024 nodes)', () => {
    const pos = randomPlayout(31337, 20);
    for (const d of DIFFICULTIES) {
      for (const limit of [2_000, 10_000, 30_000]) {
        const res = new SearchEngine(16).search(pos, getAIConfig(d, { timeLimitMs: 0, nodeLimit: limit }));
        expect(res.nodes, `${d} limit ${limit}`).toBeLessThanOrEqual(limit + 1024);
        expect(isLegalMove(pos, res.move)).toBe(true);
      }
    }
    // A bigger budget never yields a shallower search (fresh engines are deterministic).
    const small = new SearchEngine(16).search(pos, getAIConfig('hard', { timeLimitMs: 0, nodeLimit: 3_000 }));
    const large = new SearchEngine(16).search(pos, getAIConfig('hard', { timeLimitMs: 0, nodeLimit: 60_000 }));
    expect(large.depth).toBeGreaterThanOrEqual(small.depth);
    expect(large.nodes).toBeGreaterThan(small.nodes);
  });

  it('always returns a legal move even with tiny time or node budgets', () => {
    const positions = [Position.initial(), randomPlayout(7, 12), randomPlayout(8, 45), randomPlayout(9, 80)];
    for (const pos of positions) {
      for (const d of DIFFICULTIES) {
        for (const budget of [
          { timeLimitMs: 1, nodeLimit: 0 },
          { timeLimitMs: 0, nodeLimit: 1 },
        ]) {
          const res = new SearchEngine(14).search(pos, getAIConfig(d, budget));
          expect(validateEncodedMove(pos, res.move).legal, `${d} ${JSON.stringify(budget)}`).toBe(true);
        }
      }
    }
  });

  it('reports iterative-deepening progress with increasing depth', () => {
    const pos = Position.initial();
    const updates: SearchProgress[] = [];
    const res = new SearchEngine(16).search(pos, getAIConfig('hard', { timeLimitMs: 0, nodeLimit: 60_000 }), (p) =>
      updates.push({ ...p, pv: [...p.pv] }),
    );
    expect(updates.length).toBeGreaterThanOrEqual(3);
    updates.forEach((u, i) => {
      expect(u.depth).toBe(i + 1);
      if (i > 0) expect(u.nodes).toBeGreaterThanOrEqual(updates[i - 1].nodes);
      expect(isLegalMove(pos, u.bestMove)).toBe(true);
      expect(u.pv[0]).toBe(u.bestMove);
      expectLegalLine(pos, u.pv, `progress depth ${u.depth}`);
    });
    expect(res.depth).toBe(updates[updates.length - 1].depth);
    expect(res.move).toBe(updates[updates.length - 1].bestMove);
  });

  it('Hard searches deeper than Medium (which stops at depth 4) and Easy stays at depth <= 2', () => {
    const pos = Position.initial();
    const budget = { timeLimitMs: 0, nodeLimit: 100_000 };
    const easy = new SearchEngine(16).search(pos, getAIConfig('easy', budget));
    const medium = new SearchEngine(16).search(pos, getAIConfig('medium', budget));
    const hard = new SearchEngine(16).search(pos, getAIConfig('hard', budget));
    expect(easy.depth).toBeLessThanOrEqual(2);
    expect(medium.depth).toBe(4);
    expect(hard.depth).toBeGreaterThan(medium.depth);
  });
});

/* ------------------------------------------------------------------ */
/* Determinism and Easy's imperfection                                 */
/* ------------------------------------------------------------------ */

describe('AI determinism', () => {
  const summary = (r: SearchResult) => ({ move: r.move, score: r.score, depth: r.depth, nodes: r.nodes, reason: r.reason });

  it('the same seed and node limit always produce the same move', () => {
    const positions = [Position.initial(), randomPlayout(501, 14), randomPlayout(502, 33), randomPlayout(503, 61)];
    for (const [i, pos] of positions.entries()) {
      for (const d of DIFFICULTIES) {
        for (const seed of [1, 99]) {
          const cfg = fastConfig(d, { seed, nodeLimit: bulkNodes(d) });
          const a = new SearchEngine(16).search(pos, cfg);
          const b = new SearchEngine(16).search(pos, cfg);
          expect(summary(b), `position #${i} ${d} seed ${seed}`).toEqual(summary(a));
        }
      }
    }
  });

  it('reset() makes a reused engine reproduce a fresh engine exactly', () => {
    const pos = randomPlayout(600, 24);
    for (const d of DIFFICULTIES) {
      const cfg = fastConfig(d, { seed: 5 });
      const fresh = new SearchEngine(16).search(pos, cfg);
      const engine = new SearchEngine(16);
      engine.search(randomPlayout(601, 40), cfg); // fill TT / history
      engine.reset();
      expect(summary(engine.search(pos, cfg)), d).toEqual(summary(fresh));
    }
  });

  it('Easy is occasionally (not always) sub-optimal', () => {
    const pos = Position.initial();
    const reasons: Record<string, number> = {};
    for (let seed = 1; seed <= 24; seed++) {
      const res = think(pos, 'easy', { seed });
      expect(isLegalMove(pos, res.move)).toBe(true);
      expect(res.depth).toBeLessThanOrEqual(2);
      reasons[res.reason] = (reasons[res.reason] ?? 0) + 1;
      if (res.reason === 'blunder') {
        expect(res.move).not.toBe(res.rootMoves[0].move);
        expect(res.score).toBeLessThanOrEqual(res.rootMoves[0].score);
      }
    }
    expect(reasons.blunder ?? 0).toBeGreaterThan(0);
    expect(reasons.search ?? 0).toBeGreaterThan(0);
  });

  it('Easy with blunderChance 1 only plays legal moves that never hand over an immediate win', () => {
    let blunders = 0;
    for (const [i, pos] of randomPositions().entries()) {
      const safe = nonLosingMoves(pos);
      for (const seed of [1, 2, 3]) {
        const res = think(pos, 'easy', { blunderChance: 1, blunderTopN: 5, seed: seed * 31 + i });
        const ctx = `position #${i} seed ${seed}`;
        expect(validateEncodedMove(pos, res.move).legal, ctx).toBe(true);
        if (safe.length > 0) expect(safe, ctx).toContain(res.move);
        if (res.reason === 'blunder') blunders++;
      }
    }
    expect(blunders).toBeGreaterThan(0); // the blunder path really was exercised

    for (const tc of THREAT_CASES) {
      for (const { label, setup } of bothColours(tc.setup)) {
        const pos = Position.fromSetup(setup);
        const safe = nonLosingMoves(pos);
        for (let seed = 1; seed <= 6; seed++) {
          const res = think(pos, 'easy', { blunderChance: 1, seed });
          expect(safe, `${tc.name} - ${label} seed ${seed}`).toContain(res.move);
        }
      }
    }
    // A forced win is never thrown away either.
    const dt = Position.fromSetup(DOUBLE_THREAT);
    for (let seed = 1; seed <= 6; seed++) {
      const res = think(dt, 'easy', { blunderChance: 1, seed });
      expect(forcedWinsIn3(dt)).toContain(res.move);
    }
  });
});

/* ------------------------------------------------------------------ */
/* Draw offers                                                         */
/* ------------------------------------------------------------------ */

describe('assessDrawOffer', () => {
  // Purple has only its Core: it can never occupy two Surface nodes plus Shadow D4.
  const NO_WIN: PositionSetup = {
    turn: BLUE,
    pieces: [pc(Core, BLUE, 'Su:A1'), pc(Guard, BLUE, 'Su:B1'), pc(Guard, BLUE, 'Sh:A1'), pc(Core, PURPLE, 'Su:H8')],
  };

  it('accepts when the AI can no longer win', () => {
    for (const turn of [BLUE, PURPLE]) {
      const pos = Position.fromSetup({ ...NO_WIN, turn });
      expect(canStillWin(pos, PURPLE)).toBe(false);
      for (const d of DIFFICULTIES) {
        const decision = assessDrawOffer(pos, PURPLE, d, new SearchEngine(14));
        expect(decision.accept, `${d}, turn ${turn}`).toBe(true);
        expect(typeof decision.reason).toBe('string');
      }
    }
  });

  it('returns a boolean decision when the AI can still win', () => {
    const cases: [Position, Player][] = [
      [Position.initial(), BLUE],
      [Position.initial(), PURPLE],
      [Position.fromSetup(NO_WIN), BLUE],
    ];
    for (const [pos, ai] of cases) {
      expect(canStillWin(pos, ai)).toBe(true);
      const decision = assessDrawOffer(pos, ai, 'medium', new SearchEngine(14));
      expect(typeof decision.accept).toBe('boolean');
      expect(Number.isFinite(decision.score)).toBe(true);
      expect(decision.reason.length).toBeGreaterThan(0);
    }
  });

  it('declines when it can win at once, accepts when the opponent can win at once', () => {
    const pos = Position.fromSetup(WIN_CASES[0].setup); // Blue to move wins with Guard Sh:D3-D4
    expect(assessDrawOffer(pos, BLUE, 'hard', new SearchEngine(14)).accept).toBe(false);
    expect(assessDrawOffer(pos, PURPLE, 'hard', new SearchEngine(14)).accept).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* Simulation                                                          */
/* ------------------------------------------------------------------ */

describe('runSimulatedMatch', () => {
  const REASONS: ResultReason[] = ['objectives', 'repetition', 'no-progress', 'stalemate', 'move-cap'];

  function simulate(seed: number, maxPlies: number) {
    const states: MatchState[] = [];
    const summary = runSimulatedMatch({
      configs: [simAIConfig('easy', 'fast', seed), simAIConfig('easy', 'fast', seed + 1)],
      maxPlies,
      openingRandomPlies: 4,
      openingMargin: 40,
      seed,
      onMove: (m) => states.push(m),
    });
    return { summary, states };
  }

  it('two Easy AIs finish with a result and statistics consistent with the move records', () => {
    const maxPlies = 60;
    const { summary, states } = simulate(9, maxPlies);
    expect(REASONS).toContain(summary.reason);
    expect(summary.plies).toBeGreaterThan(0);
    expect(summary.plies).toBeLessThanOrEqual(maxPlies);
    if (summary.reason === 'move-cap') {
      expect(summary.plies).toBe(maxPlies);
      expect(summary.winner).toBeNull();
    } else if (summary.reason === 'objectives') {
      expect(summary.winner).not.toBeNull();
    } else {
      expect(summary.winner).toBeNull();
    }

    expect(states.length).toBe(summary.plies);
    const final = states[states.length - 1];
    const records = final.records;
    const stats = summary.stats;
    expect(records.length).toBe(summary.plies);
    expect(stats.totalPlies).toBe(summary.plies);
    expect(summary.moves).toEqual(records.map((r) => r.notation));
    expect(stats.moveCount[0] + stats.moveCount[1]).toBe(summary.plies);
    records.forEach((r, i) => expect(r.player).toBe(i % 2 === 0 ? BLUE : PURPLE)); // Blue moves first

    const captured = records.filter((r) => r.captured !== null);
    expect(stats.captures.total).toBe(captured.length);
    for (const p of [BLUE, PURPLE]) {
      expect(stats.captures.byPlayer[p]).toBe(captured.filter((r) => r.player === p).length);
      const lost = captured.filter((r) => r.captured!.owner === p).length;
      expect(stats.captures.lostByPlayer[p].length).toBe(lost);
      expect(stats.piecesRemaining[p]).toBe(8 - lost);
      expect(stats.shifts[p]).toBe(records.filter((r) => r.player === p && r.kind === MoveKind.Shift).length);
      expect(stats.shieldActivations[p]).toBe(records.filter((r) => r.player === p && r.kind === MoveKind.Shield).length);
    }
    expect(stats.captures.byType.reduce((a, b) => a + b, 0)).toBe(captured.length);
    expect(final.position.livePieces().length).toBe(16 - captured.length);
    for (const d of [0, 1]) expect(summary.avgDepth[d]).toBeLessThanOrEqual(DIFFICULTY_PRESETS.easy.maxDepth);

    // Every recorded move replays legally from the official start to the same final position.
    let replay = createMatch({ now: 0 });
    for (const r of records) replay = playMove(replay, r.move, { now: 0 });
    expect([replay.position.hashLo, replay.position.hashHi]).toEqual([final.position.hashLo, final.position.hashHi]);
    if (summary.reason === 'move-cap') expect(replay.result).toBeNull();
    else expect(replay.result).toEqual({ winner: summary.winner, reason: summary.reason });
  });

  it('is reproducible and aggregates consistently', () => {
    const a = simulate(21, 40).summary;
    const b = simulate(21, 40).summary;
    expect(b.moves).toEqual(a.moves);
    expect(b.reason).toBe(a.reason);

    const results = [a, simulate(22, 40).summary, simulate(23, 40).summary].map((r, i) => ({ ...r, index: i }));
    const agg = aggregateResults(results);
    expect(agg.matches).toBe(3);
    expect(agg.wins[0] + agg.wins[1] + agg.draws).toBe(3);
    expect(agg.avgPlies).toBeCloseTo(results.reduce((s, r) => s + r.plies, 0) / 3, 10);
    expect(agg.avgCaptures).toBeCloseTo(results.reduce((s, r) => s + r.stats.captures.total, 0) / 3, 10);
    expect(Object.values(agg.reasons).reduce((s, n) => s + n, 0)).toBe(3);
    expect(balanceReport(agg, results).length).toBeGreaterThan(0);
  });
});
