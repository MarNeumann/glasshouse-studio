import * as THREE from 'three';
import { CAME_COLORS, type CameColor, type GlassMaterial, type GlassTexture, glassTexture } from '@glasshouse/core';
import { addGlossMarks } from './imperfections.ts';

/** Pane UVs are in units of this many mm; textures set `repeat` to match their own tile size. */
export const UV_MM = 100;

const TEX_SIZE = 512;

function dataTexture(data: Uint8Array, size: number, srgb: boolean, tileMM: number): THREE.DataTexture {
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.repeat.set(UV_MM / tileMM, UV_MM / tileMM);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

function grey(src: Uint8ClampedArray): Uint8Array {
  const out = new Uint8Array(src.length * 4);
  for (let i = 0; i < src.length; i++) {
    out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = src[i];
    out[i * 4 + 3] = 255;
  }
  return out;
}

interface Maps {
  tex: GlassTexture;
  color: THREE.DataTexture;
  transmission: THREE.DataTexture;
  bump: THREE.DataTexture | null;
  meanTransmission: number;
}

const mapCache = new Map<string, Maps>();

function maps(g: GlassMaterial): Maps {
  const hit = mapCache.get(g.id);
  if (hit) return hit;
  const tex = glassTexture(g, TEX_SIZE);
  let sum = 0;
  for (let i = 0; i < tex.transmission.length; i += 7) sum += tex.transmission[i];
  const m: Maps = {
    tex,
    color: dataTexture(new Uint8Array(tex.color.buffer.slice(0)), tex.size, true, tex.tileMM),
    transmission: dataTexture(grey(tex.transmission), tex.size, false, tex.tileMM),
    bump: tex.bump ? dataTexture(grey(tex.bump), tex.size, false, tex.tileMM) : null,
    meanTransmission: sum / Math.ceil(tex.transmission.length / 7) / 255,
  };
  mapCache.set(g.id, m);
  return m;
}

// ------------------------------------------------------------------ swatches

const swatchCache = new Map<string, string>();

/** Small rendered preview of the actual texture (data URL) for the palette. */
export function swatchUrl(g: GlassMaterial): string {
  const hit = swatchCache.get(g.id);
  if (hit) return hit;
  const S = 96;
  const t = glassTexture(g, S);
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(S, S);
  for (let k = 0; k < S * S; k++) {
    let shade = 1;
    if (t.bump) {
      const x = k % S, y = (k - x) / S;
      const kx = y * S + ((x + 1) % S), ky = ((y + 1) % S) * S + x;
      shade = 1 + ((t.bump[kx] - t.bump[k]) + (t.bump[ky] - t.bump[k])) / 255;
    }
    // Clear-ish glass is shown over a light backdrop, opal as is.
    for (let ch = 0; ch < 3; ch++) img.data[k * 4 + ch] = Math.min(255, t.color[k * 4 + ch] * shade);
    img.data[k * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const url = c.toDataURL('image/png');
  swatchCache.set(g.id, url);
  return url;
}

// ------------------------------------------------------------------ materials

const schematicCache = new Map<string, THREE.Material>();

/** Readable tinted glass for the schematic view (same pattern as the realistic one). */
export function schematicGlass(g: GlassMaterial): THREE.Material {
  const hit = schematicCache.get(g.id);
  if (hit) return hit;
  const isClear = g.id === 'clear';
  const m = new THREE.MeshPhysicalMaterial({
    color: isClear ? 0xd2ece4 : 0xffffff,
    metalness: 0,
    roughness: 0.08,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
    envMapIntensity: 1.3,
    clearcoat: 1,
    clearcoatRoughness: 0.05,
  });
  if (isClear) {
    m.opacity = 0.26;
  } else {
    const mp = maps(g);
    m.map = mp.color;
    m.opacity = Math.min(0.92, 0.5 + 0.45 * (1 - mp.meanTransmission));
  }
  schematicCache.set(g.id, m);
  return m;
}

const BUMP: Record<GlassMaterial['surface'], number> = { smooth: 0, seedy: 0.8, hammered: 3, ripple: 2.4, granite: 1.4, frosted: 0 };

/**
 * Realistic stained glass as three layers, so any number of panes behind each other show correctly
 * (three.js transmission only "sees" opaque objects through a pane, which made glass behind glass vanish):
 *   filter — multiplies everything behind by the glass colour (order-independent, works through many layers)
 *   body   — milky lit colour where the glass is opal (alpha = opal density); null for fully clear glass
 *   shine  — additive Fresnel reflection of the room, with the rolled surface as bump
 */
export interface GlassSet {
  filter: THREE.Material;
  body: THREE.Material | null;
  shine: THREE.Material;
}

const setCache = new Map<string, GlassSet>();

export function realisticGlass(g: GlassMaterial): GlassSet {
  const hit = setCache.get(g.id);
  if (hit) return hit;
  const mp = maps(g);
  const { tex } = mp;
  const n = tex.size * tex.size;

  // Filter colour = glass colour × how much light passes (opal parts block, body layer supplies their colour).
  const filterData = new Uint8Array(n * 4);
  const opalData = new Uint8Array(n * 4);
  let opalSum = 0;
  for (let i = 0; i < n; i++) {
    const t = tex.transmission[i] / 255;
    const pass = (0.06 + 0.94 * t) * 0.96; // even clear glass absorbs/reflects a few percent
    for (let c = 0; c < 3; c++) filterData[i * 4 + c] = tex.color[i * 4 + c] * pass;
    filterData[i * 4 + 3] = 255;
    const o = Math.round((1 - t) * 255);
    opalData[i * 4] = opalData[i * 4 + 1] = opalData[i * 4 + 2] = o;
    opalData[i * 4 + 3] = 255;
    opalSum += 1 - t;
  }
  const filter = new THREE.MeshBasicMaterial({
    map: dataTexture(filterData, tex.size, true, tex.tileMM),
    blending: THREE.MultiplyBlending,
    premultipliedAlpha: true,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });

  let body: THREE.Material | null = null;
  if (g.surface === 'frosted') {
    body = new THREE.MeshStandardMaterial({ color: '#f2f5f4', roughness: 0.9, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide });
  } else if (opalSum / n > 0.02) {
    body = new THREE.MeshStandardMaterial({
      map: mp.color,
      alphaMap: dataTexture(opalData, tex.size, false, tex.tileMM),
      transparent: true,
      depthWrite: false,
      roughness: 0.45,
      side: THREE.DoubleSide,
      envMapIntensity: 0.9,
    });
  }

  const shine = new THREE.MeshPhysicalMaterial({
    color: 0x000000,
    metalness: 0,
    roughness: g.surface === 'frosted' ? 0.45 : 0.03,
    ior: 1.52,
    specularIntensity: 1,
    envMapIntensity: 1.2,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  // Fingerprints and smudges on the glass: they show up in the reflections (UVs are 10 cm units → ~30 cm tiles).
  addGlossMarks(shine, UV_MM / 300);
  shine.roughness = g.surface === 'frosted' ? 0.5 : 0.16;
  if (mp.bump) {
    shine.bumpMap = mp.bump;
    shine.bumpScale = BUMP[g.surface];
    if (body instanceof THREE.MeshStandardMaterial) {
      body.bumpMap = mp.bump;
      body.bumpScale = BUMP[g.surface];
    }
  }
  const set = { filter, body, shine };
  setCache.set(g.id, set);
  return set;
}

const cameCache = new Map<CameColor, THREE.MeshStandardMaterial>();

export function cameMaterial(id: CameColor): THREE.MeshStandardMaterial {
  const hit = cameCache.get(id);
  if (hit) return hit;
  const c = CAME_COLORS.find((x) => x.id === id) ?? CAME_COLORS[0];
  const m = new THREE.MeshStandardMaterial({ color: c.color, metalness: c.metalness, roughness: c.roughness, envMapIntensity: 1.3 });
  addGlossMarks(m, 2);
  cameCache.set(id, m);
  return m;
}
