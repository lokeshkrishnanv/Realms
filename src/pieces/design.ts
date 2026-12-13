/**
 * The REALMS piece set - one source of truth for the sculpted models.
 *
 * Every piece is a turned (lathe) body built from (radius, height) profiles,
 * plus carved details. The Three.js models of the optional 3D board
 * (pieces/three) are generated from these definitions. The 2D pieces used
 * everywhere else are the flat set in pieces/flatSet, drawn by pieces/PieceArt;
 * they reinterpret the same motifs but are not generated from this file.
 *
 * Units: 1 = one board square. Profiles run bottom to top.
 *
 *  CORE     tall Staunton-like stem, a crown cup with six prongs holding a faceted gem
 *  GUARD    short, sturdy body with a domed helm, enamel visor band and a crest
 *  TOWER    tapered beacon: gallery ring, windowed lantern and a conical roof
 *  LANCER   slender column carrying a cross-guard and a leaf blade that leans forward
 *  SHIFTER  turned stem holding an enamel orb inside two crossing gyroscope rings
 *  WARDEN   pointed hood bearing a kite shield - the shield-raiser
 *  RAM      a turned enamel head with dark eyes between two thick curled metal horns - the pusher
 */
import { PieceType } from '../types/game';

/** Which material a part uses. */
export type Slot = 'body' | 'trim' | 'enamel' | 'shade';

/** (radius, height) */
export type Pt = readonly [number, number];

export type Part =
  | { kind: 'lathe'; slot: Slot; points: Pt[] }
  /** A ring around the vertical axis (horizontal band). */
  | { kind: 'band'; slot: Slot; y: number; radius: number; tube: number }
  /** A ring whose plane has the given normal (gyroscope rings). */
  | { kind: 'ring'; slot: Slot; y: number; radius: number; tube: number; normal: readonly [number, number, number] }
  | { kind: 'orb'; slot: Slot; y: number; radius: number }
  | { kind: 'gem'; slot: Slot; y: number; radius: number; stretch: number }
  /** Curved prongs evenly spaced around the axis, from (r, y) to (r, y). */
  | { kind: 'prongs'; slot: Slot; count: number; from: Pt; to: Pt; tube: number }
  /** A vertical rod on the axis. */
  | { kind: 'rod'; slot: Slot; y0: number; y1: number; radius: number }
  /** A horizontal bar across the axis (left-right). */
  | { kind: 'bar'; slot: Slot; y: number; width: number; height: number; depth: number }
  /** A leaf blade standing on `base`, tip leaning towards +x by `lean` radians. */
  | { kind: 'blade'; slot: Slot; base: number; length: number; width: number; thickness: number; lean: number }
  /** A half-moon crest running left-right on top of a helm. */
  | { kind: 'crest'; slot: Slot; y: number; length: number; height: number; thickness: number }
  /** A kite shield on the front (+z) face, with a metal rim. */
  | { kind: 'shield'; slot: Slot; rimSlot: Slot; y: number; z: number; width: number; height: number; depth: number }
  /** Recessed lantern windows around a cylinder. */
  | { kind: 'windows'; slot: Slot; y0: number; y1: number; radius: number; count: number; width: number }
  /**
   * Two curled horns, mirrored left-right: each is a tube that tapers from root to tip
   * through `turns` samples [angle (degrees), distance from the curl centre, tube radius].
   * Angles run as on a screen, from the left horn's point of view: 0 points at the head,
   * -90 straight up, so decreasing angles rise from the head, sweep out and down and
   * curl inwards. The curl centres are at (±x, y, z); each horn's plane faces the front
   * (+z), turned outwards by `yaw` radians.
   */
  | { kind: 'horns'; slot: Slot; x: number; y: number; z: number; yaw: number; turns: readonly (readonly [number, number, number])[] }
  /** Two almond eyes set into the front (+z) of a head at (±x, y, z), their inner corners lowered by `tilt` radians. */
  | { kind: 'eyes'; slot: Slot; x: number; y: number; z: number; width: number; height: number; tilt: number };

export interface PieceDesign {
  type: PieceType;
  /** Overall height (top of the tallest part). */
  height: number;
  parts: Part[];
}

/** The turned foot shared by the set: a metal ring with a small bevel. */
function foot(R: number): Pt[] {
  return [
    [0, 0],
    [R - 0.012, 0],
    [R, 0.012],
    [R, 0.05],
    [R - 0.012, 0.062],
  ];
}

