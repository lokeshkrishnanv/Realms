/**
 * REALMS AI - negamax search with alpha-beta pruning.
 *
 *  - Iterative deepening with time and/or node limits (always returns a legal move).
 *  - Principal-variation search, transposition table (Zobrist), killer + history
 *    move ordering, null-move pruning and late-move reductions.
 *  - Quiescence search over captures so exchanges are resolved before evaluating.
 *  - "Threat" handling: when the opponent could complete all objective nodes with
 *    their next move, the position is treated like check - the search is
 *    extended and quiescence may not stand pat, so immediate losses are never
 *    overlooked.
 *  - Immediate wins are detected before any search.
 *  - Repetition and the 100 half-move rule are scored as draws inside the tree.
 *
 * The engine operates on its own clone of the Position, so callers' state is
 * never touched.
 */
import { MoveKind, type Difficulty, type Move, type Player } from '../types/game';
import { BRIEF_WEIGHTS, EASY_WEIGHTS, evaluate, scaledPieceValues, type EvalWeights } from './evaluation';
import type { Position } from './gameState';
import { generateMoves, getLegalMoves, isLegalMove } from './moveGeneration';
import { NO_MOVE } from './moves';
import { TUNED_WEIGHTS } from './tunedWeights';
import { canStillWin, findAllImmediateWins, findImmediateWin, hasWon } from './victory';
import { pushDestination as pushDestinationOf } from './board';

export const WIN_SCORE = 100_000;
/** Scores beyond this magnitude are forced wins / losses. */
export const WIN_THRESHOLD = WIN_SCORE - 1_000;
const INF = 1_000_000;
const MAX_PLY = 100;
// Every action of one position: pieces' moves plus, under recruitment, one per reserve type and free zone square.
const MAX_MOVES = 768;
/** Maximum quiescence plies (captures). */
const MAX_QPLY = 12;
/** Maximum quiescence plies in which threat evasions (all moves) are searched. */
const MAX_QPLY_THREAT = 6;

const TT_EXACT = 0;
const TT_LOWER = 1;
const TT_UPPER = 2;

/* ------------------------------------------------------------------ */
/* Configuration                                                       */
/* ------------------------------------------------------------------ */

export interface AIConfig {
  /** Maximum iterative-deepening depth (plies). */
  maxDepth: number;
  /** Wall-clock budget in ms (0 = unlimited). */
  timeLimitMs: number;
  /** Node budget (0 = unlimited). Node limits make searches reproducible. */
  nodeLimit: number;
  quiescence: boolean;
  nullMove: boolean;
  lmr: boolean;
  useTT: boolean;
  weights: EvalWeights;
  /** +/- deterministic per-position evaluation noise (variety / weaker play). */
  evalNoise: number;
  /** Probability of deliberately choosing a sub-optimal (but not losing) move. Needs multiPV. */
  blunderChance: number;
  /** Sub-optimal choices are drawn from the next N best moves. */
  blunderTopN: number;
  /** Search every root move with a full window so all root scores are exact. */
  multiPV: boolean;
  /** Choose uniformly among root moves within this margin of the best (needs multiPV). */
  varietyMargin: number;
  /** Seed for every random choice. */
  seed: number;
}

const BASE_CONFIG: AIConfig = {
  maxDepth: 64,
  timeLimitMs: 2000,
  nodeLimit: 0,
  quiescence: true,
  nullMove: true,
  lmr: true,
  useTT: true,
  weights: TUNED_WEIGHTS,
  evalNoise: 0,
  blunderChance: 0,
  blunderTopN: 3,
  multiPV: false,
  varietyMargin: 0,
  seed: 1,
};

/**
 * Difficulty presets.
 *  EASY   - depth 2, objective-first evaluation, no quiescence, noisy and
 *           occasionally picks a sub-optimal move (never one that loses at once).
 *  MEDIUM - depth 4 with quiescence, captures/defences/objective threats.
 *  HARD   - iterative deepening as deep as the time budget allows with every
 *           enhancement and the self-play tuned evaluation.
 */
