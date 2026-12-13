/**
 * Engine sanity + speed benchmark:  npx tsx scripts/bench.ts
 *  - perft node counts from the starting position (move generation + make/unmake)
 *  - Zobrist hash consistency over a long random game
 *  - AI search speed for each difficulty
 */
import {
  Position,
  SearchEngine,
  createRng,
  getAIConfig,
  getLegalMoves,
  getTerminalResult,
  moveNotation,
} from '../src/engine';

function perft(p: Position, depth: number): number {
  if (depth === 0) return 1;
  let n = 0;
  for (const m of getLegalMoves(p)) {
    p.makeMove(m);
    n += perft(p, depth - 1);
    p.unmakeMove();
  }
  return n;
}

const start = Position.initial();
const moves = getLegalMoves(start);
console.log(`Initial legal actions: ${moves.length}`);
console.log(moves.map((m) => moveNotation(start, m)).join(', '));
for (let d = 1; d <= 4; d++) {
  const t = performance.now();
  const n = perft(start, d);
  console.log(`perft(${d}) = ${n}  (${(performance.now() - t).toFixed(0)} ms)`);
}

const rng = createRng(42);
let hashOk = true;
let games = 0;
let totalPlies = 0;
for (let g = 0; g < 50; g++) {
  const p = Position.initial();
  while (!getTerminalResult(p) && p.ply < 600) {
    const ms = getLegalMoves(p);
    p.makeMove(ms[Math.floor(rng() * ms.length)]);
    const [lo, hi] = p.computeHash();
    if (lo !== p.hashLo || hi !== p.hashHi) {
      hashOk = false;
      break;
    }
  }
  // unmake everything and confirm we return to the start hash
  const plies = p.ply;
  while (p.ply > 0) p.unmakeMove();
  const [lo0, hi0] = start.computeHash();
  if (p.hashLo !== lo0 || p.hashHi !== hi0) hashOk = false;
  games++;
  totalPlies += plies;
}
console.log(`Random games: ${games}, avg plies ${(totalPlies / games).toFixed(1)}, hash consistent: ${hashOk}`);

const engine = new SearchEngine(20);
for (const diff of ['easy', 'medium', 'hard'] as const) {
  engine.reset();
  const r = engine.search(Position.initial(), getAIConfig(diff), (p) => {
    if (diff === 'hard') {
      console.log(
        `   depth ${p.depth} (sel ${p.seldepth}) score ${p.score} nodes ${p.nodes} ${p.timeMs.toFixed(0)}ms pv: ${p.pv.length}`,
      );
    }
  });
  console.log(
    `${diff.padEnd(6)} -> ${moveNotation(Position.initial(), r.move)}  score ${r.score}  depth ${r.depth}  nodes ${r.nodes}  ${r.timeMs.toFixed(0)}ms  ${Math.round(r.nodes / Math.max(1, r.timeMs / 1000))} nps  (${r.reason})`,
  );
}
