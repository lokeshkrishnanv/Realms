/**
 * Global UI/game store (Zustand).
 *
 * The store never decides legality itself: every action goes through the
 * engine's match layer (tryAction / playMove), which validates it against the
 * engine's move generator.
 */
import { create } from 'zustand';
import type { DrawDecision, SearchProgress, SearchResult } from '../engine/ai';
import { WIN_THRESHOLD } from '../engine/ai';
import {
  TimeUpError,
  agreeDraw,
  claimTimeout,
  createMatch,
  deserializeMatch,
  playMove,
  resign as resignMatch,
  serializeMatch,
  tryAction,
  undoMoves,
  type MatchState,
  type SerializedMatch,
} from '../engine/game';
import { resumeClock, sanitizeTimeControl, timeLeft, type TimeControl } from '../engine/clock';
import { executePremove, planPremove, planningPosition, type Premove } from '../engine/premove';
import type { ActionRequest } from '../engine/validation';
import type { Position } from '../engine/gameState';
import { checkShieldActivation, wardenSquares } from '../engine/abilities';
import { canRecruit } from '../engine/moveGeneration';
import { squareLabel } from '../engine/board';
import { getLegalMoves } from '../engine/moveGeneration';
import { describeMove } from '../engine/notation';
import { defaultRulesetId, getVariant, identifyRuleset, playableRulesets } from '../engine/variants';
import { canStillWin } from '../engine/victory';
import { gateShiftFor, legalPushes, pushRequestTarget, pushingRams, reserveTypes, rulesHaveRams, shiftPlanFor } from './powers';
import {
  DIFFICULTY_LABELS,
  MoveKind,
  PIECE_NAMES,
  PLAYER_NAMES,
  PieceType,
  type Difficulty,
  type GameResult,
  type Move,
  type Player,
  type RulesConfig,
  type Square,
} from '../types/game';

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export type Page = 'play' | 'rules' | 'analysis' | 'lab';
export type BoardView = 'surface' | 'shadow' | 'both';
export type DialogKind = 'none' | 'welcome' | 'new-game' | 'settings' | 'game-over' | 'confirm-restart' | 'confirm-resign';
/** A special power whose effect is previewed on the boards while its button is pointed at or focused. */
export type AbilityKind = 'shift' | 'shield' | 'push' | 'recruit';

export interface Settings {
  showLegalMoves: boolean;
  showCoordinates: boolean;
  showLastMove: boolean;
  animations: boolean;
  /** Rotate the boards so the human's pieces are at the bottom. */
  orientToPlayer: boolean;
  /** Hard AI thinking budget in ms. */
  hardThinkMs: number;
  /** Minimum time before the AI's move appears (so it never feels instant). */
  aiMoveDelayMs: number;
  /** Board renderer: the 2D board (default) or the 3D board (needs WebGL). */
  boardRenderer: '2d' | '3d';
  /** Camera for the 3D board. */
  camera3d: 'angled' | 'top';
  /** Colour theme. */
  theme: 'system' | 'dark' | 'light';
}

export const DEFAULT_SETTINGS: Settings = {
  showLegalMoves: true,
  showCoordinates: true,
  showLastMove: true,
  animations: true,
  orientToPlayer: true,
  hardThinkMs: 3000,
  aiMoveDelayMs: 450,
  boardRenderer: '2d',
  camera3d: 'angled',
  theme: 'dark',
};

export interface Notice {
  id: number;
  kind: 'error' | 'info' | 'success' | 'warning';
  text: string;
}

export interface AIStatus {
  thinking: boolean;
  startedAt: number | null;
  depth: number;
  seldepth: number;
  /** Score from the AI's perspective. */
  score: number | null;
  nodes: number;
  pv: Move[];
  error: string | null;
  last: {
    move: Move;
    description: string;
    depth: number;
    nodes: number;
    timeMs: number;
    /** Score from the AI's perspective. */
    score: number;
    reason: string;
  } | null;
}

export interface DrawOfferState {
  status: 'idle' | 'pending' | 'declined' | 'accepted';
  message: string | null;
  /** Ply at which the last offer was made (offers are rate-limited). */
  lastOfferPly: number | null;
}

/** A finished human-vs-AI game, kept for the Analysis page. */
export interface CompletedGame {
  id: string;
  humanColor: Player;
  difficulty: Difficulty;
  result: GameResult;
  startedAt: number;
  endedAt: number;
  plies: number;
  undoUsed: boolean;
  match: SerializedMatch;
}

export interface GameStoreState {
  page: Page;
  boardView: BoardView;
  settings: Settings;
  humanColor: Player;
  difficulty: Difficulty;
  /** Ruleset id (see engine/variants.ts) used for new games. */
  ruleset: string;
  match: MatchState;
  undoUsed: boolean;
  selected: Square | null;
  /**
   * Recruit mode: the reserve piece type the player is deploying (its legal
   * squares are marked on the boards), or null. Cleared by any change to the match.
   */
  recruitType: PieceType | null;
  notice: Notice | null;
  /**
   * The note about new rules shown to a returning player (see RULES_RELEASE).
   * Unlike a notice it stays until the player closes it.
   */
  releaseNote: { closedOldGame: boolean; since: number } | null;
  ai: AIStatus;
  drawOffer: DrawOfferState;
  /** A draw proposed BY the AI that the human may accept (null = none open). */
  aiDrawOffer: { ply: number; reason: string } | null;
  /** Ply of the AI's most recent draw proposal (rate limit). */
  aiDrawOfferPly: number | null;
  dialog: DialogKind;
  completedGames: CompletedGame[];
  /** Id of the completed game currently shown on the Analysis page (null = current match). */
  analysisGameId: string | null;
  /** A special power the player is pointing at: its effect is previewed on the boards. */
  abilityPreview: AbilityKind | null;
  /**
   * Reviewing the finished game on the play screen: the half-move shown (0 = the
   * start position), or null while not reviewing. Only a finished game can be reviewed.
   */
  reviewPly: number | null;
  /** The time control of new games (each player's starting time), or null for none chosen yet (untimed). */
  timeControl: TimeControl | null;
  /**
   * The human's planned move: chosen during the AI's turn, played as soon as the
   * human's turn begins if it is still legal (engine/premove.ts). One at a time.
   */
  premove: Premove | null;
  /** The dialog to go back to when the open one is closed (the welcome, under the New game dialog it opened). */
  dialogReturn: DialogKind | null;

