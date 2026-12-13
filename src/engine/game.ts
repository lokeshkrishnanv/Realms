/**
 * Match layer: immutable match snapshots built on top of the Position model.
 *
 * Every function here returns a NEW MatchState and never mutates its input,
 * which makes it safe to keep in React/Zustand state and to send to workers.
 * All legality checks are delegated to the engine (validation / moveGeneration).
 */
import {
  MoveKind,
  PLAYER_NAMES,
  type GameResult,
  type Move,
  type PieceType,
  type Player,
  type RulesConfig,
  type Square,
} from '../types/game';
import { dimOf } from './board';
import { createClock, flagged, handOver, sanitizeClock, stopClock, type ClockState, type TimeControl } from './clock';
import { Position, type PositionSetup, type SerializedPosition } from './gameState';
import { moveFrom, moveKind, moveTo, recruitType } from './moves';
import { describeMove, moveNotation } from './notation';
import { validateAction, validateEncodedMove, type ActionRequest } from './validation';
import { canStillWin, getTerminalResult, hasWon, objectiveOwners } from './victory';

export interface CapturedInfo {
  id: number;
  type: PieceType;
  owner: Player;
  square: Square;
}

export interface MoveRecord {
  /** 1-based half-move number. */
  ply: number;
  player: Player;
  move: Move;
  kind: MoveKind;
  /** Moving piece id (-1 for a pass). */
  pieceId: number;
  pieceType: PieceType | -1;
  from: Square;
  to: Square;
  captured: CapturedInfo | null;
  notation: string;
  description: string;
  objectivesBefore: (Player | -1)[];
  objectivesAfter: (Player | -1)[];
  objectiveChanged: boolean;
  wonGame: boolean;
  /** Milliseconds since the match started when the move was completed. */
  elapsedMs: number;
  /** Milliseconds the mover spent on this move. */
  thinkMs: number;
  /** Optional AI evaluation after the move, from Blue's perspective. */
  evaluation?: number;
  /** Optional AI search depth reached for this move. */
  searchDepth?: number;
  /** The move was planned during the opponent's turn and played itself when this turn began. */
  premove?: boolean;
}

export interface MatchState {
  id: string;
  rules: RulesConfig;
  /** Current position. Treat as immutable - clone before mutating. */
  position: Position;
  records: MoveRecord[];
  result: GameResult | null;
  startedAt: number;
  endedAt: number | null;
  lastMoveAt: number;
  /** The players' clocks in a timed game (see engine/clock.ts); absent or null without a time control. */
  clock?: ClockState | null;
}

export interface MoveMeta {
  now?: number;
  evaluation?: number;
  searchDepth?: number;
  /** A planned move playing itself (see engine/premove.ts); recorded on the move. */
  premove?: boolean;
}

export class IllegalMoveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'IllegalMoveError';
  }
}

/** A move asked of a player whose time has already run out: the game ends on time instead (claimTimeout). */
export class TimeUpError extends IllegalMoveError {
  constructor(readonly player: Player) {
    super(`${PLAYER_NAMES[player]}'s time has run out.`);
    this.name = 'TimeUpError';
  }
}

function newId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `m-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}`;
}

/** Start a new match from the official setup (or a custom one); with a time control, the first player's clock starts now. */
export function createMatch(options?: {
  rules?: Partial<RulesConfig>;
  setup?: PositionSetup;
  now?: number;
  id?: string;
  timeControl?: TimeControl | null;
}): MatchState {
  const now = options?.now ?? Date.now();
  const position = options?.setup
    ? Position.fromSetup({ ...options.setup, rules: options.setup.rules ?? options.rules })
    : Position.initial(options?.rules);
  const match: MatchState = {
    id: options?.id ?? newId(),
    rules: position.rules,
    position,
    records: [],
    result: null,
    startedAt: now,
    endedAt: null,
    lastMoveAt: now,
    clock: options?.timeControl ? createClock(options.timeControl, position.turn, now) : null,
  };
  const terminal = getTerminalResult(position);
  return terminal ? { ...match, result: terminal, endedAt: now, clock: match.clock ? stopClock(match.clock, now) : null } : match;
}

