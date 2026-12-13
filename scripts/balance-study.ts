/**
 * Reproducible balance study. Runs several controlled AI-vs-AI configurations
 * (official rules, swapped first player, alternative objective placements,
 * weaker AIs) and writes a markdown report.
 *
 *   npx tsx scripts/balance-study.ts --scale 1 --out docs/balance-report.md
 *
 * --scale multiplies the number of matches of every experiment.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { squareLabel } from '../src/engine/board';
import {
  aggregateResults,
  balanceReport,
  simAIConfig,
  type SimAggregate,
  type SimBudget,
  type SimMatchSummary,
} from '../src/engine/simulation';
import { getVariant } from '../src/engine/variants';
import { PIECE_NAMES, type Difficulty, type Player } from '../src/types/game';
import { SimPool } from './nodePool';

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
const scale = Number(arg('scale', '1'));
const out = arg('out', 'docs/balance-report.md');
const workers = Number(arg('workers', '0')) || undefined;

interface Experiment {
  id: string;
  title: string;
  question: string;
  matches: number;
  blue: Difficulty;
  purple: Difficulty;
  budget: SimBudget;
  first: Player;
  variant: string;
}

const EXPERIMENTS: Experiment[] = [
  {
    id: 'A',
    title: 'Official rules - Hard vs Hard',
    question: 'Is the game balanced between Blue and Purple as specified?',
    matches: 200,
    blue: 'hard',
    purple: 'hard',
    budget: 'standard',
    first: 0,
    variant: 'official',
  },
  {
    id: 'B',
    title: 'Official objectives, Purple moves first',
    question: 'How much of the imbalance comes from moving first?',
    matches: 100,
    blue: 'hard',
    purple: 'hard',
    budget: 'standard',
    first: 1,
    variant: 'official',
  },
  {
    id: 'C',
    title: 'Mirrored objectives (one rank closer to Purple), Blue first',
    question: 'How much of the imbalance comes from where the objectives sit?',
    matches: 100,
    blue: 'hard',
    purple: 'hard',
    budget: 'standard',
    first: 0,
    variant: 'mirrored',
  },
  {
    id: 'D',
    title: 'Split-centre objectives (Surface D4, Surface E5, Shadow D5), Blue first',
    question: 'Does a split objective layout neutralise the imbalance?',
    matches: 100,
    blue: 'hard',
    purple: 'hard',
    budget: 'standard',
    first: 0,
    variant: 'split',
  },
  {
    id: 'E',
    title: 'Official rules - Medium vs Medium',
    question: 'Does the imbalance persist with weaker, shallower play?',
    matches: 100,
    blue: 'medium',
    purple: 'medium',
    budget: 'standard',
    first: 0,
    variant: 'official',
  },
];

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const ci = (p: number, n: number) => `+/-${(1.96 * Math.sqrt((p * (1 - p)) / Math.max(1, n)) * 100).toFixed(1)}%`;

const pool = new SimPool(workers);
const sections: string[] = [];
const summaryRows: string[] = [];
const t0 = Date.now();

for (const ex of EXPERIMENTS) {
  const n = Math.max(2, Math.round(ex.matches * scale));
  const variant = getVariant(ex.variant);
  process.stdout.write(`[${ex.id}] ${ex.title}: ${n} matches... `);
  const te = Date.now();
  const results: SimMatchSummary[] = await Promise.all(
    Array.from({ length: n }, (_, i) => {
      const seed = 100_000 + i * 7 + ex.id.charCodeAt(0) * 1000;
      return pool.run<SimMatchSummary>({
        index: i,
        seed,
        configs: [simAIConfig(ex.blue, ex.budget, seed), simAIConfig(ex.purple, ex.budget, seed + 1)],
        labels: [`Blue ${ex.blue}`, `Purple ${ex.purple}`],
        rules: { ...variant.rules, firstPlayer: ex.first },
        maxPlies: 400,
        openingRandomPlies: 4,
        openingMargin: 40,
        full: true,
      });
    }),
  );
  console.log(`${((Date.now() - te) / 1000).toFixed(0)}s`);
  const agg: SimAggregate = aggregateResults(results);
  const findings = balanceReport(agg, results);
  summaryRows.push(
    `| ${ex.id} | ${ex.title} | ${n} | ${pct(agg.winRate[0])} | ${pct(agg.winRate[1])} | ${pct(agg.drawRate)} | ${agg.avgPlies.toFixed(0)} |`,
  );
  const objs = results[0].stats.objectives.map((o) => squareLabel(o));
  const lines: string[] = [];
  lines.push(`## ${ex.id}. ${ex.title}`);
  lines.push('');
  lines.push(`*Question:* ${ex.question}  `);
  lines.push(
    `*Setup:* ${n} matches, Blue ${ex.blue} vs Purple ${ex.purple}, ${ex.budget} search budget, ${
      ex.first === 0 ? 'Blue' : 'Purple'
    } moves first, objectives: ${objs.join(', ')}${variant.official ? ' (official)' : ' (experimental variant)'}, 4 random opening half-moves, 400 half-move cap.`,
  );
  lines.push('');
  lines.push('| Metric | Value |');
  lines.push('| --- | --- |');
  lines.push(`| Blue wins | ${agg.wins[0]} (${pct(agg.winRate[0])} ${ci(agg.winRate[0], n)}) |`);
  lines.push(`| Purple wins | ${agg.wins[1]} (${pct(agg.winRate[1])} ${ci(agg.winRate[1], n)}) |`);
  lines.push(`| Draws | ${agg.draws} (${pct(agg.drawRate)}) |`);
  lines.push(`| First mover's win rate | ${pct(agg.firstMoverWinRate)} |`);
  lines.push(`| Result reasons | ${Object.entries(agg.reasons).map(([r, c]) => `${r}: ${c}`).join(', ')} |`);
  lines.push(`| Length (half-moves) | avg ${agg.avgPlies.toFixed(1)}, median ${agg.medianPlies}, min ${agg.minPlies}, max ${agg.maxPlies} |`);
  lines.push(`| Captures per match | ${agg.avgCaptures.toFixed(2)} |`);
  lines.push(`| Dimension shifts per match | ${agg.avgShifts.toFixed(2)} (Blue ${agg.shiftsPerMatch[0].toFixed(2)}, Purple ${agg.shiftsPerMatch[1].toFixed(2)}) |`);
  lines.push(`| Shield activations per match | ${agg.avgShields.toFixed(2)} (Blue ${agg.shieldsPerMatch[0].toFixed(2)}, Purple ${agg.shieldsPerMatch[1].toFixed(2)}) |`);
  lines.push(
    `| Captured pieces by type | ${agg.capturedByType.map((c, t) => `${PIECE_NAMES[t]} ${c}`).join(', ')} |`,
  );
  lines.push(
    `| Node captures (Blue / Purple) | ${objs.map((o, i) => `${o}: ${agg.nodeCaptures[i][0]} / ${agg.nodeCaptures[i][1]}`).join('; ')} |`,
  );
  lines.push(
    `| Share of half-moves each node was held (Blue / Purple) | ${objs
      .map((o, i) => `${o}: ${pct(agg.nodeHoldShare[i][0])} / ${pct(agg.nodeHoldShare[i][1])}`)
      .join('; ')} |`,
  );
  lines.push(`| Actions by piece type | ${agg.pieceMoveShare.map((s, t) => `${PIECE_NAMES[t]} ${pct(s)}`).join(', ')} |`);
  lines.push(`| Exactly repeated games | ${pct(agg.repeatedGameRate)} |`);
  lines.push('');
  lines.push('Automatic findings:');
  lines.push('');
  for (const f of findings) lines.push(`- **[${f.severity}] ${f.title}.** ${f.detail}`);
  lines.push('');
  sections.push(lines.join('\n'));
}
await pool.close();

const header = [
  '# Realms - balance study',
  '',
  `Generated by \`npx tsx scripts/balance-study.ts --scale ${scale}\` in ${((Date.now() - t0) / 60000).toFixed(1)} minutes. ` +
    'Every match is played by the same engine as the app (node-limited searches, 4 random opening half-moves for variety). ' +
    'Results describe how the *AI* plays the game; human play may differ, but strong engine self-play is a good first indicator of structural imbalance.',
  '',
  '| Exp | Configuration | Matches | Blue wins | Purple wins | Draws | Avg length |',
  '| --- | --- | --- | --- | --- | --- | --- |',
  ...summaryRows,
  '',
].join('\n');

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, header + '\n' + sections.join('\n'));
console.log(`\nWrote ${out}`);
console.log(summaryRows.join('\n'));
