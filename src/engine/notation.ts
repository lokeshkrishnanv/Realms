/**
 * Move notation.
 *
 *   Su T A1-A3        Surface Tower A1 to A3
 *   Su L H2xG4        Surface Lancer captures on G4
 *   Sh S F1>Su F1     Shadow Shifter shifts to Surface F1
 *   Sh W C3 shield    Shadow Warden raises its shield at C3
 *   Su +G C2          a Guard from the reserve is recruited onto Surface C2
 *   pass              forced pass (no legal action)
 * A trailing "#" marks the winning move.
 */
import {
  DIMENSION_CODES,
  DIMENSION_NAMES,
  MoveKind,
  PIECE_LETTERS,
  PIECE_NAMES,
  PLAYER_NAMES,
  type Move,
} from '../types/game';
import { coordName, dimOf, pushDestination, squareLabel } from './board';
import type { Position } from './gameState';
import { moveFrom, moveKind, moveTo, recruitType } from './moves';

/** Compact notation. `pos` must be the position BEFORE the move. */
export function moveNotation(pos: Position, m: Move, winning = false): string {
  const kind = moveKind(m);
  if (kind === MoveKind.Pass) return 'pass';
  if (kind === MoveKind.Recruit) {
    const text = `${DIMENSION_CODES[dimOf(moveTo(m))]} +${PIECE_LETTERS[recruitType(m)]} ${coordName(moveTo(m))}`;
    return winning ? `${text}#` : text;
  }
  const from = moveFrom(m);
  const to = moveTo(m);
  const id = pos.board[from];
  const letter = id >= 0 ? PIECE_LETTERS[pos.pType[id]] : '?';
  const dim = DIMENSION_CODES[dimOf(from)];
  let text: string;
  if (kind === MoveKind.Push) {
    // Ram on `from` pushes the piece on `to` one square further.
    text = `${dim} ${letter} ${coordName(from)}^${coordName(to)}`;
  } else if (kind === MoveKind.Shield) {
    text = `${dim} ${letter} ${coordName(from)} shield`;
  } else if (kind === MoveKind.Shift) {
    text = `${dim} ${letter} ${coordName(from)}>${DIMENSION_CODES[dimOf(to)]} ${coordName(to)}`;
  } else {
    const capture = pos.board[to] >= 0;
    text = `${dim} ${letter} ${coordName(from)}${capture ? 'x' : '-'}${coordName(to)}`;
  }
  return winning ? `${text}#` : text;
}

/** A full English sentence describing the move. `pos` must be the position BEFORE the move. */
export function describeMove(pos: Position, m: Move): string {
  const kind = moveKind(m);
  const player = PLAYER_NAMES[pos.turn];
  if (kind === MoveKind.Pass) return `${player} has no legal action and passes.`;
  if (kind === MoveKind.Recruit) {
    const former = PLAYER_NAMES[pos.turn ^ 1];
    return `${player} recruits a ${PIECE_NAMES[recruitType(m)]} captured from ${former} onto ${squareLabel(moveTo(m))}.`;
  }
  const from = moveFrom(m);
  const to = moveTo(m);
  const id = pos.board[from];
  const name = id >= 0 ? PIECE_NAMES[pos.pType[id]] : 'piece';
  if (kind === MoveKind.Shield) {
    return `${player} raises the Warden shield at ${squareLabel(from)}.`;
  }
  if (kind === MoveKind.Push) {
    const victim = pos.board[to];
    const dest = pushDestination(from, to);
    const what = victim >= 0 ? `${PLAYER_NAMES[pos.pOwner[victim]]} ${PIECE_NAMES[pos.pType[victim]]}` : 'piece';
    return `${player} Ram on ${coordName(from)} pushes the ${what} from ${coordName(to)} to ${coordName(dest)} on the ${DIMENSION_NAMES[dimOf(from)]}.`;
  }
  if (kind === MoveKind.Shift) {
    return `${player} ${name} shifts from ${DIMENSION_NAMES[dimOf(from)]} to ${DIMENSION_NAMES[dimOf(to)]} at ${coordName(to)}.`;
  }
  const victim = pos.board[to];
  if (victim >= 0) {
    return `${player} ${name} captures ${PLAYER_NAMES[pos.pOwner[victim]]} ${PIECE_NAMES[pos.pType[victim]]} on ${squareLabel(to)}.`;
  }
  return `${player} ${name} moves ${coordName(from)} to ${coordName(to)} on the ${DIMENSION_NAMES[dimOf(from)]}.`;
}
