/**
 * 64-bit Zobrist hashing (two independent 32-bit halves) for position identity.
 *
 * The hash covers everything that defines a "complete game position" for the
 * repetition rule: piece placement (type + owner + square on either board),
 * side to move, each player's remaining shield charge and any active shield,
 * and (when the rules have recruitment) how many pieces of each type each
 * player holds in reserve.
 */
import { NUM_SQUARES } from './board';

let state = 0x2545f491;
function next32(): number {
  // splitmix32 - deterministic so hashes are stable across sessions and workers.
  state = (state + 0x9e3779b9) | 0;
  let z = state;
  z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
  z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
  return (z ^ (z >>> 16)) | 0;
}

function fill(n: number): Int32Array {
  const a = new Int32Array(n);
  for (let i = 0; i < n; i++) a[i] = next32();
  return a;
}

/** Index into the piece key tables. */
export function pieceKeyIndex(owner: number, type: number, sq: number): number {
  return (owner * PIECE_KINDS + type) * NUM_SQUARES + sq;
}

/** Piece types with hash keys (Core..Warden from the brief, plus the Ram). */
const PIECE_KINDS = 7;
export const PIECE_KEYS_LO = fill(2 * PIECE_KINDS * NUM_SQUARES);
export const PIECE_KEYS_HI = fill(2 * PIECE_KINDS * NUM_SQUARES);
export const SIDE_KEY_LO = next32();
export const SIDE_KEY_HI = next32();
/** XORed in while the given player still has their shield charge. */
export const SHIELD_AVAIL_LO = fill(2);
export const SHIELD_AVAIL_HI = fill(2);
/** XORed in while a shield owned by `owner` centred on `sq` is active: index owner * 128 + sq. */
export const SHIELD_ACTIVE_LO = fill(2 * NUM_SQUARES);
export const SHIELD_ACTIVE_HI = fill(2 * NUM_SQUARES);

// Recruitment keys come last, so the keys above keep the values they always had.
/** Most pieces of one type a reserve can hold that get their own key (more share the last). */
export const RESERVE_KEY_COUNTS = 8;
/** Index into the reserve key tables: one key per (holder, type, count >= 1). */
export function reserveKeyIndex(holder: number, type: number, count: number): number {
  return (holder * PIECE_KINDS + type) * RESERVE_KEY_COUNTS + Math.min(count, RESERVE_KEY_COUNTS) - 1;
}
/** XORed in for each (holder, type) whose reserve count is not zero, keyed by the count. */
export const RESERVE_KEYS_LO = fill(2 * PIECE_KINDS * RESERVE_KEY_COUNTS);
export const RESERVE_KEYS_HI = fill(2 * PIECE_KINDS * RESERVE_KEY_COUNTS);

/** Most moves of recharge wait that get their own key (longer waits share the last). */
export const COOLDOWN_KEY_WAITS = 16;
/** Index into the recharge key tables: one key per (player, ability, moves still to wait >= 1). */
export function cooldownKeyIndex(player: number, ability: number, wait: number): number {
  return (player * 3 + ability) * COOLDOWN_KEY_WAITS + Math.min(wait, COOLDOWN_KEY_WAITS) - 1;
}
/** XORed in for each (player, ability) still recharging, keyed by the moves left to wait. */
export const COOLDOWN_KEYS_LO = fill(2 * 3 * COOLDOWN_KEY_WAITS);
export const COOLDOWN_KEYS_HI = fill(2 * 3 * COOLDOWN_KEY_WAITS);

/**
 * When a recruit returns to the board it was captured on, a reserve also records
 * how many of each type were taken on the Shadow (the rest were taken on the
 * Surface): XORed in per (holder, type) with Shadow captures, keyed by their
 * count, with the same indexing as the reserve keys.
 */
export const RESERVE_SHADOW_KEYS_LO = fill(2 * PIECE_KINDS * RESERVE_KEY_COUNTS);
export const RESERVE_SHADOW_KEYS_HI = fill(2 * PIECE_KINDS * RESERVE_KEY_COUNTS);
