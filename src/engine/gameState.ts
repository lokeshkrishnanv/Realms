/**
 * The single authoritative game-state model.
 *
 * `Position` is a compact, mutable structure (typed arrays + make/unmake) so the
 * AI can search millions of nodes. UI code never mutates a Position it is
 * rendering: the match layer (game.ts) clones before applying a move.
 */
import {
  BLUE,
  MoveKind,
  type Ability,
  PURPLE,
  PieceType,
  SHADOW,
  SURFACE,
  type Dimension,
  type Move,
  type Player,
  type RulesConfig,
  type Square,
} from '../types/game';
import { NUM_SQUARES, isValidSquare, makeSquare, pushDestination } from './board';
import { PASS_MOVE } from './moves';
import { buildDeploymentMask, resolveRecruitment } from './recruitment';
import {
  PIECE_KEYS_HI,
  PIECE_KEYS_LO,
  RESERVE_KEYS_HI,
  RESERVE_KEYS_LO,
  RESERVE_SHADOW_KEYS_HI,
  RESERVE_SHADOW_KEYS_LO,
  reserveKeyIndex,
  COOLDOWN_KEYS_HI,
  COOLDOWN_KEYS_LO,
  cooldownKeyIndex,
  SHIELD_ACTIVE_HI,
  SHIELD_ACTIVE_LO,
  SHIELD_AVAIL_HI,
  SHIELD_AVAIL_LO,
  SIDE_KEY_HI,
  SIDE_KEY_LO,
  pieceKeyIndex,
} from './zobrist';

/* ------------------------------------------------------------------ */
/* Rules                                                               */
/* ------------------------------------------------------------------ */

/** Official objective nodes: Surface D4, Surface E4, Shadow D4. */
export const OFFICIAL_OBJECTIVES: readonly Square[] = [
  makeSquare(SURFACE, 3, 3),
  makeSquare(SURFACE, 4, 3),
  makeSquare(SHADOW, 3, 3),
];

export const DEFAULT_RULES: Readonly<RulesConfig> = Object.freeze({
  objectives: [...OFFICIAL_OBJECTIVES],
  firstPlayer: BLUE,
  noProgressLimit: 100,
  repetitionLimit: 3,
});

export function makeRules(partial?: Partial<RulesConfig>): RulesConfig {
  const rules: RulesConfig = {
    objectives: [...(partial?.objectives ?? DEFAULT_RULES.objectives)],
    firstPlayer: partial?.firstPlayer ?? DEFAULT_RULES.firstPlayer,
    noProgressLimit: partial?.noProgressLimit ?? DEFAULT_RULES.noProgressLimit,
    repetitionLimit: partial?.repetitionLimit ?? DEFAULT_RULES.repetitionLimit,
  };
  // Non-brief options are only recorded when they differ from the brief's defaults.
  if (partial?.victory && partial.victory !== 'immediate') rules.victory = partial.victory;
  if (partial?.progressRule && partial.progressRule !== 'capture-or-objective') rules.progressRule = partial.progressRule;
  if (partial?.guardCaptureAll) rules.guardCaptureAll = true;
  if (partial?.wardenRange && partial.wardenRange > 1) rules.wardenRange = Math.min(7, Math.floor(partial.wardenRange));
  if (partial?.shiftGate) rules.shiftGate = true;
  if (partial?.elimination === false) rules.elimination = false;
  // Only recorded when fewer than all nodes are needed.
  if (partial?.nodesToWin !== undefined && partial.nodesToWin < rules.objectives.length) {
    rules.nodesToWin = Math.max(1, Math.floor(partial.nodesToWin));
  }
  if (partial?.rams) rules.rams = true;
  if (partial?.formation === 'standard') {
    rules.formation = 'standard';
    rules.rams = true;
  }
  if (partial?.abilityCooldown !== undefined && Number.isFinite(partial.abilityCooldown) && partial.abilityCooldown >= 1) {
    rules.abilityCooldown = Math.min(20, Math.floor(partial.abilityCooldown));
  }
  // Recruitment is recorded with every default filled in, so equal rules compare equal.
  const recruitment = resolveRecruitment(partial?.recruitment);
  if (recruitment) rules.recruitment = recruitment;
  if (rules.objectives.length === 0) throw new Error('At least one objective node is required.');
  if (new Set(rules.objectives).size !== rules.objectives.length) throw new Error('Objective nodes must be distinct.');
  for (const o of rules.objectives) if (!isValidSquare(o)) throw new Error(`Invalid objective square ${o}.`);
  return rules;
}

/* ------------------------------------------------------------------ */
/* Setup                                                               */
/* ------------------------------------------------------------------ */

export interface PieceSetup {
  type: PieceType;
  owner: Player;
  square: Square;
}

export interface PositionSetup {
  pieces: PieceSetup[];
  /** Side to move. Defaults to rules.firstPlayer. */
  turn?: Player;
  /** Remaining shield charge per player. Defaults to [true, true]. */
  shieldAvailable?: [boolean, boolean];
  /** A shield already in effect (must belong to the player who is NOT to move). */
  activeShield?: { owner: Player; center: Square } | null;
  /** Half-moves already played without progress. */
  halfmoveClock?: number;
  /**
   * Pieces each player holds in reserve (enemy pieces they captured earlier),
   * by holder: [Blue's reserve, Purple's reserve]. Used when the rules have recruitment.
   * A plain type was captured on the Surface; `{ type, board }` names the board.
   */
  reserves?: [ReserveSetup[], ReserveSetup[]];
  rules?: Partial<RulesConfig>;
}

/**
 * The two Rams each side adds when the rules ask for them (rules.rams), one per
 * board in front of the back rank: Blue Surface D2 and Shadow E2; Purple's are
 * Blue's rotated 180 degrees (Surface E7, Shadow D7), like the rest of the setup.
 */
