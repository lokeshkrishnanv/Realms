/**
 * Recruitment: captured pieces change sides.
 *
 *  - Capturing an enemy piece puts it in the capturer's reserve.
 *  - Instead of any other action, a player may spend their turn deploying one
 *    piece from their reserve onto an empty square of their deployment zone, on
 *    either board. It joins their army with its own type and movement, and can
 *    act from their next turn on (the deployment is the whole turn).
 *  - With `once`, a recruited piece captured again leaves the game for good,
 *    so every piece changes sides at most once.
 *  - With `sameBoard`, a recruit returns to the board it was captured on: a
 *    piece taken on the Shadow is deployed only on the Shadow, one taken on the
 *    Surface only on the Surface (the reserve remembers where each was taken).
 *  - Deployment zone: the first `zoneRanks` ranks from the player's own back
 *    rank (Blue ranks 1-2, Purple ranks 7-8 by default), on both boards; never
 *    an occupied square, and never an objective node unless `onNodes` allows it.
 *
 * Everything adjustable lives in RecruitmentRules (types/game.ts), normalised
 * here, so the zone, node exception and recruitable types can change later
 * without touching move generation, validation or the interface.
 */
import { PIECE_NAMES, PIECE_TYPES, PLAYER_NAMES, type Player, type PieceType, type RecruitmentRules, type Square } from '../types/game';
import { NUM_SQUARES, rankOf } from './board';

/** Recruitment rules with every default filled in. */
export interface ResolvedRecruitment {
  zoneRanks: number;
  onNodes: boolean;
  types: PieceType[];
  once: boolean;
  sameBoard: boolean;
}

export const DEFAULT_ZONE_RANKS = 2;

/**
 * Normalise recruitment rules from any source (rulesets, saved games, network):
 * the zone depth is clamped to 1-4 ranks and unknown piece types are dropped.
 */
export function resolveRecruitment(r: RecruitmentRules | undefined | null): ResolvedRecruitment | undefined {
  if (!r || typeof r !== 'object') return undefined;
  const depth = Number.isInteger(r.zoneRanks) ? (r.zoneRanks as number) : DEFAULT_ZONE_RANKS;
  const types = Array.isArray(r.types)
    ? PIECE_TYPES.filter((t) => (r.types as unknown[]).includes(t))
    : [...PIECE_TYPES];
  return {
    zoneRanks: Math.min(4, Math.max(1, depth)),
    onNodes: r.onNodes === true,
    types,
    once: r.once === true,
    sameBoard: r.sameBoard === true,
  };
}

/** A stable text key for recruitment rules (ruleset identification). */
export function recruitmentKey(r: RecruitmentRules | undefined): string {
  const x = resolveRecruitment(r);
  return x ? `z${x.zoneRanks}${x.onNodes ? 'n' : ''}${x.once ? 'o' : ''}${x.sameBoard ? 'b' : ''}:${x.types.join('')}` : 'off';
}

/** Is `sq` in `player`'s deployment zone (by rank, either board)? */
export function inDeploymentZone(sq: Square, player: Player, zoneRanks: number): boolean {
  const r = rankOf(sq);
  return player === 0 ? r < zoneRanks : r >= 8 - zoneRanks;
}

/**
 * Per player, a mask of the squares a recruit may ever land on under these
 * rules (zone, minus nodes unless allowed); occupancy is checked at play time.
 * Index: player * 128 + square.
 */
export function buildDeploymentMask(r: ResolvedRecruitment, objMask: Uint8Array): Uint8Array {
  const mask = new Uint8Array(2 * NUM_SQUARES);
  for (const p of [0, 1] as const) {
    for (let sq = 0; sq < NUM_SQUARES; sq++) {
      if (inDeploymentZone(sq, p, r.zoneRanks) && (r.onNodes || !objMask[sq])) mask[p * NUM_SQUARES + sq] = 1;
    }
  }
  return mask;
}

/** "ranks 1 and 2" / "ranks 7 and 8" / "rank 1": a player's zone in words. */
export function zoneRanksText(player: Player, zoneRanks: number): string {
  const ranks = Array.from({ length: zoneRanks }, (_, i) => (player === 0 ? i + 1 : 8 - i)).sort((a, b) => a - b);
  if (ranks.length === 1) return `rank ${ranks[0]}`;
  return `ranks ${ranks.slice(0, -1).join(', ')} and ${ranks[ranks.length - 1]}`;
}

/** The sentence explaining where `player` may deploy. */
export function zoneRuleText(player: Player, r: ResolvedRecruitment): string {
  return `${PLAYER_NAMES[player]} deploys recruits only on ${zoneRanksText(player, r.zoneRanks)} of ${
    r.sameBoard ? 'the board where the piece was captured' : 'either board'
  }${r.onNodes ? '' : ', never on an objective node'}.`;
}

/** "Guard" / "Guards": a reserve entry's name. */
export function reserveLabel(type: PieceType, count: number): string {
  return `${count} ${PIECE_NAMES[type]}${count === 1 ? '' : 's'}`;
}
