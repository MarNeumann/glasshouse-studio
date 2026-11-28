/**
 * Things lying on the table in the pretty view: stained-glass tools, glass offcuts, the printed pattern of the
 * current design, and a few cosy bits. Everything is modelled procedurally in real millimetres.
 */
import * as THREE from 'three';
import { type SolvedDesign, flattenDesign, mulberry } from '@glasshouse/core';
import { UV_MM, realisticGlass } from './materials.ts';
import { addGlossMarks } from './imperfections.ts';
import { GLASS_LIBRARY } from '@glasshouse/core';

const std = (color: string, roughness = 0.5, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const STEEL = std('#c3c6c9', 0.28, 1);
const DARK_STEEL = std('#4a4d51', 0.4, 0.9);
const COPPER = std('#c7784a', 0.32, 1);
for (const m of [STEEL, DARK_STEEL, COPPER]) addGlossMarks(m, 1);

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, at: [number, number, number] = [0, 0, 0]): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(...at);
  return m;
}

/** Rotate a Y-axis primitive so it lies along +X. */
const alongX = (m: THREE.Mesh) => {
  m.rotation.z = -Math.PI / 2;
  return m;
};

// ------------------------------------------------------------------ tools

function glassCutter(): THREE.Group {
  const g = new THREE.Group();
  g.add(alongX(mesh(new THREE.CapsuleGeometry(8, 82, 6, 18), std('#2f6fae', 0.42), [0, 0, 0])));
  g.add(alongX(mesh(new THREE.CylinderGeometry(6.5, 6.5, 14, 24), STEEL, [52, 0, 0])));
  g.add(alongX(mesh(new THREE.CylinderGeometry(4, 3, 24, 16), STEEL, [70, 0, 0])));
  g.add(mesh(new THREE.BoxGeometry(10, 12, 7), DARK_STEEL, [86, -1, 0]));
  const wheel = mesh(new THREE.CylinderGeometry(3.2, 3.2, 1.4, 24), STEEL, [91, -5, 0]);
  wheel.rotation.x = Math.PI / 2;
  g.add(wheel);
  g.position.y = 8;
  return g;
}

function solderingIron(): THREE.Group {
  const g = new THREE.Group();
  const rubber = std('#1f2124', 0.75);
  g.add(alongX(mesh(new THREE.CapsuleGeometry(11, 96, 6, 20), rubber, [0, 0, 0])));
  for (let i = 0; i < 7; i++) {
    const ring = mesh(new THREE.TorusGeometry(11.2, 1.1, 8, 24), std('#3b3e42', 0.6), [-30 + i * 10, 0, 0]);
    ring.rotation.y = Math.PI / 2;
    g.add(ring);
  }
  g.add(alongX(mesh(new THREE.CylinderGeometry(9, 7, 16, 20), std('#55585c', 0.5, 0.6), [64, 0, 0])));
  g.add(alongX(mesh(new THREE.CylinderGeometry(3.4, 3.4, 92, 14), std('#aaa398', 0.3, 1), [117, 0, 0])));
  g.add(alongX(mesh(new THREE.ConeGeometry(3.4, 18, 14), std('#5f5a55', 0.35, 1), [172, 0, 0])));
  // Cable trailing off to the back.
  const cable = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-58, 0, 0), new THREE.Vector3(-100, -6, 10), new THREE.Vector3(-150, -10, 40),
    new THREE.Vector3(-210, -10, 30), new THREE.Vector3(-280, -10, 70),
  ]);
  g.add(mesh(new THREE.TubeGeometry(cable, 48, 3, 8), std('#191a1c', 0.6)));
  g.position.y = 11;
  return g;
}

function ironStand(): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(48, 52, 12, 40), std('#2b2d30', 0.5, 0.7), [0, 6, 0]));
  g.add(mesh(new THREE.BoxGeometry(46, 8, 34), std('#e4bf3c', 1), [-12, 16, 0]));
  // Coil spring holder, leaning.
  const pts: THREE.Vector3[] = [];
  for (let t = 0; t <= 1; t += 0.004) {
    const a = t * Math.PI * 2 * 9;
    const r = 13 + 9 * t;
    pts.push(new THREE.Vector3(Math.cos(a) * r, t * 95, Math.sin(a) * r));
  }
  const coil = mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 600, 1.3, 6), STEEL, [18, 12, 0]);
  coil.rotation.z = -0.55;
  g.add(coil);
  return g;
}

