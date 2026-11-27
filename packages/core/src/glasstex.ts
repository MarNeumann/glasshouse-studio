/**
 * Procedural, seamlessly tiling stained-glass textures.
 *
 * Every map is generated on a square tile covering `tileMM` millimetres of glass:
 *   color        RGBA (sRGB), the colour seen through / on the glass
 *   transmission 0…255, how much light passes (255 = clear cathedral, low = opal)
 *   bump         0…255 height of the rolled surface (null for smooth glass)
 *
 * Streaks run along the tile's U axis, the direction the sheet was rolled in.
 */
import type { GlassMaterial } from './glass.ts';

export interface GlassTexture {
  size: number;
  tileMM: number;
  color: Uint8ClampedArray;
  transmission: Uint8ClampedArray;
  bump: Uint8ClampedArray | null;
}

// ------------------------------------------------------------------ noise

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function mulberry(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Gradient noise that repeats with integer periods (px, py) — so textures tile seamlessly. */
export class PeriodicNoise {
  private perm = new Uint8Array(512);
  private gx = new Float32Array(256);
  private gy = new Float32Array(256);
  constructor(seed: number) {
    const r = mulberry(seed);
    const p = Array.from({ length: 256 }, (_, i) => i);
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [p[i], p[j]] = [p[j], p[i]];
    }
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255];
    for (let i = 0; i < 256; i++) {
      const a = r() * Math.PI * 2;
      this.gx[i] = Math.cos(a);
      this.gy[i] = Math.sin(a);
    }
  }

  /** ≈ [-1, 1] */
  n(x: number, y: number, px: number, py: number): number {
    const xf = Math.floor(x);
    const yf = Math.floor(y);
    const fx = x - xf;
    const fy = y - yf;
    const x0 = ((xf % px) + px) % px;
    const y0 = ((yf % py) + py) % py;
    const x1 = (x0 + 1) % px;
    const y1 = (y0 + 1) % py;
    const P = this.perm;
    const h00 = P[P[x0 & 255] + (y0 & 255)];
    const h10 = P[P[x1 & 255] + (y0 & 255)];
    const h01 = P[P[x0 & 255] + (y1 & 255)];
    const h11 = P[P[x1 & 255] + (y1 & 255)];
    const d00 = this.gx[h00] * fx + this.gy[h00] * fy;
    const d10 = this.gx[h10] * (fx - 1) + this.gy[h10] * fy;
    const d01 = this.gx[h01] * fx + this.gy[h01] * (fy - 1);
    const d11 = this.gx[h11] * (fx - 1) + this.gy[h11] * (fy - 1);
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
    const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    return 1.41 * (d00 + u * (d10 - d00) + v * (d01 - d00 + u * (d11 - d10 - d01 + d00)));
  }

  /** Fractal sum; (x, y) are lattice coordinates, (px, py) the lattice periods of the first octave. */
  fbm(x: number, y: number, px: number, py: number, octaves: number, gain = 0.5): number {
    let sum = 0;
    let amp = 1;
    let norm = 0;
    let f = 1;
    for (let o = 0; o < octaves; o++) {
      sum += amp * this.n(x * f, y * f, px * f, py * f);
      norm += amp;
      amp *= gain;
      f *= 2;
    }
    return sum / norm;
  }
}

/** Distance to the nearest jittered feature point on a periodic grid of `cells` × `cells` (in cell units). */
export function cellular(u: number, v: number, cells: number, pts: Float32Array): number {
  const x = u * cells;
  const y = v * cells;
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  let best = 9;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const gx = cx + i;
      const gy = cy + j;
      const wx = ((gx % cells) + cells) % cells;
      const wy = ((gy % cells) + cells) % cells;
      const k = (wy * cells + wx) * 2;
      const dx = gx + pts[k] - x;
      const dy = gy + pts[k + 1] - y;
      best = Math.min(best, dx * dx + dy * dy);
    }
  }
  return Math.sqrt(best);
}

export function featurePoints(cells: number, rand: () => number): Float32Array {
  const a = new Float32Array(cells * cells * 2);
  for (let i = 0; i < a.length; i++) a[i] = 0.1 + rand() * 0.8;
  return a;
}

// ------------------------------------------------------------------ colour helpers

type RGB = [number, number, number];

