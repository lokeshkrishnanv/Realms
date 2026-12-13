/**
 * Difficulty ladder: plays each pair of difficulty levels against each other
 * with colours swapped on every opening, so Blue's structural advantage cancels.
 *
 *   npx tsx scripts/ladder.ts --pairs 20 --budget fast --workers 8
 */
import { simAIConfig, type SimBudget } from '../src/engine/simulation';
import type { Difficulty, Player } from '../src/types/game';
import { SimPool } from './nodePool';

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
const pairs = Number(arg('pairs', '20'));
const budget = arg('budget', 'fast') as SimBudget;
const workers = Number(arg('workers', '0')) || undefined;
const matchups: [Difficulty, Difficulty][] = [
  ['hard', 'medium'],
  ['medium', 'easy'],
  ['hard', 'easy'],
];

interface Mini {
  winner: Player | null;
  plies: number;
}

const pool = new SimPool(workers);
console.log(`Ladder: ${pairs} openings x 2 colours per matchup, budget ${budget}, ${pool.size} workers`);
for (const [a, b] of matchups) {
  const jobs: Promise<{ r: Mini; aIsBlue: boolean }>[] = [];
  for (let i = 0; i < pairs; i++) {
    for (const aIsBlue of [true, false]) {
      const seed = 7000 + i;
      const ca = simAIConfig(a, budget, seed);
      const cb = simAIConfig(b, budget, seed + 1);
      jobs.push(
        pool
          .run<Mini>({
            index: i,
            seed,
            configs: aIsBlue ? [ca, cb] : [cb, ca],
            labels: aIsBlue ? [a, b] : [b, a],
            maxPlies: 400,
            openingRandomPlies: 4,
            openingMargin: 40,
            full: false,
          })
          .then((r) => ({ r, aIsBlue })),
      );
    }
  }
  const res = await Promise.all(jobs);
  let w = 0;
  let d = 0;
  let l = 0;
  let plies = 0;
  for (const { r, aIsBlue } of res) {
    plies += r.plies;
    if (r.winner === null) d++;
    else if ((r.winner === 0) === aIsBlue) w++;
    else l++;
  }
  const score = ((w + d / 2) / res.length) * 100;
  console.log(`${a.padEnd(6)} vs ${b.padEnd(6)}: ${w}W ${d}D ${l}L  (score ${score.toFixed(1)}%, avg ${(plies / res.length).toFixed(0)} plies)`);
}
await pool.close();
