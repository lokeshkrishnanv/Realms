/**
 * The special powers as large buttons, always in view under the boards:
 *   Shift        - the Shifter crosses to the same square on the other board;
 *                  under the Shifter-gate rule, a selected piece standing next
 *                  to its Shifter crosses instead.
 *   Raise shield - the Warden protects itself and its neighbours for one turn.
 *   Push         - (rulesets with Rams) selects a Ram that can push, so its
 *                  push destinations are marked; repeated use cycles the Rams.
 *   Recruit      - (rulesets with recruitment) enters recruit mode with a piece
 *                  from the reserve, so its deployment squares are marked;
 *                  repeated use cycles the piece types in the reserve.
 * Each says what it will do or why it cannot be used right now, previews its
 * effect on the boards while pointed at or focused, and has a keyboard
 * shortcut (S, W, P and R). Legality always comes from the engine. During the
 * AI's turn they plan the action for the start of the player's turn instead
 * (engine/premove.ts), judged in the planning position.
 */
import { useEffect } from 'react';
import { checkShieldActivation, wardenSquares } from '../../engine/abilities';
import { coordName, squareLabel } from '../../engine/board';
import { validateMove } from '../../engine/validation';
import { useGameView, type GameView } from '../../hooks/useGame';
import { useGameStore, type AbilityKind } from '../../store/gameStore';
import { pushingRams, rulesHaveRams } from '../../store/powers';
import { reserveLabel } from '../../engine/recruitment';
import { Ability, PIECE_NAMES, PieceType, type Player } from '../../types/game';
import type { Position } from '../../engine/gameState';
import { PieceToken } from '../Piece/PieceToken';

interface AbilityState {
  available: boolean;
  /** What the power will do, or why it cannot be used now. */
  detail: string;
}

/** "Recharging: ready after 3 more moves" while an ability recharges (null when it is ready). */
function recharging(pos: Position, player: Player, ability: Ability): string | null {
  const w = pos.abilityWait(player, ability);
  return w > 0 ? `Recharging: ready after ${w} more move${w === 1 ? '' : 's'}` : null;
}

function shiftState(pos: Position, view: GameView, over: boolean, yourTurn: boolean): AbilityState {
  const plan = view.shiftPlan;
  if (!plan) return { available: false, detail: 'Your Shifter has been captured' };
  // A piece crossing through the gate is named ("Guard C2 to Shadow C2"); the Shifter's own shift is a route.
  const route = plan.gate
    ? `${PIECE_NAMES[plan.type]} ${coordName(plan.from)} to ${squareLabel(plan.to)}`
    : `${squareLabel(plan.from)} to ${squareLabel(plan.to)}`;
  if (over) return { available: false, detail: 'The game is over' };
  const shiftWait = recharging(pos, view.humanColor, Ability.Shift);
  if (shiftWait) return { available: false, detail: shiftWait };
  if (!yourTurn) return { available: false, detail: `${route}, on your turn` };
  if (pos.board[plan.to] >= 0) return { available: false, detail: `${squareLabel(plan.to)} is occupied` };
  const check = validateMove(pos, plan.from, plan.to);
  return check.legal ? { available: true, detail: route } : { available: false, detail: check.reason };
}

function shieldState(pos: Position, view: GameView, humanColor: Player, over: boolean, yourTurn: boolean): AbilityState {
  const wardens = wardenSquares(pos, humanColor);
  if (view.activeShield?.owner === humanColor) return { available: false, detail: 'Raised: active until the AI moves' };
  if (!pos.shieldAvail[humanColor]) return { available: false, detail: 'Already used this match' };
  const shieldWait = recharging(pos, humanColor, Ability.Shield);
  if (shieldWait && !over) return { available: false, detail: shieldWait };
  if (wardens.length === 0) {
    const had = pos.initialSetup.pieces.filter((p) => p.owner === humanColor && p.type === PieceType.Warden).length;
    return { available: false, detail: had > 1 ? 'Both your Wardens have been captured' : 'Your Warden has been captured' };
  }
  if (over) return { available: false, detail: 'The game is over' };
  // With two Wardens the shield goes around the selected one; the first press selects one.
  const chosen = wardens.length > 1 && view.selection?.own && wardens.includes(view.selection.square) ? view.selection.square : null;
  if (!yourTurn) {
    return { available: false, detail: wardens.length > 1 ? 'Around either Warden, on your turn' : `Warden on ${squareLabel(wardens[0])}, on your turn` };
  }
  if (wardens.length > 1 && chosen === null) return { available: true, detail: 'Two Wardens: press to pick one, then again to raise' };
  const check = checkShieldActivation(pos, humanColor, chosen ?? wardens[0]);
  return check.ok
    ? {
        available: true,
        detail: `Warden on ${squareLabel(check.wardenSquare)}, ${pos.abilityCooldown ? `once every ${pos.abilityCooldown} moves` : 'once per match'}`,
      }
    : { available: false, detail: check.reason };
}