export const RAM_SETUP: readonly PieceSetup[] = [
  { type: PieceType.Ram, owner: BLUE, square: makeSquare(SURFACE, 3, 1) }, // Surface D2
  { type: PieceType.Ram, owner: BLUE, square: makeSquare(SHADOW, 4, 1) }, // Shadow E2
  { type: PieceType.Ram, owner: PURPLE, square: makeSquare(SURFACE, 4, 6) }, // Surface E7
  { type: PieceType.Ram, owner: PURPLE, square: makeSquare(SHADOW, 3, 6) }, // Shadow D7
];

/** The starting pieces for a ruleset: its formation, or the brief's layout plus the Rams when the rules include them. */
export function startingSetup(rules?: Partial<RulesConfig>): PieceSetup[] {
  if (rules?.formation === 'standard') return STANDARD_SETUP.map((p) => ({ ...p }));
  return [...OFFICIAL_SETUP, ...(rules?.rams ? RAM_SETUP : [])].map((p) => ({ ...p }));
}

/** The square a half-turn of the board takes `sq` to (same board): how Purple's formation mirrors Blue's. */
export function halfTurn(sq: Square): Square {
  return makeSquare((sq >> 6) as 0 | 1, 7 - (sq & 7), 7 - ((sq >> 3) & 7));
}

/**
 * Blue's Standard formation. Each side has eleven pieces: the brief's eight, a
 * second Warden and two Rams. The Surface Warden stands on a light square and
 * the Shadow Warden on a dark one, the colours of their boards' nodes, so each
 * can reach the nodes of its board. Each board's pieces stand side by side on
 * the back rank. Chosen by engine self-play from 48 compact formations
 * (scripts/setup-search.ts, candidate "row-6"; docs/design-report.md section 9):
 * the only finalist that stayed even at both AI strengths and under both
 * Standard rulesets.
 */
export const STANDARD_FORMATION: readonly PieceSetup[] = [
  // Surface, B1-G1
  { type: PieceType.Core, owner: BLUE, square: makeSquare(SURFACE, 1, 0) }, // B1
  { type: PieceType.Lancer, owner: BLUE, square: makeSquare(SURFACE, 2, 0) }, // C1
  { type: PieceType.Guard, owner: BLUE, square: makeSquare(SURFACE, 3, 0) }, // D1
  { type: PieceType.Tower, owner: BLUE, square: makeSquare(SURFACE, 4, 0) }, // E1
  { type: PieceType.Warden, owner: BLUE, square: makeSquare(SURFACE, 5, 0) }, // F1 (light)
  { type: PieceType.Ram, owner: BLUE, square: makeSquare(SURFACE, 6, 0) }, // G1
  // Shadow, C1-G1
  { type: PieceType.Shifter, owner: BLUE, square: makeSquare(SHADOW, 2, 0) }, // C1
  { type: PieceType.Lancer, owner: BLUE, square: makeSquare(SHADOW, 3, 0) }, // D1
  { type: PieceType.Warden, owner: BLUE, square: makeSquare(SHADOW, 4, 0) }, // E1 (dark)
  { type: PieceType.Guard, owner: BLUE, square: makeSquare(SHADOW, 5, 0) }, // F1
  { type: PieceType.Ram, owner: BLUE, square: makeSquare(SHADOW, 6, 0) }, // G1
];

/** The Standard starting position: Blue's formation, and Purple's, the same pieces turned a half-turn. */
export const STANDARD_SETUP: readonly PieceSetup[] = [
  ...STANDARD_FORMATION,
  ...STANDARD_FORMATION.map((p) => ({ type: p.type, owner: PURPLE as Player, square: halfTurn(p.square) })),
];

/** Exact starting layout from the design brief. Piece ids follow this order. */
export const OFFICIAL_SETUP: readonly PieceSetup[] = [
  // Blue - Surface
  { type: PieceType.Tower, owner: BLUE, square: makeSquare(SURFACE, 0, 0) }, // A1
  { type: PieceType.Guard, owner: BLUE, square: makeSquare(SURFACE, 2, 0) }, // C1
  { type: PieceType.Core, owner: BLUE, square: makeSquare(SURFACE, 5, 0) }, // F1
  { type: PieceType.Lancer, owner: BLUE, square: makeSquare(SURFACE, 7, 1) }, // H2
  // Blue - Shadow
  { type: PieceType.Warden, owner: BLUE, square: makeSquare(SHADOW, 0, 0) }, // A1
  { type: PieceType.Guard, owner: BLUE, square: makeSquare(SHADOW, 2, 0) }, // C1
  { type: PieceType.Shifter, owner: BLUE, square: makeSquare(SHADOW, 5, 0) }, // F1
  { type: PieceType.Lancer, owner: BLUE, square: makeSquare(SHADOW, 7, 1) }, // H2
  // Purple - Surface
  { type: PieceType.Tower, owner: PURPLE, square: makeSquare(SURFACE, 7, 7) }, // H8
  { type: PieceType.Guard, owner: PURPLE, square: makeSquare(SURFACE, 5, 7) }, // F8
  { type: PieceType.Core, owner: PURPLE, square: makeSquare(SURFACE, 2, 7) }, // C8
  { type: PieceType.Lancer, owner: PURPLE, square: makeSquare(SURFACE, 0, 6) }, // A7
  // Purple - Shadow
  { type: PieceType.Warden, owner: PURPLE, square: makeSquare(SHADOW, 7, 7) }, // H8
  { type: PieceType.Guard, owner: PURPLE, square: makeSquare(SHADOW, 5, 7) }, // F8
  { type: PieceType.Shifter, owner: PURPLE, square: makeSquare(SHADOW, 2, 7) }, // C8
  { type: PieceType.Lancer, owner: PURPLE, square: makeSquare(SHADOW, 0, 6) }, // A7
];