/** A metal collar ring between two body sections. */
function collar(r0: number, y0: number, r: number, r1: number): Pt[] {
  return [
    [r0, y0],
    [r - 0.006, y0 + 0.014],
    [r, y0 + 0.036],
    [r - 0.006, y0 + 0.048],
    [r1, y0 + 0.058],
  ];
}

const GUARD: PieceDesign = {
  type: PieceType.Guard,
  height: 0.7,
  parts: [
    { kind: 'lathe', slot: 'trim', points: foot(0.335) },
    {
      kind: 'lathe',
      slot: 'body',
      points: [
        [0.323, 0.062],
        [0.3, 0.076],
        [0.255, 0.1],
        [0.21, 0.138],
        [0.18, 0.19],
        [0.168, 0.255],
        [0.172, 0.3],
        [0.178, 0.315],
      ],
    },
    { kind: 'lathe', slot: 'trim', points: collar(0.178, 0.315, 0.242, 0.19) },
    // The crest is drawn before the helm so the dome hides its base.
    { kind: 'crest', slot: 'enamel', y: 0.6, length: 0.3, height: 0.11, thickness: 0.036 },
    {
      kind: 'lathe',
      slot: 'body',
      points: [
        [0.19, 0.373],
        [0.178, 0.386],
        [0.184, 0.415],
        [0.2, 0.455],
        [0.208, 0.5],
        [0.2, 0.54],
        [0.176, 0.575],
        [0.135, 0.605],
        [0.08, 0.626],
        [0, 0.634],
      ],
    },
    { kind: 'band', slot: 'enamel', y: 0.497, radius: 0.206, tube: 0.017 },
  ],
};

const TOWER: PieceDesign = {
  type: PieceType.Tower,
  height: 0.915,
  parts: [
    { kind: 'lathe', slot: 'trim', points: foot(0.335) },
    {
      kind: 'lathe',
      slot: 'body',
      points: [
        [0.323, 0.062],
        [0.295, 0.077],
        [0.25, 0.103],
        [0.222, 0.145],
        [0.206, 0.22],
        [0.196, 0.32],
        [0.19, 0.4],
        [0.192, 0.425],
      ],
    },
    {
      kind: 'lathe',
      slot: 'trim',
      points: [
        [0.192, 0.425],
        [0.262, 0.44],
        [0.27, 0.468],
        [0.262, 0.482],
        [0.212, 0.49],
      ],
    },
    {
      kind: 'lathe',
      slot: 'body',
      points: [
        [0.212, 0.49],
        [0.186, 0.498],
        [0.182, 0.52],
        [0.182, 0.645],
        [0.186, 0.652],
      ],
    },
    {
      kind: 'lathe',
      slot: 'trim',
      points: [
        [0.186, 0.652],
        [0.252, 0.664],
        [0.256, 0.684],
        [0.236, 0.7],
        [0.185, 0.735],
        [0.125, 0.785],
        [0.07, 0.83],
        [0.036, 0.855],
      ],
    },
    {
      kind: 'lathe',
      slot: 'enamel',
      points: [
        [0.036, 0.855],
        [0.05, 0.866],
        [0.052, 0.884],
        [0.04, 0.9],
        [0.018, 0.912],
        [0, 0.915],
      ],
    },
    { kind: 'windows', slot: 'shade', y0: 0.535, y1: 0.625, radius: 0.183, count: 4, width: 0.085 },
  ],
};

const LANCER: PieceDesign = {
  type: PieceType.Lancer,
  height: 0.96,
  parts: [
    { kind: 'lathe', slot: 'trim', points: foot(0.335) },
    {
      kind: 'lathe',
      slot: 'body',
      points: [
        [0.323, 0.062],
        [0.296, 0.075],
        [0.258, 0.094],
        [0.214, 0.124],
        [0.178, 0.168],
        [0.152, 0.235],
        [0.138, 0.3],
        [0.142, 0.345],
        [0.156, 0.36],
      ],
    },
    { kind: 'lathe', slot: 'trim', points: collar(0.156, 0.36, 0.216, 0.165) },
    {
      kind: 'lathe',
      slot: 'body',
      points: [
        [0.165, 0.418],
        [0.14, 0.432],
        [0.118, 0.47],
        [0.1, 0.52],
        [0.088, 0.556],
        [0.06, 0.572],
        [0, 0.578],
      ],
    },
    { kind: 'rod', slot: 'trim', y0: 0.555, y1: 0.705, radius: 0.026 },
    { kind: 'bar', slot: 'enamel', y: 0.667, width: 0.25, height: 0.034, depth: 0.058 },
    { kind: 'blade', slot: 'trim', base: 0.69, length: 0.3, width: 0.155, thickness: 0.032, lean: 0.2 },
  ],
};