export const DIFFICULTY_PRESETS: Readonly<Record<Difficulty, Readonly<AIConfig>>> = Object.freeze({
  easy: Object.freeze({
    ...BASE_CONFIG,
    maxDepth: 2,
    timeLimitMs: 800,
    quiescence: false,
    nullMove: false,
    lmr: false,
    weights: EASY_WEIGHTS,
    evalNoise: 30,
    blunderChance: 0.3,
    blunderTopN: 3,
    multiPV: true,
  }),
  medium: Object.freeze({
    ...BASE_CONFIG,
    maxDepth: 4,
    timeLimitMs: 1500,
    weights: BRIEF_WEIGHTS,
    evalNoise: 4,
  }),
  hard: Object.freeze({
    ...BASE_CONFIG,
    maxDepth: 64,
    timeLimitMs: 3000,
    weights: TUNED_WEIGHTS,
  }),
});

export function getAIConfig(difficulty: Difficulty, overrides?: Partial<AIConfig>): AIConfig {
  return { ...DIFFICULTY_PRESETS[difficulty], ...overrides };
}

/* ------------------------------------------------------------------ */
/* Results                                                             */
/* ------------------------------------------------------------------ */

export interface RootMoveScore {
  move: Move;
  score: number;
}

export interface SearchProgress {
  depth: number;
  seldepth: number;
  score: number;
  nodes: number;
  timeMs: number;
  bestMove: Move;
  pv: Move[];
}

export type SearchReason = 'search' | 'immediate-win' | 'only-move' | 'blunder' | 'variety';

export interface SearchResult {
  move: Move;
  /** Score of the chosen line from the mover's perspective. */
  score: number;
  /** Deepest fully completed iteration. */
  depth: number;
  seldepth: number;
  nodes: number;
  timeMs: number;
  pv: Move[];
  rootMoves: RootMoveScore[];
  reason: SearchReason;
}

/** Seeded PRNG (mulberry32). */
export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const now: () => number =
  typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? () => performance.now()
    : () => Date.now();

/** True if a score represents a forced win for the side it is reported for. */
export function isWinScore(score: number): boolean {
  return score > WIN_THRESHOLD;
}
/** True if a score represents a forced loss. */
export function isLossScore(score: number): boolean {
  return score < -WIN_THRESHOLD;
}
/** Number of plies until the forced win/loss encoded in `score` (only meaningful for win/loss scores). */
export function pliesToResult(score: number): number {
  return WIN_SCORE - Math.abs(score);
}

/* ------------------------------------------------------------------ */
/* Search engine                                                       */
/* ------------------------------------------------------------------ */

export class SearchEngine {
  private readonly ttMask: number;
  private readonly ttKey: Int32Array;
  private readonly ttMove: Int32Array;
  private readonly ttScore: Int32Array;
  private readonly ttInfo: Int32Array;

  private readonly moveBuf = new Int32Array(MAX_PLY * MAX_MOVES);
  private readonly moveScore = new Int32Array(MAX_PLY * MAX_MOVES);
  private readonly killer1 = new Int32Array(MAX_PLY).fill(-1);
  private readonly killer2 = new Int32Array(MAX_PLY).fill(-1);
  private readonly history = new Int32Array(128 * 128);

  private pos!: Position;
  private cfg: AIConfig = BASE_CONFIG;
  private weights: EvalWeights = BRIEF_WEIGHTS;
  private vals: Int32Array = scaledPieceValues(BRIEF_WEIGHTS);
  private nodes = 0;
  private seldepth = 0;
  private stopped = false;
  private startTime = 0;
  private timeLimit = 0;
  private nodeLimit = 0;
  private rootPly = 0;
  private age = 0;
  private noiseAmp = 0;
  private noiseSeed = 0;
  private noProgressLimit = 100;
  private repetitionLimit = 3;
  private extensionLimit = 8;
  /** 'hold' victory rule in force for the current search. */
  private hold = false;

  /** @param ttBits log2 of the transposition-table entry count (20 = ~16 MB). */
  constructor(ttBits = 20) {
    const size = 1 << ttBits;
    this.ttMask = size - 1;
    this.ttKey = new Int32Array(size);
    this.ttMove = new Int32Array(size);
    this.ttScore = new Int32Array(size);
    this.ttInfo = new Int32Array(size);
  }

