/**
 * Engine-driven content for the Rules page.
 *
 * Diagrams only say WHERE pieces stand. Every legal destination, blocked square,
 * push, shift, shield zone, notation string and verdict shown in the manual is
 * computed here by the game engine (move generation, validation, victory
 * detection), so the manual cannot drift from the rules the game enforces.
 *
 * Every builder takes the rules of the game the manual describes. Scenarios that
 * involve the objective nodes are anchored on that ruleset's own nodes and on
 * how many of them it takes to win, so a diagram is never drawn for a layout the
 * player is not using.
 */
import { getActiveShield, isProtectedFrom, protectedPieces } from '../../engine/abilities';
import {
  KING_STEPS,
  coordName,
  dimOf,
  fileOf,
  makeSquare,
  mirrorSquare,
  parseSquare,
  pushDestination,
  rankOf,
  squareLabel,
  squareParity,
} from '../../engine/board';
import { resultSummary } from '../../engine/game';
import { Position, makeRules, startingSetup, type PieceSetup } from '../../engine/gameState';
import { getLegalMoves, getLegalMovesFrom, shifterSquare } from '../../engine/moveGeneration';
import { NO_MOVE, moveFrom, moveKind, moveTo, recruitType } from '../../engine/moves';
import { describeMove, moveNotation } from '../../engine/notation';
import { validateAction, validateMove, type ValidationResult } from '../../engine/validation';
import { playableRulesets, type RuleVariant } from '../../engine/variants';
import { controlledCount, findImmediateWin, getTerminalResult, objectiveOwners } from '../../engine/victory';
import {
  Ability,
  BLUE,
  MoveKind,
  PIECE_NAMES,
  PIECE_TYPES,
  PLAYER_NAMES,
  PURPLE,
  PieceType,
  SHADOW,
  SURFACE,
  type Dimension,
  type GameResult,
  type Move,
  type Player,
  type RulesConfig,
  type Square,
} from '../../types/game';

/** Rules a diagram is computed under (the current game's). */
export type DiagramRules = Partial<RulesConfig>;

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

/** "Su:D4" / "Sh:D4" -> square. Throws on a typo so a broken diagram fails loudly. */
export function sq(code: string): Square {
  const s = parseSquare(code);
  if (s < 0) throw new Error(`Rules diagram: invalid square "${code}".`);
  return s;
}

type Placement = readonly [type: PieceType, owner: Player, square: Square | string];

function place(list: readonly Placement[]): PieceSetup[] {
  const pieces = list.map(([type, owner, at]) => ({ type, owner, square: typeof at === 'string' ? sq(at) : at }));
  const seen = new Set<Square>();
  for (const p of pieces) {
    if (seen.has(p.square)) throw new Error(`Rules diagram: two pieces on ${squareLabel(p.square)}.`);
    seen.add(p.square);
  }
  return pieces;
}

/** The live pieces of a position as a setup list (to rebuild it with another side to move). */
function asSetup(pos: Position): PieceSetup[] {
  return pos.livePieces().map((p) => ({ type: p.type, owner: p.owner, square: p.square }));
}

/** Board order: Surface first, then files A-H, then ranks 1-8. */
function squareOrder(a: Square, b: Square): number {
  return dimOf(a) - dimOf(b) || fileOf(a) - fileOf(b) || rankOf(a) - rankOf(b);
}

/** Squares in board order: Surface first, then files A-H, then ranks 1-8. */
export function sortSquares(squares: Iterable<Square>): Square[] {
  return [...squares].sort(squareOrder);
}

