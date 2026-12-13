/**
 * Board geometry: square encoding helpers and precomputed movement tables.
 *
 * Square index = dimension * 64 + rank * 8 + file  (see types/game.ts).
 * Every table here is computed once at module load and is read-only afterwards.
 */
import { DIMENSION_CODES, DIMENSION_NAMES, type Dimension, type Square } from '../types/game';

export const BOARD_SIZE = 8;
export const SQUARES_PER_BOARD = 64;
export const NUM_SQUARES = 128;

export const FILE_LETTERS = 'ABCDEFGH';

export function makeSquare(dim: Dimension, file: number, rank: number): Square {
  return dim * 64 + rank * 8 + file;
}
export function dimOf(sq: Square): Dimension {
  return (sq >> 6) as Dimension;
}
export function fileOf(sq: Square): number {
  return sq & 7;
}
export function rankOf(sq: Square): number {
  return (sq >> 3) & 7;
}
/** The identical coordinate on the opposite board. */
export function mirrorSquare(sq: Square): Square {
  return sq ^ 64;
}
export function isValidSquare(sq: number): boolean {
  return Number.isInteger(sq) && sq >= 0 && sq < NUM_SQUARES;
}

/** "D4" (coordinate only, upper-case file as in the design brief). */
export function coordName(sq: Square): string {
  return FILE_LETTERS[fileOf(sq)] + String(rankOf(sq) + 1);
}
/** "Surface D4" / "Shadow D4". */
export function squareLabel(sq: Square): string {
  return `${DIMENSION_NAMES[dimOf(sq)]} ${coordName(sq)}`;
}
/** "Su:D4" / "Sh:D4" - compact, unambiguous notation. */
export function squareCode(sq: Square): string {
  return `${DIMENSION_CODES[dimOf(sq)]}:${coordName(sq)}`;
}

/**
 * Parse "D4" (with an explicit dimension), "Su:D4", "Sh:D4", "Surface D4" or "Shadow D4".
 * Returns -1 when the text is not a valid square.
 */
export function parseSquare(text: string, dim?: Dimension): Square {
  const t = text.trim();
  let d: Dimension | undefined = dim;
  let coord = t;
  const m = /^(su|sh|surface|shadow)\s*[:\s]\s*([a-h][1-8])$/i.exec(t);
  if (m) {
    const prefix = m[1].toLowerCase();
    d = prefix === 'su' || prefix === 'surface' ? 0 : 1;
    coord = m[2];
  }
  if (d === undefined) return -1;
  const c = /^([a-h])([1-8])$/i.exec(coord);
  if (!c) return -1;
  const file = c[1].toUpperCase().charCodeAt(0) - 65;
  const rank = Number(c[2]) - 1;
  return makeSquare(d, file, rank);
}

/** Chebyshev (king-move) distance between two squares on the same board. */
export function chebyshev(a: Square, b: Square): number {
  return Math.max(Math.abs(fileOf(a) - fileOf(b)), Math.abs(rankOf(a) - rankOf(b)));
}
/** True when both squares are on the same board. */
/**
 * Where a Ram on `from` pushes the adjacent piece on `to`: one square further
 * in the same direction, on the same board; -1 when that would leave the board.
 */
export function pushDestination(from: Square, to: Square): Square {
  const f = 2 * fileOf(to) - fileOf(from);
  const r = 2 * rankOf(to) - rankOf(from);
  if (f < 0 || f > 7 || r < 0 || r > 7) return -1;
  return (to & 64) | (r << 3) | f;
}

export function sameDimension(a: Square, b: Square): boolean {
  return ((a ^ b) & 64) === 0;
}
/** Square colour parity (0 = dark like A1, 1 = light). Diagonal movers never change parity. */
export function squareParity(sq: Square): number {
  return (fileOf(sq) + rankOf(sq)) & 1;
}

/* ------------------------------------------------------------------ */
/* Precomputed movement tables                                         */
/* ------------------------------------------------------------------ */

const ORTHOGONAL_DIRS: ReadonlyArray<readonly [number, number]> = [
  [0, 1],
  [1, 0],
  [0, -1],
  [-1, 0],
];
const DIAGONAL_DIRS: ReadonlyArray<readonly [number, number]> = [
  [1, 1],
  [1, -1],
  [-1, -1],
  [-1, 1],
];
const KING_DIRS = [...ORTHOGONAL_DIRS, ...DIAGONAL_DIRS];
const LANCER_JUMPS: ReadonlyArray<readonly [number, number]> = [
  [1, 2],
  [2, 1],
  [2, -1],
  [1, -2],
  [-1, -2],
  [-2, -1],
  [-2, 1],
  [-1, 2],
];

