// @vitest-environment jsdom
/**
 * The flat 2D piece set and its renderer (pieces/flatSet, pieces/PieceArt):
 *  - every piece is plain flat SVG: solid fills and outlines, no gradients, filters or shadows;
 *  - the props keep working: labels, selected, shielded, dimmed;
 *  - the contour/rim underlay is painted before the parts, lighter at portrait sizes;
 *  - every piece stands on the same baseline inside the 100 x 100 box;
 *  - every type, the Ram included, has art of its own.
 * And the sculpted 3D models (pieces/design, pieces/three): one per type, inside its square.
 */
import { cleanup, render, screen } from '@testing-library/react';
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { PIECE_DESIGNS } from '../pieces/design';
import { PieceArt } from '../pieces/PieceArt';
import {
  FLAT_OUTLINE,
  FLAT_PALETTES,
  FLAT_PIECES,
  FLAT_RIM,
  FLAT_RIM_DISPLAY,
  FLAT_SHIELD_BADGE,
} from '../pieces/flatSet';
import { disposePieceGeometries, getPieceGeometries } from '../pieces/three/geometry';
import { PIECE_NAMES, PIECE_TYPES, PieceType, type Player } from '../types/game';

afterEach(() => cleanup());

const OWNERS: Player[] = [0, 1];
const paths = (el: Element) => [...el.querySelectorAll('path')];

/** End points of every path command (arc radii and flags skipped). */
function points(d: string): [number, number][] {
  const out: [number, number][] = [];
  for (const seg of d.match(/[A-Za-z][^A-Za-z]*/g) ?? []) {
    const nums = seg.slice(1).trim().split(/[\s,]+/).filter(Boolean).map(Number);
    if (seg[0] === 'A') out.push([nums[5], nums[6]]);
    else for (let i = 0; i + 1 < nums.length; i += 2) out.push([nums[i], nums[i + 1]]);
  }
  return out;
}

