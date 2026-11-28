/**
 * Imperfection ("grunge") maps: very light smudges, fingerprints, fine scratches and dust that break up perfectly
 * clean CG surfaces. Generated procedurally (seamless 1024² tiles), applied in two ways:
 *  - surfaces with a colour map: injected into the shader (roughness up where marked, a hint darker where dirty)
 *  - glass and plain metals: used as their roughness map (clean ≈ the material's own roughness, marks a bit rougher)
 */
import * as THREE from 'three';
import { PeriodicNoise, mulberry } from '@glasshouse/core';

const S = 1024;

function canvas(): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = c.height = S;
  return [c, c.getContext('2d')!];
}

/** Draw with wrap-around so the tile is seamless. */
function wrapped(draw: (dx: number, dy: number) => void) {
  for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) draw(dx, dy);
}

/** Marks layer: white = mark (smudges, fingerprints, scratches, dust) on black. */
function marks(seed: number): HTMLCanvasElement {
  const [c, g] = canvas();
  const r = mulberry(seed);
  g.fillStyle = '#000';
  g.fillRect(0, 0, S, S);
  // Smudges: soft, wiped blobs.
  for (let i = 0; i < 26; i++) {
    const x = r() * S, y = r() * S, rad = 40 + r() * 150, a = 0.05 + r() * 0.12;
    const sx = 0.6 + r() * 1.2;
    wrapped((dx, dy) => {
      g.save();
      g.translate(x + dx, y + dy);
      g.rotate(r() * Math.PI);
      g.scale(sx, 1);
      const gr = g.createRadialGradient(0, 0, 0, 0, 0, rad);
      gr.addColorStop(0, `rgba(255,255,255,${a})`);
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
      g.fillRect(-rad, -rad, rad * 2, rad * 2);
      g.restore();
    });
  }
  // Fingerprints: broken concentric ridges in a slightly tilted oval.
  for (let i = 0; i < 9; i++) {
    const x = r() * S, y = r() * S, rot = r() * Math.PI * 2, w = 16 + r() * 8, h = w * 1.35, a = 0.18 + r() * 0.2;
    wrapped((dx, dy) => {
      g.save();
      g.translate(x + dx, y + dy);
      g.rotate(rot);
      g.strokeStyle = `rgba(255,255,255,${a})`;
      g.lineWidth = 1.1;
      for (let k = 1; k < 14; k++) {
        const t = k / 14;
        g.setLineDash([3 + r() * 6, 1 + r() * 3]);
        g.beginPath();
        g.ellipse(0, (1 - t) * h * 0.25, w * t, h * t, 0, Math.PI * (0.05 + r() * 0.1), Math.PI * (1.95 - r() * 0.1));
        g.stroke();
      }
      g.restore();
    });
  }
  g.setLineDash([]);
  // Fine scratches: short, slightly curved hairlines.
  for (let i = 0; i < 160; i++) {
    const x = r() * S, y = r() * S, len = 10 + r() * r() * 160, ang = r() * Math.PI, bend = (r() - 0.5) * 20;
    const a = 0.08 + r() * 0.22;
    wrapped((dx, dy) => {
      g.strokeStyle = `rgba(255,255,255,${a})`;
      g.lineWidth = 0.6 + r() * 0.6;
      g.beginPath();
      g.moveTo(x + dx, y + dy);
      g.quadraticCurveTo(x + dx + Math.cos(ang) * len * 0.5 + bend, y + dy + Math.sin(ang) * len * 0.5 - bend, x + dx + Math.cos(ang) * len, y + dy + Math.sin(ang) * len);
      g.stroke();
    });
  }
  // Dust specks.
  for (let i = 0; i < 2200; i++) {
    g.fillStyle = `rgba(255,255,255,${0.15 + r() * 0.35})`;
    g.fillRect(r() * S, r() * S, r() < 0.9 ? 1 : 2, r() < 0.9 ? 1 : 2);
  }
  return c;
}

let surfaceTex: THREE.Texture | null = null;
let glossTex: THREE.Texture | null = null;

/** R = roughness marks, G = dirt (low-frequency grime + dust). */
export function surfaceImperfections(): THREE.Texture {
  if (surfaceTex) return surfaceTex;
  const m = marks(7);
  const [c, g] = canvas();
  g.drawImage(m, 0, 0);
  const img = g.getImageData(0, 0, S, S);
  const n = new PeriodicNoise(31);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const k = (y * S + x) * 4;
    const grime = Math.max(0, n.fbm((x / S) * 4, (y / S) * 4, 4, 4, 4) * 0.8 + 0.1);
    img.data[k + 1] = Math.min(255, grime * 255 * 0.6 + img.data[k] * 0.35);
  }
  g.putImageData(img, 0, 0);
  surfaceTex = new THREE.CanvasTexture(c);
  surfaceTex.wrapS = surfaceTex.wrapT = THREE.RepeatWrapping;
  return surfaceTex;
}

/** Roughness map for glass & metal: 0.3 where clean (so material.roughness / 0.3 keeps its look), up to 1 on marks. */
export function glossImperfections(): THREE.Texture {
  if (glossTex) return glossTex;
  const m = marks(19);
  const [c, g] = canvas();
  g.fillStyle = 'rgb(77,77,77)';
  g.fillRect(0, 0, S, S);
  g.globalCompositeOperation = 'lighter';
  g.drawImage(m, 0, 0);
  glossTex = new THREE.CanvasTexture(c);
  glossTex.wrapS = glossTex.wrapT = THREE.RepeatWrapping;
  return glossTex;
}

/**
 * Blend imperfections into a material that has a colour map: roughness goes up on marks, dirt darkens slightly.
 * `scale` = how many imperfection tiles per colour-map tile.
 */
export function addImperfections(mat: THREE.MeshStandardMaterial, opts: { scale?: number; rough?: number; dirt?: number } = {}) {
  const tex = surfaceImperfections();
  const scale = opts.scale ?? 1;
  const rough = opts.rough ?? 0.35;
  const dirt = opts.dirt ?? 0.12;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.tImp = { value: tex };
    shader.uniforms.impScale = { value: scale };
    shader.uniforms.impRough = { value: rough };
    shader.uniforms.impDirt = { value: dirt };
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform sampler2D tImp;\nuniform float impScale;\nuniform float impRough;\nuniform float impDirt;\nvoid main() {')
      .replace('#include <map_fragment>', `#include <map_fragment>
      #ifdef USE_MAP
        vec4 impS = texture2D(tImp, vMapUv * impScale);
        diffuseColor.rgb *= 1.0 - impS.g * impDirt;
      #endif`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      #ifdef USE_MAP
        roughnessFactor = clamp(roughnessFactor + texture2D(tImp, vMapUv * impScale).r * impRough, 0.04, 1.0);
      #endif`);
  };
  mat.customProgramCacheKey = () => `imp-${scale}-${rough}-${dirt}`;
  mat.needsUpdate = true;
}

/** Glass / bare metal: marks as a roughness map (keeps the material's own roughness where clean). */
export function addGlossMarks(mat: THREE.MeshStandardMaterial, repeat = 1) {
  const t = glossImperfections().clone();
  t.repeat.set(repeat, repeat);
  t.needsUpdate = true;
  mat.roughnessMap = t;
  mat.roughness = Math.min(1, mat.roughness / 0.3);
  mat.needsUpdate = true;
}
