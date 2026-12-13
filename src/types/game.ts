/**
 * Shared, framework-free type model for REALMS.
 *
 * Everything here is plain data so it can be reused by a future multiplayer
 * backend, Web Workers, Node scripts and the React UI alike.
 */

/* ------------------------------------------------------------------ */
/* Players                                                             */
/* ------------------------------------------------------------------ */

/** 0 = Blue, 1 = Purple. Blue moves first under the official rules. */
export type Player = 0 | 1;
export const BLUE = 0 as const;
export const PURPLE = 1 as const;
export const PLAYERS: readonly Player[] = [BLUE, PURPLE];
export const PLAYER_NAMES: readonly [string, string] = ['Blue', 'Purple'];

export function opponentOf(p: Player): Player {
  return (p ^ 1) as Player;
}

/* ------------------------------------------------------------------ */
/* Dimensions                                                          */
/* ------------------------------------------------------------------ */

/** 0 = Surface, 1 = Shadow. */
export type Dimension = 0 | 1;
export const SURFACE = 0 as const;
export const SHADOW = 1 as const;
export const DIMENSIONS: readonly Dimension[] = [SURFACE, SHADOW];
export const DIMENSION_NAMES: readonly [string, string] = ['Surface', 'Shadow'];
/** Short prefixes used in move notation. */
export const DIMENSION_CODES: readonly [string, string] = ['Su', 'Sh'];

/* ------------------------------------------------------------------ */
/* Pieces                                                              */
/* ------------------------------------------------------------------ */

export const PieceType = {
  Core: 0,
  Guard: 1,
  Tower: 2,
  Lancer: 3,
  Shifter: 4,
  Warden: 5,
  /** Added after the brief: moves one square in any direction, or pushes an adjacent enemy one square back. */
  Ram: 6,
} as const;
export type PieceType = (typeof PieceType)[keyof typeof PieceType];

export const PIECE_TYPES: readonly PieceType[] = [0, 1, 2, 3, 4, 5, 6];
export const PIECE_NAMES: readonly string[] = ['Core', 'Guard', 'Tower', 'Lancer', 'Shifter', 'Warden', 'Ram'];
export const PIECE_LETTERS: readonly string[] = ['C', 'G', 'T', 'L', 'S', 'W', 'R'];

/** Base material values from the design brief (before the AI's material scale is applied); the Ram's is ours. */
export const BASE_PIECE_VALUES: readonly number[] = [10, 3, 5, 4, 5, 4, 4];

/* ------------------------------------------------------------------ */
/* Squares                                                             */
/* ------------------------------------------------------------------ */

/**
 * A square on either board, encoded as `dimension * 64 + rank * 8 + file`
 * where file 0..7 = A..H and rank 0..7 = 1..8.
 * So Surface A1 = 0, Surface H8 = 63, Shadow A1 = 64, Shadow H8 = 127.
 */
export type Square = number;

/* ------------------------------------------------------------------ */
/* Abilities (for the recharge rule)                                   */
/* ------------------------------------------------------------------ */

/** The special abilities that recharge: a dimension shift, the shield, a Ram's push. */
export const Ability = { Shift: 0, Shield: 1, Push: 2 } as const;
export type Ability = (typeof Ability)[keyof typeof Ability];
export const ABILITY_NAMES: readonly string[] = ['Shift', 'Raise shield', 'Push'];

/* ------------------------------------------------------------------ */
/* Moves                                                               */
/* ------------------------------------------------------------------ */

export const MoveKind = {
  /** Ordinary in-dimension move (may capture). */
  Normal: 0,
  /** Shifter dimension shift to the identical coordinate on the other board (never captures). */
  Shift: 1,
  /** Warden shield activation (consumes the turn, once per match). */
  Shield: 2,
  /** Forced pass - only legal when the side to move has no other legal action. */
  Pass: 3,
  /**
   * Ram push: `from` is the Ram, `to` the adjacent enemy it pushes; that piece
   * moves one square further in the same direction (never a capture).
   */
  Push: 4,
  /**
   * Recruitment: a piece from the mover's reserve (an enemy piece they captured)
   * is deployed on an empty square of their deployment zone and joins their army.
   * `from === to ===` the deployment square; the piece type is in bits 17-19.
   */
  Recruit: 5,
} as const;
export type MoveKind = (typeof MoveKind)[keyof typeof MoveKind];

/**
 * Compact integer move encoding: `from | (to << 7) | (kind << 14)` (kind uses 3 bits).
 * For a shield activation `from === to === the Warden's square`.
 * For a pass `from === to === 0`.
 * For a recruitment `from === to === the deployment square`, plus `type << 17`.
 */
export type Move = number;

/* ------------------------------------------------------------------ */
/* Rules configuration                                                 */
/* ------------------------------------------------------------------ */

/**
 * How a player wins.
 *  - 'immediate' (brief): occupying every objective node at once wins instantly.
 *  - 'hold': occupying every node is like giving check - the opponent gets one
 *    reply to break the hold (by capturing an occupant); if they cannot, the
 *    holder wins at the start of their next turn.
 */
export type VictoryMode = 'immediate' | 'hold';

/**
 * What resets the no-progress draw counter.
 *  - 'capture-or-objective' (brief): any capture or any change of who occupies a node.
 *  - 'capture': captures only (prevents endless stepping on and off a node).
 */