/** Apply an encoded move. Throws IllegalMoveError if the game is over or the move is illegal. */
export function playMove(match: MatchState, requested: Move, meta: MoveMeta = {}): MatchState {
  if (match.result) throw new IllegalMoveError('The game is already over.');
  const check = validateEncodedMove(match.position, requested);
  if (!check.legal) throw new IllegalMoveError(check.reason);
  // Always record the engine's canonical encoding (e.g. a pass with stray bits becomes PASS_MOVE).
  const move = check.move;
  const now = meta.now ?? Date.now();
  const before = match.position;
  const player = before.turn;
  // A player whose time is up cannot move: the game ends on time instead.
  if (match.clock && flagged(match.clock, now) !== null) throw new TimeUpError(flagged(match.clock, now)!);
  const after = before.clone();
  const kind = moveKind(move);
  const from = moveFrom(move);
  const to = moveTo(move);
  // A recruitment's piece comes from the reserve (the one the engine deploys), not from a square.
  const pieceId =
    kind === MoveKind.Pass ? -1 : kind === MoveKind.Recruit ? before.reservePieceId(player, recruitType(move), dimOf(to)) : before.board[from];
  const victim = kind === MoveKind.Normal ? before.board[to] : -1;
  const objectivesBefore = objectiveOwners(before);

  after.makeMove(move);
  const objectivesAfter = objectiveOwners(after);
  const result = getTerminalResult(after);
  const wonGame = result !== null && result.winner === player && (result.reason === 'objectives' || result.reason === 'elimination');
  // Under the 'hold' rule completing every node is a forcing "check" (+), not yet a win.
  const completesHold = after.holdVictory && hasWon(after, player);

  const record: MoveRecord = {
    ply: match.records.length + 1,
    player,
    move,
    kind,
    pieceId,
    pieceType: pieceId >= 0 ? (before.pType[pieceId] as PieceType) : -1,
    from,
    to,
    captured:
      victim >= 0
        ? { id: victim, type: before.pType[victim] as PieceType, owner: before.pOwner[victim] as Player, square: to }
        : null,
    notation: moveNotation(before, move, wonGame) + (completesHold ? '+' : ''),
    description: describeMove(before, move),
    objectivesBefore,
    objectivesAfter,
    objectiveChanged: objectivesBefore.some((o, i) => o !== objectivesAfter[i]),
    wonGame,
    elapsedMs: now - match.startedAt,
    thinkMs: now - match.lastMoveAt,
    evaluation: meta.evaluation,
    searchDepth: meta.searchDepth,
    ...(meta.premove ? { premove: true } : {}),
  };
  // The mover's clock stops and the opponent's starts; both stop when the move ends the game.
  const clock = match.clock ? (result ? stopClock(match.clock, now) : handOver(match.clock, after.turn, now)) : match.clock;
  return {
    ...match,
    position: after,
    records: [...match.records, record],
    result,
    endedAt: result ? now : null,
    lastMoveAt: now,
    clock,
  };
}

/** The clock stopped at `now` (no clock stays no clock). */
function stopped(match: MatchState, now: number): ClockState | null | undefined {
  return match.clock ? stopClock(match.clock, now) : match.clock;
}

/**
 * End the match on time if a player's clock has run out at `now` (otherwise
 * return it unchanged). The opponent wins on time, unless the opponent could no
 * longer win at all (no way left onto the nodes or to capture every piece):
 * then it is a draw.
 */
export function claimTimeout(match: MatchState, now = Date.now()): MatchState {
  if (match.result || !match.clock) return match;
  const loser = flagged(match.clock, now);
  if (loser === null) return match;
  const clock = stopClock(match.clock, now);
  clock.remaining[loser] = 0;
  const opponent = (loser ^ 1) as Player;
  const winner = canStillWin(match.position, opponent) ? opponent : null;
  return { ...match, clock, result: { winner, reason: 'timeout' }, endedAt: now };
}

/** Validate and apply a high-level action (used by the UI). Never throws. */
export function tryAction(
  match: MatchState,
  request: ActionRequest,
  meta: MoveMeta = {},
): { ok: true; match: MatchState } | { ok: false; reason: string } {
  if (match.result) return { ok: false, reason: 'The game is over. Start a new game or a rematch.' };
  const check = validateAction(match.position, request);
  if (!check.legal) return { ok: false, reason: check.reason };
  return { ok: true, match: playMove(match, check.move, meta) };
}

/** End the match by resignation of `player`. */
export function resign(match: MatchState, player: Player, now = Date.now()): MatchState {
  if (match.result) return match;
  return { ...match, result: { winner: (player ^ 1) as Player, reason: 'resignation' }, endedAt: now, clock: stopped(match, now) };
}

/** End the match as a draw by mutual agreement. */
export function agreeDraw(match: MatchState, now = Date.now()): MatchState {
  if (match.result) return match;
  return { ...match, result: { winner: null, reason: 'agreement' }, endedAt: now, clock: stopped(match, now) };
}

/** Force a result (used by the simulator's length cap). */
export function adjudicate(match: MatchState, result: GameResult, now = Date.now()): MatchState {
  if (match.result) return match;
  return { ...match, result, endedAt: now, clock: stopped(match, now) };
}