export const MAX_PIECES = 32;

/** A read-only view of one piece, convenient for UI code. */
export interface PieceView {
  id: number;
  type: PieceType;
  owner: Player;
  /** -1 when captured. */
  square: Square;
}

/** Everything needed to rebuild a Position anywhere (Web Worker, server, test). */
export interface SerializedPosition {
  setup: PositionSetup;
  moves: Move[];
}

/* ------------------------------------------------------------------ */
/* Position                                                            */
/* ------------------------------------------------------------------ */

export class Position {
  readonly rules: RulesConfig;
  /** Objective node squares (copy of rules.objectives). */
  readonly objectives: Int16Array;
  /** objMask[sq] === 1 for objective squares. */
  readonly objMask: Uint8Array;
  /** True when objective-control changes reset the no-progress counter (brief rule). */
  readonly objectiveProgress: boolean;
  /** True when the 'hold' victory condition is in force. */
  readonly holdVictory: boolean;
  /** Guards may also capture diagonally (rule variant). */
  readonly guardCaptureAll: boolean;
  /** Warden diagonal range (1 = brief). */
  readonly wardenRange: number;
  /** Shifter gate: pieces next to their own Shifter may shift too. */
  readonly shiftGate: boolean;
  /** Capturing every enemy piece wins. */
  readonly elimination: boolean;
  /** Objective nodes that must be occupied at once to win (all of them unless the rules say fewer). */
  readonly nodesToWin: number;
  /** Pieces each player still has on the boards (kept up to date by make/unmake). */
  readonly liveCount: Int8Array;
  /** Ability recharge: each ability once every this many of the player's own moves (0 = no recharge). */
  readonly abilityCooldown: number;
  /** usedAt[player * 3 + ability]: the ply at which the player last used the ability (NEVER if not yet). */
  readonly abilityUsedAt: Int32Array;
  /** Recruitment is in force (rules.recruitment). */
  readonly recruitment: boolean;
  /** deployMask[player * 128 + sq] === 1 where `player` may deploy a recruit (zone, minus nodes); occupancy aside. */
  readonly deployMask: Uint8Array;
  /** Bit `1 << type` set for each piece type that may be recruited. */
  readonly recruitTypes: number;
  /** A recruited piece captured again leaves the game (rules.recruitment.once). */
  readonly recruitOnce: boolean;
  /** gone[id] === 1 for a piece that has left the game for good (a recruit captured again, under `once`). */
  readonly gone: Uint8Array;
  /** Per player, the squares of deployMask as a list (for move generation). */
  readonly deployList: readonly [Int16Array, Int16Array];
  /** A recruit returns to the board it was captured on (rules.recruitment.sameBoard). */
  readonly sameBoard: boolean;
  /**
   * reserveShadow[holder * 7 + type]: how many of reserve[holder * 7 + type] were
   * captured on the Shadow (the rest on the Surface). Kept only under sameBoard.
   */
  readonly reserveShadow: Uint8Array;
  /** capturedOn[id]: the board a piece was last captured on (meaningful while it is in a reserve). */
  readonly capturedOn: Uint8Array;
  /**
   * reserve[holder * 7 + type]: pieces of that type `holder` has captured and not
   * deployed. Kept under every ruleset (captures fill it); only recruitment uses it.
   */
  readonly reserve: Uint8Array;
  /** The normalised setup this position started from (for serialisation). */
  readonly initialSetup: PositionSetup;

  /** board[sq] = piece id, or -1 when empty. */
  readonly board: Int8Array;
  /** Per-piece type / owner / square (square -1 = captured). */
  readonly pType: Uint8Array;
  readonly pOwner: Uint8Array;
  readonly pSq: Int16Array;
  /** Who each piece belonged to when the game started (recruitment can change pOwner). */
  readonly originalOwner: Uint8Array;
  readonly pieceCount: number;

  turn: Player;
  /** 1 while the player still has their single shield activation. */
  readonly shieldAvail: Uint8Array;
  /** Owner of the currently active shield, or -1. */
  shieldOwner: number;
  /** The Warden's square when the active shield was raised, or -1. */
  shieldCenter: number;

  /** Consecutive half-moves without a capture or objective-control change. */
  halfmoveClock: number;
  /** Half-moves played since this Position's initial setup. */
  ply: number;

  hashLo: number;
  hashHi: number;
  /** Ply of the most recent irreversible change (capture or shield activation). */
  irreversiblePly: number;
  /** Hash of the position after each ply: index 0 = initial position. */
  readonly histLo: number[];
  readonly histHi: number[];

  /** The recharge part of the hash (kept so it can be swapped as waits run down). */
  private cdLo = 0;
  private cdHi = 0;

  // Undo stacks (one entry per ply).
  private readonly uAbility: number[] = [];
  private readonly uAbilityAt: number[] = [];
  private readonly uMove: number[];
  private readonly uCaptured: number[];
  private readonly uShield: number[];
  private readonly uHalfmove: number[];
  private readonly uIrrev: number[];

