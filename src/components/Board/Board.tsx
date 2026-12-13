import { Layers } from 'lucide-react';
import { memo, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useDragStore } from '../../store/dragStore';
import { usePieceDrag } from './usePieceDrag';
import { previewShieldZone } from '../../engine/abilities';
import { FILE_LETTERS, SHIELD_ZONE, coordName, dimOf, fileOf, makeSquare, mirrorSquare, pushDestination, rankOf, squareLabel } from '../../engine/board';
import { MoveKind, PIECE_NAMES, PIECE_TYPES, PLAYER_NAMES, PieceType, type Dimension, type Player, type Square } from '../../types/game';
import { useGameView, type PushOption } from '../../hooks/useGame';
import { useGameStore } from '../../store/gameStore';
import { premoveMarks, recordSquares } from '../../store/powers';
import { recruitType } from '../../engine/moves';
import { PieceCard, type PieceCardAnchor } from '../Piece/PieceCard';
import { NodeDiamond } from './NodeDiamond';
import { pieceDescription } from '../Piece/pieceInfo';
import { PieceToken } from '../Piece/PieceToken';

interface BoardProps {
  dimension: Dimension;
  /** Visual emphasis when this board is the "active" one in tab mode. */
  large?: boolean;
}

const THEME = {
  0: {
    name: 'Surface',
    frame: 'board-frame-surface',
    light: 'sq-surface-light',
    dark: 'sq-surface-dark',
    accent: '#d7b15c',
    lastMove: 'bg-[#f0cf7a]/30',
    selectRing: 'ring-[#c9a24f]',
    dot: 'bg-[#1f3550]/45',
    ring: 'ring-[3px] ring-[#1f3550]/55',
    coordLight: 'text-[#3d5066]/70',
    coordDark: 'text-[#f1f4f7]/75',
    /** Push chevrons: the legal-move ink, with a halo where they sit over a piece. */
    pushInk: '#1f3550',
    pushHalo: '#f4f7fa',
  },
  1: {
    name: 'Shadow',
    frame: 'board-frame-shadow',
    light: 'sq-shadow-light',
    dark: 'sq-shadow-dark',
    accent: '#d7b15c',
    lastMove: 'bg-[#f0cf7a]/22',
    selectRing: 'ring-[#d7b15c]',
    dot: 'bg-[#f2e9ff]/40',
    ring: 'ring-[3px] ring-[#f2e9ff]/55',
    coordLight: 'text-[#f2e9ff]/55',
    coordDark: 'text-[#f2e9ff]/45',
    pushInk: '#f2e9ff',
    pushHalo: '#241c30',
  },
} as const;