  /** Forget everything learnt (call between unrelated games). */
  reset(): void {
    this.ttInfo.fill(0);
    this.history.fill(0);
    this.killer1.fill(-1);
    this.killer2.fill(-1);
  }

  /** Search `position` and return the move to play. Never mutates `position`. */
  search(position: Position, config: AIConfig, onProgress?: (p: SearchProgress) => void): SearchResult {
    const start = now();
    this.cfg = config;
    this.pos = position.clone();
    this.weights = config.weights;
    this.vals = scaledPieceValues(config.weights);
    this.nodes = 0;
    this.seldepth = 0;
    this.stopped = false;
    this.startTime = start;
    this.timeLimit = config.timeLimitMs;
    this.nodeLimit = config.nodeLimit;
    this.rootPly = this.pos.ply;
    this.noProgressLimit = this.pos.rules.noProgressLimit;
    this.repetitionLimit = this.pos.rules.repetitionLimit;
    this.hold = this.pos.holdVictory;
    this.noiseAmp = Math.max(0, Math.floor(config.evalNoise));
    this.noiseSeed = Math.imul(config.seed | 0, 0x9e3779b1) ^ 0x5bd1e995;
    this.age = (this.age + 1) & 0x3f;
    this.killer1.fill(-1);
    this.killer2.fill(-1);
    for (let i = 0; i < this.history.length; i++) this.history[i] >>= 2;

    const rng = createRng((config.seed ^ Math.imul(position.ply + 1, 0x27d4eb2d)) >>> 0);
    const legal = getLegalMoves(this.pos);
    const finish = (
      move: Move,
      score: number,
      depth: number,
      reason: SearchReason,
      pv: Move[],
      rootMoves: RootMoveScore[],
    ): SearchResult => ({
      move,
      score,
      depth,
      seldepth: Math.max(this.seldepth, depth),
      nodes: this.nodes,
      timeMs: now() - start,
      pv,
      rootMoves,
      reason,
    });

    if (legal.length === 1) {
      return finish(legal[0], this.evaluate(), 0, 'only-move', [legal[0]], [{ move: legal[0], score: 0 }]);
    }
    if (!this.hold) {
      const win = findImmediateWin(this.pos, this.pos.turn);
      if (win !== NO_MOVE && legal.includes(win)) {
        return finish(win, WIN_SCORE - 1, 1, 'immediate-win', [win], [{ move: win, score: WIN_SCORE - 1 }]);
      }
    }

    // Initial root ordering from the move-ordering heuristics.
    const threatenedAtRoot = this.isThreatened((this.pos.turn ^ 1) as Player);
    const n = generateMoves(this.pos, this.moveBuf, 0, false);
    this.scoreMoves(0, n, this.probeMove(), 0, threatenedAtRoot);
    const ordered: { move: Move; key: number }[] = [];
    for (let i = 0; i < n; i++) ordered.push({ move: this.moveBuf[i], key: this.moveScore[i] });
    ordered.sort((a, b) => b.key - a.key);
    const root: RootMoveScore[] = ordered.map((o) => ({ move: o.move, score: -INF }));

    let bestMove = root[0].move;
    let bestScore = -INF;
    let completed = 0;
    let pv: Move[] = [bestMove];

    for (let depth = 1; depth <= config.maxDepth; depth++) {
      this.extensionLimit = depth * 2 + 4;
      const r = this.searchRoot(root, depth, config.multiPV);
      if (r.searched === 0) break;
      bestMove = r.bestMove;
      bestScore = r.bestScore;
      // Stable sort: searched moves by score, unsearched keep their order at the end.
      root.sort((a, b) => b.score - a.score);
      if (this.stopped) break;
      completed = depth;
      pv = this.extractPV(bestMove, depth + 4);
      onProgress?.({
        depth,
        seldepth: this.seldepth,
        score: bestScore,
        nodes: this.nodes,
        timeMs: now() - start,
        bestMove,
        pv,
      });
      if (bestScore > WIN_THRESHOLD) break; // shortest forced win found
      // A forced loss already well inside the horizon will not change with more depth.
      if (bestScore < -WIN_THRESHOLD && depth >= pliesToResult(bestScore) + 4) break;
      if (this.timeLimit > 0 && now() - start > this.timeLimit * 0.5) break;
      if (this.nodeLimit > 0 && this.nodes > this.nodeLimit * 0.5) break;
    }
    if (pv[0] !== bestMove) pv = [bestMove];

    // Optional deliberate imperfection / variety (never when a forced win exists).
    let chosen = bestMove;
    let reason: SearchReason = 'search';
    if (config.multiPV && bestScore <= WIN_THRESHOLD) {
      const sorted = [...root].filter((r) => r.score > -INF).sort((a, b) => b.score - a.score);
      if (config.blunderChance > 0 && rng() < config.blunderChance) {
        const pool = sorted.slice(1, 1 + config.blunderTopN).filter((r) => r.score > -WIN_THRESHOLD);
        if (pool.length > 0) {
          chosen = pool[Math.floor(rng() * pool.length)].move;
          reason = 'blunder';
        }
      } else if (config.varietyMargin > 0 && sorted.length > 1) {
        const pool = sorted.filter((r) => r.score >= sorted[0].score - config.varietyMargin && r.score > -WIN_THRESHOLD);
        if (pool.length > 1) {
          chosen = pool[Math.floor(rng() * pool.length)].move;
          reason = 'variety';
        }
      }
    }
    // Defensive guarantee: the engine only ever returns a legal move.
    if (!isLegalMove(position, chosen)) chosen = legal[0];
    const chosenScore = root.find((r) => r.move === chosen)?.score ?? bestScore;
    return finish(
      chosen,
      chosen === bestMove ? bestScore : chosenScore,
      completed,
      reason,
      chosen === bestMove ? pv : [chosen],
      root.map((r) => ({ move: r.move, score: r.score })),
    );
  }