  private constructor(rules: RulesConfig, setup: PositionSetup, pieceCount: number) {
    this.rules = rules;
    this.initialSetup = setup;
    this.objectives = Int16Array.from(rules.objectives);
    this.objMask = new Uint8Array(NUM_SQUARES);
    this.objectiveProgress = rules.progressRule !== 'capture';
    this.holdVictory = rules.victory === 'hold';
    this.guardCaptureAll = rules.guardCaptureAll === true;
    this.wardenRange = Math.max(1, rules.wardenRange ?? 1);
    this.shiftGate = rules.shiftGate === true;
    this.elimination = rules.elimination !== false;
    this.nodesToWin = Math.min(rules.objectives.length, rules.nodesToWin ?? rules.objectives.length);
    this.liveCount = new Int8Array(2);
    this.abilityCooldown = rules.abilityCooldown ?? 0;
    this.abilityUsedAt = new Int32Array(6).fill(NEVER);
    for (const o of rules.objectives) this.objMask[o] = 1;
    const recruitment = resolveRecruitment(rules.recruitment);
    this.recruitment = recruitment !== undefined;
    this.deployMask = recruitment ? buildDeploymentMask(recruitment, this.objMask) : new Uint8Array(2 * NUM_SQUARES);
    this.recruitTypes = recruitment ? recruitment.types.reduce<number>((bits, t) => bits | (1 << t), 0) : 0;
    this.recruitOnce = recruitment?.once === true;
    this.sameBoard = recruitment?.sameBoard === true;
    this.reserveShadow = new Uint8Array(2 * RESERVE_KINDS);
    this.capturedOn = new Uint8Array(pieceCount);
    this.gone = new Uint8Array(pieceCount);
    const zoneOf = (p: number) => {
      const out: number[] = [];
      for (let sq = 0; sq < NUM_SQUARES; sq++) if (this.deployMask[p * NUM_SQUARES + sq]) out.push(sq);
      return Int16Array.from(out);
    };
    this.deployList = [zoneOf(0), zoneOf(1)];
    this.reserve = new Uint8Array(2 * RESERVE_KINDS);
    this.board = new Int8Array(NUM_SQUARES).fill(-1);
    this.pieceCount = pieceCount;
    this.pType = new Uint8Array(pieceCount);
    this.pOwner = new Uint8Array(pieceCount);
    this.pSq = new Int16Array(pieceCount).fill(-1);
    this.originalOwner = new Uint8Array(pieceCount);
    this.turn = rules.firstPlayer;
    this.shieldAvail = new Uint8Array(2);
    this.shieldOwner = -1;
    this.shieldCenter = -1;
    this.halfmoveClock = 0;
    this.ply = 0;
    this.hashLo = 0;
    this.hashHi = 0;
    this.irreversiblePly = 0;
    this.histLo = [];
    this.histHi = [];
    this.uMove = [];
    this.uCaptured = [];
    this.uShield = [];
    this.uHalfmove = [];
    this.uIrrev = [];
  }

  /** The official starting position. */
  static initial(rules?: Partial<RulesConfig>): Position {
    return Position.fromSetup({ pieces: startingSetup(rules), rules });
  }

  /** Build an arbitrary position (used by tests, puzzles and analysis tools). */
  static fromSetup(setup: PositionSetup): Position {
    const rules = makeRules(setup.rules);
    const reserves: [ReserveSetup[], ReserveSetup[]] = [
      Array.isArray(setup.reserves?.[0]) ? setup.reserves![0].map(copyReserveEntry) : [],
      Array.isArray(setup.reserves?.[1]) ? setup.reserves![1].map(copyReserveEntry) : [],
    ];
    const total = setup.pieces.length + reserves[0].length + reserves[1].length;
    if (total > MAX_PIECES) throw new Error(`At most ${MAX_PIECES} pieces are supported.`);
    const normalised: PositionSetup = {
      pieces: setup.pieces.map((p) => ({ type: p.type, owner: p.owner, square: p.square })),
      turn: setup.turn ?? rules.firstPlayer,
      shieldAvailable: setup.shieldAvailable ? [setup.shieldAvailable[0], setup.shieldAvailable[1]] : [true, true],
      activeShield: setup.activeShield ? { ...setup.activeShield } : null,
      halfmoveClock: setup.halfmoveClock ?? 0,
      // Only recorded when a reserve holds something, so other setups serialise as before.
      ...(reserves[0].length || reserves[1].length ? { reserves } : {}),
      rules: { ...rules, objectives: [...rules.objectives] },
    };
    const pos = new Position(rules, normalised, total);
    normalised.pieces.forEach((p, id) => {
      if (!isValidSquare(p.square)) throw new Error(`Invalid square ${p.square} for piece ${id}.`);
      if (p.owner !== 0 && p.owner !== 1) throw new Error(`Invalid owner for piece ${id}.`);
      if (p.type < 0 || p.type > PieceType.Ram) throw new Error(`Invalid piece type for piece ${id}.`);
      if (pos.board[p.square] !== -1) throw new Error(`Two pieces placed on square ${p.square}.`);
      pos.board[p.square] = id;
      pos.pType[id] = p.type;
      pos.pOwner[id] = p.owner;
      pos.originalOwner[id] = p.owner;
      pos.pSq[id] = p.square;
      pos.liveCount[p.owner]++;
    });
    // Reserve pieces: captured earlier, so off the boards and still owned by the opponent of their holder.
    let id = normalised.pieces.length;
    for (const holder of [0, 1] as const) {
      for (const entry of reserves[holder]) {
        const { type, board } = typeof entry === 'object' && entry !== null ? entry : { type: entry, board: SURFACE };
        if (!Number.isInteger(type) || type < 0 || type > PieceType.Ram) throw new Error(`Invalid reserve piece type ${type}.`);
        if (board !== SURFACE && board !== SHADOW) throw new Error(`Invalid board ${String(board)} for a reserve piece.`);
        pos.pType[id] = type;
        pos.pOwner[id] = holder ^ 1;
        pos.originalOwner[id] = holder ^ 1;
        pos.pSq[id] = -1;
        pos.capturedOn[id] = board;
        pos.reserve[holder * RESERVE_KINDS + type]++;
        if (pos.sameBoard && board === SHADOW) pos.reserveShadow[holder * RESERVE_KINDS + type]++;
        id++;
      }
    }
    pos.turn = normalised.turn!;
    pos.shieldAvail[0] = normalised.shieldAvailable![0] ? 1 : 0;
    pos.shieldAvail[1] = normalised.shieldAvailable![1] ? 1 : 0;
    const active = normalised.activeShield;
    if (active) {
      if (active.owner === pos.turn) {
        throw new Error('An active shield must belong to the player who is not to move.');
      }
      if (!isValidSquare(active.center)) throw new Error('Invalid shield centre.');
      const atCenter = pos.board[active.center];
      if (atCenter < 0 || pos.pType[atCenter] !== PieceType.Warden || pos.pOwner[atCenter] !== active.owner) {
        throw new Error("An active shield must be centred on its owner's Warden.");
      }
      pos.shieldOwner = active.owner;
      pos.shieldCenter = active.center;
      // A shield in effect means its owner's single charge has been spent.
      pos.shieldAvail[active.owner] = 0;
      normalised.shieldAvailable![active.owner] = false;
    }
    pos.halfmoveClock = normalised.halfmoveClock!;
    [pos.cdLo, pos.cdHi] = pos.cooldownHash();
    const [lo, hi] = pos.computeHash();
    pos.hashLo = lo;
    pos.hashHi = hi;
    pos.histLo.push(lo);
    pos.histHi.push(hi);
    return pos;
  }

