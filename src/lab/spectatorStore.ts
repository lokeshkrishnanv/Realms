/**
 * Spectator mode: one AI-versus-AI match played move by move in a dedicated
 * simulation worker. The worker streams every encoded move; the main thread
 * re-applies it through the engine's match layer (playMove validates it), and
 * the viewer replays the moves at the chosen speed.
 *
 * Replays of batch matches use the exact job of the batch run (same seed,
 * configs and rules), so the AIs play the identical game again.
 */
import { create } from 'zustand';
import { adjudicate, createMatch, playMove, type MatchState } from '../engine/game';
import type { SimMatchSummary } from '../engine/simulation';
import type { Player, ResultReason } from '../types/game';
import { buildJob, firstPlayerFor, newId, randomSeed } from './config';
import type { SimJob, SimWorkerRequest, SimWorkerResponse } from './protocol';
import type { LabConfig } from './types';
import { describeVariant, type VariantDisplay } from './variantInfo';
import { createSimWorker, workersSupported } from './workerFactory';

export type SpectatorStatus = 'idle' | 'running' | 'finished' | 'stopped' | 'error';

export const SPEED_OPTIONS_MS = [250, 500, 1000, 2000] as const;

export interface SpectatorMeta {
  kind: 'live' | 'replay';
  config: LabConfig;
  seed: number;
  firstPlayer: Player;
  /** The ruleset the match is played under. */
  variant: VariantDisplay;
  /** For replays: what the batch run recorded for this match. */
  expected: { index: number; winner: Player | null; reason: ResultReason; plies: number } | null;
}

export interface SpectatorState {
  status: SpectatorStatus;
  sessionId: string | null;
  meta: SpectatorMeta | null;
  /** Every move received so far (built incrementally with playMove). */
  match: MatchState | null;
  /** Worker summary once the match is over. */
  summary: SimMatchSummary | null;
  /** Half-moves currently displayed. */
  cursor: number;
  playing: boolean;
  speedMs: number;
  error: string | null;

  /** Start a fresh match with the lab settings (random seed unless the seed is fixed). */
  watch(config: LabConfig): void;
  /** Replay match `summary.index` of a batch run with configuration `config`. */
  replay(config: LabConfig, summary: SimMatchSummary): void;
  /** Stop the worker (moves already received stay viewable). */
  stop(): void;
  /** Leave spectator mode. */
  close(): void;
  setCursor(ply: number): void;
  step(delta: number): void;
  setPlaying(playing: boolean): void;
  setSpeed(ms: number): void;
}

let worker: Worker | null = null;
let pendingMoves: Extract<SimWorkerResponse, { type: 'move' }>[] = [];
let moveTimer: ReturnType<typeof setTimeout> | null = null;

function killWorker(): void {
  worker?.terminate();
  worker = null;
  if (moveTimer !== null) {
    clearTimeout(moveTimer);
    moveTimer = null;
  }
}

/** Apply buffered moves through the engine (each one is validated by playMove). */
function flushMoves(): void {
  if (moveTimer !== null) {
    clearTimeout(moveTimer);
    moveTimer = null;
  }
  const s = useSpectatorStore.getState();
  if (!s.match || pendingMoves.length === 0) {
    pendingMoves = [];
    return;
  }
  let m = s.match;
  try {
    for (const pm of pendingMoves) {
      if (m.result) break;
      if (pm.ply !== m.records.length + 1) continue;
      m = playMove(m, pm.move, {
        now: pm.ply,
        evaluation: pm.evaluation ?? undefined,
        searchDepth: pm.depth ?? undefined,
      });
    }
  } catch (err) {
    pendingMoves = [];
    killWorker();
    useSpectatorStore.setState({
      match: m,
      status: 'error',
      playing: false,
      error: `The engine rejected a streamed move: ${err instanceof Error ? err.message : String(err)}`,
    });
    return;
  }
  pendingMoves = [];
  if (m !== s.match) useSpectatorStore.setState({ match: m });
}