function hex(c: string): RGB {
  const v = parseInt(c.replace('#', ''), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (e0: number, e1: number, x: number) => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
/** Logistic step with adjustable sharpness. */
const sigmoid = (x: number, k: number) => 1 / (1 + Math.exp(-x * k));

// ------------------------------------------------------------------ patterns

export const TILE_MM: Record<GlassMaterial['kind'], number> = {
  cathedral: 260,
  streaky: 340,
  wispy: 300,
  baroque: 280,
  opal: 220,
};

interface Sample {
  rgb: RGB;
  trans: number;
}

type Pattern = (u: number, v: number) => Sample;

function cathedralPattern(g: GlassMaterial, n: PeriodicNoise): Pattern {
  const c = hex(g.color);
  return (u, v) => {
    // Hand-rolled sheets are never perfectly even: slow density waves plus faint "reams" (cords) along the roll.
    const density = 1 + 0.07 * n.fbm(u * 2, v * 2, 2, 2, 3);
    const ream = Math.pow(1 - Math.abs(n.fbm(u * 2 + 3.1, v * 26, 2, 26, 2)), 14) * 0.06;
    const k = density - ream;
    return { rgb: [c[0] * k, c[1] * k, c[2] * k], trans: 1 };
  };
}

/**
 * Streaky: colours dragged into long streaks along U. The streak field is anisotropic noise
 * (≈7× longer than wide) whose cross-coordinate is domain-warped so streaks meander, pinch and fold.
 * Boundary sharpness varies across the sheet (crisp folds next to feathered blends), and thin
 * hairline streaks of the partner colour run through both colours.
 */
function streakyPattern(g: GlassMaterial, n: PeriodicNoise, n2: PeriodicNoise): Pattern {
  const c1 = hex(g.color);
  const c2 = hex(g.color2 ?? '#ffffff');
  const c3 = g.color3 ? hex(g.color3) : null;
  const opal = g.opal ?? 0;
  const SX = 1; // lattice cells along the streaks per tile (streaks run ~ the whole tile)
  const SY = 9; // across the streaks
  return (u, v) => {
    // Gentle meander of the whole streak bundle; local folds only where the sheet was pushed.
    const w1 = n2.fbm(u * 2, v * 1, 2, 1, 3);
    const w2 = n2.fbm(u * 4 + 7.3, v * 4 + 1.7, 4, 4, 2);
    const fold = smooth(0.3, 0.75, n2.fbm(u * 2 + 2.2, v * 2 + 9.1, 2, 2, 2));
    const X = u * SX + 0.12 * w2;
    const Y = v * SY + 0.9 * w1 + 1.4 * w2 * fold;

    // Wide bands plus a family of thin streaks riding on them.
    const wide = n.fbm(X, Y, SX, SY, 4, 0.45);
    const thin = n.fbm(X * 2 + 3.7, Y * 3, SX * 2, SY * 3, 3, 0.5); // integer multiples keep the tile seamless
    const s = wide + 0.42 * thin;
    // Crisp in some areas, feathered in others.
    const sharp = 7 + 45 * smooth(-0.25, 0.35, n2.fbm(u * 2 + 5.5, v * 3 + 3.3, 2, 3, 2));
    const t = sigmoid(s + 0.04, sharp);
    let rgb = mix(c1, c2, t);

    // Third colour in its own, sparser streaks.
    if (c3) {
      const s3 = n.fbm(X * 2 + 11.1, Y + 4.4, SX * 2, SY, 3, 0.5);
      rgb = mix(rgb, c3, sigmoid(s3 - 0.22, sharp) * 0.85);
    }

    // Occasional hairline threads of the partner colour (not everywhere).
    const h = n.fbm(X * 2 + 21.7, Y * 8, SX * 2, SY * 8, 2, 0.5);
    const hairMask = smooth(0.05, 0.5, n2.fbm(u * 3 + 8.8, v * 2 + 0.4, 3, 2, 2));
    const hair = Math.pow(1 - Math.abs(h), 36) * hairMask;
    rgb = mix(rgb, t > 0.5 ? mix(c1, c2, 0.35) : mix(c2, c1, 0.25), hair * 0.6);

    // Thickness variation (rolled glass is thicker in places → darker).
    const dens = 1 + 0.07 * n2.fbm(u * 2 + 1.1, v * 3 + 6.6, 2, 3, 2);
    rgb = [rgb[0] * dens, rgb[1] * dens, rgb[2] * dens];

    // Opal content: lighter colours carry more of the opal (as in real streaky opal).
    const lum = (rgb[0] * 0.3 + rgb[1] * 0.59 + rgb[2] * 0.11) / 255;
    return { rgb, trans: 1 - opal * (0.75 + 0.25 * lum) };
  };
}

/** Wispy: transparent colour with thin white opal wisps "like smoke drifting in the wind". */
function wispyPattern(g: GlassMaterial, n: PeriodicNoise, n2: PeriodicNoise): Pattern {
  const c1 = hex(g.color);
  const c2 = hex(g.color2 ?? '#ffffff');
  return (u, v) => {
    // Drifting smoke: thin ridged threads, stretched along the roll, curling where the warp is strong.
    const w1 = n2.fbm(u * 2, v * 2, 2, 2, 3);
    const w2 = n2.fbm(u * 4 + 3.3, v * 4 + 8.8, 4, 4, 3);
    const curl = smooth(0.1, 0.6, n2.fbm(u * 2 + 6.1, v * 2 + 3.9, 2, 2, 2));
    const X = u * 2 + 0.25 * w2 * (0.4 + curl);
    const Y = v * 8 + 1.6 * w1 + 2.2 * w2 * curl;
    const r = 1 - Math.abs(n.fbm(X, Y, 2, 8, 4, 0.5));
    const region = smooth(-0.2, 0.4, n2.fbm(u * 1 + 4.4, v * 3 + 2.2, 1, 3, 2)); // wisps gather in drifts along the roll
    const core = smooth(0.86, 0.985, r) * region;
    const haze = smooth(0.6, 0.93, r) * region * 0.3;
    const a = clamp01(core * 0.95 + haze);
    const dens = 1 + 0.06 * n2.fbm(u * 2 + 1.5, v * 2 + 7.5, 2, 2, 2);
    const base: RGB = [c1[0] * dens, c1[1] * dens, c1[2] * dens];
    return { rgb: mix(base, c2, a), trans: 1 - a * 0.85 };
  };
}

/** Baroque: heavily swirled — two levels of domain warping fold the colours through each other. */
function baroquePattern(g: GlassMaterial, n: PeriodicNoise, n2: PeriodicNoise): Pattern {
  const c1 = hex(g.color);
  const c2 = hex(g.color2 ?? '#ffffff');
  const opal = g.opal ?? 0.3;
  return (u, v) => {
    const qx = n2.fbm(u * 3, v * 3, 3, 3, 3);
    const qy = n2.fbm(u * 3 + 5.2, v * 3 + 1.3, 3, 3, 3);
    const rx = n.fbm(u * 3 + 2.4 * qx + 1.7, v * 3 + 2.4 * qy + 9.2, 3, 3, 3);
    const ry = n.fbm(u * 3 + 2.4 * qx + 8.3, v * 3 + 2.4 * qy + 2.8, 3, 3, 3);
    const s = n.fbm(u * 4 + 3 * rx, v * 4 + 3 * ry, 4, 4, 4, 0.55);
    const t = sigmoid(s, 7);
    // Dark contour where the folded layers meet.
    const edge = Math.exp(-Math.pow(s / 0.035, 2)) * 0.25;
    let rgb = mix(c1, c2, t);
    rgb = mix(rgb, mix(c1, [0, 0, 0], 0.35), edge);
    const lum = (rgb[0] * 0.3 + rgb[1] * 0.59 + rgb[2] * 0.11) / 255;
    return { rgb, trans: 1 - opal * (0.6 + 0.4 * lum) };
  };
}

/** Opal: dense, milky; soft cloudy mottling with a hint of the second colour. */
function opalPattern(g: GlassMaterial, n: PeriodicNoise, n2: PeriodicNoise): Pattern {
  const c1 = hex(g.color);
  const c2 = hex(g.color2 ?? g.color);
  return (u, v) => {
    const w = n2.fbm(u * 2, v * 2, 2, 2, 2);
    const s = n.fbm(u * 3 + 0.8 * w, v * 3 + 0.8 * w, 3, 3, 5, 0.55);
    const t = smooth(-0.35, 0.55, s);
    const rgb = mix(mix(c1, [255, 255, 255], 0.06), c2, t * 0.6);
    const shade = 0.94 + 0.08 * s;
    return { rgb: [rgb[0] * shade, rgb[1] * shade, rgb[2] * shade], trans: 0.16 + 0.1 * (1 - t) };
  };
}

// ------------------------------------------------------------------ surfaces

type Surface = (u: number, v: number) => number;

function surfaceFn(g: GlassMaterial, tileMM: number, n: PeriodicNoise, rand: () => number): Surface | null {
  switch (g.surface) {
    case 'hammered': {
      // Large shallow dimples ≈ 14 mm across (cellular domes, softened).
      const cells = Math.max(4, Math.round(tileMM / 14));
      const pts = featurePoints(cells, rand);
      return (u, v) => {
        const d = cellular(u, v, cells, pts);
        // Smooth dimple: cosine profile so neighbouring dimples meet in soft ridges, not creases.
        const dd = Math.min(1, d * 1.15);
        return 0.5 - 0.5 * Math.cos(Math.PI * dd) + 0.1 * n.fbm(u * 6, v * 6, 6, 6, 2);
      };
    }
    case 'granite': {
      // Dense random pebbling ≈ 4 mm.
      const cells = Math.max(8, Math.round(tileMM / 4));
      const pts = featurePoints(cells, rand);
      return (u, v) => {
        const d = cellular(u, v, cells, pts);
        return 1 - Math.min(1, d * 1.3) + 0.15 * n.fbm(u * 24, v * 24, 24, 24, 2);
      };
    }
    case 'ripple': {
      // Irregular rolled waves ≈ 9 mm; crests run across the roll but bend, split and change spacing.
      const waves = Math.max(6, Math.round(tileMM / 13));
      return (u, v) => {
        const bend = 3.2 * n.fbm(u * 1, v * 3, 1, 3, 3) + 0.6 * n.fbm(u * 5 + 4.1, v * 5, 5, 5, 2);
        const phase = 2 * Math.PI * (u * waves + bend);
        const amp = 0.45 + 0.55 * smooth(-0.4, 0.5, n.fbm(u * 3 + 9.9, v * 3, 3, 3, 2));
        // Asymmetric profile: rounded crests, flatter troughs.
        const w = Math.sin(phase);
        return 0.5 + 0.5 * amp * (w > 0 ? Math.pow(w, 0.7) : -Math.pow(-w, 1.6) * 0.6);
      };
    }
    case 'seedy':
      return null; // bubbles are painted separately (see seeds())
    default:
      return null;
  }
}

/**
 * Seeds: trapped air bubbles, stretched along the roll direction. Painted into the colour map
 * (bright rim, slightly clearer centre) and the bump map.
 */
function seeds(tex: GlassTexture, rand: () => number) {
  const { size, tileMM } = tex;
  const pxPerMM = size / tileMM;
  const count = Math.round((tileMM * tileMM) / 160);
  const bump = tex.bump!;
  for (let i = 0; i < count; i++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const r = (0.25 + Math.pow(rand(), 3) * 2.2) * pxPerMM; // mostly tiny, a few big
    const stretch = 1.3 + rand() * 2.2;
    const rx = r * stretch;
    const ry = r;
    const x0 = Math.floor(cx - rx - 2), x1 = Math.ceil(cx + rx + 2);
    const y0 = Math.floor(cy - ry - 2), y1 = Math.ceil(cy + ry + 2);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = (x - cx) / rx;
        const dy = (y - cy) / ry;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d > 1.15) continue;
        const rim = Math.exp(-Math.pow((d - 0.92) / 0.12, 2));
        const inner = d < 0.9 ? 0.25 * (1 - d) : 0;
        const wx = ((x % size) + size) % size;
        const wy = ((y % size) + size) % size;
        const k = wy * size + wx;
        const c = k * 4;
        const lift = rim * 0.55 + inner;
        tex.color[c] += (255 - tex.color[c]) * lift;
        tex.color[c + 1] += (255 - tex.color[c + 1]) * lift;
        tex.color[c + 2] += (255 - tex.color[c + 2]) * lift;
        bump[k] = Math.min(255, bump[k] + rim * 120 + (d < 0.9 ? 40 * (1 - d) : 0));
      }
    }
  }
}

