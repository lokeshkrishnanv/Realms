/**
 * Reading a match's move records for display (Analysis move list, Test Lab
 * spectator). Pure functions - no UI and no game rules.
 */
import type { MoveRecord } from '../engine/game';
import type { GameResult } from '../types/game';

/**
 * The half-move that won the game, or null. The engine flags a move that
 * completes the objective nodes (wonGame, notation ending in "#"); a game won
 * by elimination ends with the capture of the last enemy piece, so that final
 * capture is the winning move.
 */
export function winningPlyOf(records: readonly MoveRecord[], result: GameResult | null): number | null {
  const won = records.find((r) => r.wonGame);
  if (won) return won.ply;
  const last = records[records.length - 1];
  if (result?.reason === 'elimination' && result.winner !== null && last && last.player === result.winner && last.captured) return last.ply;
  return null;
}
