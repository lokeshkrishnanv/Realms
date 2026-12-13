/**
 * Starting-formation search for the Standard rules (December 2026).
 *
 * Each side has eleven pieces: the brief's eight, a second Warden and two Rams.
 * Surface: Core, Tower, Guard, Lancer, Ram and a Warden on a light square (the
 * Surface nodes are light). Shadow: Shifter, Guard, Lancer, Ram and a Warden on
 * a dark square (the Shadow nodes are dark). Purple's formation is Blue's turned
 * 180 degrees, the same symmetry the four nodes have, so neither side starts
 * nearer to anything and the only difference left is who moves first.
 *
 * Candidates are compact formations (no alternating gaps) on Blue's first two
 * ranks: six shapes, several piece arrangements each, the Core on the back rank.
 *
 *   npx tsx scripts/setup-search.ts --stage list
 *   npx tsx scripts/setup-search.ts --stage screen --games 160 --out screen.json
 *   npx tsx scripts/setup-search.ts --stage run --ids wedge-3,row-1 --games 1000 --seed 300000 [--level hard] [--k3] --out run.json
 *   npx tsx scripts/setup-search.ts --stage swaps --ids wedge-3 --games 200 --out swaps.json   (every two-piece swap of a candidate)
 */
import { writeFileSync } from 'node:fs';
import { makeSquare, parseSquare } from '../src/engine/board';
import type { PieceSetup } from '../src/engine/gameState';
import { simAIConfig } from '../src/engine/simulation';
import { getVariant } from '../src/engine/variants';
import { BLUE, PIECE_LETTERS, PURPLE, PieceType, type Difficulty, type RulesConfig } from '../src/types/game';
import { SimPool } from './nodePool';

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
const flag = (name: string) => process.argv.includes(`--${name}`);

/* ------------------------------ candidates ------------------------------ */

/** Blue's squares per board for each formation shape (ranks 1-2). */
const SHAPES: Record<string, { su: string[]; sh: string[] }> = {
  row: { su: ['B1', 'C1', 'D1', 'E1', 'F1', 'G1'], sh: ['C1', 'D1', 'E1', 'F1', 'G1'] },
  wedge: { su: ['C1', 'D1', 'E1', 'F1', 'D2', 'E2'], sh: ['C1', 'D1', 'E1', 'F1', 'D2'] },
  block: { su: ['D1', 'E1', 'F1', 'D2', 'E2', 'F2'], sh: ['C1', 'D1', 'E1', 'C2', 'D2'] },
  front: { su: ['B2', 'C2', 'D2', 'E2', 'F2', 'G2'], sh: ['C2', 'D2', 'E2', 'F2', 'G2'] },
  chevron: { su: ['B1', 'C1', 'D2', 'E2', 'F1', 'G1'], sh: ['C1', 'D2', 'E2', 'F1', 'G1'] },
  bowl: { su: ['B2', 'C2', 'D1', 'E1', 'F2', 'G2'], sh: ['C2', 'D1', 'E1', 'F2', 'G2'] },
};

const SU_PIECES: PieceType[] = [PieceType.Core, PieceType.Tower, PieceType.Guard, PieceType.Lancer, PieceType.Ram, PieceType.Warden];
const SH_PIECES: PieceType[] = [PieceType.Shifter, PieceType.Guard, PieceType.Lancer, PieceType.Ram, PieceType.Warden];

export interface Formation {
  id: string;
  shape: string;
  /** Blue's pieces, square code -> type, per board. */
  su: Record<string, PieceType>;
  sh: Record<string, PieceType>;
}

const isLight = (code: string) => ((code.charCodeAt(0) - 65 + Number(code[1]) - 1) & 1) === 1;
const rankOfCode = (code: string) => Number(code[1]);

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(xs: T[], rnd: () => number): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Surface Warden on a light square, Shadow Warden on a dark one, Core on the shape's back rank. */
function valid(f: Formation): boolean {
  const suW = Object.keys(f.su).find((c) => f.su[c] === PieceType.Warden)!;
  const shW = Object.keys(f.sh).find((c) => f.sh[c] === PieceType.Warden)!;
  const core = Object.keys(f.su).find((c) => f.su[c] === PieceType.Core)!;
  const backRank = Math.min(...Object.keys(f.su).map(rankOfCode));
  return isLight(suW) && !isLight(shW) && rankOfCode(core) === backRank;
}

function formationKey(f: Formation): string {
  const side = (m: Record<string, PieceType>) =>
    Object.keys(m)
      .sort()
      .map((c) => `${PIECE_LETTERS[m[c]]}${c}`)
      .join(' ');
  return `${side(f.su)} | ${side(f.sh)}`;
}

