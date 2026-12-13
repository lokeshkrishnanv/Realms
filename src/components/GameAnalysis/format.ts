/**
 * Display formatting for the Analysis page. Pure functions - no game rules.
 */
import { DIFFICULTY_LABELS, PLAYER_NAMES, type Difficulty, type GameResult, type Player } from '../../types/game';

/** First sentence of an error message, capped - raw engine / React messages can run to several lines. */
export function shortError(error: unknown): string {
  const text = (error instanceof Error ? error.message : String(error)).trim() || 'unknown error';
  const first = text.split(/(?<=\.)\s/)[0].replace(/\.$/, '');
  return first.length > 140 ? `${first.slice(0, 137)}...` : first;
}

/** "Medium AI"; just "AI" when a saved game's difficulty is unreadable (history is stored unvalidated). */
export function aiLabel(difficulty: unknown): string {
  return typeof difficulty === 'string' && Object.hasOwn(DIFFICULTY_LABELS, difficulty)
    ? `${DIFFICULTY_LABELS[difficulty as Difficulty]} AI`
    : 'AI';
}

/** Clock-style duration: "4:07" or "1:02:09" ("-:--" when the input is not a number). */
export function formatClock(ms: number): string {
  if (!Number.isFinite(ms)) return '-:--';
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const ss = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** Compact think time: "0.4s", "8.2s", "42s", "3:05". */
export function formatThink(ms: number): string {
  if (!Number.isFinite(ms)) return '-';
  const s = Math.max(0, ms) / 1000;
  if (s < 10) return `${s.toFixed(1)}s`;
  if (s < 60) return `${Math.round(s)}s`;
  return formatClock(ms);
}

/** Share of a whole as a rounded percentage ("<1%" / ">99%" at the extremes). */
export function formatPercent(part: number, whole: number): string {
  if (!(whole > 0) || part <= 0) return '0%';
  const f = part / whole;
  if (f >= 1) return '100%';
  if (f < 0.005) return '<1%';
  if (f > 0.995) return '>99%';
  return `${Math.round(f * 100)}%`;
}

const SHORT_DATE = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});
const LONG_DATE = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** A Date for a timestamp, or null when it is not a representable date (NaN, Infinity, beyond +/-8.64e15, non-numbers). */
export function validDate(ts: unknown): Date | null {
  if (typeof ts !== 'number' || !Number.isFinite(ts)) return null;
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Saved data comes from localStorage: never let a bad timestamp throw.
 * Intl throws a RangeError for any invalid Date - including finite values
 * outside the Date range such as 1e20 - and the game list formats every saved
 * date, so one bad entry would otherwise take the whole list down.
 */
function safeFormat(fmt: Intl.DateTimeFormat, ts: number): string {
  const d = validDate(ts);
  if (!d) return 'Unknown date';
  try {
    return fmt.format(d);
  } catch {
    return 'Unknown date';
  }
}
export function formatShortDate(ts: number): string {
  return safeFormat(SHORT_DATE, ts);
}
export function formatLongDate(ts: number): string {
  return safeFormat(LONG_DATE, ts);
}

export function plural(n: number, word: string, many = `${word}s`): string {
  return `${n} ${n === 1 ? word : many}`;
}

/* ------------------------------------------------------------------ */
/* Moves                                                               */
/* ------------------------------------------------------------------ */

/** Full-move number of a 1-based ply. */
export function moveNumber(ply: number): number {
  return Math.floor((ply - 1) / 2) + 1;
}

/** "12." for the first mover's half-move, "12..." for the reply. */
export function moveLabel(ply: number, player: Player, firstPlayer: Player): string {
  return `${moveNumber(ply)}${player === firstPlayer ? '.' : '…'}`;
}

/* ------------------------------------------------------------------ */
/* Results from the human's point of view                              */
/* ------------------------------------------------------------------ */

/** 'unknown' marks a saved game whose result or side could not be read. */
export type Outcome = 'win' | 'loss' | 'draw' | 'ongoing' | 'unknown';

export function outcomeOf(result: GameResult | null, human: Player): Outcome {
  if (!result) return 'ongoing';
  if (result.winner === null) return 'draw';
  return result.winner === human ? 'win' : 'loss';
}

export const OUTCOME_WORD: Record<Outcome, string> = {
  win: 'Win',
  loss: 'Loss',
  draw: 'Draw',
  ongoing: 'In progress',
  unknown: 'Unknown result',
};

/** "Blue (you)" / "Purple (AI)". */
export function sideLabel(player: Player, human: Player): string {
  return `${PLAYER_NAMES[player]} (${player === human ? 'you' : 'AI'})`;
}
