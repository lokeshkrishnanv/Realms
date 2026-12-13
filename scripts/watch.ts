/**
 * Print one AI-vs-AI game move by move with the AI's evaluation and depth.
 *
 *   npx tsx scripts/watch.ts --blue hard --purple hard --nodes 150000 --seed 3
 */
import { SearchEngine, getAIConfig } from '../src/engine/ai';
import { createMatch, playMove, resultSummary } from '../src/engine/game';
import type { Difficulty } from '../src/types/game';

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
const blue = arg('blue', 'hard') as Difficulty;
const purple = arg('purple', 'hard') as Difficulty;
const nodes = Number(arg('nodes', '150000'));
const seed = Number(arg('seed', '1'));
const maxPlies = Number(arg('max', '300'));

const engines = [new SearchEngine(20), new SearchEngine(20)];
let match = createMatch();
while (!match.result && match.records.length < maxPlies) {
  const side = match.position.turn;
  const diff = side === 0 ? blue : purple;
  const res = engines[side].search(
    match.position,
    getAIConfig(diff, { timeLimitMs: 0, nodeLimit: diff === 'hard' ? nodes : 0, seed: seed * 1000 + match.records.length }),
  );
  match = playMove(match, res.move, { evaluation: side === 0 ? res.score : -res.score, searchDepth: res.depth });
  const r = match.records[match.records.length - 1];
  const ev = (r.evaluation ?? 0) / 100;
  console.log(
    `${String(r.ply).padStart(3)} ${side === 0 ? 'Blue  ' : 'Purple'} ${r.notation.padEnd(18)} eval(Blue) ${ev >= 0 ? '+' : ''}${ev.toFixed(2).padStart(7)}  d${res.depth}  ${res.reason}`,
  );
}
console.log('\n' + resultSummary(match.result));