  /* ------------------------------ Root ------------------------------ */

  private searchRoot(
    root: RootMoveScore[],
    depth: number,
    exactAll: boolean,
  ): { bestMove: Move; bestScore: number; searched: number } {
    const pos = this.pos;
    let alpha = -INF;
    const beta = INF;
    let bestMove = root[0].move;
    let bestScore = -INF;
    let searched = 0;
    for (let i = 0; i < root.length; i++) {
      const rm = root[i];
      pos.makeMove(rm.move);
      let score: number;
      /** Lower bound proven by a null-window probe that failed high (move is better than the current best). */
      let provenAbove = -INF;
      if (exactAll) {
        score = -this.alphaBeta(depth - 1, -INF, INF, 1, true);
      } else if (i === 0) {
        score = -this.alphaBeta(depth - 1, -beta, -alpha, 1, true);
      } else {
        score = -this.alphaBeta(depth - 1, -alpha - 1, -alpha, 1, true);
        if (score > alpha && !this.stopped) {
          provenAbove = score;
          score = -this.alphaBeta(depth - 1, -beta, -alpha, 1, true);
        }
      }
      pos.unmakeMove();
      if (this.stopped) {
        // A move already proven better than the current best must not be lost
        // just because its full-window re-search was interrupted.
        if (provenAbove > -INF) {
          rm.score = provenAbove;
          searched++;
          if (provenAbove > bestScore) {
            bestScore = provenAbove;
            bestMove = rm.move;
          }
          i++;
        }
        // Moves not searched this iteration sort after the searched ones.
        for (let j = i; j < root.length; j++) root[j].score = -INF;
        break;
      }
      searched++;
      rm.score = score;
      if (score > bestScore) {
        bestScore = score;
        bestMove = rm.move;
        if (score > alpha) alpha = score;
      }
    }
    if (searched > 0 && !this.stopped) {
      this.ttStore(pos.hashLo & this.ttMask, pos.hashHi, bestMove, bestScore, depth, TT_EXACT, 0);
    }
    return { bestMove, bestScore, searched };
  }

  /* --------------------------- Alpha-beta --------------------------- */

