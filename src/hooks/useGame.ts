/**
 * Derived, read-only game data for components. Everything is computed by the
 * engine - components never apply rules themselves.
 */
import { useEffect, useMemo, useState } from 'react';
import { getActiveShield, previewShieldZone, protectedPieces, type ShieldInfo } from '../engine/abilities';
import { mirrorSquare } from '../engine/board';
import type { MoveRecord } from '../engine/game';
import type { PieceView, Position } from '../engine/gameState';
import { planningPosition, type Premove } from '../engine/premove';
import { getLegalMoves } from '../engine/moveGeneration';
import { PASS_MOVE, moveFrom, moveKind, moveTo } from '../engine/moves';
import { canStillWin, findImmediateWin, hasWon, objectiveOwners } from '../engine/victory';
import { useGameStore } from '../store/gameStore';
import {
  pushesIn,
  recruitTargetsIn,
  reserveOf,
  shieldWardenFor,
  shiftPlanFor,
  type PushOption,
  type ReserveEntry,
  type ShiftPlan,
} from '../store/powers';
import { MoveKind, PieceType, type Move, type Player, type Square } from '../types/game';

export type { PushOption, ReserveEntry, ShiftPlan };

export interface SelectionInfo {
  square: Square;
  piece: PieceView;
  /** True if the selected piece belongs to the human player. */
  own: boolean;
  /** Destination square -> legal move (normal moves and shifts; pushes are in `pushes`). */
  targets: Map<Square, Move>;
  /**
   * A selected Ram's pushes, keyed by the square the enemy piece is driven
   * into (a push's own encoding names the enemy's square, which is also where
   * the Ram would capture it).
   */
  pushes: Map<Square, PushOption>;
  /** Legal shift destination, if the piece can shift now (the Shifter, or a piece beside it under the gate rule). */
  shiftTarget: Square | null;
  /** Legal shield activation move, if available now. */
  shieldMove: Move | null;
  /** Squares the shield would cover if raised now. */
  shieldPreview: Square[];
}

export interface GameView {
  humanColor: Player;
  aiColor: Player;
  turn: Player;
  isHumanTurn: boolean;
  /**
   * The AI is to move in an ongoing game: the human's actions are planned for
   * the start of their turn (engine/premove.ts). Targets, powers and the shield
   * preview then come from the planning position.
   */
  planning: boolean;
  /** The position the human's actions are checked in: the real one on their turn, the planning one during the AI's. */
  actPosition: Position;
  /** The human's planned move, if any. */
  premove: Premove | null;
  isOver: boolean;
  owners: (Player | -1)[];
  lastRecord: MoveRecord | null;
  activeShield: ShieldInfo | null;
  protectedIds: Set<number>;
  selection: SelectionInfo | null;
  /** Pieces captured from each player, in capture order. */
  lost: [PieceView[], PieceView[]];
  remaining: [number, number];
  /** Can each player still win (occupy the nodes needed, or capture every enemy piece)? */
  canWin: [boolean, boolean];
  /**
   * Immediate rule: could each player complete the nodes needed with one move?
   * Hold rule: does each player currently hold them (the opponent must break it now)?
   */
  threats: [boolean, boolean];
  /** True when the 'hold' victory rule is in force. */
  holdMode: boolean;
  /** True when the human's only legal action is a forced pass. */
  mustPass: boolean;
  /** Every push the human can make now (empty when it is not their turn). */
  pushes: PushOption[];
  /** What the Shift power would do now: the selected piece through the gate, or the Shifter. */
  shiftPlan: ShiftPlan | null;
  /** The Warden the shield power would raise the shield around (the selected Warden, else the first); null when none is left. */
  shieldWarden: Square | null;
  /** Objective nodes in play, and how many must be occupied at once to win. */
  nodes: { total: number; need: number };
  /** The rules have recruitment. */
  recruitment: boolean;
  /** Each player's reserve, by holder: [Blue's, Purple's]. */
  reserves: [ReserveEntry[], ReserveEntry[]];
  /**
   * What the Recruit power would deploy: the type chosen in recruit mode, else the
   * first in the human's reserve, with its legal squares (none while the AI is to
   * move). `active` is true in recruit mode. Null with nothing to recruit.
   */
  recruit: { type: PieceType; targets: Map<Square, Move>; active: boolean } | null;
}

