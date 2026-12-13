/**
 * Self-play training of the AI's evaluation weights (SPSA).
 *
 *   npx tsx scripts/tune.ts --iterations 300 --games 16 --nodes 30000 --out tuning.json
 *
 * Each iteration perturbs every weight at once in a random direction, plays a
 * mini-match between the "+" and "-" perturbations (every opening is played
 * twice with colours swapped, so Blue's structural advantage cancels out) and
 * nudges the weights towards the side that scored better.
 *
 * After tuning, run a validation match (tuned vs. the brief-derived weights):
 *   npx tsx scripts/tune.ts --validate tuning.json --games 200 --nodes 150000
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { getAIConfig, type AIConfig } from '../src/engine/ai';
import { BRIEF_WEIGHTS, type EvalWeights } from '../src/engine/evaluation';
import type { Player } from '../src/types/game';
import { SimPool } from './nodePool';

interface Param {
  key: keyof EvalWeights;
  min: number;
  max: number;
  /** Perturbation size (also the update scale). */
  step: number;
}

const PARAMS: Param[] = [
  { key: 'materialScale', min: 20, max: 110, step: 6 },
  { key: 'node', min: 40, max: 260, step: 15 },
  { key: 'multiNodeBonus', min: 0, max: 400, step: 25 },
  { key: 'proximityScale', min: 0, max: 300, step: 20 },
  { key: 'nodePressure', min: 0, max: 60, step: 5 },
  { key: 'occupantDefended', min: 0, max: 80, step: 6 },
  { key: 'occupantThreatened', min: 0, max: 200, step: 12 },
  { key: 'occupantCapturable', min: 0, max: 160, step: 10 },
  { key: 'hangingFirst', min: 0, max: 60, step: 5 },
  { key: 'hangingSecond', min: 0, max: 120, step: 8 },
  { key: 'mobility', min: 0, max: 12, step: 1 },
  { key: 'shieldAvailable', min: 0, max: 100, step: 8 },
  { key: 'tempo', min: 0, max: 40, step: 4 },
  { key: 'reserveValue', min: 0, max: 100, step: 8 },
];

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

function toWeights(theta: number[]): EvalWeights {
  const w: EvalWeights = { ...BRIEF_WEIGHTS, pieceValues: [...BRIEF_WEIGHTS.pieceValues], proximity: [...BRIEF_WEIGHTS.proximity] };
  PARAMS.forEach((p, i) => {
    (w as unknown as Record<string, number>)[p.key] = Math.round(theta[i]);
  });
  return w;
}

function clamp(v: number, p: Param): number {
  return Math.min(p.max, Math.max(p.min, v));
}

function configFor(weights: EvalWeights, nodes: number): AIConfig {
  return getAIConfig('hard', { weights, timeLimitMs: 0, nodeLimit: nodes, evalNoise: 0 });
}

interface MiniResult {
  index: number;
  winner: Player | null;
  reason: string;
  plies: number;
}

/**
 * Play `pairs` openings twice (colours swapped). Returns A's score in [-1, 1]
 * (win = +1, draw = 0, loss = -1, averaged) plus W/D/L counts.
 */
async function playMatch(
  pool: SimPool,
  a: EvalWeights,
  b: EvalWeights,
  pairs: number,
  nodes: number,
  seedBase: number,
): Promise<{ score: number; w: number; d: number; l: number }> {
  const jobs: Promise<{ res: MiniResult; aIsBlue: boolean }>[] = [];
  for (let i = 0; i < pairs; i++) {
    const seed = seedBase + i;
    for (const aIsBlue of [true, false]) {
      const configs: [AIConfig, AIConfig] = aIsBlue
        ? [configFor(a, nodes), configFor(b, nodes)]
        : [configFor(b, nodes), configFor(a, nodes)];
      jobs.push(
        pool
          .run<MiniResult>({
            index: i,
            seed,
            configs,
            labels: ['A', 'B'],
            maxPlies: 300,
            openingRandomPlies: 4,
            openingMargin: 40,
            full: false,
          })
          .then((res) => ({ res, aIsBlue })),
      );
    }
  }
  const results = await Promise.all(jobs);
  let w = 0;
  let d = 0;
  let l = 0;
  for (const { res, aIsBlue } of results) {
    if (res.winner === null) d++;
    else if ((res.winner === 0) === aIsBlue) w++;
    else l++;
  }
  return { score: (w - l) / results.length, w, d, l };
}