  private alphaBeta(depth: number, alpha: number, beta: number, ply: number, nullOk: boolean): number {
    const pos = this.pos;
    if ((++this.nodes & 1023) === 0) this.checkLimits();
    if (this.stopped) return 0;
    if (ply > this.seldepth) this.seldepth = ply;

    const us = pos.turn;
    const them = (us ^ 1) as Player;
    // Elimination: the previous move captured our last piece.
    if (pos.elimination && pos.liveCount[us] === 0) return -(WIN_SCORE - ply);
    let threatened: boolean;
    if (this.hold) {
      // 'hold' rule: we kept every node through their reply - we have won.
      if (hasWon(pos, us)) return WIN_SCORE - ply;
      // They hold every node: we must break it with this move (like check).
      threatened = hasWon(pos, them);
      if (!threatened) {
        if (pos.halfmoveClock >= this.noProgressLimit) return 0;
        if (this.isRepetition()) return 0;
      }
    } else {
      // The previous move completed every objective: side to move has lost.
      if (hasWon(pos, them)) return -(WIN_SCORE - ply);
      if (pos.halfmoveClock >= this.noProgressLimit) return 0;
      if (this.isRepetition()) return 0;
      // We can complete every objective right now.
      if (findImmediateWin(pos, us) !== NO_MOVE) return WIN_SCORE - ply - 1;
      threatened = findImmediateWin(pos, them) !== NO_MOVE;
    }
    if (threatened && ply < this.extensionLimit) depth++;
    if (depth <= 0) return this.cfg.quiescence ? this.quiesce(alpha, beta, ply, 0) : this.evaluate();
    if (ply >= MAX_PLY - 2) return this.evaluate();

    const pvNode = beta - alpha > 1;
    const idx = pos.hashLo & this.ttMask;
    let ttMove = -1;
    if (this.cfg.useTT && this.ttInfo[idx] !== 0 && this.ttKey[idx] === pos.hashHi) {
      ttMove = this.ttMove[idx];
      const info = this.ttInfo[idx];
      const ttDepth = (info & 0xff) - 1;
      const flag = (info >> 8) & 3;
      if (!pvNode && ttDepth >= depth) {
        let s = this.ttScore[idx];
        if (s > WIN_THRESHOLD) s -= ply;
        else if (s < -WIN_THRESHOLD) s += ply;
        if (flag === TT_EXACT || (flag === TT_LOWER && s >= beta) || (flag === TT_UPPER && s <= alpha)) return s;
      }
    }

    // Null-move pruning (never while threatened or while a shield is up).
    if (
      this.cfg.nullMove &&
      nullOk &&
      !pvNode &&
      !threatened &&
      depth >= 3 &&
      pos.shieldOwner < 0 &&
      beta < WIN_THRESHOLD &&
      this.pieceCountOf(us) >= 3
    ) {
      const staticEval = this.evaluate();
      if (staticEval >= beta) {
        const R = depth >= 6 ? 3 : 2;
        pos.makeNullMove();
        const s = -this.alphaBeta(depth - 1 - R, -beta, -beta + 1, ply + 1, false);
        pos.unmakeMove();
        if (this.stopped) return 0;
        if (s >= beta) return s > WIN_THRESHOLD ? beta : s;
      }
    }

    const base = ply * MAX_MOVES;
    const count = generateMoves(pos, this.moveBuf, base, false);
    this.scoreMoves(base, count, ttMove, ply, threatened);

    const origAlpha = alpha;
    let best = -INF;
    let bestMove = -1;
    for (let i = 0; i < count; i++) {
      const m = this.pickMove(base + i, base + count);
      const kind = (m >>> 14) & 7;
      const from = m & 127;
      const to = (m >> 7) & 127;
      const isCapture = kind === MoveKind.Normal && pos.board[to] >= 0;
      const quiet = !isCapture && kind !== MoveKind.Shield && !pos.objMask[to] && !pos.objMask[from];

      pos.makeMove(m);
      let score: number;
      if (i === 0) {
        score = -this.alphaBeta(depth - 1, -beta, -alpha, ply + 1, true);
      } else {
        let r = 0;
        if (
          this.cfg.lmr &&
          depth >= 3 &&
          i >= 3 &&
          quiet &&
          !threatened &&
          m !== this.killer1[ply] &&
          m !== this.killer2[ply]
        ) {
          r = i >= 10 && depth >= 5 ? 2 : 1;
        }
        score = -this.alphaBeta(depth - 1 - r, -alpha - 1, -alpha, ply + 1, true);
        if (r > 0 && score > alpha && !this.stopped) {
          score = -this.alphaBeta(depth - 1, -alpha - 1, -alpha, ply + 1, true);
        }
        if (score > alpha && score < beta && !this.stopped) {
          score = -this.alphaBeta(depth - 1, -beta, -alpha, ply + 1, true);
        }
      }
      pos.unmakeMove();
      if (this.stopped) return 0;

      if (score > best) {
        best = score;
        bestMove = m;
        if (score > alpha) {
          alpha = score;
          if (score >= beta) {
            if (!isCapture) {
              if (this.killer1[ply] !== m) {
                this.killer2[ply] = this.killer1[ply];
                this.killer1[ply] = m;
              }
              const h = from * 128 + to;
              this.history[h] += depth * depth;
              if (this.history[h] > 400_000) {
                for (let j = 0; j < this.history.length; j++) this.history[j] >>= 1;
              }
            }
            break;
          }
        }
      }
    }

    const flag = best >= beta ? TT_LOWER : best > origAlpha ? TT_EXACT : TT_UPPER;
    this.ttStore(idx, pos.hashHi, bestMove, best, depth, flag, ply);
    return best;
  }

