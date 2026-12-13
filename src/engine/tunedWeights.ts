/**
 * Evaluation weights used by the Hard AI, trained by self-play.
 *
 * Produced by `npm run tune` (SPSA, 150 iterations x 16 games, every opening
 * played with colours swapped, 25k nodes per move), starting from the
 * brief-derived weights (BRIEF_WEIGHTS).
 *
 * Validation (scripts/tune.ts --validate, 200 games at 150k nodes per move,
 * colours swapped on every opening):
 *   tuned vs brief  87 wins, 68 draws, 45 losses  =  60.5% +/- 6.8%  (~ +74 Elo)
 *
 * Main changes vs. the brief-derived weights: pieces near the nodes, pressure
 * on empty nodes, mobility and the safety of node occupants matter more; the
 * penalty for a single hanging piece matters less (quiescence search resolves it).
 */
import { BRIEF_WEIGHTS, type EvalWeights } from './evaluation';

export const TUNED_WEIGHTS: Readonly<EvalWeights> = Object.freeze({
  ...BRIEF_WEIGHTS,
  materialScale: 54,
  node: 118,
  multiNodeBonus: 144,
  proximityScale: 131,
  nodePressure: 20,
  occupantDefended: 16,
  occupantThreatened: 77,
  occupantCapturable: 37,
  hangingFirst: 9,
  hangingSecond: 48,
  mobility: 4,
  shieldAvailable: 23,
  tempo: 10,
});