describe('flat piece art', () => {
  it('draws every piece of both teams as flat SVG with palette colours only', () => {
    for (const owner of OWNERS) {
      const allowed = new Set(['none', ...Object.values(FLAT_PALETTES[owner])]);
      for (const type of PIECE_TYPES) {
        const { container, unmount } = render(<PieceArt type={type} owner={owner} shielded selected />);
        const svg = container.querySelector('svg')!;
        expect(svg.getAttribute('viewBox')).toBe('0 0 100 100');
        expect(svg.getAttribute('preserveAspectRatio')).toBe('xMidYMid meet');
        expect(svg.outerHTML).not.toMatch(/gradient|filter|url\(|blur|shadow|opacity/i);
        for (const p of paths(svg)) {
          expect(allowed.has(p.getAttribute('fill') ?? 'none')).toBe(true);
          if (p.getAttribute('stroke')) expect(allowed.has(p.getAttribute('stroke')!)).toBe(true);
        }
        unmount();
      }
    }
  });

  it('is labelled "Blue Core" etc. by default, and can be relabelled or hidden', () => {
    render(<PieceArt type={PieceType.Core} owner={0} />);
    const img = screen.getByRole('img', { name: 'Blue Core' });
    expect(img.querySelector('title')?.textContent).toBe('Blue Core');
    cleanup();

    render(<PieceArt type={PieceType.Lancer} owner={1} label="Captured Lancer" />);
    expect(screen.getByRole('img', { name: 'Captured Lancer' })).toBeTruthy();
    cleanup();

    const { container } = render(<PieceArt type={PieceType.Guard} owner={1} label={null} />);
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('role')).toBeNull();
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.querySelector('title')).toBeNull();
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('paints the silhouette underlay first, then every part in order', () => {
    for (const owner of OWNERS) {
      for (const type of PIECE_TYPES) {
        const parts = FLAT_PIECES[type];
        const silhouette = parts.filter((p) => p.silhouette);
        const { container, unmount } = render(<PieceArt type={type} owner={owner} />);
        const drawn = paths(container);
        expect(drawn.length).toBe(silhouette.length + parts.length);
        silhouette.forEach((p, i) => {
          expect(drawn[i].getAttribute('d')).toBe(p.d);
          expect(drawn[i].getAttribute('fill')).toBe('none');
          expect(drawn[i].getAttribute('stroke')).toBe(FLAT_PALETTES[owner].hi);
          expect(Number(drawn[i].getAttribute('stroke-width'))).toBeCloseTo((p.width ?? FLAT_OUTLINE) + 2 * FLAT_RIM);
        });
        parts.forEach((p, i) => expect(drawn[silhouette.length + i].getAttribute('d')).toBe(p.d));
        unmount();
      }
    }
  });

  it('uses the lighter display contour at portrait sizes only', () => {
    const rimOf = (size: string) => {
      const { container, unmount } = render(<PieceArt type={PieceType.Tower} owner={1} size={size} />);
      const w = Number(paths(container)[0].getAttribute('stroke-width'));
      unmount();
      return (w - (FLAT_PIECES[PieceType.Tower][0].width ?? FLAT_OUTLINE)) / 2;
    };
    expect(rimOf('100%')).toBeCloseTo(FLAT_RIM);
    expect(rimOf('40px')).toBeCloseTo(FLAT_RIM);
    expect(rimOf('2.75rem')).toBeCloseTo(FLAT_RIM);
    expect(rimOf('96px')).toBeCloseTo(FLAT_RIM_DISPLAY);
    expect(rimOf('6rem')).toBeCloseTo(FLAT_RIM_DISPLAY);
  });

  it('shows the selected, shielded and dimmed states', () => {
    const { container, rerender } = render(<PieceArt type={PieceType.Warden} owner={0} />);
    const group = () => container.querySelector('svg > g')!;
    const badge = () => paths(container).filter((p) => p.getAttribute('d') === FLAT_SHIELD_BADGE[0].d);
    expect(group().getAttribute('transform')).toBeNull();
    expect(badge()).toHaveLength(0);
    expect(container.querySelector('svg')!.style.opacity).toBe('');

    rerender(<PieceArt type={PieceType.Warden} owner={0} selected shielded dimmed />);
    expect(group().getAttribute('transform')).toBe('translate(0 -4)');
    // The badge is drawn twice: its contour underlay, then the brass shield itself.
    expect(badge()).toHaveLength(2);
    expect(badge()[1].getAttribute('fill')).toBe(FLAT_PALETTES[0].trim);
    expect(screen.getByRole('img', { name: 'Blue Warden, shielded' })).toBeTruthy();
    expect(Number(container.querySelector('svg')!.style.opacity)).toBeCloseTo(0.45);
  });

  it('stands every piece on the same baseline, inside the box', () => {
    const ink = FLAT_OUTLINE / 2 + FLAT_RIM;
    for (const type of PIECE_TYPES) {
      const pts = FLAT_PIECES[type].flatMap((p) => points(p.d));
      const bottom = Math.max(...pts.map(([, y]) => y)) + ink;
      expect(bottom, `${PIECE_NAMES[type]} baseline`).toBeCloseTo(92, 1);
      for (const [x, y] of pts) {
        expect(x - ink).toBeGreaterThanOrEqual(0);
        expect(x + ink).toBeLessThanOrEqual(100);
        expect(y - ink).toBeGreaterThanOrEqual(0);
      }
    }
    // Every piece type has its art.
    expect(Object.keys(FLAT_PIECES).map(Number)).toEqual([...PIECE_TYPES]);
  });

  it('gives every piece type art of its own', () => {
    const arts = PIECE_TYPES.map((t) => JSON.stringify(FLAT_PIECES[t]));
    expect(new Set(arts).size).toBe(PIECE_TYPES.length);
  });

  it('draws the Ram as a team-colour face between two mirrored metal horns, between the Guard and the Warden in height', () => {
    const parts = FLAT_PIECES[PieceType.Ram];
    expect(parts.some((p) => p.fill === 'accent' && p.silhouette)).toBe(true);
    // The two horns: the largest metal shapes, each the other's mirror image.
    const [left, right] = parts
      .filter((p) => p.fill === 'trim')
      .sort((a, b) => points(b.d).length - points(a.d).length)
      .slice(0, 2)
      .map((p) => points(p.d));
    expect(left.length).toBeGreaterThan(20);
    expect(right).toHaveLength(left.length);
    left.forEach(([x, y], i) => {
      expect(100 - x).toBeCloseTo(right[i][0], 1);
      expect(y).toBeCloseTo(right[i][1], 1);
    });
    // Tops measured on the path points (control points included): lower y = taller.
    const top = (type: PieceType) => Math.min(...FLAT_PIECES[type].flatMap((p) => points(p.d).map(([, y]) => y)));
    expect(top(PieceType.Ram)).toBeLessThan(top(PieceType.Guard));
    expect(top(PieceType.Ram)).toBeGreaterThan(top(PieceType.Warden));
  });
});

describe('3D piece models', () => {
  it('builds every piece type a model of its own, inside its square, on a sensible triangle budget', () => {
    expect(new Set(PIECE_TYPES.map((t) => PIECE_DESIGNS[t])).size).toBe(PIECE_TYPES.length);
    for (const type of PIECE_TYPES) {
      const design = PIECE_DESIGNS[type];
      expect(design.type, PIECE_NAMES[type]).toBe(type);
      const box = new THREE.Box3();
      let triangles = 0;
      for (const g of Object.values(getPieceGeometries(type))) {
        if (!g) continue;
        triangles += g.index!.count / 3;
        g.computeBoundingBox();
        box.union(g.boundingBox!);
      }
      expect(triangles, `${PIECE_NAMES[type]} triangles`).toBeLessThan(22000);
      // `height` is the top of the model (the 3D board sizes the piece's hit area by it).
      expect(Math.abs(box.max.y - design.height), `${PIECE_NAMES[type]} height`).toBeLessThan(0.06);
      expect(box.min.y).toBeGreaterThan(-0.01);
      expect(Math.max(-box.min.x, box.max.x, -box.min.z, box.max.z), `${PIECE_NAMES[type]} footprint`).toBeLessThan(0.4);
    }
    disposePieceGeometries();
  });

  it('gives the Ram two mirrored curled horns rising above its head, between the Guard and the Warden in height', () => {
    const horns = PIECE_DESIGNS[PieceType.Ram].parts.find((p) => p.kind === 'horns');
    expect(horns?.slot).toBe('trim');
    expect(PIECE_DESIGNS[PieceType.Ram].height).toBeGreaterThan(PIECE_DESIGNS[PieceType.Guard].height);
    expect(PIECE_DESIGNS[PieceType.Ram].height).toBeLessThan(PIECE_DESIGNS[PieceType.Warden].height);
    const trim = getPieceGeometries(PieceType.Ram).trim!;
    trim.computeBoundingBox();
    const { min, max } = trim.boundingBox!;
    // Symmetric left-right, the horns reaching the top of the piece.
    expect(min.x).toBeCloseTo(-max.x, 2);
    expect(max.y).toBeCloseTo(PIECE_DESIGNS[PieceType.Ram].height, 1);
    disposePieceGeometries();
  });
});
