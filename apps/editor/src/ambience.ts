import * as THREE from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { PeriodicNoise, mulberry } from '@glasshouse/core';
import { addImperfections } from './imperfections.ts';

export type TableStyle = 'studio' | 'workbench' | 'oak' | 'walnut' | 'marble' | 'slate' | 'whitewash';

export interface Ambience {
  id: string;
  name: string;
  /** Poly Haven HDRI id in public/env (…_1k.hdr + …_thumb.jpg); none = neutral studio. */
  hdr?: string;
  table: TableStyle;
  /** Green cutting mat under the piece (workshop look). */
  mat: boolean;
  /** Stained-glass tools, offcuts and the printed pattern on the table. */
  tools: boolean;
  /** A mug of tea and a little plant. */
  cozy: boolean;
  /** Paint the room photo (Kuwahara) so it matches the soft look of the scene. */
  painted: boolean;
  /** Cosy warm grade, 0 … 1. */
  warmth: number;
  /** Cartoon look (ink outlines + soft paint over everything). */
  toon: boolean;
  /** Defaults the user can tweak: room rotation (deg), background blur, exposure, key light. */
  rotation: number;
  blur: number;
  exposure: number;
  sun: number;
}

export const AMBIENCES: Ambience[] = [
  // Workshop is the default room (values tuned by hand in the app); the others were matched to it.
  { id: 'workshop', name: 'Workshop', hdr: 'artist_workshop', table: 'oak', mat: true, tools: false, cozy: false, painted: true, warmth: 0.6, toon: true, rotation: 178, blur: 0.065, exposure: 1.01, sun: 1.0 },
  { id: 'fireplace', name: 'Fireside', hdr: 'fireplace', table: 'walnut', mat: false, tools: false, cozy: true, painted: true, warmth: 0.25, toon: true, rotation: 270, blur: 0.065, exposure: 1.6, sun: 0.5 },
  { id: 'attic', name: 'Attic', hdr: 'pine_attic', table: 'oak', mat: true, tools: true, cozy: true, painted: true, warmth: 0.6, toon: true, rotation: 270, blur: 0.065, exposure: 0.95, sun: 0.9 },
  { id: 'cafe', name: 'Café', hdr: 'comfy_cafe', table: 'marble', mat: false, tools: false, cozy: true, painted: true, warmth: 0.6, toon: true, rotation: 90, blur: 0.065, exposure: 0.95, sun: 0.8 },
  { id: 'veranda', name: 'Garden porch', hdr: 'veranda', table: 'slate', mat: false, tools: false, cozy: true, painted: true, warmth: 0.6, toon: true, rotation: 180, blur: 0.065, exposure: 0.95, sun: 1.6 },
  { id: 'parlour', name: 'Cosy parlour', hdr: 'christmas_photo_studio_05', table: 'whitewash', mat: false, tools: false, cozy: true, painted: true, warmth: 0.5, toon: true, rotation: 180, blur: 0.065, exposure: 0.74, sun: 0.8 },
  { id: 'studio', name: 'Plain studio', table: 'studio', mat: false, tools: false, cozy: false, painted: false, warmth: 0.4, toon: true, rotation: 0, blur: 0, exposure: 1.05, sun: 2.4 },
];

export const DEFAULT_AMBIENCE = 'workshop';

export const TABLE_STYLES: { id: TableStyle; name: string }[] = [
  { id: 'workbench', name: 'Workbench' },
  { id: 'oak', name: 'Oak' },
  { id: 'walnut', name: 'Walnut' },
  { id: 'whitewash', name: 'White wood' },
  { id: 'marble', name: 'Marble' },
  { id: 'slate', name: 'Slate' },
  { id: 'studio', name: 'Plain' },
];

/** What the user can change about a room (persisted). */
export type AmbienceTweaks = Partial<Pick<Ambience, 'rotation' | 'blur' | 'exposure' | 'table' | 'mat' | 'tools' | 'cozy' | 'painted' | 'warmth' | 'toon'>>;

export const envUrl = (file: string) => new URL(`env/${file}`, document.baseURI).href;

const hdrCache = new Map<string, Promise<THREE.DataTexture>>();

