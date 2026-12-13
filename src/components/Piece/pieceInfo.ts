/**
 * Player-facing descriptions of the pieces, shared by the board hover cards,
 * the boards' screen-reader descriptions and the selection panel. Movement
 * text comes from the engine (movementRule), so rule variants stay accurate.
 */
import { movementRule } from '../../engine/validation';
import { PieceType, type RulesConfig } from '../../types/game';

/** Under the Shifter-gate rule: how a piece other than the Shifter changes board. */
export const GATE_NOTE = 'Can cross to the other board while standing next to its own Shifter.';

/**
 * What makes a piece special beyond its movement, in one or two short sentences.
 * `shieldReady` (Warden only) appends whether its owner's shield is still available;
 * `rules` adds the Shifter-gate note when that rule is in force.
 */
export function pieceAbilityNote(type: PieceType, shieldReady?: boolean, rules?: Partial<RulesConfig>): string | null {
  const gate = rules?.shiftGate === true;
  const every = rules?.abilityCooldown ?? 0;
  let note: string | null;
  switch (type) {
    case PieceType.Core:
      note = 'Capturing it does not end the game.';
      break;
    case PieceType.Tower:
      note = 'Captures the first enemy piece in its path.';
      break;
    case PieceType.Shifter:
      return (
        (gate
          ? 'Shifting never captures. Friendly pieces standing next to it can cross to the other board too.'
          : 'Shifting never captures.') + (every ? ` Shifts recharge: one every ${every} of your moves.` : '')
      );
    case PieceType.Warden: {
      const state = shieldReady === undefined ? '' : shieldReady ? ' Ready.' : ' Already used.';
      // With Rams in play the shield stops pushes as well as captures.
      const guarded = rules?.rams ? 'cannot be captured or pushed' : 'cannot be captured';
      // The Standard formation gives each side two Wardens sharing one shield charge.
      const who = rules?.formation === 'standard' ? 'this Warden or the other one' : 'it';
      note = `${every ? `Once every ${every} moves` : 'Once per match'} ${who} can raise a shield: the Warden and the friendly pieces around it on its board ${guarded} on the opponent's next move.${state}`;
      break;
    }
    case PieceType.Ram:
      note = `Instead of moving, it can push an adjacent enemy piece one square straight back into an empty square. A push never captures.${
        every ? ` Pushes recharge: one every ${every} of your moves.` : ''
      }`;
      break;
    default:
      note = null;
  }
  if (!gate) return note;
  return note ? `${note} ${GATE_NOTE}` : GATE_NOTE;
}

/** Movement plus ability, as one description. */
export function pieceDescription(type: PieceType, rules?: Partial<RulesConfig>, shieldReady?: boolean): string {
  const note = pieceAbilityNote(type, shieldReady, rules);
  const move = movementRule(type, rules);
  return note ? `${move} ${note}` : move;
}
