/**
 * Dev helper: generate a few finished human-vs-AI style games (played by the
 * engine) in the localStorage format used by the Analysis page.
 *
 *   npx tsx scripts/make-seed-games.ts <out.json>
 */
import { writeFileSync } from 'node:fs';
import { SearchEngine, getAIConfig } from '../src/engine/ai';
import { createMatch, playMove, resign, serializeMatch } from '../src/engine/game';
import type { Difficulty, Player } from '../src/types/game';

const out = process.argv[2] ?? 'seed-games.json';
const engine = new SearchEngine(18);
const specs: { human: Player; difficulty: Difficulty; seed: number; resignAt?: number }[] = [
  { human: 0, difficulty: 'easy', seed: 11 },
  { human: 1, difficulty: 'medium', seed: 23 },
  { human: 0, difficulty: 'hard', seed: 37, resignAt: 34 },
];
const games = specs.map((spec, gi) => {
  const start = Date.now() - (gi + 1) * 3_600_000;
  let t = start;
  let match = createMatch({ now: start });
  while (!match.result && match.records.length < 240) {
    if (spec.resignAt && match.records.length >= spec.resignAt) {
      match = resign(match, spec.human, t);
      break;
    }
    const side = match.position.turn;
    const isHuman = side === spec.human;
    const res = engine.search(
      match.position,
      getAIConfig(isHuman ? 'medium' : spec.difficulty, { timeLimitMs: 0, nodeLimit: isHuman ? 6000 : 20000, seed: spec.seed + match.records.length }),
    );
    t += isHuman ? 4000 + ((match.records.length * 7919) % 9000) : 900 + ((match.records.length * 104729) % 1500);
    match = playMove(match, res.move, {
      now: t,
      evaluation: isHuman ? undefined : side === 0 ? res.score : -res.score,
      searchDepth: isHuman ? undefined : res.depth,
    });
  }
  return {
    id: match.id,
    humanColor: spec.human,
    difficulty: spec.difficulty,
    result: match.result,
    startedAt: match.startedAt,
    endedAt: match.endedAt ?? t,
    plies: match.records.length,
    undoUsed: gi === 1,
    match: serializeMatch(match),
  };
});
writeFileSync(out, JSON.stringify(games));
console.log(`wrote ${games.length} games to ${out}: ${games.map((g) => `${g.plies} plies ${g.result?.reason}`).join(', ')}`);
