/**
 * Creates a simulation Web Worker. Kept in one place so Vite can statically
 * detect and bundle the worker entry (src/workers/simWorker.ts).
 */
export function createSimWorker(): Worker {
  return new Worker(new URL('../workers/simWorker.ts', import.meta.url), { type: 'module', name: 'realms-sim' });
}

export function workersSupported(): boolean {
  return typeof Worker !== 'undefined';
}