const PER_SHAPE = 8;

export function candidates(): Formation[] {
  const out: Formation[] = [];
  const seen = new Set<string>();
  for (const [shape, sq] of Object.entries(SHAPES)) {
    const rnd = mulberry32(0x5e7 ^ shape.length * 7919 ^ shape.charCodeAt(0) * 104729);
    let n = 0;
    let guard = 0;
    while (n < PER_SHAPE && guard++ < 10_000) {
      const suTypes = shuffle(SU_PIECES, rnd);
      const shTypes = shuffle(SH_PIECES, rnd);
      const f: Formation = {
        id: `${shape}-${n + 1}`,
        shape,
        su: Object.fromEntries(sq.su.map((c, i) => [c, suTypes[i]])),
        sh: Object.fromEntries(sq.sh.map((c, i) => [c, shTypes[i]])),
      };
      const key = formationKey(f);
      if (!valid(f) || seen.has(key)) continue;
      seen.add(key);
      out.push(f);
      n++;
    }
  }
  return out;
}

/** The December 2026 Standard layout (the brief's squares plus Rams), with the new Warden on Surface E2. */
export const BASELINE: Formation = {
  id: 'baseline',
  shape: 'brief',
  su: { A1: PieceType.Tower, C1: PieceType.Guard, F1: PieceType.Core, H2: PieceType.Lancer, D2: PieceType.Ram, E2: PieceType.Warden },
  sh: { A1: PieceType.Warden, C1: PieceType.Guard, F1: PieceType.Shifter, H2: PieceType.Lancer, E2: PieceType.Ram },
};

/** Every formation reachable by swapping two of a formation's pieces on one board (still valid). */
export function swapsOf(base: Formation): Formation[] {
  const out: Formation[] = [];
  for (const board of ['su', 'sh'] as const) {
    const codes = Object.keys(base[board]);
    for (let i = 0; i < codes.length; i++) {
      for (let j = i + 1; j < codes.length; j++) {
        if (base[board][codes[i]] === base[board][codes[j]]) continue;
        const m = { ...base[board] };
        [m[codes[i]], m[codes[j]]] = [m[codes[j]], m[codes[i]]];
        const f: Formation = { ...base, [board]: m, id: `${base.id}~${board}:${codes[i]}${codes[j]}` };
        if (valid(f)) out.push(f);
      }
    }
  }
  return out;
}

/** Blue's pieces as given; Purple's are the same pieces turned 180 degrees. */
export function toSetup(f: Formation): PieceSetup[] {
  const blue: PieceSetup[] = [];
  for (const [dim, m] of [
    [0, f.su],
    [1, f.sh],
  ] as const) {
    for (const [code, type] of Object.entries(m)) blue.push({ type, owner: BLUE, square: parseSquare(code, dim) });
  }
  const rotate = (sq: number) => makeSquare((sq >> 6) as 0 | 1, 7 - (sq & 7), 7 - ((sq >> 3) & 7));
  return [...blue, ...blue.map((p) => ({ type: p.type, owner: PURPLE, square: rotate(p.square) }))];
}

/** Two-line text picture of Blue's ranks 1-2 on both boards. */
export function picture(f: Formation): string {
  const row = (m: Record<string, PieceType>, rank: number) =>
    'ABCDEFGH'
      .split('')
      .map((file) => {
        const t = m[`${file}${rank}`];
        return t === undefined ? '.' : PIECE_LETTERS[t];
      })
      .join(' ');
  return `  Surface 2: ${row(f.su, 2)}    Shadow 2: ${row(f.sh, 2)}\n  Surface 1: ${row(f.su, 1)}    Shadow 1: ${row(f.sh, 1)}`;
}

/* ------------------------------- running -------------------------------- */

export interface CandidateResult {
  id: string;
  shape: string;
  formation: string;
  games: number;
  blue: number;
  purple: number;
  draws: number;
  /** Blue's score, draws counting half. */
  score: number;
  /** Standard error of the score. */
  se: number;
  decisive: number;
  avgPlies: number;
  reasons: Record<string, number>;
}