function pushState(pos: Position, view: GameView, humanColor: Player, over: boolean, yourTurn: boolean): AbilityState {
  if (pos.findPiece(humanColor, PieceType.Ram) < 0) return { available: false, detail: 'Your Rams have been captured' };
  if (over) return { available: false, detail: 'The game is over' };
  const pushWait = recharging(pos, humanColor, Ability.Push);
  if (pushWait) return { available: false, detail: pushWait };
  if (!yourTurn) return { available: false, detail: 'On your turn' };
  const pushes = view.pushes;
  if (pushes.length === 0) return { available: false, detail: 'No enemy next to your Rams with room behind it' };
  const rams = pushingRams(pushes);
  const sel = view.selection;
  if (sel?.own && rams.includes(sel.square)) {
    // A Ram is selected: its pushes are marked on the board.
    return { available: true, detail: rams.length > 1 ? 'Choose an arrow, or press again for the next Ram' : 'Choose an arrow on the board to push' };
  }
  if (pushes.length === 1) {
    const p = pushes[0];
    const victim = PIECE_NAMES[pos.pType[pos.board[p.target]]];
    return { available: true, detail: `Ram on ${squareLabel(p.from)} can push the ${victim} on ${coordName(p.target)}` };
  }
  return {
    available: true,
    // Non-breaking spaces keep "2 Rams" and "Surface D3" together when the line wraps.
    detail:
      rams.length === 1
        ? `${pushes.length} pushes for the Ram on ${squareLabel(rams[0]).replace(' ', '\u00a0')}`
        : `${pushes.length} pushes available, ${rams.length}\u00a0Rams`,
  };
}

function recruitState(view: GameView, humanColor: Player, over: boolean, yourTurn: boolean): AbilityState {
  const mine = view.reserves[humanColor];
  if (mine.length === 0) return { available: false, detail: 'Capture an enemy piece to fill your reserve' };
  const list = mine.map((e) => reserveLabel(e.type, e.count)).join(', ');
  if (over) return { available: false, detail: 'The game is over' };
  if (!yourTurn) return { available: false, detail: `Reserve: ${list}, on your turn` };
  const r = view.recruit;
  if (!r || r.targets.size === 0) return { available: false, detail: 'No free square on your first two ranks' };
  if (r.active) {
    return {
      available: true,
      detail: mine.length > 1 ? `${PIECE_NAMES[r.type]}: choose a marked square, or press again for the next piece` : `Choose a marked square for the ${PIECE_NAMES[r.type]}`,
    };
  }
  return { available: true, detail: `Reserve: ${list}` };
}