  /* --------------------------- Quiescence --------------------------- */

  private quiesce(alpha: number, beta: number, ply: number, qply: number): number {
    const pos = this.pos;
    if ((++this.nodes & 1023) === 0) this.checkLimits();
    if (this.stopped) return 0;
    if (ply > this.seldepth) this.seldepth = ply;

    const us = pos.turn;
    const them = (us ^ 1) as Player;
    // Elimination: the previous move captured our last piece.
    if (pos.elimination && pos.liveCount[us] === 0) return -(WIN_SCORE - ply);
    let threatened: boolean;
    if (this.hold) {
      if (hasWon(pos, us)) return WIN_SCORE - ply;
      threatened = hasWon(pos, them);
      if (!threatened && (pos.halfmoveClock >= this.noProgressLimit || this.isRepetition())) return 0;
    } else {
      if (hasWon(pos, them)) return -(WIN_SCORE - ply);
      // Draw rules apply inside quiescence too (a quiet evasion may complete the 100th half-move).
      if (pos.halfmoveClock >= this.noProgressLimit || this.isRepetition()) return 0;
      if (findImmediateWin(pos, us) !== NO_MOVE) return WIN_SCORE - ply - 1;
      threatened = findImmediateWin(pos, them) !== NO_MOVE;
    }
    if (ply >= MAX_PLY - 2) return this.evaluate();

    const base = ply * MAX_MOVES;
    let best: number;
    let count: number;
    if (threatened && qply < MAX_QPLY_THREAT) {
      // Like being in check: every action must be tried, standing pat is not allowed.
      best = -INF;
      count = generateMoves(pos, this.moveBuf, base, false);
      this.scoreMoves(base, count, -1, ply, true);
    } else {
      const standPat = this.evaluate();
      if (standPat >= beta || qply >= MAX_QPLY) return standPat;
      if (standPat > alpha) alpha = standPat;
      best = standPat;
      count = generateMoves(pos, this.moveBuf, base, true);
      if (this.hold && qply < 2) {
        // Completing every node is forcing under the hold rule - search it like a check.
        for (const m of findAllImmediateWins(pos, us)) {
          let dup = false;
          for (let i = base; i < base + count; i++) if (this.moveBuf[i] === m) dup = true;
          if (!dup) this.moveBuf[base + count++] = m;
        }
      }
      if (count === 0) return standPat;
      this.scoreMoves(base, count, -1, ply, false);
    }

    for (let i = 0; i < count; i++) {
      const m = this.pickMove(base + i, base + count);
      pos.makeMove(m);
      const score = -this.quiesce(-beta, -alpha, ply + 1, qply + 1);
      pos.unmakeMove();
      if (this.stopped) return 0;
      if (score > best) {
        best = score;
        if (score > alpha) {
          alpha = score;
          if (score >= beta) break;
        }
      }
    }
    return best;
  }

  /* ----------------------------- Helpers ---------------------------- */

