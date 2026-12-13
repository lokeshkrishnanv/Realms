/**
 * Game-design laboratory: data-driven balance and depth experiments.
 *
 *   npx tsx scripts/design-lab.ts --suite placement [--games 120] [--budget fast]
 *   npx tsx scripts/design-lab.ts --suite ladder --rulesets official,balanced
 *   npx tsx scripts/design-lab.ts --suite pieces --rulesets balanced
 *
 * placement - objective layouts x victory rules (balance, length, decisiveness)
 * ladder    - skill depth: AIs with 4x more search per level play each other
 *             (both colours on every opening); a deep game keeps rewarding the
 *             stronger side at every step, like chess
 * pieces    - piece power: one side starts without a given piece (colours
 *             alternate); the score drop measures what that piece is worth
 */
import { writeFileSync } from 'node:fs';
import { getAIConfig, type AIConfig } from '../src/engine/ai';
import { parseSquare } from '../src/engine/board';
import { startingSetup, type PositionSetup } from '../src/engine/gameState';
import { simAIConfig, type SimBudget, type SimMatchSummary } from '../src/engine/simulation';
import { PIECE_NAMES, PieceType, type Player, type RulesConfig } from '../src/types/game';
import { SimPool } from './nodePool';

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
const suite = arg('suite', 'placement');
const games = Number(arg('games', '120'));
const budget = arg('budget', 'fast') as SimBudget;
const level = arg('level', 'hard') as 'easy' | 'medium' | 'hard';
const workers = Number(arg('workers', '0')) || undefined;
const out = arg('out', '');

const sq = (codes: string[]) => codes.map((c) => parseSquare(c));
export const LAYOUTS: Record<string, string[]> = {
  official: ['Su:D4', 'Su:E4', 'Sh:D4'],
  mirrored: ['Su:E5', 'Su:D5', 'Sh:E5'],
  splitD5: ['Su:D4', 'Su:E5', 'Sh:D5'],
  splitE5: ['Su:D4', 'Su:E5', 'Sh:E5'],
  splitD4: ['Su:D4', 'Su:E5', 'Sh:D4'],
  splitE4: ['Su:D4', 'Su:E5', 'Sh:E4'],
  // Compact layouts that split proximity between the two sides.
  northD4: ['Su:D5', 'Su:E5', 'Sh:D4'],
  northE4: ['Su:D5', 'Su:E5', 'Sh:E4'],
  southD5: ['Su:D4', 'Su:E4', 'Sh:D5'],
  southE5: ['Su:D4', 'Su:E4', 'Sh:E5'],
  // Vertical Surface pairs straddling the centre line (one node per side).
  vertD4: ['Su:D4', 'Su:D5', 'Sh:D4'],
  vertD5: ['Su:D4', 'Su:D5', 'Sh:D5'],
  vertE4: ['Su:E4', 'Su:E5', 'Sh:E4'],
  vertE5: ['Su:E4', 'Su:E5', 'Sh:E5'],
  // Four nodes, two per board, each pair symmetric under the 180-degree rotation between the sides.
  quadA: ['Su:D4', 'Su:E5', 'Sh:D5', 'Sh:E4'], // Surface pair on dark squares, Shadow pair on light
  quadB: ['Su:D5', 'Su:E4', 'Sh:D4', 'Sh:E5'], // Surface pair on light squares, Shadow pair on dark (Warden-reachable)
};

