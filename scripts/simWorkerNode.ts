/**
 * worker_threads worker used by scripts/simulate.ts and scripts/tune.ts.
 * Receives match jobs, plays them with the shared engine code, posts summaries.
 */
import { parentPort } from 'node:worker_threads';
import { SearchEngine, type AIConfig } from '../src/engine/ai';
import { runSimulatedMatch } from '../src/engine/simulation';
import type { PositionSetup } from '../src/engine/gameState';
import type { RulesConfig } from '../src/types/game';

export interface NodeSimJob {
  index: number;
  seed: number;
  configs: [AIConfig, AIConfig];
  labels: [string, string];
  rules?: Partial<RulesConfig>;
  setup?: PositionSetup;
  maxPlies: number;
  openingRandomPlies: number;
  openingMargin: number;
  /** Return full summaries (true) or only the result essentials (false). */
  full: boolean;
}

const engines: [SearchEngine, SearchEngine] = [new SearchEngine(18), new SearchEngine(18)];

parentPort!.on('message', (job: NodeSimJob | 'exit') => {
  if (job === 'exit') {
    process.exit(0);
  }
  const summary = runSimulatedMatch(
    {
      configs: job.configs,
      rules: job.rules,
      setup: job.setup,
      maxPlies: job.maxPlies,
      openingRandomPlies: job.openingRandomPlies,
      openingMargin: job.openingMargin,
      seed: job.seed,
      engines,
    },
    job.index,
    job.labels,
  );
  parentPort!.postMessage(
    job.full
      ? summary
      : { index: summary.index, winner: summary.winner, reason: summary.reason, plies: summary.plies },
  );
});