  private evaluate(): number {
    let s = evaluate(this.pos, this.weights);
    if (this.noiseAmp > 0) {
      let h = Math.imul(this.pos.hashLo ^ this.noiseSeed, 0x9e3779b1);
      h ^= h >>> 15;
      h = Math.imul(h, 0x85ebca77);
      h ^= h >>> 13;
      s += ((h >>> 0) % (2 * this.noiseAmp + 1)) - this.noiseAmp;
    }
    return s;
  }

  private checkLimits(): void {
    if (this.nodeLimit > 0 && this.nodes >= this.nodeLimit) this.stopped = true;
    else if (this.timeLimit > 0 && now() - this.startTime >= this.timeLimit) this.stopped = true;
  }

  private isRepetition(): boolean {
    const pos = this.pos;
    const lo = pos.hashLo;
    const hi = pos.hashHi;
    let count = 0;
    for (let i = pos.ply - 2; i >= pos.irreversiblePly; i -= 2) {
      if (pos.histLo[i] === lo && pos.histHi[i] === hi) {
        // A repeat inside the search tree is scored as a draw (the opponent can
        // keep repeating); otherwise apply the real threefold rule.
        if (i >= this.rootPly) return true;
        if (++count >= this.repetitionLimit - 1) return true;
      }
    }
    return false;
  }

  /** Is the side to move facing a must-answer threat from `opponent`? */
  private isThreatened(opponent: Player): boolean {
    return this.hold ? hasWon(this.pos, opponent) : findImmediateWin(this.pos, opponent) !== NO_MOVE;
  }

  private pieceCountOf(player: number): number {
    let n = 0;
    const pos = this.pos;
    for (let id = 0; id < pos.pieceCount; id++) if (pos.pSq[id] >= 0 && pos.pOwner[id] === player) n++;
    return n;
  }

  private probeMove(): Move {
    const pos = this.pos;
    const idx = pos.hashLo & this.ttMask;
    if (this.cfg.useTT && this.ttInfo[idx] !== 0 && this.ttKey[idx] === pos.hashHi) return this.ttMove[idx];
    return -1;
  }

  private scoreMoves(base: number, count: number, ttMove: number, ply: number, threatened: boolean): void {
    const pos = this.pos;
    const buf = this.moveBuf;
    const sc = this.moveScore;
    const vals = this.vals;
    const k1 = ply < MAX_PLY ? this.killer1[ply] : -1;
    const k2 = ply < MAX_PLY ? this.killer2[ply] : -1;
    for (let i = base; i < base + count; i++) {
      const m = buf[i];
      if (m === ttMove) {
        sc[i] = 10_000_000;
        continue;
      }
      const kind = (m >>> 14) & 7;
      const from = m & 127;
      const to = (m >> 7) & 127;
      if (kind === MoveKind.Normal) {
        const victim = pos.board[to];
        if (victim >= 0) {
          sc[i] =
            2_000_000 + vals[pos.pType[victim]] * 16 - vals[pos.pType[pos.board[from]]] + (pos.objMask[to] ? 100_000 : 0);
          continue;
        }
      } else if (kind === MoveKind.Shield) {
        sc[i] = threatened ? 1_500_000 : -1_000_000;
        continue;
      } else if (kind === MoveKind.Pass) {
        sc[i] = -2_000_000;
        continue;
      } else if (kind === MoveKind.Recruit) {
        // Recruitments: the history of deploying on that square, then the more valuable piece first.
        sc[i] = this.history[to * 128 + to] + (vals[(m >>> 17) & 7] >> 1);
        continue;
      } else if (kind === MoveKind.Push && (pos.objMask[to] || pos.objMask[pushDestinationOf(from, to)])) {
        // Pushing a piece off (or onto) a node is as forcing as a capture.
        sc[i] = 1_800_000 + (pos.objMask[to] ? 100_000 : 0);
        continue;
      }
      if (m === k1) sc[i] = 1_000_000;
      else if (m === k2) sc[i] = 900_000;
      else sc[i] = this.history[from * 128 + to] + (pos.objMask[to] ? 500_000 : 0) - (pos.objMask[from] ? 50_000 : 0);
    }
  }

