/**
 * The 3D board (React Three Fiber). One canvas per dimension.
 *
 *  - A physical board: wooden frame with engraved coordinates, inlaid stone
 *    squares, brass objective inlays, soft contact shadows.
 *  - Sculpted pieces (pieces/three) that glide between squares (Lancers arc
 *    over), lift when selected, settle on landing, sink away when captured and
 *    phase between boards when a Shifter shifts.
 *  - Interaction: click or drag-and-drop with the mouse/touch, or the keyboard
 *    through an accessible (visually hidden) grid of square buttons.
 *  - Renders on demand only: an idle board costs nothing.
 *
 * Game rules are never applied here - every action goes through the store,
 * which validates it with the engine.
 */
import { ContactShadows, Environment, Lightformer } from '@react-three/drei';
import { Canvas, invalidate, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import * as THREE from 'three';
import { previewShieldZone } from '../../engine/abilities';
import { coordName, dimOf, fileOf, makeSquare, mirrorSquare, pushDestination, rankOf, squareLabel } from '../../engine/board';
import type { MoveRecord } from '../../engine/game';
import { useGameView, type PushOption } from '../../hooks/useGame';
import { premoveMarks, recordSquares } from '../../store/powers';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { cloneFadingMaterials, getTeamMaterials, type TeamMaterials } from '../../pieces/three/materials';
import { getPieceGeometries } from '../../pieces/three/geometry';
import { retainPieceResources } from '../../pieces/three/lifetime';
import { PIECE_DESIGNS, type Slot } from '../../pieces/design';
import { useGameStore } from '../../store/gameStore';
import { MoveKind, PIECE_NAMES, PIECE_TYPES, PLAYER_NAMES, PieceType, type Dimension, type Player, type Square } from '../../types/game';
import { PieceCard, type PieceCardAnchor } from '../Piece/PieceCard';
import { pieceDescription } from '../Piece/pieceInfo';
import { BOARD_THEMES, makeFrameTexture, makeShadowTexture, makeSquaresTexture } from './boardTextures';

/*
 * React Three Fiber 9 still creates a THREE.Clock for every canvas, and three
 * r183+ reports that class as deprecated each time. Drop exactly that notice;
 * every other message from three reaches the console unchanged.
 */
THREE.setConsoleFunction((type: string, message: string, ...params: unknown[]) => {
  if (type === 'warn' && message.startsWith('THREE.Clock: This module has been deprecated')) return;
  const log = (console as unknown as Record<string, (...args: unknown[]) => void>)[type] ?? console.log;
  log(message, ...params);
});

/* ------------------------------------------------------------------ */
/* Geometry helpers                                                    */
/* ------------------------------------------------------------------ */

const SLOTS: Slot[] = ['body', 'trim', 'enamel', 'shade'];

/** World (x, z) of a square's centre. z grows towards the viewer. */
function squareToWorld(sq: Square, flipped: boolean): [number, number] {
  const col = flipped ? 7 - fileOf(sq) : fileOf(sq);
  const near = flipped ? 7 - rankOf(sq) : rankOf(sq);
  return [col - 3.5, 3.5 - near];
}

function worldToSquare(x: number, z: number, dim: Dimension, flipped: boolean): Square | -1 {
  const col = Math.floor(x + 4);
  const near = Math.floor(4 - z);
  if (col < 0 || col > 7 || near < 0 || near > 7) return -1;
  return makeSquare(dim, flipped ? 7 - col : col, flipped ? 7 - near : near);
}

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const damp = (a: number, b: number, lambda: number, dt: number) => THREE.MathUtils.damp(a, b, lambda, dt);

const MARKER_LAYER = 1;
/** Piece models are designed at 1 = square width; this makes them chess-set proportioned. */
const PIECE_SCALE = 1.3;
/** Canvas aspect ratio (width / height) for each camera. */
export const BOARD_ASPECT = { angled: 4 / 3, top: 1 } as const;
/** Camera elevation for the angled view, in degrees from straight down. */
const CAMERA_POLAR = 55;

/* ------------------------------------------------------------------ */
/* Shared marker resources                                             */
/* ------------------------------------------------------------------ */

function squareRing(inner: number): THREE.ShapeGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.5, -0.5);
  s.lineTo(0.5, -0.5);
  s.lineTo(0.5, 0.5);
  s.lineTo(-0.5, 0.5);
  s.closePath();
  const h = new THREE.Path();
  h.moveTo(-inner / 2, -inner / 2);
  h.lineTo(-inner / 2, inner / 2);
  h.lineTo(inner / 2, inner / 2);
  h.lineTo(inner / 2, -inner / 2);
  h.closePath();
  s.holes.push(h);
  const g = new THREE.ShapeGeometry(s);
  g.rotateX(-Math.PI / 2);
  return g;
}

function flat<G extends THREE.BufferGeometry>(g: G): G {
  g.rotateX(-Math.PI / 2);
  return g;
}

/** A flat arrow pointing to world -z (up the board in the top view): the push-destination glyph. */
function arrowShape(): THREE.ShapeGeometry {
  const s = new THREE.Shape();
  const shaft = 0.042;
  const head = 0.15;
  const neck = 0.045;
  s.moveTo(-shaft, -0.2);
  s.lineTo(shaft, -0.2);
  s.lineTo(shaft, neck);
  s.lineTo(head, neck);
  s.lineTo(0, 0.22);
  s.lineTo(-head, neck);
  s.lineTo(-shaft, neck);
  s.closePath();
  return flat(new THREE.ShapeGeometry(s));
}

/** A small flat chevron pointing to world -z: the mark on a piece a Ram can push. */
function chevronShape(): THREE.ShapeGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.11, -0.03);
  s.lineTo(0, 0.08);
  s.lineTo(0.11, -0.03);
  s.lineTo(0.11, -0.095);
  s.lineTo(0, 0.015);
  s.lineTo(-0.11, -0.095);
  s.closePath();
  return flat(new THREE.ShapeGeometry(s));
}

const GEO = {
  tile: flat(new THREE.PlaneGeometry(1, 1)),
  outline: squareRing(0.88),
  focus: squareRing(0.8),
  dot: flat(new THREE.CircleGeometry(0.13, 40)),
  dotEdge: flat(new THREE.RingGeometry(0.13, 0.17, 40)),
  captureRing: flat(new THREE.RingGeometry(0.4, 0.475, 56)),
  shiftRing: flat(new THREE.RingGeometry(0.27, 0.32, 56)),
  baseGlow: flat(new THREE.RingGeometry(0.34, 0.44, 56)),
  inlayRing: flat(new THREE.RingGeometry(0.31, 0.38, 64)),
  inlayInner: flat(new THREE.RingGeometry(0.205, 0.225, 64)),
  ripple: flat(new THREE.RingGeometry(0.42, 0.46, 56)),
  pushDisc: flat(new THREE.CircleGeometry(0.3, 48)),
  pushRing: flat(new THREE.RingGeometry(0.28, 0.305, 48)),
  pushArrow: arrowShape(),
  pushedChevron: chevronShape(),
  dome: new THREE.SphereGeometry(1, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2),
  hit: new THREE.CylinderGeometry(0.36, 0.36, 1, 14),
};
GEO.dome.scale(1.5, 0.95, 1.5);

