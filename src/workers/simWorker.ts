/**
 * Test Lab simulation worker.
 *
 * Owns two SearchEngine instances (one per side) and plays AI-versus-AI
 * matches with the engine's runSimulatedMatch():
 *  - 'run'      -> plays a whole match and posts its SimMatchSummary;
 *  - 'spectate' -> plays a match and posts every encoded move as soon as it is
 *                  chosen, then the summary (used by "Watch a match").
 * The worker never touches the DOM or any storage.
 */
import { SearchEngine } from '../engine/ai';
import type { MatchState } from '../engine/game';
import { runSimulatedMatch, type SimMatchOptions } from '../engine/simulation';
import type { SimJob, SimWorkerRequest, SimWorkerResponse } from '../lab/protocol';

interface WorkerScope {
  postMessage(message: SimWorkerResponse): void;
  onmessage: ((event: MessageEvent<SimWorkerRequest>) => void) | null;
}
const scope = self as unknown as WorkerScope;

/** One engine per side; runSimulatedMatch resets both before every match. */
const engines: [SearchEngine, SearchEngine] = [new SearchEngine(18), new SearchEngine(18)];

function optionsFor(job: SimJob, onMove?: (match: MatchState) => void): SimMatchOptions {
  return {
    configs: job.configs,
    rules: job.rules,
    maxPlies: job.maxPlies,
    openingRandomPlies: job.openingRandomPlies,
    openingMargin: job.openingMargin,
    seed: job.seed,
    engines,
    onMove,
  };
}

scope.onmessage = (event: MessageEvent<SimWorkerRequest>) => {
  const msg = event.data;
  const job = msg.job;
  try {
    if (msg.type === 'run') {
      const summary = runSimulatedMatch(optionsFor(job), job.index, job.labels);
      scope.postMessage({ type: 'result', runId: job.runId, summary });
    } else {
      const summary = runSimulatedMatch(
        optionsFor(job, (match) => {
          const rec = match.records[match.records.length - 1];
          if (!rec) return;
          scope.postMessage({
            type: 'move',
            runId: job.runId,
            ply: rec.ply,
            move: rec.move,
            evaluation: rec.evaluation ?? null,
            depth: rec.searchDepth ?? null,
          });
        }),
        job.index,
        job.labels,
      );
      scope.postMessage({ type: 'spectate-end', runId: job.runId, summary });
    }
  } catch (err) {
    scope.postMessage({
      type: 'error',
      runId: job.runId,
      index: job.index,
      message: err instanceof Error ? err.message : String(err),
    });
  }
};
