/**
 * Promise-based client for the AI Web Worker.
 *
 * - One search at a time; `cancel()` terminates the worker (a running search
 *   cannot be interrupted otherwise) and transparently starts a fresh one.
 * - Falls back to running the engine on the main thread when Web Workers are
 *   unavailable (unit tests) or cannot be loaded (restrictive hosting / CSP):
 *   if the worker fails before it ever answered, every pending request is
 *   re-run inline and the client stays in inline mode.
 */
import { reportLoadFailure } from '../app/updates';
import { SearchEngine, assessDrawOffer, getAIConfig, type DrawDecision, type SearchProgress, type SearchResult } from '../engine/ai';
import { Position } from '../engine/gameState';
import type { Difficulty, Player } from '../types/game';
import type { AIOverrides, AIWorkerRequest, AIWorkerResponse } from './protocol';

export class SearchCancelledError extends Error {
  constructor() {
    super('AI search cancelled');
    this.name = 'SearchCancelledError';
  }
}

interface Pending {
  resolve: (value: SearchResult | DrawDecision) => void;
  reject: (reason: unknown) => void;
  onProgress?: (p: SearchProgress) => void;
  /** The request as sent to the worker. */
  request: AIWorkerRequest & { id: number };
  /** Runs the same request on the main thread. */
  runInline: () => SearchResult | DrawDecision;
}

export class AIClient {
  private worker: Worker | null = null;
  /** True once the current worker has answered at least once. */
  private workerHealthy = false;
  /** Set when workers proved unusable in this environment. */
  private inlineOnly = false;
  private inline: SearchEngine | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();

  constructor() {
    this.spawn();
  }

  get usesWorker(): boolean {
    return this.worker !== null;
  }

  private spawn(): void {
    if (this.inlineOnly || typeof Worker === 'undefined') return;
    try {
      const worker = new Worker(new URL('../workers/aiWorker.ts', import.meta.url), { type: 'module' });
      this.workerHealthy = false;
      worker.onmessage = (e: MessageEvent<AIWorkerResponse>) => {
        this.workerHealthy = true;
        this.handle(e.data);
      };
      worker.onerror = (e) => {
        e.preventDefault?.();
        worker.terminate();
        if (this.worker === worker) this.worker = null;
        if (!this.workerHealthy) {
          // The worker never worked here: switch to main-thread search for good. Its file may be gone
          // because a new version was deployed: the app checks, and offers a reload.
          reportLoadFailure();
          this.inlineOnly = true;
          const queued = [...this.pending.values()];
          for (const p of queued) this.scheduleInline(p);
          return;
        }
        const err = new Error(e.message || 'AI worker crashed');
        for (const p of this.pending.values()) p.reject(err);
        this.pending.clear();
        this.spawn();
      };
      this.worker = worker;
    } catch {
      this.worker = null;
      this.inlineOnly = true;
    }
  }

  private handle(msg: AIWorkerResponse): void {
    const p = this.pending.get(msg.id);
    if (!p) return;
    switch (msg.type) {
      case 'progress':
        p.onProgress?.(msg.progress);
        break;
      case 'result':
        this.pending.delete(msg.id);
        p.resolve(msg.result);
        break;
      case 'draw-decision':
        this.pending.delete(msg.id);
        p.resolve(msg.decision);
        break;
      case 'error':
        this.pending.delete(msg.id);
        p.reject(new Error(msg.message));
        break;
    }
  }

  private inlineEngine(): SearchEngine {
    if (!this.inline) this.inline = new SearchEngine(18);
    return this.inline;
  }

  private scheduleInline(p: Pending): void {
    const id = p.request.id;
    setTimeout(() => {
      if (!this.pending.has(id)) return;
      try {
        const value = p.runInline();
        if (this.pending.has(id)) {
          this.pending.delete(id);
          p.resolve(value);
        }
      } catch (err) {
        this.pending.delete(id);
        p.reject(err);
      }
    }, 0);
  }

  private dispatch(p: Pending): void {
    this.pending.set(p.request.id, p);
    if (this.worker) this.worker.postMessage(p.request);
    else this.scheduleInline(p);
  }

  /** Ask the AI for a move. */
  search(
    position: Position,
    difficulty: Difficulty,
    overrides?: AIOverrides,
    onProgress?: (p: SearchProgress) => void,
  ): Promise<SearchResult> {
    const id = this.nextId++;
    const snapshot = position.clone();
    return new Promise<SearchResult>((resolve, reject) => {
      this.dispatch({
        resolve: resolve as Pending['resolve'],
        reject,
        onProgress,
        request: { type: 'search', id, position: position.serialize(), difficulty, overrides },
        runInline: () => this.inlineEngine().search(snapshot, getAIConfig(difficulty, overrides), onProgress),
      });
    });
  }

  /** Ask the AI whether it accepts a draw. */
  drawOffer(position: Position, aiPlayer: Player, difficulty: Difficulty): Promise<DrawDecision> {
    const id = this.nextId++;
    const snapshot = position.clone();
    return new Promise<DrawDecision>((resolve, reject) => {
      this.dispatch({
        resolve: resolve as Pending['resolve'],
        reject,
        request: { type: 'draw-offer', id, position: position.serialize(), aiPlayer, difficulty },
        runInline: () => assessDrawOffer(snapshot, aiPlayer, difficulty, this.inlineEngine()),
      });
    });
  }

  /** Clear the AI's transposition table / history (new game). */
  reset(): void {
    if (this.worker) this.worker.postMessage({ type: 'reset' } satisfies AIWorkerRequest);
    this.inline?.reset();
  }

  /** Abort every outstanding request. */
  cancel(): void {
    if (this.pending.size === 0) return;
    for (const p of this.pending.values()) p.reject(new SearchCancelledError());
    this.pending.clear();
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
      this.spawn();
    }
  }

  dispose(): void {
    this.cancel();
    this.worker?.terminate();
    this.worker = null;
  }
}