  setPage(page: Page): void;
  setBoardView(view: BoardView): void;
  updateSettings(partial: Partial<Settings>): void;
  /** Open a dialog; with `returnTo`, closing it goes back to that one. */
  openDialog(dialog: DialogKind, returnTo?: DialogKind): void;
  closeDialog(): void;
  /** Close the welcome and carry on with the current (restored) game: its paused clock starts again. */
  continueGame(): void;
  setAnalysisGame(id: string | null): void;
  clearHistory(): void;
  /** Review the finished game move by move, with the evaluation bar (from the start position). */
  startReview(): void;
  /** Show the position after `ply` half-moves in the review (clamped to the game). */
  setReviewPly(ply: number): void;
  /** Leave the review: the play screen shows the final position again. */
  endReview(): void;

  /** Start a new match; `timeControl` (default: the last one chosen; null for none) sets both clocks. */
  newGame(opts: { humanColor: Player | 'random'; difficulty: Difficulty; ruleset?: string; timeControl?: TimeControl | null }): void;
  restart(): void;
  rematch(swapColors?: boolean): void;

  selectSquare(sq: Square): void;
  /** Select a square without the click-toggle behaviour (used when a drag starts). */
  selectPiece(sq: Square): void;
  clearSelection(): void;
  /**
   * Play the selected piece from `from` to `to`. For a Ram, a square two steps
   * away straight beyond an adjacent enemy means a push of that enemy.
   */
  attemptMove(from: Square, to: Square): boolean;
  /** Shift the player's Shifter to the same square on the other board. */
  shiftShifter(): boolean;
  /**
   * The Shift power (button and S key): the selected piece crosses through the
   * Shifter gate when it can right now; otherwise the Shifter shifts.
   */
  shiftPiece(): boolean;
  /**
   * The Push power (button and P key): select a Ram that can push, so its push
   * destinations are marked. Repeated use cycles through the Rams that can push.
   */
  selectPushRam(): boolean;
  /**
   * The shield power (button and W key): raise the shield around the selected
   * Warden, or the only one. With two Wardens and neither selected, the first
   * use selects one, so the player chooses where the shield goes.
   */
  activateShield(): boolean;
  /**
   * The Recruit power (button, R key, reserve chips): enter recruit mode with
   * `type`, or without one, with the next type in the player's reserve.
   */
  startRecruit(type?: PieceType): boolean;
  cancelRecruit(): void;
  /**
   * During the AI's turn: plan `request` for the start of the human's turn
   * (replacing any earlier plan), or explain why it cannot be planned.
   */
  planAction(request: ActionRequest): boolean;
  /** Drop the planned move. */
  cancelPremove(): void;
  /**
   * End the game on time if a clock has run out (true when it did). Called on
   * every action and when a running clock is due to reach zero.
   */
  checkTime(): boolean;
  /** Deploy the piece chosen in recruit mode on `sq` (validated by the engine). */
  deployRecruit(sq: Square): boolean;
  setAbilityPreview(kind: AbilityKind | null): void;
  passTurn(): boolean;
  undo(): void;
  resign(): void;
  offerDraw(): void;
  resolveDrawOffer(decision: DrawDecision): void;
  acceptAIDrawOffer(): void;
  declineAIDrawOffer(): void;

  aiStarted(): void;
  aiProgress(p: SearchProgress): void;
  applyAIMove(matchId: string, ply: number, result: SearchResult): void;
  aiFailed(message: string): void;

  showNotice(kind: Notice['kind'], text: string): void;
  dismissNotice(): void;
  dismissReleaseNote(): void;
}

/* ------------------------------------------------------------------ */
/* Persistence                                                         */
/* ------------------------------------------------------------------ */

const KEYS = {
  settings: 'realms.settings.v2',
  /** Settings before the 2D board became the default. */
  settingsV1: 'realms.settings.v1',
  prefs: 'realms.prefs.v1',
  current: 'realms.currentMatch.v1',
  history: 'realms.humanGames.v1',
  /** The rules release this browser last ran (see RULES_RELEASE). */
  release: 'realms.rulesRelease',
};

/**
 * The rules release this code plays. Bump it, and rewrite RELEASE_NOTE, whenever
 * the rules change. A saved game keeps the rules it was started with, so without
 * a bump a returning player would carry on under the old rules and never see the
 * new ones. With a bump, on their next visit a game saved under an older release
 * is not resumed: a new game starts and RELEASE_NOTE tells them what changed.
 *  1: the original rules (three nodes, no Rams).
 *  2: the Standard rules (two nodes on each board, the Ram, the Shifter gate,
 *     a win by capturing every enemy piece).
 *  3: the Standard formation (a second Warden on the other square colour, and
 *     a new starting position chosen by engine self-play). The Original rules
 *     did not change, so their games carry on.
 *  4: recruitment (captured pieces join the capturer's reserve and can be
 *     deployed on the capturer's first two ranks). Standard rules only.
 *  5: abilities recharge (shift, shield and push each once every five of a
 *     player's moves), and Standard is the only ruleset: games under the
 *     retired rulesets (the Original rules among them) are not resumed.
 */
