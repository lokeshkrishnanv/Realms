/**
 * Procedural board textures (drawn once on a canvas, no image downloads).
 *   Surface - limestone and blue slate squares in a pale ash frame
 *   Shadow  - smoked amethyst stone squares in a dark walnut frame
 * Coordinates are engraved into the frame, oriented for the viewer.
 */
import * as THREE from 'three';
import { FILE_LETTERS } from '../../engine/board';
import type { Dimension } from '../../types/game';

export interface BoardTheme {
  light: string;
  dark: string;
  seam: string;
  frame: string;
  frameGrain: string;
  label: string;
  labelHighlight: string;
  /** Hex for slab sides. */
  slab: string;
}

export const BOARD_THEMES: Record<Dimension, BoardTheme> = {
  0: {
    light: '#dde4e9',
    dark: '#8b9fb3',
    seam: 'rgba(40, 52, 66, 0.22)',
    frame: '#c9ad7d',
    frameGrain: 'rgba(110, 78, 38, 0.16)',
    label: 'rgba(82, 56, 22, 0.78)',
    labelHighlight: 'rgba(255, 243, 220, 0.5)',
    slab: '#b89a6a',
  },
  1: {
    light: '#6e6181',
    dark: '#463b5a',
    seam: 'rgba(14, 8, 22, 0.35)',
    frame: '#3d2e26',
    frameGrain: 'rgba(0, 0, 0, 0.22)',
    label: 'rgba(228, 205, 170, 0.72)',
    labelHighlight: 'rgba(0, 0, 0, 0.45)',
    slab: '#2f231d',
  },
};

/** Tiny seeded PRNG so textures look identical on every load. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shade(hex: string, amount: number): string {
  const c = new THREE.Color(hex);
  c.offsetHSL(0, 0, amount);
  return `#${c.getHexString()}`;
}

function finish(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

/** 8x8 squares. Canvas top = far side of the board. */
export function makeSquaresTexture(dim: Dimension): THREE.CanvasTexture {
  const t = BOARD_THEMES[dim];
  const size = 1024;
  const cell = size / 8;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = rng(dim === 0 ? 1234 : 5678);
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      // Display row 0 is the far rank; colour parity matches makeSquare (A1 dark).
      const dark = (col + (7 - row)) % 2 === 0;
      const base = dark ? t.dark : t.light;
      const x = col * cell;
      const y = row * cell;
      ctx.fillStyle = shade(base, (rand() - 0.5) * 0.025);
      ctx.fillRect(x, y, cell, cell);
      // Stone grain: fine speckle plus a few soft veins.
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, cell, cell);
      ctx.clip();
      for (let i = 0; i < 260; i++) {
        const a = rand() * 0.07;
        ctx.fillStyle = rand() < 0.5 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a})`;
        const s = 1 + rand() * 2;
        ctx.fillRect(x + rand() * cell, y + rand() * cell, s, s);
      }
      const veins = dark ? 2 : 3;
      for (let v = 0; v < veins; v++) {
        ctx.strokeStyle = dark ? `rgba(0,0,0,${0.04 + rand() * 0.05})` : `rgba(255,255,255,${0.08 + rand() * 0.08})`;
        ctx.lineWidth = 0.8 + rand() * 1.6;
        ctx.beginPath();
        const sx = x + rand() * cell;
        const sy = y;
        ctx.moveTo(sx, sy);
        ctx.bezierCurveTo(
          x + rand() * cell,
          y + cell * 0.33,
          x + rand() * cell,
          y + cell * 0.66,
          x + rand() * cell,
          y + cell,
        );
        ctx.stroke();
      }
      ctx.restore();
    }
  }
  // Seams between the inlaid squares.
  ctx.strokeStyle = t.seam;
  ctx.lineWidth = 2;
  for (let i = 1; i < 8; i++) {
    ctx.beginPath();
    ctx.moveTo(i * cell, 0);
    ctx.lineTo(i * cell, size);
    ctx.moveTo(0, i * cell);
    ctx.lineTo(size, i * cell);
    ctx.stroke();
  }
  ctx.lineWidth = 4;
  ctx.strokeRect(1, 1, size - 2, size - 2);
  return finish(canvas);
}

/**
 * The 9 x 9 frame (the inner 8 x 8 is covered by the squares) with engraved
 * coordinates on the near and left edges, readable from the viewer's side.
 */
export function makeFrameTexture(dim: Dimension, flipped: boolean): THREE.CanvasTexture {
  const t = BOARD_THEMES[dim];
  const unit = 112;
  const size = unit * 9;
  const margin = unit / 2;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = rng(dim === 0 ? 4321 : 8765);
  ctx.fillStyle = t.frame;
  ctx.fillRect(0, 0, size, size);
  // Wood grain running around the frame.
  for (let i = 0; i < 420; i++) {
    ctx.strokeStyle = t.frameGrain;
    ctx.globalAlpha = 0.25 + rand() * 0.75;
    ctx.lineWidth = 0.6 + rand() * 1.4;
    const horizontal = rand() < 0.5;
    const p = rand() * size;
    ctx.beginPath();
    if (horizontal) {
      ctx.moveTo(0, p);
      ctx.bezierCurveTo(size * 0.3, p + (rand() - 0.5) * 6, size * 0.7, p + (rand() - 0.5) * 6, size, p + (rand() - 0.5) * 4);
    } else {
      ctx.moveTo(p, 0);
      ctx.bezierCurveTo(p + (rand() - 0.5) * 6, size * 0.3, p + (rand() - 0.5) * 6, size * 0.7, p + (rand() - 0.5) * 4, size);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // Inner bevel line around the playing area.
  ctx.strokeStyle = 'rgba(0,0,0,0.28)';
  ctx.lineWidth = 3;
  ctx.strokeRect(margin - 3, margin - 3, size - 2 * margin + 6, size - 2 * margin + 6);
  // Engraved coordinates.
  ctx.font = `600 ${Math.round(unit * 0.27)}px "IBM Plex Sans Variable", "Segoe UI", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const engrave = (text: string, x: number, y: number) => {
    ctx.fillStyle = t.labelHighlight;
    ctx.fillText(text, x + 1.2, y + 1.2);
    ctx.fillStyle = t.label;
    ctx.fillText(text, x, y);
  };
  for (let i = 0; i < 8; i++) {
    const file = flipped ? 7 - i : i;
    const rankFromBottom = i;
    const rank = flipped ? 7 - rankFromBottom : rankFromBottom;
    const cx = margin + unit * i + unit / 2;
    // Near edge (canvas bottom) - files.
    engrave(FILE_LETTERS[file], cx, size - margin / 2);
    // Left edge - ranks (bottom of canvas is the near rank).
    const cy = size - margin - unit * rankFromBottom - unit / 2;
    engrave(String(rank + 1), margin / 2, cy);
  }
  return finish(canvas);
}

/** Soft radial shadow under the board slab. */
export function makeShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, size * 0.2, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(0,0,0,0.55)');
  g.addColorStop(0.7, 'rgba(0,0,0,0.18)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