/**
 * Take back the last `plies` half-moves (clamped). The match becomes ongoing
 * again unless the remaining position is itself terminal.
 */
export function undoMoves(match: MatchState, plies: number, now = Date.now()): MatchState {
  const keep = Math.max(0, match.records.length - Math.max(0, plies));
  const position = Position.fromSetup(match.position.initialSetup);
  for (let i = 0; i < keep; i++) position.makeMove(match.records[i].move);
  const result = getTerminalResult(position);
  // Time already used stays used; the clock now runs for whoever is to move.
  const clock = match.clock ? (result ? stopClock(match.clock, now) : handOver(match.clock, position.turn, now)) : match.clock;
  return {
    ...match,
    position,
    records: match.records.slice(0, keep),
    result,
    endedAt: result ? now : null,
    lastMoveAt: now,
    clock,
  };
}

/** Rebuild a match from a serialized position (replaying every move). */
export function matchFromSerialized(data: SerializedPosition, now = Date.now()): MatchState {
  let match = createMatch({ setup: data.setup, now });
  for (const m of data.moves) match = playMove(match, m, { now });
  return match;
}

/** Plain-JSON form of a match (for persistence or sending to a server). */
export interface SerializedMatch {
  version: 1;
  id: string;
  setup: PositionSetup;
  records: MoveRecord[];
  result: GameResult | null;
  startedAt: number;
  endedAt: number | null;
  lastMoveAt: number;
  /** A timed game's clocks (absent in untimed games and games saved before clocks existed). */
  clock?: ClockState | null;
}

export function serializeMatch(match: MatchState): SerializedMatch {
  return {
    version: 1,
    id: match.id,
    setup: match.position.initialSetup,
    records: match.records,
    result: match.result,
    startedAt: match.startedAt,
    endedAt: match.endedAt,
    lastMoveAt: match.lastMoveAt,
    ...(match.clock ? { clock: match.clock } : {}),
  };
}

/**
 * Rebuild a match from its serialized form. Every move is replayed and
 * re-validated by the engine, so tampered data cannot produce an illegal state.
 * A timed game's clocks come back paused at the time each player had left; the
 * player's clock starts again when they continue the game (resumeClock).
 */
export function deserializeMatch(data: SerializedMatch, now = Date.now()): MatchState {
  const position = Position.fromSetup(data.setup);
  for (const rec of data.records) {
    if (getTerminalResult(position)) {
      throw new IllegalMoveError(`Saved move ${rec.ply} was played after the game had already ended.`);
    }
    const check = validateEncodedMove(position, rec.move);
    if (!check.legal) throw new IllegalMoveError(`Saved move ${rec.ply} is illegal: ${check.reason}`);
    position.makeMove(check.move);
  }
  const terminal = getTerminalResult(position);
  return {
    id: data.id,
    rules: position.rules,
    position,
    records: data.records.map((r) => ({ ...r })),
    result: data.result ?? terminal,
    startedAt: data.startedAt,
    endedAt: data.result || terminal ? (data.endedAt ?? data.lastMoveAt) : null,
    lastMoveAt: data.lastMoveAt,
    clock: sanitizeClock(data.clock, now),
  };
}

/** Human-readable one-line summary of a result. */
export function resultSummary(result: GameResult | null, rules?: Partial<RulesConfig>): string {
  if (!result) return 'In progress';
  if (result.winner === null) {
    switch (result.reason) {
      case 'agreement':
        return 'Draw by mutual agreement';
      case 'repetition':
        return 'Draw: the same position occurred three times';
      case 'no-progress': {
        // What resets the counter depends on the ruleset; without the rules, stay neutral.
        const limit = rules?.noProgressLimit ?? 100;
        if (rules?.progressRule === 'capture') return `Draw: ${limit} half-moves without a capture`;
        if (rules?.progressRule === 'capture-or-objective') return `Draw: ${limit} half-moves without a capture or node change`;
        return `Draw: ${limit} half-moves without progress`;
      }
      case 'stalemate':
        return 'Draw: neither player can act';
      case 'move-cap':
        return 'Draw: simulation length cap reached';
      case 'timeout':
        return 'Draw: time ran out, but the other side could no longer win';
      default:
        return 'Draw';
    }
  }
  const name = PLAYER_NAMES[result.winner];
  if (result.reason === 'resignation') return `${name} wins by resignation`;
  if (result.reason === 'timeout') return `${name} wins on time`;
  if (result.reason === 'elimination') return `${name} wins by capturing every enemy piece`;
  const total = rules?.objectives?.length;
  const need = rules?.nodesToWin;
  if (total && need && need < total) return `${name} wins by occupying ${need} of the ${total} objective nodes`;
  return `${name} wins by controlling all objective nodes`;
}
