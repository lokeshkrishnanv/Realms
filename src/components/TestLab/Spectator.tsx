/**
 * "Watch a match": one AI-versus-AI match streamed move by move from a worker
 * and replayed on both boards at the chosen speed.
 *
 * The worker plays; the spectator store re-applies every streamed move through
 * the engine (playMove validates it). This component only shows what the
 * engine produced: positions, the current move, node owners, captures and
 * the move list. Moves the playback has not reached yet
 * stay hidden, so watching a finished match does not give its ending away.
 */
import {
  Check,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  Shuffle,
  Square as StopIcon,
  X,
  type LucideIcon,
} from 'lucide-react';
import { memo, useEffect, useMemo, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { getActiveShield } from '../../engine/abilities';
import { dimOf, pushDestination } from '../../engine/board';
import { resultSummary, type CapturedInfo, type MoveRecord } from '../../engine/game';
import { Position } from '../../engine/gameState';
import { NO_MOVE } from '../../engine/moves';
import { SIM_BUDGET_LABELS } from '../../engine/simulation';
import { findImmediateWin, objectiveOwners } from '../../engine/victory';
import { FIRST_MOVER_LABELS, nodeBudget } from '../../lab/config';
import { int, reasonLabel } from '../../lab/format';
import { winningPlyOf } from '../../lab/records';
import { useLabStore } from '../../lab/labStore';
import { SPEED_OPTIONS_MS, useSpectatorStore, type SpectatorStatus } from '../../lab/spectatorStore';
import type { LabConfig } from '../../lab/types';
import { describeVariant, rulesName } from '../../lab/variantInfo';
import {
  DIFFICULTY_LABELS,
  DIMENSION_NAMES,
  MoveKind,
  PLAYER_NAMES,
  type Dimension,
  type Player,
  type Square,
} from '../../types/game';
import { NodeMark } from '../Board/BoardShell';
import { MiniBoard } from '../Board/MiniBoard';
import { PieceToken } from '../Piece/PieceToken';
import { Button, Segmented, Skeleton, Tooltip } from '../ui';
import { CHART_COLORS, Swatch } from './charts';
import { LEGIBLE_SEGMENTS, RANGE_CLASS } from './fields';
import { Facts, Matchup, NodeLabel, Note } from './parts';
import { FOCUS_IDS, focusSoon } from './workspace';

const teamColor = (p: Player) => (p === 0 ? CHART_COLORS.blue : CHART_COLORS.purple);

export function Spectator() {
  const status = useSpectatorStore((s) => s.status);
  const config = useLabStore((s) => s.config);
  const watch = useSpectatorStore((s) => s.watch);
  if (status === 'idle')
    return (
      <SpectatorIntro
        config={config}
        onStart={() => {
          watch(config);
          focusSoon(FOCUS_IDS.spectatorPlay);
        }}
      />
    );
  return <SpectatorSession />;
}

/* ------------------------------------------------------------------ */
/* Idle                                                                */
/* ------------------------------------------------------------------ */

function SettingsSummary({ config }: { config: LabConfig }) {
  const variant = describeVariant(config.variantId);
  const rows: [string, ReactNode][] = [
    [
      'Blue AI',
      <>
        {DIFFICULTY_LABELS[config.blue]} · <span className="num">{int(nodeBudget(config.blue, config.budget))}</span> nodes / move
      </>,
    ],
    [
      'Purple AI',
      <>
        {DIFFICULTY_LABELS[config.purple]} · <span className="num">{int(nodeBudget(config.purple, config.budget))}</span> nodes / move
      </>,
    ],
    ['First move', config.firstMover === 'alternate' ? 'Chosen by the seed' : FIRST_MOVER_LABELS[config.firstMover]],
    ['Budget', SIM_BUDGET_LABELS[config.budget]],
    [
      'Random opening',
      <>
        <span className="num">{config.openingPlies}</span> half-moves
      </>,
    ],
    [
      'Length cap',
      <>
        <span className="num">{int(config.maxPlies)}</span> half-moves
      </>,
    ],
    ['Seed', config.seedMode === 'fixed' ? <span className="num">{config.seed}</span> : 'New for each match'],
    ['Rules', <span className={variant.kind === 'experimental' ? 'text-warn' : undefined}>{rulesName(variant)}</span>],
  ];
  return (
    <dl className="grid gap-x-10 @xl:grid-cols-2">
      {rows.map(([k, v]) => (
        <div key={k} className="flex items-baseline justify-between gap-4 border-b border-line py-2 text-[13px]">
          <dt className="shrink-0 text-fg-3">{k}</dt>
          <dd className="min-w-0 text-right text-fg">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function SpectatorIntro({ config, onStart }: { config: LabConfig; onStart: () => void }) {
  return (
    <section aria-labelledby="lab-spectator-title" className="panel @container px-5 py-6 sm:px-7 sm:py-7">
      <p className="eyebrow">Spectator</p>
      <h2 id="lab-spectator-title" className="display mt-1.5 text-[26px] font-medium leading-tight text-fg">
        Watch a match
      </h2>
      <p className="mt-3 max-w-[64ch] text-[15px] leading-relaxed text-fg-2">
        One AI-versus-AI match, played in a background worker and shown on both boards. Each move appears as soon as the AI
        chooses it; pause and step back and forth through it.
      </p>
      <h3 className="eyebrow mb-1 mt-7">Settings from the configuration</h3>
      <SettingsSummary config={config} />
      <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-3">
        <Button id={FOCUS_IDS.spectatorStart} variant="primary" size="lg" icon={Play} onClick={onStart}>
          Start a match
        </Button>
        <p className="text-xs leading-5 text-fg-3">To replay a particular match, use Watch in a run report&apos;s match table.</p>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Boards                                                              */
/* ------------------------------------------------------------------ */

function BoardFigure({
  position,
  dimension,
  highlight,
  zone,
  zoneOwner,
}: {
  position: Position;
  dimension: Dimension;
  highlight: Square[];
  zone: Square[];
  zoneOwner: Player;
}) {
  const counts = [0, 0];
  for (const p of position.livePieces()) if (dimOf(p.square) === dimension) counts[p.owner]++;
  return (
    <figure className="min-w-0">
      <figcaption className="mb-2 flex items-baseline justify-between gap-3">
        <span className="flex items-baseline gap-2">
          <span className="display text-[17px] font-medium leading-none text-fg">{DIMENSION_NAMES[dimension]}</span>
          <span className={`text-[11px] ${dimension === 0 ? 'text-dim-surface' : 'text-dim-shadow'}`}>
            {dimension === 0 ? 'the near dimension' : 'the far dimension'}
          </span>
        </span>
        <span className="num text-xs">
          <span className="sr-only">
            Pieces on this board: Blue {counts[0]}, Purple {counts[1]}
          </span>
          <span aria-hidden title="Pieces on this board: Blue / Purple">
            <span className="text-team-blue">{counts[0]}</span>
            <span className="text-fg-3"> / </span>
            <span className="text-team-purple">{counts[1]}</span>
          </span>
        </span>
      </figcaption>
      <MiniBoard position={position} dimension={dimension} highlight={highlight} zone={zone} zoneOwner={zoneOwner} showTitle={false} />
    </figure>
  );
}

/* ------------------------------------------------------------------ */
/* Transport                                                           */
/* ------------------------------------------------------------------ */

/**
 * One segment of the transport bar: an icon button named by its tooltip. At either end of the match it is
 * aria-disabled rather than disabled, so a keyboard user who just pressed it (or End) keeps focus there:
 * a disabled button would drop focus to the page and the arrow keys would stop working.
 */
function TransportButton({ label, icon: Icon, onClick, disabled = false }: { label: string; icon: LucideIcon; onClick: () => void; disabled?: boolean }) {
  return (
    <Tooltip content={label}>
      <button
        type="button"
        aria-label={label}
        aria-disabled={disabled || undefined}
        onClick={disabled ? undefined : onClick}
        className="inline-flex h-8 w-8 items-center justify-center rounded-[4px] text-fg-2 transition-colors duration-150 hover:bg-elev-2 hover:text-fg active:translate-y-px aria-disabled:cursor-default aria-disabled:opacity-35 aria-disabled:hover:bg-transparent aria-disabled:hover:text-fg-2 aria-disabled:active:translate-y-0 max-sm:h-9 max-sm:w-9"
      >
        <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden />
      </button>
    </Tooltip>
  );
}

function Transport({
  cursor,
  total,
  computing,
  playing,
  speedMs,
  onSeek,
  onStep,
  onTogglePlay,
  onSpeed,
  className = '',
}: {
  cursor: number;
  total: number;
  computing: boolean;
  playing: boolean;
  speedMs: number;
  onSeek: (ply: number) => void;
  onStep: (delta: number) => void;
  onTogglePlay: () => void;
  onSpeed: (ms: number) => void;
  className?: string;
}) {
  const atEnd = cursor >= total && !computing;
  const playLabel = playing ? 'Pause' : atEnd && total > 0 ? 'Replay' : 'Play';
  return (
    <div className={className}>
      <h3 className="eyebrow mb-3">Playback</h3>
      <div className="flex items-center gap-3">
        <div role="group" aria-label="Playback controls" className="inline-flex items-center rounded-[6px] border border-line bg-sunken p-0.5">
          <TransportButton label="Starting position" icon={ChevronFirst} onClick={() => onSeek(0)} disabled={cursor === 0} />
          <TransportButton label="Previous half-move" icon={ChevronLeft} onClick={() => onStep(-1)} disabled={cursor === 0} />
          <button
            id={FOCUS_IDS.spectatorPlay}
            type="button"
            onClick={onTogglePlay}
            aria-pressed={playing}
            title={playing ? 'Pause playback' : atEnd && total > 0 ? 'Play the match again from the start' : 'Play the moves at the chosen speed'}
            className="mx-0.5 inline-flex h-8 min-w-[5.5rem] items-center justify-center gap-1.5 rounded-[4px] bg-elev-2 px-3 text-[13px] font-medium text-fg shadow-[0_1px_0_var(--line-strong)] transition-colors duration-150 hover:bg-elev active:translate-y-px max-sm:h-9"
          >
            {playing ? <Pause className="h-3.5 w-3.5" strokeWidth={2} aria-hidden /> : <Play className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />}
            {playLabel}
          </button>
          <TransportButton label="Next half-move" icon={ChevronRight} onClick={() => onStep(1)} disabled={cursor >= total} />
          <TransportButton label={computing ? 'Latest move' : 'Final position'} icon={ChevronLast} onClick={() => onSeek(total)} disabled={cursor >= total} />
        </div>
        <span className="num ml-auto whitespace-nowrap text-[13px] text-fg-3">
          <span className="text-fg">{cursor}</span> / {total}
          {computing ? '+' : ''}
        </span>
      </div>
      <input
        type="range"
        min={0}
        max={Math.max(0, total)}
        value={Math.min(cursor, total)}
        onChange={(e) => onSeek(Number(e.target.value))}
        aria-label="Move through the match"
        aria-valuetext={cursor === 0 ? 'Starting position' : `Half-move ${Math.min(cursor, total)} of ${total}`}
        disabled={total === 0}
        className={`mt-2 ${RANGE_CLASS}`}
      />
      <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <span className="text-xs text-fg-3">Seconds per move</span>
        <Segmented
          size="sm"
          ariaLabel="Playback speed in seconds per move"
          value={String(speedMs)}
          onChange={(v) => onSpeed(Number(v))}
          options={SPEED_OPTIONS_MS.map((ms) => ({ value: String(ms), label: <span className="num">{ms / 1000}</span> }))}
          className={`max-sm:[&>button]:h-9 max-sm:[&>button]:min-w-9 max-sm:[&>button]:justify-center ${LEGIBLE_SEGMENTS}`}
        />
      </div>
      <p className="mt-3 hidden text-[11px] text-fg-3 sm:block">
        <span className="kbd">←</span> <span className="kbd">→</span> step <span className="px-1">·</span> <span className="kbd">Home</span>{' '}
        <span className="kbd">End</span> jump
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Move list                                                           */
/* ------------------------------------------------------------------ */

interface MoveRow {
  n: number;
  /** [Blue's half-move, Purple's half-move]; null where that side has not moved in this row. */
  cells: [MoveRecord | null, MoveRecord | null];
}

/** Half-moves paired by move number, Blue left and Purple right (the first row starts with "…" if Purple opened). */
function pairMoves(records: MoveRecord[]): MoveRow[] {
  const rows: MoveRow[] = [];
  for (const r of records) {
    const last = rows[rows.length - 1];
    if (r.player === 1 && last && last.cells[0] !== null && last.cells[1] === null) last.cells[1] = r;
    else rows.push({ n: rows.length + 1, cells: r.player === 0 ? [r, null] : [null, r] });
  }
  return rows;
}

const MoveCell = memo(function MoveCell({
  rec,
  active,
  winning,
  onSeek,
}: {
  rec: MoveRecord;
  active: boolean;
  /** The move that won the match (completed the nodes, or took the last enemy piece). */
  winning: boolean;
  onSeek: (ply: number) => void;
}) {
  return (
    <button
      type="button"
      data-ply={rec.ply}
      onClick={() => onSeek(rec.ply)}
      aria-current={active ? 'step' : undefined}
      aria-label={`${rec.ply}. ${rec.description}${rec.objectiveChanged ? ' Objective control changed.' : ''}${winning ? ' Winning move.' : ''}`}
      title={rec.description}
      className={`flex h-7 w-full min-w-0 items-center gap-1.5 rounded-[4px] px-1.5 text-left transition-colors duration-150 max-sm:h-9 ${
        active ? 'bg-accent-soft text-fg' : winning ? 'text-accent hover:bg-fg/[0.05]' : 'text-fg-2 hover:bg-fg/[0.05] hover:text-fg'
      }`}
    >
      <span className="num truncate">{rec.notation}</span>
      {rec.objectiveChanged && <NodeMark className="shrink-0" />}
    </button>
  );
});

function MoveList({
  records,
  cursor,
  waiting,
  pushes,
  winningPly,
  onSeek,
  className = '',
}: {
  /** Half-moves shown so far (up to the cursor). */
  records: MoveRecord[];
  cursor: number;
  /** The worker has not sent a move yet. */
  waiting: boolean;
  /** The rules include Rams, so the notation can contain pushes. */
  pushes: boolean;
  /** The winning half-move once the playback has reached the result, else null. */
  winningPly: number | null;
  onSeek: (ply: number) => void;
  className?: string;
}) {
  const rows = useMemo(() => pairMoves(records), [records]);
  const box = useRef<HTMLDivElement | null>(null);
  const head = useRef<HTMLTableSectionElement | null>(null);

  // Keep the current half-move in view inside the list (never scrolls the page).
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    if (cursor === 0) {
      el.scrollTop = 0;
      return;
    }
    const cell = el.querySelector<HTMLElement>(`[data-ply="${cursor}"]`);
    if (!cell) return;
    const b = el.getBoundingClientRect();
    const c = cell.getBoundingClientRect();
    const top = b.top + (head.current?.offsetHeight ?? 0);
    if (c.top < top) el.scrollTop -= top - c.top + 4;
    else if (c.bottom > b.bottom) el.scrollTop += c.bottom - b.bottom + 4;
  }, [cursor, rows.length]);

  return (
    <div className={className}>
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="eyebrow">Moves</h3>
        <span className="flex items-center gap-1.5 text-[11px] text-fg-3">
          <span className="num">x</span> capture · <span className="num">&gt;</span> shift ·{' '}
          {pushes && (
            <>
              <span className="num">^</span> push ·{' '}
            </>
          )}
          <span className="num">#</span> win · <NodeMark /> node
        </span>
      </div>
      <div ref={box} className="relative max-h-[22rem] overflow-y-auto border-y border-line @4xl:max-h-none @4xl:min-h-0 @4xl:flex-1">
        {records.length === 0 ? (
          waiting ? (
            <div role="status" className="py-1">
              <span className="sr-only">Waiting for the first move</span>
              {[0, 1, 2, 3].map((i) => (
                <div key={i} aria-hidden className="grid grid-cols-[2rem_minmax(0,1fr)_minmax(0,1fr)] items-center gap-1 py-[9px]">
                  <Skeleton className="h-3 w-4" />
                  <Skeleton className={`h-3 ${i % 2 ? 'w-16' : 'w-20'}`} />
                  <Skeleton className={`h-3 ${i % 2 ? 'w-20' : 'w-14'}`} />
                </div>
              ))}
            </div>
          ) : (
            <p className="px-2 py-5 text-center text-xs text-fg-3">No moves shown yet. Press Play or step forward.</p>
          )
        ) : (
          <table className="w-full table-fixed border-collapse text-[12px]">
            <caption className="sr-only">Moves shown so far, numbered by move, Blue then Purple</caption>
            <colgroup>
              <col className="w-8" />
              <col />
              <col />
            </colgroup>
            <thead ref={head} className="sticky top-0 z-[1] bg-elev">
              <tr className="text-[11px] text-fg-3">
                <th scope="col" className="py-1.5 text-left font-medium">
                  <span className="sr-only">Move</span>
                </th>
                <th scope="col" className="px-1.5 py-1.5 text-left font-medium">
                  <span className="inline-flex items-center gap-1.5">
                    <Swatch color={CHART_COLORS.blue} className="h-2 w-2" />
                    Blue
                  </span>
                </th>
                <th scope="col" className="px-1.5 py-1.5 text-left font-medium">
                  <span className="inline-flex items-center gap-1.5">
                    <Swatch color={CHART_COLORS.purple} className="h-2 w-2" />
                    Purple
                  </span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.n}>
                  <th scope="row" className="num py-px text-left align-middle text-[11px] font-normal text-fg-3">
                    {row.n}
                  </th>
                  {row.cells.map((rec, side) => (
                    <td key={side} className="py-px align-middle">
                      {rec ? (
                        <MoveCell rec={rec} active={rec.ply === cursor} winning={rec.ply === winningPly} onSeek={onSeek} />
                      ) : side === 0 ? (
                        // Purple opened: Blue's half of the first row is skipped, as in "1. … e5".
                        <span aria-hidden className="num block px-1.5 text-fg-3">
                          …
                        </span>
                      ) : null}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Readouts                                                            */
/* ------------------------------------------------------------------ */

/** Pieces each side has lost up to the displayed move, in the order they fell, out of the pieces it started with. */
function Captures({ lost, army, className = '' }: { lost: [CapturedInfo[], CapturedInfo[]]; army: [number, number]; className?: string }) {
  return (
    <div className={className}>
      <h3 className="eyebrow mb-2.5">Captured</h3>
      <dl className="grid gap-x-8 gap-y-2 @lg:grid-cols-2">
        {([0, 1] as Player[]).map((p) => (
          <div key={p} className="flex min-h-9 items-center gap-3">
            <dt className="w-[8.25rem] shrink-0 whitespace-nowrap text-xs text-fg-3">
              {PLAYER_NAMES[p]} lost <span className="num pl-0.5 text-fg-2">{lost[p].length}</span>
              <span className="num"> of {army[p]}</span>
            </dt>
            {/* The count already says "0"; the row keeps its height so the readouts below never jump. */}
            <dd className="flex min-w-0 flex-wrap items-end gap-0.5">
              {lost[p].map((c) => (
                <PieceToken key={c.id} type={c.type} owner={c.owner} size="1.75rem" shadow={false} />
              ))}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Session                                                             */
/* ------------------------------------------------------------------ */

const STATUS_DOT: Record<SpectatorStatus, string> = {
  idle: 'bg-fg-3',
  running: 'bg-accent',
  finished: 'bg-good',
  stopped: 'bg-fg-3',
  error: 'bg-bad',
};

const STATUS_ANNOUNCEMENT: Record<SpectatorStatus, string> = {
  idle: '',
  running: 'The AIs are playing.',
  finished: 'Match complete.',
  stopped: 'Worker stopped.',
  error: '',
};

/** Arrow keys inside these are theirs (the scrubber and the evaluation chart handle them). */
const OWN_ARROWS = 'input, textarea, select, svg[tabindex]';

function SpectatorSession() {
  const status = useSpectatorStore((s) => s.status);
  const meta = useSpectatorStore((s) => s.meta);
  const match = useSpectatorStore((s) => s.match);
  const cursor = useSpectatorStore((s) => s.cursor);
  const playing = useSpectatorStore((s) => s.playing);
  const speedMs = useSpectatorStore((s) => s.speedMs);
  const error = useSpectatorStore((s) => s.error);
  const setCursor = useSpectatorStore((s) => s.setCursor);
  const step = useSpectatorStore((s) => s.step);
  const setPlaying = useSpectatorStore((s) => s.setPlaying);
  const setSpeed = useSpectatorStore((s) => s.setSpeed);
  const stop = useSpectatorStore((s) => s.stop);
  const close = useSpectatorStore((s) => s.close);
  const watch = useSpectatorStore((s) => s.watch);
  const config = useLabStore((s) => s.config);

  const records = useMemo(() => match?.records ?? [], [match]);
  const total = records.length;
  const computing = status === 'running';
  const matchId = match?.id ?? null;

  /* ---------------------------- playback ---------------------------- */
  const lastStepAt = useRef(0);
  useEffect(() => {
    if (!playing) return;
    if (cursor >= total) {
      if (!computing) setPlaying(false);
      return; // otherwise wait for the next streamed move
    }
    const wait = Math.max(0, speedMs - (performance.now() - lastStepAt.current));
    const t = setTimeout(() => {
      lastStepAt.current = performance.now();
      useSpectatorStore.getState().setCursor(cursor + 1);
    }, wait);
    return () => clearTimeout(t);
  }, [playing, cursor, total, computing, speedMs, setPlaying]);

  /* ----------------------- position at the cursor -------------------- */
  // Earlier records never change for a given match, so the position depends only
  // on the match id and the cursor (the engine replays the moves).
  const position = useMemo(() => {
    const m = useSpectatorStore.getState().match;
    if (!m) return null;
    const pos = Position.fromSetup(m.position.initialSetup);
    for (let i = 0; i < cursor && i < m.records.length; i++) pos.makeMove(m.records[i].move);
    return pos;
  }, [matchId, cursor]);

  const shown = useMemo(() => records.slice(0, cursor), [records, cursor]);
  const last = cursor > 0 ? (records[cursor - 1] ?? null) : null;
  // A push marks the Ram, the square the enemy was pushed from and the square it landed on.
  const highlight =
    last && last.pieceType !== -1
      ? last.kind === MoveKind.Push
        ? [last.from, last.to, pushDestination(last.from, last.to)].filter((sq) => sq >= 0)
        : last.from === last.to
          ? [last.from]
          : [last.from, last.to]
      : [];
  const shield = position ? getActiveShield(position) : null;
  const owners = position ? objectiveOwners(position) : [];
  const objectives = position ? Array.from(position.objectives) : [];
  const atEnd = cursor >= total && !computing;
  const result = atEnd ? (match?.result ?? null) : null;
  const threats: [boolean, boolean] =
    position && !result ? [findImmediateWin(position, 0) !== NO_MOVE, findImmediateWin(position, 1) !== NO_MOVE] : [false, false];
  const lost = useMemo(() => {
    const out: [CapturedInfo[], CapturedInfo[]] = [[], []];
    for (const r of shown) if (r.captured) out[r.captured.owner].push(r.captured);
    return out;
  }, [shown]);
  const army = useMemo((): [number, number] => {
    const c: [number, number] = [0, 0];
    for (const p of match?.position.initialSetup.pieces ?? []) c[p.owner]++;
    return c;
  }, [match?.position.initialSetup]);
  const rams = match?.rules.rams === true;

  if (!meta) return null;
  const c = meta.config;
  const expected = meta.expected;
  const replayMatches =
    expected && match?.result ? expected.winner === match.result.winner && expected.reason === match.result.reason && expected.plies === total : null;
  const threatened = ([0, 1] as Player[]).filter((p) => threats[p]);
  // The side to move after the last computed half-move (the first player before any move).
  const thinking: Player = total === 0 ? meta.firstPlayer : records[total - 1].player === 0 ? 1 : 0;

  const seek = (ply: number) => {
    setPlaying(false);
    setCursor(ply);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    if ((e.target as Element).closest(OWN_ARROWS)) return;
    if (e.key === 'ArrowLeft') step(-1);
    else if (e.key === 'ArrowRight') step(1);
    else if (e.key === 'Home') seek(0);
    else if (e.key === 'End') seek(total);
    else return;
    e.preventDefault();
  };

  return (
    <section aria-labelledby="lab-spectator-title" className="panel @container animate-fade-in" onKeyDown={onKeyDown}>
      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4 px-5 pb-5 pt-6 sm:px-7">
        <div className="min-w-0 flex-[1_1_20rem]">
          <p className="eyebrow">{meta.kind === 'replay' && expected ? `Replay · match ${expected.index + 1} of the run` : 'Live match'}</p>
          <h2 id="lab-spectator-title" className="display mt-1.5 text-[24px] font-medium leading-tight text-fg">
            <Matchup blue={c.blue} purple={c.purple} />
          </h2>
          <p className="mt-2 text-[13px] leading-relaxed text-fg-2">
            <Facts
              items={[
                `${SIM_BUDGET_LABELS[c.budget]} budget`,
                `${PLAYER_NAMES[meta.firstPlayer]} moves first`,
                <>
                  seed <span className="num">{meta.seed}</span>
                </>,
                <span className={meta.variant.kind === 'experimental' ? 'text-warn' : undefined}>{rulesName(meta.variant)}</span>,
              ]}
            />
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {computing && (
            <Button
              size="sm"
              variant="danger"
              icon={StopIcon}
              onClick={() => {
                stop();
                // This button goes away; keep keyboard focus beside it.
                focusSoon(FOCUS_IDS.spectatorNew);
              }}
              title="Stop the AI worker now; the moves received so far stay viewable"
              className="max-sm:h-9"
            >
              Stop
            </Button>
          )}
          <Button id={FOCUS_IDS.spectatorNew} size="sm" icon={Shuffle} onClick={() => watch(config)} title="Start a new match with the current configuration" className="max-sm:h-9">
            New match
          </Button>
          <Tooltip content="Close the spectator">
            <Button
              size="sm"
              variant="ghost"
              icon={X}
              onClick={() => {
                close();
                focusSoon(FOCUS_IDS.spectatorStart);
              }}
              aria-label="Close the spectator"
              className="max-sm:h-9 max-sm:w-9"
            />
          </Tooltip>
        </div>
      </header>

      <div className="flex items-start gap-2.5 border-y border-line px-5 py-2.5 text-[13px] text-fg-2 sm:px-7">
        {/* Announce state changes only; the move count below changes with every streamed move. */}
        <span className="sr-only" aria-live="polite">
          {STATUS_ANNOUNCEMENT[status]}
        </span>
        <span aria-hidden className={`mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full ${STATUS_DOT[status]}`} />
        {status === 'running' && (
          <span>
            {PLAYER_NAMES[thinking]} AI is choosing a move · <span className="num">{int(total)}</span> half-moves computed so far
          </span>
        )}
        {status === 'finished' && (
          <span>
            Match complete · <span className="num">{int(total)}</span> half-moves computed
          </span>
        )}
        {status === 'stopped' && (
          <span>
            Stopped · <span className="num">{int(total)}</span> half-moves were computed before the worker stopped
          </span>
        )}
        {status === 'error' && (
          <span role="alert" className="text-bad">
            {error}
          </span>
        )}
      </div>

      {/* Two columns on wide sheets; on narrow ones the blocks interleave so the controls sit right under the boards. */}
      <div className="grid gap-y-7 px-5 pb-7 pt-6 sm:px-7 @4xl:grid-cols-[minmax(0,1fr)_20rem] @4xl:gap-x-10">
        <div className="contents @4xl:block @4xl:min-w-0 @4xl:space-y-6">
          <div className="order-1 grid min-w-0 gap-5 @lg:grid-cols-2">
            {position &&
              ([0, 1] as Dimension[]).map((d) => (
                <BoardFigure key={d} position={position} dimension={d} highlight={highlight} zone={shield?.zone ?? []} zoneOwner={shield?.owner ?? 0} />
              ))}
          </div>

          <div className="order-3 min-w-0 space-y-4 border-t border-line pt-5">
            <div className="flex min-h-9 items-center gap-3">
              {last && last.pieceType !== -1 && (
                <span className="shrink-0">
                  <PieceToken type={last.pieceType} owner={last.player} size="2.25rem" shadow={false} />
                </span>
              )}
              <div className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <p className="min-w-0 text-[15px] leading-snug text-fg">
                  {last ? (
                    <>
                      <span className="num pr-1 text-[13px] text-fg-3">{last.ply}.</span> {last.description}
                    </>
                  ) : (
                    'Starting position.'
                  )}
                </p>
                {position && !result && (
                  <p className="flex shrink-0 items-center gap-1.5 text-[13px] text-fg-2">
                    <Swatch color={teamColor(position.turn)} className="h-2 w-2" />
                    {PLAYER_NAMES[position.turn]} to move
                  </p>
                )}
              </div>
            </div>
            <ul aria-label="Objective nodes" className="flex flex-wrap gap-x-6 gap-y-2 text-[13px]">
              {objectives.map((sq, i) => {
                const owner = owners[i];
                return (
                  <li key={sq} className="inline-flex items-center gap-2 text-fg-2">
                    <NodeLabel square={sq} />
                    {owner === 0 || owner === 1 ? (
                      <span className="inline-flex items-center gap-1.5 text-fg">
                        <Swatch color={teamColor(owner)} className="h-2 w-2" />
                        {PLAYER_NAMES[owner]}
                      </span>
                    ) : (
                      <span className="text-fg-3">empty</span>
                    )}
                  </li>
                );
              })}
            </ul>
            {threatened.length > 0 && (
              <p className="border-l-2 border-warn pl-3 text-[13px] text-fg-2">
                {threatened.map((p) => PLAYER_NAMES[p]).join(' and ')}{' '}
                {position && position.nodesToWin < objectives.length
                  ? `can win with the next move by holding ${position.nodesToWin} of the ${objectives.length} nodes.`
                  : 'can take every node with the next move.'}
              </p>
            )}
            <Captures lost={lost} army={army} className="pt-1" />
          </div>

        </div>

        {/* Wide: a column whose move list takes whatever height the boards beside it leave. */}
        <div className="contents @4xl:flex @4xl:min-w-0 @4xl:flex-col @4xl:gap-6 @4xl:border-l @4xl:border-line @4xl:pl-8">
          <Transport
            className="order-2 min-w-0"
            cursor={cursor}
            total={total}
            computing={computing}
            playing={playing}
            speedMs={speedMs}
            onSeek={seek}
            onStep={step}
            onTogglePlay={() => setPlaying(!playing)}
            onSpeed={setSpeed}
          />

          {result && (
            <div role="status" className="order-4 min-w-0 border-y border-line py-4">
              <p className="eyebrow">Result</p>
              <p className="display mt-1.5 text-lg font-medium leading-snug text-fg">{resultSummary(result, match?.rules)}</p>
              <p className="mt-1 text-[13px] text-fg-2">
                {reasonLabel(result.reason, match?.rules)} after <span className="num">{int(total)}</span> half-moves.
              </p>
              {replayMatches !== null && expected && (
                <p className={`mt-2 flex items-start gap-1.5 text-[13px] ${replayMatches ? 'text-good' : 'text-fg-2'}`}>
                  {replayMatches && <Check className="mt-[3px] h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden />}
                  {replayMatches
                    ? `Identical to the recorded result of match ${expected.index + 1}.`
                    : `Differs from the recorded match ${expected.index + 1} (${expected.plies} half-moves, ${reasonLabel(expected.reason, match?.rules).toLowerCase()}).`}
                </p>
              )}
            </div>
          )}

          {/*
            A zero basis (in px: a 0% basis falls back to the content height) and a fixed minimum: the list fills
            the column without making the row any taller than the boards beside it need.
          */}
          <MoveList
            className="order-6 min-w-0 @4xl:flex @4xl:min-h-[16rem] @4xl:flex-[1_1_0px] @4xl:flex-col"
            records={shown}
            cursor={cursor}
            waiting={computing && total === 0}
            pushes={rams}
            winningPly={result && match ? winningPlyOf(match.records, result) : null}
            onSeek={seek}
          />

          <Note className="order-7 mt-0">
            {c.openingPlies > 0 ? (
              <>
                The first <span className="num">{c.openingPlies}</span> half-move{c.openingPlies === 1 ? ' is' : 's are'} randomised
              </>
            ) : (
              'No random opening'
            )}
            ; matches stop as a draw at <span className="num">{int(c.maxPlies)}</span> half-moves.
            {c.firstMover === 'alternate' && ` The first player alternates in these settings; ${PLAYER_NAMES[meta.firstPlayer]} moves first in this match.`}
          </Note>
        </div>
      </div>
    </section>
  );
}