function copperFoil(): THREE.Group {
  const ring = (outer: number, inner: number, depth: number) => {
    const s = new THREE.Shape();
    s.absarc(0, 0, outer, 0, Math.PI * 2, false);
    const hole = new THREE.Path();
    hole.absarc(0, 0, inner, 0, Math.PI * 2, true);
    s.holes.push(hole);
    const geo = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 48 });
    geo.rotateX(-Math.PI / 2);
    return geo;
  };
  const g = new THREE.Group();
  g.add(mesh(ring(33, 13.5, 6.4), COPPER));
  g.add(mesh(ring(13.5, 11.5, 6.8), std('#cdb68c', 0.9)));
  return g;
}

function solderSpool(): THREE.Group {
  const g = new THREE.Group();
  const plastic = std('#3463b4', 0.45);
  const flange = new THREE.CylinderGeometry(30, 30, 3, 40);
  g.add(mesh(flange, plastic, [0, 1.5, 0]));
  g.add(mesh(flange, plastic, [0, 18.5, 0]));
  g.add(mesh(new THREE.CylinderGeometry(25, 25, 14, 40), std('#b5b9bd', 0.35, 0.9), [0, 10, 0]));
  g.add(mesh(new THREE.CylinderGeometry(6, 6, 20.5, 20), std('#e9e6df', 0.6), [0, 10, 0]));
  return g;
}

function pliers(): THREE.Group {
  const g = new THREE.Group();
  const grip = std('#c33a2e', 0.55);
  for (const side of [1, -1]) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(6, 0, 0), new THREE.Vector3(40, 0, 5 * side), new THREE.Vector3(90, 0, 13 * side), new THREE.Vector3(140, 0, 17 * side),
    ]);
    g.add(mesh(new THREE.TubeGeometry(curve, 24, 4, 10), DARK_STEEL));
    const gripCurve = new THREE.CatmullRomCurve3([new THREE.Vector3(55, 0, 8 * side), new THREE.Vector3(95, 0, 13.5 * side), new THREE.Vector3(142, 0, 17 * side)]);
    g.add(mesh(new THREE.TubeGeometry(gripCurve, 20, 6.2, 12, false), grip));
  }
  g.add(mesh(new THREE.BoxGeometry(34, 9, 20), DARK_STEEL, [-14, 0, 0]));
  g.add(mesh(new THREE.CylinderGeometry(5.5, 5.5, 12, 18), STEEL, [2, 0, 0]));
  g.position.y = 6;
  return g;
}

function pencil(): THREE.Group {
  const g = new THREE.Group();
  g.add(alongX(mesh(new THREE.CylinderGeometry(3.6, 3.6, 150, 6), std('#f0c02c', 0.45))));
  g.add(alongX(mesh(new THREE.ConeGeometry(3.6, 14, 6), std('#e3c497', 0.8), [82, 0, 0])));
  g.add(alongX(mesh(new THREE.ConeGeometry(1.3, 5, 8), std('#2d2d2d', 0.4), [88.5, 0, 0])));
  g.add(alongX(mesh(new THREE.CylinderGeometry(3.8, 3.8, 8, 12), STEEL, [-79, 0, 0])));
  g.add(alongX(mesh(new THREE.CylinderGeometry(3.6, 3.6, 8, 12), std('#e89aa0', 0.8), [-87, 0, 0])));
  g.position.y = 3.6;
  return g;
}

function ruler(): THREE.Mesh {
  const c = document.createElement('canvas');
  c.width = 1200;
  c.height = 112;
  const x = c.getContext('2d')!;
  x.fillStyle = '#d4d7da';
  x.fillRect(0, 0, c.width, c.height);
  x.fillStyle = '#2b2d30';
  for (let mm = 0; mm <= 300; mm++) {
    const h = mm % 10 === 0 ? 34 : mm % 5 === 0 ? 24 : 14;
    x.fillRect(mm * 4, 0, 1.4, h);
    if (mm % 10 === 0 && mm > 0 && mm < 300) {
      x.font = 'bold 20px sans-serif';
      x.fillText(String(mm / 10), mm * 4 - 6, 58);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const side = std('#c9ccd0', 0.3, 0.95);
  const top = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.48, metalness: 0.75 });
  return mesh(new THREE.BoxGeometry(300, 1.2, 28), [side, side, top, side, side, side] as unknown as THREE.Material, [0, 0.6, 0]);
}