  /** Rebuild a position from its setup and move list (e.g. inside a Web Worker). */
  static deserialize(data: SerializedPosition): Position {
    const pos = Position.fromSetup(data.setup);
    for (const m of data.moves) pos.makeMove(m);
    return pos;
  }

  serialize(): SerializedPosition {
    return { setup: this.initialSetup, moves: this.moveList() };
  }

  /** Deep copy, including history and undo stacks. */
  clone(): Position {
    const c = new Position(this.rules, this.initialSetup, this.pieceCount);
    c.board.set(this.board);
    c.pType.set(this.pType);
    c.pOwner.set(this.pOwner);
    c.pSq.set(this.pSq);
    c.originalOwner.set(this.originalOwner);
    c.liveCount.set(this.liveCount);
    c.reserve.set(this.reserve);
    c.reserveShadow.set(this.reserveShadow);
    c.capturedOn.set(this.capturedOn);
    c.gone.set(this.gone);
    c.abilityUsedAt.set(this.abilityUsedAt);
    c.cdLo = this.cdLo;
    c.cdHi = this.cdHi;
    c.uAbility.push(...this.uAbility);
    c.uAbilityAt.push(...this.uAbilityAt);
    c.turn = this.turn;
    c.shieldAvail.set(this.shieldAvail);
    c.shieldOwner = this.shieldOwner;
    c.shieldCenter = this.shieldCenter;
    c.halfmoveClock = this.halfmoveClock;
    c.ply = this.ply;
    c.hashLo = this.hashLo;
    c.hashHi = this.hashHi;
    c.irreversiblePly = this.irreversiblePly;
    c.histLo.push(...this.histLo);
    c.histHi.push(...this.histHi);
    c.uMove.push(...this.uMove);
    c.uCaptured.push(...this.uCaptured);
    c.uShield.push(...this.uShield);
    c.uHalfmove.push(...this.uHalfmove);
    c.uIrrev.push(...this.uIrrev);
    return c;
  }

  /** Recompute the Zobrist hash from scratch (used at setup and by consistency tests). */
  computeHash(): [number, number] {
    let lo = 0;
    let hi = 0;
    for (let id = 0; id < this.pieceCount; id++) {
      const sq = this.pSq[id];
      if (sq < 0) continue;
      const k = pieceKeyIndex(this.pOwner[id], this.pType[id], sq);
      lo ^= PIECE_KEYS_LO[k];
      hi ^= PIECE_KEYS_HI[k];
    }
    if (this.turn === PURPLE) {
      lo ^= SIDE_KEY_LO;
      hi ^= SIDE_KEY_HI;
    }
    for (let p = 0; p < 2; p++) {
      if (this.shieldAvail[p]) {
        lo ^= SHIELD_AVAIL_LO[p];
        hi ^= SHIELD_AVAIL_HI[p];
      }
    }
    if (this.shieldOwner >= 0) {
      const k = this.shieldOwner * NUM_SQUARES + this.shieldCenter;
      lo ^= SHIELD_ACTIVE_LO[k];
      hi ^= SHIELD_ACTIVE_HI[k];
    }
    // Recharging abilities are part of the position: they decide what may be played.
    const [clo, chi] = this.cooldownHash();
    lo ^= clo;
    hi ^= chi;
    // Reserves are part of the position only where they can be deployed.
    if (this.recruitment) {
      for (let holder = 0; holder < 2; holder++) {
        for (let type = 0; type < RESERVE_KINDS; type++) {
          const n = this.reserve[holder * RESERVE_KINDS + type];
          if (n > 0) {
            const k = reserveKeyIndex(holder, type, n);
            lo ^= RESERVE_KEYS_LO[k];
            hi ^= RESERVE_KEYS_HI[k];
          }
          // Where they were captured matters when a recruit returns to that board.
          const s = this.reserveShadow[holder * RESERVE_KINDS + type];
          if (s > 0) {
            const k = reserveKeyIndex(holder, type, s);
            lo ^= RESERVE_SHADOW_KEYS_LO[k];
            hi ^= RESERVE_SHADOW_KEYS_HI[k];
          }
        }
      }
    }
    return [lo | 0, hi | 0];
  }

  /* -------------------------------------------------------------- */
  /* Queries                                                         */
  /* -------------------------------------------------------------- */

  pieceAt(sq: Square): number {
    return this.board[sq];
  }

  piece(id: number): PieceView {
    return { id, type: this.pType[id] as PieceType, owner: this.pOwner[id] as Player, square: this.pSq[id] };
  }