export function summarise(f: Formation, res: { winner: number | null; reason: string; plies: number }[]): CandidateResult {
  const n = res.length;
  let b = 0;
  let p = 0;
  let plies = 0;
  const reasons: Record<string, number> = {};
  for (const r of res) {
    if (r.winner === 0) b++;
    else if (r.winner === 1) p++;
    plies += r.plies;
    reasons[r.reason] = (reasons[r.reason] ?? 0) + 1;
  }
  const d = n - b - p;
  const score = (b + d / 2) / n;
  const ex2 = (b + d / 4) / n;
  return {
    id: f.id,
    shape: f.shape,
    formation: formationKey(f),
    games: n,
    blue: b,
    purple: p,
    draws: d,
    score,
    se: Math.sqrt(Math.max(0, ex2 - score * score) / n),
    decisive: (b + p) / n,
    avgPlies: plies / n,
    reasons,
  };
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

export function line(r: CandidateResult): string {
  const z = (r.score - 0.5) / (r.se || 1);
  return `${r.id.padEnd(24)} n=${String(r.games).padStart(4)}  Blue ${pct(r.blue / r.games).padStart(6)}  Purple ${pct(r.purple / r.games).padStart(6)}  Draw ${pct(
    r.draws / r.games,
  ).padStart(6)}  score ${pct(r.score)} ±${(1.96 * r.se * 100).toFixed(1)} (z ${z.toFixed(2).padStart(5)})  plies ${r.avgPlies.toFixed(0).padStart(3)}  ${JSON.stringify(r.reasons)}`;
}

async function main(): Promise<void> {
  const stage = arg('stage', 'list');
  const games = Number(arg('games', '160'));
  const level = arg('level', 'medium') as Difficulty;
  const seedBase = Number(arg('seed', '100000'));
  const out = arg('out', '');
  const workers = Number(arg('workers', '0')) || undefined;
  const all = [BASELINE, ...candidates()];

  const rules: Partial<RulesConfig> = { ...getVariant('standard').rules };
  delete (rules as { formation?: unknown }).formation;
  if (flag('k3')) rules.nodesToWin = 3;

  let chosen: Formation[];
  if (stage === 'list') {
    for (const f of all) console.log(`${f.id}\n${picture(f)}`);
    return;
  } else if (stage === 'screen') {
    chosen = all;
  } else if (stage === 'run' || stage === 'swaps') {
    const ids = arg('ids', '').split(',').filter(Boolean);
    const byId = (id: string): Formation => {
      const direct = all.find((f) => f.id === id);
      if (direct) return direct;
      // "<base>~<board>:<sq><sq>" swap ids
      const [baseId] = id.split('~');
      const hit = swapsOf(byId(baseId)).find((f) => f.id === id);
      if (!hit) throw new Error(`Unknown formation ${id}`);
      return hit;
    };
    chosen = ids.map(byId);
    if (stage === 'swaps') chosen = chosen.flatMap((f) => swapsOf(f));
  } else {
    throw new Error(`Unknown stage ${stage}`);
  }

  const pool = new SimPool(workers);
  console.log(
    `${stage}: ${chosen.length} formations x ${games} games, ${level} vs ${level} (fast budget), ${flag('k3') ? 'any three nodes' : 'all four nodes'}, ${pool.size} workers`,
  );
  const results: CandidateResult[] = [];
  const t0 = Date.now();
  // Interleave candidates so a partial run still covers them all evenly.
  const jobs: Promise<void>[] = [];
  const raw: Map<string, { winner: number | null; reason: string; plies: number }[]> = new Map(chosen.map((f) => [f.id, []]));
  for (let i = 0; i < games; i++) {
    for (const f of chosen) {
      const seed = seedBase + i;
      const pieces = toSetup(f);
      jobs.push(
        pool
          .run<{ winner: number | null; reason: string; plies: number }>({
            index: i,
            seed,
            configs: [simAIConfig(level, 'fast', seed * 2 + 1), simAIConfig(level, 'fast', seed * 2 + 2)],
            labels: ['Blue', 'Purple'],
            rules,
            setup: { pieces },
            maxPlies: 400,
            openingRandomPlies: 4,
            openingMargin: 40,
            full: false,
          })
          .then((r) => {
            raw.get(f.id)!.push(r);
          }),
      );
    }
  }
  let finished = 0;
  const total = jobs.length;
  const ticker = setInterval(() => {
    finished = [...raw.values()].reduce((a, r) => a + r.length, 0);
    console.log(`  ${finished}/${total} games, ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  }, 60_000);
  await Promise.all(jobs);
  clearInterval(ticker);
  await pool.close();
  for (const f of chosen) results.push(summarise(f, raw.get(f.id)!));
  results.sort((a, b) => b.decisive - a.decisive);
  for (const r of results) console.log(line(r));
  console.log(`done in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  if (out) writeFileSync(out, JSON.stringify({ stage, games, level, k3: flag('k3'), seedBase, results }, null, 2));
}

if (process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('scripts/setup-search.ts')) await main();
