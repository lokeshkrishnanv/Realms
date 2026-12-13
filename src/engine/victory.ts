/**
 * Objective control, victory and draw detection.
 *
 *  - A player controls a node only while one of their pieces occupies it.
 *  - A player wins immediately when they occupy every objective node at once,
 *    or (elimination rule, on by default) when they capture every enemy piece.
 *  - Draws: threefold repetition of the complete position, or 100 consecutive
 *    half-moves without a capture or objective-control change (agreement is
 *    handled by the match layer).
 */
import { MoveKind, PieceType, type GameResult, type Move, type Player } from '../types/game';
import { NUM_SQUARES, SHIELD_ZONE, squareParity } from './board';
import type { Position } from './gameState';
import { hasAnyAction, pieceCanReach, shifterSquare } from './moveGeneration';
import { NO_MOVE, encodeMove } from './moves';

/** Owner of each objective node (index-aligned with rules.objectives); -1 = unoccupied. */
export function objectiveOwners(pos: Position): (Player | -1)[] {
  const out: (Player | -1)[] = [];
  for (let i = 0; i < pos.objectives.length; i++) {
    const occ = pos.board[pos.objectives[i]];
    out.push(occ < 0 ? -1 : (pos.pOwner[occ] as Player));
  }
  return out;
}

/** Number of objective nodes `player` currently occupies. */
export function controlledCount(pos: Position, player: Player): number {
  let n = 0;
  for (let i = 0; i < pos.objectives.length; i++) {
    const occ = pos.board[pos.objectives[i]];
    if (occ >= 0 && pos.pOwner[occ] === player) n++;
  }
  return n;
}

/** True when `player` occupies enough objective nodes at once (every node, unless the rules need fewer). */
export function hasWon(pos: Position, player: Player): boolean {
  const objs = pos.objectives;
  const need = pos.nodesToWin;
  let held = 0;
  let open = objs.length;
  for (let i = 0; i < objs.length; i++) {
    const occ = pos.board[objs[i]];
    if (occ >= 0 && pos.pOwner[occ] === player) {
      if (++held >= need) return true;
    } else if (--open < need) return false;
  }
  return held >= need;
}

/**
 * If `player` could complete the objective set with a single move (were it
 * their turn), return such a move; otherwise NO_MOVE. Under the 'immediate'
 * rule such a move wins on the spot; under the 'hold' rule it is a forcing
 * "check" that the opponent must answer by breaking the hold.
 *
 * Shield semantics: an active shield always belongs to the player who just
 * moved, so it blocks `player`'s capture only when it is owned by the other side.
 */
export function findImmediateWin(pos: Position, player: Player): Move {
  const objs = pos.objectives;
  const board = pos.board;
  let held = 0;
  for (let i = 0; i < objs.length; i++) {
    const occ = board[objs[i]];
    if (occ >= 0 && pos.pOwner[occ] === player) held++;
  }
  // Exactly one more node completes the set (with all nodes needed: the single missing one).
  if (held !== pos.nodesToWin - 1) return NO_MOVE;
  for (let i = 0; i < objs.length; i++) {
    const target = objs[i];
    const occ = board[target];
    if (occ >= 0) {
      const owner = pos.pOwner[occ];
      if (owner === player) continue;
      if (owner === pos.shieldOwner && SHIELD_ZONE[pos.shieldCenter * NUM_SQUARES + target] === 1) continue;
    }
    for (let id = 0; id < pos.pieceCount; id++) {
      const from = pos.pSq[id];
      // A piece leaving another node would not add to the count.
      if (from < 0 || pos.pOwner[id] !== player || pos.objMask[from]) continue;
      if (pieceCanReach(pos, id, target)) {
        // pieceCanReach already requires an empty destination for shifts, so shifts never capture.
        return encodeMove(from, target, ((from ^ target) & 64) !== 0 ? MoveKind.Shift : MoveKind.Normal);
      }
    }
  }
  return NO_MOVE;
}

/** Every move that would immediately win for `player` (assuming it were their turn). */
export function findAllImmediateWins(pos: Position, player: Player): Move[] {
  if (findImmediateWin(pos, player) === NO_MOVE) return [];
  const out: Move[] = [];
  for (let i = 0; i < pos.objectives.length; i++) {
    const target = pos.objectives[i];
    const occ = pos.board[target];
    if (occ >= 0) {
      const owner = pos.pOwner[occ];
      if (owner === player) continue;
      if (owner === pos.shieldOwner && SHIELD_ZONE[pos.shieldCenter * NUM_SQUARES + target] === 1) continue;
    }
    for (let id = 0; id < pos.pieceCount; id++) {
      const from = pos.pSq[id];
      if (from < 0 || pos.pOwner[id] !== player || pos.objMask[from]) continue;
      if (pieceCanReach(pos, id, target)) {
        out.push(encodeMove(from, target, ((from ^ target) & 64) !== 0 ? MoveKind.Shift : MoveKind.Normal));
      }
    }
  }
  return out;
}