  /** All pieces still on the board. */
  livePieces(): PieceView[] {
    const out: PieceView[] = [];
    for (let id = 0; id < this.pieceCount; id++) if (this.pSq[id] >= 0) out.push(this.piece(id));
    return out;
  }

  /** All captured pieces (square === -1). */
  capturedPieces(): PieceView[] {
    const out: PieceView[] = [];
    for (let id = 0; id < this.pieceCount; id++) if (this.pSq[id] < 0) out.push(this.piece(id));
    return out;
  }

  /**
   * Under the recharge rule: how many more of their own moves `player` must make
   * before `ability` can be used again (0 = ready now, or no recharge rule).
   * Counted from the player's next turn when it is not their turn now.
   */
  abilityWait(player: Player, ability: Ability): number {
    if (this.abilityCooldown === 0) return 0;
    const at = this.abilityUsedAt[player * 3 + ability];
    if (at === NEVER) return 0;
    const turnPly = player === this.turn ? this.ply : this.ply + 1;
    const readyAt = at + 2 * this.abilityCooldown;
    return turnPly >= readyAt ? 0 : (readyAt - turnPly + 1) >> 1;
  }

  /** Can `player` use `ability` on their (next) turn, as far as the recharge rule goes? */
  abilityReady(player: Player, ability: Ability): boolean {
    return this.abilityWait(player, ability) === 0;
  }

  /** The recharge part of the hash: a key per (player, ability) still recharging, by the wait left. */
  cooldownHash(): [number, number] {
    if (this.abilityCooldown === 0) return [0, 0];
    let lo = 0;
    let hi = 0;
    for (let p = 0; p < 2; p++) {
      for (let a = 0; a < 3; a++) {
        const w = this.abilityWait(p as Player, a as Ability);
        if (w > 0) {
          const k = cooldownKeyIndex(p, a, w);
          lo ^= COOLDOWN_KEYS_LO[k];
          hi ^= COOLDOWN_KEYS_HI[k];
        }
      }
    }
    return [lo | 0, hi | 0];
  }

  /** How many pieces of `type` `holder` has in reserve. */
  reserveCount(holder: Player, type: PieceType): number {
    return this.reserve[holder * RESERVE_KINDS + type];
  }

  /** All pieces in `holder`'s reserve. */
  reserveTotal(holder: Player): number {
    let n = 0;
    for (let t = 0; t < RESERVE_KINDS; t++) n += this.reserve[holder * RESERVE_KINDS + t];
    return n;
  }

  /**
   * How many reserve pieces of `type` `holder` could deploy on `board`: all of
   * them, or under sameBoard only those captured on that board.
   */
  reserveOn(holder: Player, type: PieceType, board: Dimension): number {
    const n = this.reserve[holder * RESERVE_KINDS + type];
    if (!this.sameBoard) return n;
    const shadow = this.reserveShadow[holder * RESERVE_KINDS + type];
    return board === SHADOW ? shadow : n - shadow;
  }

  /**
   * The piece a recruitment of `type` by `holder` onto `board` deploys (the
   * lowest id; under sameBoard, one captured on that board), or -1 when there is none.
   */
  reservePieceId(holder: Player, type: PieceType, board?: Dimension): number {
    const anyBoard = board === undefined || !this.sameBoard;
    for (let id = 0; id < this.pieceCount; id++) {
      if (this.pSq[id] < 0 && !this.gone[id] && this.pOwner[id] !== holder && this.pType[id] === type && (anyBoard || this.capturedOn[id] === board)) {
        return id;
      }
    }
    return -1;
  }

  /** Id of `player`'s piece of the given type that is still alive, or -1. */
  findPiece(player: Player, type: PieceType): number {
    for (let id = 0; id < this.pieceCount; id++) {
      if (this.pSq[id] >= 0 && this.pOwner[id] === player && this.pType[id] === type) return id;
    }
    return -1;
  }

  /** Moves played since the initial setup (null moves excluded). */
  moveList(): Move[] {
    return this.uMove.filter((m) => m !== NULL_MOVE_MARKER);
  }

  /** The most recent move, or -1. */
  lastMove(): Move {
    return this.uMove.length ? this.uMove[this.uMove.length - 1] : -1;
  }

  /** Id of the piece captured by the most recent move, or -1. */
  lastCaptured(): number {
    return this.uCaptured.length ? this.uCaptured[this.uCaptured.length - 1] : -1;
  }

  /**
   * How many times the current complete position has occurred (including now).
   * Only positions since the last irreversible change can match.
   */
  repetitionCount(): number {
    let count = 1;
    const lo = this.hashLo;
    const hi = this.hashHi;
    for (let i = this.ply - 2; i >= this.irreversiblePly; i -= 2) {
      if (this.histLo[i] === lo && this.histHi[i] === hi) count++;
    }
    return count;
  }

  /* -------------------------------------------------------------- */
  /* Make / unmake                                                   */
  /* -------------------------------------------------------------- */

