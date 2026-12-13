/**
 * Message protocol between the UI thread and the AI Web Worker.
 */
import type { AIConfig, DrawDecision, SearchProgress, SearchResult } from '../engine/ai';
import type { SerializedPosition } from '../engine/gameState';
import type { Difficulty, Player } from '../types/game';

/** Search overrides that can be sent to the worker (weights are chosen by difficulty). */
export type AIOverrides = Partial<Omit<AIConfig, 'weights'>>;

export type AIWorkerRequest =
  | { type: 'search'; id: number; position: SerializedPosition; difficulty: Difficulty; overrides?: AIOverrides }
  | { type: 'draw-offer'; id: number; position: SerializedPosition; aiPlayer: Player; difficulty: Difficulty }
  | { type: 'reset' };

export type AIWorkerResponse =
  | { type: 'progress'; id: number; progress: SearchProgress }
  | { type: 'result'; id: number; result: SearchResult }
  | { type: 'draw-decision'; id: number; decision: DrawDecision }
  | { type: 'error'; id: number; message: string };