// ------------------------------------------------------------------ entry point

const cache = new Map<string, GlassTexture>();

export function glassTexture(g: GlassMaterial, size = 512): GlassTexture {
  const key = `${g.id}:${g.kind}:${g.surface}:${g.color}:${g.color2}:${g.color3}:${g.opal}:${size}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const seed = hashString(g.id);
  const n = new PeriodicNoise(seed);
  const n2 = new PeriodicNoise(seed ^ 0x9e3779b9);
  const rand = mulberry(seed ^ 0x51ed270b);
  const tileMM = TILE_MM[g.kind];

  const pattern: Pattern =
    g.kind === 'streaky' ? streakyPattern(g, n, n2)
    : g.kind === 'wispy' ? wispyPattern(g, n, n2)
    : g.kind === 'baroque' ? baroquePattern(g, n, n2)
    : g.kind === 'opal' ? opalPattern(g, n, n2)
    : cathedralPattern(g, n);
  const surf = surfaceFn(g, tileMM, new PeriodicNoise(seed ^ 0x2545f491), rand);
  const hasBump = !!surf || g.surface === 'seedy';

  const tex: GlassTexture = {
    size,
    tileMM,
    color: new Uint8ClampedArray(size * size * 4),
    transmission: new Uint8ClampedArray(size * size),
    bump: hasBump ? new Uint8ClampedArray(size * size) : null,
  };

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const { rgb, trans } = pattern(u, v);
      const k = y * size + x;
      tex.color[k * 4] = rgb[0];
      tex.color[k * 4 + 1] = rgb[1];
      tex.color[k * 4 + 2] = rgb[2];
      tex.color[k * 4 + 3] = 255;
      tex.transmission[k] = clamp01(trans) * 255;
      if (surf) tex.bump![k] = clamp01(surf(u, v)) * 255;
    }
  }
  if (g.surface === 'seedy') seeds(tex, rand);

  cache.set(key, tex);
  return tex;
}