const SHIFTER: PieceDesign = {
  type: PieceType.Shifter,
  height: 0.77,
  parts: [
    { kind: 'lathe', slot: 'trim', points: foot(0.335) },
    {
      kind: 'lathe',
      slot: 'body',
      points: [
        [0.323, 0.062],
        [0.296, 0.075],
        [0.258, 0.094],
        [0.214, 0.124],
        [0.178, 0.168],
        [0.154, 0.235],
        [0.142, 0.31],
        [0.146, 0.35],
        [0.16, 0.365],
      ],
    },
    { kind: 'lathe', slot: 'trim', points: collar(0.16, 0.365, 0.218, 0.168) },
    {
      kind: 'lathe',
      slot: 'body',
      points: [
        [0.168, 0.423],
        [0.13, 0.44],
        [0.105, 0.47],
        [0.094, 0.5],
        [0, 0.505],
      ],
    },
    // Rings before the orb: the flat renderer draws their back halves behind it.
    { kind: 'ring', slot: 'trim', y: 0.6, radius: 0.19, tube: 0.0135, normal: [0.5, 0.34, 0.8] },
    { kind: 'ring', slot: 'trim', y: 0.6, radius: 0.19, tube: 0.0135, normal: [-0.5, 0.34, 0.8] },
    { kind: 'orb', slot: 'enamel', y: 0.6, radius: 0.118 },
    {
      kind: 'lathe',
      slot: 'trim',
      points: [
        [0.0, 0.705],
        [0.022, 0.712],
        [0.03, 0.735],
        [0.022, 0.758],
        [0, 0.766],
      ],
    },
  ],
};

const WARDEN: PieceDesign = {
  type: PieceType.Warden,
  height: 0.886,
  parts: [
    { kind: 'lathe', slot: 'trim', points: foot(0.335) },
    {
      kind: 'lathe',
      slot: 'body',
      points: [
        [0.323, 0.062],
        [0.296, 0.075],
        [0.258, 0.094],
        [0.214, 0.124],
        [0.18, 0.168],
        [0.156, 0.235],
        [0.144, 0.31],
        [0.148, 0.35],
        [0.162, 0.365],
      ],
    },
    { kind: 'lathe', slot: 'trim', points: collar(0.162, 0.365, 0.222, 0.172) },
    {
      kind: 'lathe',
      slot: 'body',
      points: [
        [0.172, 0.423],
        [0.158, 0.438],
        [0.162, 0.47],
        [0.178, 0.52],
        [0.188, 0.57],
        [0.184, 0.62],
        [0.165, 0.67],
        [0.132, 0.72],
        [0.092, 0.77],
        [0.055, 0.81],
        [0.032, 0.832],
      ],
    },
    {
      kind: 'lathe',
      slot: 'trim',
      points: [
        [0.032, 0.832],
        [0.046, 0.842],
        [0.048, 0.86],
        [0.036, 0.875],
        [0.016, 0.884],
        [0, 0.886],
      ],
    },
    { kind: 'shield', slot: 'enamel', rimSlot: 'trim', y: 0.585, z: 0.168, width: 0.152, height: 0.19, depth: 0.026 },
  ],
};

const CORE: PieceDesign = {
  type: PieceType.Core,
  height: 0.995,
  parts: [
    {
      kind: 'lathe',
      slot: 'trim',
      points: [
        [0, 0],
        [0.346, 0],
        [0.36, 0.013],
        [0.36, 0.053],
        [0.347, 0.066],
      ],
    },
    {
      kind: 'lathe',
      slot: 'body',
      points: [
        [0.347, 0.066],
        [0.316, 0.083],
        [0.266, 0.109],
        [0.222, 0.152],
        [0.19, 0.225],
        [0.172, 0.32],
        [0.168, 0.4],
        [0.176, 0.44],
        [0.186, 0.452],
      ],
    },
    { kind: 'lathe', slot: 'trim', points: collar(0.186, 0.452, 0.255, 0.196) },
    {
      kind: 'lathe',
      slot: 'body',
      points: [
        [0.196, 0.51],
        [0.162, 0.528],
        [0.15, 0.566],
        [0.162, 0.612],
        [0.192, 0.65],
        [0.218, 0.683],
      ],
    },
    // Drawing order matters for the flat renderer: prongs behind the gem, the gem,
    // then the rim (which hides the gem's lower tip inside the cup).
    { kind: 'prongs', slot: 'trim', count: 6, from: [0.205, 0.716], to: [0.078, 0.9], tube: 0.0125 },
    { kind: 'gem', slot: 'enamel', y: 0.84, radius: 0.118, stretch: 1.3 },
    {
      kind: 'lathe',
      slot: 'trim',
      points: [
        [0.218, 0.683],
        [0.234, 0.693],
        [0.236, 0.711],
        [0.214, 0.721],
        [0.15, 0.726],
        [0, 0.728],
      ],
    },
  ],
};

