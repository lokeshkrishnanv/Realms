/**
 * Number / time formatting shared by the Test Lab components.
 */
import { isWinScore, pliesToResult } from '../engine/ai';
import { PLAYER_NAMES, RESULT_REASON_LABELS, type Player, type ResultReason, type RulesConfig } from '../types/game';

export function pct(x: number, digits = 1): string {
  if (!Number.isFinite(x)) return '–';
  return `${(x * 100).toFixed(digits)}%`;
}

export function int(n: number): string {
  if (!Number.isFinite(n)) return '–';
  return Math.round(n).toLocaleString('en-US');
}

export function num(n: number, digits = 1): string {
  if (!Number.isFinite(n)) return '–';
  return n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** 950 -> "950", 12_900 -> "12.9K", 1_200_000 -> "1.2M". */
export function compact(n: number): string {
  const a = Math.abs(n);
  if (a >= 1_000_000) return `${(n / 1_000_000).toFixed(a >= 10_000_000 ? 0 : 1)}M`;
  if (a >= 10_000) return `${(n / 1000).toFixed(a >= 100_000 ? 0 : 1)}K`;
  return int(n);
}

/** 83_000 -> "1m 23s". */
export function duration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '–';
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (m < 60) return `${m}m ${String(r).padStart(2, '0')}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${String(m % 60).padStart(2, '0')}m`;
}

/** Compute time: milliseconds below a second ("180 ms"), otherwise as duration(). */
export function computeTime(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '–';
  return ms < 1000 ? `${Math.max(1, Math.round(ms))} ms` : duration(ms);
}

export function dateTime(ts: number): string {
  return new Date(ts).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** "20261210-1403" - safe in file names. */
export function fileStamp(ts: number): string {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

export function winnerName(winner: Player | null): string {
  return winner === null ? 'Draw' : PLAYER_NAMES[winner];
}

/** AI evaluation (Blue's perspective) as text: "+135", "−40", "Blue forces a win in 5 half-moves". */
export function formatEval(score: number | null | undefined): string {
  if (score === null || score === undefined || !Number.isFinite(score)) return '–';
  const forced = (side: string) => {
    const n = pliesToResult(score);
    return `${side} forces a win in ${n} half-move${n === 1 ? '' : 's'}`;
  };
  if (isWinScore(score)) return forced('Blue');
  if (isWinScore(-score)) return forced('Purple');
  const r = Math.round(score);
  // A true minus sign, the same width as the plus in tabular figures.
  return r > 0 ? `+${r}` : r < 0 ? `−${-r}` : '0';
}

/**
 * Display typography for sentences written by the engine (balance findings,
 * ruleset descriptions): a spaced hyphen becomes an en dash and "+/-" a
 * plus-minus sign, matching the interface's own text. Wording is unchanged.
 */
export function typeset(text: string): string {
  return text.replace(/\+\/-/g, '±').replace(/ - /g, ' – ');
}

/** 95% margin of error of a proportion near 50% for a sample of `n`. */
export function marginOfError(n: number): number {
  return n > 0 ? 1.96 * Math.sqrt(0.25 / n) : 1;
}

/**
 * A result reason in words. The 100 half-move draw says what resets its
 * counter when the rules make that only a capture (Standard), as the game's
 * own result sentence does.
 */
export function reasonLabel(reason: string, rules?: Partial<RulesConfig>): string {
  if (reason === 'no-progress' && rules?.progressRule === 'capture') return '100 half-moves without a capture';
  return RESULT_REASON_LABELS[reason as ResultReason] ?? reason;
}
