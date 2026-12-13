/**
 * Three.js geometry for the sculpted piece set, generated from pieces/design.ts.
 * Parts that share a material are merged, so a piece is drawn with at most four
 * draw calls. Geometries are built once per piece type and shared.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { PieceType } from '../../types/game';
import { PIECE_DESIGNS, type Part, type Pt, type Slot } from '../design';

export type SlotGeometries = Partial<Record<Slot, THREE.BufferGeometry>>;

/*
 * Tessellation budget. A piece is at most ~120 px tall on screen, so these are
 * chosen to keep silhouettes smooth at that size and no finer (about 17k
 * triangles a piece, all geometry indexed so shared vertices are stored once).
 */
const RADIAL = 48;
const PROFILE_SAMPLES = 5;
/** Rings along each horn and segments around it. */
const HORN_SEGMENTS = 64;
const HORN_RADIAL = 12;

/** Smooth the profile the same way the flat renderer does (Catmull-Rom). */
function smoothProfile(points: Pt[]): THREE.Vector2[] {
  if (points.length < 3) return points.map(([r, y]) => new THREE.Vector2(r, y));
  const curve = new THREE.SplineCurve(points.map(([r, y]) => new THREE.Vector2(r, y)));
  const pts = curve.getPoints(Math.max(12, points.length * PROFILE_SAMPLES));
  // Keep the ends exactly on the axis where the profile closes.
  return pts.map((p) => new THREE.Vector2(Math.max(0, p.x), p.y));
}

function kiteShape(w: number, h: number): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, h / 2);
  s.quadraticCurveTo(0, h / 2 + h * 0.1, w / 2, h / 2);
  s.lineTo(w / 2, h * 0.06);
  s.quadraticCurveTo(w * 0.46, -h * 0.3, 0, -h / 2);
  s.quadraticCurveTo(-w * 0.46, -h * 0.3, -w / 2, h * 0.06);
  s.closePath();
  return s;
}

