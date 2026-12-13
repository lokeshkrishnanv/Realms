/**
 * Match statistics for the Game Analysis panel and the Test Lab.
 * Pure functions over a MatchState - no UI dependencies.
 */
import { MoveKind, PIECE_TYPES, PieceType, type Player, type ResultReason, type Square } from '../types/game';
import type { MatchState } from './game';
import type { PieceView } from './gameState';

export interface MatchStats {
  totalPlies: number;
  /** Actions taken by each player. */
  moveCount: [number, number];
  durationMs: number;
  winner: Player | null;
  reason: ResultReason | null;
  captures: {
    total: number;
    /** Captures made BY each player. */
    byPlayer: [number, number];
    /** Captured pieces of each type (index = PieceType), both colours combined. */
    byType: number[];
    /** Piece types each player LOST, in order. */
    lostByPlayer: [PieceType[], PieceType[]];
  };
  /** Half-moves in which the control of at least one objective node changed. */
  objectiveChanges: number;
  /** nodeCaptures[node][player] = times the player took control of that node. */
  nodeCaptures: number[][];
  /** controlPlies[node][player] = positions (after each half-move) in which the player held the node. */
  controlPlies: number[][];
  /** controlMs[node][player] = wall-clock milliseconds the player held the node. */
  controlMs: number[][];
  /** Most nodes each player held at once. */
  maxNodesHeld: [number, number];
  shifts: [number, number];
  shieldActivations: [number, number];
  passes: [number, number];
  firstCapturePly: number | null;
  /** Actions per piece type (index = PieceType). */
  pieceMoves: number[];
  finalPieces: PieceView[];
  piecesRemaining: [number, number];
  objectives: Square[];
  /** Recruitments made by [Blue, Purple]. */
  recruits: [number, number];
  /** Recruitments by piece type (index = PieceType). */
  recruitsByType: number[];
  /** Half-move of the first recruitment, or null when nobody recruited. */
  firstRecruitPly: number | null;
}

const zeros2 = (): [number, number] => [0, 0];

export function computeMatchStats(match: MatchState, now = Date.now()): MatchStats {
  const k = match.rules.objectives.length;
  const nodeCaptures = Array.from({ length: k }, () => [0, 0]);
  const controlPlies = Array.from({ length: k }, () => [0, 0]);
  const controlMs = Array.from({ length: k }, () => [0, 0]);
  const moveCount = zeros2();
  const shifts = zeros2();
  const shields = zeros2();
  const passes = zeros2();
  const maxNodesHeld = zeros2();
  const byPlayer = zeros2();
  const byType = PIECE_TYPES.map(() => 0);
  const lostByPlayer: [PieceType[], PieceType[]] = [[], []];
  const pieceMoves = PIECE_TYPES.map(() => 0);
  const recruits = zeros2();
  const recruitsByType = PIECE_TYPES.map(() => 0);
  let objectiveChanges = 0;
  let firstCapturePly: number | null = null;
  let firstRecruitPly: number | null = null;

  const endMs = (match.endedAt ?? now) - match.startedAt;
  const recs = match.records;
  for (let r = 0; r < recs.length; r++) {
    const rec = recs[r];
    moveCount[rec.player]++;
    if (rec.kind === MoveKind.Shift) shifts[rec.player]++;
    if (rec.kind === MoveKind.Shield) shields[rec.player]++;
    if (rec.kind === MoveKind.Pass) passes[rec.player]++;
    if (rec.kind === MoveKind.Recruit) {
      recruits[rec.player]++;
      if (rec.pieceType >= 0) recruitsByType[rec.pieceType]++;
      if (firstRecruitPly === null) firstRecruitPly = rec.ply;
    }
    if (rec.pieceType >= 0) pieceMoves[rec.pieceType]++;
    if (rec.captured) {
      byPlayer[rec.player]++;
      byType[rec.captured.type]++;
      lostByPlayer[rec.captured.owner].push(rec.captured.type);
      if (firstCapturePly === null) firstCapturePly = rec.ply;
    }
    if (rec.objectiveChanged) objectiveChanges++;
    const held = [0, 0];
    const nextMs = r + 1 < recs.length ? recs[r + 1].elapsedMs : endMs;
    const span = Math.max(0, nextMs - rec.elapsedMs);
    for (let i = 0; i < k; i++) {
      const after = rec.objectivesAfter[i];
      const before = rec.objectivesBefore[i];
      if (after >= 0) {
        controlPlies[i][after]++;
        controlMs[i][after] += span;
        held[after]++;
        if (before !== after) nodeCaptures[i][after]++;
      }
    }
    for (const p of [0, 1] as const) if (held[p] > maxNodesHeld[p]) maxNodesHeld[p] = held[p];
  }

  const finalPieces = match.position.livePieces();
  const piecesRemaining = zeros2();
  for (const p of finalPieces) piecesRemaining[p.owner]++;

  return {
    totalPlies: recs.length,
    moveCount,
    durationMs: Math.max(0, endMs),
    winner: match.result?.winner ?? null,
    reason: match.result?.reason ?? null,
    captures: { total: byPlayer[0] + byPlayer[1], byPlayer, byType, lostByPlayer },
    objectiveChanges,
    nodeCaptures,
    controlPlies,
    controlMs,
    maxNodesHeld,
    shifts,
    shieldActivations: shields,
    passes,
    firstCapturePly,
    pieceMoves,
    finalPieces,
    piecesRemaining,
    objectives: [...match.rules.objectives],
    recruits,
    recruitsByType,
    firstRecruitPly,
  };
}