  /**
   * Apply a move. The move MUST be legal (generated by moveGeneration or
   * validated by validation.ts) - this method does not re-check legality.
   */
  makeMove(m: Move): void {
    const from = m & 127;
    const to = (m >> 7) & 127;
    const kind = (m >>> 14) & 7;
    const us = this.turn;

    this.uMove.push(m);
    // Ability recharge: remember when this player last used the ability this move uses.
    const ability = kind === MoveKind.Shift ? 0 : kind === MoveKind.Shield ? 1 : kind === MoveKind.Push ? 2 : -1;
    if (this.abilityCooldown > 0 && ability >= 0) {
      const slot = us * 3 + ability;
      this.uAbility.push(slot);
      this.uAbilityAt.push(this.abilityUsedAt[slot]);
      this.abilityUsedAt[slot] = this.ply;
    } else {
      this.uAbility.push(-1);
      this.uAbilityAt.push(0);
    }
    this.uShield.push(
      (this.shieldOwner + 1) | ((this.shieldCenter + 1) << 2) | (this.shieldAvail[0] << 10) | (this.shieldAvail[1] << 11),
    );
    this.uHalfmove.push(this.halfmoveClock);
    this.uIrrev.push(this.irreversiblePly);

    let lo = this.hashLo;
    let hi = this.hashHi;
    let captured = -1;
    let progress = false;

    if (kind === MoveKind.Normal || kind === MoveKind.Shift) {
      const pid = this.board[from];
      const victim = this.board[to];
      if (victim >= 0) {
        captured = victim;
        this.liveCount[this.pOwner[victim]]--;
        const kv = pieceKeyIndex(this.pOwner[victim], this.pType[victim], to);
        lo ^= PIECE_KEYS_LO[kv];
        hi ^= PIECE_KEYS_HI[kv];
        this.pSq[victim] = -1;
        this.capturedOn[victim] = to >> 6;
        progress = true;
        // The captured piece goes into the capturer's reserve, unless it is a recruit and pieces change sides only once.
        if (this.recruitOnce && this.pOwner[victim] !== this.originalOwner[victim]) {
          this.gone[victim] = 1;
        } else {
          const r = us * RESERVE_KINDS + this.pType[victim];
          const n = this.reserve[r];
          if (this.recruitment) {
            if (n > 0) {
              const k0 = reserveKeyIndex(us, this.pType[victim], n);
              lo ^= RESERVE_KEYS_LO[k0];
              hi ^= RESERVE_KEYS_HI[k0];
            }
            const k1 = reserveKeyIndex(us, this.pType[victim], n + 1);
            lo ^= RESERVE_KEYS_LO[k1];
            hi ^= RESERVE_KEYS_HI[k1];
          }
          this.reserve[r] = n + 1;
          if (this.sameBoard && to >> 6 === SHADOW) {
            const s = this.reserveShadow[r];
            if (s > 0) {
              const k0 = reserveKeyIndex(us, this.pType[victim], s);
              lo ^= RESERVE_SHADOW_KEYS_LO[k0];
              hi ^= RESERVE_SHADOW_KEYS_HI[k0];
            }
            const k1 = reserveKeyIndex(us, this.pType[victim], s + 1);
            lo ^= RESERVE_SHADOW_KEYS_LO[k1];
            hi ^= RESERVE_SHADOW_KEYS_HI[k1];
            this.reserveShadow[r] = s + 1;
          }
        }
      }
      const owner = this.pOwner[pid];
      const type = this.pType[pid];
      const k1 = pieceKeyIndex(owner, type, from);
      const k2 = pieceKeyIndex(owner, type, to);
      lo ^= PIECE_KEYS_LO[k1] ^ PIECE_KEYS_LO[k2];
      hi ^= PIECE_KEYS_HI[k1] ^ PIECE_KEYS_HI[k2];
      this.board[from] = -1;
      this.board[to] = pid;
      this.pSq[pid] = to;
      if (this.objectiveProgress && (this.objMask[from] || this.objMask[to])) progress = true;
    } else if (kind === MoveKind.Push) {
      // The Ram stays; the enemy on `to` slides one square further away.
      const pid = this.board[to];
      const dest = pushDestination(from, to);
      const k1 = pieceKeyIndex(this.pOwner[pid], this.pType[pid], to);
      const k2 = pieceKeyIndex(this.pOwner[pid], this.pType[pid], dest);
      lo ^= PIECE_KEYS_LO[k1] ^ PIECE_KEYS_LO[k2];
      hi ^= PIECE_KEYS_HI[k1] ^ PIECE_KEYS_HI[k2];
      this.board[to] = -1;
      this.board[dest] = pid;
      this.pSq[pid] = dest;
      if (this.objectiveProgress && (this.objMask[to] || this.objMask[dest])) progress = true;
    } else if (kind === MoveKind.Recruit) {
      // A reserve piece changes sides and enters on `to`.
      const type = (m >>> 17) & 7;
      const pid = this.reservePieceId(us, type as PieceType, (to >> 6) as Dimension);
      const r = us * RESERVE_KINDS + type;
      const n = this.reserve[r];
      const k0 = reserveKeyIndex(us, type, n);
      lo ^= RESERVE_KEYS_LO[k0];
      hi ^= RESERVE_KEYS_HI[k0];
      if (n > 1) {
        const k1 = reserveKeyIndex(us, type, n - 1);
        lo ^= RESERVE_KEYS_LO[k1];
        hi ^= RESERVE_KEYS_HI[k1];
      }
      this.reserve[r] = n - 1;
      if (this.sameBoard && to >> 6 === SHADOW) {
        const s = this.reserveShadow[r];
        const k2 = reserveKeyIndex(us, type, s);
        lo ^= RESERVE_SHADOW_KEYS_LO[k2];
        hi ^= RESERVE_SHADOW_KEYS_HI[k2];
        if (s > 1) {
          const k3 = reserveKeyIndex(us, type, s - 1);
          lo ^= RESERVE_SHADOW_KEYS_LO[k3];
          hi ^= RESERVE_SHADOW_KEYS_HI[k3];
        }
        this.reserveShadow[r] = s - 1;
      }
      this.pOwner[pid] = us;
      this.pSq[pid] = to;
      this.board[to] = pid;
      this.liveCount[us]++;
      const kp = pieceKeyIndex(us, type, to);
      lo ^= PIECE_KEYS_LO[kp];
      hi ^= PIECE_KEYS_HI[kp];
      if (this.objectiveProgress && this.objMask[to]) progress = true;
    }

    // An active shield always belongs to the opponent of the mover and lasts
    // exactly until the end of this move.
    if (this.shieldOwner >= 0) {
      const k = this.shieldOwner * NUM_SQUARES + this.shieldCenter;
      lo ^= SHIELD_ACTIVE_LO[k];
      hi ^= SHIELD_ACTIVE_HI[k];
      this.shieldOwner = -1;
      this.shieldCenter = -1;
    }

    if (kind === MoveKind.Shield) {
      // Once per match, unless the shield recharges instead.
      if (this.abilityCooldown === 0) {
        lo ^= SHIELD_AVAIL_LO[us];
        hi ^= SHIELD_AVAIL_HI[us];
        this.shieldAvail[us] = 0;
      }
      this.shieldOwner = us;
      this.shieldCenter = from;
      const k = us * NUM_SQUARES + from;
      lo ^= SHIELD_ACTIVE_LO[k];
      hi ^= SHIELD_ACTIVE_HI[k];
    }

    this.uCaptured.push(captured);
    this.halfmoveClock = progress ? 0 : this.halfmoveClock + 1;
    this.ply++;
    // A reserve only shrinks by deploying and only grows by capturing, so a recruitment can never be repeated past either.
    if (captured >= 0 || kind === MoveKind.Shield || kind === MoveKind.Recruit) this.irreversiblePly = this.ply;
    this.turn = (us ^ 1) as Player;
    lo ^= SIDE_KEY_LO;
    hi ^= SIDE_KEY_HI;
    if (this.abilityCooldown > 0) {
      // Every move brings recharging abilities a step nearer: swap the recharge part of the hash.
      const [clo, chi] = this.cooldownHash();
      lo ^= this.cdLo ^ clo;
      hi ^= this.cdHi ^ chi;
      this.cdLo = clo;
      this.cdHi = chi;
    }
    this.hashLo = lo;
    this.hashHi = hi;
    this.histLo.push(lo);
    this.histHi.push(hi);
  }

