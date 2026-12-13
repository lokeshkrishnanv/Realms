/**
 * Small hooks shared by the Game Analysis components.
 */
import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import type { MatchState } from '../../engine/game';
import { useGameStore, type CompletedGame } from '../../store/gameStore';
import type { Difficulty, Player } from '../../types/game';
import { shortError } from './format';
import { SavedGameError, readSavedGame } from './savedGames';

/**
 * Measure an element's width (charts are drawn in pixel space so text and
 * markers never stretch). Uses a React 19 ref callback with cleanup.
 */
export function useElementWidth<T extends HTMLElement>(): [(el: T | null) => (() => void) | undefined, number] {
  const [width, setWidth] = useState(0);
  const ref = useCallback((el: T | null) => {
    if (!el) return undefined;
    const apply = (w: number) => {
      const next = Math.max(0, Math.floor(w));
      setWidth((prev) => (prev === next ? prev : next));
    };
    apply(el.getBoundingClientRect().width);
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) apply(entry.contentRect.width);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

/** A document-unique id that is safe inside `url(#...)` references. */
export function useSvgId(prefix = 'ga'): string {
  return `${prefix}-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
}

/**
 * Wall-clock time that ticks every `intervalMs` while `active` (refreshed
 * immediately on activation). Ticks are aligned to wall-clock boundaries, so
 * several live clocks on the page (game list, headline, stat tiles) always
 * change together instead of drifting up to a second apart.
 */
export function useLiveNow(active: boolean, intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    let timer = 0;
    const tick = () => {
      const t = Date.now();
      setNow(t);
      timer = window.setTimeout(tick, intervalMs - (t % intervalMs) + 5);
    };
    tick();
    return () => window.clearTimeout(timer);
  }, [active, intervalMs]);
  return now;
}

/**
 * The saved human-vs-AI games, minus entries too broken to even list (history
 * is read from localStorage without validation, so an entry may be null or
 * lack an id) and repeats of an id already listed (the store never saves two
 * games with one id, so a repeat is damage; the first copy is the one that can
 * be selected). Everything that renders history goes through this.
 */
export function useSavedGames(): CompletedGame[] {
  const completedGames = useGameStore((s) => s.completedGames);
  return useMemo(() => {
    if (!Array.isArray(completedGames)) return [];
    const seen = new Set<unknown>();
    return completedGames.filter((g): g is CompletedGame => {
      if (typeof g !== 'object' || g === null) return false;
      const id: unknown = g.id;
      if ((typeof id !== 'string' && typeof id !== 'number') || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  }, [completedGames]);
}

/** Why a saved game cannot be analysed: a sentence for the player, and the technical detail when there is one. */
export interface GameProblem {
  reason: string;
  detail: string | null;
}

/** The game shown on the Analysis page, resolved from the store's selection. */
export interface AnalysedGame {
  /** Stable identity: changes whenever a different game is analysed. */
  key: string;
  /** True for the store's live match (null selection). */
  isCurrent: boolean;
  /** The history entry, when a finished game is selected. */
  completed: CompletedGame | null;
  /** Rebuilt match (null when a saved game could not be replayed). */
  match: MatchState | null;
  problem: GameProblem | null;
  humanColor: Player;
  difficulty: Difficulty;
  undoUsed: boolean;
}

/**
 * Resolve `analysisGameId` to a MatchState. Finished games are rebuilt by the
 * engine (`readSavedGame`: every move replayed and re-validated, every record
 * regenerated). An unknown id (e.g. trimmed history) falls back to the current game.
 */
export function useAnalysedGame(): AnalysedGame {
  const completedGames = useSavedGames();
  const analysisGameId = useGameStore((s) => s.analysisGameId);
  const current = useGameStore((s) => s.match);
  const humanColor = useGameStore((s) => s.humanColor);
  const difficulty = useGameStore((s) => s.difficulty);
  const undoUsed = useGameStore((s) => s.undoUsed);

  const completed = useMemo(
    () => (analysisGameId === null ? null : (completedGames.find((g) => g.id === analysisGameId) ?? null)),
    [analysisGameId, completedGames],
  );

  const replay = useMemo((): { match: MatchState | null; problem: GameProblem | null } => {
    if (!completed) return { match: null, problem: null };
    try {
      return { match: readSavedGame(completed), problem: null };
    } catch (err) {
      return {
        match: null,
        problem:
          err instanceof SavedGameError
            ? { reason: err.message, detail: err.detail }
            : { reason: 'Its saved data is damaged.', detail: shortError(err) },
      };
    }
  }, [completed]);

  if (completed) {
    return {
      key: `game:${completed.id}`,
      isCurrent: false,
      completed,
      match: replay.match,
      problem: replay.problem,
      // readSavedGame has checked the side; only a game that could not be rebuilt can hold anything else here.
      humanColor: completed.humanColor === 1 ? 1 : 0,
      difficulty: completed.difficulty,
      undoUsed: completed.undoUsed === true,
    };
  }
  return {
    key: `current:${current.id}`,
    isCurrent: true,
    completed: null,
    match: current,
    problem: null,
    humanColor,
    difficulty,
    undoUsed,
  };
}