export function loadHdr(id: string): Promise<THREE.DataTexture> {
  let p = hdrCache.get(id);
  if (!p) {
    p = new HDRLoader().loadAsync(envUrl(`${id}_1k.hdr`)).then((t) => {
      t.mapping = THREE.EquirectangularReflectionMapping;
      return t;
    });
    hdrCache.set(id, p);
  }
  return p;
}

// ------------------------------------------------------------------ table tops

type RGB = [number, number, number];
const hex = (c: string): RGB => {
  const v = parseInt(c.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
};
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

interface TableLook {
  /** mm covered by one texture tile. */
  tileMM: number;
  roughness: number;
  side: string;
  pixel: (u: number, v: number) => RGB;
  /** Photo-scanned wood (Poly Haven, CC0) with real normal + roughness maps instead of the procedural texture. */
  pbr?: string;
}

export interface PbrMaps {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
}

const pbrCache = new Map<string, PbrMaps>();

/** Colour / normal / roughness maps from public/tex (returned at once, filled in when loaded). Clone before setting repeat. */
export function pbrMaps(id: string): PbrMaps {
  const hit = pbrCache.get(id);
  if (hit) return hit;
  const loader = new THREE.TextureLoader();
  const load = (m: string, srgb: boolean) => {
    const t = loader.load(new URL(`tex/${id}_${m}.jpg`, document.baseURI).href);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const maps = { map: load('diff', true), normalMap: load('nor_gl', false), roughnessMap: load('rough', false) };
  pbrCache.set(id, maps);
  return maps;
}

/** Give a material wood maps repeating every `tileMM` (for geometry whose UVs are in mm, pass uvScale = 1). */
/** Per-wood finish: walnut is oiled, not lacquered — rougher and less reflective. */
const FINISH: Record<string, { roughness: number; env: number }> = {
  dark_wood: { roughness: 1.7, env: 0.65 },
  plywood: { roughness: 1.1, env: 0.8 },
  wood_table: { roughness: 1.15, env: 0.85 },
  wood_planks_grey: { roughness: 1.1, env: 0.8 },
};

export function applyPbr(mat: THREE.MeshStandardMaterial, id: string, repeatX: number, repeatY: number, impScale = 3) {
  const src = pbrMaps(id);
  for (const key of ['map', 'normalMap', 'roughnessMap'] as const) {
    const t = src[key].clone();
    t.repeat.set(repeatX, repeatY);
    t.needsUpdate = true;
    mat[key]?.dispose();
    mat[key] = t;
  }
  mat.bumpMap = null;
  mat.color.set(0xffffff);
  const f = FINISH[id] ?? { roughness: 1, env: 1 };
  mat.roughness = f.roughness;
  mat.envMapIntensity = f.env;
  mat.normalScale.set(1.4, 1.4);
  // A light layer of use: smudges, fingerprints, fine scratches, dust.
  addImperfections(mat, { scale: impScale, rough: 0.3, dirt: 0.1 });
  mat.needsUpdate = true;
}

function woodLook(opts: { dark: string; light: string; planks: number; knots?: boolean; seed: number; wash?: string; specks?: boolean }): (u: number, v: number) => RGB {
  const n = new PeriodicNoise(opts.seed);
  const n2 = new PeriodicNoise(opts.seed + 7);
  const dark = hex(opts.dark);
  const light = hex(opts.light);
  const rand = mulberry(opts.seed);
  const plankTint = Array.from({ length: opts.planks }, () => 0.88 + rand() * 0.2);
  const plankShift = Array.from({ length: opts.planks }, () => rand() * 50);
  // Knots: few, oval, stretched along the grain.
  const knots = opts.knots ? Array.from({ length: 3 }, () => ({ u: rand(), v: rand(), a: 0.02 + rand() * 0.02 })) : [];
  const specks = opts.specks
    ? Array.from({ length: 70 }, () => ({ u: rand(), v: rand(), r: 0.0012 + rand() * rand() * 0.01, c: hex(['#c23b22', '#2b6cb0', '#e0b030', '#3a8a55', '#f4f1ea', '#2a2a2a'][Math.floor(rand() * 6)]) }))
    : [];
  const wrap = (d: number) => d - Math.round(d);
  return (u, v) => {
    const pv = v * opts.planks;
    const p = Math.min(opts.planks - 1, Math.floor(pv));
    const y = pv - p;
    const s = plankShift[p];
    // Flat-sawn figure: growth rings cut at a shallow angle give wide earlywood bands with thin dark latewood lines
    // that sweep into "cathedral" arches.
    let t = y * 2.6 + 1.9 * n.fbm(u * 1.5 + s, y * 0.9, 2, 1, 3) + 0.25 * n2.fbm(u * 6 + s, y * 3, 6, 3, 2);
    let knot = 0;
    for (const k of knots) {
      const dx = wrap(u - k.u) / (k.a * 2.2);
      const dy = wrap(v - k.v) / k.a;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < 4) t += 0.5 / Math.max(d, 0.4); // rings swirl around the knot
      knot = Math.max(knot, 1 - smooth(0.7, 1.0, d));
    }
    const ring = t - Math.floor(t);
    const late = Math.exp(-Math.pow((ring - 0.85) / 0.06, 2));
    const grain = n2.fbm(u * 3 + s, y * 50, 3, 50, 2);
    const base = 0.25 + 0.15 * n.fbm(u * 2 + 3 * s, y * 2, 2, 2, 2);
    let c = mix(light, dark, clamp01(base + late * 0.5 + grain * 0.18));
    if (knot > 0) c = mix(c, dark.map((x) => x * 0.75) as RGB, knot * 0.85);
    c = c.map((x) => x * plankTint[p]) as RGB;
    // Seams between planks.
    const seam = Math.min(y, 1 - y);
    if (seam < 0.012) c = c.map((x) => x * (0.55 + 0.45 * (seam / 0.012))) as RGB;
    if (opts.wash) c = mix(c, hex(opts.wash), 0.6 + 0.12 * n.fbm(u * 4, v * 4, 4, 4, 2));
    for (const sp of specks) {
      const d = Math.hypot(wrap(u - sp.u), wrap(v - sp.v));
      if (d < sp.r) c = mix(c, sp.c, 0.85 * (1 - smooth(sp.r * 0.6, sp.r, d)));
    }
    return c;
  };
}

function marbleLook(seed: number): (u: number, v: number) => RGB {
  const n = new PeriodicNoise(seed);
  const n2 = new PeriodicNoise(seed + 3);
  const base = hex('#efece6');
  const vein = hex('#8f8b85');
  const warm = hex('#ddd3c4');
  return (u, v) => {
    // A few large, soft veins with branching hairlines, drifting diagonally.
    const w = n2.fbm(u * 1 + 0.3, v * 1, 1, 1, 4, 0.55);
    const main = n.fbm(u * 1 + 1.4 * w, v * 2 + 1.4 * w, 1, 2, 3, 0.5);
    const veinMain = Math.pow(1 - Math.abs(main), 9);
    const branch = n.fbm(u * 3 + 2.2 * w + 7.7, v * 3 + 2.2 * w, 3, 3, 3, 0.5);
    const veinBranch = Math.pow(1 - Math.abs(branch), 28) * smooth(0.2, 0.7, veinMain + 0.3);
    const cloud = n2.fbm(u * 3, v * 3, 3, 3, 4);
    const c = mix(base, warm, 0.25 + 0.35 * cloud);
    return mix(c, vein, clamp01(veinMain * 0.5 + veinBranch * 0.35));
  };
}

function slateLook(seed: number): (u: number, v: number) => RGB {
  const n = new PeriodicNoise(seed);
  const a = hex('#3d4246');
  const b = hex('#565d61');
  return (u, v) => {
    const cleft = n.fbm(u * 3, v * 12, 3, 12, 4); // layered cleft texture
    const speck = n.fbm(u * 40, v * 40, 40, 40, 2);
    return mix(a, b, clamp01(0.5 + 0.45 * cleft + 0.15 * speck));
  };
}

export function tableLook(style: TableStyle): TableLook {
  switch (style) {
    case 'workbench':
      return { tileMM: 500, roughness: 0.75, side: '#8a6a45', pbr: 'plywood', pixel: woodLook({ dark: '#9c7547', light: '#d9b98a', planks: 6, knots: true, seed: 11, specks: true }) };
    case 'oak':
      return { tileMM: 1000, roughness: 0.55, side: '#6e4c2c', pbr: 'wood_table', pixel: woodLook({ dark: '#7a5431', light: '#c49a68', planks: 5, seed: 23 }) };
    case 'walnut':
      return { tileMM: 1400, roughness: 0.45, side: '#3b2618', pbr: 'dark_wood', pixel: woodLook({ dark: '#3a2416', light: '#7d5536', planks: 5, seed: 37 }) };
    case 'whitewash':
      return { tileMM: 1500, roughness: 0.65, side: '#d8d2c8', pbr: 'wood_planks_grey', pixel: woodLook({ dark: '#8e7a62', light: '#c9b79c', planks: 6, knots: true, seed: 41, wash: '#efebe4' }) };
    case 'marble':
      return { tileMM: 800, roughness: 0.22, side: '#dcd8d1', pixel: marbleLook(53) };
    case 'slate':
      return { tileMM: 600, roughness: 0.85, side: '#3a3f42', pixel: slateLook(61) };
    default:
      return { tileMM: 1000, roughness: 0.6, side: '#c9c1b3', pixel: () => hex('#d6cfc2') };
  }
}

const tableTexCache = new Map<TableStyle, THREE.Texture>();

export function tableTexture(style: TableStyle): THREE.Texture {
  const hit = tableTexCache.get(style);
  if (hit) return hit;
  const look = tableLook(style);
  const S = style === 'studio' ? 8 : 1024;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const img = g.createImageData(S, S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const [r, gg, b] = look.pixel(x / S, y / S);
      const k = (y * S + x) * 4;
      img.data[k] = r;
      img.data[k + 1] = gg;
      img.data[k + 2] = b;
      img.data[k + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  tableTexCache.set(style, t);
  return t;
}

let matTex: THREE.Texture | null = null;

/** Green self-healing cutting mat: 10 mm grid, bold every 50 mm, 45° guides, 1 tile = 300 mm. */
export function cuttingMatTexture(): THREE.Texture {
  if (matTex) return matTex;
  const S = 1500; // 5 px per mm
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  g.fillStyle = '#2f5b48';
  g.fillRect(0, 0, S, S);
  const n = new PeriodicNoise(99);
  const img = g.getImageData(0, 0, S, S);
  for (let i = 0; i < S * S; i += 1) {
    const x = i % S, y = (i - x) / S;
    const f = 1 + 0.05 * n.fbm(x / S * 6, y / S * 6, 6, 6, 3) + 0.03 * (Math.random() - 0.5);
    img.data[i * 4] *= f;
    img.data[i * 4 + 1] *= f;
    img.data[i * 4 + 2] *= f;
  }
  g.putImageData(img, 0, 0);
  g.strokeStyle = 'rgba(220,235,225,0.55)';
  for (let mm = 0; mm <= 300; mm += 10) {
    const p = mm * 5 + 0.5;
    g.lineWidth = mm % 50 === 0 ? 2.2 : 0.9;
    g.beginPath(); g.moveTo(p, 0); g.lineTo(p, S); g.stroke();
    g.beginPath(); g.moveTo(0, p); g.lineTo(S, p); g.stroke();
  }
  g.strokeStyle = 'rgba(240,210,120,0.45)';
  g.lineWidth = 1.2;
  for (let k = -S; k <= S; k += 250) {
    g.beginPath(); g.moveTo(k, 0); g.lineTo(k + S, S); g.stroke();
    g.beginPath(); g.moveTo(k + S, 0); g.lineTo(k, S); g.stroke();
  }
  // A few cut marks from earlier work.
  const r = mulberry(5);
  g.strokeStyle = 'rgba(160,190,175,0.35)';
  g.lineWidth = 1;
  for (let i = 0; i < 40; i++) {
    const x = r() * S, y = r() * S, a = r() * Math.PI, l = 40 + r() * 300;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  matTex = t;
  return t;
}