function BoardImpl({ dimension, large = false }: BoardProps) {
  const pos = useGameStore((s) => s.match.position);
  const settings = useGameStore((s) => s.settings);
  const humanColor = useGameStore((s) => s.humanColor);
  const selectSquare = useGameStore((s) => s.selectSquare);
  const view = useGameView();
  const theme = THEME[dimension];
  const flipped = settings.orientToPlayer && humanColor === 1;
  const { selection, lastRecord, activeShield, protectedIds, owners } = view;
  const gridRef = useRef<HTMLDivElement>(null);
  const drag = usePieceDrag(() => (gridRef.current?.getBoundingClientRect().width ?? 480) / 8);
  const dragFrom = useDragStore((s) => s.from);
  const dragHover = useDragStore((s) => s.hover);
  const frameRef = useRef<HTMLDivElement>(null);
  const descId = useId();

  // Piece card for the square the mouse has moved onto, or the keyboard has moved focus to.
  const [pointed, setPointed] = useState<{ sq: Square; el: HTMLElement; via: 'mouse' | 'focus' } | null>(null);
  const [card, setCard] = useState<PieceCardAnchor | null>(null);
  const cardOpen = useRef(false);
  useEffect(() => {
    const occ = pointed ? pos.board[pointed.sq] : -1;
    if (!pointed || occ < 0 || dragFrom !== null || selection?.square === pointed.sq) {
      cardOpen.current = false;
      setCard(null);
      return;
    }
    const t = setTimeout(
      () => {
        const frame = frameRef.current?.getBoundingClientRect();
        const r = pointed.el.getBoundingClientRect();
        if (!frame) return;
        cardOpen.current = true;
        setCard({
          type: pos.pType[occ] as PieceType,
          owner: pos.pOwner[occ] as Player,
          square: pointed.sq,
          x: r.left + r.width / 2 - frame.left,
          top: r.top + r.height * 0.06 - frame.top,
          bottom: r.bottom - frame.top,
        });
      },
      cardOpen.current ? 0 : pointed.via === 'mouse' ? 420 : 150,
    );
    return () => clearTimeout(t);
  }, [pointed, pos, dragFrom, selection?.square]);

  // Display order of squares: row 0 is the top of the board.
  const cells = useMemo(() => {
    const out: { sq: Square; row: number; col: number }[] = [];
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const file = flipped ? 7 - col : col;
        const rank = flipped ? row : 7 - row;
        out.push({ sq: makeSquare(dimension, file, rank), row, col });
      }
    }
    return out;
  }, [dimension, flipped]);

  const toRowCol = (sq: Square) => {
    const file = fileOf(sq);
    const rank = rankOf(sq);
    return { row: flipped ? rank : 7 - rank, col: flipped ? 7 - file : file };
  };

  const pieces = pos.livePieces().filter((p) => dimOf(p.square) === dimension);
  const showLast = settings.showLastMove && lastRecord && lastRecord.kind !== MoveKind.Pass;
  // The last move's squares: from and to, plus where a pushed piece landed.
  const lastSquares = new Set(showLast ? recordSquares(lastRecord!) : []);
  const shieldCenter = activeShield && dimOf(activeShield.center) === dimension ? activeShield.center : -1;
  // Shield zone preview: a selected Warden, or the player pointing at "Raise shield".
  const abilityPreview = useGameStore((s) => s.abilityPreview);
  const previewZone = new Set(
    (abilityPreview === 'shield' ? previewShieldZone(pos, humanColor, view.shieldWarden ?? undefined) : selection?.own ? selection.shieldPreview : []).filter(
      (s) => dimOf(s) === dimension,
    ),
  );
  // Shift preview while pointing at "Shift": the piece that would cross (the Shifter, or a piece beside it) and where it lands.
  const shifterSq = abilityPreview === 'shift' && view.shiftPlan ? view.shiftPlan.from : -1;
  const shiftFrom = shifterSq >= 0 && dimOf(shifterSq) === dimension ? shifterSq : -1;
  const shiftTo = shifterSq >= 0 && dimOf(mirrorSquare(shifterSq)) === dimension ? mirrorSquare(shifterSq) : -1;
  const objectives = pos.rules.objectives;

  // The planned move (during the AI's turn): the acting piece's square and where it lands, on this board.
  const planned = view.premove ? premoveMarks(view.premove) : null;
  const planFrom = planned && planned.piece !== null && dimOf(planned.piece) === dimension ? planned.piece : -1;
  const planTo = planned && dimOf(planned.landing) === dimension ? planned.landing : -1;
  // A planned move that just played itself: a brief ring where it landed.
  const playedPlan =
    lastRecord?.premove && lastRecord.kind !== MoveKind.Pass
      ? lastRecord.kind === MoveKind.Push
        ? pushDestination(lastRecord.from, lastRecord.to)
        : lastRecord.to
      : -1;

  // Recruitment: the chosen reserve piece's deployment squares in recruit mode, or while the player points at "Recruit".
  const recruitShown = view.recruit && (view.recruit.active || abilityPreview === 'recruit') ? view.recruit : null;
  const [hoverSq, setHoverSq] = useState<Square | null>(null);

  // Ram pushes: the selected Ram's (keyed by destination), or every push while the player points at "Push".
  const pushPreview = abilityPreview === 'push';
  const pushList: PushOption[] = pushPreview
    ? view.pushes
    : selection?.own && settings.showLegalMoves
      ? Array.from(selection.pushes.values())
      : [];
  const pushTo = new Map<Square, PushOption>();
  const pushedAt = new Map<Square, PushOption[]>();
  for (const p of pushList) {
    if (dimOf(p.dest) !== dimension) continue;
    if (!pushTo.has(p.dest)) pushTo.set(p.dest, p);
    pushedAt.set(p.target, [...(pushedAt.get(p.target) ?? []), p]);
  }
  const pushingRams = new Set(pushPreview ? pushList.map((p) => p.from) : []);
  /** Screen angle of a push (0 = up the screen, clockwise), from the Ram towards the destination. */
  const pushAngle = (p: PushOption) => {
    const a = toRowCol(p.from);
    const b = toRowCol(p.dest);
    return (Math.atan2(Math.sign(b.col - a.col), -Math.sign(b.row - a.row)) * 180) / Math.PI;
  };

  void owners;
  void large;

  return (
    <div ref={frameRef} className={`${theme.frame} relative rounded-[6px] p-[3.2%]`}>
      {/* What each piece type does, referenced by the squares it stands on. */}
      <div className="sr-only">
        {PIECE_TYPES.map((t) => (
          <span key={t} id={`${descId}-${t}`}>
            {pieceDescription(t, pos.rules)}
          </span>
        ))}
      </div>
      <div
        ref={gridRef}
        // Its own stacking context: the focused square (z-10) and the piece layer (z-20) stay inside the board.
        className="relative isolate aspect-square w-full select-none overflow-hidden rounded-[2px]"
        style={{ boxShadow: '0 0 0 1px rgb(0 0 0 / 0.25), inset 0 1px 2px rgb(0 0 0 / 0.2)' }}
      >
        {/* Squares */}
        <div className="absolute inset-0 grid grid-cols-8 grid-rows-8">
          {cells.map(({ sq, row, col }) => {
            const file = fileOf(sq);
            const rank = rankOf(sq);
            const dark = (file + rank) % 2 === 0;
            const occ = pos.board[sq];
            const isObjective = objectives.includes(sq);
            const isSelected = selection?.square === sq;
            const target = selection?.targets.get(sq);
            const isTarget = target !== undefined && settings.showLegalMoves;
            const isCaptureTarget = isTarget && occ >= 0;
            const isShiftTarget = (isTarget && selection?.shiftTarget === sq) || sq === shiftTo;
            const isLast = lastSquares.has(sq);
            const push = pushTo.get(sq);
            // Selection only (not the button preview): what the square buttons announce.
            const selPush = selection?.pushes.get(sq);
            const selPushed = selection ? Array.from(selection.pushes.values()).find((p) => p.target === sq) : undefined;
            const inShield = shieldCenter >= 0 && SHIELD_ZONE[shieldCenter * 128 + sq] === 1;
            const inPreview = previewZone.has(sq);
            const deploy = recruitShown?.targets.has(sq) === true;
            const mirrorOfSelected = selection && selection.square === mirrorSquare(sq);
            const label = `${squareLabel(sq)}${
              occ >= 0 ? `, ${PLAYER_NAMES[pos.pOwner[occ]]} ${PIECE_NAMES[pos.pType[occ]]}` : ''
            }${isObjective ? ', objective node' : ''}${isTarget ? ', legal destination' : ''}${
              selPush ? `, push destination for the ${PIECE_NAMES[pos.pType[pos.board[selPush.target]]]} on ${coordName(selPush.target)}` : ''
            }${selPushed ? `, can be pushed to ${coordName(selPushed.dest)}` : ''}${
              deploy && recruitShown!.active ? `, deploy the recruited ${PIECE_NAMES[recruitShown!.type]} here` : ''
            }${sq === planFrom ? ', planned move from here' : ''}${sq === planTo && sq !== planFrom ? ', planned move to here' : ''}`;
            const draggable = occ >= 0 && pos.pOwner[occ] === humanColor && (view.isHumanTurn || view.planning);
            return (
              <button
                key={sq}
                type="button"
                aria-label={label}
                aria-describedby={occ >= 0 ? `${descId}-${pos.pType[occ]}` : undefined}
                data-square={sq}
                onPointerEnter={(e) => {
                  if (e.pointerType === 'mouse') setPointed({ sq, el: e.currentTarget, via: 'mouse' });
                  setHoverSq(sq);
                }}
                onPointerLeave={() => {
                  setPointed((p) => (p?.sq === sq && p.via === 'mouse' ? null : p));
                  setHoverSq((h) => (h === sq ? null : h));
                }}
                onFocus={(e) => e.currentTarget.matches(':focus-visible') && setPointed({ sq, el: e.currentTarget, via: 'focus' })}
                onBlur={() => setPointed((p) => (p?.sq === sq && p.via === 'focus' ? null : p))}
                onPointerDown={(e) => {
                  // Pressing dismisses any card; it returns when the pointer moves to another square.
                  setPointed(null);
                  drag.onPointerDown(e, sq);
                }}
                onClick={() => {
                  setPointed(null);
                  if (drag.consumeClick()) return;
                  selectSquare(sq);
                }}
                style={draggable ? { touchAction: 'none' } : undefined}
                className={`relative ${dark ? theme.dark : theme.light} ${
                  draggable ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
                } outline-none transition-[filter] duration-150 hover:brightness-110 focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-white/80`}
              >
                {isLast && <span className={`absolute inset-0 ${theme.lastMove}`} />}
                {(sq === planFrom || sq === planTo) && (
                  <span className="absolute inset-[2px] rounded-[2px] border-2 border-dashed border-accent bg-accent/25" />
                )}
                {dragFrom !== null && dragHover === sq && dragHover !== dragFrom && (
                  <span
                    className={`absolute inset-0 ${
                      isTarget || selPush ? 'bg-white/20 ring-[3px] ring-inset ring-white/80' : 'ring-2 ring-inset ring-white/40'
                    }`}
                  />
                )}
                {(isSelected || sq === shiftFrom || pushingRams.has(sq)) && (
                  <span className={`absolute inset-0 bg-white/15 ring-[3px] ring-inset ${theme.selectRing}`} />
                )}
                {mirrorOfSelected && !isTarget && (
                  <span className="absolute inset-[30%] rounded-md border border-dashed border-white/30" />
                )}
                {inShield && (
                  <span
                    className={`absolute inset-0 ring-[1.5px] ring-inset ${
                      activeShield!.owner === 0 ? 'bg-team-blue/25 ring-team-blue/80' : 'bg-team-purple/25 ring-team-purple/80'
                    }`}
                  />
                )}
                {inPreview && !inShield && <span className="absolute inset-[3px] rounded-[2px] border border-dashed border-accent/80" />}
                {isObjective && (
                  <>
                    <span className="objective-node absolute inset-[7%]" />
                    <NodeDiamond className={occ < 0 ? 'left-1/2 top-1/2 h-[30%] w-[30%] -translate-x-1/2 -translate-y-1/2' : 'left-[5%] top-[5%] h-[17%] w-[17%]'} />
                  </>
                )}
                {settings.showCoordinates && col === 0 && (
                  <span
                    className={`pointer-events-none absolute left-[4%] top-[2%] text-[9px] font-semibold leading-none sm:text-[10px] ${
                      dark ? theme.coordDark : theme.coordLight
                    } ${isObjective ? 'opacity-0' : ''}`}
                  >
                    {rank + 1}
                  </span>
                )}
                {settings.showCoordinates && row === 7 && (
                  <span
                    className={`pointer-events-none absolute bottom-[1%] right-[3%] text-[9px] font-semibold leading-none sm:text-[10px] ${
                      dark ? theme.coordDark : theme.coordLight
                    }`}
                  >
                    {FILE_LETTERS[file]}
                  </span>
                )}
                {isTarget && !isCaptureTarget && !isShiftTarget && (
                  <span className="absolute inset-0 grid place-items-center">
                    <span className={`legal-dot ${theme.dot} ${view.planning ? 'opacity-60' : ''}`} />
                  </span>
                )}
                {isShiftTarget && (
                  <span className="absolute inset-0 grid place-items-center">
                    <span className="grid h-[46%] w-[46%] place-items-center rounded-full border-2 border-accent bg-accent/15">
                      <Layers className="h-[58%] w-[58%] text-accent" strokeWidth={2} />
                    </span>
                  </span>
                )}
                {isCaptureTarget && <span className={`legal-ring ${theme.ring}`} />}
                {push && !isTarget && <PushMarker angle={pushAngle(push)} ink={theme.pushInk} />}
                {deploy && <DeployMarker ink={theme.accent} />}
              </button>
            );
          })}
        </div>

        {/* Pieces (keyed by identity so moves animate) */}
        {/* Pieces are announced by the square buttons; this layer is visual only. It sits above a keyboard-focused
            square (raised to z-10 so its ring shows over its neighbours), which would otherwise hide the piece on it. */}
        <div className="pointer-events-none absolute inset-0 z-20" aria-hidden>
          {showLast && lastRecord!.kind === MoveKind.Shift && dimOf(lastRecord!.from) === dimension && (
            <PieceGhost
              key={`ghost-${lastRecord!.ply}`}
              {...toRowCol(lastRecord!.from)}
              type={lastRecord!.pieceType as 0}
              owner={lastRecord!.player}
            />
          )}
          {showLast && lastRecord!.captured && dimOf(lastRecord!.to) === dimension && (
            <CaptureBurst key={`burst-${lastRecord!.ply}`} {...toRowCol(lastRecord!.to)} accent={theme.accent} />
          )}
          {/* Recruit mode: the chosen piece, faint, on the deployment square under the pointer. */}
          {recruitShown?.active && hoverSq !== null && recruitShown.targets.has(hoverSq) && dimOf(hoverSq) === dimension && (
            <div
              className="absolute left-0 top-0 h-[12.5%] w-[12.5%] opacity-55"
              style={{ transform: `translate(${toRowCol(hoverSq).col * 100}%, ${toRowCol(hoverSq).row * 100}%)` }}
            >
              <PieceToken type={recruitShown.type} owner={humanColor} />
            </div>
          )}
          {/* The planned move: an arrow from the piece to where it lands (both on this board), or the recruit, faint. */}
          {planFrom >= 0 && planTo >= 0 && planFrom !== planTo && <PlanArrow from={toRowCol(planFrom)} to={toRowCol(planTo)} />}
          {view.premove?.kind === MoveKind.Recruit && planTo >= 0 && (
            <div
              className="absolute left-0 top-0 h-[12.5%] w-[12.5%] opacity-45"
              style={{ transform: `translate(${toRowCol(planTo).col * 100}%, ${toRowCol(planTo).row * 100}%)` }}
            >
              <PieceToken type={recruitType(view.premove.move)} owner={humanColor} />
            </div>
          )}
          {playedPlan >= 0 && dimOf(playedPlan) === dimension && (
            <PlanFlash key={`plan-${lastRecord!.ply}`} {...toRowCol(playedPlan)} />
          )}
          {showLast && lastRecord!.kind === MoveKind.Recruit && dimOf(lastRecord!.to) === dimension && (
            <RecruitRing
              key={`recruit-${lastRecord!.ply}`}
              {...toRowCol(lastRecord!.to)}
              from={(lastRecord!.player ^ 1) as Player}
              to={lastRecord!.player}
            />
          )}
          {pieces.map((p) => {
            const { row, col } = toRowCol(p.square);
            const phasedIn =
              lastRecord?.kind === MoveKind.Shift && lastRecord.pieceId === p.id && lastRecord.to === p.square;
            const recruitedIn =
              lastRecord?.kind === MoveKind.Recruit && lastRecord.pieceId === p.id && lastRecord.to === p.square;
            return (
              <div
                key={p.id}
                className={`absolute left-0 top-0 h-[12.5%] w-[12.5%] transition-[transform,opacity] duration-300 ease-out ${
                  dragFrom === p.square ? 'opacity-30' : ''
                }`}
                style={{ transform: `translate(${col * 100}%, ${row * 100}%)` }}
              >
                <div className={`h-full w-full ${phasedIn ? 'animate-phase-in' : recruitedIn ? 'animate-recruit-in' : ''}`}>
                  <PieceToken
                    type={p.type}
                    owner={p.owner}
                    shielded={protectedIds.has(p.id)}
                    selected={selection?.square === p.square}
                  />
                </div>
              </div>
            );
          })}
          {/* A piece a Ram can push: a small chevron at its edge, pointing where it would go. */}
          {Array.from(pushedAt.entries()).map(([sq, list]) => {
            const { row, col } = toRowCol(sq);
            return (
              <div
                key={`pushed-${sq}`}
                className="absolute left-0 top-0 h-[12.5%] w-[12.5%]"
                style={{ transform: `translate(${col * 100}%, ${row * 100}%)` }}
              >
                {list.map((p) => (
                  <PushedMark key={p.from} angle={pushAngle(p)} ink={theme.pushInk} halo={theme.pushHalo} />
                ))}
              </div>
            );
          })}
        </div>
      </div>
      {card && <PieceCard key={card.square} anchor={card} />}
      {drag.ghost}
    </div>
  );
}