function handleMessage(sessionId: string, msg: SimWorkerResponse): void {
  if (useSpectatorStore.getState().sessionId !== sessionId) return;
  switch (msg.type) {
    case 'move':
      pendingMoves.push(msg);
      if (moveTimer === null) moveTimer = setTimeout(flushMoves, 80);
      break;
    case 'spectate-end': {
      flushMoves();
      const s = useSpectatorStore.getState();
      if (s.status === 'error') return;
      let m = s.match;
      if (m && !m.result && msg.summary.reason === 'move-cap') {
        m = adjudicate(m, { winner: null, reason: 'move-cap' }, m.records.length);
      }
      killWorker();
      useSpectatorStore.setState({ match: m, summary: msg.summary, status: 'finished' });
      break;
    }
    case 'error':
      flushMoves();
      killWorker();
      useSpectatorStore.setState({ status: 'error', playing: false, error: msg.message });
      break;
    case 'result':
      break;
  }
}

export const useSpectatorStore = create<SpectatorState>()((set, get) => {
  const launch = (job: SimJob, meta: SpectatorMeta): void => {
    killWorker();
    pendingMoves = [];
    let match: MatchState;
    try {
      match = createMatch({ rules: job.rules, now: 0 });
    } catch (err) {
      set({ status: 'error', error: err instanceof Error ? err.message : String(err), match: null, meta, playing: false });
      return;
    }
    set({
      status: 'running',
      sessionId: job.runId,
      meta,
      match,
      summary: null,
      cursor: 0,
      playing: true,
      error: null,
    });
    if (!workersSupported()) {
      set({ status: 'error', playing: false, error: 'This browser does not support Web Workers.' });
      return;
    }
    let w: Worker;
    try {
      w = createSimWorker();
    } catch (err) {
      set({ status: 'error', playing: false, error: `Could not start the spectator worker: ${String(err)}` });
      return;
    }
    worker = w;
    const sessionId = job.runId;
    w.onmessage = (e: MessageEvent<SimWorkerResponse>) => handleMessage(sessionId, e.data);
    w.onerror = (e: ErrorEvent) => {
      e.preventDefault();
      if (get().sessionId !== sessionId) return;
      flushMoves();
      killWorker();
      set({ status: 'error', playing: false, error: e.message || 'The spectator worker crashed.' });
    };
    const req: SimWorkerRequest = { type: 'spectate', job };
    w.postMessage(req);
  };

  return {
    status: 'idle',
    sessionId: null,
    meta: null,
    match: null,
    summary: null,
    cursor: 0,
    playing: false,
    speedMs: 500,
    error: null,

    watch: (config) => {
      const seed = config.seedMode === 'fixed' ? config.seed : randomSeed();
      const firstPlayer: Player = config.firstMover === 'alternate' ? ((seed % 2) as Player) : firstPlayerFor(config.firstMover, 0);
      const job = buildJob(config, newId('watch'), 0, { seed, firstPlayer });
      launch(job, {
        kind: 'live',
        config,
        seed,
        firstPlayer,
        variant: describeVariant(config.variantId),
        expected: null,
      });
    },

    replay: (config, summary) => {
      const job = buildJob(config, newId('replay'), summary.index);
      launch(job, {
        kind: 'replay',
        config,
        seed: job.seed,
        firstPlayer: job.rules.firstPlayer ?? 0,
        variant: describeVariant(config.variantId),
        expected: { index: summary.index, winner: summary.winner, reason: summary.reason, plies: summary.plies },
      });
    },

    stop: () => {
      if (get().status !== 'running') return;
      flushMoves();
      killWorker();
      set({ status: 'stopped' });
    },

    close: () => {
      killWorker();
      pendingMoves = [];
      set({ status: 'idle', sessionId: null, meta: null, match: null, summary: null, cursor: 0, playing: false, error: null });
    },

    setCursor: (ply) => {
      const total = get().match?.records.length ?? 0;
      set({ cursor: Math.max(0, Math.min(total, Math.round(ply))) });
    },

    step: (delta) => {
      const s = get();
      const total = s.match?.records.length ?? 0;
      set({ cursor: Math.max(0, Math.min(total, s.cursor + delta)), playing: false });
    },

    setPlaying: (playing) => {
      const s = get();
      const total = s.match?.records.length ?? 0;
      if (playing && s.status !== 'running' && s.cursor >= total) {
        set({ playing: true, cursor: 0 });
        return;
      }
      set({ playing });
    },

    setSpeed: (speedMs) => set({ speedMs }),
  };
});
