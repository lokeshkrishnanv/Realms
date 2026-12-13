/**
 * Test Lab persistence. Lab data lives under its own localStorage keys and is
 * never mixed with the human game history ('realms.humanGames.v1').
 *
 * Only run SUMMARIES (configuration + aggregate) are stored - full per-match
 * results stay in memory for the current run.
 */
import { defaultRulesetId } from '../engine/variants';
import { PIECE_TYPES } from '../types/game';
import { sanitizeConfig } from './config';
import type { LabConfig, LabRunRecord } from './types';

export const LAB_RUNS_KEY = 'realms.labRuns.v1';
export const LAB_CONFIG_KEY = 'realms.labConfig.v2';
/**
 * Settings saved before the Standard rules. Same shape, but back then Balanced
 * was the ruleset every new game and run used by default.
 */
export const LEGACY_LAB_CONFIG_KEY = 'realms.labConfig.v1';
const LEGACY_DEFAULT_VARIANT = 'balanced';
export const MAX_SAVED_RUNS = 10;

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function isRecord(v: unknown): v is LabRunRecord {
  if (!v || typeof v !== 'object') return false;
  const r = v as Partial<LabRunRecord>;
  return (
    r.version === 1 &&
    typeof r.id === 'string' &&
    typeof r.startedAt === 'number' &&
    !!r.config &&
    !!r.aggregate &&
    typeof r.aggregate.matches === 'number' &&
    Array.isArray(r.aggregate.wins) &&
    Array.isArray(r.findings) &&
    !!r.extras &&
    Array.isArray(r.extras.objectives) &&
    !!r.extras.lengths &&
    Array.isArray(r.extras.lengths.bins)
  );
}

/** One number per piece type: a short (or missing) array from an older save is padded with zeros. */
function perType(v: unknown): number[] {
  const a = Array.isArray(v) ? v : [];
  return PIECE_TYPES.map((t) => (typeof a[t] === 'number' && Number.isFinite(a[t]) ? (a[t] as number) : 0));
}

/**
 * Runs saved before the Ram have six entries in the per-piece-type arrays;
 * every array the report reads is brought to one entry per current type.
 */
export function normalizeRecord(r: LabRunRecord): LabRunRecord {
  const a = r.aggregate;
  const lost = Array.isArray(a.lostByType) ? a.lostByType : [];
  return {
    ...r,
    config: sanitizeConfig(r.config, { keepRetired: true }),
    aggregate: {
      ...a,
      capturedByType: perType(a.capturedByType),
      lostByType: [perType(lost[0]), perType(lost[1])],
      pieceMoveShare: perType(a.pieceMoveShare),
    },
  };
}

export function loadRunHistory(): LabRunRecord[] {
  const s = storage();
  if (!s) return [];
  try {
    const raw = s.getItem(LAB_RUNS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isRecord).map(normalizeRecord).slice(0, MAX_SAVED_RUNS);
  } catch {
    return [];
  }
}

/**
 * Persist the run history. If the browser refuses (quota), older runs are
 * dropped until it fits. Returns the list that was actually stored.
 */
export function saveRunHistory(runs: LabRunRecord[]): { stored: LabRunRecord[]; ok: boolean } {
  const s = storage();
  let list = runs.slice(0, MAX_SAVED_RUNS);
  if (!s) return { stored: list, ok: false };
  while (true) {
    try {
      if (list.length === 0) s.removeItem(LAB_RUNS_KEY);
      else s.setItem(LAB_RUNS_KEY, JSON.stringify(list));
      return { stored: list, ok: true };
    } catch {
      if (list.length <= 1) return { stored: list, ok: false };
      list = list.slice(0, list.length - 1);
    }
  }
}

/**
 * Settings saved before the Standard rules move to the current key. Every
 * setting is kept, except that the old default ruleset (Balanced, now an
 * experiment) follows the default to the ruleset new games use; a ruleset the
 * tester picked themselves stays picked.
 */
function migrateLegacyConfig(s: Storage): LabConfig | null {
  const raw = s.getItem(LEGACY_LAB_CONFIG_KEY);
  if (raw === null) return null;
  const parsed: unknown = JSON.parse(raw);
  const old = parsed && typeof parsed === 'object' ? (parsed as Partial<LabConfig>) : {};
  const config = sanitizeConfig(old.variantId === LEGACY_DEFAULT_VARIANT ? { ...old, variantId: defaultRulesetId() } : old);
  try {
    s.setItem(LAB_CONFIG_KEY, JSON.stringify(config));
    s.removeItem(LEGACY_LAB_CONFIG_KEY);
  } catch {
    /* best effort: the migrated settings are used for this visit either way */
  }
  return config;
}

export function loadLabConfig(): LabConfig | null {
  const s = storage();
  if (!s) return null;
  try {
    const raw = s.getItem(LAB_CONFIG_KEY);
    if (raw !== null) return sanitizeConfig(JSON.parse(raw) as Partial<LabConfig>);
    return migrateLegacyConfig(s);
  } catch {
    return null;
  }
}

export function saveLabConfig(config: LabConfig): void {
  const s = storage();
  if (!s) return;
  try {
    s.setItem(LAB_CONFIG_KEY, JSON.stringify(config));
  } catch {
    /* best effort */
  }
}
