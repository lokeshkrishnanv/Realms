/**
 * Drives the AI opponent: whenever it is the AI's turn in an ongoing match it
 * asks the AI worker for a move, streams progress into the store and applies
 * the result (after re-validation by the engine inside the store).
 * Stale searches (restart, undo, new game) are cancelled.
 *
 * In a timed game the AI thinks on its own clock: its thinking time is capped
 * by what it has left (aiTimeBudget), and it waits while a restored game's
 * clocks are paused.
 */
import { useEffect, useRef } from 'react';
import { AIClient, SearchCancelledError } from '../ai/aiClient';
import type { AIOverrides } from '../ai/protocol';
import { getAIConfig } from '../engine/ai';
import { aiTimeBudget, timeLeft } from '../engine/clock';
import { useGameStore } from '../store/gameStore';
import type { Player } from '../types/game';

let sharedClient: AIClient | null = null;
/** The single AI client used by the play screen. */
export function getAIClient(): AIClient {
  if (!sharedClient) sharedClient = new AIClient();
  return sharedClient;
}

export function useAIController(): void {
  const matchId = useGameStore((s) => s.match.id);
  const ply = useGameStore((s) => s.match.records.length);
  const over = useGameStore((s) => s.match.result !== null);
  const turn = useGameStore((s) => s.match.position.turn);
  const humanColor = useGameStore((s) => s.humanColor);
  const difficulty = useGameStore((s) => s.difficulty);
  const drawStatus = useGameStore((s) => s.drawOffer.status);
  // A restored timed game waits, clocks paused, until the player continues it.
  const paused = useGameStore((s) => !!s.match.clock && s.match.clock.running === null && !s.match.result);
  const lastMatchId = useRef<string | null>(null);

  // New match -> forget the previous game's transposition table.
  useEffect(() => {
    if (lastMatchId.current !== null && lastMatchId.current !== matchId) getAIClient().reset();
    lastMatchId.current = matchId;
  }, [matchId]);

  // Ask for a move whenever it is the AI's turn.
  useEffect(() => {
    const aiColor = (humanColor ^ 1) as Player;
    if (over || paused || turn !== aiColor) return;
    const client = getAIClient();
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const store = useGameStore.getState();
    const { settings } = store;
    const overrides: AIOverrides = { seed: (Math.random() * 0x7fffffff) | 0 };
    if (difficulty === 'hard') overrides.timeLimitMs = settings.hardThinkMs;
    // On the clock: never more than its share of the time it has left; the pause before the move counts too.
    const clock = store.match.clock;
    let minDelay = settings.aiMoveDelayMs;
    if (clock) {
      const left = timeLeft(clock, aiColor, Date.now());
      const usual = overrides.timeLimitMs ?? getAIConfig(difficulty).timeLimitMs;
      overrides.timeLimitMs = Math.min(usual || Infinity, aiTimeBudget(left));
      minDelay = Math.min(minDelay, Math.floor(left / 60));
    }
    const started = performance.now();
    store.aiStarted();
    client
      .search(store.match.position, difficulty, overrides, (p) => {
        if (!cancelled) useGameStore.getState().aiProgress(p);
      })
      .then((result) => {
        if (cancelled) return;
        const wait = Math.max(0, Math.min(minDelay, useGameStore.getState().settings.aiMoveDelayMs) - (performance.now() - started));
        timer = setTimeout(() => {
          if (!cancelled) useGameStore.getState().applyAIMove(matchId, ply, result);
        }, wait);
      })
      .catch((err: unknown) => {
        if (cancelled || err instanceof SearchCancelledError) return;
        useGameStore.getState().aiFailed(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      client.cancel();
    };
  }, [matchId, ply, over, paused, turn, humanColor, difficulty]);

  // Answer draw offers.
  useEffect(() => {
    if (drawStatus !== 'pending') return;
    const store = useGameStore.getState();
    let cancelled = false;
    getAIClient()
      .drawOffer(store.match.position, (store.humanColor ^ 1) as Player, store.difficulty)
      .then((decision) => {
        if (!cancelled) useGameStore.getState().resolveDrawOffer(decision);
      })
      .catch(() => {
        if (!cancelled) {
          useGameStore.getState().resolveDrawOffer({ accept: false, score: 0, reason: 'The AI could not evaluate the offer.' });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [drawStatus]);
}