/* Scratch state for canStillWin's matching (allocation-free: it runs inside the evaluation). */
const MATCHED_NODE = new Int8Array(64);
let seenPieces = 0;
/** Whether the player being matched can still cross boards through a Shifter gate. */
let gateOpen = false;

/** Could piece `id` ever stand on objective square `node`? */
function canServe(pos: Position, id: number, node: number): boolean {
  const type = pos.pType[id];
  if (type === PieceType.Shifter) return true; // steps anywhere and shifts between boards
  const sq = pos.pSq[id];
  // Other pieces are bound to their board - unless a living Shifter can let them through.
  if (!gateOpen && sq >> 6 !== node >> 6) return false;
  if (type === PieceType.Warden) return squareParity(sq) === squareParity(node); // diagonal mover keeps its colour
  return true; // Core, Guard, Tower and Lancer can reach every square of their board
}

function augment(pos: Position, player: Player, node: number): boolean {
  const objs = pos.objectives;
  for (let id = 0; id < pos.pieceCount; id++) {
    if (pos.pSq[id] < 0 || pos.pOwner[id] !== player) continue;
    const bit = 1 << id;
    if (seenPieces & bit || !canServe(pos, id, objs[node])) continue;
    seenPieces |= bit;
    const current = MATCHED_NODE[id];
    if (current < 0 || augment(pos, player, current)) {
      MATCHED_NODE[id] = node;
      return true;
    }
  }
  return false;
}

/**
 * Can `player` still possibly occupy every node, given the pieces they have left?
 * Solved as a matching of distinct pieces to nodes: non-Shifters are bound to
 * their board, Wardens to their square colour, and a Shifter can serve any node.
 */
export function canStillWin(pos: Position, player: Player): boolean {
  if (pos.elimination && canStillEliminate(pos, player)) return true;
  gateOpen = pos.shiftGate && shifterSquare(pos, player) >= 0;
  MATCHED_NODE.fill(-1, 0, pos.pieceCount);
  // Recruitable reserve pieces can enter on either board and on either colour, so each can fill any node.
  const wild = recruitableReserve(pos, player);
  // Maximum matching of distinct pieces to nodes; it must cover the nodes needed to win.
  const need = pos.nodesToWin;
  let matched = 0;
  for (let node = 0; node < pos.objectives.length; node++) {
    seenPieces = 0;
    if (augment(pos, player, node)) matched++;
    else if (pos.objectives.length - node - 1 + matched + wild < need) return false;
  }
  return matched + Math.min(wild, pos.objectives.length - matched) >= need;
}

/** Pieces in `player`'s reserve that the rules let them recruit (0 without recruitment). */
function recruitableReserve(pos: Position, player: Player): number {
  if (!pos.recruitment) return 0;
  let n = 0;
  for (let t = 0; t <= PieceType.Ram; t++) if (pos.recruitTypes & (1 << t)) n += pos.reserve[player * 7 + t];
  return n;
}

/**
 * Could `player` still capture every enemy piece? A cheap necessary condition:
 * they must have a piece on (or a Shifter able to reach) every board where the
 * opponent still has pieces.
 */
function canStillEliminate(pos: Position, player: Player): boolean {
  let ours = 0;
  let theirs = 0;
  let shifter = false;
  for (let id = 0; id < pos.pieceCount; id++) {
    const sq = pos.pSq[id];
    if (sq < 0) continue;
    const board = 1 << (sq >> 6);
    if (pos.pOwner[id] === player) {
      ours |= board;
      if (pos.pType[id] === PieceType.Shifter) shifter = true;
    } else theirs |= board;
  }
  // A recruit can enter on either board.
  if (recruitableReserve(pos, player) > 0) ours = 3;
  if (ours === 0 || theirs === 0) return false;
  if (shifter) ours = 3;
  return (theirs & ~ours) === 0;
}

/**
 * The rules-based result of the position, or null if play continues.
 * (Resignation and agreement are decided by the players, see game.ts.)
 */
export function getTerminalResult(pos: Position): GameResult | null {
  const lastMover = (pos.turn ^ 1) as Player;
  if (pos.holdVictory) {
    // 'hold' rule: the side to move held every node through the opponent's reply.
    if (hasWon(pos, pos.turn)) return { winner: pos.turn, reason: 'objectives' };
    // A hold the opponent has not yet answered suspends draw adjudication.
    if (hasWon(pos, lastMover)) return null;
  } else {
    if (hasWon(pos, lastMover)) return { winner: lastMover, reason: 'objectives' };
    if (hasWon(pos, pos.turn)) return { winner: pos.turn, reason: 'objectives' };
  }
  // Elimination: the side to move has no pieces left.
  if (pos.elimination && pos.liveCount[pos.turn] === 0 && pos.liveCount[lastMover] > 0) return { winner: lastMover, reason: 'elimination' };
  if (pos.halfmoveClock >= pos.rules.noProgressLimit) return { winner: null, reason: 'no-progress' };
  if (pos.repetitionCount() >= pos.rules.repetitionLimit) return { winner: null, reason: 'repetition' };
  if (!hasAnyAction(pos, pos.turn) && !hasAnyAction(pos, lastMover)) return { winner: null, reason: 'stalemate' };
  return null;
}