export function useGameView(): GameView {
  const match = useGameStore((s) => s.match);
  const selected = useGameStore((s) => s.selected);
  const humanColor = useGameStore((s) => s.humanColor);
  const recruitType = useGameStore((s) => s.recruitType);
  const premove = useGameStore((s) => s.premove);

  return useMemo(() => {
    const pos = match.position;
    const aiColor = (humanColor ^ 1) as Player;
    const isOver = match.result !== null;
    const isHumanTurn = !isOver && pos.turn === humanColor;
    const planning = !isOver && !isHumanTurn;
    const actPos = planning ? planningPosition(pos) : pos;
    const activeShield = getActiveShield(pos);
    const protectedIds = new Set(protectedPieces(pos));

    // The engine's legal actions for the human: now on their turn, or as plans during the AI's.
    const legal = isHumanTurn || planning ? getLegalMoves(actPos) : [];
    const pushes = pushesIn(legal);

    let selection: SelectionInfo | null = null;
    if (selected !== null && pos.board[selected] >= 0) {
      const id = pos.board[selected];
      const piece = pos.piece(id);
      const own = piece.owner === humanColor;
      const targets = new Map<Square, Move>();
      const selectedPushes = new Map<Square, PushOption>();
      let shiftTarget: Square | null = null;
      let shieldMove: Move | null = null;
      if (own && (isHumanTurn || planning)) {
        for (const m of legal) {
          const kind = moveKind(m);
          if (kind === MoveKind.Pass || moveFrom(m) !== selected) continue;
          if (kind === MoveKind.Shield) shieldMove = m;
          else if (kind === MoveKind.Push) continue; // collected below, keyed by destination
          else {
            targets.set(moveTo(m), m);
            if (kind === MoveKind.Shift) shiftTarget = moveTo(m);
          }
        }
        for (const p of pushes) if (p.from === selected) selectedPushes.set(p.dest, p);
      }
      selection = {
        square: selected,
        piece,
        own,
        targets,
        pushes: selectedPushes,
        shiftTarget,
        shieldMove,
        shieldPreview: own && piece.type === PieceType.Warden ? previewShieldZone(actPos, piece.owner, selected) : [],
      };
    }

    const lost: [PieceView[], PieceView[]] = [[], []];
    for (const r of match.records) {
      if (r.captured) {
        lost[r.captured.owner].push({ id: r.captured.id, type: r.captured.type, owner: r.captured.owner, square: -1 });
      }
    }
    const remaining: [number, number] = [0, 0];
    for (const p of pos.livePieces()) remaining[p.owner]++;

    // The engine only offers a pass when no other legal action exists.
    const mustPass = isHumanTurn && legal.length === 1 && legal[0] === PASS_MOVE;

    const reserves: [ReserveEntry[], ReserveEntry[]] = [reserveOf(actPos, 0), reserveOf(actPos, 1)];
    const mine = reserves[humanColor];
    const recruitPick = recruitType !== null && mine.some((e) => e.type === recruitType) ? recruitType : (mine[0]?.type ?? null);
    const recruit =
      recruitPick === null ? null : { type: recruitPick, targets: recruitTargetsIn(legal, recruitPick), active: recruitType === recruitPick };

    return {
      humanColor,
      aiColor,
      turn: pos.turn,
      isHumanTurn,
      planning,
      actPosition: actPos,
      premove,
      isOver,
      owners: objectiveOwners(pos),
      lastRecord: match.records.length ? match.records[match.records.length - 1] : null,
      activeShield,
      protectedIds,
      selection,
      lost,
      remaining,
      canWin: [canStillWin(pos, 0), canStillWin(pos, 1)],
      threats: pos.holdVictory
        ? [hasWon(pos, 0), hasWon(pos, 1)]
        : [findImmediateWin(pos, 0) >= 0, findImmediateWin(pos, 1) >= 0],
      holdMode: pos.holdVictory,
      mustPass,
      pushes,
      shiftPlan: shiftPlanFor(actPos, selected, humanColor),
      shieldWarden: shieldWardenFor(actPos, selected, humanColor),
      nodes: { total: pos.objectives.length, need: pos.nodesToWin },
      recruitment: pos.recruitment,
      reserves,
      recruit,
    };
  }, [match, selected, humanColor, recruitType, premove]);
}

/** Re-render every `intervalMs` (for clocks). */
export function useNow(intervalMs = 1000, active = true): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs, active]);
  return now;
}

export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(h > 0 ? 2 : 1, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** The square on the other board with the same coordinate. */
export { mirrorSquare };
