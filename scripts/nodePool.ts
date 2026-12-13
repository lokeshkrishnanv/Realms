/**
 * Tiny worker_threads pool for running simulated matches in parallel from Node.
 */
import { Worker } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import type { NodeSimJob } from './simWorkerNode';

export class SimPool {
  private readonly workers: Worker[] = [];
  private readonly idle: Worker[] = [];
  private readonly queue: { job: NodeSimJob; resolve: (v: unknown) => void; reject: (e: unknown) => void }[] = [];
  private readonly pending = new Map<Worker, { resolve: (v: unknown) => void; reject: (e: unknown) => void }>();

  constructor(size = Math.max(1, availableParallelism() - 1)) {
    for (let i = 0; i < size; i++) {
      const w = new Worker(new URL('./simWorkerNode.ts', import.meta.url), { execArgv: ['--import', 'tsx'] });
      w.on('message', (msg) => {
        const p = this.pending.get(w);
        this.pending.delete(w);
        this.idle.push(w);
        p?.resolve(msg);
        this.pump();
      });
      w.on('error', (err) => {
        const p = this.pending.get(w);
        this.pending.delete(w);
        p?.reject(err);
      });
      this.workers.push(w);
      this.idle.push(w);
    }
  }

  get size(): number {
    return this.workers.length;
  }

  run<T>(job: NodeSimJob): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.queue.push({ job, resolve: resolve as (v: unknown) => void, reject });
      this.pump();
    });
  }

  private pump(): void {
    while (this.idle.length > 0 && this.queue.length > 0) {
      const w = this.idle.pop()!;
      const item = this.queue.shift()!;
      this.pending.set(w, { resolve: item.resolve, reject: item.reject });
      w.postMessage(item.job);
    }
  }

  async close(): Promise<void> {
    await Promise.all(this.workers.map((w) => w.terminate()));
  }
}
