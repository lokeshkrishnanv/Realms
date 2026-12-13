import { X } from 'lucide-react';
import { wardenSquares } from '../../engine/abilities';
import { mirrorSquare, squareLabel } from '../../engine/board';
import { movementRule } from '../../engine/validation';
import { PIECE_NAMES, PLAYER_NAMES, PieceType } from '../../types/game';
import { useGameView } from '../../hooks/useGame';
import { useGameStore } from '../../store/gameStore';
import { rulesHaveRams } from '../../store/powers';
import { PieceToken } from '../Piece/PieceToken';
import { Button } from '../ui';
import { RecruitPanel } from './RecruitPanel';

/**
 * The selected piece: what it is, how it moves and what it can do right now.
 * The special powers (Shift, Raise shield and, with Rams, Push; with
 * recruitment, Recruit) are the large buttons above this line. In recruit mode
 * this slot shows the recruitment panel instead.
 *
 * Kept to two lines of description on the narrowest desktop layout, so the play
 * screen never needs to scroll: the general rules of each piece are in its hover
 * card and on the Rules page.
 *
 * During the AI's turn, a planned move (engine/premove.ts) is shown here with
 * a Cancel button, unless a piece is selected to plan another.
 */
export function SelectionPanel() {
  const view = useGameView();
  const pos = useGameStore((s) => s.match.position);
  const clearSelection = useGameStore((s) => s.clearSelection);
  const cancelPremove = useGameStore((s) => s.cancelPremove);
  const sel = view.selection;

  if (view.recruit?.active && (view.isHumanTurn || view.planning)) return <RecruitPanel />;
  if (view.premove && !sel) {
    const p = view.premove;
    return (
      <div className="flex min-h-[44px] animate-fade-in items-center gap-3 px-1" role="status">
        <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-[5px] border-2 border-dashed border-accent bg-accent/15 text-[13px] text-accent">
          ⇢
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-fg">
            <span className="font-medium">Planned move</span>
            <span className="num text-fg-2">  ·  {p.notation}</span>
          </p>
          <p className="text-xs leading-snug text-fg-3">
            {p.description} It plays as soon as the AI has moved, if it is still legal then, and costs 0.1 s of your clock.
          </p>
        </div>
        <Button size="sm" variant="ghost" icon={X} onClick={cancelPremove} title="Cancel the planned move (Esc)" className="min-h-9 sm:min-h-0">
          Cancel
        </Button>
      </div>
    );
  }
  if (!sel) {
    const powers = ['two', 'three', 'four'][(rulesHaveRams(pos) ? 1 : 0) + (view.recruitment ? 1 : 0)];
    return (
      <div className="flex min-h-[44px] items-center px-1">
        <p className="text-sm text-fg-3">
          {view.isOver
            ? 'The game is over. Review the boards, start a rematch, or open the analysis.'
            : view.isHumanTurn
              ? `Select or drag one of your pieces: its legal squares are marked. Special powers are the ${powers} buttons above.`
              : 'The AI is moving. Plan your next move meanwhile: select one of your pieces and a square, and it plays as soon as your turn begins.'}
        </p>
      </div>
    );
  }

  const { piece, own } = sel;
  const legalCount = sel.targets.size + sel.pushes.size + (sel.shieldMove !== null ? 1 : 0);
  const mirror = mirrorSquare(sel.square);
  const gateRule = pos.rules.shiftGate === true;
  // Shifter gate: this piece stands next to its own Shifter and may cross now.
  const crossTo = own && piece.type !== PieceType.Shifter && sel.shiftTarget !== null ? sel.shiftTarget : null;

  let ability = '';
  switch (piece.type) {
    case PieceType.Shifter: {
      // Your own Shifter uses the Shift button; an opponent's is described.
      const where = own ? `Shift button: to ${squareLabel(mirror)}` : `It can shift to ${squareLabel(mirror)}`;
      ability = gateRule ? `${where}. Pieces beside it may cross too.` : `${where}, when empty. Shifting never captures.`;
      break;
    }
    case PieceType.Warden:
      ability = `${pos.abilityCooldown ? `Once every ${pos.abilityCooldown} moves` : 'Once per match'} ${
        wardenSquares(pos, piece.owner).length > 1 ? 'this Warden or the other one' : 'it'
      } can raise a shield, using a turn: it and friendly pieces around it cannot be captured${
        rulesHaveRams(pos) ? ' or pushed' : ''
      } on the opponent’s next move.`;
      break;
    case PieceType.Core:
      ability = 'Capturing it does not win the game.';
      break;
    case PieceType.Ram:
      ability =
        own && sel.pushes.size > 0
          ? `Or push an adjacent enemy one square straight back (${sel.pushes.size === 1 ? 'the arrow' : 'the arrows'}). A push never captures.`
          : 'Or push an adjacent enemy one square straight back into an empty square. A push never captures.';
      break;
  }

  return (
    <div className="flex min-h-[44px] animate-fade-in items-start gap-3 px-1">
      <PieceToken
        type={piece.type}
        owner={piece.owner}
        size="36px"
        className="mt-0.5 shrink-0"
        shielded={view.protectedIds.has(piece.id)}
      />
      {/* Deselect floats right, so the description runs under it at full width. */}
      <div className="min-w-0 flex-1">
        <Button
          size="sm"
          variant="ghost"
          icon={X}
          onClick={clearSelection}
          title="Deselect (Esc)"
          aria-label="Deselect"
          // A 36px touch target on phones; the compact 32px button from 640px.
          className="float-right ml-3 min-h-9 min-w-9 sm:min-h-0 sm:min-w-0"
        >
          <span className="hidden sm:inline">Deselect</span>
        </Button>
        <p className="text-sm text-fg">
          <span className="font-medium">
            {own ? 'Your' : `${PLAYER_NAMES[piece.owner]}'s`} {PIECE_NAMES[piece.type]}
          </span>
          <span className="text-fg-3">  ·  {squareLabel(sel.square)}</span>
          {own && view.isHumanTurn && (
            <span className="text-fg-3">
              {'  ·  '}
              {legalCount} legal {legalCount === 1 ? 'action' : 'actions'}
            </span>
          )}
          {own && view.planning && <span className="text-accent">  ·  choose a square to plan your next move</span>}
          {view.protectedIds.has(piece.id) && <span className="text-accent">  ·  shielded</span>}
          {crossTo !== null && <span className="text-accent">  ·  can cross to {squareLabel(crossTo)}</span>}
        </p>
        <p className="text-xs leading-snug text-fg-3">
          {movementRule(piece.type, pos.rules)}
          {ability && ` ${ability}`}
        </p>
      </div>
    </div>
  );
}