  /** Undo the most recent makeMove / makeNullMove. */
  unmakeMove(): void {
    const m = this.uMove.pop();
    if (m === undefined) throw new Error('No move to unmake.');
    const captured = this.uCaptured.pop()!;
    const sh = this.uShield.pop()!;
    const slot = this.uAbility.pop()!;
    const at = this.uAbilityAt.pop()!;
    if (slot >= 0) this.abilityUsedAt[slot] = at;
    this.halfmoveClock = this.uHalfmove.pop()!;
    this.irreversiblePly = this.uIrrev.pop()!;
    this.histLo.pop();
    this.histHi.pop();
    this.ply--;
    this.hashLo = this.histLo[this.ply];
    this.hashHi = this.histHi[this.ply];
    this.turn = (this.turn ^ 1) as Player;
    this.shieldOwner = (sh & 3) - 1;
    this.shieldCenter = ((sh >> 2) & 255) - 1;
    this.shieldAvail[0] = (sh >> 10) & 1;
    this.shieldAvail[1] = (sh >> 11) & 1;
    if (this.abilityCooldown > 0) [this.cdLo, this.cdHi] = this.cooldownHash();

    if (m === NULL_MOVE_MARKER) return;
    const kind = (m >>> 14) & 7;
    if (kind === MoveKind.Recruit) {
      // The piece leaves the board, goes back into the reserve and returns to its former owner.
      const to = (m >> 7) & 127;
      const pid = this.board[to];
      const us = this.turn;
      this.board[to] = -1;
      this.pSq[pid] = -1;
      this.pOwner[pid] = us ^ 1;
      this.liveCount[us]--;
      this.reserve[us * RESERVE_KINDS + this.pType[pid]]++;
      if (this.sameBoard && to >> 6 === SHADOW) this.reserveShadow[us * RESERVE_KINDS + this.pType[pid]]++;
      return;
    }
    if (kind === MoveKind.Push) {
      const from = m & 127;
      const to = (m >> 7) & 127;
      const dest = pushDestination(from, to);
      const pid = this.board[dest];
      this.board[dest] = -1;
      this.board[to] = pid;
      this.pSq[pid] = to;
      return;
    }
    if (kind === MoveKind.Normal || kind === MoveKind.Shift) {
      const from = m & 127;
      const to = (m >> 7) & 127;
      const pid = this.board[to];
      this.board[from] = pid;
      this.pSq[pid] = from;
      if (captured >= 0) {
        this.board[to] = captured;
        this.pSq[captured] = to;
        this.liveCount[this.pOwner[captured]]++;
        if (this.gone[captured]) this.gone[captured] = 0;
        else {
          this.reserve[this.turn * RESERVE_KINDS + this.pType[captured]]--;
          if (this.sameBoard && to >> 6 === SHADOW) this.reserveShadow[this.turn * RESERVE_KINDS + this.pType[captured]]--;
        }
      } else {
        this.board[to] = -1;
      }
    }
  }

  /**
   * Search-only "null move" (side to move passes). Never part of real games.
   * Repetition detection does not look across it.
   */
  makeNullMove(): void {
    this.makeMove(PASS_MOVE);
    this.uMove[this.uMove.length - 1] = NULL_MOVE_MARKER;
    this.irreversiblePly = this.ply;
  }
}

/** "Never used" for the recharge rule. */
const NEVER = -1_000_000;

/** A reserve piece in a setup: a type (captured on the Surface), or a type and the board it was captured on. */
export type ReserveSetup = PieceType | { type: PieceType; board: Dimension };

function copyReserveEntry(e: ReserveSetup): ReserveSetup {
  return typeof e === 'object' && e !== null ? { type: e.type, board: e.board } : e;
}

/** Piece types a reserve tracks (Core..Ram). */
const RESERVE_KINDS = 7;

/** Internal marker stored on the undo stack for search null moves. */
const NULL_MOVE_MARKER = -2;