/* ------------------------------------------------------------------ */
/* Pieces                                                              */
/* ------------------------------------------------------------------ */

function PieceModel({ type, materials }: { type: PieceType; materials: TeamMaterials }) {
  const geos = getPieceGeometries(type);
  return (
    <>
      {SLOTS.map((slot) =>
        geos[slot] ? <mesh key={slot} geometry={geos[slot]} material={materials[slot]} raycast={() => null} /> : null,
      )}
    </>
  );
}

interface PieceProps {
  id: number;
  type: PieceType;
  owner: Player;
  square: Square;
  flipped: boolean;
  selected: boolean;
  /** World point the piece follows while being dragged. */
  drag: { x: number; z: number } | null;
  /** Arriving through a dimension shift (fades in from above). */
  arriving: boolean;
  jumps: boolean;
  /** Animate (false with reduced motion or animations turned off: pieces snap into place). */
  motion: boolean;
  onPointerDown: (e: ThreeEvent<PointerEvent>, square: Square) => void;
  onPointerMove: (e: ThreeEvent<PointerEvent>) => void;
  onPointerUp: (e: ThreeEvent<PointerEvent>) => void;
  /** Mouse hover over the piece (null when the pointer leaves it). */
  onHover: (id: number | null) => void;
}

const Piece3D = memo(function Piece3D(props: PieceProps) {
  const { type, owner, square, flipped, selected, drag, arriving, jumps, motion } = props;
  const group = useRef<THREE.Group>(null!);
  const [fading, setFading] = useState<TeamMaterials | null>(() => (arriving && motion ? cloneFadingMaterials(owner) : null));
  const st = useRef({
    x: 0,
    z: 0,
    fromX: 0,
    fromZ: 0,
    toX: 0,
    toZ: 0,
    t: 1,
    dur: 0.3,
    arc: 0,
    lift: 0,
    settle: 0,
    appear: arriving && motion ? 0 : 1,
    init: false,
  });

  useLayoutEffect(() => {
    const s = st.current;
    const [tx, tz] = squareToWorld(square, flipped);
    if (!s.init || !motion) {
      s.x = s.fromX = s.toX = tx;
      s.z = s.fromZ = s.toZ = tz;
      s.t = 1;
      s.init = true;
    } else if (tx !== s.toX || tz !== s.toZ) {
      const dist = Math.hypot(tx - s.x, tz - s.z);
      s.fromX = s.x;
      s.fromZ = s.z;
      s.toX = tx;
      s.toZ = tz;
      s.t = 0;
      s.dur = Math.min(0.5, 0.2 + dist * 0.07);
      s.arc = jumps ? 0.42 : 0.05 + dist * 0.015;
    }
    invalidate();
  }, [square, flipped, jumps, motion]);

  useEffect(() => {
    if (!fading) return;
    return () => {
      for (const m of Object.values(fading)) m.dispose();
    };
  }, [fading]);

  useFrame((_, delta) => {
    const s = st.current;
    const dt = Math.min(delta, 0.05);
    let busy = false;
    let arcY = 0;
    if (drag) {
      s.x = motion ? damp(s.x, drag.x, 28, dt) : drag.x;
      s.z = motion ? damp(s.z, drag.z, 28, dt) : drag.z;
      busy = motion;
    } else if (s.t < 1) {
      s.t = Math.min(1, s.t + dt / s.dur);
      const e = easeInOut(s.t);
      s.x = THREE.MathUtils.lerp(s.fromX, s.toX, e);
      s.z = THREE.MathUtils.lerp(s.fromZ, s.toZ, e);
      arcY = s.arc * Math.sin(Math.PI * s.t);
      if (s.t >= 1) s.settle = 1;
      busy = true;
    } else if (Math.abs(s.x - s.toX) > 1e-3 || Math.abs(s.z - s.toZ) > 1e-3) {
      // Returning after a cancelled drag.
      s.x = motion ? damp(s.x, s.toX, 18, dt) : s.toX;
      s.z = motion ? damp(s.z, s.toZ, 18, dt) : s.toZ;
      if (Math.abs(s.x - s.toX) < 2e-3 && Math.abs(s.z - s.toZ) < 2e-3) {
        s.x = s.toX;
        s.z = s.toZ;
        s.settle = 1;
      }
      busy = true;
    }
    const liftTarget = drag ? 0.32 : selected ? 0.11 : 0;
    s.lift = motion ? damp(s.lift, liftTarget, 16, dt) : liftTarget;
    if (Math.abs(s.lift - liftTarget) > 1e-3) busy = true;
    if (!motion) s.settle = 0;
    let settleY = 0;
    if (s.settle > 0) {
      s.settle = Math.max(0, s.settle - dt / 0.24);
      settleY = -0.022 * Math.sin(Math.PI * (1 - s.settle));
      busy = true;
    }
    let appearY = 0;
    if (s.appear < 1) {
      s.appear = Math.min(1, s.appear + dt / 0.5);
      appearY = (1 - easeInOut(s.appear)) * 0.85;
      if (fading) for (const m of Object.values(fading)) m.opacity = easeInOut(s.appear);
      if (s.appear >= 1) {
        setFading(null);
        s.settle = 1;
      }
      busy = true;
    }
    group.current.position.set(s.x, arcY + s.lift + settleY + appearY, s.z);
    if (busy) invalidate();
  });

  const height = PIECE_DESIGNS[type].height;
  return (
    <group ref={group} scale={PIECE_SCALE}>
      <PieceModel type={type} materials={fading ?? getTeamMaterials(owner)} />
      <mesh
        geometry={GEO.hit}
        scale={[1, height, 1]}
        position={[0, height / 2, 0]}
        visible={false}
        onPointerDown={(e) => props.onPointerDown(e, square)}
        onPointerMove={props.onPointerMove}
        onPointerUp={props.onPointerUp}
        // Hover cards are for mouse and pen; on touch the selection panel explains the piece.
        onPointerOver={(e) => e.pointerType !== 'touch' && props.onHover(props.id)}
        onPointerOut={() => props.onHover(null)}
        // The piece handles its own clicks; don't let them reach the board surface below.
        onClick={(e) => e.stopPropagation()}
      />
    </group>
  );
});

