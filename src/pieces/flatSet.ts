/**
 * The flat 2D piece set ("Turned classic"), drawn by pieces/PieceArt everywhere a
 * piece appears outside the optional 3D board (which keeps the sculpted models of
 * pieces/design.ts).
 *
 * Flat like a good online chess set: solid fills and one crisp outline, with no
 * gradients, shading, glows or shadows. Every piece stands in a 100 x 100 box on the
 * same baseline (y = 92, outline and rim included) on one shared body (a two-tier
 * plinth, a waisted skirt and a metal collar), and one bold head carries its
 * identity, so each type reads from its silhouette alone down to 22 px:
 *
 *  CORE     the tallest: a crown whose two points flank a large gem
 *  GUARD    the shortest and plainest: a domed helm with a bold T visor
 *  TOWER    a beacon: a steep roof and finial over a lantern room with one lit window
 *  LANCER   the one asymmetric piece: a forward-leaning lance with a swallowtail pennant
 *  SHIFTER  an orb inside a tilted ring
 *  WARDEN   a hooded sentinel behind a broad, square-shouldered shield
 *  RAM      the pusher: a ram's head, its long face between two thick curled horns
 *
 * Blue is the light side (porcelain body, cobalt, brass) in a dark-navy contour that
 * holds on the pale Surface squares. Purple is the dark side (aubergine body,
 * amethyst, silver): a dark line wrapped in a pale lilac rim that holds on the dark
 * Shadow squares. The bodies differ in lightness, not only hue, so the teams also
 * separate in greyscale and for colour-blind players.
 *
 * Drawing (see PieceArt): parts are painted in order, back to front. Parts marked
 * `silhouette` form the outer shape; before any part is painted, each of them is
 * first stroked in the `hi` colour at its own width plus 2 x FLAT_RIM, which gives
 * Blue its heavier outer contour and Purple its rim.
 */
import { PieceType } from '../types/game';

/** Colour roles of a palette. */
export type FlatRole = 'fill' | 'edge' | 'accent' | 'trim' | 'shade' | 'hi';

/** Six flat colours per team. */
export interface FlatPalette {
  /** The body: porcelain (Blue) or aubergine (Purple). */
  readonly fill: string;
  /** The outline of every part, and the dark details filled with it (the Shifter's ring gap, the Ram's eyes). */
  readonly edge: string;
  /** The team colour on each head: cobalt (Blue) or amethyst (Purple). */
  readonly accent: string;
  /** Metal: brass (Blue) or silver (Purple). */
  readonly trim: string;
  /** A second flat tone of the accent (the gem's other facet). */
  readonly shade: string;
  /** The contrast tone: the silhouette contour/rim and the Warden's face opening. */
  readonly hi: string;
}

/** One flat shape. Stroked shapes use round joins and caps unless `cap` says otherwise. */
export interface FlatPart {
  /** SVG path data in viewBox units (absolute commands). */
  readonly d: string;
  /** Fill colour; omitted = not filled. */
  readonly fill?: FlatRole;
  /** Stroke colour; omitted = not stroked. */
  readonly stroke?: FlatRole;
  /** Stroke width in viewBox units (default FLAT_OUTLINE). */
  readonly width?: number;
  /** Line cap of the stroke (default round). */
  readonly cap?: 'butt';
  /** Part of the outer silhouette: it also gets the contour/rim underlay. */
  readonly silhouette?: true;
}

export const FLAT_VIEWBOX = '0 0 100 100';
/** The one outline weight of every part. */
export const FLAT_OUTLINE = 3.1;
/** Interior details (visor, window, face) use this lighter line so they stay open at small sizes. */
export const FLAT_DETAIL = 2.55;
/** How far the silhouette underlay (contour or rim) reaches beyond the outline, at board sizes. */
export const FLAT_RIM = 2;
/** The lighter underlay for large portraits, where the board weight would look heavy. */
export const FLAT_RIM_DISPLAY = 1.45;