/** "A", "A and B", "A, B and C". */
export function joinWords(words: readonly string[]): string {
  if (words.length <= 1) return words.join('');
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

/** "A or B", "A, B or C". */
export function joinOr(words: readonly string[]): string {
  if (words.length <= 1) return words.join('');
  return `${words.slice(0, -1).join(', ')} or ${words[words.length - 1]}`;
}

const NUMBER_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

/** Small counts as words for running text ("three nodes"); larger ones stay numerals. */
export function inWords(n: number): string {
  return NUMBER_WORDS[n] ?? String(n);
}

export function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Coordinates on `home` are written "D4"; squares on the other board get their board name. */
export function squareNames(squares: Iterable<Square>, home: Dimension): string {
  return joinWords(sortSquares(squares).map((s) => (dimOf(s) === home ? coordName(s) : squareLabel(s))));
}

export function plural(n: number, word: string, many = `${word}s`): string {
  return `${n} ${n === 1 ? word : many}`;
}

/** "Blue Tower" for the piece on `s` ("empty" when there is none). */
export function pieceLabel(pos: Position, s: Square): string {
  const id = pos.board[s];
  return id < 0 ? 'empty' : `${PLAYER_NAMES[pos.pOwner[id]]} ${PIECE_NAMES[pos.pType[id]]}`;
}

/** Screen-reader listing of the pieces on one board. */
export function piecesOn(pos: Position, dim: Dimension): string {
  const list = pos
    .livePieces()
    .filter((p) => dimOf(p.square) === dim)
    .sort((a, b) => a.owner - b.owner || a.square - b.square)
    .map((p) => `${PLAYER_NAMES[p.owner]} ${PIECE_NAMES[p.type]} on ${coordName(p.square)}`);
  return list.length ? joinWords(list) : 'no pieces';
}

/* ------------------------------------------------------------------ */
/* What a ruleset asks for                                             */
/* ------------------------------------------------------------------ */

/** How many nodes a player must occupy at once to win, out of how many. */
export interface WinNeed {
  need: number;
  total: number;
}

export function winNeed(rules: DiagramRules): WinNeed {
  const r = makeRules(rules);
  const total = r.objectives.length;
  return { total, need: Math.min(total, r.nodesToWin ?? total) };
}

/** "all four" / "any three of the four". */
export function needPhrase({ need, total }: WinNeed): string {
  return need >= total ? `all ${inWords(total)}` : `any ${inWords(need)} of the ${inWords(total)}`;
}

/**
 * The engine's one-line result, with the node count spelled out when a ruleset
 * needs fewer than all of its nodes (the engine's summary always says "all").
 */
export function verdictText(result: GameResult | null, rules: DiagramRules): string {
  const text = resultSummary(result, rules);
  const { need, total } = winNeed(rules);
  if (result?.reason === 'objectives' && result.winner !== null && need < total) {
    return `${PLAYER_NAMES[result.winner]} wins by occupying ${inWords(need)} of the ${inWords(total)} objective nodes`;
  }
  return text;
}

/* ------------------------------------------------------------------ */
/* Anchoring scenarios on a ruleset's nodes                            */
/* ------------------------------------------------------------------ */

/** The objective nodes of a ruleset, by board. */
export interface NodeLayout {
  surface: Square[];
  shadow: Square[];
}

export function nodeLayout(objectives: readonly Square[]): NodeLayout {
  return {
    surface: sortSquares(objectives.filter((o) => dimOf(o) === SURFACE)),
    shadow: sortSquares(objectives.filter((o) => dimOf(o) === SHADOW)),
  };
}

/** `s` moved `df` files and `dr` ranks on its own board. Throws when that leaves the board. */
function relative(s: Square, df: number, dr: number): Square {
  const f = fileOf(s) + df;
  const r = rankOf(s) + dr;
  if (f < 0 || f > 7 || r < 0 || r > 7) throw new Error(`Rules diagram: no square ${df}/${dr} away from ${squareLabel(s)}.`);
  return makeSquare(dimOf(s), f, r);
}

/** `s` moved `df` files and `dr` ranks, or -1 when that leaves the board. */
function offset(s: Square, df: number, dr: number): Square {
  const f = fileOf(s) + df;
  const r = rankOf(s) + dr;
  return f < 0 || f > 7 || r < 0 || r > 7 ? -1 : makeSquare(dimOf(s), f, r);
}

/** True for the dark squares (A1's colour) - the only squares a Warden ever stands on. */
const isDark = (s: Square) => squareParity(s) === 0;

/** Neighbour offsets tried in order: first toward a side's own home rows, then sideways, then away. */
const TOWARD_BLUE: readonly (readonly [number, number])[] = [
  [-1, -1],
  [0, -1],
  [-1, 0],
  [1, -1],
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
];
const TOWARD_PURPLE = TOWARD_BLUE.map(([df, dr]) => [df, -dr] as const);

/** A dark square next to `s` that `ok` accepts (diagonal steps never change square colour). */
function wardenSquareNear(s: Square, order: readonly (readonly [number, number])[], ok: (c: Square) => boolean = () => true): Square {
  for (const [df, dr] of order) {
    const c = offset(s, df, dr);
    if (c >= 0 && isDark(c) && ok(c)) return c;
  }
  throw new Error(`Rules diagram: no free dark square next to ${squareLabel(s)}.`);
}

/**
 * Places the pieces of a diagram. Refuses two pieces on one square, and picks
 * node holders the way a real army could: each side has one piece of a type per
 * board, and a Warden only ever stands on dark squares.
 */
class Cast {
  private readonly list: PieceSetup[] = [];
  private readonly taken = new Set<Square>();
  private readonly used = new Set<string>();
  private readonly holders: Record<Dimension, readonly PieceType[]>;

  constructor(rules: DiagramRules) {
    const ram = makeRules(rules).rams ? [PieceType.Ram] : [];
    this.holders = {
      [SURFACE]: [PieceType.Guard, PieceType.Core, PieceType.Lancer, PieceType.Tower, ...ram],
      [SHADOW]: [PieceType.Warden, PieceType.Guard, PieceType.Lancer, ...ram],
    } as Record<Dimension, readonly PieceType[]>;
  }

  free(s: Square): boolean {
    return s >= 0 && !this.taken.has(s);
  }

  put(type: PieceType, owner: Player, at: Square | string): Square {
    const square = typeof at === 'string' ? sq(at) : at;
    if (this.taken.has(square)) throw new Error(`Rules diagram: two pieces on ${squareLabel(square)}.`);
    this.taken.add(square);
    this.used.add(`${owner}:${dimOf(square)}:${type}`);
    this.list.push({ type, owner, square });
    return square;
  }

  /** Occupy `node` with the first natural holder `owner` has not used on that board yet. */
  hold(owner: Player, node: Square): void {
    const options = this.holders[dimOf(node)].filter((t) => t !== PieceType.Warden || isDark(node));
    const type = options.find((t) => !this.used.has(`${owner}:${dimOf(node)}:${t}`)) ?? options[0];
    this.put(type, owner, node);
  }

  pieces(): PieceSetup[] {
    return this.list.map((p) => ({ ...p }));
  }
}

/* ------------------------------------------------------------------ */
/* Starting armies                                                     */
/* ------------------------------------------------------------------ */

/** Piece types that take part in a game under these rules, in reference order (the Ram only when the rules include it). */
export function pieceTypesIn(rules: DiagramRules): PieceType[] {
  const present = new Set(startingSetup(rules).map((p) => p.type));
  return PIECE_TYPES.filter((t) => present.has(t));
}

/** Where each player's pieces of a type start under these rules. */
export function startingSquares(type: PieceType, rules: DiagramRules): PieceSetup[] {
  return startingSetup(rules).filter((p) => p.type === type);
}

/** Pieces each side starts with, and how they divide between the boards (Blue's army; Purple's mirrors it). */
export function armySize(rules: DiagramRules): { total: number; surface: number; shadow: number } {
  const blue = startingSetup(rules).filter((p) => p.owner === BLUE);
  const surface = blue.filter((p) => dimOf(p.square) === SURFACE).length;
  return { total: blue.length, surface, shadow: blue.length - surface };
}

/** How many pieces of a type each side starts with. */
export function perSide(type: PieceType, rules: DiagramRules): number {
  return startingSetup(rules).filter((p) => p.owner === BLUE && p.type === type).length;
}

/**
 * Wardens move diagonally, so they keep their square colour forever (a shift
 * keeps the coordinate, so it keeps the colour too). Reports whether both
 * Wardens start on dark squares, and which nodes on each board share that colour.
 */
export function wardenColourFacts(rules: DiagramRules): {
  startsDark: boolean;
  /** True when every Shadow node is a dark square, so a Warden can occupy any of them. */
  nodeSameColour: boolean;
  nodes: Square[];
  /** Nodes on the other board a Warden could occupy after crossing (Shifter gate only). */
  surfaceReachable: Square[];
} {
  const r = makeRules(rules);
  const wardens = startingSetup(rules).filter((p) => p.type === PieceType.Warden);
  const { shadow, surface } = nodeLayout(r.objectives);
  const sameColour = (o: Square) => wardens.every((w) => squareParity(w.square) === squareParity(o));
  return {
    startsDark: wardens.length > 0 && wardens.every((w) => isDark(w.square)),
    nodeSameColour: shadow.length > 0 && shadow.every(sameColour),
    nodes: shadow,
    surfaceReachable: r.shiftGate ? surface.filter(sameColour) : [],
  };
}

/* ------------------------------------------------------------------ */
/* Piece analysis                                                      */
/* ------------------------------------------------------------------ */

/** A push the engine allows: the enemy on `target` would be driven onto `to`. */
export interface PushOption {
  target: Square;
  to: Square;
}

/** An adjacent enemy the Ram may not push, with the engine's explanation. */
export interface RefusedPush {
  target: Square;
  reason: string;
}

export interface PieceAnalysis {
  focus: Square;
  type: PieceType;
  owner: Player;
  /** Legal destinations on the piece's own board (empty squares and captures). */
  moves: Square[];
  /** The subset of `moves` that capture an enemy piece. */
  captures: Square[];
  /** Legal dimension-shift destination (the Shifter, or a piece beside it under the Shifter gate). */
  shift: Square | null;
  /**
   * Squares in the piece's movement pattern (as it would move on an empty board)
   * that it may NOT use here: blocked paths, own pieces, shielded enemies, an
   * occupied shift destination.
   */
  blocked: Square[];
  /** True if the piece could raise a shield right now (Warden only). */
  canShield: boolean;
  /** Legal Ram pushes, from the engine's Push moves. */
  pushes: PushOption[];
  /** Adjacent enemies a Ram could not push, with the validator's reason. */
  refusedPushes: RefusedPush[];
}

function classify(moves: readonly Move[]): { moves: Square[]; shift: Square | null; canShield: boolean; pushes: PushOption[] } {
  const out = { moves: [] as Square[], shift: null as Square | null, canShield: false, pushes: [] as PushOption[] };
  for (const m of moves) {
    const kind = moveKind(m);
    if (kind === MoveKind.Shield) out.canShield = true;
    else if (kind === MoveKind.Shift) out.shift = moveTo(m);
    else if (kind === MoveKind.Push) out.pushes.push({ target: moveTo(m), to: pushDestination(moveFrom(m), moveTo(m)) });
    else if (kind === MoveKind.Normal) out.moves.push(moveTo(m));
  }
  return out;
}

/**
 * Ask the engine what the piece on `focus` may do in `pos` (its owner must be to
 * move to have any legal actions), and compare that with the same piece alone on
 * an empty board to find the squares it is prevented from using.
 */
export function analyzePiece(pos: Position, focus: Square): PieceAnalysis {
  const id = pos.board[focus];
  if (id < 0) throw new Error(`Rules diagram: no piece on ${squareLabel(focus)}.`);
  const type = pos.pType[id] as PieceType;
  const owner = pos.pOwner[id] as Player;
  const toMove = pos.turn === owner;
  const actual = classify(toMove ? getLegalMovesFrom(pos, focus) : []);
  const lone = Position.fromSetup({ pieces: [{ type, owner, square: focus }], turn: owner, rules: pos.rules });
  const pattern = classify(getLegalMovesFrom(lone, focus));
  const reachable = new Set<Square>(actual.moves);
  if (actual.shift !== null) reachable.add(actual.shift);
  const patternSquares = pattern.shift !== null ? [...pattern.moves, pattern.shift] : pattern.moves;

  // Every adjacent enemy a Ram cannot push, explained by the validator.
  const refusedPushes: RefusedPush[] = [];
  if (type === PieceType.Ram && toMove) {
    const pushed = new Set(actual.pushes.map((p) => p.target));
    for (const target of sortSquares(KING_STEPS[focus])) {
      const occ = pos.board[target];
      if (occ < 0 || pos.pOwner[occ] === owner || pushed.has(target)) continue;
      const check = validateAction(pos, { type: 'push', from: focus, target });
      if (!check.legal) refusedPushes.push({ target, reason: check.reason });
    }
  }

  return {
    focus,
    type,
    owner,
    moves: sortSquares(actual.moves),
    captures: sortSquares(actual.moves.filter((s) => pos.board[s] >= 0)),
    shift: actual.shift,
    blocked: sortSquares(patternSquares.filter((s) => !reachable.has(s))),
    canShield: actual.canShield,
    pushes: [...actual.pushes].sort((a, b) => squareOrder(a.target, b.target)),
    refusedPushes,
  };
}

/** Legal destinations that are empty squares (drawn as dots; captures are ringed instead). */
export function quietMoves(a: PieceAnalysis): Square[] {
  return a.moves.filter((s) => !a.captures.includes(s));
}

/** "C4 to B4 and E5 to F6". */
export function pushList(pushes: readonly PushOption[]): string {
  return joinWords(pushes.map((p) => `${coordName(p.target)} to ${coordName(p.to)}`));
}

/** "8 legal moves · 1 capture (E3) · C5 and C6 blocked · shift to Surface E5 · 2 pushes (C4 to B4, E5 to F6)". */
export function analysisSummary(a: PieceAnalysis): string {
  const home = dimOf(a.focus);
  const parts: string[] = [plural(a.moves.length, 'legal move')];
  if (a.captures.length) parts.push(`${plural(a.captures.length, 'capture')} (${squareNames(a.captures, home)})`);
  if (a.blocked.length) parts.push(`${squareNames(a.blocked, home)} blocked`);
  if (a.shift !== null) parts.push(`shift to ${squareLabel(a.shift)}`);
  if (a.pushes.length) parts.push(`${plural(a.pushes.length, 'push', 'pushes')} (${pushList(a.pushes)})`);
  return parts.join(' · ');
}

/** Long, screen-reader friendly description of an analysed piece. */
function analysisSentence(pos: Position, a: PieceAnalysis): string {
  const home = dimOf(a.focus);
  const others = pos
    .livePieces()
    .filter((p) => p.square !== a.focus)
    .map((p) => `${PLAYER_NAMES[p.owner]} ${PIECE_NAMES[p.type]} on ${squareLabel(p.square)}`);
  const parts = [
    `${PLAYER_NAMES[a.owner]} ${PIECE_NAMES[a.type]} on ${squareLabel(a.focus)}.`,
    others.length ? `Other pieces: ${joinWords(others)}.` : 'No other pieces.',
    a.moves.length ? `Legal moves: ${squareNames(a.moves, home)}.` : 'No legal moves.',
  ];
  if (a.captures.length) parts.push(`Captures: ${squareNames(a.captures, home)}.`);
  if (a.blocked.length) parts.push(`Not allowed: ${squareNames(a.blocked, home)}.`);
  if (a.shift !== null) parts.push(`Can shift to ${squareLabel(a.shift)}.`);
  if (a.pushes.length) {
    parts.push(
      `Can push ${joinWords(a.pushes.map((p) => `the ${pieceLabel(pos, p.target)} from ${coordName(p.target)} to ${coordName(p.to)}`))}.`,
    );
  }
  for (const r of a.refusedPushes) parts.push(`Cannot push the ${pieceLabel(pos, r.target)} on ${coordName(r.target)}: ${r.reason}`);
  return parts.join(' ');
}

/* ------------------------------------------------------------------ */
/* Piece diagrams (section: The pieces)                                */
/* ------------------------------------------------------------------ */

/** Where the pieces stand in each piece's diagram. The first entry is the piece being explained. */
const PIECE_DIAGRAM_SETUPS: Record<PieceType, readonly Placement[]> = {
  [PieceType.Core]: [[PieceType.Core, BLUE, 'Su:D4']],
  [PieceType.Guard]: [[PieceType.Guard, BLUE, 'Sh:E4']],
  [PieceType.Tower]: [
    [PieceType.Tower, BLUE, 'Su:C3'],
    [PieceType.Guard, BLUE, 'Su:C5'],
    [PieceType.Lancer, PURPLE, 'Su:E3'],
  ],
  [PieceType.Lancer]: [
    [PieceType.Lancer, BLUE, 'Sh:D5'],
    [PieceType.Guard, BLUE, 'Sh:D6'],
    [PieceType.Guard, PURPLE, 'Sh:E5'],
    [PieceType.Shifter, PURPLE, 'Sh:C4'],
    [PieceType.Lancer, PURPLE, 'Sh:F6'],
  ],
  [PieceType.Shifter]: [
    [PieceType.Shifter, BLUE, 'Sh:E5'],
    [PieceType.Guard, PURPLE, 'Sh:F6'],
  ],
  [PieceType.Warden]: [[PieceType.Warden, BLUE, 'Sh:E5']],
  // Two enemies it can push (straight and diagonally), one it cannot (the square
  // behind is taken) and a friend it can neither move onto nor push.
  [PieceType.Ram]: [
    [PieceType.Ram, BLUE, 'Su:D4'],
    [PieceType.Guard, PURPLE, 'Su:E5'],
    [PieceType.Tower, PURPLE, 'Su:C4'],
    [PieceType.Lancer, PURPLE, 'Su:D5'],
    [PieceType.Core, PURPLE, 'Su:D6'],
    [PieceType.Guard, BLUE, 'Su:E3'],
  ],
};

export interface PieceDiagram {
  type: PieceType;
  position: Position;
  /** Board the explained piece stands on. */
  board: Dimension;
  analysis: PieceAnalysis;
  caption: string;
  ariaLabel: string;
}

export function buildPieceDiagram(type: PieceType, rules: DiagramRules): PieceDiagram {
  const pieces = place(PIECE_DIAGRAM_SETUPS[type]);
  const focus = pieces[0].square;
  const position = Position.fromSetup({ pieces, turn: pieces[0].owner, rules });
  const analysis = analyzePiece(position, focus);
  return {
    type,
    position,
    board: dimOf(focus),
    analysis,
    caption: `${PIECE_NAMES[type]} on ${squareLabel(focus)}: ${analysisSummary(analysis)}.`,
    ariaLabel: `Movement diagram. ${analysisSentence(position, analysis)}`,
  };
}

/** One diagram for every piece type in the game under these rules. */
export function buildPieceDiagrams(rules: DiagramRules): PieceDiagram[] {
  return pieceTypesIn(rules).map((type) => buildPieceDiagram(type, rules));
}

/* ------------------------------------------------------------------ */
/* The Ram's push, before and after                                    */
/* ------------------------------------------------------------------ */

export interface PushDemo {
  before: Position;
  after: Position;
  ram: Square;
  target: Square;
  to: Square;
  /** The Ram's options in the position before (its push is among them). */
  analysis: PieceAnalysis;
  pushed: { type: PieceType; owner: Player };
  notation: string;
  description: string;
  /** "Surface E4: Purple → empty" for every node whose occupant changed. */
  nodeChanges: string[];
  clockBefore: number;
  clockAfter: number;
  /** The same Ram could have captured instead (Rams capture like a Core). */
  couldCapture: boolean;
}

/**
 * A Blue Ram one square diagonally below a Surface node pushes the Purple Guard
 * standing on it one square further: the node is empty again and the Guard is
 * still in play.
 */
export interface RecruitDemo {
  before: Position;
  after: Position;
  /** Blue's reserve before the recruitment, and Purple's. */
  reserves: [{ type: PieceType; count: number }[], { type: PieceType; count: number }[]];
  /** The piece recruited and where it entered. */
  type: PieceType;
  to: Square;
  /** Every square that piece could have been deployed on (both boards unless it must return to its own). */
  targets: Square[];
  /** A recruit returns to the board it was captured on. */
  sameBoard: boolean;
  notation: string;
  description: string;
  /** A node the recruit can move onto on Blue's next turn, if any. */
  reaches: Square | null;
}

/**
 * Recruitment under these rules (null without it): a game in progress from the
 * real starting armies, in which Blue has captured Purple's Surface Tower and
 * Guard and Purple has captured Blue's Shadow Lancer. Blue deploys the Tower,
 * on the first legal square from which it can reach a node next turn (under
 * sameBoard, only on the Surface, where it was captured).
 */
export function buildRecruitDemo(rules: DiagramRules): RecruitDemo | null {
  const r = makeRules(rules);
  if (!r.recruitment) return null;
  const setup = startingSetup(rules);
  const takeOut = (owner: Player, type: PieceType, dim: Dimension) => {
    const i = setup.findIndex((p) => p.owner === owner && p.type === type && dimOf(p.square) === dim);
    if (i < 0) throw new Error('Rules diagram: a piece of the recruitment example is missing.');
    setup.splice(i, 1);
  };
  takeOut(PURPLE, PieceType.Tower, SURFACE);
  takeOut(PURPLE, PieceType.Guard, SURFACE);
  takeOut(BLUE, PieceType.Lancer, SHADOW);
  const before = Position.fromSetup({ pieces: setup, rules: r, turn: BLUE, reserves: [
      [
        { type: PieceType.Tower, board: SURFACE },
        { type: PieceType.Guard, board: SURFACE },
      ],
      [{ type: PieceType.Lancer, board: SHADOW }],
    ],
  });
  const type = PieceType.Tower;
  const options = getLegalMoves(before).filter((m) => moveKind(m) === MoveKind.Recruit && recruitType(m) === type);
  if (options.length === 0) throw new Error('Rules diagram: no square to deploy the recruit on.');
  // The first square (on the Surface first) from which the recruit reaches a node next turn.
  const reachOf = (m: Move): Square | null => {
    const probe = before.clone();
    probe.makeMove(m);
    probe.makeNullMove();
    const hit = getLegalMovesFrom(probe, moveTo(m)).find((x) => probe.objMask[moveTo(x)] === 1 && probe.board[moveTo(x)] < 0);
    return hit === undefined ? null : moveTo(hit);
  };
  const ordered = [...options].sort((a, b) => moveTo(a) - moveTo(b));
  const chosen = ordered.find((m) => reachOf(m) !== null) ?? ordered[0];
  const after = before.clone();
  after.makeMove(chosen);
  const reserveList = (pos: Position, holder: Player) =>
    PIECE_TYPES.filter((t) => pos.reserveCount(holder, t) > 0).map((t) => ({ type: t, count: pos.reserveCount(holder, t) }));
  return {
    before,
    after,
    reserves: [reserveList(before, BLUE), reserveList(before, PURPLE)],
    type,
    to: moveTo(chosen),
    targets: sortSquares(options.map(moveTo)),
    sameBoard: before.sameBoard,
    notation: moveNotation(before, chosen),
    description: describeMove(before, chosen),
    reaches: reachOf(chosen),
  };
}

export function buildPushDemo(rules: DiagramRules): PushDemo {
  const { surface } = nodeLayout(makeRules(rules).objectives);
  // The node nearest Blue's side with room for the Ram below it and an empty square beyond.
  const node =
    [...surface].sort((a, b) => rankOf(a) - rankOf(b) || fileOf(b) - fileOf(a)).find((n) => offset(n, -1, -1) >= 0 && offset(n, 1, 1) >= 0) ??
    sq('Su:E4');
  const ram = relative(node, -1, -1);
  const before = Position.fromSetup({
    pieces: place([
      [PieceType.Ram, BLUE, ram],
      [PieceType.Guard, PURPLE, node],
      [PieceType.Core, PURPLE, 'Su:C8'],
      [PieceType.Core, BLUE, 'Su:F1'],
    ]),
    turn: BLUE,
    halfmoveClock: 12,
    rules,
  });
  const analysis = analyzePiece(before, ram);
  const check = validateAction(before, { type: 'push', from: ram, target: node });
  if (!check.legal) throw new Error(`Rules diagram: ${check.reason}`);
  const after = before.clone();
  after.makeMove(check.move);
  const victim = before.board[node];
  const was = objectiveOwners(before);
  const now = objectiveOwners(after);
  const ownerName = (o: Player | -1) => (o === -1 ? 'empty' : PLAYER_NAMES[o]);
  return {
    before,
    after,
    ram,
    target: node,
    to: pushDestination(ram, node),
    analysis,
    pushed: { type: before.pType[victim] as PieceType, owner: before.pOwner[victim] as Player },
    notation: moveNotation(before, check.move),
    description: describeMove(before, check.move),
    nodeChanges: before.rules.objectives
      .map((o, i) => (was[i] !== now[i] ? `${squareLabel(o)}: ${ownerName(was[i])} → ${ownerName(now[i])}` : null))
      .filter((s): s is string => s !== null),
    clockBefore: before.halfmoveClock,
    clockAfter: after.halfmoveClock,
    couldCapture: analysis.captures.includes(node),
  };
}

/* ------------------------------------------------------------------ */
/* Boards, coordinates and setup                                       */
/* ------------------------------------------------------------------ */

/** Coordinates offered in the "same name, different square" plate: the nodes' own, then two home squares. */
export function coordinateExamples(objectives: readonly Square[]): string[] {
  const names = [...new Set(sortSquares(objectives.map((o) => o & 63)).map(coordName))];
  for (const extra of ['F1', 'C8']) if (!names.includes(extra)) names.push(extra);
  return names.slice(0, 6);
}

/** "Blue Core", "an empty objective node", ... */
export function squareContents(pos: Position, s: Square): string {
  const id = pos.board[s];
  const node = pos.objMask[s] === 1;
  if (id >= 0) return `${pieceLabel(pos, s)}${node ? ' on an objective node' : ''}`;
  return node ? 'an empty objective node' : 'an empty square';
}

/** One of Blue's starting Wardens and what its square colour lets it do (Purple's mirror it). */
export interface WardenFact {
  square: Square;
  board: Dimension;
  dark: boolean;
  /** Nodes on its own board of its colour: the ones it can ever occupy there. */
  ownNodes: Square[];
  /** Nodes on the other board of its colour, reachable after crossing (Shifter gate only). */
  otherNodes: Square[];
  /** Purple's matching Warden: the same square turned a half-turn (same colour), or null when the setup is not symmetric. */
  twin: Square | null;
  /** Every node on its own board. */
  boardNodes: Square[];
}

/** Blue's starting Wardens, each with the nodes its square colour allows. */
export function wardenFacts(rules: DiagramRules): WardenFact[] {
  const r = makeRules(rules);
  return startingSetup(rules)
    .filter((p) => p.owner === BLUE && p.type === PieceType.Warden)
    .map((w) => {
      const same = (o: Square) => squareParity(o) === squareParity(w.square);
      const board = dimOf(w.square);
      const twin = rotated(w.square);
      return {
        square: w.square,
        board,
        twin: startingSetup(rules).some((p) => p.owner === PURPLE && p.type === PieceType.Warden && p.square === twin) ? twin : null,
        boardNodes: sortSquares(r.objectives.filter((o) => dimOf(o) === board)),
        dark: isDark(w.square),
        ownNodes: sortSquares(r.objectives.filter((o) => dimOf(o) === board && same(o))),
        otherNodes: r.shiftGate ? sortSquares(r.objectives.filter((o) => dimOf(o) !== board && same(o))) : [],
      };
    });
}

export interface StartingEntry {
  type: PieceType;
  /** Starting squares by board: [Surface, Shadow]. */
  squares: [Square[], Square[]];
}

/** One player's starting squares, by piece type (only the types in this ruleset's armies). */
export function startingLayout(player: Player, rules: DiagramRules): StartingEntry[] {
  const setup = startingSetup(rules);
  return pieceTypesIn(rules).map((type) => {
    const mine = setup.filter((p) => p.owner === player && p.type === type).map((p) => p.square);
    return {
      type,
      squares: [sortSquares(mine.filter((s) => dimOf(s) === 0)), sortSquares(mine.filter((s) => dimOf(s) === 1))],
    };
  });
}

/** The square `s` maps to when its board is rotated 180 degrees. */
function rotated(s: Square): Square {
  return makeSquare(dimOf(s), 7 - fileOf(s), 7 - rankOf(s));
}

/** True when Purple's setup is Blue's rotated 180 degrees on each board. */
export function setupIsPointSymmetric(rules: DiagramRules): boolean {
  const setup = startingSetup(rules);
  return setup
    .filter((p) => p.owner === BLUE)
    .every((b) => setup.some((p) => p.owner === PURPLE && p.type === b.type && p.square === rotated(b.square)));
}

/** Example pairs of Blue pieces and their rotated Purple twins, e.g. "Tower A1 ↔ H8". */
export function symmetryExamples(rules: DiagramRules, count = 2): string[] {
  return startingSetup(rules)
    .filter((p) => p.owner === BLUE)
    .slice(0, count)
    .map((b) => `${PIECE_NAMES[b.type]} ${coordName(b.square)} ↔ ${coordName(rotated(b.square))}`);
}

/** "1 Core, 2 Guards, ..." for one player's starting army. */
export function armyComposition(player: Player, rules: DiagramRules): string {
  const setup = startingSetup(rules);
  return joinWords(
    pieceTypesIn(rules).map((t) => plural(setup.filter((p) => p.owner === player && p.type === t).length, PIECE_NAMES[t])),
  );
}

/** Piece types grouped by the board(s) they start on (Blue's setup; Purple's mirrors it). */
export function homeBoards(rules: DiagramRules): { surface: PieceType[]; shadow: PieceType[]; both: PieceType[] } {
  const setup = startingSetup(rules);
  const out = { surface: [] as PieceType[], shadow: [] as PieceType[], both: [] as PieceType[] };
  for (const t of pieceTypesIn(rules)) {
    const dims = new Set(setup.filter((p) => p.owner === BLUE && p.type === t).map((p) => dimOf(p.square)));
    if (dims.size === 2) out.both.push(t);
    else if (dims.has(0)) out.surface.push(t);
    else if (dims.has(1)) out.shadow.push(t);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Rulesets                                                            */
/* ------------------------------------------------------------------ */

export interface RulesetFacts {
  variant: RuleVariant;
  rules: RulesConfig;
  layout: NodeLayout;
  captureOnlyCounter: boolean;
  /** Nodes needed at once to win, out of `total`. */
  need: number;
  total: number;
  /** Shifter gate: pieces beside their own Shifter may cross too. */
  gate: boolean;
  /** Capturing every enemy piece wins. */
  elimination: boolean;
  /** Pieces each side starts with, and how many of them are Rams and Wardens. */
  perSide: number;
  ramsPerSide: number;
  wardensPerSide: number;
  /** True when the armies start in the Standard formation rather than on the brief's squares. */
  formation: boolean;
  /** Captured pieces can be recruited. */
  recruitment: boolean;
}

export function rulesetFacts(variant: RuleVariant): RulesetFacts {
  const rules = makeRules(variant.rules);
  const { need, total } = winNeed(rules);
  return {
    variant,
    rules,
    layout: nodeLayout(rules.objectives),
    captureOnlyCounter: rules.progressRule === 'capture',
    need,
    total,
    gate: rules.shiftGate === true,
    elimination: rules.elimination !== false,
    perSide: armySize(rules).total,
    ramsPerSide: perSide(PieceType.Ram, rules),
    wardensPerSide: perSide(PieceType.Warden, rules),
    formation: rules.formation === 'standard',
    recruitment: rules.recruitment !== undefined,
  };
}

/** The rulesets offered for play, with the rules the engine actually builds for each. */
export function playableRulesetFacts(): RulesetFacts[] {
  return playableRulesets().map(rulesetFacts);
}

/**
 * A ruleset's name as a phrase with "rules" in it: "Original rules" stays as it
 * is; "Standard" -> "Standard rules"; "Standard, any three nodes" -> "Standard
 * rules (any three nodes)".
 */
export function rulesLabel(name: string): string {
  if (/\brules$/i.test(name)) return name;
  const [head, ...rest] = name.split(', ');
  return rest.length ? `${head} rules (${rest.join(', ')})` : `${name} rules`;
}

/**
 * Several rulesets in running text, after "the": versions of one ruleset become
 * "Standard rules (both versions)"; otherwise "Standard rules and the Original rules".
 */
export function rulesGroupLabel(variants: readonly RuleVariant[]): string {
  if (variants.length === 1) return rulesLabel(variants[0].name);
  const heads = new Set(variants.map((v) => v.name.split(', ')[0]));
  if (heads.size === 1) return `${rulesLabel([...heads][0])} (${variants.length === 2 ? 'both versions' : 'all versions'})`;
  return joinWords(variants.map((v, i) => (i === 0 ? rulesLabel(v.name) : `the ${rulesLabel(v.name)}`)));
}

/**
 * A short name for several rulesets at once: versions of one ruleset ("Standard",
 * "Standard, any three nodes") become "Standard (both versions)"; otherwise the
 * names are listed.
 */
export function rulesetGroupName(variants: readonly RuleVariant[]): string {
  if (variants.length === 1) return variants[0].name;
  const heads = new Set(variants.map((v) => v.name.split(', ')[0]));
  if (heads.size === 1) return `${[...heads][0]} (${variants.length === 2 ? 'both versions' : 'all versions'})`;
  return joinWords(variants.map((v) => v.name));
}

/** What every playable ruleset has in common, checked against the engine rather than assumed. */
export function sharedRulesetFacts(list: readonly RulesetFacts[]): {
  setup: boolean;
  movement: boolean;
  firstPlayer: Player | null;
  immediateWin: boolean;
  elimination: boolean;
  repetitionLimit: number | null;
  noProgressLimit: number | null;
} {
  const same = <T,>(pick: (r: RulesConfig) => T): T | null => {
    const values = list.map((f) => pick(f.rules));
    return values.every((v) => v === values[0]) ? values[0] : null;
  };
  const setupKey = (r: RulesConfig) =>
    JSON.stringify(
      Position.initial(r)
        .livePieces()
        .map((p) => [p.type, p.owner, p.square]),
    );
  return {
    setup: same(setupKey) !== null,
    movement: list.every((f) => !f.rules.guardCaptureAll && (f.rules.wardenRange ?? 1) === 1),
    firstPlayer: same((r) => r.firstPlayer),
    immediateWin: list.every((f) => (f.rules.victory ?? 'immediate') === 'immediate'),
    elimination: list.every((f) => f.elimination),
    repetitionLimit: same((r) => r.repetitionLimit),
    noProgressLimit: same((r) => r.noProgressLimit),
  };
}

/* ------------------------------------------------------------------ */
/* Dimension shift demo                                                */
/* ------------------------------------------------------------------ */

export interface ShiftDemo {
  before: Position;
  from: Square;
  to: Square;
  /** Nodes Blue holds before the shift. */
  held: Square[];
  need: number;
  total: number;
  analysis: PieceAnalysis;
  check: ValidationResult;
  after: Position | null;
  notation: string | null;
  description: string | null;
  result: GameResult | null;
  resultText: string | null;
}

/**
 * Blue is one node short of a win; its Shifter waits on the other board, on the
 * coordinate of a node it still needs. `blocked` puts a Purple Guard on that node.
 */
export function buildShiftDemo(blocked: boolean, rules: DiagramRules): ShiftDemo {
  const nodes = makeRules(rules).objectives;
  const { need, total } = winNeed(rules);
  // The node must have a non-node twin for the Shifter to wait on (prefer a Surface node).
  const candidates = sortSquares(nodes.filter((n) => !nodes.includes(mirrorSquare(n))));
  const to = candidates.find((n) => dimOf(n) === SURFACE) ?? candidates[0];
  if (to === undefined) throw new Error('Rules diagram: no node can be reached by a shift in this ruleset.');
  const from = mirrorSquare(to);
  // Blue already holds one node fewer than it needs: Surface nodes first, then the Shadow's.
  const held = sortSquares(nodes.filter((n) => n !== to)).slice(0, need - 1);
  const cast = new Cast(rules);
  cast.put(PieceType.Shifter, BLUE, from);
  for (const n of held) cast.hold(BLUE, n);
  cast.put(PieceType.Core, PURPLE, 'Su:F6');
  cast.put(PieceType.Guard, PURPLE, blocked ? to : 'Su:F7');
  cast.put(PieceType.Lancer, PURPLE, 'Sh:G7');
  const before = Position.fromSetup({ pieces: cast.pieces(), turn: BLUE, rules });
  const analysis = analyzePiece(before, from);
  const check = validateMove(before, from, to);
  const base = { before, from, to, held, need, total, analysis, check };
  if (!check.legal) return { ...base, after: null, notation: null, description: null, result: null, resultText: null };
  const after = before.clone();
  after.makeMove(check.move);
  const result = getTerminalResult(after);
  return {
    ...base,
    after,
    notation: moveNotation(before, check.move, result !== null && result.winner === BLUE),
    description: describeMove(before, check.move),
    result,
    resultText: result ? verdictText(result, rules) : null,
  };
}

/* ------------------------------------------------------------------ */
/* The Shifter gate                                                    */
/* ------------------------------------------------------------------ */

export interface GateCandidate {
  square: Square;
  type: PieceType;
  owner: Player;
  /** The identical square on the other board. */
  to: Square;
  /** Stands on one of the eight squares around its own Shifter. */
  beside: boolean;
  /** The engine's verdict on crossing (validated with the piece's owner to move). */
  check: ValidationResult;
}

export interface GateDemo {
  position: Position;
  shifter: Square;
  /** The squares around the Shifter, on its board: the gate. */
  gate: Square[];
  /** Every piece on the Shifter's board, with the engine's verdict on crossing. */
  candidates: GateCandidate[];
  /** Legal crossings by Blue: destination squares on the other board. */
  crossings: Square[];
  /** Destinations Blue's pieces beside the Shifter cannot use. */
  refused: Square[];
}

/**
 * Blue's Shifter on the Shadow board with pieces around it: two beside it whose
 * twin squares are free, one beside it whose twin square is taken, one too far
 * away, and a Purple piece beside the BLUE Shifter (the gate is the Shifter's own).
 */
export function buildGateDemo(rules: DiagramRules): GateDemo {
  const position = Position.fromSetup({
    pieces: place([
      [PieceType.Shifter, BLUE, 'Sh:E4'],
      [PieceType.Ram, BLUE, 'Sh:D3'],
      [PieceType.Warden, BLUE, 'Sh:E3'],
      [PieceType.Guard, BLUE, 'Sh:F5'],
      [PieceType.Lancer, BLUE, 'Sh:C2'],
      [PieceType.Guard, PURPLE, 'Sh:D5'],
      [PieceType.Lancer, PURPLE, 'Su:F5'],
      [PieceType.Core, PURPLE, 'Su:G7'],
    ]),
    turn: BLUE,
    rules,
  });
  const shifter = shifterSquare(position, BLUE);
  const gate = sortSquares(KING_STEPS[shifter]);
  const asMover = (owner: Player) =>
    owner === position.turn ? position : Position.fromSetup({ pieces: asSetup(position), turn: owner, rules });
  const candidates: GateCandidate[] = position
    .livePieces()
    .filter((p) => dimOf(p.square) === dimOf(shifter))
    .sort((a, b) => a.owner - b.owner || Number(b.type === PieceType.Shifter) - Number(a.type === PieceType.Shifter) || a.square - b.square)
    .map((p) => {
      // The gate is the piece's OWN Shifter: one of the eight squares around it, on its board.
      const own = shifterSquare(position, p.owner);
      const beside = own >= 0 && own !== p.square && KING_STEPS[own].includes(p.square);
      return {
        square: p.square,
        type: p.type,
        owner: p.owner,
        to: mirrorSquare(p.square),
        beside,
        check: validateMove(asMover(p.owner), p.square, mirrorSquare(p.square)),
      };
    });
  const blue = candidates.filter((c) => c.owner === BLUE);
  return {
    position,
    shifter,
    gate,
    candidates,
    crossings: sortSquares(blue.filter((c) => c.check.legal).map((c) => c.to)),
    refused: sortSquares(blue.filter((c) => c.beside && !c.check.legal).map((c) => c.to)),
  };
}

/* ------------------------------------------------------------------ */
/* Warden shield                                                       */
/* ------------------------------------------------------------------ */

export interface ShieldAnatomy {
  /** The position right after Blue raised the shield (Purple to move). */
  position: Position;
  center: Square;
  zone: Square[];
  protectedText: string;
  exposed: { square: Square; text: string }[];
  /** Captures Purple can still make (unprotected Blue pieces). */
  capturable: Square[];
  /** Blue pieces a Purple piece attacks but cannot take because of the shield. */
  shieldedTargets: Square[];
  shieldNotation: string;
}

export function buildShieldAnatomy(rules: DiagramRules): ShieldAnatomy {
  const start = Position.fromSetup({
    pieces: place([
      [PieceType.Warden, BLUE, 'Sh:E5'],
      [PieceType.Guard, BLUE, 'Sh:D6'],
      [PieceType.Lancer, BLUE, 'Sh:F4'],
      [PieceType.Shifter, BLUE, 'Sh:G5'],
      [PieceType.Guard, BLUE, 'Su:E5'],
      [PieceType.Guard, PURPLE, 'Sh:D7'],
      [PieceType.Lancer, PURPLE, 'Sh:H7'],
      [PieceType.Core, PURPLE, 'Su:F6'],
    ]),
    turn: BLUE,
    rules,
  });
  const raise = validateAction(start, { type: 'shield' });
  if (!raise.legal) throw new Error(`Rules diagram: ${raise.reason}`);
  const position = start.clone();
  position.makeMove(raise.move);
  const shield = getActiveShield(position);
  if (!shield) throw new Error('Rules diagram: the shield did not activate.');

  const protectedIds = new Set(protectedPieces(position));
  const blue = position.livePieces().filter((p) => p.owner === BLUE);
  const covered = blue.filter((p) => protectedIds.has(p.id));
  const exposed = blue
    .filter((p) => !protectedIds.has(p.id))
    .map((p) => ({
      square: p.square,
      text:
        dimOf(p.square) !== dimOf(shield.center)
          ? `${PIECE_NAMES[p.type]} on ${squareLabel(p.square)}, on the other board`
          : `${PIECE_NAMES[p.type]} on ${coordName(p.square)}, outside the zone`,
    }));

  const capturable = new Set<Square>();
  const shieldedTargets = new Set<Square>();
  for (const p of position.livePieces()) {
    if (p.owner !== PURPLE) continue;
    const a = analyzePiece(position, p.square);
    for (const s of a.captures) capturable.add(s);
    for (const s of a.blocked) if (isProtectedFrom(position, s, PURPLE)) shieldedTargets.add(s);
  }

  return {
    position,
    center: shield.center,
    zone: shield.zone,
    protectedText: joinWords(covered.map((p) => `${PIECE_NAMES[p.type]} ${coordName(p.square)}`)),
    exposed,
    capturable: sortSquares(capturable),
    shieldedTargets: sortSquares(shieldedTargets),
    shieldNotation: moveNotation(start, raise.move),
  };
}

/**
 * A Purple Ram beside a shielded Blue piece: the engine refuses the push, with
 * its reason. Null when the shield did not stop the push (it always does).
 */
export function buildShieldedPush(rules: DiagramRules): { attempt: string; reason: string } | null {
  const pos = Position.fromSetup({
    pieces: place([
      [PieceType.Warden, BLUE, 'Sh:E5'],
      [PieceType.Guard, BLUE, 'Sh:D6'],
      [PieceType.Ram, PURPLE, 'Sh:D7'],
      [PieceType.Core, PURPLE, 'Su:F6'],
    ]),
    turn: PURPLE,
    shieldAvailable: [false, true],
    activeShield: { owner: BLUE, center: sq('Sh:E5') },
    rules,
  });
  const res = validateAction(pos, { type: 'push', from: sq('Sh:D7'), target: sq('Sh:D6') });
  return res.legal ? null : { attempt: 'Purple Ram on Shadow D7 pushes the Blue Guard on D6', reason: res.reason };
}

export interface ShieldStep {
  position: Position;
  zone: Square[];
  /** Empty squares the Lancer can move to. */
  dots: Square[];
  /** Captures that are blocked by the shield. */
  crosses: Square[];
  /** Captures the Lancer can make. */
  rings: Square[];
  /** Remaining shield charges [Blue, Purple]. */
  charges: [boolean, boolean];
  /** Under the recharge rule: own moves each side must still make before it can raise the shield [Blue, Purple]. */
  waits: [number, number];
  shieldActive: boolean;
  toMove: Player;
  ariaLabel: string;
}

export interface ShieldTimeline {
  steps: [ShieldStep, ShieldStep, ShieldStep];
  attacker: Square;
  /** Squares Purple's Lancer attacks before the shield is raised. */
  threats: Square[];
  /** Blue's Shifter, the piece the shield is raised to save. */
  holder: Square;
  /** True when that Shifter stands on an objective node. */
  holderOnNode: boolean;
  /** Blue pieces protected while the shield is up. */
  protectedText: string;
  /** Captures Purple keeps while the shield is up. */
  stillCapturable: Square[];
  /** Attacks the shield cancels. */
  cancelled: Square[];
  /** Squares whose capture the shield had prevented and that are capturable again once it expires. */
  exposedAgain: Square[];
  shieldNotation: string;
  purpleNotation: string;
}

/** What the piece on `focus` could do if its owner were to move in this position (no shield may be active). */
function hypothetical(pos: Position, focus: Square, owner: Player): PieceAnalysis {
  const what = Position.fromSetup({
    pieces: asSetup(pos),
    turn: owner,
    shieldAvailable: [pos.shieldAvail[0] === 1, pos.shieldAvail[1] === 1],
    rules: pos.rules,
  });
  return analyzePiece(what, focus);
}

/**
 * Where the timeline's pieces stand: Blue's Shifter holds a Shadow node (Shadow
 * D4 if the ruleset has none), Blue's Warden waits on a dark square beside it,
 * and Purple's Lancer attacks the Shifter and a Blue Guard outside the Warden's reach.
 */
function shieldTimelineSetup(objectives: readonly Square[]): { pieces: Placement[]; holder: Square; attacker: Square } {
  const holder = nodeLayout(objectives).shadow[0] ?? sq('Sh:D4');
  const warden = wardenSquareNear(holder, TOWARD_BLUE, (c) => !objectives.includes(c));
  const attacker = relative(holder, 2, 1);
  return {
    holder,
    attacker,
    pieces: [
      [PieceType.Warden, BLUE, warden],
      [PieceType.Shifter, BLUE, holder],
      [PieceType.Guard, BLUE, relative(attacker, 1, -2)],
      [PieceType.Lancer, PURPLE, attacker],
      [PieceType.Guard, PURPLE, 'Sh:F8'],
      [PieceType.Warden, PURPLE, 'Sh:H8'],
    ],
  };
}

export function buildShieldTimeline(rules: DiagramRules): ShieldTimeline {
  const { pieces, holder, attacker } = shieldTimelineSetup(makeRules(rules).objectives);
  const start = Position.fromSetup({ pieces: place(pieces), turn: BLUE, rules });
  const reachBefore = hypothetical(start, attacker, PURPLE);
  const threats = reachBefore.captures;

  // Step 2: Blue raises the shield (validated by the engine).
  const raise = validateAction(start, { type: 'shield' });
  if (!raise.legal) throw new Error(`Rules diagram: ${raise.reason}`);
  const shielded = start.clone();
  shielded.makeMove(raise.move);
  const shield = getActiveShield(shielded);
  if (!shield) throw new Error('Rules diagram: the shield did not activate.');
  const lancer = analyzePiece(shielded, attacker);
  const protectedIds = new Set(protectedPieces(shielded));
  const covered = shielded.livePieces().filter((p) => protectedIds.has(p.id));

  // Step 3: Purple completes any move - here a quiet Guard step - and the shield expires.
  const quiet = validateMove(shielded, sq('Sh:F8'), sq('Sh:F7'));
  if (!quiet.legal) throw new Error(`Rules diagram: ${quiet.reason}`);
  const after = shielded.clone();
  after.makeMove(quiet.move);
  const reachAfter = hypothetical(after, attacker, PURPLE);
  const threatsAgain = reachAfter.captures;

  const charges = (p: Position): [boolean, boolean] => [p.shieldAvail[0] === 1, p.shieldAvail[1] === 1];
  const step = (position: Position, extra: Omit<ShieldStep, 'position' | 'charges' | 'waits' | 'shieldActive' | 'toMove'>): ShieldStep => ({
    position,
    charges: charges(position),
    waits: [position.abilityWait(BLUE, Ability.Shield), position.abilityWait(PURPLE, Ability.Shield)],
    shieldActive: getActiveShield(position) !== null,
    toMove: position.turn,
    ...extra,
  });

  const exposedAgain = threatsAgain.filter((s) => lancer.blocked.includes(s));

  return {
    steps: [
      step(start, {
        zone: [],
        dots: quietMoves(reachBefore),
        crosses: [],
        rings: threats,
        ariaLabel: `Step 1, Shadow board, Blue to move. ${piecesOn(start, 1)}. Purple's Lancer reaches ${squareNames(
          reachBefore.moves,
          1,
        )} and attacks ${squareNames(threats, 1)}.`,
      }),
      step(shielded, {
        zone: shield.zone,
        dots: quietMoves(lancer),
        crosses: lancer.blocked,
        rings: lancer.captures,
        ariaLabel: `Step 2, Blue's shield is active around ${coordName(shield.center)}. Purple's Lancer may move to ${squareNames(
          lancer.moves,
          1,
        )} but cannot capture on ${squareNames(lancer.blocked, 1)}.`,
      }),
      step(after, {
        zone: [],
        dots: quietMoves(reachAfter),
        crosses: [],
        rings: threatsAgain,
        ariaLabel: `Step 3, Purple has moved and the shield has expired. Purple's Lancer attacks ${squareNames(
          threatsAgain,
          1,
        )} again. Blue's shield charge is spent.`,
      }),
    ],
    attacker,
    threats,
    holder,
    holderOnNode: start.objMask[holder] === 1,
    protectedText: joinWords(covered.map((p) => `${PIECE_NAMES[p.type]} ${coordName(p.square)}`)),
    stillCapturable: lancer.captures,
    cancelled: lancer.blocked,
    exposedAgain,
    shieldNotation: moveNotation(start, raise.move),
    purpleNotation: moveNotation(shielded, quiet.move),
  };
}

/* ------------------------------------------------------------------ */
/* Capture demo                                                        */
/* ------------------------------------------------------------------ */

export interface CaptureDemo {
  before: Position;
  after: Position;
  analysis: PieceAnalysis;
  from: Square;
  to: Square;
  notation: string;
  description: string;
  captured: { type: PieceType; owner: Player };
  nodeChanges: string[];
  clockBefore: number;
  clockAfter: number;
}

/** A Blue Tower takes a Purple Guard standing on a Surface node. */
export function buildCaptureDemo(rules: DiagramRules): CaptureDemo {
  const node = nodeLayout(makeRules(rules).objectives).surface[0] ?? sq('Su:D4');
  // The Tower attacks along the node's rank from three squares away, from whichever side has room.
  const from = relative(node, fileOf(node) >= 3 ? -3 : 3, 0);
  const before = Position.fromSetup({
    pieces: place([
      [PieceType.Tower, BLUE, from],
      [PieceType.Guard, BLUE, relative(node, 1, -1)],
      [PieceType.Guard, PURPLE, node],
      [PieceType.Core, PURPLE, relative(node, 1, 2)],
    ]),
    turn: BLUE,
    halfmoveClock: 37,
    rules,
  });
  const to = node;
  const analysis = analyzePiece(before, from);
  const check = validateMove(before, from, to);
  if (!check.legal) throw new Error(`Rules diagram: ${check.reason}`);
  const victim = before.board[to];
  const after = before.clone();
  after.makeMove(check.move);
  const was = objectiveOwners(before);
  const now = objectiveOwners(after);
  const ownerName = (o: Player | -1) => (o === -1 ? 'empty' : PLAYER_NAMES[o]);
  const nodeChanges = before.rules.objectives
    .map((o, i) => (was[i] !== now[i] ? `${squareLabel(o)}: ${ownerName(was[i])} → ${ownerName(now[i])}` : null))
    .filter((s): s is string => s !== null);
  return {
    before,
    after,
    analysis,
    from,
    to,
    notation: moveNotation(before, check.move),
    description: describeMove(before, check.move),
    captured: { type: before.pType[victim] as PieceType, owner: before.pOwner[victim] as Player },
    nodeChanges,
    clockBefore: before.halfmoveClock,
    clockAfter: after.halfmoveClock,
  };
}

/* ------------------------------------------------------------------ */
/* Winning scenarios                                                   */
/* ------------------------------------------------------------------ */

export type WinScenarioId = 'complete' | 'surround' | 'core' | 'short' | 'elimination';

export interface WinScenario {
  id: WinScenarioId;
  label: string;
  position: Position;
  result: GameResult | null;
  verdict: string;
  owners: (Player | -1)[];
  blueNodes: number;
  /** Nodes needed at once to win, out of `total`. */
  need: number;
  total: number;
  /** The empty node Blue's pieces stand around ('surround' only). */
  surrounded: Square | null;
  /** Blue pieces standing next to that node. */
  surroundCount: number;
  /** Immediate win Blue threatens (notation), if any. */
  threat: string | null;
  /** Where that winning move starts and lands (for the diagram). */
  threatMove: { from: Square; to: Square; capture: boolean } | null;
  /** A Purple action that parries the threat for a turn (notation), if the engine finds the shield works. */
  parry: string | null;
  /** Purple pieces attacking a node in a finished game (shows the game really is over). */
  lateAttackers: string[];
  /** Blue's move that produced the position, when the diagram marks it. */
  lastMove: { from: Square; to: Square } | null;
  offBoard: { type: PieceType; owner: Player }[];
}

/** How the scenarios use a ruleset's nodes. */
interface ScenarioNodes {
  nodes: Square[];
  need: number;
  /** The Shadow node the 'surround' and 'short' positions turn on (the one nearest Purple). */
  key: Square;
  /** One node fewer than a win, not including `key`: Surface nodes first, then the Shadow's. */
  held: Square[];
}

function scenarioNodes(rules: DiagramRules): ScenarioNodes {
  const r = makeRules(rules);
  const { need } = winNeed(r);
  const nodes = sortSquares(r.objectives);
  const { shadow } = nodeLayout(nodes);
  const key = [...(shadow.length ? shadow : nodes)].sort((a, b) => rankOf(b) - rankOf(a) || fileOf(b) - fileOf(a))[0];
  const held = nodes.filter((n) => n !== key).slice(0, need - 1);
  return { nodes, need, key, held };
}

type ScenarioSetup = (n: ScenarioNodes, cast: Cast, rules: DiagramRules) => Partial<Pick<WinScenario, 'lastMove' | 'offBoard' | 'surrounded'>> | void;

/**
 * The positions, anchored on the ruleset's nodes. Pieces away from the nodes
 * stand on squares that attack no node in any playable ruleset, so each verdict
 * turns on the nodes alone.
 */
const WIN_SCENARIO_SETUPS: { id: WinScenarioId; label: (n: ScenarioNodes) => string; setup: ScenarioSetup }[] = [
  {
    id: 'complete',
    label: ({ need, nodes }) =>
      need >= nodes.length ? `All ${inWords(nodes.length)} held` : `${capitalise(inWords(need))} of ${inWords(nodes.length)} held`,
    setup: ({ nodes, key, held }, cast) => {
      for (const n of [...held, key]) cast.hold(BLUE, n);
      // When fewer than all nodes are needed, Purple holds the rest - and Blue still wins.
      for (const n of nodes.filter((x) => x !== key && !held.includes(x))) cast.hold(PURPLE, n);
      cast.put(PieceType.Core, PURPLE, 'Su:F7');
      cast.put(PieceType.Guard, PURPLE, 'Su:B6');
      cast.put(PieceType.Lancer, PURPLE, relative(key, 1, 2));
    },
  },
  {
    id: 'surround',
    label: () => 'Surrounded is not held',
    setup: ({ nodes, key, held }, cast) => {
      for (const [type, df, dr] of [
        [PieceType.Guard, 0, 1],
        [PieceType.Shifter, 1, 0],
        [PieceType.Lancer, -1, 0],
      ] as const) {
        cast.put(type, BLUE, relative(key, df, dr));
      }
      // The Warden joins them on a free dark square that is not itself a node.
      cast.put(PieceType.Warden, BLUE, wardenSquareNear(key, TOWARD_BLUE, (c) => cast.free(c) && !nodes.includes(c)));
      for (const n of held) cast.hold(BLUE, n);
      cast.put(PieceType.Core, PURPLE, 'Su:F7');
      cast.put(PieceType.Lancer, PURPLE, 'Sh:G7');
      return { surrounded: key };
    },
  },
  {
    id: 'core',
    label: () => 'Core captured',
    setup: ({ nodes, need }, cast) => {
      // Purple's Guard blocks a Surface node; Blue holds one node fewer than a win elsewhere.
      const { surface } = nodeLayout(nodes);
      const blocker = surface[surface.length - 1] ?? nodes[nodes.length - 1];
      cast.put(PieceType.Guard, PURPLE, blocker);
      for (const n of nodes.filter((x) => x !== blocker).slice(0, need - 1)) cast.hold(BLUE, n);
      cast.put(PieceType.Tower, BLUE, 'Su:C8');
      cast.put(PieceType.Lancer, PURPLE, 'Su:A7');
      cast.put(PieceType.Shifter, PURPLE, 'Sh:C8');
      return { offBoard: [{ type: PieceType.Core, owner: PURPLE }] };
    },
  },
  {
    id: 'short',
    label: () => 'One node short',
    setup: ({ nodes, key, held }, cast) => {
      // Purple's Shifter stands on the key node with its Warden beside it; Purple holds any other node too.
      cast.put(PieceType.Shifter, PURPLE, key);
      for (const n of nodes.filter((x) => x !== key && !held.includes(x))) cast.put(PieceType.Guard, PURPLE, n);
      for (const n of held) cast.hold(BLUE, n);
      cast.put(PieceType.Warden, PURPLE, wardenSquareNear(key, TOWARD_PURPLE, (c) => cast.free(c) && !nodes.includes(c)));
      cast.put(PieceType.Lancer, BLUE, relative(key, 2, 1));
      cast.put(PieceType.Core, PURPLE, 'Su:F7');
    },
  },
  {
    id: 'elimination',
    label: () => 'Every piece captured',
    setup: (_n, cast, rules) => {
      // Blue's Lancer has just taken Purple's last piece. Blue stands on no node at all.
      cast.put(PieceType.Lancer, BLUE, 'Sh:G7');
      cast.put(PieceType.Shifter, BLUE, 'Sh:F2');
      cast.put(PieceType.Warden, BLUE, 'Sh:C3');
      cast.put(PieceType.Tower, BLUE, 'Su:A4');
      cast.put(PieceType.Core, BLUE, 'Su:F2');
      cast.put(PieceType.Guard, BLUE, 'Su:C3');
      return {
        lastMove: { from: sq('Sh:E6'), to: sq('Sh:G7') },
        offBoard: startingSetup(rules)
          .filter((p) => p.owner === PURPLE)
          .map((p) => ({ type: p.type, owner: p.owner })),
      };
    },
  },
];

/** Each scenario is the position right after a Blue move (Purple to move). */
export function buildWinScenarios(rules: DiagramRules): WinScenario[] {
  const n = scenarioNodes(rules);
  const r = makeRules(rules);
  const all = new Set(r.objectives);
  return WIN_SCENARIO_SETUPS.filter((s) => s.id !== 'elimination' || r.elimination !== false).map(({ id, label, setup }) => {
    const cast = new Cast(rules);
    const extra = setup(n, cast, rules) ?? {};
    const position = Position.fromSetup({ pieces: cast.pieces(), turn: PURPLE, rules });
    const result = getTerminalResult(position);
    let threat: string | null = null;
    let threatMove: WinScenario['threatMove'] = null;
    let parry: string | null = null;
    const lateAttackers: string[] = [];
    if (!result) {
      const win = findImmediateWin(position, BLUE);
      if (win !== NO_MOVE) {
        threat = moveNotation(position, win, true);
        threatMove = { from: moveFrom(win), to: moveTo(win), capture: position.board[moveTo(win)] >= 0 };
        const shield = validateAction(position, { type: 'shield' });
        if (shield.legal) {
          const shielded = position.clone();
          shielded.makeMove(shield.move);
          if (findImmediateWin(shielded, BLUE) === NO_MOVE) parry = moveNotation(position, shield.move);
        }
      }
    } else {
      // Purple is to move in every scenario: what it could capture on a node, were the game not over.
      for (const p of position.livePieces()) {
        if (p.owner !== PURPLE) continue;
        const hits = analyzePiece(position, p.square).captures.filter((s) => all.has(s));
        for (const h of hits) lateAttackers.push(`${PIECE_NAMES[p.type]} on ${coordName(p.square)} attacks ${squareLabel(h)}`);
      }
    }
    const surrounded = extra.surrounded ?? null;
    return {
      id,
      label: label(n),
      position,
      result,
      verdict: result ? verdictText(result, rules) : 'No winner: play continues',
      owners: objectiveOwners(position),
      blueNodes: controlledCount(position, BLUE),
      need: n.need,
      total: n.nodes.length,
      surrounded,
      surroundCount:
        surrounded === null
          ? 0
          : position.livePieces().filter((p) => p.owner === BLUE && KING_STEPS[surrounded].includes(p.square)).length,
      threat,
      threatMove,
      parry,
      lateAttackers,
      lastMove: extra.lastMove ?? null,
      offBoard: extra.offBoard ?? [],
    };
  });
}

/* ------------------------------------------------------------------ */
/* Draws: repetition and the no-progress counter                       */
/* ------------------------------------------------------------------ */

export interface RepetitionExample {
  notations: string[];
  count: number;
  result: GameResult | null;
  resultText: string;
}

/** Both Surface Guards step out and back twice: the starting position occurs three times. */
export function buildRepetitionExample(rules: DiagramRules): RepetitionExample {
  const pos = Position.initial(rules);
  // Each side's Surface Guard steps one square forward and back again (C1-C2 and F8-F7 on the brief's squares).
  const guardStep = (player: Player): [Square, Square] => {
    const g = startingSetup(rules).find((p) => p.owner === player && p.type === PieceType.Guard && dimOf(p.square) === SURFACE);
    if (!g) throw new Error('Rules diagram: no Surface Guard to shuffle.');
    return [g.square, g.square + (player === BLUE ? 8 : -8)];
  };
  const [b0, b1] = guardStep(BLUE);
  const [p0, p1] = guardStep(PURPLE);
  const shuffle: [Square, Square][] = [
    [b0, b1],
    [p0, p1],
    [b1, b0],
    [p1, p0],
  ];
  const notations: string[] = [];
  for (const [a, b] of [...shuffle, ...shuffle]) {
    const check = validateMove(pos, a, b);
    if (!check.legal) throw new Error(`Rules diagram: ${check.reason}`);
    notations.push(moveNotation(pos, check.move));
    pos.makeMove(check.move);
  }
  const result = getTerminalResult(pos);
  return { notations, count: pos.repetitionCount(), result, resultText: resultSummary(result, rules) };
}

export interface CounterRow {
  notation: string;
  player: Player;
  /** What the move does to the nodes, in a few words ("onto a node", "capture"). */
  event: string | null;
  /** No-progress counter after the move, per column (same order as CounterExample.columns). */
  clocks: number[];
}

/** Rulesets that count the same way share one column. */
export interface CounterColumn {
  rulesets: RulesetFacts[];
  captureOnly: boolean;
}

export interface CounterExample {
  columns: CounterColumn[];
  start: number;
  node: Square;
  rows: CounterRow[];
}

/**
 * The same five half-moves played under every playable ruleset: a Guard steps
 * onto a node they all share and off again, then a Tower captures. The engine
 * keeps each ruleset's no-progress counter; rulesets that agree share a column.
 */
export function buildCounterExample(): CounterExample | null {
  const rulesets = playableRulesetFacts();
  const shared = rulesets
    .map((f) => f.layout.surface)
    .reduce<Square[]>((acc, nodes, i) => (i === 0 ? [...nodes] : acc.filter((n) => nodes.includes(n))), []);
  // Room for a Guard below the node and a Tower three files left of it, two ranks up.
  const node = shared.find((n) => fileOf(n) >= 3 && rankOf(n) >= 1 && rankOf(n) <= 5);
  if (node === undefined) return null;
  const start = 40;
  const below = relative(node, 0, -1);
  const tower = relative(node, -3, 2);
  const victim = relative(node, -1, 2);
  const core = sq('Su:E8');
  const line: [Square, Square][] = [
    [below, node],
    [core, sq('Su:E7')],
    [node, below],
    [sq('Su:E7'), core],
    [tower, victim],
  ];
  const games = rulesets.map((f) =>
    Position.fromSetup({
      pieces: place([
        [PieceType.Guard, BLUE, below],
        [PieceType.Tower, BLUE, tower],
        [PieceType.Guard, PURPLE, victim],
        [PieceType.Core, PURPLE, core],
      ]),
      turn: BLUE,
      halfmoveClock: start,
      rules: f.rules,
    }),
  );
  const perRuleset: number[][] = rulesets.map(() => []);
  const rows: CounterRow[] = line.map(([from, to]) => {
    const first = games[0];
    const check = validateMove(first, from, to);
    if (!check.legal) throw new Error(`Rules diagram: ${check.reason}`);
    const capture = first.board[to] >= 0;
    const event = capture
      ? 'capture'
      : first.objMask[to] === 1
        ? 'onto the node'
        : first.objMask[from] === 1
          ? 'off the node'
          : null;
    const row: CounterRow = { notation: moveNotation(first, check.move), player: first.turn, event, clocks: [] };
    games.forEach((g, i) => {
      const m = validateMove(g, from, to);
      if (!m.legal) throw new Error(`Rules diagram: ${m.reason}`);
      g.makeMove(m.move);
      perRuleset[i].push(g.halfmoveClock);
    });
    return row;
  });
  // Group rulesets whose counts agree move for move.
  const columns: { rulesets: RulesetFacts[]; captureOnly: boolean; clocks: number[] }[] = [];
  rulesets.forEach((f, i) => {
    const key = perRuleset[i].join(',');
    const same = columns.find((c) => c.clocks.join(',') === key);
    if (same) same.rulesets.push(f);
    else columns.push({ rulesets: [f], captureOnly: f.captureOnlyCounter, clocks: perRuleset[i] });
  });
  rows.forEach((row, r) => {
    row.clocks = columns.map((c) => c.clocks[r]);
  });
  return { columns: columns.map(({ rulesets: list, captureOnly }) => ({ rulesets: list, captureOnly })), start, node, rows };
}

/* ------------------------------------------------------------------ */
/* Illegal-move explanations                                           */
/* ------------------------------------------------------------------ */

export interface IllegalExample {
  attempt: string;
  reason: string;
}

/** Real explanations produced by the engine's validator, from the starting position. */
export function buildIllegalExamples(rules: DiagramRules): IllegalExample[] {
  const pos = Position.initial(rules);
  const tries: [string, string][] = [
    ['Su:C1', 'Su:B2'],
    ['Su:A1', 'Su:A5'],
    ['Su:H2', 'Su:F1'],
    ['Su:F1', 'Sh:F1'],
    ['Sh:F1', 'Su:F1'],
    ['Su:H8', 'Su:H7'],
  ];
  const out: IllegalExample[] = [];
  for (const [a, b] of tries) {
    const from = sq(a);
    const to = sq(b);
    const res = validateMove(pos, from, to);
    if (res.legal) continue;
    out.push({ attempt: `${pieceLabel(pos, from)} ${squareLabel(from)} → ${squareLabel(to)}`, reason: res.reason });
  }
  // A Ram may only push an enemy piece next to it.
  const ram = startingSetup(rules).find((p) => p.owner === pos.turn && p.type === PieceType.Ram);
  if (ram) {
    const ahead = relative(ram.square, 0, pos.turn === BLUE ? 1 : -1);
    const res = validateAction(pos, { type: 'push', from: ram.square, target: ahead });
    if (!res.legal) {
      out.push({ attempt: `${pieceLabel(pos, ram.square)} ${squareLabel(ram.square)} pushes ${squareLabel(ahead)}`, reason: res.reason });
    }
  }
  return out;
}
