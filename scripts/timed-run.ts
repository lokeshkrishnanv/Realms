/**
 * Time-limited AI-against-AI games run side by side, for a fixed stretch of time.
 *
 *   npx tsx scripts/timed-run.ts --move-ms 5000 --start-minutes 30 --workers 14 --level hard --out run.json
 *
 * Each side thinks `--move-ms` per move (a time limit, like the app's Hard AI,
 * rather than the node budgets of scripts/simulate.ts). New games start only
 * during the first `--start-minutes`; every game started is played to its end,
 * so long, drawish games are not cut off (which would flatter the decisive
 * ones). Games are capped at `--max-plies` half-moves like the Test Lab.
 */
import { writeFileSync } from 'node:fs';
import { getAIConfig } from '../src/engine/ai';
import { aggregateResults, type SimMatchSummary } from '../src/engine/simulation';
import { getVariant } from '../src/engine/variants';
import { recruitmentStats } from '../src/lab/stats';
import type { Difficulty } from '../src/types/game';
import { SimPool } from './nodePool';

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
const moveMs = Number(arg('move-ms', '5000'));
const startMinutes = Number(arg('start-minutes', '30'));
const workers = Number(arg('workers', '14'));
const level = arg('level', 'hard') as Difficulty;
const maxPlies = Number(arg('max-plies', '400'));
const seedBase = Number(arg('seed', '900000'));
const out = arg('out', '');
const rules = getVariant(arg('ruleset', 'standard')).rules;

const pool = new SimPool(workers);
const t0 = Date.now();
const stopStarting = t0 + startMinutes * 60_000;
const results: SimMatchSummary[] = [];
let started = 0;
const elapsed = () => `${((Date.now() - t0) / 60_000).toFixed(1)} min`;

console.log(`${level} vs ${level}, ${moveMs / 1000} s a move, ${workers} games at once, new games for ${startMinutes} min, cap ${maxPlies} half-moves`);

/** One worker's loop: play games back to back until new games stop. */
async function lane(): Promise<void> {
  while (Date.now() < stopStarting) {
    const i = started++;
    const seed = seedBase + i;
    const cfg = (s: number) => getAIConfig(level, { timeLimitMs: moveMs, nodeLimit: 0, seed: s });
    const r = await pool.run<SimMatchSummary>({
      index: i,
      seed,
      configs: [cfg(seed * 2 + 1), cfg(seed * 2 + 2)],
      labels: ['Blue', 'Purple'],
      rules,
      maxPlies,
      openingRandomPlies: 4,
      openingMargin: 40,
      full: true,
    });
    results.push(r);
    const who = r.winner === null ? 'draw' : r.winner === 0 ? 'Blue wins' : 'Purple wins';
    console.log(`  [${elapsed()}] game ${i + 1}: ${who} (${r.reason}), ${r.plies} half-moves, depth ${r.avgDepth.map((d) => d.toFixed(1)).join(' / ')}`);
  }
}

await Promise.all(Array.from({ length: workers }, () => lane()));
await pool.close();

const agg = aggregateResults(results);
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const n = results.length;
const depth = n ? results.reduce((a, r) => a + (r.avgDepth[0] + r.avgDepth[1]) / 2, 0) / n : 0;
const maxDepth = n ? Math.max(...results.map((r) => Math.max(r.avgDepth[0], r.avgDepth[1]))) : 0;
console.log(`\nFinished ${n} games in ${elapsed()}`);
console.log(`Blue wins ${agg.wins[0]} (${pct(agg.winRate[0])})  Purple wins ${agg.wins[1]} (${pct(agg.winRate[1])})  Draws ${agg.draws} (${pct(agg.drawRate)})`);
console.log(`Length: avg ${agg.avgPlies.toFixed(0)} half-moves, median ${agg.medianPlies}; reasons ${JSON.stringify(agg.reasons)}`);
console.log(`Search depth: ${depth.toFixed(1)} half-moves on average per game (best game average ${maxDepth.toFixed(1)})`);
if (rules.recruitment) {
  const r = recruitmentStats(results);
  console.log(`Recruitment: ${(r.perMatch[0] + r.perMatch[1]).toFixed(1)} per game; captures ${agg.avgCaptures.toFixed(1)} per game`);
}
if (out) writeFileSync(out, JSON.stringify({ moveMs, startMinutes, workers, level, results }, null, 2));
