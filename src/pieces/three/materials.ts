/**
 * Physically based materials for the two piece sets (shared across all pieces).
 *   Blue   - glazed porcelain body, cobalt enamel, polished brass trim
 *   Purple - lacquered aubergine body, amethyst enamel, polished silver trim
 */
import * as THREE from 'three';
import type { Player } from '../../types/game';
import { TEAM_PALETTES, type Slot } from '../design';

export type TeamMaterials = Record<Slot, THREE.MeshPhysicalMaterial | THREE.MeshStandardMaterial>;

function build(owner: Player): TeamMaterials {
  const pal = TEAM_PALETTES[owner];
  const porcelain = owner === 0;
  return {
    body: new THREE.MeshPhysicalMaterial({
      color: pal.body,
      roughness: porcelain ? 0.34 : 0.3,
      metalness: 0,
      clearcoat: porcelain ? 0.85 : 1,
      clearcoatRoughness: porcelain ? 0.14 : 0.08,
      sheen: porcelain ? 0.15 : 0,
      sheenColor: new THREE.Color('#ffffff'),
    }),
    enamel: new THREE.MeshPhysicalMaterial({
      color: pal.enamel,
      roughness: 0.22,
      metalness: 0.05,
      clearcoat: 1,
      clearcoatRoughness: 0.05,
    }),
    trim: new THREE.MeshStandardMaterial({
      color: pal.trim,
      metalness: 1,
      roughness: porcelain ? 0.3 : 0.24,
    }),
    shade: new THREE.MeshStandardMaterial({ color: pal.shade, roughness: 0.85, metalness: 0 }),
  };
}

const cache: (TeamMaterials | null)[] = [null, null];

export function getTeamMaterials(owner: Player): TeamMaterials {
  return (cache[owner] ??= build(owner));
}

/**
 * Transparent copies for pieces that are fading in or out (captures, shifts).
 * The caller owns the returned materials and must dispose them.
 */
export function cloneFadingMaterials(owner: Player): TeamMaterials {
  const base = getTeamMaterials(owner);
  const out = {} as TeamMaterials;
  for (const slot of Object.keys(base) as Slot[]) {
    const m = base[slot].clone();
    m.transparent = true;
    m.depthWrite = false;
    out[slot] = m;
  }
  return out;
}

export function disposeTeamMaterials(): void {
  for (let i = 0; i < 2; i++) {
    const set = cache[i];
    if (set) for (const m of Object.values(set)) m.dispose();
    cache[i] = null;
  }
}
