/**
 * Static evaluation of a Realms position for the AI.
 *
 * Scores are integers from the perspective of the side to move (negamax
 * convention). The weights start from the design brief and were then tuned
 * by self-play (see scripts/tune.ts and docs in README):
 *
 *   Brief                          Implementation
 *   -----------------------------  ---------------------------------------------
 *   Win immediately: +100000        handled by the search (WIN_SCORE in ai.ts)
 *   Objective node: +120 each       `node`
 *   Material Core 10, Guard 3,...   `pieceValues` x `materialScale` (so a piece is
 *                                   comparable with a node - with the raw values
 *                                   a node would be worth twelve Cores)
 *   Active shield: +5               `shieldActive`
 *   Multiple objectives bonus       `multiNodeBonus` (holding all but one node)
 *   Pieces near objectives          `proximity` table (true move-distance per piece type,
 *                                   including Shifter dimension shifts)
 *   Vulnerable objective            `occupantThreatened` / `occupantCapturable`
 *
 * Extra terms: mobility, hanging-piece threats, unused shield charge, tempo and
 * a "can this side still win at all?" check (a side that can no longer occupy
 * every node can at best draw).
 */
import { PIECE_TYPES, PieceType, type Square } from '../types/game';
import {
  DIAGONAL_RAYS,
  DIAGONAL_STEPS,
  KING_STEPS,
  LANCER_TARGETS,
  NUM_SQUARES,
  ORTHOGONAL_STEPS,
  SHIELD_ZONE,
  TOWER_RAYS,
  mirrorSquare,
} from './board';
import type { Position } from './gameState';
import { shifterSquare } from './moveGeneration';
import { canStillWin } from './victory';

export interface EvalWeights {
  /** Multiplier applied to the brief's base piece values. */
  materialScale: number;
  /** Base piece values indexed by PieceType: Core, Guard, Tower, Lancer, Shifter, Warden. */
  pieceValues: number[];
  /** Per occupied objective node. */
  node: number;
  /** Extra bonus when holding every node except one. */
  multiNodeBonus: number;
  /** Bonus per piece per objective by move-distance (index = distance, 0..7). */
  proximity: number[];
  /** Percentage multiplier for the proximity table. */
  proximityScale: number;
  /** Per own piece (max 2 counted) able to step onto an EMPTY objective next move. */
  nodePressure: number;
  /** Node occupant is defended by a friendly piece. */
  occupantDefended: number;
  /** Penalty: the opponent can profitably capture our node occupant on their next move. */
  occupantThreatened: number;
  /** Bonus: the side to move can profitably capture an enemy node occupant right now. */
  occupantCapturable: number;
  /** Percent of the value of the side-to-move's most valuable threatened piece. */
  hangingFirst: number;
  /** Percent of the value of the side-to-move's second most valuable threatened piece. */
  hangingSecond: number;
  /** Per available destination. */
  mobility: number;
  /** A shield currently in effect (brief: +5). */
  shieldActive: number;
  /** Unused shield charge while the Warden is alive. */
  shieldAvailable: number;
  /** Side-to-move bonus. */
  tempo: number;
  /**
   * Recruitment: percent of a piece's value it is worth while in a reserve (it
   * takes a turn to deploy and enters at the back of the board).
   */
  reserveValue: number;
}

/** Initial weights derived from the brief (before tuning). */
export const BRIEF_WEIGHTS: Readonly<EvalWeights> = Object.freeze({
  materialScale: 50,
  pieceValues: [10, 3, 5, 4, 5, 4, 4],
  node: 120,
  multiNodeBonus: 150,
  proximity: [12, 12, 8, 4, 2, 1, 0, 0],
  proximityScale: 100,
  nodePressure: 12,
  occupantDefended: 15,
  occupantThreatened: 60,
  occupantCapturable: 40,
  hangingFirst: 15,
  hangingSecond: 50,
  mobility: 3,
  shieldActive: 5,
  shieldAvailable: 25,
  tempo: 12,
  reserveValue: 60,
});

/** Simplified weights for the Easy AI: basic objective control and material only. */
export const EASY_WEIGHTS: Readonly<EvalWeights> = Object.freeze({
  ...BRIEF_WEIGHTS,
  materialScale: 40,
  node: 150,
  multiNodeBonus: 100,
  proximity: [10, 10, 6, 3, 1, 0, 0, 0],
  nodePressure: 0,
  occupantDefended: 0,
  occupantThreatened: 0,
  occupantCapturable: 0,
  hangingFirst: 0,
  hangingSecond: 0,
  mobility: 1,
  shieldAvailable: 10,
  tempo: 0,
});

/* ------------------------------------------------------------------ */
/* Distance tables (per objective set)                                 */
/* ------------------------------------------------------------------ */