/** Small pieces of real library glass, as if cut from sheets. */
function offcuts(seed: number): THREE.Group {
  const g = new THREE.Group();
  const r = mulberry(seed);
  const ids = ['emerald-streaky', 'amber', 'cobalt', 'ruby', 'violet-streaky', 'fire-streaky', 'sea-streaky', 'honey-seedy'];
  const lib = new Map(GLASS_LIBRARY.map((x) => [x.id, x]));
  for (let i = 0; i < 6; i++) {
    const n = 4 + Math.floor(r() * 3);
    const shape = new THREE.Shape();
    const a0 = r() * Math.PI * 2;
    for (let k = 0; k < n; k++) {
      const a = a0 + (k / n) * Math.PI * 2 + (r() - 0.5) * 0.6;
      const rad = 22 + r() * 34;
      const p = [Math.cos(a) * rad * 1.3, Math.sin(a) * rad];
      if (k === 0) shape.moveTo(p[0], p[1]);
      else shape.lineTo(p[0], p[1]);
    }
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 3, bevelEnabled: false });
    geo.rotateX(-Math.PI / 2);
    const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) / UV_MM + i * 0.37, uv.getY(k) / UV_MM + i * 0.61);
    const set = realisticGlass(lib.get(ids[i % ids.length])!);
    const m = mesh(geo, set.filter, [(i % 3) * 62 - 60 + (r() - 0.5) * 20, (i > 2 ? 3.2 : 0) + 0.1, Math.floor(i / 3) * 48 - 24 + (r() - 0.5) * 16]);
    m.rotation.y = r() * Math.PI;
    m.renderOrder = 1;
    if (set.body) {
      const b = new THREE.Mesh(geo, set.body);
      b.renderOrder = 2;
      m.add(b);
    }
    const s = new THREE.Mesh(geo, set.shine);
    s.renderOrder = 3;
    m.add(s);
    g.add(m);
  }
  return g;
}

/** The printed cut sheet of the current design (first page's worth of pieces). */
function patternSheet(solved: SolvedDesign): THREE.Mesh {
  const W = 210, H = 297, K = 4;
  const c = document.createElement('canvas');
  c.width = W * K;
  c.height = H * K;
  const x = c.getContext('2d')!;
  x.fillStyle = '#fbfaf4';
  x.fillRect(0, 0, c.width, c.height);
  x.fillStyle = '#3a3a3a';
  x.font = `bold ${7 * K}px sans-serif`;
  x.fillText(solved.design.name, 12 * K, 18 * K);
  x.font = `${4 * K}px sans-serif`;
  x.fillStyle = '#777';
  x.fillText('cut pattern', 12 * K, 25 * K);
  // Scaled down so the whole pattern fits on the sheet (it's set dressing, the real PDF is 1:1).
  const all = flattenDesign(solved).sort((a, b) => b.height - a.height);
  const area = all.reduce((t, p) => t + (p.width + 8) * (p.height + 8), 0);
  const sc = Math.min(1, Math.sqrt(((W - 24) * (H - 48) * 0.55) / Math.max(area, 1)));
  const pieces = all.map((p) => ({ ...p, width: p.width * sc, height: p.height * sc, cut: p.cut.map(([u, v]) => [u * sc, v * sc] as [number, number]) }));
  let px = 12, py = 32, shelf = 0;
  x.lineJoin = 'round';
  for (const p of pieces) {
    if (px + p.width > W - 10) { px = 12; py += shelf + 8; shelf = 0; }
    if (py + p.height > H - 12) break;
    x.beginPath();
    p.cut.forEach(([u, v], i) => (i ? x.lineTo : x.moveTo).call(x, (px + u) * K, (py + p.height - v) * K));
    x.closePath();
    x.strokeStyle = '#2d2d2d';
    x.lineWidth = 1.6;
    x.stroke();
    x.fillStyle = '#555';
    x.font = `bold ${3.2 * K}px sans-serif`;
    x.fillText(`${p.ids[0]}${p.ids.length > 1 ? ` ×${p.ids.length}` : ''}`, (px + 3) * K, (py + p.height / 2 + 1) * K);
    px += p.width + 8;
    shelf = Math.max(shelf, p.height);
  }
  // A few pencil ticks and a coffee-ring for good measure.
  x.strokeStyle = 'rgba(120,90,60,0.18)';
  x.lineWidth = 3 * K;
  x.beginPath();
  x.arc(160 * K, 250 * K, 32 * K, 0.4, 5.6);
  x.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const m = mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92 }), [0, 0.35, 0]);
  m.rotation.x = -Math.PI / 2;
  return m;
}

// ------------------------------------------------------------------ cosy