/** Palettes by player: 0 = Blue (light side), 1 = Purple (dark side). */
export const FLAT_PALETTES: readonly [FlatPalette, FlatPalette] = [
  // Blue: porcelain, cobalt and brass in a dark-navy contour
  {
    fill: '#f6f8fc',
    edge: '#0e1526',
    accent: '#2c5fd4',
    trim: '#c9a24f',
    shade: '#86a9f2',
    hi: '#0e1526',
  },
  // Purple: aubergine, amethyst and silver with a pale lilac rim
  {
    fill: '#3a1d58',
    edge: '#120a1c',
    accent: '#b98cf5',
    trim: '#c7ccd8',
    shade: '#dccafc',
    hi: '#e2d6fa',
  },
];

/** The shapes of every piece type, back to front. */
export const FLAT_PIECES: Readonly<Record<PieceType, readonly FlatPart[]>> = {
  // CORE: the most important piece: the tallest, on the widest plinth. A brass/silver crown whose two points flank a large two-tone gem.
  [PieceType.Core]: [
    { d: 'M50 77.53 L30.89 77.53 L30.89 74.8 C38.17 69.96 39.99 64.77 38.63 57.51 L50 57.51 L61.38 57.51 C60.01 64.77 61.83 69.96 69.11 74.8 L69.11 77.53 L50 77.53 Z', fill: 'fill', stroke: 'edge', silhouette: true },
    { d: 'M50 9.74 L64.56 26.12 L50 44.77 L35.44 26.12 Z', fill: 'accent', silhouette: true },
    { d: 'M50 9.74 L64.56 26.12 L50 44.77 Z', fill: 'shade' },
    { d: 'M50 9.74 L64.56 26.12 L50 44.77 L35.44 26.12 Z', stroke: 'edge' },
    { d: 'M50 53.87 L37.72 53.87 L33.62 39.31 L28.16 19.75 L41.36 35.67 L42.72 39.31 L50 39.31 L57.28 39.31 L58.65 35.67 L71.84 19.75 L66.38 39.31 L62.29 53.87 L50 53.87 Z', fill: 'trim', stroke: 'edge', silhouette: true },
    { d: 'M36.35 57.51 L63.65 57.51 Q66.84 57.51 66.84 54.33 Q66.84 51.14 63.65 51.14 L36.35 51.14 Q33.17 51.14 33.17 54.33 Q33.17 57.51 36.35 57.51 Z', fill: 'trim', stroke: 'edge', silhouette: true },
    { d: 'M50 88.45 L24.52 88.45 Q21.79 88.45 21.79 85.72 L21.79 83.9 Q21.79 81.17 24.52 81.17 L27.71 81.17 L27.71 77.53 Q27.71 74.8 30.44 74.8 L50 74.8 L69.57 74.8 Q72.3 74.8 72.3 77.53 L72.3 81.17 L75.48 81.17 Q78.21 81.17 78.21 83.9 L78.21 85.72 Q78.21 88.45 75.48 88.45 L50 88.45 Z', fill: 'fill', stroke: 'edge', silhouette: true },
  ],
  // GUARD: the humblest: the shortest, on the narrowest plinth. A plain domed helm with a bold T-shaped visor.
  [PieceType.Guard]: [
    { d: 'M50 77.53 L34.53 77.53 L34.53 74.8 C37.72 72.51 39.53 70.05 37.72 66.61 L50 66.61 L62.29 66.61 C60.47 70.05 62.29 72.51 65.47 74.8 L65.47 77.53 L50 77.53 Z', fill: 'fill', stroke: 'edge', silhouette: true },
    { d: 'M50 62.06 L33.17 62.06 L33.62 42.95 C34.08 32.94 41.36 29.3 50 29.3 C58.65 29.3 65.93 32.94 66.38 42.95 L66.84 62.06 L50 62.06 Z', fill: 'fill', stroke: 'edge', silhouette: true },
    { d: 'M50 56.15 Q45.91 56.15 45.91 52.96 L45.91 48.41 L40.67 48.41 Q36.81 48.41 36.81 44.54 Q36.81 40.68 40.67 40.68 L50 40.68 L59.33 40.68 Q63.2 40.68 63.2 44.54 Q63.2 48.41 59.33 48.41 L54.1 48.41 L54.1 52.96 Q54.1 56.15 50 56.15 Z', fill: 'accent', stroke: 'edge', width: FLAT_DETAIL },
    { d: 'M37.26 66.61 L62.74 66.61 Q65.93 66.61 65.93 63.43 Q65.93 60.24 62.74 60.24 L37.26 60.24 Q34.08 60.24 34.08 63.43 Q34.08 66.61 37.26 66.61 Z', fill: 'trim', stroke: 'edge', silhouette: true },
    { d: 'M50 88.45 L28.16 88.45 Q25.43 88.45 25.43 85.72 L25.43 83.9 Q25.43 81.17 28.16 81.17 L31.35 81.17 L31.35 77.53 Q31.35 74.8 34.08 74.8 L50 74.8 L65.93 74.8 Q68.66 74.8 68.66 77.53 L68.66 81.17 L71.84 81.17 Q74.57 81.17 74.57 83.9 L74.57 85.72 Q74.57 88.45 71.84 88.45 L50 88.45 Z', fill: 'fill', stroke: 'edge', silhouette: true },
  ],
  // TOWER: a beacon for the straight-line mover: a steep roof and finial over a lantern room with one lit window, on a wide gallery.
  [PieceType.Tower]: [
    { d: 'M50 77.53 L31.8 77.53 L31.8 74.8 C36.81 70.98 38.63 66.88 37.26 61.15 L50 61.15 L62.74 61.15 C61.38 66.88 63.2 70.98 68.2 74.8 L68.2 77.53 L50 77.53 Z', fill: 'fill', stroke: 'edge', silhouette: true },
    { d: 'M37.26 56.6 L62.74 56.6 L62.74 37.49 Q62.74 35.67 60.92 35.67 L39.08 35.67 Q37.26 35.67 37.26 37.49 L37.26 56.6 Z', fill: 'fill', stroke: 'edge', silhouette: true },
    { d: 'M43.63 52.05 L43.63 45.23 A6.37 6.37 0 0 1 56.37 45.23 L56.37 52.05 Z', fill: 'accent', stroke: 'edge', width: FLAT_DETAIL },
    { d: 'M31.35 39.31 L50 20.66 L68.66 39.31 Z', fill: 'trim', stroke: 'edge', silhouette: true },
    { d: 'M45.27 17.02 A4.73 4.73 0 1 0 54.73 17.02 A4.73 4.73 0 1 0 45.27 17.02 Z', fill: 'trim', stroke: 'edge', silhouette: true },
    { d: 'M34.53 61.15 L65.47 61.15 Q68.66 61.15 68.66 57.97 Q68.66 54.78 65.47 54.78 L34.53 54.78 Q31.35 54.78 31.35 57.97 Q31.35 61.15 34.53 61.15 Z', fill: 'trim', stroke: 'edge', silhouette: true },
    { d: 'M50 88.45 L25.43 88.45 Q22.7 88.45 22.7 85.72 L22.7 83.9 Q22.7 81.17 25.43 81.17 L28.62 81.17 L28.62 77.53 Q28.62 74.8 31.35 74.8 L50 74.8 L68.66 74.8 Q71.39 74.8 71.39 77.53 L71.39 81.17 L74.57 81.17 Q77.3 81.17 77.3 83.9 L77.3 85.72 Q77.3 88.45 74.57 88.45 L50 88.45 Z', fill: 'fill', stroke: 'edge', silhouette: true },
  ],
  // LANCER: the one asymmetric piece (like the knight in chess): a lance leaning forward with a swallowtail pennant streaming back.
  [PieceType.Lancer]: [
    { d: 'M50 77.53 L33.17 77.53 L33.17 74.8 C38.17 71.74 39.99 68.47 39.08 63.88 L50 63.88 L60.92 63.88 C60.01 68.47 61.83 71.74 66.84 74.8 L66.84 77.53 L50 77.53 Z', fill: 'fill', stroke: 'edge', silhouette: true },
    { d: 'M52.48 36.7 Q38.83 34.88 23.36 38.97 L32.01 46.91 L22.13 54.75 Q37.6 51.11 50.34 52.02 Z', fill: 'accent', stroke: 'edge', silhouette: true },
    { d: 'M48.88 62.38 L53.19 31.75 L61.29 32.89 L56.99 63.53 Z', fill: 'trim', stroke: 'edge', silhouette: true },
    { d: 'M56.73 35.92 L48.21 24.61 L60.15 11.59 L68.04 27.4 Z', fill: 'trim', stroke: 'edge', silhouette: true },
    { d: 'M50.99 30.98 L63.61 32.75 L62.85 38.16 L50.24 36.38 Z', fill: 'fill', stroke: 'edge', silhouette: true },
    { d: 'M37.26 63.88 L62.74 63.88 Q65.93 63.88 65.93 60.7 Q65.93 57.51 62.74 57.51 L37.26 57.51 Q34.08 57.51 34.08 60.7 Q34.08 63.88 37.26 63.88 Z', fill: 'trim', stroke: 'edge', silhouette: true },
    { d: 'M50 88.45 L26.8 88.45 Q24.07 88.45 24.07 85.72 L24.07 83.9 Q24.07 81.17 26.8 81.17 L29.98 81.17 L29.98 77.53 Q29.98 74.8 32.71 74.8 L50 74.8 L67.29 74.8 Q70.02 74.8 70.02 77.53 L70.02 81.17 L73.21 81.17 Q75.94 81.17 75.94 83.9 L75.94 85.72 Q75.94 88.45 73.21 88.45 L50 88.45 Z', fill: 'fill', stroke: 'edge', silhouette: true },
  ],
  // SHIFTER: an orb inside a tilted ring, the piece that crosses between the boards. The whole ring is drawn behind the
  // orb (its gap filled with the outline colour), then the stretch of its front half that crosses the orb is drawn again
  // on top, on the same ellipse, so the band turns its ends without a seam. The front trim runs a little past the front
  // outline so the two ends meet with no visible join.
  [PieceType.Shifter]: [
    { d: 'M50 77.53 L33.17 77.53 L33.17 74.8 C38.17 72 39.99 69 39.08 64.79 L50 64.79 L60.92 64.79 C60.01 69 61.83 72 66.84 74.8 L66.84 77.53 L50 77.53 Z', fill: 'fill', stroke: 'edge', silhouette: true },
    { d: 'M43.63 61.15 L56.37 61.15 L56.37 47.5 L43.63 47.5 L43.63 61.15 Z', fill: 'fill', stroke: 'edge', silhouette: true },
    { d: 'M23.02 43.01 A28.21 8.65 -17 0 1 76.98 26.52 A28.21 8.65 -17 0 1 23.02 43.01 Z', fill: 'edge', stroke: 'edge', width: 11.2, silhouette: true },
    { d: 'M23.02 43.01 A28.21 8.65 -17 0 1 76.98 26.52 A28.21 8.65 -17 0 1 23.02 43.01 Z', stroke: 'trim', width: 5 },
    { d: 'M32.71 34.76 A17.29 17.29 0 1 0 67.29 34.76 A17.29 17.29 0 1 0 32.71 34.76 Z', fill: 'accent', stroke: 'edge', silhouette: true },
    { d: 'M27.9 46.04 A28.21 8.65 -17 0 0 74.63 31.76', stroke: 'edge', width: 11.2, cap: 'butt' },
    { d: 'M26.86 45.8 A28.21 8.65 -17 0 0 75.36 30.98', stroke: 'trim', width: 5, cap: 'butt' },
    { d: 'M37.26 64.79 L62.74 64.79 Q65.93 64.79 65.93 61.61 Q65.93 58.42 62.74 58.42 L37.26 58.42 Q34.08 58.42 34.08 61.61 Q34.08 64.79 37.26 64.79 Z', fill: 'trim', stroke: 'edge', silhouette: true },
    { d: 'M50 88.45 L26.8 88.45 Q24.07 88.45 24.07 85.72 L24.07 83.9 Q24.07 81.17 26.8 81.17 L29.98 81.17 L29.98 77.53 Q29.98 74.8 32.71 74.8 L50 74.8 L67.29 74.8 Q70.02 74.8 70.02 77.53 L70.02 81.17 L73.21 81.17 Q75.94 81.17 75.94 83.9 L75.94 85.72 Q75.94 88.45 73.21 88.45 L50 88.45 Z', fill: 'fill', stroke: 'edge', silhouette: true },
  ],
  // WARDEN: a hooded sentinel behind a broad, square-shouldered shield: the shield it raises once per match.
  [PieceType.Warden]: [
    { d: 'M50 77.53 L32.71 77.53 L32.71 74.8 C38.17 72 39.99 69 39.08 64.79 L50 64.79 L60.92 64.79 C60.01 69 61.83 72 67.29 74.8 L67.29 77.53 L50 77.53 Z', fill: 'fill', stroke: 'edge', silhouette: true },
    { d: 'M50 61.15 L36.81 61.15 C35.44 51.14 35.44 42.04 37.72 34.76 C39.99 26.57 44.54 20.66 50 17.47 C55.46 20.66 60.01 26.57 62.29 34.76 C64.56 42.04 64.56 51.14 63.2 61.15 L50 61.15 Z', fill: 'fill', stroke: 'edge', silhouette: true },
    { d: 'M37.26 64.79 L62.74 64.79 Q65.93 64.79 65.93 61.61 Q65.93 58.42 62.74 58.42 L37.26 58.42 Q34.08 58.42 34.08 61.61 Q34.08 64.79 37.26 64.79 Z', fill: 'trim', stroke: 'edge', silhouette: true },
    { d: 'M50 35.67 L44.09 35.67 L44.09 32.03 A5.92 5.92 0 0 1 55.92 32.03 L55.92 35.67 L50 35.67 Z', fill: 'hi', stroke: 'edge', width: FLAT_DETAIL },
    { d: 'M50 37.95 L26.8 37.95 L26.8 47.5 C26.8 58.88 36.81 66.16 50 71.62 C63.2 66.16 73.21 58.88 73.21 47.5 L73.21 37.95 L50 37.95 Z', fill: 'trim', stroke: 'edge', silhouette: true },
    { d: 'M50 42.04 L30.89 42.04 L30.89 47.96 C30.89 57.06 39.08 63.43 50 67.52 C60.92 63.43 69.11 57.06 69.11 47.96 L69.11 42.04 L50 42.04 Z', fill: 'accent' },
    { d: 'M50 88.45 L26.34 88.45 Q23.61 88.45 23.61 85.72 L23.61 83.9 Q23.61 81.17 26.34 81.17 L29.53 81.17 L29.53 77.53 Q29.53 74.8 32.25 74.8 L50 74.8 L67.75 74.8 Q70.47 74.8 70.47 77.53 L70.47 81.17 L73.66 81.17 Q76.39 81.17 76.39 83.9 L76.39 85.72 Q76.39 88.45 73.66 88.45 L50 88.45 Z', fill: 'fill', stroke: 'edge', silhouette: true },
  ],
  // RAM: the pusher: a ram's head, its long team-colour face between two thick curled horns of brass/silver. Each horn
  // is one tapering band that sweeps up from behind the brow, out and down, and curls into a volute whose coil hugs the
  // outer turn, so a single outline draws the spiral. The face is drawn after the collar, so its muzzle rests in front
  // of it (as the Warden's shield does).
  [PieceType.Ram]: [
    { d: 'M50 77.53 L32.71 77.53 L32.71 74.8 C38.17 72.25 39.99 69.52 39.08 65.7 L50 65.7 L60.92 65.7 C60.01 69.52 61.83 72.25 67.29 74.8 L67.29 77.53 L50 77.53 Z', fill: 'fill', stroke: 'edge', silhouette: true },
    { d: 'M46.83 31.34 C45.73 30.27 43.03 26.13 40.24 24.89 C37.43 23.64 33.07 23.04 30.03 23.88 C27 24.71 23.59 27.37 21.99 29.91 C20.4 32.45 19.9 36.39 20.46 39.08 C21.03 41.79 23.28 44.72 25.41 46.11 C27.54 47.5 30.95 47.97 33.26 47.46 C35.56 46.96 38.13 44.93 39.21 43.1 C40.29 41.26 40.32 38.24 39.74 36.44 C39.17 34.63 37.2 32.95 35.76 32.28 C34.32 31.6 32.24 32.06 31.12 32.41 C29.99 32.77 29.36 34.07 29.02 34.4 A1.93 1.93 0 0 0 31.44 37.39 C31.59 37.32 32.07 36.96 32.36 36.93 C32.66 36.89 32.98 36.97 33.19 37.17 C33.39 37.36 33.59 37.73 33.6 38.09 C33.61 38.46 33.55 39 33.26 39.36 C32.96 39.71 32.41 40.17 31.83 40.23 C31.24 40.29 30.32 40.2 29.76 39.76 C29.22 39.31 28.62 38.42 28.52 37.57 C28.42 36.73 28.55 35.5 29.18 34.67 C29.82 33.85 31.21 32.87 32.32 32.62 C33.44 32.38 34.62 32.29 35.87 33.18 C37.11 34.07 39.15 37.15 39.82 37.94 Z', fill: 'trim', stroke: 'edge', silhouette: true },
    { d: 'M53.17 31.34 C54.27 30.27 56.97 26.13 59.76 24.89 C62.57 23.64 66.93 23.04 69.97 23.88 C73 24.71 76.41 27.37 78.01 29.91 C79.6 32.45 80.1 36.39 79.54 39.08 C78.97 41.79 76.72 44.72 74.59 46.11 C72.46 47.5 69.05 47.97 66.74 47.46 C64.44 46.96 61.87 44.93 60.79 43.1 C59.71 41.26 59.68 38.24 60.26 36.44 C60.83 34.63 62.8 32.95 64.24 32.28 C65.68 31.6 67.76 32.06 68.88 32.41 C70.01 32.77 70.64 34.07 70.98 34.4 A1.93 1.93 0 0 1 68.56 37.39 C68.41 37.32 67.93 36.96 67.64 36.93 C67.34 36.89 67.02 36.97 66.81 37.17 C66.61 37.36 66.41 37.73 66.4 38.09 C66.39 38.46 66.45 39 66.74 39.36 C67.04 39.71 67.59 40.17 68.17 40.23 C68.76 40.29 69.68 40.2 70.24 39.76 C70.78 39.31 71.38 38.42 71.48 37.57 C71.58 36.73 71.45 35.5 70.82 34.67 C70.18 33.85 68.79 32.87 67.68 32.62 C66.56 32.38 65.38 32.29 64.13 33.18 C62.89 34.07 60.85 37.15 60.18 37.94 Z', fill: 'trim', stroke: 'edge', silhouette: true },
    { d: 'M37.26 65.7 L62.74 65.7 Q65.93 65.7 65.93 62.52 Q65.93 59.33 62.74 59.33 L37.26 59.33 Q34.08 59.33 34.08 62.52 Q34.08 65.7 37.26 65.7 Z', fill: 'trim', stroke: 'edge', silhouette: true },
    { d: 'M50 61.7 C46.05 61.7 43.63 60.06 43.63 56.15 C42.36 50.69 39.81 46.14 39.81 39.77 C39.81 34.53 44.9 29.3 50 29.3 C55.1 29.3 60.19 34.53 60.19 39.77 C60.19 46.14 57.64 50.69 56.37 56.15 C56.37 60.06 53.95 61.7 50 61.7 Z', fill: 'accent', stroke: 'edge', silhouette: true },
    { d: 'M41.72 40.86 Q44.09 37.49 46.45 39.58 Q44.09 41.88 41.72 40.86 Z', fill: 'edge', stroke: 'edge', width: FLAT_DETAIL },
    { d: 'M53.55 39.58 Q55.92 37.49 58.28 40.86 Q55.92 41.88 53.55 39.58 Z', fill: 'edge', stroke: 'edge', width: FLAT_DETAIL },
    { d: 'M50 88.45 L26.34 88.45 Q23.61 88.45 23.61 85.72 L23.61 83.9 Q23.61 81.17 26.34 81.17 L29.53 81.17 L29.53 77.53 Q29.53 74.8 32.25 74.8 L50 74.8 L67.75 74.8 Q70.47 74.8 70.47 77.53 L70.47 81.17 L73.66 81.17 Q76.39 81.17 76.39 83.9 L76.39 85.72 Q76.39 88.45 73.66 88.45 L50 88.45 Z', fill: 'fill', stroke: 'edge', silhouette: true },
  ],
};

/**
 * The "shielded" badge: a small solid heater shield in the team's metal (brass or
 * silver), drawn over the lower-left corner of the box. That corner holds only the
 * end of the shared plinth, so the badge never hides a piece's head, and the 2D board
 * draws no markers there (rank numbers and nodes are top-left, file letters
 * bottom-right). It carries the same contour or rim as the pieces, so it reads on all
 * four board squares.
 */
export const FLAT_SHIELD_BADGE: readonly FlatPart[] = [
  { d: 'M4 60.5 L29 60.5 L29 71 C29 80 23 87 16.5 91 C10 87 4 80 4 71 Z', fill: 'trim', stroke: 'edge', silhouette: true },
];