export const RULES_RELEASE = 6;
/** What a returning player is told after a new release. It stays until they close it. */
export const RELEASE_NOTE = {
  title: 'Realms has new rules',
  /** What each release changed, for the Standard rules. */
  changes: {
    2: [
      'Two objective nodes on each board: occupy all four at once to win.',
      'A new piece, the Ram (two each): it moves one square in any direction and can push an enemy piece next to it one square back.',
      'The Shifter gate: any piece standing next to its own Shifter can cross to the same square on the other board.',
      'Capturing every enemy piece also wins.',
    ],
    3: [
      'Each side has a second Warden. One stands on a light square and one on a dark square, so a Warden can reach the nodes on each board.',
      'The pieces start in a new formation, chosen from thousands of engine games so that Blue and Purple have the same chances.',
      'Still one shield per player: either Warden can raise it.',
    ],
    4: [
      'Recruitment: every enemy piece you capture goes into your reserve.',
      'Instead of moving, spend a turn to deploy a piece from your reserve on an empty square of your first two ranks. It joins your army and can act from your next turn.',
    ],
    5: [
      'Shift, Raise shield and Push now recharge: each can be used once every five of your moves. The shield is no longer limited to once per match.',
      'There is now one way to play: four nodes, all four needed, with recruitment. The Original rules and the “any three nodes” version are retired.',
    ],
    6: [
      'A recruit returns to the board it was captured on: a piece taken on the Shadow can only be deployed on the Shadow, and one taken on the Surface only on the Surface. Moving strength between the boards is the Shifter’s job again.',
    ],
  } as Readonly<Record<number, readonly string[]>>,
} as const;

/** Every change a player who last ran release `since` has not been told about, oldest first. */
export function releaseChanges(since: number): string[] {
  const out: string[] = [];
  for (let r = Math.max(1, since) + 1; r <= RULES_RELEASE; r++) out.push(...(RELEASE_NOTE.changes[r] ?? []));
  return out;
}
export const RELEASE_NOTE_CLOSED_GAME = 'Your unfinished game used the old rules, so a new game has started.';

/** A saved current match: stamped with the rules release it was played under (games saved before stamps have none). */
type SavedMatch = SerializedMatch & { rulesRelease?: unknown };

/**
 * The rules release a saved game was started under. Games saved by this code
 * carry it. For a game saved before that, the rules tell: the Standard rules
 * (with Rams) exist only from release 2, and only release-2 builds saved the
 * player's choice of ruleset, so a game under the ruleset the player chose is
 * release 2 as well. Anything else is release 1.
 */
function releaseOfGame(saved: SavedMatch, chosenRuleset: string | undefined): number {
  if (typeof saved.rulesRelease === 'number') return saved.rulesRelease;
  const setup: unknown = saved.setup;
  const rules = setup && typeof setup === 'object' ? (setup as { rules?: unknown }).rules : undefined;
  if (rules && typeof rules === 'object') {
    const recruitment = (rules as { recruitment?: unknown }).recruitment;
    if (recruitment && typeof recruitment === 'object' && (recruitment as { sameBoard?: unknown }).sameBoard === true) return 6;
    if ((rules as { abilityCooldown?: unknown }).abilityCooldown) return 5;
    if ((rules as { recruitment?: unknown }).recruitment) return 4;
    if ((rules as { formation?: unknown }).formation === 'standard') return 3;
    if ((rules as { rams?: unknown }).rams === true) return 2;
    try {
      if (chosenRuleset && identifyRuleset(rules as Partial<RulesConfig>)?.id === chosenRuleset) return 2;
    } catch {
      /* rules that cannot be read: an older game */
    }
  }
  return 1;
}

/**
 * True when a game saved under an older release uses rules that are still
 * played exactly the same way: one of today's playable rulesets, which the
 * player can only have chosen from release 2 on (release 1 had no choice; its
 * games used the default of the time).
 */
function rulesStillPlayed(saved: SavedMatch, release: number): boolean {
  if (release < 2) return false;
  const setup: unknown = saved.setup;
  const rules = setup && typeof setup === 'object' ? (setup as { rules?: unknown }).rules : undefined;
  if (!rules || typeof rules !== 'object') return false;
  try {
    return identifyRuleset(rules as Partial<RulesConfig>, { exact: true })?.playable === true;
  } catch {
    return false;
  }
}

/** The current match as it is saved: stamped with the rules release it is played under. */
function savedMatchOf(match: MatchState): SavedMatch {
  return { ...serializeMatch(match), rulesRelease: RULES_RELEASE };
}
const MAX_HISTORY = 30;

function load<T>(key: string): T | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}
function save(key: string, value: unknown): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or unavailable - persistence is best-effort */
  }
}