function partGeometries(part: Part): THREE.BufferGeometry[] {
  switch (part.kind) {
    case 'lathe':
      return [new THREE.LatheGeometry(smoothProfile(part.points), RADIAL)];
    case 'band': {
      const g = new THREE.TorusGeometry(part.radius, part.tube, 10, 56);
      g.rotateX(Math.PI / 2);
      g.translate(0, part.y, 0);
      return [g];
    }
    case 'ring': {
      const g = new THREE.TorusGeometry(part.radius, part.tube, 10, 64);
      const n = new THREE.Vector3(...part.normal).normalize();
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n));
      g.translate(0, part.y, 0);
      return [g];
    }
    case 'orb': {
      const g = new THREE.SphereGeometry(part.radius, 32, 20);
      g.translate(0, part.y, 0);
      return [g];
    }
    case 'gem': {
      // Faceted: non-indexed octahedron keeps flat face normals.
      const g = new THREE.OctahedronGeometry(part.radius, 0);
      g.scale(1, part.stretch, 1);
      g.rotateY(Math.PI / 4);
      g.translate(0, part.y, 0);
      g.computeVertexNormals();
      return [g];
    }
    case 'prongs': {
      const out: THREE.BufferGeometry[] = [];
      const [r0, y0] = part.from;
      const [r1, y1] = part.to;
      const rc = Math.max(r0, r1) * 1.08;
      for (let k = 0; k < part.count; k++) {
        const th = (k / part.count) * Math.PI * 2 + Math.PI / part.count;
        const c = Math.cos(th);
        const s = Math.sin(th);
        const curve = new THREE.QuadraticBezierCurve3(
          new THREE.Vector3(r0 * c, y0, r0 * s),
          new THREE.Vector3(rc * c, (y0 + y1) / 2, rc * s),
          new THREE.Vector3(r1 * c, y1, r1 * s),
        );
        out.push(new THREE.TubeGeometry(curve, 18, part.tube, 8, false));
        const tip = new THREE.SphereGeometry(part.tube * 1.5, 10, 8);
        tip.translate(r1 * c, y1, r1 * s);
        out.push(tip);
      }
      return out;
    }
    case 'rod': {
      const g = new THREE.CylinderGeometry(part.radius, part.radius, part.y1 - part.y0, 20);
      g.translate(0, (part.y0 + part.y1) / 2, 0);
      return [g];
    }
    case 'bar': {
      const g = new RoundedBoxGeometry(part.width, part.height, part.depth, 3, part.height * 0.4);
      g.translate(0, part.y, 0);
      return [g];
    }
    case 'blade': {
      const L = part.length;
      const w = part.width;
      const s = new THREE.Shape();
      s.moveTo(0, 0);
      s.bezierCurveTo(w * 0.62, L * 0.06, w * 0.66, L * 0.5, 0, L);
      s.bezierCurveTo(-w * 0.66, L * 0.5, -w * 0.62, L * 0.06, 0, 0);
      const bevel = part.thickness * 0.4;
      const g = new THREE.ExtrudeGeometry(s, {
        depth: part.thickness,
        bevelEnabled: true,
        bevelThickness: bevel,
        bevelSize: bevel * 0.9,
        bevelSegments: 3,
        curveSegments: 28,
      });
      g.translate(0, 0, -part.thickness / 2);
      g.rotateZ(-part.lean);
      g.translate(0, part.base, 0);
      return [g];
    }
    case 'crest': {
      const half = part.length / 2;
      const s = new THREE.Shape();
      s.moveTo(-half, 0);
      s.absellipse(0, 0, half, part.height, Math.PI, 0, true, 0);
      s.lineTo(-half, 0);
      const g = new THREE.ExtrudeGeometry(s, {
        depth: part.thickness,
        bevelEnabled: true,
        bevelThickness: part.thickness * 0.3,
        bevelSize: part.thickness * 0.3,
        bevelSegments: 2,
        curveSegments: 32,
      });
      g.translate(0, part.y, -part.thickness / 2);
      return [g];
    }
    case 'shield':
      // Built by shieldGeometries (two slots); nothing for the generic path.
      return [];
    case 'horns':
      return [-1, 1].flatMap((side) => hornGeometries(part, side));
    case 'eyes':
      return [-1, 1].map((side) => {
        const g = new THREE.SphereGeometry(1, 16, 10);
        g.scale(part.width / 2, part.height / 2, part.height * 0.4);
        // Inner corner (towards the axis) lowered, then turned to sit flush on the round head.
        g.rotateZ(side * part.tilt);
        g.rotateY(Math.atan2(side * part.x, part.z));
        g.translate(side * part.x, part.y, part.z);
        return g;
      });
    case 'windows': {
      const out: THREE.BufferGeometry[] = [];
      const h = part.y1 - part.y0;
      for (let k = 0; k < part.count; k++) {
        const th = (k / part.count) * Math.PI * 2 + Math.PI / part.count;
        const g = new RoundedBoxGeometry(part.width, h, 0.02, 2, 0.008);
        g.rotateY(-th + Math.PI / 2);
        g.translate(Math.cos(th) * (part.radius - 0.004), (part.y0 + part.y1) / 2, Math.sin(th) * (part.radius - 0.004));
        out.push(g);
      }
      return out;
    }
  }
}

/**
 * One curled horn (side -1 = left, 1 = right): a smooth curve through the polar samples,
 * swept by a unit tube whose rings are then scaled to the tapering radius, and a round tip.
 * The root end stays open: it is buried in the head.
 */
