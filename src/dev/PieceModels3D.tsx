/**
 * The sculpted models of the optional 3D board (pieces/design.ts, built by pieces/three),
 * for the ?gallery design QA view: every piece type of both teams on a Surface stone and
 * a Shadow stone, seen from the 3D board's camera angle and under its lights. Loaded
 * lazily by the gallery, so three.js is only fetched there.
 */
import { Environment, Lightformer } from '@react-three/drei';
import { Canvas } from '@react-three/fiber';
import { useEffect } from 'react';
import * as THREE from 'three';
import type { Slot } from '../pieces/design';
import { getPieceGeometries } from '../pieces/three/geometry';
import { retainPieceResources } from '../pieces/three/lifetime';
import { getTeamMaterials } from '../pieces/three/materials';
import { PIECE_TYPES, type PieceType, type Player } from '../types/game';

// As in Board3D: React Three Fiber 9 creates a THREE.Clock per canvas, which three reports as
// deprecated every time. Drop exactly that notice; every other message reaches the console.
THREE.setConsoleFunction((type: string, message: string, ...params: unknown[]) => {
  if (type === 'warn' && message.startsWith('THREE.Clock: This module has been deprecated')) return;
  const log = (console as unknown as Record<string, (...args: unknown[]) => void>)[type] ?? console.log;
  log(message, ...params);
});

const SLOTS: Slot[] = ['body', 'trim', 'enamel', 'shade'];
/** The 3D board's camera: 55 degrees from straight down, looking from the near (+z) side. */
const CAMERA_POLAR = THREE.MathUtils.degToRad(55);
const CAMERA_DISTANCE = 9.4;
const SPACING = 1.05;
const STONES = [
  { name: 'On a Surface stone', ground: '#dfe6ec' },
  { name: 'On a Shadow stone', ground: '#463c58' },
] as const;

function Model({ type, owner, x, z }: { type: PieceType; owner: Player; x: number; z: number }) {
  const geometries = getPieceGeometries(type);
  const materials = getTeamMaterials(owner);
  return (
    <group position={[x, 0, z]}>
      {SLOTS.map((slot) => (geometries[slot] ? <mesh key={slot} geometry={geometries[slot]} material={materials[slot]} /> : null))}
    </group>
  );
}

function Stage({ ground }: { ground: string }) {
  const width = PIECE_TYPES.length * SPACING + 0.5;
  return (
    <>
      <ambientLight intensity={0.35} />
      <directionalLight position={[3.5, 9, 6]} intensity={1.25} color="#fff3df" />
      <directionalLight position={[-5, 6, -4]} intensity={0.4} color="#dce6ff" />
      <directionalLight position={[0, 1.2, -9]} intensity={0.7} color="#efe6ff" />
      <Environment resolution={256} frames={1}>
        <Lightformer form="rect" intensity={2.2} position={[0, 6, 0]} rotation-x={Math.PI / 2} scale={[10, 6, 1]} />
        <Lightformer form="rect" intensity={1.4} position={[-6, 3, 2]} rotation-y={Math.PI / 2} scale={[6, 3, 1]} color="#fff1dc" />
        <Lightformer form="rect" intensity={0.9} position={[6, 2.5, -1]} rotation-y={-Math.PI / 2} scale={[6, 3, 1]} color="#dfe8ff" />
        <Lightformer form="rect" intensity={0.6} position={[0, 2, 7]} scale={[10, 2, 1]} />
      </Environment>
      <mesh rotation-x={-Math.PI / 2}>
        <planeGeometry args={[width, 2.6]} />
        <meshStandardMaterial color={ground} roughness={0.85} />
      </mesh>
      {([0, 1] as const).map((owner) =>
        PIECE_TYPES.map((type, i) => (
          <Model
            key={`${owner}-${type}`}
            type={type}
            owner={owner}
            x={(i - (PIECE_TYPES.length - 1) / 2) * SPACING}
            // Blue in the near row, Purple behind it, as at the start of a game.
            z={owner === 0 ? 0.6 : -0.6}
          />
        )),
      )}
    </>
  );
}

export default function PieceModels3D() {
  useEffect(() => retainPieceResources(), []);
  return (
    <div className="flex flex-wrap gap-4">
      {STONES.map((stone) => (
        <figure key={stone.name} className="space-y-1">
          <div className="h-[260px] w-[680px] max-w-full overflow-hidden rounded-md bg-elev">
            <Canvas
              frameloop="demand"
              dpr={[1, 2]}
              gl={{ antialias: true, alpha: true }}
              camera={{
                fov: 22,
                near: 0.5,
                far: 60,
                position: [0, CAMERA_DISTANCE * Math.cos(CAMERA_POLAR), CAMERA_DISTANCE * Math.sin(CAMERA_POLAR)],
              }}
              onCreated={({ gl, camera }) => {
                gl.toneMapping = THREE.NeutralToneMapping;
                gl.toneMappingExposure = 1.05;
                camera.lookAt(0, 0.3, 0.35);
              }}
              aria-label={`The seven 3D piece models of both teams, ${stone.name.toLowerCase()}`}
              role="img"
            >
              <Stage ground={stone.ground} />
            </Canvas>
          </div>
          <figcaption className="text-xs text-fg-3">{stone.name}</figcaption>
        </figure>
      ))}
    </div>
  );
}