  private pickMove(i: number, end: number): number {
    const buf = this.moveBuf;
    const sc = this.moveScore;
    let bi = i;
    let bs = sc[i];
    for (let j = i + 1; j < end; j++) {
      if (sc[j] > bs) {
        bs = sc[j];
        bi = j;
      }
    }
    if (bi !== i) {
      const tm = buf[i];
      buf[i] = buf[bi];
      buf[bi] = tm;
      const ts = sc[i];
      sc[i] = sc[bi];
      sc[bi] = ts;
    }
    return buf[i];
  }

  private ttStore(idx: number, key: number, move: number, score: number, depth: number, flag: number, ply: number): void {
    if (!this.cfg.useTT) return;
    const info = this.ttInfo[idx];
    if (info !== 0) {
      const oldDepth = (info & 0xff) - 1;
      const oldAge = (info >> 10) & 0x3f;
      if (oldAge === this.age && oldDepth > depth && this.ttKey[idx] !== key) return;
    }
    let s = score;
    if (s > WIN_THRESHOLD) s += ply;
    else if (s < -WIN_THRESHOLD) s -= ply;
    this.ttKey[idx] = key;
    this.ttMove[idx] = move;
    this.ttScore[idx] = s;
    this.ttInfo[idx] = (Math.min(254, Math.max(0, depth)) + 1) | (flag << 8) | (this.age << 10);
  }

  private extractPV(first: Move, maxLen: number): Move[] {
    const pos = this.pos;
    const pv: Move[] = [first];
    let made = 0;
    pos.makeMove(first);
    made++;
    while (pv.length < maxLen && !hasWon(pos, this.hold ? pos.turn : ((pos.turn ^ 1) as Player))) {
      const idx = pos.hashLo & this.ttMask;
      if (this.ttInfo[idx] === 0 || this.ttKey[idx] !== pos.hashHi) break;
      const m = this.ttMove[idx];
      if (m < 0 || !isLegalMove(pos, m)) break;
      pv.push(m);
      pos.makeMove(m);
      made++;
    }
    while (made-- > 0) pos.unmakeMove();
    return pv;
  }
}

/* ------------------------------------------------------------------ */
/* Convenience API                                                     */
/* ------------------------------------------------------------------ */

let shared: SearchEngine | null = null;
/** A lazily created engine shared by callers that do not manage their own. */
export function getSharedEngine(): SearchEngine {
  if (!shared) shared = new SearchEngine(18);
  return shared;
}

/** Choose a move for the side to move. */
export function chooseMove(
  position: Position,
  difficulty: Difficulty | AIConfig,
  overrides?: Partial<AIConfig>,
  engine: SearchEngine = getSharedEngine(),
): SearchResult {
  const cfg = typeof difficulty === 'string' ? getAIConfig(difficulty, overrides) : { ...difficulty, ...overrides };
  return engine.search(position, cfg);
}

export interface DrawDecision {
  accept: boolean;
  /** Evaluation from the AI's perspective. */
  score: number;
  reason: string;
}

/**
 * Decide whether the AI (`aiPlayer`) accepts a draw offer in `position`.
 * The AI accepts when it is worse, when it can no longer win, or when the game
 * is level after a reasonable number of moves.
 */
export function assessDrawOffer(
  position: Position,
  aiPlayer: Player,
  difficulty: Difficulty,
  engine: SearchEngine = getSharedEngine(),
): DrawDecision {
  if (!canStillWin(position, aiPlayer)) {
    return { accept: true, score: 0, reason: 'I can no longer occupy every node, so a draw is the best I can hope for.' };
  }
  const res = engine.search(position, getAIConfig(difficulty, { timeLimitMs: 400, multiPV: false, blunderChance: 0 }));
  const score = position.turn === aiPlayer ? res.score : -res.score;
  if (score < -40) return { accept: true, score, reason: 'My position is worse, so I accept the draw.' };
  if (Math.abs(score) <= 40 && position.ply >= 30) {
    return { accept: true, score, reason: 'The position is balanced, so a draw is a fair result.' };
  }
  return {
    accept: false,
    score,
    reason: score > 40 ? 'I believe I am better here, so I will play on.' : 'It is still early. Let us play on.',
  };
}