export function AbilityBar() {
  const over = useGameStore((s) => s.match.result !== null);
  const humanColor = useGameStore((s) => s.humanColor);
  const shiftPiece = useGameStore((s) => s.shiftPiece);
  const activateShield = useGameStore((s) => s.activateShield);
  const selectPushRam = useGameStore((s) => s.selectPushRam);
  const startRecruit = useGameStore((s) => s.startRecruit);
  const preview = useGameStore((s) => s.abilityPreview);
  const setPreview = useGameStore((s) => s.setAbilityPreview);
  const view = useGameView();
  // On the player's turn the real position; during the AI's, the one plans are made in.
  const pos = view.actPosition;
  const yourTurn = (view.isHumanTurn || view.planning) && !over;
  // During the AI's turn a power plans its action for the start of yours.
  const plan = (st: AbilityState): AbilityState => (view.planning && st.available ? { ...st, detail: `Plan: ${st.detail}` } : st);

  const shift = plan(shiftState(pos, view, over, yourTurn));
  const shield = plan(shieldState(pos, view, humanColor, over, yourTurn));
  const push = rulesHaveRams(pos) ? plan(pushState(pos, view, humanColor, over, yourTurn)) : null;
  const recruit = view.recruitment ? plan(recruitState(view, humanColor, over, yourTurn)) : null;

  // A preview must never outlive the power being usable (e.g. after it was used).
  useEffect(() => {
    if (
      (preview === 'shift' && !shift.available) ||
      (preview === 'shield' && !shield.available) ||
      (preview === 'push' && !push?.available) ||
      (preview === 'recruit' && !recruit?.available)
    ) {
      setPreview(null);
    }
  }, [preview, shift.available, shield.available, push?.available, recruit?.available, setPreview]);
  useEffect(() => () => setPreview(null), [setPreview]);

  const count = 2 + (push ? 1 : 0) + (recruit ? 1 : 0);
  const three = count > 2;
  // Three powers: one row each on phones (so every line stays readable), three columns from 640px.
  // Four: two by two on phones, four columns from 640px.
  const cols = count === 4 ? 'grid-cols-2 sm:grid-cols-4' : count === 3 ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-2';
  return (
    <div className={`grid gap-2 sm:gap-3 ${cols}`} role="group" aria-label="Special powers">
      <AbilityButton
        kind="shift"
        title="Shift"
        pieceType={PieceType.Shifter}
        owner={humanColor}
        shortcut="S"
        state={shift}
        compact={three}
        onUse={shiftPiece}
        onPreview={setPreview}
      />
      <AbilityButton
        kind="shield"
        title="Raise shield"
        pieceType={PieceType.Warden}
        owner={humanColor}
        shortcut="W"
        state={shield}
        compact={three}
        onUse={activateShield}
        onPreview={setPreview}
      />
      {push && (
        <AbilityButton
          kind="push"
          title="Push"
          pieceType={PieceType.Ram}
          owner={humanColor}
          shortcut="P"
          state={push}
          compact={three}
          onUse={selectPushRam}
          onPreview={setPreview}
        />
      )}
      {recruit && (
        <AbilityButton
          kind="recruit"
          title="Recruit"
          pieceType={view.recruit?.type ?? PieceType.Guard}
          owner={humanColor}
          shortcut="R"
          state={recruit}
          compact={three}
          onUse={() => startRecruit()}
          onPreview={setPreview}
        />
      )}
    </div>
  );
}

function AbilityButton({
  kind,
  title,
  pieceType,
  owner,
  shortcut,
  state,
  compact,
  onUse,
  onPreview,
}: {
  kind: AbilityKind;
  title: string;
  pieceType: PieceType;
  owner: Player;
  shortcut: string;
  state: AbilityState;
  /** Three or four buttons: a single-line row on phones, a column from 640px. */
  compact: boolean;
  onUse: () => boolean;
  onPreview: (kind: AbilityKind | null) => void;
}) {
  const { available, detail } = state;
  const show = () => available && onPreview(kind);
  const hide = () => onPreview(null);
  return (
    <button
      type="button"
      aria-label={`${title}: ${detail}`}
      aria-disabled={!available}
      aria-keyshortcuts={shortcut}
      onClick={() => {
        if (!available) return;
        hide();
        onUse();
      }}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      className={`group flex min-w-0 items-center rounded-[6px] border text-left transition-[background-color,border-color,transform] duration-150 ${
        compact ? 'min-h-[48px] gap-2.5 px-2.5 py-1.5 sm:min-h-[60px] lg:gap-2 xl:gap-2.5' : 'min-h-[60px] gap-2.5 px-2.5 py-2 sm:gap-3 sm:px-3'
      } ${
        available
          ? 'border-accent/60 bg-accent-soft hover:border-accent hover:bg-accent/20 active:translate-y-px'
          : 'cursor-not-allowed border-line bg-transparent'
      }`}
    >
      <span
        aria-hidden
        className={`shrink-0 transition-opacity ${compact ? 'h-8 w-8 sm:h-10 sm:w-10 lg:h-9 lg:w-9 xl:h-10 xl:w-10' : 'h-10 w-10'} ${available ? '' : 'opacity-45'}`}
      >
        <PieceToken type={pieceType} owner={owner} size="100%" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center justify-between gap-2">
          <span className={`text-[15px] font-medium leading-tight ${available ? 'text-fg' : 'text-fg-3'}`}>{title}</span>
          <kbd
            aria-hidden
            className={`num hidden rounded-[3px] border px-1.5 py-px text-[11px] leading-none md:inline-block ${
              available ? 'border-accent/50 text-accent' : 'border-line text-fg-3'
            }`}
          >
            {shortcut}
          </kbd>
        </span>
        <span
          className={`mt-0.5 text-xs ${compact ? 'line-clamp-1 leading-snug sm:line-clamp-2 sm:leading-tight' : 'line-clamp-2 leading-snug'} ${
            available ? 'text-fg-2' : 'text-fg-3'
          }`}
        >
          {detail}
        </span>
      </span>
    </button>
  );
}