/**
 * The Ram, the pusher: the flat set's ram's head turned in the round. A long enamel
 * head, narrow at the muzzle and widest at the eyes, rests in a low shoulder over the
 * collar; two thick metal horns leave its crown, sweep out and down and curl into
 * volutes beside the eyes. Taller than the Guard and lower than the Warden, like the
 * flat piece.
 */
const RAM: PieceDesign = {
  type: PieceType.Ram,
  height: 0.785,
  parts: [
    { kind: 'lathe', slot: 'trim', points: foot(0.335) },
    {
      kind: 'lathe',
      slot: 'body',
      points: [
        [0.323, 0.062],
        [0.297, 0.075],
        [0.26, 0.094],
        [0.218, 0.124],
        [0.184, 0.168],
        [0.161, 0.235],
        [0.15, 0.3],
        [0.153, 0.338],
        [0.166, 0.352],
      ],
    },
    { kind: 'lathe', slot: 'trim', points: collar(0.166, 0.352, 0.226, 0.17) },
    // A low shoulder over the collar, which the muzzle rests in.
    {
      kind: 'lathe',
      slot: 'body',
      points: [
        [0.17, 0.41],
        [0.122, 0.421],
        [0.09, 0.437],
        [0, 0.45],
      ],
    },
    {
      kind: 'lathe',
      slot: 'enamel',
      // The muzzle at the bottom; the head widens to the eyes and closes in a dome.
      points: [
        [0, 0.43],
        [0.07, 0.434],
        [0.083, 0.452],
        [0.098, 0.518],
        [0.114, 0.564],
        [0.125, 0.604],
        [0.122, 0.646],
        [0.104, 0.688],
        [0.065, 0.72],
        [0, 0.732],
      ],
    },
    { kind: 'eyes', slot: 'shade', x: 0.058, y: 0.632, z: 0.108, width: 0.04, height: 0.019, tilt: 0.3 },
    {
      kind: 'horns',
      slot: 'trim',
      x: 0.2,
      y: 0.615,
      z: -0.025,
      yaw: 0.5,
      turns: [
        [-15, 0.151, 0.048],
        [-55, 0.136, 0.047],
        [-95, 0.122, 0.045],
        [-140, 0.108, 0.043],
        [-185, 0.097, 0.041],
        [-230, 0.089, 0.039],
        [-275, 0.08, 0.037],
        [-320, 0.071, 0.035],
        [-365, 0.06, 0.032],
        [-410, 0.05, 0.028],
        [-455, 0.039, 0.024],
        [-495, 0.032, 0.02],
      ],
    },
  ],
};

export const PIECE_DESIGNS: Record<PieceType, PieceDesign> = {
  [PieceType.Core]: CORE,
  [PieceType.Guard]: GUARD,
  [PieceType.Tower]: TOWER,
  [PieceType.Lancer]: LANCER,
  [PieceType.Shifter]: SHIFTER,
  [PieceType.Warden]: WARDEN,
  [PieceType.Ram]: RAM,
};

/* ------------------------------------------------------------------ */
/* Materials                                                           */
/* ------------------------------------------------------------------ */

/** Base colours of the 3D materials (pieces/three/materials), one per material slot. */
export interface TeamPalette {
  /** Glazed porcelain (Blue) / lacquered aubergine (Purple). */
  body: string;
  /** Cobalt (Blue) / amethyst (Purple) enamel inlays - the team colour. */
  enamel: string;
  /** Polished brass (Blue) / polished silver (Purple). */
  trim: string;
  /** Recesses. */
  shade: string;
}

export const TEAM_PALETTES: readonly [TeamPalette, TeamPalette] = [
  // Blue: porcelain, cobalt and brass
  { body: '#e7ebef', enamel: '#2f5cc0', trim: '#c19c4f', shade: '#1a2433' },
  // Purple: aubergine lacquer, amethyst and silver
  { body: '#4b3358', enamel: '#9a6be0', trim: '#b9c0cb', shade: '#120a17' },
];