function hornGeometries(part: Extract<Part, { kind: 'horns' }>, side: number): THREE.BufferGeometry[] {
  const up = new THREE.Vector3(0, 1, 0);
  // In the horn's plane: `towards` points from the curl to the head, turned `yaw` to the front.
  const towards = new THREE.Vector3(-side * Math.cos(part.yaw), 0, Math.sin(part.yaw));
  const centre = new THREE.Vector3(side * part.x, part.y, part.z);
  const points = part.turns.map(([deg, r]) => {
    const a = THREE.MathUtils.degToRad(deg);
    return centre.clone().addScaledVector(towards, r * Math.cos(a)).addScaledVector(up, -r * Math.sin(a));
  });
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  const tube = new THREE.TubeGeometry(curve, HORN_SEGMENTS, 1, HORN_RADIAL, false);
  const last = part.turns.length - 1;
  const radiusAt = (t: number) => {
    const s = Math.min(last, Math.max(0, t * last));
    const k = Math.min(last - 1, Math.floor(s));
    return part.turns[k][2] + (part.turns[k + 1][2] - part.turns[k][2]) * (s - k);
  };
  const pos = tube.attributes.position as THREE.BufferAttribute;
  const ring = HORN_RADIAL + 1;
  const length = curve.getLength();
  const centreOfRing = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (let i = 0; i <= HORN_SEGMENTS; i++) {
    const u = i / HORN_SEGMENTS;
    const radius = radiusAt(curve.getUtoTmapping(u, u * length));
    curve.getPointAt(u, centreOfRing);
    for (let j = 0; j < ring; j++) {
      v.fromBufferAttribute(pos, i * ring + j).sub(centreOfRing).multiplyScalar(radius).add(centreOfRing);
      pos.setXYZ(i * ring + j, v.x, v.y, v.z);
    }
  }
  const tipEnd = curve.getPointAt(1);
  const tip = new THREE.SphereGeometry(part.turns[last][2], 12, 8);
  tip.translate(tipEnd.x, tipEnd.y, tipEnd.z);
  return [tube, tip];
}

function shieldGeometries(part: Extract<Part, { kind: 'shield' }>): { rim: THREE.BufferGeometry; face: THREE.BufferGeometry } {
  const opts = (depth: number): THREE.ExtrudeGeometryOptions => ({
    depth,
    bevelEnabled: true,
    bevelThickness: depth * 0.35,
    bevelSize: depth * 0.3,
    bevelSegments: 2,
    curveSegments: 20,
  });
  const rim = new THREE.ExtrudeGeometry(kiteShape(part.width, part.height), opts(part.depth));
  const face = new THREE.ExtrudeGeometry(kiteShape(part.width * 0.74, part.height * 0.76), opts(part.depth * 0.6));
  face.translate(0, -part.height * 0.02, part.depth * 0.75);
  for (const g of [rim, face]) {
    g.rotateX(-0.12);
    g.translate(0, part.y, part.z - part.depth * 0.5);
  }
  return { rim, face };
}

function prepare(g: THREE.BufferGeometry): THREE.BufferGeometry {
  // Keep only the attributes every part has, so they can be merged.
  for (const name of Object.keys(g.attributes)) {
    if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
  }
  if (!g.attributes.normal) g.computeVertexNormals();
  // Merging needs every part indexed. Faceted parts (the gem) are non-indexed to
  // keep flat normals: give them an identity index rather than de-indexing
  // everything else, which would store each shared vertex up to six times.
  if (!g.index) {
    const n = g.attributes.position.count;
    const index = new (n > 65535 ? Uint32Array : Uint16Array)(n);
    for (let i = 0; i < n; i++) index[i] = i;
    g.setIndex(new THREE.BufferAttribute(index, 1));
  }
  return g;
}

const cache = new Map<PieceType, SlotGeometries>();

/** Merged geometry per material slot for a piece type (cached, shared). */
export function getPieceGeometries(type: PieceType): SlotGeometries {
  const hit = cache.get(type);
  if (hit) return hit;
  const bySlot: Partial<Record<Slot, THREE.BufferGeometry[]>> = {};
  const add = (slot: Slot, g: THREE.BufferGeometry) => {
    (bySlot[slot] ??= []).push(prepare(g));
  };
  for (const part of PIECE_DESIGNS[type].parts) {
    if (part.kind === 'shield') {
      const { rim, face } = shieldGeometries(part);
      add(part.rimSlot, rim);
      add(part.slot, face);
      continue;
    }
    for (const g of partGeometries(part)) add(part.slot, g);
  }
  const out: SlotGeometries = {};
  for (const [slot, list] of Object.entries(bySlot) as [Slot, THREE.BufferGeometry[]][]) {
    const merged = mergeGeometries(list, false);
    if (merged) {
      merged.computeBoundingSphere();
      out[slot] = merged;
    }
    for (const g of list) g.dispose();
  }
  cache.set(type, out);
  return out;
}

/** Free every cached piece geometry (used when the 3D renderer is torn down for good). */
export function disposePieceGeometries(): void {
  for (const set of cache.values()) for (const g of Object.values(set)) g?.dispose();
  cache.clear();
}
