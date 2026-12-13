/**
 * Message protocol between the Test Lab (main thread) and the simulation
 * Web Workers (src/workers/simWorker.ts).
 */
import type { AIConfig } from '../engine/ai';
import type { SimMatchSummary } from '../engine/simulation';
import type { Move, RulesConfig } from '../types/game';

/** One AI-versus-AI match to play. Everything is structured-cloneable. */
export interface SimJob {
  /** Id of the run (or spectator session) this job belongs to. */
  runId: string;
  /** 0-based match index within the run. */
  index: number;
  seed: number;
  /** AI configuration for [Blue, Purple], built with simAIConfig. */
  configs: [AIConfig, AIConfig];
  labels: [string, string];
  rules: Partial<RulesConfig>;
  maxPlies: number;
  openingRandomPlies: number;
  openingMargin: number;
}

export type SimWorkerRequest =
  /** Play a whole match and post its summary. */
  | { type: 'run'; job: SimJob }
  /** Play a match, posting every move as soon as it is chosen (spectator mode). */
  | { type: 'spectate'; job: SimJob };

export type SimWorkerResponse =
  | { type: 'result'; runId: string; summary: SimMatchSummary }
  | {
      type: 'move';
      runId: string;
      /** 1-based half-move number. */
      ply: number;
      move: Move;
      /** AI evaluation after the move, Blue's perspective. */
      evaluation: number | null;
      /** Deepest completed search iteration for the move. */
      depth: number | null;
    }
  | { type: 'spectate-end'; runId: string; summary: SimMatchSummary }
  | { type: 'error'; runId: string; index: number; message: string };