function buildStepTable(dirs: ReadonlyArray<readonly [number, number]>): Int16Array[] {
  const table: Int16Array[] = [];
  for (let sq = 0; sq < NUM_SQUARES; sq++) {
    const d = dimOf(sq);
    const f = fileOf(sq);
    const r = rankOf(sq);
    const targets: number[] = [];
    for (const [df, dr] of dirs) {
      const nf = f + df;
      const nr = r + dr;
      if (nf >= 0 && nf < 8 && nr >= 0 && nr < 8) targets.push(makeSquare(d, nf, nr));
    }
    table.push(Int16Array.from(targets));
  }
  return table;
}

/** One step in any of the eight directions (Core, Shifter). */
export const KING_STEPS: readonly Int16Array[] = buildStepTable(KING_DIRS);
/** One step horizontally or vertically (Guard). */
export const ORTHOGONAL_STEPS: readonly Int16Array[] = buildStepTable(ORTHOGONAL_DIRS);
/** One step diagonally (Warden). */
export const DIAGONAL_STEPS: readonly Int16Array[] = buildStepTable(DIAGONAL_DIRS);
/** L-shaped jumps (Lancer). */
export const LANCER_TARGETS: readonly Int16Array[] = buildStepTable(LANCER_JUMPS);

/** Maximum distance a Tower may travel in one move. */
export const TOWER_RANGE = 3;

/**
 * Tower rays: for each square, up to four rays (N, E, S, W), each listing the
 * squares 1..3 steps away in travel order. Movement stops at the first occupied square.
 */
export const TOWER_RAYS: readonly (readonly Int16Array[])[] = (() => {
  const all: Int16Array[][] = [];
  for (let sq = 0; sq < NUM_SQUARES; sq++) {
    const d = dimOf(sq);
    const f = fileOf(sq);
    const r = rankOf(sq);
    const rays: Int16Array[] = [];
    for (const [df, dr] of ORTHOGONAL_DIRS) {
      const ray: number[] = [];
      for (let step = 1; step <= TOWER_RANGE; step++) {
        const nf = f + df * step;
        const nr = r + dr * step;
        if (nf < 0 || nf >= 8 || nr < 0 || nr >= 8) break;
        ray.push(makeSquare(d, nf, nr));
      }
      if (ray.length > 0) rays.push(Int16Array.from(ray));
    }
    all.push(rays);
  }
  return all;
})();

/**
 * Diagonal rays (for a longer-range Warden variant): for each square, up to four
 * rays listing the diagonal squares in travel order to the board edge.
 */
export const DIAGONAL_RAYS: readonly (readonly Int16Array[])[] = (() => {
  const all: Int16Array[][] = [];
  for (let sq = 0; sq < NUM_SQUARES; sq++) {
    const d = dimOf(sq);
    const f = fileOf(sq);
    const r = rankOf(sq);
    const rays: Int16Array[] = [];
    for (const [df, dr] of DIAGONAL_DIRS) {
      const ray: number[] = [];
      for (let step = 1; step < 8; step++) {
        const nf = f + df * step;
        const nr = r + dr * step;
        if (nf < 0 || nf >= 8 || nr < 0 || nr >= 8) break;
        ray.push(makeSquare(d, nf, nr));
      }
      if (ray.length > 0) rays.push(Int16Array.from(ray));
    }
    all.push(rays);
  }
  return all;
})();

/**
 * SHIELD_ZONE[center * 128 + sq] === 1 when `sq` is the Warden's own square or one of
 * its eight neighbours on the same board.
 */
export const SHIELD_ZONE: Uint8Array = (() => {
  const zone = new Uint8Array(NUM_SQUARES * NUM_SQUARES);
  for (let c = 0; c < NUM_SQUARES; c++) {
    for (let s = 0; s < NUM_SQUARES; s++) {
      if (sameDimension(c, s) && chebyshev(c, s) <= 1) zone[c * NUM_SQUARES + s] = 1;
    }
  }
  return zone;
})();

/** All squares inside a shield centred on `center` (the Warden's square and its neighbours). */
export function shieldZoneSquares(center: Square): Square[] {
  const out: Square[] = [];
  for (let s = 0; s < NUM_SQUARES; s++) if (SHIELD_ZONE[center * NUM_SQUARES + s]) out.push(s);
  return out;
}
