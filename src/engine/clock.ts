/**
 * Game clocks: each player has their own countdown, which runs only on their
 * turn. Every function is pure and takes the current time (`now`, ms since the
 * epoch): time is always measured as the difference between two instants,
 * never counted in ticks, so a slow screen or a throttled background tab can
 * delay what the player sees but never changes how much time was used.
 *
 * A clock is plain data (JSON-safe), kept in MatchState and saved with it.
 */
import type { Player } from '../types/game';

export interface TimeControl {
  /** Starting time for EACH player, in milliseconds (both players get the same). */
  initialMs: number;
}

export interface ClockState {
  initialMs: number;
  /** Each player's time left: for the running player, as of `since`. */
  remaining: [number, number];
  /** Whose clock is running; null when stopped (game over) or paused (a restored game). */
  running: Player | null;
  /** When the running clock was last started (ms since the epoch). */
  since: number;
}

/** The preset time controls: 1, 3, 5 and 10 minutes for each player. */
export const TIME_PRESETS: readonly TimeControl[] = [1, 3, 5, 10].map((m) => ({ initialMs: m * 60_000 }));
/** The shortest and longest custom time for each player. */
export const MIN_TIME_MS = 15_000;
export const MAX_TIME_MS = 180 * 60_000;
/** Taken from a player's clock each time a planned move plays itself. */
export const PREMOVE_PENALTY_MS = 100;

/** A new clock: both players get the starting time, and the first player's clock starts at once. */
export function createClock(tc: TimeControl, first: Player, now: number): ClockState {
  return { initialMs: tc.initialMs, remaining: [tc.initialMs, tc.initialMs], running: first, since: now };
}

/** `player`'s time left at `now` (never negative). */
export function timeLeft(clock: ClockState, player: Player, now: number): number {
  const used = clock.running === player ? Math.max(0, now - clock.since) : 0;
  return Math.max(0, clock.remaining[player] - used);
}

/** The same clock with the running player's elapsed time charged up to `now`. */
export function settle(clock: ClockState, now: number): ClockState {
  if (clock.running === null) return clock;
  const remaining: [number, number] = [clock.remaining[0], clock.remaining[1]];
  remaining[clock.running] = timeLeft(clock, clock.running, now);
  return { ...clock, remaining, since: now };
}

/** Stop the running clock and start `to`'s (after a move). Never runs both. */
export function handOver(clock: ClockState, to: Player, now: number): ClockState {
  return { ...settle(clock, now), running: to, since: now };
}

/** Stop the clocks for good (the game is over) or for a while (a pause). */
export function stopClock(clock: ClockState, now: number): ClockState {
  return { ...settle(clock, now), running: null, since: now };
}

/** Start `player`'s clock again after a pause (a restored game the player continues). */
export function resumeClock(clock: ClockState, player: Player, now: number): ClockState {
  return clock.running === null ? { ...clock, running: player, since: now } : clock;
}

/** Take `ms` from `player`'s time (never below zero); the running clock keeps running. */
export function penalize(clock: ClockState, player: Player, ms: number, now: number): ClockState {
  const settled = settle(clock, now);
  const remaining: [number, number] = [settled.remaining[0], settled.remaining[1]];
  remaining[player] = Math.max(0, remaining[player] - Math.max(0, ms));
  return { ...settled, remaining };
}

/** The player whose time has run out at `now`, or null. */
export function flagged(clock: ClockState, now: number): Player | null {
  if (clock.running !== null && timeLeft(clock, clock.running, now) <= 0) return clock.running;
  if (clock.remaining[0] <= 0) return 0;
  if (clock.remaining[1] <= 0) return 1;
  return null;
}

/** Below this much time left a clock shows the low-time warning. */
export function lowTimeThreshold(initialMs: number): number {
  return Math.min(20_000, initialMs / 4);
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/**
 * A clock reading: minutes and seconds from one minute up ("3:00", "1:05:00"
 * from an hour), seconds and tenths below it ("42.3", "07.4").
 */
export function formatClock(ms: number): string {
  const t = Math.max(0, ms);
  if (t >= 60_000) {
    const s = Math.floor(t / 1000);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    return h > 0 ? `${h}:${pad2(m)}:${pad2(s % 60)}` : `${m}:${pad2(s % 60)}`;
  }
  const tenths = Math.floor(t / 100);
  return `${pad2(Math.floor(tenths / 10))}.${tenths % 10}`;
}

/** A time control in words: "3 min", "2 min 30 s", "45 s". */
export function describeTimeControl(tc: TimeControl): string {
  const s = Math.round(tc.initialMs / 1000);
  const m = Math.floor(s / 60);
  const rest = s % 60;
  if (m === 0) return `${rest} s`;
  return rest === 0 ? `${m} min` : `${m} min ${rest} s`;
}

/** Read a custom time (minutes and seconds as typed) into a time control, explaining any problem. */
export function parseCustomTime(minutes: string, seconds: string): { ok: true; tc: TimeControl } | { ok: false; reason: string } {
  const read = (text: string) => (text.trim() === '' ? 0 : Number(text.trim()));
  const m = read(minutes);
  const s = read(seconds);
  if (!Number.isInteger(m) || !Number.isInteger(s)) return { ok: false, reason: 'Use whole minutes and seconds.' };
  if (m < 0 || s < 0) return { ok: false, reason: 'Times cannot be negative.' };
  if (s > 59) return { ok: false, reason: 'Seconds go from 0 to 59.' };
  const ms = (m * 60 + s) * 1000;
  if (ms === 0) return { ok: false, reason: 'Give each player some time.' };
  if (ms < MIN_TIME_MS) return { ok: false, reason: `The shortest game is ${MIN_TIME_MS / 1000} seconds each.` };
  if (ms > MAX_TIME_MS) return { ok: false, reason: `The longest game is ${MAX_TIME_MS / 3_600_000} hours each.` };
  return { ok: true, tc: { initialMs: ms } };
}

/** A time control read from saved data, or null when it is missing or out of range. */
export function sanitizeTimeControl(raw: unknown): TimeControl | null {
  const ms = raw && typeof raw === 'object' ? (raw as { initialMs?: unknown }).initialMs : undefined;
  return typeof ms === 'number' && Number.isInteger(ms) && ms >= MIN_TIME_MS && ms <= MAX_TIME_MS ? { initialMs: ms } : null;
}

/** A saved clock read back (paused), or null when the data is not a usable clock. */
export function sanitizeClock(raw: unknown, now: number): ClockState | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Partial<ClockState>;
  const ok = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
  if (!ok(c.initialMs) || !Array.isArray(c.remaining) || !ok(c.remaining[0]) || !ok(c.remaining[1])) return null;
  const remaining: [number, number] = [Math.min(c.remaining[0], c.initialMs), Math.min(c.remaining[1], c.initialMs)];
  return { initialMs: c.initialMs, remaining, running: null, since: now };
}

/**
 * How long the AI may think with `left` on its clock: a thirtieth of it (games
 * run long), never less than 40 ms. Its usual budget applies when that is shorter.
 */
export function aiTimeBudget(left: number): number {
  return Math.max(40, Math.floor(left / 30));
}
