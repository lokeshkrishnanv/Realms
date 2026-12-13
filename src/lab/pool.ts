/**
 * A pool of simulation Web Workers.
 *
 * - Each worker plays one match at a time (it owns two SearchEngine instances).
 * - Finished SimMatchSummary objects are streamed back through `onResult`.
 * - `terminate()` stops every worker immediately; nothing is reported afterwards.
 * - A crashed worker is replaced; if workers cannot start at all the pool
 *   reports a fatal error instead of retrying forever.
 */
import { reportLoadFailure } from '../app/updates';
import type { SimMatchSummary } from '../engine/simulation';
import type { SimJob, SimWorkerRequest, SimWorkerResponse } from './protocol';
import { createSimWorker, workersSupported } from './workerFactory';

export interface PoolHandlers {
  onResult(summary: SimMatchSummary): void;
  onJobError(index: number, message: string): void;
  /** Workers could not be started (or kept crashing before finishing any match). */
  onFatal(message: string): void;
  /** Every job has finished (successfully or not). */
  onDrained(): void;
}

export class SimWorkerPool {
  private readonly workers = new Set<Worker>();
  private readonly inFlight = new Map<Worker, SimJob>();
  private queue: SimJob[] = [];
  private remaining = 0;
  private successes = 0;
  private crashes = 0;
  private disposed = false;
  private readonly size: number;
  private readonly handlers: PoolHandlers;

  constructor(size: number, handlers: PoolHandlers) {
    this.size = Math.max(1, Math.floor(size));
    this.handlers = handlers;
  }

  /** Number of workers currently alive. */
  get active(): number {
    return this.workers.size;
  }

  run(jobs: SimJob[]): void {
    if (this.disposed) return;
    if (!workersSupported()) {
      this.fatal('This browser does not support Web Workers, which the Test Lab needs to run simulations.');
      return;
    }
    this.queue = jobs.slice();
    this.remaining = jobs.length;
    if (jobs.length === 0) {
      this.finish();
      return;
    }
    const n = Math.min(this.size, jobs.length);
    for (let i = 0; i < n && !this.disposed; i++) {
      const w = this.spawn();
      if (!w) return;
      this.dispatch(w);
    }
  }

  /** Stop immediately. Results still in flight are discarded. */
  terminate(): void {
    this.disposed = true;
    this.queue = [];
    for (const w of this.workers) w.terminate();
    this.workers.clear();
    this.inFlight.clear();
  }

  private spawn(): Worker | null {
    let w: Worker;
    try {
      w = createSimWorker();
    } catch (err) {
      this.fatal(`Could not start a simulation worker: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
    w.onmessage = (e: MessageEvent<SimWorkerResponse>) => this.handleMessage(w, e.data);
    w.onerror = (e: ErrorEvent) => {
      e.preventDefault();
      this.handleCrash(w, e.message || 'A simulation worker crashed.');
    };
    w.onmessageerror = () => this.handleCrash(w, 'A simulation worker sent an unreadable message.');
    this.workers.add(w);
    return w;
  }

  private dispatch(w: Worker): void {
    if (this.disposed) return;
    const job = this.queue.shift();
    if (!job) {
      this.retire(w);
      return;
    }
    this.inFlight.set(w, job);
    const msg: SimWorkerRequest = { type: 'run', job };
    w.postMessage(msg);
  }

  private retire(w: Worker): void {
    this.inFlight.delete(w);
    this.workers.delete(w);
    w.terminate();
  }

  private handleMessage(w: Worker, msg: SimWorkerResponse): void {
    if (this.disposed) return;
    const job = this.inFlight.get(w);
    if (!job) return;
    if (msg.type === 'result') {
      this.inFlight.delete(w);
      this.successes++;
      this.crashes = 0;
      this.remaining--;
      this.handlers.onResult(msg.summary);
    } else if (msg.type === 'error') {
      this.inFlight.delete(w);
      this.remaining--;
      this.handlers.onJobError(job.index, msg.message);
    } else {
      return;
    }
    if (this.disposed) return;
    if (this.remaining <= 0) {
      this.finish();
      return;
    }
    this.dispatch(w);
  }

  private handleCrash(w: Worker, message: string): void {
    if (this.disposed) return;
    const job = this.inFlight.get(w);
    this.retire(w);
    this.crashes++;
    if (this.successes === 0 && this.crashes >= Math.min(3, this.size)) {
      // Often the worker file is gone because a new version was deployed: the app checks, and offers a reload.
      reportLoadFailure();
      this.fatal(`Simulation workers failed to start: ${message}`);
      return;
    }
    if (job) {
      this.remaining--;
      this.handlers.onJobError(job.index, message);
      if (this.disposed) return;
    }
    if (this.remaining <= 0) {
      this.finish();
      return;
    }
    if (this.queue.length > 0) {
      const replacement = this.spawn();
      if (replacement) this.dispatch(replacement);
    }
  }

  private finish(): void {
    if (this.disposed) return;
    this.terminate();
    this.handlers.onDrained();
  }

  private fatal(message: string): void {
    if (this.disposed) return;
    this.terminate();
    this.handlers.onFatal(message);
  }
}