/** A captured piece sinking into the board, or a Shifter leaving for the other board. */
function Ghost({ type, owner, x, z, mode }: { type: PieceType; owner: Player; x: number; z: number; mode: 'capture' | 'depart' }) {
  const group = useRef<THREE.Group>(null!);
  const materials = useMemo(() => cloneFadingMaterials(owner), [owner]);
  const t = useRef(0);
  const [done, setDone] = useState(false);
  useEffect(() => () => Object.values(materials).forEach((m) => m.dispose()), [materials]);
  useEffect(() => invalidate(), []);
  useFrame((_, delta) => {
    if (done) return;
    t.current = Math.min(1, t.current + Math.min(delta, 0.05) / (mode === 'capture' ? 0.42 : 0.5));
    const k = easeInOut(t.current);
    for (const m of Object.values(materials)) m.opacity = 1 - k;
    if (mode === 'capture') {
      group.current.position.set(x, -0.18 * k, z);
      group.current.rotation.z = 0.25 * k;
    } else {
      group.current.position.set(x, 0.85 * k, z);
    }
    if (t.current >= 1) setDone(true);
    else invalidate();
  });
  if (done) return null;
  return (
    <group ref={group} position={[x, 0, z]} scale={PIECE_SCALE}>
      <PieceModel type={type} materials={materials} />
    </group>
  );
}

/* ------------------------------------------------------------------ */
/* Board                                                               */
/* ------------------------------------------------------------------ */

function BoardBody({ dim, flipped, lightTheme }: { dim: Dimension; flipped: boolean; lightTheme: boolean }) {
  const squares = useMemo(() => makeSquaresTexture(dim), [dim]);
  const frame = useMemo(() => makeFrameTexture(dim, flipped), [dim, flipped]);
  const shadow = useMemo(() => makeShadowTexture(), []);
  const slab = useMemo(() => {
    const g = new THREE.BoxGeometry(9.1, 0.42, 9.1);
    g.translate(0, -0.21, 0);
    return g;
  }, []);
  const theme = BOARD_THEMES[dim];
  useEffect(
    () => () => {
      squares.dispose();
      frame.dispose();
      shadow.dispose();
      slab.dispose();
    },
    [squares, frame, shadow, slab],
  );
  return (
    <group>
      <mesh geometry={slab} raycast={() => null}>
        <meshStandardMaterial color={theme.slab} roughness={0.55} metalness={0} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.0005, 0]} raycast={() => null}>
        <planeGeometry args={[9.1, 9.1]} />
        <meshPhysicalMaterial map={frame} roughness={0.48} clearcoat={0.35} clearcoatRoughness={0.4} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.0015, 0]} raycast={() => null}>
        <planeGeometry args={[8, 8]} />
        <meshPhysicalMaterial map={squares} roughness={0.5} clearcoat={0.25} clearcoatRoughness={0.3} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0.25, -0.43, 0.35]} raycast={() => null}>
        <planeGeometry args={[12.5, 12.5]} />
        {/* The table shadow is lighter on the paper theme. */}
        <meshBasicMaterial map={shadow} transparent opacity={lightTheme ? 0.4 : 1} depthWrite={false} />
      </mesh>
    </group>
  );
}

const BRASS = new THREE.MeshStandardMaterial({ color: '#c39c4c', metalness: 1, roughness: 0.3 });

function Inlays({ objectives, flipped, owners }: { objectives: Square[]; flipped: boolean; owners: (Player | -1)[] }) {
  return (
    <group>
      {objectives.map((sq, i) => {
        const [x, z] = squareToWorld(sq, flipped);
        const owner = owners[i];
        return (
          <group key={sq} position={[x, 0.003, z]}>
            <mesh geometry={GEO.inlayRing} material={BRASS} raycast={() => null} />
            <mesh geometry={GEO.inlayInner} material={BRASS} raycast={() => null} />
            {/* Flat brass diamond set into the stone, pointing along the files. */}
            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.0008, 0]} raycast={() => null}>
              <circleGeometry args={[0.13, 4]} />
              <meshStandardMaterial color="#d8b562" metalness={1} roughness={0.25} />
            </mesh>
            {owner !== -1 && (
              <mesh geometry={GEO.baseGlow} position={[0, 0.002, 0]} layers={MARKER_LAYER} raycast={() => null}>
                <meshBasicMaterial color={owner === 0 ? '#5f8ee8' : '#a879ea'} transparent opacity={0.55} depthWrite={false} />
              </mesh>
            )}
          </group>
        );
      })}
    </group>
  );
}

/** A square overlay on the marker layer (not seen by the contact-shadow camera). */
function Mark({
  geometry,
  x,
  z,
  color,
  opacity,
  y = 0.006,
  rotation = 0,
}: {
  geometry: THREE.BufferGeometry;
  x: number;
  z: number;
  color: string;
  opacity: number;
  y?: number;
  /** Turn about the vertical axis (radians), for directional glyphs. */
  rotation?: number;
}) {
  return (
    <mesh geometry={geometry} position={[x, y, z]} rotation-y={rotation} layers={MARKER_LAYER} raycast={() => null}>
      <meshBasicMaterial color={color} transparent opacity={opacity} depthWrite={false} />
    </mesh>
  );
}

/**
 * The part of a marker that a piece standing in front of its square hides: drawn
 * over that piece (depth test inverted, so only where something is in front) in a
 * two-tone style that reads on both the porcelain and the aubergine pieces. The
 * angled camera puts the square behind a piece - often the selected piece's own
 * forward destination - under the piece's silhouette.
 */
function Occluded({
  geometry,
  edge,
  x,
  z,
  color,
  opacity,
  y = 0.006,
  rotation = 0,
}: {
  geometry: THREE.BufferGeometry;
  edge?: THREE.BufferGeometry;
  x: number;
  z: number;
  color: string;
  opacity: number;
  y?: number;
  rotation?: number;
}) {
  return (
    <group position={[x, y, z]} rotation-y={rotation}>
      {edge && (
        <mesh geometry={edge} layers={MARKER_LAYER} raycast={() => null} renderOrder={10}>
          <meshBasicMaterial color="#10141a" transparent opacity={0.62} depthWrite={false} depthFunc={THREE.GreaterDepth} />
        </mesh>
      )}
      <mesh geometry={geometry} layers={MARKER_LAYER} raycast={() => null} renderOrder={11}>
        <meshBasicMaterial color={color} transparent opacity={opacity} depthWrite={false} depthFunc={THREE.GreaterDepth} />
      </mesh>
    </group>
  );
}