async function tune(): Promise<void> {
  const iterations = Number(arg('iterations', '200'));
  const pairs = Math.max(1, Math.floor(Number(arg('games', '16')) / 2));
  const nodes = Number(arg('nodes', '30000'));
  const out = arg('out', 'tuning.json');
  const workers = Number(arg('workers', '0')) || undefined;
  const a0 = Number(arg('a', '1.5'));
  const A = 10;

  let theta = PARAMS.map((p) => (BRIEF_WEIGHTS as unknown as Record<string, number>)[p.key]);
  const resume = arg('resume', '');
  if (resume) {
    const prev = JSON.parse(readFileSync(resume, 'utf8')) as { theta: number[] };
    theta = prev.theta;
  }
  const pool = new SimPool(workers);
  console.log(`SPSA: ${iterations} iterations x ${pairs * 2} games, ${nodes} nodes/move, ${pool.size} workers`);
  const history: { iter: number; score: number; theta: number[] }[] = [];
  const t0 = Date.now();
  for (let k = 1; k <= iterations; k++) {
    const ck = 1 / Math.pow(k, 0.101);
    const ak = a0 / Math.pow(A + k, 0.602);
    const delta = PARAMS.map(() => (Math.random() < 0.5 ? -1 : 1));
    const plus = theta.map((t, i) => clamp(t + ck * PARAMS[i].step * delta[i], PARAMS[i]));
    const minus = theta.map((t, i) => clamp(t - ck * PARAMS[i].step * delta[i], PARAMS[i]));
    const r = await playMatch(pool, toWeights(plus), toWeights(minus), pairs, nodes, 50_000 + k * 1000);
    theta = theta.map((t, i) => clamp(t + ak * r.score * delta[i] * PARAMS[i].step * 2, PARAMS[i]));
    history.push({ iter: k, score: r.score, theta: [...theta] });
    const mins = ((Date.now() - t0) / 60000).toFixed(1);
    console.log(
      `iter ${k} (${mins}m) +vs-: ${r.w}W ${r.d}D ${r.l}L  ->  ` +
        PARAMS.map((p, i) => `${p.key}=${theta[i].toFixed(1)}`).join(' '),
    );
    writeFileSync(out, JSON.stringify({ params: PARAMS.map((p) => p.key), theta, weights: toWeights(theta), history }, null, 2));
  }
  await pool.close();
  console.log('\nFinal weights:\n' + JSON.stringify(toWeights(theta), null, 2));
}

async function validate(file: string): Promise<void> {
  const pairs = Math.max(1, Math.floor(Number(arg('games', '200')) / 2));
  const nodes = Number(arg('nodes', '150000'));
  const workers = Number(arg('workers', '0')) || undefined;
  const data = JSON.parse(readFileSync(file, 'utf8')) as { weights: EvalWeights };
  const pool = new SimPool(workers);
  console.log(`Validation: tuned vs brief, ${pairs * 2} games, ${nodes} nodes/move, ${pool.size} workers`);
  const r = await playMatch(pool, data.weights, BRIEF_WEIGHTS as EvalWeights, pairs, nodes, 900_000);
  await pool.close();
  const n = r.w + r.d + r.l;
  const points = (r.w + 0.5 * r.d) / n;
  const se = Math.sqrt((points * (1 - points)) / n);
  console.log(`Tuned: ${r.w}W ${r.d}D ${r.l}L  score ${(points * 100).toFixed(1)}% +/- ${(1.96 * se * 100).toFixed(1)}% (95% CI)`);
  const elo = points > 0 && points < 1 ? -400 * Math.log10(1 / points - 1) : NaN;
  console.log(`Approximate Elo difference: ${Number.isNaN(elo) ? 'n/a' : elo.toFixed(0)}`);
  writeFileSync(file.replace(/\.json$/, '') + '.validation.json', JSON.stringify({ ...r, points, se, elo, nodes, games: n }, null, 2));
}

const validateFile = arg('validate', '');
if (validateFile) await validate(validateFile);
else await tune();