export type ProgressRule = 'capture-or-objective' | 'capture';

export interface RulesConfig {
  /** Objective node squares. Official: Surface D4, Surface E4, Shadow D4. */
  objectives: Square[];
  /** Who moves first. Official rules: Blue. (Configurable for balance experiments only.) */
  firstPlayer: Player;
  /** Draw after this many consecutive half-moves without progress (see progressRule). */
  noProgressLimit: number;
  /** Draw when an identical complete position occurs this many times. */
  repetitionLimit: number;
  /** Victory condition (default 'immediate', as in the brief). */
  victory?: VictoryMode;
  /** No-progress counter reset rule (default 'capture-or-objective', as in the brief). */
  progressRule?: ProgressRule;
  /** Guards may also capture one square diagonally (they still only move orthogonally). Default false (brief). */
  guardCaptureAll?: boolean;
  /** How far a Warden may slide diagonally (cannot jump). Default 1 (brief). */
  wardenRange?: number;
  /**
   * Shifter gate: any piece standing next to its own Shifter (on the same board)
   * may shift to the identical square on the other board, if that square is
   * empty. Default false (brief: only the Shifter crosses).
   */
  shiftGate?: boolean;
  /** Capturing every enemy piece wins the game. Default true; false switches it off. */
  elimination?: boolean;
  /** How many objective nodes must be occupied at once to win. Default: all of them. */
  nodesToWin?: number;
  /** Each side also starts with two Rams, one on each board. Default false (brief setup). */
  rams?: boolean;
  /**
   * Ability recharge: each special ability (a dimension shift, by the Shifter or
   * through its gate; raising the shield; a Ram's push) can be used by a player
   * at most once every this many of their own moves. With it the shield is no
   * longer limited to once per match. Absent: no recharge (the brief's rules).
   */
  abilityCooldown?: number;
  /**
   * Recruitment: a captured enemy piece goes into the capturer's reserve, and
   * spending a turn deploys it into the capturer's army. Absent: no recruitment
   * (captured pieces are simply gone). See engine/recruitment.ts.
   */
  recruitment?: RecruitmentRules;
  /**
   * The starting formation. Absent: the brief's squares, plus the Rams when
   * `rams` is set. 'standard': the Standard formation (eleven pieces a side:
   * the brief's eight, a second Warden and two Rams; see STANDARD_SETUP). It
   * implies `rams`.
   */
  formation?: 'standard';
}

/**
 * The adjustable parts of recruitment. Every field is optional; makeRules fills
 * in the defaults (engine/recruitment.ts) so rules always carry the full set.
 */
export interface RecruitmentRules {
  /** Depth of each player's deployment zone, in ranks from their own back rank, on both boards. Default 2. */
  zoneRanks?: number;
  /** May a recruit be deployed straight onto an objective node inside the zone? Default false. */
  onNodes?: boolean;
  /** Piece types that may be recruited. Default: every type. */
  types?: PieceType[];
  /**
   * A piece changes sides only once: a recruited piece that is captured again
   * leaves the game for good instead of going into a reserve. Default false.
   */
  once?: boolean;
  /**
   * A recruit returns to the board it was captured on: a piece taken on the
   * Shadow can only be deployed on the Shadow, one taken on the Surface only on
   * the Surface. Keeps the Shifter the only way to move strength between the
   * boards. Default false (either board).
   */
  sameBoard?: boolean;
}

/* ------------------------------------------------------------------ */
/* Results                                                             */
/* ------------------------------------------------------------------ */

export type ResultReason =
  /** A player occupied every objective node simultaneously. */
  | 'objectives'
  /** A player captured every enemy piece. */
  | 'elimination'
  /** A player resigned. */
  | 'resignation'
  /** Both players agreed to a draw. */
  | 'agreement'
  /** Threefold repetition of the identical complete position. */
  | 'repetition'
  /** 100 consecutive half-moves without progress (what counts as progress depends on RulesConfig.progressRule). */
  | 'no-progress'
  /** Neither player has any legal action (practically unreachable). */
  | 'stalemate'
  /** Simulation-only adjudication when a match exceeds the Test Lab length cap. */
  | 'move-cap'
  /** A player's clock ran out: the opponent wins, or it is a draw when the opponent can no longer win at all. */
  | 'timeout';

export interface GameResult {
  winner: Player | null;
  reason: ResultReason;
}

export const RESULT_REASON_LABELS: Record<ResultReason, string> = {
  objectives: 'Objective control',
  elimination: 'Elimination',
  resignation: 'Resignation',
  agreement: 'Draw by agreement',
  repetition: 'Repeated position',
  'no-progress': '100 half-moves without progress',
  stalemate: 'No legal actions for either player',
  'move-cap': 'Simulation length cap',
  timeout: 'Time ran out',
};

/* ------------------------------------------------------------------ */
/* AI                                                                  */
/* ------------------------------------------------------------------ */

export type Difficulty = 'easy' | 'medium' | 'hard';
export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'medium', 'hard'];
export const DIFFICULTY_LABELS: Record<Difficulty, string> = {
  easy: 'Easy',
  medium: 'Medium',
  hard: 'Hard',
};