function Ripple({ x, z, color }: { x: number; z: number; color: string }) {
  const mesh = useRef<THREE.Mesh>(null!);
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.6, depthWrite: false }), [color]);
  const t = useRef(0);
  useEffect(() => () => mat.dispose(), [mat]);
  useEffect(() => invalidate(), []);
  useFrame((_, d) => {
    if (t.current >= 1) return;
    t.current = Math.min(1, t.current + Math.min(d, 0.05) / 0.5);
    const k = easeInOut(t.current);
    mesh.current.scale.setScalar(0.85 + k * 0.35);
    mat.opacity = 0.55 * (1 - k);
    if (t.current < 1) invalidate();
  });
  return <mesh ref={mesh} geometry={GEO.ripple} material={mat} position={[x, 0.007, z]} layers={MARKER_LAYER} raycast={() => null} />;
}

function ShieldDome({ x, z, owner, motion }: { x: number; z: number; owner: Player; motion: boolean }) {
  const group = useRef<THREE.Group>(null!);
  const t = useRef(motion ? 0 : 1);
  useEffect(() => invalidate(), []);
  useFrame((_, d) => {
    if (t.current >= 1) return;
    t.current = Math.min(1, t.current + Math.min(d, 0.05) / 0.45);
    group.current.scale.setScalar(0.2 + 0.8 * easeInOut(t.current));
    if (t.current < 1) invalidate();
  });
  const color = owner === 0 ? '#7ea6f2' : '#b993f0';
  return (
    <group ref={group} position={[x, 0.004, z]} scale={motion ? 0.2 : 1}>
      <mesh geometry={GEO.dome} layers={MARKER_LAYER} raycast={() => null}>
        <meshPhysicalMaterial color={color} transparent opacity={0.13} roughness={0.1} clearcoat={1} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} layers={MARKER_LAYER} raycast={() => null}>
        <ringGeometry args={[1.44, 1.5, 72]} />
        <meshBasicMaterial color={color} transparent opacity={0.6} depthWrite={false} />
      </mesh>
    </group>
  );
}

/* ------------------------------------------------------------------ */
/* Scene                                                               */
/* ------------------------------------------------------------------ */

/** Points that must stay in view: the frame, the slab's near edge and the tops of far pieces. */
const FIT_POINTS = (() => {
  const pts: THREE.Vector3[] = [];
  for (const x of [-4.55, 4.55]) {
    for (const z of [-4.55, 4.55]) pts.push(new THREE.Vector3(x, 0, z));
    pts.push(new THREE.Vector3(x, -0.42, 4.55));
    pts.push(new THREE.Vector3(x * 0.82, 1.25, -3.6));
  }
  return pts;
})();

/**
 * Place the camera so the whole board fits the canvas with a small margin.
 * Searches the distance and recentres the aim point; works for any aspect.
 */
function fitCamera(camera: THREE.PerspectiveCamera, aspect: number, view: 'angled' | 'top'): void {
  camera.aspect = aspect;
  camera.fov = view === 'top' ? 26 : 24;
  const polar = THREE.MathUtils.degToRad(CAMERA_POLAR);
  const dir = view === 'top' ? new THREE.Vector3(0, 1, 0.0001).normalize() : new THREE.Vector3(0, Math.cos(polar), Math.sin(polar));
  camera.up.set(0, view === 'top' ? 0 : 1, view === 'top' ? -1 : 0);
  const target = new THREE.Vector3(0, 0, view === 'top' ? 0 : 0.25);
  const ndc = new THREE.Vector3();
  const margin = 0.975;
  const place = (dist: number) => {
    camera.position.copy(target).addScaledVector(dir, dist);
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
  };
  const extent = () => {
    let minY = Infinity;
    let maxY = -Infinity;
    let maxX = 0;
    for (const p of FIT_POINTS) {
      ndc.copy(p).project(camera);
      maxX = Math.max(maxX, Math.abs(ndc.x));
      minY = Math.min(minY, ndc.y);
      maxY = Math.max(maxY, ndc.y);
    }
    return { maxX, minY, maxY };
  };
  let dist = 24;
  for (let pass = 0; pass < 3; pass++) {
    let lo = 6;
    let hi = 80;
    for (let i = 0; i < 26; i++) {
      const mid = (lo + hi) / 2;
      place(mid);
      const e = extent();
      if (e.maxX <= margin && e.minY >= -margin && e.maxY <= margin) hi = mid;
      else lo = mid;
    }
    dist = hi;
    place(dist);
    // Recentre vertically: move the aim point along the camera's up direction.
    const e = extent();
    const offset = (e.maxY + e.minY) / 2;
    if (Math.abs(offset) < 0.01) break;
    const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    const worldPerNdc = dist * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    target.addScaledVector(up, offset * worldPerNdc);
  }
  place(dist);
}

function CameraRig({ flipped, view }: { flipped: boolean; view: 'angled' | 'top' }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const size = useThree((s) => s.size);
  useLayoutEffect(() => {
    camera.layers.enable(MARKER_LAYER);
    fitCamera(camera, size.width / Math.max(1, size.height), view);
    invalidate();
  }, [camera, size, view, flipped]);
  return null;
}

interface DragState {
  pointerId: number;
  from: Square;
  id: number;
  startX: number;
  startY: number;
  active: boolean;
  point: { x: number; z: number } | null;
  /** A marked destination hidden behind the pressed piece: where a tap (no drag) goes. */
  tapTarget: Square | -1;
}

const PLANE = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const HIT = new THREE.Vector3();

/** The piece the player is pointing at or has keyboard focus on, anchored in canvas pixels. */
type PieceCardInfo = PieceCardAnchor & { id: number };

