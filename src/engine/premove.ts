/**
 * Planned moves ("premoves"): an action a player chooses during the opponent's
 * turn, which plays itself as soon as their own turn begins, if it is still
 * legal then.
 *
 *  - Planning: the action is checked against the position as it would be on
 *    the player's next turn if the opponent did nothing (the current position
 *    with the turn passed over). Anything the engine allows there can be
 *    planned: a move or capture on either board, a shift (the Shifter's own or
 *    through its gate), a Ram's push, raising the shield, a recruitment. Using
 *    an opponent's piece, a recharging ability or an impossible move is refused
 *    with the engine's reason.
 *  - Playing: when the turn begins, the plan is checked again, in full, against
 *    the real position: the piece must still be there and still be the
 *    player's, and the engine must accept the move. A plan that fails is
 *    cancelled, with the reason, and costs nothing. One that passes costs
 *    PREMOVE_PENALTY_MS (0.1 s) of the player's clock, then is played through
 *    playMove like any other move; if the deduction empties the clock, the game
 *    ends on time and the move is not played.
 *
 * Nothing here touches the board directly: every change goes through
 * validation and playMove, so a plan can never do what a move could not.
 */
import { MoveKind, PIECE_NAMES, type Move, type Player, type Square } from '../types/game';
import { squareLabel } from './board';
import { PREMOVE_PENALTY_MS, penalize, timeLeft } from './clock';
import { claimTimeout, playMove, type MatchState } from './game';
import { Position } from './gameState';
import { moveFrom, moveKind, moveTo } from './moves';
import { describeMove, moveNotation } from './notation';
import { validateAction, validateEncodedMove, type ActionRequest } from './validation';

export interface Premove {
  player: Player;
  move: Move;
  kind: MoveKind;
  /** The piece that is to act, or -1 for a recruitment (its piece comes from the reserve). */
  pieceId: number;
  from: Square;
  to: Square;
  /** As written in the move list, and in words, from the position it was planned in. */
  notation: string;
  description: string;
}

/**
 * The position a plan is made in: the current one with the turn passed to the
 * other player, as if the opponent made no move. Recharging abilities, the
 * reserve and a shield expiring at the end of the opponent's move all advance
 * exactly as they will on the player's real turn.
 */
export function planningPosition(pos: Position): Position {
  const plan = pos.clone();
  plan.makeNullMove();
  return plan;
}

/** Plan `request` for `player` during the opponent's turn, or explain why it cannot be planned. */
export function planPremove(
  match: MatchState,
  player: Player,
  request: ActionRequest,
): { ok: true; premove: Premove } | { ok: false; reason: string } {
  if (match.result) return { ok: false, reason: 'The game is over.' };
  if (match.position.turn === player) return { ok: false, reason: 'It is your turn: play the move now.' };
  if (request.type === 'pass') return { ok: false, reason: 'Passing cannot be planned.' };
  const plan = planningPosition(match.position);
  const check = validateAction(plan, request);
  if (!check.legal) return { ok: false, reason: check.reason };
  const move = check.move;
  const kind = moveKind(move);
  const from = moveFrom(move);
  return {
    ok: true,
    premove: {
      player,
      move,
      kind,
      pieceId: kind === MoveKind.Recruit ? -1 : plan.board[from],
      from,
      to: moveTo(move),
      notation: moveNotation(plan, move),
      description: describeMove(plan, move),
    },
  };
}

export type PremoveOutcome =
  | { status: 'played'; match: MatchState; premove: Premove }
  | { status: 'cancelled'; reason: string; premove: Premove }
  | { status: 'timeout'; match: MatchState; premove: Premove };

/**
 * Try a plan at the start of its player's turn (`match` is the position after
 * the opponent's move). Played, cancelled (with the reason) or, when the 0.1 s
 * deduction empties the player's clock, the game ended on time.
 */
export function executePremove(match: MatchState, premove: Premove, now: number): PremoveOutcome {
  const cancel = (reason: string): PremoveOutcome => ({ status: 'cancelled', reason, premove });
  if (match.result) return cancel('the game is over.');
  const pos = match.position;
  if (pos.turn !== premove.player) return cancel('it is not your turn.');
  // The planned piece must still stand where it was and still be the player's.
  if (premove.pieceId >= 0) {
    const id = premove.pieceId;
    const name = PIECE_NAMES[pos.pType[id]];
    if (pos.pSq[id] < 0) return cancel(`your ${name} on ${squareLabel(premove.from)} was captured.`);
    if (pos.pOwner[id] !== premove.player) return cancel(`your ${name} no longer plays for you.`);
    if (pos.board[premove.from] !== id) return cancel(`your ${name} is no longer on ${squareLabel(premove.from)}.`);
  }
  // The engine decides, on the real position: nothing is assumed from when it was planned.
  const check = validateEncodedMove(pos, premove.move);
  if (!check.legal) return cancel(lowerFirst(check.reason));
  let m = match;
  if (m.clock) {
    const clock = penalize(m.clock, premove.player, PREMOVE_PENALTY_MS, now);
    m = { ...m, clock };
    if (timeLeft(clock, premove.player, now) <= 0) return { status: 'timeout', match: claimTimeout(m, now), premove };
  }
  return { status: 'played', match: playMove(m, check.move, { now, premove: true }), premove };
}

function lowerFirst(text: string): string {
  return text.length > 1 && /^[A-Z][a-z]/.test(text) ? text[0].toLowerCase() + text.slice(1) : text;
}