interface Ruleset {
  id: string;
  rules: Partial<RulesConfig>;
}
function ruleset(id: string): Ruleset {
  // id = <layout>[:hold][:cap][:gate][:noelim][:p1][:gcap][:wN][:rams][:form][:kN][:recruit][:once][:cdN]
  const [layout, ...flags] = id.split(':');
  const rules: Partial<RulesConfig> = { objectives: sq(LAYOUTS[layout] ?? LAYOUTS.official) };
  if (flags.includes('hold')) rules.victory = 'hold';
  if (flags.includes('cap')) rules.progressRule = 'capture';
  if (flags.includes('p1')) rules.firstPlayer = 1;
  if (flags.includes('gcap')) rules.guardCaptureAll = true;
  if (flags.includes('gate')) rules.shiftGate = true;
  if (flags.includes('noelim')) rules.elimination = false;
  const k = flags.find((f) => /^k\d$/.test(f));
  if (k) rules.nodesToWin = Number(k.slice(1));
  if (flags.includes('rams')) rules.rams = true;
  // The Standard formation (eleven pieces a side: a second Warden and two Rams).
  if (flags.includes('form')) rules.formation = 'standard';
  // Recruitment, as Standard plays it; ':once' makes a recruit captured again leave the game.
  if (flags.includes('recruit')) rules.recruitment = {};
  if (flags.includes('once')) rules.recruitment = { once: true };
  // Ability recharge: each ability once every N of a player's moves.
  const cd = flags.find((f) => /^cd\d+$/.test(f));
  if (cd) rules.abilityCooldown = Number(cd.slice(2));
  const w = flags.find((f) => /^w\d$/.test(f));
  if (w) rules.wardenRange = Number(w.slice(1));
  return { id, rules };
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const elo = (score: number) => (score <= 0 ? -999 : score >= 1 ? 999 : -400 * Math.log10(1 / score - 1));
const pool = new SimPool(workers);
const report: unknown[] = [];

async function runBatch(
  n: number,
  make: (i: number) => { configs: [AIConfig, AIConfig]; rules: Partial<RulesConfig>; setup?: PositionSetup; seed: number },
): Promise<SimMatchSummary[]> {
  return Promise.all(
    Array.from({ length: n }, (_, i) => {
      const job = make(i);
      return pool.run<SimMatchSummary>({
        index: i,
        seed: job.seed,
        configs: job.configs,
        labels: ['Blue', 'Purple'],
        rules: job.rules,
        setup: job.setup,
        maxPlies: 400,
        openingRandomPlies: 4,
        openingMargin: 40,
        full: true,
      });
    }),
  );
}

function summarize(results: SimMatchSummary[]) {
  const n = results.length;
  const w = [0, 0];
  let d = 0;
  const reasons: Record<string, number> = {};
  let plies = 0;
  let caps = 0;
  let shifts = 0;
  let shields = 0;
  const lens: number[] = [];
  for (const r of results) {
    if (r.winner === null) d++;
    else w[r.winner]++;
    reasons[r.reason] = (reasons[r.reason] ?? 0) + 1;
    plies += r.plies;
    lens.push(r.plies);
    caps += r.stats.captures.total;
    shifts += r.stats.shifts[0] + r.stats.shifts[1];
    shields += r.stats.shieldActivations[0] + r.stats.shieldActivations[1];
  }
  lens.sort((a, b) => a - b);
  // Comebacks: the eventual winner was clearly behind (<= -1.5) at some point after the opening.
  let decisive = 0;
  let comebacks = 0;
  let leadChanges = 0;
  for (const r of results) {
    const ev = r.evals ?? [];
    let side = 0;
    for (let i = 8; i < ev.length; i++) {
      const e = ev[i];
      if (Math.abs(e) > 50_000) break; // forced result found - the game is decided
      const s = e >= 100 ? 1 : e <= -100 ? -1 : 0;
      if (s !== 0 && side !== 0 && s !== side) leadChanges++;
      if (s !== 0) side = s;
    }
    if (r.winner === null) continue;
    decisive++;
    const sign = r.winner === 0 ? 1 : -1;
    let worst = 0;
    for (let i = 8; i < ev.length; i++) {
      if (Math.abs(ev[i]) > 50_000) break;
      worst = Math.min(worst, sign * ev[i]);
    }
    if (worst <= -150) comebacks++;
  }
  return {
    n,
    blue: w[0] / n,
    purple: w[1] / n,
    draw: d / n,
    avgPlies: plies / n,
    medianPlies: lens[Math.floor(n / 2)],
    reasons,
    captures: caps / n,
    shifts: shifts / n,
    shields: shields / n,
    comebackRate: decisive ? comebacks / decisive : 0,
    leadChanges: leadChanges / n,
  };
}

/* ------------------------------ placement ------------------------------ */
async function placement(): Promise<void> {
  const ids = arg('rulesets', '')
    ? arg('rulesets', '').split(',')
    : Object.keys(LAYOUTS).flatMap((l) => [l, `${l}:hold`]);
  console.log(`placement: ${ids.length} rulesets x ${games} games, ${level} vs ${level} (${budget}), Blue first`);
  console.log('ruleset            | Blue   Purple Draw   | avg/med plies | caps  shifts shields | reasons');
  for (const id of ids) {
    const rs = ruleset(id);
    const t0 = Date.now();
    const res = await runBatch(games, (i) => ({
      configs: [simAIConfig(level, budget, 500 + i), simAIConfig(level, budget, 900 + i)],
      rules: rs.rules,
      seed: 20_000 + i,
    }));
    const s = summarize(res);
    report.push({ suite: 'placement', id, ...s });
    console.log(
      `${id.padEnd(18)} | ${pct(s.blue).padStart(6)} ${pct(s.purple).padStart(6)} ${pct(s.draw).padStart(6)} | ${s.avgPlies
        .toFixed(0)
        .padStart(4)} / ${String(s.medianPlies).padStart(4)} | ${s.captures.toFixed(1).padStart(4)} ${s.shifts
        .toFixed(2)
        .padStart(5)} ${s.shields.toFixed(2).padStart(5)} | comeback ${pct(s.comebackRate)} leadchg ${s.leadChanges.toFixed(2)} | ${JSON.stringify(s.reasons)}  (${((Date.now() - t0) / 1000).toFixed(0)}s)`,
    );
  }
}

/* -------------------------------- ladder ------------------------------- */
async function ladder(): Promise<void> {
  const ids = arg('rulesets', 'official').split(',');
  const levels = arg('levels', '2500,10000,40000,160000').split(',').map(Number);
  const pairs = Math.max(1, Math.floor(games / 2));
  for (const id of ids) {
    const rs = ruleset(id);
    console.log(`\nladder [${id}]: node budgets ${levels.join(' -> ')}, ${pairs * 2} games per step`);
    let cumulative = 0;
    for (let k = 0; k + 1 < levels.length; k++) {
      const weak = levels[k];
      const strong = levels[k + 1];
      const res = await runBatch(pairs * 2, (i) => {
        const seed = 40_000 + Math.floor(i / 2);
        const strongIsBlue = i % 2 === 0;
        const cs = getAIConfig('hard', { timeLimitMs: 0, nodeLimit: strong, seed });
        const cw = getAIConfig('hard', { timeLimitMs: 0, nodeLimit: weak, seed: seed + 1 });
        return { configs: strongIsBlue ? [cs, cw] : [cw, cs], rules: rs.rules, seed };
      });
      let sw = 0;
      let d = 0;
      let sl = 0;
      res.forEach((r, i) => {
        const strongColor: Player = i % 2 === 0 ? 0 : 1;
        if (r.winner === null) d++;
        else if (r.winner === strongColor) sw++;
        else sl++;
      });
      const score = (sw + d / 2) / res.length;
      cumulative += elo(score);
      report.push({ suite: 'ladder', id, weak, strong, wins: sw, draws: d, losses: sl, score });
      console.log(
        `  ${String(strong).padStart(6)} vs ${String(weak).padStart(6)}: ${sw}W ${d}D ${sl}L  score ${pct(score)}  (~${elo(score).toFixed(0)} Elo, cumulative ${cumulative.toFixed(0)})`,
      );
    }
  }
}

/* -------------------------------- pieces ------------------------------- */
async function pieces(): Promise<void> {
  const id = arg('rulesets', 'official').split(',')[0];
  const rs = ruleset(id);
  const pairs = Math.max(1, Math.floor(games / 2));
  // Which piece to remove: [type, dimension or -1 (only one of that type)]
  const removals: { label: string; type: PieceType; dim: number }[] = [
    { label: 'Core', type: PieceType.Core, dim: 0 },
    { label: 'Tower', type: PieceType.Tower, dim: 0 },
    { label: 'Surface Guard', type: PieceType.Guard, dim: 0 },
    { label: 'Shadow Guard', type: PieceType.Guard, dim: 1 },
    { label: 'Surface Lancer', type: PieceType.Lancer, dim: 0 },
    { label: 'Shadow Lancer', type: PieceType.Lancer, dim: 1 },
    { label: 'Shifter', type: PieceType.Shifter, dim: 1 },
    { label: 'Warden', type: PieceType.Warden, dim: 1 },
  ];
  console.log(`\npieces [${id}]: one side starts without a piece; ${pairs * 2} games each (colours alternate)`);
  for (const rm of removals) {
    const res = await runBatch(pairs * 2, (i) => {
      const seed = 60_000 + Math.floor(i / 2);
      const handicapped: Player = i % 2 === 0 ? 0 : 1;
      const setupPieces = startingSetup(rs.rules).filter(
        (p) => !(p.owner === handicapped && p.type === rm.type && p.square >> 6 === rm.dim),
      ).map((p) => ({ ...p }));
      return {
        configs: [simAIConfig('hard', budget, seed), simAIConfig('hard', budget, seed + 1)],
        rules: rs.rules,
        setup: { pieces: setupPieces },
        seed,
      };
    });
    let hw = 0;
    let d = 0;
    let hl = 0;
    res.forEach((r, i) => {
      const handicapped: Player = i % 2 === 0 ? 0 : 1;
      if (r.winner === null) d++;
      else if (r.winner === handicapped) hw++;
      else hl++;
    });
    const score = (hw + d / 2) / res.length;
    report.push({ suite: 'pieces', id, piece: rm.label, wins: hw, draws: d, losses: hl, score, eloCost: -elo(score) });
    console.log(
      `  without ${rm.label.padEnd(15)} ${hw}W ${d}D ${hl}L  score ${pct(score)}  -> piece worth ~${(-elo(score)).toFixed(0)} Elo   (brief value ${
        [10, 3, 5, 4, 5, 4][rm.type]
      } ${PIECE_NAMES[rm.type]})`,
    );
  }
}

if (suite === 'placement') await placement();
else if (suite === 'ladder') await ladder();
else if (suite === 'pieces') await pieces();
else console.log(`unknown suite ${suite}`);
await pool.close();
if (out) writeFileSync(out, JSON.stringify(report, null, 2));