/**
 * A push destination: an arrow in a soft disc, pointing away from the Ram (the
 * way the pushed piece travels). Distinct from the move dot, the capture ring
 * and the brass shift ring, and readable in all eight directions.
 */
function PushMarker({ angle, ink }: { angle: number; ink: string }) {
  return (
    <span className="pointer-events-none absolute inset-0 grid place-items-center">
      <svg viewBox="0 0 100 100" className="h-[58%] w-[58%]" style={{ transform: `rotate(${angle}deg)` }} aria-hidden>
        <circle cx="50" cy="50" r="47" fill={ink} fillOpacity="0.13" stroke={ink} strokeOpacity="0.5" strokeWidth="4" />
        <path
          d="M50 75 L50 29 M31 47 L50 28 L69 47"
          fill="none"
          stroke={ink}
          strokeOpacity="0.82"
          strokeWidth="9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

/** The subtle mark on a piece a Ram can push: one chevron at its edge, in the push direction. */
function PushedMark({ angle, ink, halo }: { angle: number; ink: string; halo: string }) {
  return (
    <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full" style={{ transform: `rotate(${angle}deg)` }} aria-hidden>
      <path d="M38 17 L50 6 L62 17" fill="none" stroke={halo} strokeOpacity="0.75" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M38 17 L50 6 L62 17" fill="none" stroke={ink} strokeOpacity="0.9" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * A deployment square in recruit mode: a brass plus in a dashed circle ("a piece
 * can be added here"), distinct from the move dot, the capture ring, the shift
 * ring and the push arrow.
 */
function DeployMarker({ ink }: { ink: string }) {
  return (
    <span className="pointer-events-none absolute inset-0 grid place-items-center">
      <svg viewBox="0 0 100 100" className="h-[56%] w-[56%]" aria-hidden>
        <circle cx="50" cy="50" r="44" fill={ink} fillOpacity="0.16" stroke={ink} strokeOpacity="0.9" strokeWidth="5" strokeDasharray="12 9" />
        <path d="M50 30 L50 70 M30 50 L70 50" stroke={ink} strokeOpacity="0.95" strokeWidth="9" strokeLinecap="round" />
      </svg>
    </span>
  );
}

/** The planned move's arrow: brass and dashed, unlike anything a played move shows. */
function PlanArrow({ from, to }: { from: { row: number; col: number }; to: { row: number; col: number } }) {
  const x1 = from.col + 0.5;
  const y1 = from.row + 0.5;
  const x2 = to.col + 0.5;
  const y2 = to.row + 0.5;
  const len = Math.hypot(x2 - x1, y2 - y1);
  // Stop short of the destination's centre so the head sits on the square, not on the piece.
  const ex = x2 - ((x2 - x1) / len) * 0.22;
  const ey = y2 - ((y2 - y1) / len) * 0.22;
  const angle = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
  return (
    <svg viewBox="0 0 8 8" className="absolute inset-0 h-full w-full" aria-hidden>
      <line x1={x1} y1={y1} x2={ex} y2={ey} stroke="var(--accent)" strokeOpacity="0.9" strokeWidth="0.1" strokeDasharray="0.22 0.14" strokeLinecap="round" />
      <path d="M -0.2 -0.17 L 0.08 0 L -0.2 0.17 Z" fill="var(--accent)" transform={`translate(${ex} ${ey}) rotate(${angle})`} />
    </svg>
  );
}

/** A planned move that played itself: a brief brass ring where it landed. */
function PlanFlash({ row, col }: { row: number; col: number }) {
  return (
    <div
      className="absolute left-0 top-0 grid h-[12.5%] w-[12.5%] place-items-center"
      style={{ transform: `translate(${col * 100}%, ${row * 100}%)` }}
    >
      <span className="h-[92%] w-[92%] animate-premove-flash rounded-full border-[3px] border-accent" />
    </div>
  );
}

/** A recruited piece arriving: a ring that starts in its old team's colour and ends in its new team's. */
function RecruitRing({ row, col, from, to }: { row: number; col: number; from: Player; to: Player }) {
  const team = (p: Player) => (p === 0 ? 'var(--team-blue)' : 'var(--team-purple)');
  return (
    <div
      className="absolute left-0 top-0 grid h-[12.5%] w-[12.5%] place-items-center"
      style={{ transform: `translate(${col * 100}%, ${row * 100}%)` }}
    >
      <span
        className="h-[86%] w-[86%] animate-recruit-ring rounded-full border-[3px]"
        style={{ '--recruit-from': team(from), '--recruit-to': team(to), borderColor: team(to) } as React.CSSProperties}
      />
    </div>
  );
}

function PieceGhost({ row, col, type, owner }: { row: number; col: number; type: 0; owner: 0 | 1 }) {
  return (
    <div
      className="absolute left-0 top-0 h-[12.5%] w-[12.5%]"
      style={{ transform: `translate(${col * 100}%, ${row * 100}%)` }}
    >
      <div className="h-full w-full animate-phase-out">
        <PieceToken type={type} owner={owner} showLetter={false} />
      </div>
    </div>
  );
}

function CaptureBurst({ row, col, accent }: { row: number; col: number; accent: string }) {
  return (
    <div
      className="absolute left-0 top-0 grid h-[12.5%] w-[12.5%] place-items-center"
      style={{ transform: `translate(${col * 100}%, ${row * 100}%)` }}
    >
      <span
        className="h-[80%] w-[80%] animate-capture rounded-full"
        style={{ boxShadow: `0 0 0 3px ${accent}` }}
      />
    </div>
  );
}

export const Board = memo(BoardImpl);