function Scene({
  dim,
  onReady,
  focusSquare,
  onCard,
}: {
  dim: Dimension;
  onReady: () => void;
  focusSquare: Square | null;
  onCard: (card: PieceCardInfo | null) => void;
}) {
  const pos = useGameStore((s) => s.match.position);
  const records = useGameStore((s) => s.match.records);
  const settings = useGameStore((s) => s.settings);
  const humanColor = useGameStore((s) => s.humanColor);
  const view = useGameView();
  const flipped = settings.orientToPlayer && humanColor === 1;
  const camView = settings.camera3d;
  const lightTheme =
    settings.theme === 'light' ||
    (settings.theme === 'system' && typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-color-scheme: light)').matches);
  // Reduced motion (system setting) or Settings > Animations off: no tweens or effects.
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const motion = settings.animations && !reducedMotion;
  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const [hover, setHover] = useState<Square | null>(null);
  const readySent = useRef(false);
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const size = useThree((s) => s.size);
  const [hoverId, setHoverId] = useState<number | null>(null);
  const onPieceHover = useCallback((id: number | null) => setHoverId(id), []);

  // Development aid for automated browser tests: where does a square appear on screen?
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const w = window as unknown as { __realms3d?: Record<number, (sq: Square) => { x: number; y: number }> };
    w.__realms3d ??= {};
    w.__realms3d[dim] = (sq: Square) => {
      const [x, z] = squareToWorld(sq, flipped);
      const v = new THREE.Vector3(x, 0.02, z).project(camera);
      const r = gl.domElement.getBoundingClientRect();
      return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
    };
  }, [camera, gl, dim, flipped]);

  useFrame(() => {
    if (!readySent.current) {
      readySent.current = true;
      requestAnimationFrame(onReady);
    }
  });

  const { selection, lastRecord, activeShield, owners } = view;
  // Pointing at a special-power button previews it here as well.
  const abilityPreview = useGameStore((s) => s.abilityPreview);
  // The piece the Shift power would move: a selected piece through the Shifter gate, or the Shifter.
  const previewShift = abilityPreview === 'shift' && view.shiftPlan ? { from: view.shiftPlan.from, to: view.shiftPlan.to } : null;
  const previewZone =
    abilityPreview === 'shield' ? previewShieldZone(pos, humanColor, view.shieldWarden ?? undefined).filter((sq) => dimOf(sq) === dim) : [];
  // Recruitment: deployment squares in recruit mode, or while the player points at "Recruit".
  const recruitShown = view.recruit && (view.recruit.active || abilityPreview === 'recruit') ? view.recruit : null;
  // Ram pushes: the selected Ram's, or every push while the player points at "Push".
  const pushPreview = abilityPreview === 'push';
  const pushList: PushOption[] = (
    pushPreview ? view.pushes : selection?.own && settings.showLegalMoves ? Array.from(selection.pushes.values()) : []
  ).filter((p) => dimOf(p.dest) === dim);
  /** Rotation about the vertical axis that turns the push glyphs (drawn pointing to -z) from the Ram towards the destination. */
  const pushTurn = (p: PushOption) => {
    const [fx, fz] = squareToWorld(p.from, flipped);
    const [tx, tz] = squareToWorld(p.dest, flipped);
    return Math.atan2(-(tx - fx), -(tz - fz));
  };
  const objectives = Array.from(pos.objectives).filter((o) => dimOf(o) === dim);
  const objectiveOwners = Array.from(pos.objectives)
    .map((o, i) => ({ o, owner: owners[i] }))
    .filter((e) => dimOf(e.o) === dim)
    .map((e) => e.owner);
  const pieces = pos.livePieces().filter((p) => dimOf(p.square) === dim);
  const humanTurn = view.isHumanTurn;
  const marker = dim === 0 ? '#1f3550' : '#f2e9ff';
  const markerOpacity = dim === 0 ? 0.42 : 0.4;
  const accent = '#d7b15c';

  // Pointer handling -------------------------------------------------
  const pointToSquare = (e: ThreeEvent<PointerEvent>): Square | -1 => {
    if (!e.ray.intersectPlane(PLANE, HIT)) return -1;
    return worldToSquare(HIT.x, HIT.z, dim, flipped);
  };

  /**
   * With the angled camera a piece hides part of the square behind it - often the
   * selected piece's own forward destination. Those markers are drawn through the
   * piece, and a press on a piece over a marked destination means that destination,
   * unless the piece is itself a destination or another of the player's pieces
   * (pressing those selects them, as before).
   */
  const coveredTarget = (e: ThreeEvent<PointerEvent>, square: Square): Square | -1 => {
    if (!selection?.own || !humanTurn) return -1;
    const behind = pointToSquare(e);
    // A push destination lies straight behind the piece being pushed, so from the angled camera that very
    // piece covers it. Its arrow is drawn over the piece: a press there pushes (a press on its base captures).
    if (behind !== -1 && selection.pushes.get(behind)?.target === square) return behind;
    if (selection.targets.has(square)) return -1;
    const occ = pos.board[square];
    if (occ >= 0 && pos.pOwner[occ] === humanColor && square !== selection.square) return -1;
    // Push destinations count too: the store turns a Ram's move there into the push.
    return behind !== -1 && behind !== square && (selection.targets.has(behind) || selection.pushes.has(behind)) ? behind : -1;
  };

  const onPieceDown = (e: ThreeEvent<PointerEvent>, square: Square) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    // Pressing dismisses the piece card; it returns when the pointer moves onto a piece again.
    setHoverId(null);
    const occ = pos.board[square];
    const own = occ >= 0 && pos.pOwner[occ] === humanColor;
    const covered = coveredTarget(e, square);
    if (!own || !humanTurn) {
      if (covered !== -1 && selection) useGameStore.getState().attemptMove(selection.square, covered);
      else useGameStore.getState().selectSquare(square);
      return;
    }
    (e.target as unknown as Element).setPointerCapture?.(e.pointerId);
    const d: DragState = {
      pointerId: e.pointerId,
      from: square,
      id: occ,
      startX: e.nativeEvent.clientX,
      startY: e.nativeEvent.clientY,
      active: false,
      point: null,
      tapTarget: covered,
    };
    dragRef.current = d;
    setDrag(d);
  };

  const onPieceMove = (e: ThreeEvent<PointerEvent>) => {
    const d = dragRef.current;
    if (!d || e.pointerId !== d.pointerId) return;
    if (!d.active && Math.hypot(e.nativeEvent.clientX - d.startX, e.nativeEvent.clientY - d.startY) < 6) return;
    if (!d.active) {
      d.active = true;
      useGameStore.getState().selectPiece(d.from);
    }
    if (e.ray.intersectPlane(PLANE, HIT)) {
      d.point = { x: THREE.MathUtils.clamp(HIT.x, -4.2, 4.2), z: THREE.MathUtils.clamp(HIT.z, -4.2, 4.2) };
      const sq = worldToSquare(HIT.x, HIT.z, dim, flipped);
      setHover(sq === -1 ? null : sq);
    }
    setDrag({ ...d });
    invalidate();
  };

  const onPieceUp = (e: ThreeEvent<PointerEvent>) => {
    const d = dragRef.current;
    if (!d || e.pointerId !== d.pointerId) return;
    (e.target as unknown as Element).releasePointerCapture?.(e.pointerId);
    dragRef.current = null;
    setDrag(null);
    setHover(null);
    const store = useGameStore.getState();
    if (!d.active) {
      // A click on the piece (or on a marked destination it hides).
      if (d.tapTarget !== -1) store.attemptMove(d.from, d.tapTarget);
      else store.selectSquare(d.from);
      return;
    }
    const to = pointToSquare(e);
    if (to === -1 || to === d.from) return; // dropped back or off the board
    const occ = pos.board[to];
    if (occ >= 0 && pos.pOwner[occ] === humanColor) {
      store.selectPiece(to);
      return;
    }
    store.attemptMove(d.from, to);
  };

  const onBoardClick = (e: ThreeEvent<MouseEvent>) => {
    if (e.button !== 0 || e.delta > 6) return;
    e.stopPropagation();
    setHoverId(null);
    if (!e.ray.intersectPlane(PLANE, HIT)) return;
    const sq = worldToSquare(HIT.x, HIT.z, dim, flipped);
    if (sq !== -1) useGameStore.getState().selectSquare(sq);
  };

  const onBoardMove = (e: ThreeEvent<PointerEvent>) => {
    if (dragRef.current) return;
    const sq = pointToSquare(e);
    const next = sq === -1 ? null : sq;
    if (next !== hover) {
      setHover(next);
      invalidate();
    }
  };

  // Effects of the last move on this board ----------------------------
  const rec: MoveRecord | null = settings.showLastMove ? lastRecord : null;
  // From and to, plus where a pushed piece landed.
  const lastSquares: Square[] =
    rec && rec.kind !== MoveKind.Pass && rec.kind !== MoveKind.Shield ? recordSquares(rec).filter((sq) => dimOf(sq) === dim) : [];
  // Where the moving piece came to rest (a pushed piece lands one square beyond the Ram's target).
  const landing = rec ? (rec.kind === MoveKind.Push ? pushDestination(rec.from, rec.to) : rec.to) : -1;
  // The planned move's squares on this board.
  const planned = view.premove ? premoveMarks(view.premove) : null;
  const plannedSquares: Square[] = planned
    ? [...new Set([planned.piece, planned.landing])].filter((sq): sq is Square => sq !== null && dimOf(sq) === dim)
    : [];
  // A shifted piece fades in on its new board; so does a recruit on its deployment square.
  const arrivingId =
    lastRecord && (lastRecord.kind === MoveKind.Shift || lastRecord.kind === MoveKind.Recruit) && dimOf(lastRecord.to) === dim
      ? lastRecord.pieceId
      : -1;

  // Piece card: what the hovered (or keyboard-focused) piece is and does --------
  const focusId = focusSquare !== null && dimOf(focusSquare) === dim ? pos.board[focusSquare] : -1;
  // A hovered piece that was captured or shifted away never sends pointer-out: ignore it.
  const hoverLive = hoverId !== null && pieces.some((p) => p.id === hoverId) ? hoverId : null;
  const wantId = drag?.active ? null : (hoverLive ?? (focusId >= 0 ? focusId : null));
  const [cardId, setCardId] = useState<number | null>(null);
  const cardShown = useRef(false);
  useEffect(() => {
    if (wantId === null) {
      cardShown.current = false;
      setCardId(null);
      return;
    }
    // A short delay before the first card so it never flickers while the pointer
    // crosses the board; once one is open, moving to another piece swaps at once.
    const delay = cardShown.current ? 0 : hoverLive !== null ? 420 : 150;
    const t = setTimeout(() => {
      cardShown.current = true;
      setCardId(wantId);
    }, delay);
    return () => clearTimeout(t);
  }, [wantId, hoverLive]);
  const cardPiece = cardId !== null ? (pieces.find((p) => p.id === cardId) ?? null) : null;
  // The selected piece is already described by the selection panel.
  const card = cardPiece && selection?.square !== cardPiece.square ? cardPiece : null;
  useEffect(() => {
    if (!card) {
      onCard(null);
      return;
    }
    const [x, z] = squareToWorld(card.square, flipped);
    const top = new THREE.Vector3(x, PIECE_DESIGNS[card.type].height * PIECE_SCALE + 0.04, z).project(camera);
    const near = new THREE.Vector3(x, 0, z + 0.5).project(camera);
    onCard({
      id: card.id,
      type: card.type,
      owner: card.owner,
      square: card.square,
      x: ((top.x + 1) / 2) * size.width,
      top: ((1 - top.y) / 2) * size.height,
      bottom: ((1 - near.y) / 2) * size.height,
    });
    // card is re-derived every render; its identity is (id, square).
  }, [card?.id, card?.square, card?.type, card?.owner, flipped, camera, camView, size.width, size.height, onCard]);
  useEffect(() => () => onCard(null), [onCard]);

  return (
    <>
      <CameraRig flipped={flipped} view={camView} />
      <ambientLight intensity={0.35} />
      <directionalLight position={[3.5, 9, 6]} intensity={1.25} color="#fff3df" />
      <directionalLight position={[-5, 6, -4]} intensity={0.4} color="#dce6ff" />
      {/* Low rim light from behind: outlines dark lacquer against dark squares. Kept low so
          its reflection on the board surface does not reach the camera. */}
      <directionalLight position={[0, 1.2, -9]} intensity={dim === 1 ? 0.95 : 0.5} color="#efe6ff" />
      <Environment resolution={256} frames={1}>
        <Lightformer form="rect" intensity={2.2} position={[0, 6, 0]} rotation-x={Math.PI / 2} scale={[10, 6, 1]} />
        <Lightformer form="rect" intensity={1.4} position={[-6, 3, 2]} rotation-y={Math.PI / 2} scale={[6, 3, 1]} color="#fff1dc" />
        <Lightformer form="rect" intensity={0.9} position={[6, 2.5, -1]} rotation-y={-Math.PI / 2} scale={[6, 3, 1]} color="#dfe8ff" />
        <Lightformer form="rect" intensity={0.6} position={[0, 2, 7]} scale={[10, 2, 1]} />
      </Environment>

      <BoardBody dim={dim} flipped={flipped} lightTheme={lightTheme} />
      <Inlays objectives={objectives} flipped={flipped} owners={objectiveOwners} />

      {/* Interaction surface over the squares. */}
      <mesh
        rotation-x={-Math.PI / 2}
        position={[0, 0.01, 0]}
        visible={false}
        onClick={onBoardClick}
        onPointerMove={onBoardMove}
        onPointerLeave={() => {
          setHover(null);
          invalidate();
        }}
      >
        <planeGeometry args={[8, 8]} />
      </mesh>

      {/* Markers */}
      {lastSquares.map((sq) => {
        const [x, z] = squareToWorld(sq, flipped);
        return <Mark key={`last-${sq}`} geometry={GEO.tile} x={x} z={z} color="#f0cf7a" opacity={0.26} y={0.004} />;
      })}
      {/* The planned move (during the AI's turn): the acting piece's square and where it lands, tinted and ringed in brass. */}
      {plannedSquares.map((sq) => {
        const [x, z] = squareToWorld(sq, flipped);
        return (
          <group key={`plan-${sq}`}>
            <Mark geometry={GEO.tile} x={x} z={z} color={accent} opacity={0.3} y={0.0045} />
            <Mark geometry={GEO.pushRing} x={x} z={z} color={accent} opacity={0.95} />
          </group>
        );
      })}
      {selection && dimOf(selection.square) === dim && (() => {
        const [x, z] = squareToWorld(selection.square, flipped);
        return (
          <>
            <Mark geometry={GEO.tile} x={x} z={z} color={accent} opacity={0.22} y={0.005} />
            <Mark geometry={GEO.outline} x={x} z={z} color={accent} opacity={0.9} />
          </>
        );
      })()}
      {selection &&
        settings.showLegalMoves &&
        Array.from(selection.targets.keys())
          .filter((sq) => dimOf(sq) === dim)
          .map((sq) => {
            const [x, z] = squareToWorld(sq, flipped);
            const isShift = selection.shiftTarget === sq;
            const capture = pos.board[sq] >= 0;
            if (isShift)
              return (
                <group key={`t-${sq}`}>
                  <Mark geometry={GEO.shiftRing} x={x} z={z} color={accent} opacity={0.95} />
                  <Occluded geometry={GEO.shiftRing} x={x} z={z} color={accent} opacity={0.95} />
                </group>
              );
            if (capture) return <Mark key={`t-${sq}`} geometry={GEO.captureRing} x={x} z={z} color={marker} opacity={0.6} />;
            return (
              <group key={`t-${sq}`}>
                <Mark geometry={GEO.dot} x={x} z={z} color={marker} opacity={markerOpacity} />
                <Occluded geometry={GEO.dot} edge={GEO.dotEdge} x={x} z={z} color="#ffffff" opacity={0.92} />
              </group>
            );
          })}
      {pushList.map((p) => {
        const [x, z] = squareToWorld(p.dest, flipped);
        const turn = pushTurn(p);
        return (
          <group key={`push-${p.from}-${p.dest}`}>
            <Mark geometry={GEO.pushDisc} x={x} z={z} color={marker} opacity={0.14} />
            <Mark geometry={GEO.pushRing} x={x} z={z} color={marker} opacity={0.5} />
            <Mark geometry={GEO.pushArrow} x={x} z={z} color={marker} opacity={0.82} y={0.0065} rotation={turn} />
            <Occluded geometry={GEO.pushArrow} edge={GEO.pushRing} x={x} z={z} color="#ffffff" opacity={0.92} rotation={turn} />
          </group>
        );
      })}
      {pushList.map((p) => {
        // The piece that would be pushed: a small chevron at its edge, pointing where it would go.
        const [x, z] = squareToWorld(p.target, flipped);
        const turn = pushTurn(p);
        const ox = -Math.sin(turn) * 0.36;
        const oz = -Math.cos(turn) * 0.36;
        return (
          <group key={`pushed-${p.from}-${p.target}`}>
            <Mark geometry={GEO.pushedChevron} x={x + ox} z={z + oz} color={marker} opacity={0.85} rotation={turn} />
            <Occluded geometry={GEO.pushedChevron} x={x + ox} z={z + oz} color="#ffffff" opacity={0.9} rotation={turn} />
          </group>
        );
      })}
      {recruitShown &&
        Array.from(recruitShown.targets.keys())
          .filter((sq) => dimOf(sq) === dim)
          .map((sq) => {
            const [x, z] = squareToWorld(sq, flipped);
            return (
              <group key={`deploy-${sq}`}>
                <Mark geometry={GEO.pushDisc} x={x} z={z} color={accent} opacity={0.2} />
                <Mark geometry={GEO.pushRing} x={x} z={z} color={accent} opacity={0.85} />
              </group>
            );
          })}
      {pushPreview &&
        Array.from(new Set(pushList.map((p) => p.from))).map((sq) => {
          const [x, z] = squareToWorld(sq, flipped);
          return <Mark key={`pr-${sq}`} geometry={GEO.outline} x={x} z={z} color={accent} opacity={0.9} />;
        })}
      {selection?.own &&
        selection.shieldPreview
          .filter((sq) => dimOf(sq) === dim)
          .map((sq) => {
            const [x, z] = squareToWorld(sq, flipped);
            return <Mark key={`sp-${sq}`} geometry={GEO.outline} x={x} z={z} color={accent} opacity={0.35} />;
          })}
      {previewZone.map((sq) => {
        const [x, z] = squareToWorld(sq, flipped);
        return <Mark key={`ap-${sq}`} geometry={GEO.outline} x={x} z={z} color={accent} opacity={0.55} />;
      })}
      {previewShift && dimOf(previewShift.from) === dim && (() => {
        const [x, z] = squareToWorld(previewShift.from, flipped);
        return <Mark geometry={GEO.outline} x={x} z={z} color={accent} opacity={0.9} />;
      })()}
      {previewShift && dimOf(previewShift.to) === dim && (() => {
        const [x, z] = squareToWorld(previewShift.to, flipped);
        return (
          <>
            <Mark geometry={GEO.shiftRing} x={x} z={z} color={accent} opacity={0.95} />
            <Occluded geometry={GEO.shiftRing} x={x} z={z} color={accent} opacity={0.95} />
          </>
        );
      })()}
      {hover !== null &&
        (drag?.active ||
          (selection && (selection.targets.has(hover) || selection.pushes.has(hover))) ||
          (recruitShown?.active && recruitShown.targets.has(hover))) && (() => {
        const [x, z] = squareToWorld(hover, flipped);
        return (
          <>
            <Mark geometry={GEO.outline} x={x} z={z} color="#ffffff" opacity={0.6} y={0.007} />
            {!drag?.active && <Occluded geometry={GEO.outline} x={x} z={z} color={accent} opacity={0.9} y={0.007} />}
          </>
        );
      })()}
      {focusSquare !== null && dimOf(focusSquare) === dim && (() => {
        const [x, z] = squareToWorld(focusSquare, flipped);
        return <Mark geometry={GEO.focus} x={x} z={z} color={accent} opacity={1} y={0.008} />;
      })()}
      {selection && dimOf(selection.square) !== dim && (() => {
        // Ghost outline of the selected piece's coordinate on this board.
        const [x, z] = squareToWorld(mirrorSquare(selection.square), flipped);
        return <Mark geometry={GEO.outline} x={x} z={z} color="#ffffff" opacity={0.18} />;
      })()}
      {activeShield && dimOf(activeShield.center) === dim && (() => {
        const [x, z] = squareToWorld(activeShield.center, flipped);
        return <ShieldDome key={`dome-${records.length}`} x={x} z={z} owner={activeShield.owner} motion={motion} />;
      })()}
      {motion && rec && rec.kind !== MoveKind.Pass && rec.kind !== MoveKind.Shield && dimOf(landing) === dim && (() => {
        const [x, z] = squareToWorld(landing, flipped);
        return <Ripple key={`rip-${rec.ply}`} x={x} z={z} color={rec.player === 0 ? '#8fb2f2' : '#c4a4f2'} />;
      })()}

      {/* Pieces */}
      {pieces.map((p) => (
        <Piece3D
          key={p.id}
          id={p.id}
          type={p.type}
          owner={p.owner}
          square={p.square}
          flipped={flipped}
          selected={selection?.square === p.square}
          drag={drag && drag.active && drag.id === p.id ? drag.point : null}
          arriving={p.id === arrivingId}
          jumps={p.type === PieceType.Lancer}
          motion={motion}
          onPointerDown={onPieceDown}
          onPointerMove={onPieceMove}
          onPointerUp={onPieceUp}
          onHover={onPieceHover}
        />
      ))}
      {motion && lastRecord?.captured && dimOf(lastRecord.to) === dim && (() => {
        const [x, z] = squareToWorld(lastRecord.to, flipped);
        return (
          <Ghost
            key={`cap-${lastRecord.ply}`}
            type={lastRecord.captured.type}
            owner={lastRecord.captured.owner}
            x={x}
            z={z}
            mode="capture"
          />
        );
      })()}
      {motion && lastRecord && lastRecord.kind === MoveKind.Shift && dimOf(lastRecord.from) === dim && (() => {
        const [x, z] = squareToWorld(lastRecord.from, flipped);
        return (
          <Ghost key={`dep-${lastRecord.ply}`} type={lastRecord.pieceType as PieceType} owner={lastRecord.player} x={x} z={z} mode="depart" />
        );
      })()}

      <ContactShadows position={[0, 0.0025, 0]} scale={9} resolution={768} blur={2.4} far={1.3} opacity={0.62} color="#000000" />
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Accessible keyboard layer                                           */
/* ------------------------------------------------------------------ */

function KeyboardGrid({ dim, flipped, onFocusSquare }: { dim: Dimension; flipped: boolean; onFocusSquare: (sq: Square | null) => void }) {
  const pos = useGameStore((s) => s.match.position);
  const selectSquare = useGameStore((s) => s.selectSquare);
  const view = useGameView();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const descId = useId();
  const order: Square[] = [];
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const file = flipped ? 7 - col : col;
      const rank = flipped ? row : 7 - row;
      order.push(makeSquare(dim, file, rank));
    }
  }
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const row = Math.floor(index / 8);
    const col = index % 8;
    let next = -1;
    if (e.key === 'ArrowUp' && row > 0) next = index - 8;
    else if (e.key === 'ArrowDown' && row < 7) next = index + 8;
    else if (e.key === 'ArrowLeft' && col > 0) next = index - 1;
    else if (e.key === 'ArrowRight' && col < 7) next = index + 1;
    if (next >= 0) {
      e.preventDefault();
      refs.current[next]?.focus();
    }
  };
  return (
    <div className="sr-only" role="group" aria-label={`${dim === 0 ? 'Surface' : 'Shadow'} board`}>
      {/* What each piece type does, referenced by the squares it stands on. */}
      {PIECE_TYPES.map((t) => (
        <span key={t} id={`${descId}-${t}`}>
          {pieceDescription(t, pos.rules)}
        </span>
      ))}
      {order.map((sq, i) => {
        const occ = pos.board[sq];
        const target = view.selection?.targets.has(sq);
        const deploy = view.recruit?.active && view.recruit.targets.has(sq);
        const push = view.selection?.pushes.get(sq);
        const pushed = view.selection ? Array.from(view.selection.pushes.values()).find((p) => p.target === sq) : undefined;
        const label = `${squareLabel(sq)}${occ >= 0 ? `, ${PLAYER_NAMES[pos.pOwner[occ]]} ${PIECE_NAMES[pos.pType[occ]]}` : ''}${
          pos.rules.objectives.includes(sq) ? ', objective node' : ''
        }${target ? ', legal destination' : ''}${
          push ? `, push destination for the ${PIECE_NAMES[pos.pType[pos.board[push.target]]]} on ${coordName(push.target)}` : ''
        }${pushed ? `, can be pushed to ${coordName(pushed.dest)}` : ''}${
          deploy ? `, deploy the recruited ${PIECE_NAMES[view.recruit!.type]} here` : ''
        }`;
        return (
          <button
            key={sq}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            data-square={sq}
            aria-label={label}
            aria-describedby={occ >= 0 ? `${descId}-${pos.pType[occ]}` : undefined}
            aria-pressed={view.selection?.square === sq}
            onFocus={() => onFocusSquare(sq)}
            onBlur={() => onFocusSquare(null)}
            onKeyDown={(e) => onKey(e, i)}
            onClick={() => selectSquare(sq)}
          />
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Public component                                                    */
/* ------------------------------------------------------------------ */

export interface Board3DProps {
  dimension: Dimension;
  onReady?: () => void;
}

function Board3DImpl({ dimension, onReady }: Board3DProps) {
  const flipped = useGameStore((s) => s.settings.orientToPlayer && s.humanColor === 1);
  const cameraView = useGameStore((s) => s.settings.camera3d);
  const [focusSquare, setFocusSquare] = useState<Square | null>(null);
  const [ready, setReady] = useState(false);
  const [card, setCard] = useState<PieceCardInfo | null>(null);
  // Shared piece geometry and materials live while any 3D board is mounted.
  useEffect(() => retainPieceResources(), []);

  return (
    <div
      className="relative w-full select-none"
      style={{ touchAction: 'none', aspectRatio: String(BOARD_ASPECT[cameraView]) }}
    >
      {!ready && <div className="skeleton absolute inset-[3%]" aria-hidden />}
      <Canvas
        frameloop="demand"
        dpr={[1, 2]}
        gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
        camera={{ fov: 30, near: 0.5, far: 80, position: [0, 14, 12] }}
        onCreated={({ gl }) => {
          gl.toneMapping = THREE.NeutralToneMapping;
          gl.toneMappingExposure = 1.05;
        }}
        style={{ opacity: ready ? 1 : 0, transition: 'opacity 260ms ease-out' }}
        aria-hidden
      >
        <Scene
          dim={dimension}
          focusSquare={focusSquare}
          onCard={setCard}
          onReady={() => {
            setReady(true);
            onReady?.();
          }}
        />
      </Canvas>
      {card && ready && <PieceCard key={card.id} anchor={card} />}
      <KeyboardGrid dim={dimension} flipped={flipped} onFocusSquare={setFocusSquare} />
    </div>
  );
}

export const Board3D = memo(Board3DImpl);
export default Board3D;