function mug(): THREE.Group {
  const g = new THREE.Group();
  const pts = [
    new THREE.Vector2(0, 0), new THREE.Vector2(38, 0), new THREE.Vector2(41, 4), new THREE.Vector2(42, 90), new THREE.Vector2(40, 92),
    new THREE.Vector2(37, 90), new THREE.Vector2(36, 8), new THREE.Vector2(0, 8),
  ];
  const glaze = new THREE.MeshPhysicalMaterial({ color: '#9fbfa6', roughness: 0.35, clearcoat: 0.6 });
  g.add(mesh(new THREE.LatheGeometry(pts, 48), glaze));
  const handle = mesh(new THREE.TorusGeometry(20, 6, 12, 28, Math.PI), glaze, [41, 48, 0]);
  handle.rotation.z = -Math.PI / 2;
  g.add(handle);
  const tea = mesh(new THREE.CircleGeometry(36.5, 40), new THREE.MeshPhysicalMaterial({ color: '#5a3216', roughness: 0.05, clearcoat: 1 }), [0, 74, 0]);
  tea.rotation.x = -Math.PI / 2;
  g.add(tea);
  return g;
}

function plant(seed: number): THREE.Group {
  const g = new THREE.Group();
  const pot = [
    new THREE.Vector2(0, 0), new THREE.Vector2(40, 0), new THREE.Vector2(50, 62), new THREE.Vector2(55, 64), new THREE.Vector2(55, 76),
    new THREE.Vector2(49, 76), new THREE.Vector2(46, 66), new THREE.Vector2(0, 66),
  ];
  g.add(mesh(new THREE.LatheGeometry(pot, 40), std('#c46a43', 0.85)));
  const soil = mesh(new THREE.CircleGeometry(46, 32), std('#3a2a20', 1), [0, 68, 0]);
  soil.rotation.x = -Math.PI / 2;
  g.add(soil);
  // Succulent rosette.
  const r = mulberry(seed);
  const leafGeo = new THREE.SphereGeometry(1, 14, 10);
  const greens = ['#7fae7a', '#6c9e70', '#8fbd86', '#5f8f66'];
  for (let ring = 0; ring < 4; ring++) {
    const n = 7 + ring * 2;
    const len = 34 - ring * 6;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + ring * 0.4 + r() * 0.2;
      const leaf = mesh(leafGeo, std(greens[(k + ring) % greens.length], 0.55));
      leaf.scale.set(len * 0.32, len * 0.12, len);
      const tilt = 0.35 + ring * 0.25;
      leaf.position.set(Math.sin(a) * len * 0.55, 72 + ring * 6 + Math.sin(tilt) * len * 0.3, Math.cos(a) * len * 0.55);
      leaf.rotation.set(-tilt, a, 0, 'YXZ');
      leaf.rotation.order = 'YXZ';
      leaf.rotation.y = a;
      leaf.rotation.x = -tilt;
      g.add(leaf);
    }
  }
  return g;
}

// ------------------------------------------------------------------ layout

export interface PropOptions {
  tools: boolean;
  cozy: boolean;
}

/** Everything placed around the design; `half` = half the design's footprint (mm). */
export function buildProps(solved: SolvedDesign, half: number, opts: PropOptions): THREE.Group {
  const g = new THREE.Group();
  const place = (obj: THREE.Object3D, angleDeg: number, extra: number, rot: number) => {
    const a = THREE.MathUtils.degToRad(angleDeg);
    const d = half + extra;
    obj.position.x += Math.cos(a) * d;
    obj.position.z += Math.sin(a) * d;
    obj.rotation.y += rot;
    g.add(obj);
  };
  // Angles are in the table plane; the default camera looks from ~45° (front), so tall things go to the back.
  if (opts.tools) {
    place(patternSheet(solved), 75, 175, 0.18);
    place(pencil(), 60, 270, 2.2);
    place(offcuts(7), 12, 150, 0.4);
    place(glassCutter(), 38, 265, -0.9);
    place(ruler(), 330, 175, 0.5);
    place(copperFoil(), 118, 150, 0);
    place(solderSpool(), 140, 230, 0);
    place(ironStand(), 215, 175, 0.3);
    place(solderingIron(), 190, 255, 1.9);
    place(pliers(), 292, 185, -1.2);
  }
  if (opts.cozy) {
    place(mug(), 160, 330, 0.8);
    place(plant(3), 250, 300, 0);
  }
  g.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      const m = o as THREE.Mesh;
      const transparent = Array.isArray(m.material) ? false : (m.material as THREE.Material).transparent;
      m.castShadow = !transparent;
      m.receiveShadow = !transparent;
    }
  });
  return g;
}