export const UNREACHABLE = 99;

interface Tables {
  k: number;
  objectives: Int16Array;
  /** dist[type][objIndex * 128 + sq] = move-distance on an empty board (UNREACHABLE if impossible). */
  dist: Uint8Array[];
}

const tableCache = new Map<string, Tables>();

function neighbours(type: number, sq: Square, wardenRange: number): number[] {
  switch (type) {
    case PieceType.Core:
    case PieceType.Ram:
      return Array.from(KING_STEPS[sq]);
    case PieceType.Shifter:
      return [...Array.from(KING_STEPS[sq]), mirrorSquare(sq)];
    case PieceType.Guard:
      return Array.from(ORTHOGONAL_STEPS[sq]);
    case PieceType.Warden: {
      if (wardenRange <= 1) return Array.from(DIAGONAL_STEPS[sq]);
      const out: number[] = [];
      for (const ray of DIAGONAL_RAYS[sq]) out.push(...Array.from(ray).slice(0, wardenRange));
      return out;
    }
    case PieceType.Lancer:
      return Array.from(LANCER_TARGETS[sq]);
    case PieceType.Tower: {
      const out: number[] = [];
      for (const ray of TOWER_RAYS[sq]) out.push(...Array.from(ray));
      return out;
    }
    default:
      return [];
  }
}

function buildTables(objectives: Int16Array, wardenRange: number): Tables {
  const k = objectives.length;
  const dist: Uint8Array[] = [];
  for (let type = 0; type < PIECE_TYPES.length; type++) {
    const arr = new Uint8Array(k * NUM_SQUARES).fill(UNREACHABLE);
    for (let o = 0; o < k; o++) {
      // Every movement pattern is symmetric on an empty board, so a BFS outward
      // from the objective yields the distance from every square to it.
      const base = o * NUM_SQUARES;
      const queue: number[] = [objectives[o]];
      arr[base + objectives[o]] = 0;
      for (let qi = 0; qi < queue.length; qi++) {
        const s = queue[qi];
        const d = arr[base + s];
        for (const n of neighbours(type, s, wardenRange)) {
          if (arr[base + n] === UNREACHABLE) {
            arr[base + n] = d + 1;
            queue.push(n);
          }
        }
      }
    }
    dist.push(arr);
  }
  return { k, objectives, dist };
}

function getTables(pos: Position): Tables {
  const key = `${Array.from(pos.objectives).join(',')}|w${pos.wardenRange}`;
  let t = tableCache.get(key);
  if (!t) {
    t = buildTables(pos.objectives, pos.wardenRange);
    tableCache.set(key, t);
  }
  return t;
}

/** Move-distance for a piece type from `sq` to objective index `objIndex` (empty board). */
export function objectiveDistance(pos: Position, type: PieceType, sq: Square, objIndex: number): number {
  return getTables(pos).dist[type][objIndex * NUM_SQUARES + sq];
}

/* ------------------------------------------------------------------ */
/* Evaluation                                                          */
/* ------------------------------------------------------------------ */

const scaledCache = new WeakMap<EvalWeights, Int32Array>();
/** Piece values after applying the material scale. */
export function scaledPieceValues(w: EvalWeights): Int32Array {
  let v = scaledCache.get(w);
  if (!v) {
    v = Int32Array.from(w.pieceValues.map((x) => Math.round(x * w.materialScale)));
    scaledCache.set(w, v);
  }
  return v;
}

export interface EvalBreakdown {
  material: [number, number];
  objectives: [number, number];
  proximity: [number, number];
  mobility: [number, number];
  nodesHeld: [number, number];
  canWin: [boolean, boolean];
  hangingPenalty: number;
  shield: number;
  tempo: number;
  /** Value of each side's reserve (recruitment rules only). */
  reserve?: [number, number];
  total: number;
}

const ATT = [new Uint8Array(NUM_SQUARES), new Uint8Array(NUM_SQUARES)];
const MINV = [new Uint16Array(NUM_SQUARES), new Uint16Array(NUM_SQUARES)];

function markTargets(
  targets: Int16Array,
  board: Int8Array,
  pOwner: Uint8Array,
  p: number,
  v: number,
  att: Uint8Array,
  mn: Uint16Array,
): number {
  let mob = 0;
  for (let i = 0; i < targets.length; i++) {
    const s = targets[i];
    att[s]++;
    if (v < mn[s]) mn[s] = v;
    const occ = board[s];
    if (occ < 0 || pOwner[occ] !== p) mob++;
  }
  return mob;
}

/**
 * Evaluate `pos` from the side to move's perspective.
 * Pass a breakdown object to receive the individual terms (UI / analysis).
 */