interface Prefs {
  humanColor: Player;
  difficulty: Difficulty;
  boardView: BoardView;
  ruleset?: string;
  /** The last time control chosen for a new game. */
  timeControl?: TimeControl | null;
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const IDLE_AI: AIStatus = {
  thinking: false,
  startedAt: null,
  depth: 0,
  seldepth: 0,
  score: null,
  nodes: 0,
  pv: [],
  error: null,
  last: null,
};
const IDLE_DRAW: DrawOfferState = { status: 'idle', message: null, lastOfferPly: null };

let noticeSeq = 1;
const notice = (kind: Notice['kind'], text: string): Notice => ({ id: noticeSeq++, kind, text });

/** Minimum half-moves between two draw offers. */
export const DRAW_OFFER_COOLDOWN = 10;
/** Minimum half-moves between two draw proposals made by the AI. */
export const AI_DRAW_OFFER_COOLDOWN = 20;

function completedFrom(state: GameStoreState, match: MatchState): CompletedGame {
  return {
    id: match.id,
    humanColor: state.humanColor,
    difficulty: state.difficulty,
    result: match.result!,
    startedAt: match.startedAt,
    endedAt: match.endedAt ?? Date.now(),
    plies: match.records.length,
    undoUsed: state.undoUsed,
    match: serializeMatch(match),
  };
}

/** State changes that accompany a new match snapshot (game-over detection, history). */
function withMatch(state: GameStoreState, next: MatchState): Partial<GameStoreState> {
  const patch: Partial<GameStoreState> = { match: next, selected: null, recruitType: null };
  if (next.result) patch.premove = null;
  if (next.result && !state.match.result) {
    patch.dialog = 'game-over';
    patch.ai = { ...state.ai, thinking: false };
    const done = completedFrom(state, next);
    const history = [done, ...state.completedGames.filter((g) => g.id !== done.id)].slice(0, MAX_HISTORY);
    patch.completedGames = history;
    save(KEYS.history, history);
  }
  return patch;
}

/** The match to show at start-up: the saved unfinished game if there is one that can be read, otherwise a new game. */
function initialMatch(saved: SerializedMatch | null, rulesetId: string): { match: MatchState; resumed: boolean } {
  if (saved && saved.version === 1 && !saved.result) {
    try {
      return { match: deserializeMatch(saved), resumed: true };
    } catch {
      /* corrupt save - start fresh */
    }
  }
  return { match: createMatch({ rules: getVariant(rulesetId).rules }), resumed: false };
}

/* ------------------------------------------------------------------ */
/* Store                                                               */
/* ------------------------------------------------------------------ */

const savedPrefs = load<Prefs>(KEYS.prefs);
/**
 * Saved settings. Version 2 made the 2D board the default, so a version-1 save
 * is carried over without its board choice (once); unknown values are dropped.
 */
function loadSettings(): Partial<Settings> {
  const v2 = load<Partial<Settings>>(KEYS.settings);
  const saved: Partial<Settings> = v2 ?? (() => {
    const v1 = load<Partial<Settings> & { boardRenderer?: string }>(KEYS.settingsV1);
    if (!v1) return {};
    const { boardRenderer: _ignored, ...rest } = v1;
    void _ignored;
    return rest;
  })();
  if (saved.boardRenderer !== undefined && saved.boardRenderer !== '2d' && saved.boardRenderer !== '3d') delete saved.boardRenderer;
  return saved;
}
const savedSettings = loadSettings();
// Any valid JSON could be stored under this key: keep only a list of objects
// (the Analysis page validates each game in depth before it replays it).
const loadedHistory = load<unknown>(KEYS.history);
const savedHistory: CompletedGame[] = Array.isArray(loadedHistory)
  ? (loadedHistory.filter((g) => typeof g === 'object' && g !== null && typeof (g as { id?: unknown }).id === 'string') as CompletedGame[])
  : [];
const savedCurrent = load<SavedMatch>(KEYS.current);
const savedRelease = load<unknown>(KEYS.release);
/** The ruleset the player chose for new games (only release-2 builds and later save it). */
const chosenRuleset = typeof savedPrefs?.ruleset === 'string' ? savedPrefs.ruleset : undefined;
/**
 * The rules release this browser last ran (null on a first visit): its record,
 * or for data saved before the record existed, what that data shows.
 */
const lastRelease: number | null =
  typeof savedRelease === 'number'
    ? savedRelease
    : chosenRuleset !== undefined || (savedCurrent !== null && releaseOfGame(savedCurrent, chosenRuleset) >= 2)
      ? 2
      : savedPrefs !== null || savedCurrent !== null
        ? 1
        : null;
/**
 * An unfinished game started under an older rules release is not resumed: a
 * new game starts on the current rules. This is decided from the game itself,
 * not from the browser's record, because a tab still open on an older version
 * keeps saving its game after a newer version has recorded itself.
 */
const savedGameRelease = savedCurrent !== null ? releaseOfGame(savedCurrent, chosenRuleset) : RULES_RELEASE;
const closeOldGame =
  savedCurrent !== null &&
  savedCurrent.version === 1 &&
  !savedCurrent.result &&
  savedGameRelease < RULES_RELEASE &&
  !rulesStillPlayed(savedCurrent, savedGameRelease);
/** Tell a returning player what changed: on their first visit after a release, and whenever an older game had to be closed. */
const announceRelease = closeOldGame || (lastRelease !== null && lastRelease < RULES_RELEASE);
/** Ruleset for new games: the player's choice while it can still be played, otherwise the default. */
const bootRuleset = chosenRuleset && playableRulesets().some((v) => v.id === chosenRuleset) ? chosenRuleset : defaultRulesetId();
const boot = initialMatch(closeOldGame ? null : savedCurrent, bootRuleset);
// The old game is replaced right away, so a reload before the first move cannot bring it back.
if (closeOldGame) save(KEYS.current, savedMatchOf(boot.match));
if (!(typeof savedRelease === 'number' && savedRelease >= RULES_RELEASE)) save(KEYS.release, RULES_RELEASE);
// Only a game with moves in it was worth restoring.
const bootNotice: Notice | null = boot.resumed && boot.match.records.length > 0 ? notice('info', 'Your unfinished game was restored.') : null;

function savePrefs(s: { humanColor: Player; difficulty: Difficulty; boardView: BoardView; ruleset: string; timeControl: TimeControl | null }): void {
  save(KEYS.prefs, {
    humanColor: s.humanColor,
    difficulty: s.difficulty,
    boardView: s.boardView,
    ruleset: s.ruleset,
    timeControl: s.timeControl,
  } satisfies Prefs);
}

/** The position the human's actions are checked in: the real one on their turn, the planning one during the AI's. */
function actingPosition(s: GameStoreState): Position {
  const pos = s.match.position;
  return s.match.result || pos.turn === s.humanColor ? pos : planningPosition(pos);
}

/** Whether the human's actions are being planned for their next turn (it is the AI's turn). */
function planning(s: GameStoreState): boolean {
  return !s.match.result && s.match.position.turn !== s.humanColor;
}

/** The time control a match was started with (null when untimed). */
function timeControlOf(match: MatchState): TimeControl | null {
  return match.clock ? { initialMs: match.clock.initialMs } : null;
}

export const useGameStore = create<GameStoreState>()((set, get) => ({
  page: 'play',
  boardView: savedPrefs?.boardView ?? 'both',
  settings: { ...DEFAULT_SETTINGS, ...savedSettings },
  humanColor: savedPrefs?.humanColor ?? 0,
  difficulty: savedPrefs?.difficulty ?? 'medium',
  ruleset: bootRuleset,
  match: boot.match,
  undoUsed: false,
  selected: null,
  recruitType: null,
  notice: bootNotice,
  releaseNote: announceRelease
    ? { closedOldGame: closeOldGame, since: Math.min(lastRelease ?? RULES_RELEASE, closeOldGame ? savedGameRelease : RULES_RELEASE) }
    : null,
  ai: IDLE_AI,
  drawOffer: IDLE_DRAW,
  aiDrawOffer: null,
  aiDrawOfferPly: null,
  // Every visit opens on the welcome, which leads to the New game dialog (or back to an unfinished game).
  dialog: 'welcome',
  completedGames: savedHistory,
  analysisGameId: null,
  abilityPreview: null,
  reviewPly: null,
  timeControl: sanitizeTimeControl(savedPrefs?.timeControl),
  premove: null,
  dialogReturn: null,

  /* ---------------------------- navigation --------------------------- */

  setPage: (page) => set({ page }),
  setBoardView: (boardView) => {
    set({ boardView });
    savePrefs(get());
  },
  updateSettings: (partial) => {
    const settings = { ...get().settings, ...partial };
    set({ settings });
    save(KEYS.settings, settings);
  },
  openDialog: (dialog, returnTo) => set({ dialog, dialogReturn: returnTo ?? null }),
  closeDialog: () => set({ dialog: get().dialogReturn ?? 'none', dialogReturn: null }),
  continueGame: () => {
    const s = get();
    const m = s.match;
    const resume = m.clock && !m.result && m.clock.running === null;
    set({
      dialog: 'none',
      dialogReturn: null,
      ...(resume ? { match: { ...m, clock: resumeClock(m.clock!, m.position.turn, Date.now()) } } : {}),
    });
  },
  setAnalysisGame: (analysisGameId) => set({ analysisGameId }),
  clearHistory: () => {
    set({ completedGames: [], analysisGameId: null });
    save(KEYS.history, []);
  },
  startReview: () => {
    if (!get().match.result) return;
    set({ reviewPly: 0, dialog: 'none', page: 'play', selected: null, recruitType: null, abilityPreview: null, notice: null });
  },
  setReviewPly: (ply) => {
    const s = get();
    if (s.reviewPly === null) return;
    const next = Math.max(0, Math.min(s.match.records.length, Math.round(ply)));
    if (next !== s.reviewPly) set({ reviewPly: next });
  },
  endReview: () => set({ reviewPly: null }),

  /* ----------------------------- lifecycle --------------------------- */

  newGame: ({ humanColor, difficulty, ruleset, timeControl }) => {
    const color: Player = humanColor === 'random' ? (Math.random() < 0.5 ? 0 : 1) : humanColor;
    const rulesetId = ruleset && playableRulesets().some((v) => v.id === ruleset) ? ruleset : get().ruleset;
    const tc = timeControl === undefined ? get().timeControl : timeControl;
    // With a time control the first player's clock starts now.
    const match = createMatch({ rules: getVariant(rulesetId).rules, timeControl: tc, now: Date.now() });
    set({
      match,
      humanColor: color,
      difficulty,
      ruleset: rulesetId,
      undoUsed: false,
      selected: null,
      recruitType: null,
      ai: IDLE_AI,
      drawOffer: IDLE_DRAW,
      aiDrawOffer: null,
      aiDrawOfferPly: null,
      dialog: 'none',
      dialogReturn: null,
      page: 'play',
      reviewPly: null,
      timeControl: tc,
      premove: null,
      notice: notice(
        'info',
        `New game - you play ${PLAYER_NAMES[color]} against the ${DIFFICULTY_LABELS[difficulty]} AI. ${
          color === match.position.turn ? 'Your move.' : 'The AI moves first.'
        }`,
      ),
    });
    savePrefs(get());
  },

  restart: () => {
    const s = get();
    s.newGame({ humanColor: s.humanColor, difficulty: s.difficulty, ruleset: s.ruleset, timeControl: timeControlOf(s.match) });
  },

  rematch: (swapColors = false) => {
    const s = get();
    s.newGame({
      humanColor: swapColors ? ((s.humanColor ^ 1) as Player) : s.humanColor,
      difficulty: s.difficulty,
      ruleset: s.ruleset,
      timeControl: timeControlOf(s.match),
    });
  },

  /* ------------------------------- play ------------------------------ */

  selectSquare: (sq) => {
    const s = get();
    const pos = s.match.position;
    const occ = pos.board[sq];
    if (s.recruitType !== null) {
      // Recruit mode: an empty square deploys (the engine explains a refusal); one of your pieces switches to it.
      if (occ >= 0 && pos.pOwner[occ] === s.humanColor) {
        set({ recruitType: null, selected: sq, notice: null });
        return;
      }
      if (occ < 0) {
        s.deployRecruit(sq);
        return;
      }
      set({ notice: notice('error', `${squareLabel(sq)} is occupied. A recruit is deployed onto an empty square.`) });
      return;
    }
    if (s.selected === null) {
      if (occ >= 0) set({ selected: sq, notice: null });
      return;
    }
    if (sq === s.selected) {
      set({ selected: null });
      return;
    }
    const selOcc = pos.board[s.selected];
    if (selOcc < 0) {
      set({ selected: occ >= 0 ? sq : null });
      return;
    }
    const selectedIsOwn = pos.pOwner[selOcc] === s.humanColor;
    if (occ >= 0 && pos.pOwner[occ] === s.humanColor) {
      // Switch to another of your own pieces.
      set({ selected: sq, notice: null });
      return;
    }
    if (!selectedIsOwn) {
      // Inspecting an opponent piece: clicking elsewhere inspects/clears.
      set({ selected: occ >= 0 ? sq : null });
      return;
    }
    s.attemptMove(s.selected, sq);
  },

  selectPiece: (sq) => set({ selected: sq, recruitType: null, notice: null }),

  clearSelection: () => {
    const s = get();
    if (s.selected === null && s.recruitType === null && s.premove) s.cancelPremove();
    else set({ selected: null, recruitType: null });
  },

  startRecruit: (type) => {
    const s = get();
    const pos = s.match.position;
    if (!pos.recruitment) return false;
    if (s.match.result) {
      set({ notice: notice('warning', 'The game is over. Start a rematch or a new game.') });
      return false;
    }
    const act = actingPosition(s);
    const types = reserveTypes(act, s.humanColor);
    if (types.length === 0) {
      set({ notice: notice('info', 'Your reserve is empty: capture an enemy piece first, then you can recruit it.') });
      return false;
    }
    if (!canRecruit(act, s.humanColor)) {
      set({ notice: notice('info', 'Every square of your first two ranks is taken, so there is nowhere to deploy a recruit.') });
      return false;
    }
    // A given type when it is in the reserve; otherwise the next one after the current choice.
    const current = s.recruitType === null ? -1 : types.indexOf(s.recruitType);
    const next = type !== undefined && types.includes(type) ? type : types[(current + 1) % types.length];
    set({ recruitType: next, selected: null, notice: null });
    return true;
  },

  cancelRecruit: () => set({ recruitType: null }),

  planAction: (request) => {
    if (get().checkTime()) return false;
    const s = get();
    const res = planPremove(s.match, s.humanColor, request);
    if (!res.ok) {
      set({ notice: notice('error', `That cannot be planned: ${res.reason}`) });
      return false;
    }
    // One plan at a time: a new one replaces the old.
    set({ premove: res.premove, selected: null, recruitType: null, notice: null });
    return true;
  },

  cancelPremove: () => {
    if (!get().premove) return;
    set({ premove: null, notice: notice('info', 'Planned move cancelled.') });
  },

  checkTime: () => {
    const s = get();
    const next = claimTimeout(s.match, Date.now());
    if (next === s.match) return false;
    set({ ...withMatch(s, next), premove: null, ai: { ...s.ai, thinking: false }, notice: null });
    return true;
  },

  deployRecruit: (sq) => {
    if (get().checkTime()) return false;
    const s = get();
    if (s.recruitType === null) return false;
    if (s.match.result) return false;
    if (planning(s)) return s.planAction({ type: 'recruit', pieceType: s.recruitType, to: sq });
    const type = s.recruitType;
    const res = tryAction(s.match, { type: 'recruit', pieceType: type, to: sq }, { now: Date.now() });
    if (!res.ok) {
      set({ notice: notice('error', res.reason) });
      return false;
    }
    set({
      ...withMatch(s, res.match),
      notice: notice('success', `${PIECE_NAMES[type]} recruited onto ${squareLabel(sq)}. It joins your army and can act from your next turn.`),
      drawOffer: { ...s.drawOffer, status: 'idle', message: null },
      aiDrawOffer: null,
    });
    return true;
  },

  attemptMove: (from, to) => {
    if (get().checkTime()) return false;
    const s = get();
    if (s.match.result) {
      set({ notice: notice('warning', 'The game is over. Start a rematch or a new game.') });
      return false;
    }
    if (planning(s)) {
      // The AI's turn: the move is planned for the start of yours.
      const target = pushRequestTarget(actingPosition(s), from, to);
      return s.planAction(target >= 0 ? { type: 'push', from, target } : { type: 'move', from, to });
    }
    // A Ram asked to go two squares straight beyond an adjacent enemy: that is a push.
    const target = pushRequestTarget(s.match.position, from, to);
    const res = tryAction(s.match, target >= 0 ? { type: 'push', from, target } : { type: 'move', from, to }, { now: Date.now() });
    if (!res.ok) {
      set({ notice: notice('error', res.reason) });
      return false;
    }
    set({
      ...withMatch(s, res.match),
      notice: null,
      drawOffer: { ...s.drawOffer, status: 'idle', message: null },
      // Moving on instead of accepting declines the AI's proposal.
      aiDrawOffer: null,
    });
    return true;
  },

  shiftShifter: () => {
    const s = get();
    const plan = shiftPlanFor(actingPosition(s), null, s.humanColor);
    if (!plan) {
      set({ notice: notice('warning', 'Your Shifter has been captured, so there is nothing left to shift.') });
      return false;
    }
    return s.attemptMove(plan.from, plan.to);
  },

  shiftPiece: () => {
    const s = get();
    if (s.match.result) return false;
    const gate = gateShiftFor(actingPosition(s), s.selected, s.humanColor);
    return gate ? s.attemptMove(gate.from, gate.to) : s.shiftShifter();
  },

  selectPushRam: () => {
    const s = get();
    const pos = s.match.position;
    if (s.match.result) {
      set({ notice: notice('warning', 'The game is over. Start a rematch or a new game.') });
      return false;
    }
    const rams = pushingRams(legalPushes(actingPosition(s)));
    if (rams.length === 0) {
      const anyRam = pos.findPiece(s.humanColor, PieceType.Ram) >= 0;
      set({
        notice: notice(
          'info',
          anyRam
            ? 'No push right now: a Ram pushes an enemy piece next to it into the empty square straight behind that piece.'
            : 'You have no Ram left to push with.',
        ),
      });
      return false;
    }
    // Next Ram after the one selected (the first when none of them is selected).
    const next = rams[(rams.indexOf(s.selected ?? -1) + 1) % rams.length];
    set({ selected: next, notice: null });
    return true;
  },

  setAbilityPreview: (abilityPreview) => {
    if (get().abilityPreview !== abilityPreview) set({ abilityPreview });
  },

  activateShield: () => {
    if (get().checkTime()) return false;
    const s = get();
    if (s.match.result) return false;
    const pos = actingPosition(s);
    const wardens = wardenSquares(pos, s.humanColor);
    const chosen = s.selected !== null && wardens.includes(s.selected) ? s.selected : null;
    if (chosen === null && wardens.length > 1 && checkShieldActivation(pos, s.humanColor).ok) {
      set({
        selected: wardens[0],
        notice: notice(
          'info',
          `Warden on ${squareLabel(wardens[0])} selected: raise the shield again to raise it here, or select your other Warden.`,
        ),
      });
      return true;
    }
    if (planning(s)) return s.planAction({ type: 'shield', from: chosen ?? wardens[0] });
    const res = tryAction(s.match, { type: 'shield', from: chosen ?? wardens[0] }, { now: Date.now() });
    if (!res.ok) {
      set({ notice: notice('error', res.reason) });
      return false;
    }
    set({
      ...withMatch(s, res.match),
      // With Rams in play the shield stops pushes too (the engine refuses a push on a protected piece).
      notice: notice(
        'success',
        `Warden shield raised: your Warden and adjacent pieces cannot be captured${rulesHaveRams(res.match.position) ? ' or pushed' : ''} on the AI's next move.`,
      ),
    });
    return true;
  },

  passTurn: () => {
    if (get().checkTime()) return false;
    const s = get();
    if (s.match.result || s.match.position.turn !== s.humanColor) return false;
    const res = tryAction(s.match, { type: 'pass' }, { now: Date.now() });
    if (!res.ok) {
      set({ notice: notice('error', res.reason) });
      return false;
    }
    set({ ...withMatch(s, res.match), notice: notice('info', 'You had no legal action and passed.') });
    return true;
  },

  undo: () => {
    const s = get();
    const recs = s.match.records;
    let lastHuman = -1;
    for (let i = recs.length - 1; i >= 0; i--) {
      if (recs[i].player === s.humanColor) {
        lastHuman = i;
        break;
      }
    }
    if (lastHuman < 0) {
      set({ notice: notice('info', 'There is no move of yours to take back yet.') });
      return;
    }
    const plies = recs.length - lastHuman;
    const match = undoMoves(s.match, plies, Date.now());
    set({
      match,
      undoUsed: true,
      selected: null,
      recruitType: null,
      ai: { ...IDLE_AI, last: null },
      drawOffer: IDLE_DRAW,
      aiDrawOffer: null,
      dialog: s.dialog === 'game-over' ? 'none' : s.dialog,
      reviewPly: null,
      premove: null,
      notice: notice('info', `Took back ${plies} half-move${plies === 1 ? '' : 's'}.`),
    });
  },

  resign: () => {
    const s = get();
    if (s.match.result) return;
    const next = resignMatch(s.match, s.humanColor, Date.now());
    set({ ...withMatch(s, next), ai: { ...s.ai, thinking: false } });
  },

  offerDraw: () => {
    const s = get();
    if (s.match.result) return;
    if (s.match.position.turn !== s.humanColor) {
      set({ notice: notice('warning', 'You can offer a draw on your own turn.') });
      return;
    }
    const ply = s.match.records.length;
    if (s.drawOffer.lastOfferPly !== null && ply - s.drawOffer.lastOfferPly < DRAW_OFFER_COOLDOWN) {
      set({
        notice: notice(
          'info',
          `You can offer another draw after ${DRAW_OFFER_COOLDOWN - (ply - s.drawOffer.lastOfferPly)} more half-moves.`,
        ),
      });
      return;
    }
    set({ drawOffer: { status: 'pending', message: 'The AI is considering your offer...', lastOfferPly: ply } });
  },

  resolveDrawOffer: (decision) => {
    const s = get();
    if (s.drawOffer.status !== 'pending') return;
    if (decision.accept && !s.match.result) {
      const next = agreeDraw(s.match, Date.now());
      set({
        ...withMatch(s, next),
        drawOffer: { ...s.drawOffer, status: 'accepted', message: decision.reason },
      });
    } else {
      set({
        drawOffer: { ...s.drawOffer, status: 'declined', message: decision.reason },
        notice: notice('info', `Draw declined: ${decision.reason}`),
      });
    }
  },

  acceptAIDrawOffer: () => {
    const s = get();
    if (!s.aiDrawOffer || s.match.result) return;
    const next = agreeDraw(s.match, Date.now());
    set({ ...withMatch(s, next), aiDrawOffer: null });
  },

  declineAIDrawOffer: () => set({ aiDrawOffer: null }),

  /* ---------------------------- AI hooks ----------------------------- */

  aiStarted: () =>
    set({ ai: { ...get().ai, thinking: true, startedAt: Date.now(), depth: 0, seldepth: 0, nodes: 0, pv: [], error: null } }),

  aiProgress: (p) =>
    set({ ai: { ...get().ai, depth: p.depth, seldepth: p.seldepth, score: p.score, nodes: p.nodes, pv: p.pv } }),

  applyAIMove: (matchId, ply, result) => {
    // The AI's clock may have run out while it thought.
    if (get().checkTime()) return;
    const s = get();
    if (s.match.id !== matchId || s.match.records.length !== ply || s.match.result) return; // stale result
    const aiColor = (s.humanColor ^ 1) as Player;
    if (s.match.position.turn !== aiColor) return;
    let move = result.move;
    let next: MatchState;
    const evalBlue = aiColor === 0 ? result.score : -result.score;
    try {
      next = playMove(s.match, move, { now: Date.now(), evaluation: evalBlue, searchDepth: result.depth });
    } catch (err) {
      if (err instanceof TimeUpError) {
        get().checkTime();
        return;
      }
      // Should never happen - the engine only returns legal moves. Recover safely.
      move = getLegalMoves(s.match.position)[0];
      next = playMove(s.match, move, { now: Date.now() });
      set({ notice: notice('error', `AI returned an invalid move (${String(err)}); a legal fallback was played.`) });
    }
    const description = describeMove(s.match.position, move);
    const rec = next.records[next.records.length - 1];
    // The human's turn begins: a planned move is checked again and, if still legal, played at once.
    let planNotice: Notice | null = null;
    let afterPlan = next;
    if (s.premove && !next.result) {
      const out = executePremove(next, s.premove, Date.now());
      if (out.status === 'cancelled') planNotice = notice('warning', `Planned move cancelled: ${out.reason}`);
      else {
        afterPlan = out.match;
        if (out.status === 'played') planNotice = notice('success', `Planned move played: ${out.match.records[out.match.records.length - 1].notation}`);
      }
    }
    const planPlayed = afterPlan !== next;
    const patch: Partial<GameStoreState> = {
      ...withMatch(s, afterPlan),
      premove: null,
      ai: {
        ...IDLE_AI,
        last: {
          move,
          description,
          depth: result.depth,
          nodes: result.nodes,
          timeMs: result.timeMs,
          score: result.score,
          reason: result.reason,
        },
      },
    };
    if (rec.kind === MoveKind.Shift || rec.kind === MoveKind.Push || rec.kind === MoveKind.Recruit) {
      patch.notice = notice('info', description);
    } else if (rec.kind === MoveKind.Shield) {
      patch.notice = notice(
        'warning',
        `${description} Pieces inside the shield cannot be captured${rulesHaveRams(next.position) ? ' or pushed' : ''} on your next move.`,
      );
    } else if (!next.result && result.score > WIN_THRESHOLD) {
      patch.notice = notice('warning', 'The AI has found a forced win.');
    }
    if (planNotice) patch.notice = planNotice;
    if (planPlayed) {
      set(patch);
      return;
    }
    // Keep the user's selection if it is still their piece.
    if (s.selected !== null) {
      const occ = next.position.board[s.selected];
      if (occ >= 0 && next.position.pOwner[occ] === s.humanColor && !next.result) patch.selected = s.selected;
    }
    // The AI may propose a draw (mutual agreement works both ways).
    const plyNow = next.records.length;
    const cooledDown = s.aiDrawOfferPly === null || plyNow - s.aiDrawOfferPly >= AI_DRAW_OFFER_COOLDOWN;
    if (!next.result && cooledDown) {
      const pos = next.position;
      const humanCanWin = canStillWin(pos, s.humanColor);
      const aiCanWin = canStillWin(pos, aiColor);
      let reason: string | null = null;
      if (!humanCanWin && !aiCanWin) {
        reason = 'Neither of us can win any more, on the nodes or by capturing every piece, so this is a dead draw.';
      } else if (!aiCanWin && result.score > -150) {
        reason = 'I can no longer win this game. Shall we call it a draw?';
      } else if (Math.abs(result.score) <= 25 && pos.halfmoveClock >= 50 && plyNow >= 60) {
        reason = 'The position is level and neither of us is making progress.';
      }
      if (reason) {
        patch.aiDrawOffer = { ply: plyNow, reason };
        patch.aiDrawOfferPly = plyNow;
      }
    }
    set(patch);
  },

  aiFailed: (message) => set({ ai: { ...get().ai, thinking: false, error: message }, notice: notice('error', `AI error: ${message}`) }),

  showNotice: (kind, text) => set({ notice: notice(kind, text) }),
  dismissNotice: () => set({ notice: null }),
  dismissReleaseNote: () => set({ releaseNote: null }),
}));

// Autosave the current match whenever it changes.
useGameStore.subscribe((state, prev) => {
  if (state.match !== prev.match) save(KEYS.current, savedMatchOf(state.match));
});

/**
 * Ends a timed game the moment a running clock reaches zero. The check reads
 * the clock's own timestamps, so a timer that fires late (a busy or background
 * tab) only delays the result; it never gives anyone extra time. Every action
 * also checks the clocks before it is played (checkTime).
 */
let flagTimer: ReturnType<typeof setTimeout> | null = null;
function watchClock(match: MatchState): void {
  if (flagTimer !== null) clearTimeout(flagTimer);
  flagTimer = null;
  const c = match.clock;
  if (!c || match.result || c.running === null) return;
  const left = timeLeft(c, c.running, Date.now());
  flagTimer = setTimeout(
    () => {
      flagTimer = null;
      const s = useGameStore.getState();
      if (!s.checkTime()) watchClock(s.match);
    },
    Math.min(left + 5, 2_000_000_000),
  );
}
useGameStore.subscribe((state, prev) => {
  if (state.match !== prev.match) watchClock(state.match);
});
watchClock(useGameStore.getState().match);
