/**
 * Command-line balance simulator (the Test Lab without the browser).
 *
 *   npx tsx scripts/simulate.ts --matches 100 --blue hard --purple hard --budget fast
 *
 * Options:
 *   --matches N        number of matches (default 40)
 *   --blue LEVEL       easy | medium | hard (default hard)
 *   --purple LEVEL     easy | medium | hard (default hard)
 *   --budget B         fast | standard | thorough (default fast)
 *   --ruleset ID       standard | standard-three | official | balanced | ... (default standard; see src/engine/variants.ts)
 *   --first blue|purple   who moves first (default blue, as in the official rules)
 *   --alternate        alternate the first player every match
 *   --opening N        random opening half-moves (default 4)
 *   --max-plies N      length cap (default 400)
 *   --workers N        worker threads (default: cores - 1)
 *   --out FILE         write JSON results; a .csv sibling is written too
 */
import { writeFileSync } from 'node:fs';
import { aggregateResults, balanceReport, simAIConfig, type SimBudget, type SimMatchSummary } from '../src/engine/simulation';
import { resultsCSV } from '../src/lab/export';
import { recruitmentStats } from '../src/lab/stats';
import { RULE_VARIANTS, getVariant } from '../src/engine/variants';
import { PIECE_NAMES, type Difficulty, type Player } from '../src/types/game';
import { SimPool } from './nodePool';

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
const flag = (name: string) => process.argv.includes(`--${name}`);

const matches = Number(arg('matches', '40'));
const rulesetId = arg('ruleset', 'standard');
if (!RULE_VARIANTS.some((v) => v.id === rulesetId)) {
  console.error(`Unknown ruleset "${rulesetId}". Choose one of: ${RULE_VARIANTS.map((v) => v.id).join(', ')}`);
  process.exit(2);
}
const variant = getVariant(rulesetId);
const blue = arg('blue', 'hard') as Difficulty;
const purple = arg('purple', 'hard') as Difficulty;
const budget = arg('budget', 'fast') as SimBudget;
const first: Player = arg('first', 'blue') === 'purple' ? 1 : 0;
const alternate = flag('alternate');
const opening = Number(arg('opening', '4'));
const maxPlies = Number(arg('max-plies', '400'));
const workers = Number(arg('workers', '0')) || undefined;
const out = arg('out', '');

const pool = new SimPool(workers);
console.log(`Running ${matches} matches: Blue ${blue} vs Purple ${purple}, budget ${budget}, ${pool.size} workers`);
const t0 = Date.now();
let done = 0;
const results: SimMatchSummary[] = await Promise.all(
  Array.from({ length: matches }, (_, i) => {
    const seed = 1000 + i;
    const firstPlayer: Player = alternate ? ((i % 2) as Player) : first;
    return pool
      .run<SimMatchSummary>({
        index: i,
        seed,
        configs: [simAIConfig(blue, budget, seed), simAIConfig(purple, budget, seed + 1)],
        labels: [`Blue ${blue}`, `Purple ${purple}`],
        rules: { ...variant.rules, firstPlayer },
        maxPlies,
        openingRandomPlies: opening,
        openingMargin: 40,
        full: true,
      })
      .then((r) => {
        done++;
        process.stdout.write(`\r${done}/${matches} done`);
        return r;
      });
  }),
);
await pool.close();
console.log(`\nFinished in ${((Date.now() - t0) / 1000).toFixed(1)}s`);

const agg = aggregateResults(results);
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
console.log(`\nBlue wins ${agg.wins[0]} (${pct(agg.winRate[0])})  Purple wins ${agg.wins[1]} (${pct(agg.winRate[1])})  Draws ${agg.draws} (${pct(agg.drawRate)})`);
console.log(`Length: avg ${agg.avgPlies.toFixed(1)} plies, median ${agg.medianPlies}, min ${agg.minPlies}, max ${agg.maxPlies}`);
console.log(`Result reasons: ${JSON.stringify(agg.reasons)}`);
console.log(`Captures/match ${agg.avgCaptures.toFixed(2)}, shifts/match ${agg.avgShifts.toFixed(2)}, shields/match ${agg.avgShields.toFixed(2)}`);
console.log(`Captured by type: ${agg.capturedByType.map((c, t) => `${PIECE_NAMES[t]} ${c}`).join(', ')}`);
console.log(`Node hold share [Blue, Purple]: ${agg.nodeHoldShare.map((r) => `[${pct(r[0])}, ${pct(r[1])}]`).join(' ')}`);
console.log(`Piece move share: ${agg.pieceMoveShare.map((s, t) => `${PIECE_NAMES[t]} ${pct(s)}`).join(', ')}`);
console.log(`Repeated games: ${pct(agg.repeatedGameRate)}`);
if (variant.rules.recruitment) {
  const r = recruitmentStats(results);
  const n = results.length;
  const rate = (o: [number, number, number]) => {
    const t = o[0] + o[1] + o[2];
    return t ? `Blue ${pct(o[0] / t)}, Purple ${pct(o[1] / t)}, draws ${pct(o[2] / t)} (${t} matches)` : 'none';
  };
  console.log('\nRecruitment:');
  console.log(`  per match: Blue ${r.perMatch[0].toFixed(2)}, Purple ${r.perMatch[1].toFixed(2)}; matches with a recruitment ${r.matchesWith} (${pct(n ? r.matchesWith / n : 0)})`);
  console.log(`  by type: ${r.byType.map((c, t) => `${PIECE_NAMES[t]} ${c}`).join(', ')}`);
  console.log(`  with recruitment:    ${rate(r.outcomesWith)}, avg ${r.avgPliesWith.toFixed(0)} half-moves`);
  console.log(`  without recruitment: ${rate(r.outcomesWithout)}, avg ${r.avgPliesWithout.toFixed(0)} half-moves`);
}
console.log('\nBalance report:');
for (const f of balanceReport(agg, results, variant.rules)) console.log(` [${f.severity}] ${f.title} - ${f.detail}`);

if (out) {
  writeFileSync(out, JSON.stringify({ aggregate: agg, results }, null, 2));
  // The Test Lab's CSV: one column per piece type (the Ram included) and one pair per node, taken from the results.
  writeFileSync(out.replace(/\.json$/i, '') + '.csv', resultsCSV(results, []));
  console.log(`\nWrote ${out}`);
}