export function evaluate(pos: Position, w: EvalWeights, breakdown?: EvalBreakdown | null): number {
  const t = getTables(pos);
  const vals = scaledPieceValues(w);
  const board = pos.board;
  const pOwner = pos.pOwner;
  const pType = pos.pType;
  const pSq = pos.pSq;
  const k = t.k;
  const prox = w.proximity;
  const proxLen = prox.length;

  const a0 = ATT[0];
  const a1 = ATT[1];
  const m0 = MINV[0];
  const m1 = MINV[1];
  a0.fill(0);
  a1.fill(0);
  m0.fill(65535);
  m1.fill(65535);

  // Shifter gate: while a side's Shifter lives, its other pieces can cross boards too.
  const gate = [pos.shiftGate && shifterSquare(pos, 0) >= 0, pos.shiftGate && shifterSquare(pos, 1) >= 0];
  const mat = [0, 0];
  const proxScore = [0, 0];
  const mob = [0, 0];
  const wardenAlive = [false, false];

  for (let id = 0; id < pos.pieceCount; id++) {
    const sq = pSq[id];
    if (sq < 0) continue;
    const p = pOwner[id];
    const type = pType[id];
    const v = vals[type];
    const att = p === 0 ? a0 : a1;
    const mn = p === 0 ? m0 : m1;
    mat[p] += v;

    const dist = t.dist[type];
    const crosses = gate[p] && type !== PieceType.Shifter;
    let pr = 0;
    for (let o = 0; o < k; o++) {
      let d = dist[o * NUM_SQUARES + sq];
      // A node on the other board: walk to its twin square here, reach the Shifter and step through (~2 moves).
      if (crosses && d === UNREACHABLE) {
        const twin = dist[o * NUM_SQUARES + (sq ^ 64)];
        if (twin !== UNREACHABLE) d = twin + 2;
      }
      if (d < proxLen) pr += prox[d];
    }
    proxScore[p] += pr;

    let m = 0;
    switch (type) {
      case PieceType.Core:
      case PieceType.Ram:
        m = markTargets(KING_STEPS[sq], board, pOwner, p, v, att, mn);
        break;
      case PieceType.Shifter:
        m = markTargets(KING_STEPS[sq], board, pOwner, p, v, att, mn);
        if (board[sq ^ 64] < 0) m++;
        break;
      case PieceType.Guard:
        m = markTargets(ORTHOGONAL_STEPS[sq], board, pOwner, p, v, att, mn);
        if (pos.guardCaptureAll) {
          // Diagonal squares are attacked, but only enemy-occupied ones are moves.
          const diag = DIAGONAL_STEPS[sq];
          for (let i = 0; i < diag.length; i++) {
            const s = diag[i];
            att[s]++;
            if (v < mn[s]) mn[s] = v;
            const occ = board[s];
            if (occ >= 0 && pOwner[occ] !== p) m++;
          }
        }
        break;
      case PieceType.Warden:
        wardenAlive[p] = true;
        if (pos.wardenRange <= 1) {
          m = markTargets(DIAGONAL_STEPS[sq], board, pOwner, p, v, att, mn);
          break;
        }
        for (const ray of DIAGONAL_RAYS[sq]) {
          const len = Math.min(ray.length, pos.wardenRange);
          for (let i = 0; i < len; i++) {
            const s = ray[i];
            att[s]++;
            if (v < mn[s]) mn[s] = v;
            const occ = board[s];
            if (occ < 0) {
              m++;
              continue;
            }
            if (pOwner[occ] !== p) m++;
            break;
          }
        }
        break;
      case PieceType.Lancer:
        m = markTargets(LANCER_TARGETS[sq], board, pOwner, p, v, att, mn);
        break;
      case PieceType.Tower: {
        const rays = TOWER_RAYS[sq];
        for (let r = 0; r < rays.length; r++) {
          const ray = rays[r];
          for (let i = 0; i < ray.length; i++) {
            const s = ray[i];
            att[s]++;
            if (v < mn[s]) mn[s] = v;
            const occ = board[s];
            if (occ < 0) {
              m++;
              continue;
            }
            if (pOwner[occ] !== p) m++;
            break;
          }
        }
        break;
      }
    }
    mob[p] += m;
  }

  // Objective nodes.
  const us = pos.turn;
  const them = us ^ 1;
  const nodeScore = [0, 0];
  const held = [0, 0];
  const objs = t.objectives;
  for (let i = 0; i < k; i++) {
    const o = objs[i];
    const occ = board[o];
    if (occ >= 0) {
      const p = pOwner[occ];
      const q = p ^ 1;
      const ov = vals[pType[occ]];
      const attP = p === 0 ? a0[o] : a1[o];
      const attQ = q === 0 ? a0[o] : a1[o];
      const minQ = q === 0 ? m0[o] : m1[o];
      let s = w.node;
      if (attP > 0) s += w.occupantDefended;
      if (attQ > 0) {
        const shielded = pos.shieldOwner === p && SHIELD_ZONE[pos.shieldCenter * NUM_SQUARES + o] === 1;
        if (!shielded && (attP === 0 || minQ < ov)) {
          if (q === us) nodeScore[q] += w.occupantCapturable;
          else s -= w.occupantThreatened;
        }
      }
      held[p]++;
      nodeScore[p] += s;
    } else {
      nodeScore[0] += Math.min(a0[o], 2) * w.nodePressure;
      nodeScore[1] += Math.min(a1[o], 2) * w.nodePressure;
    }
  }
  if (k >= 2) {
    // One node short of the set needed to win.
    if (held[0] === pos.nodesToWin - 1) nodeScore[0] += w.multiNodeBonus;
    if (held[1] === pos.nodesToWin - 1) nodeScore[1] += w.multiNodeBonus;
  }

  // Threatened pieces of the side to move (pieces on nodes are covered above).
  const attThem = them === 0 ? a0 : a1;
  const minThem = them === 0 ? m0 : m1;
  const attUs = us === 0 ? a0 : a1;
  let h1 = 0;
  let h2 = 0;
  for (let id = 0; id < pos.pieceCount; id++) {
    const sq = pSq[id];
    if (sq < 0 || pOwner[id] !== us || pos.objMask[sq]) continue;
    if (attThem[sq] === 0) continue;
    const v = vals[pType[id]];
    const loss = attUs[sq] === 0 ? v : minThem[sq] < v ? v - minThem[sq] : 0;
    if (loss > h1) {
      h2 = h1;
      h1 = loss;
    } else if (loss > h2) {
      h2 = loss;
    }
  }
  const hangingPenalty = ((h1 * w.hangingFirst + h2 * w.hangingSecond) / 100) | 0;

  let shield = 0;
  if (pos.shieldOwner >= 0) shield += pos.shieldOwner === us ? w.shieldActive : -w.shieldActive;
  if (pos.shieldAvail[us] && wardenAlive[us]) shield += w.shieldAvailable;
  if (pos.shieldAvail[them] && wardenAlive[them]) shield -= w.shieldAvailable;

  // Recruitment: a reserve piece is worth part of its value, so a capture also gains a future recruit
  // and deploying one gains the rest of its value plus whatever its new square adds.
  const reserveVal = [0, 0];
  if (pos.recruitment && w.reserveValue > 0) {
    for (let p = 0; p < 2; p++) {
      let r = 0;
      for (let type = 0; type < 7; type++) if (pos.recruitTypes & (1 << type)) r += pos.reserve[p * 7 + type] * vals[type];
      reserveVal[p] = ((r * w.reserveValue) / 100) | 0;
    }
  }

  const proxScale = w.proximityScale / 100;
  let score =
    reserveVal[us] -
    reserveVal[them] +
    mat[us] -
    mat[them] +
    nodeScore[us] -
    nodeScore[them] +
    Math.round((proxScore[us] - proxScore[them]) * proxScale) +
    (mob[us] - mob[them]) * w.mobility -
    hangingPenalty +
    shield +
    w.tempo;

  const canWin: [boolean, boolean] = [canStillWin(pos, 0), canStillWin(pos, 1)];
  if (!canWin[0] && !canWin[1]) {
    score = 0; // Nobody can ever occupy every node: a dead draw.
  } else {
    // A side that can no longer win can at best draw.
    if (!canWin[us] && score > 0) score = score >> 3;
    if (!canWin[them] && score < 0) score = -(-score >> 3);
  }

  if (breakdown) {
    breakdown.material = [mat[0], mat[1]];
    breakdown.objectives = [nodeScore[0], nodeScore[1]];
    breakdown.proximity = [Math.round(proxScore[0] * proxScale), Math.round(proxScore[1] * proxScale)];
    breakdown.mobility = [mob[0] * w.mobility, mob[1] * w.mobility];
    breakdown.nodesHeld = [held[0], held[1]];
    breakdown.canWin = canWin;
    breakdown.hangingPenalty = hangingPenalty;
    breakdown.shield = shield;
    breakdown.tempo = w.tempo;
    breakdown.reserve = [reserveVal[0], reserveVal[1]];
    breakdown.total = score | 0;
  }
  return score | 0;
}

/** Convenience: evaluation from Blue's perspective. */
export function evaluateForBlue(pos: Position, w: EvalWeights): number {
  const s = evaluate(pos, w);
  return pos.turn === 0 ? s : -s;
}
