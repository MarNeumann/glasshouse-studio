import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { CSS2DObject, CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { type GlassDesign, type Handle, type NumberSpec, type Pane, SPECS, centroid3, glassById, offsetConvex, solveDesign, toWorld } from '@glasshouse/core';
import { AMBIENCES, type Ambience, type AmbienceTweaks, applyPbr, cuttingMatTexture, loadHdr, tableLook, tableTexture } from './ambience.ts';
import { buildProps } from './props.ts';

/** Fixed table (mm). Parts must stand within BUILD_RADIUS of its centre; props lie in a ring around that. */
export const TABLE_RADIUS = 950;
export const BUILD_RADIUS = 600;
const PROPS_RING = 360;

/** Keep a ground position inside the build area. */
export function clampToBuild(p: [number, number]): [number, number] {
  const r = Math.hypot(p[0], p[1]);
  if (r <= BUILD_RADIUS) return p;
  const k = BUILD_RADIUS / r;
  return [Math.round((p[0] * k) / 10) * 10, Math.round((p[1] * k) / 10) * 10];
}
import { PostFX } from './postfx.ts';
import { addImperfections } from './imperfections.ts';
import { UV_MM, cameMaterial, realisticGlass, schematicGlass } from './materials.ts';
import type { Store } from './store.ts';

const ACCENT = new THREE.Color('#e0782f');

export type RenderMode = 'schematic' | 'realistic';
export type ShotView = 'current' | 'iso' | 'front' | 'side' | 'top';

type Hit = { kind: 'pane'; pane: Pane } | { kind: 'handle'; handle: Handle; index: number } | null;

type Drag =
  | { kind: 'handle'; handle: Handle; start: number; spec: NumberSpec; origin: THREE.Vector3; dir: THREE.Vector3 }
  | { kind: 'move'; rootId: string; startPos: [number, number]; grab: THREE.Vector3; moved: boolean; downX: number; downY: number }
  | { kind: 'click'; downX: number; downY: number };

const edgeKey = (p: ArrayLike<number>) => `${Math.round(p[0] * 10)},${Math.round(p[1] * 10)},${Math.round(p[2] * 10)}`;

export class Viewport {
  readonly renderer: THREE.WebGLRenderer;
  private labelRenderer = new CSS2DRenderer();
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(32, 1, 5, 60000);
  private controls: OrbitControls;
  private model = new THREE.Group();
  private handleGroup = new THREE.Group();
  private labelGroup = new THREE.Group();
  private paneMeshes: THREE.Mesh[] = [];
  private handleMeshes: THREE.Mesh[] = [];
  private lineMat = new LineMaterial({ color: 0x5a4632, linewidth: 2.4, worldUnits: false });
  private selLineMat = new LineMaterial({ color: 0x46ad8b, linewidth: 3.2, worldUnits: false });
  private selLines: LineSegments2 | null = null;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private drag: Drag | null = null;
  private hoverHandle = -1;
  private dragAxis: THREE.Line;
  private grid: THREE.GridHelper;
  private blob: THREE.Mesh;
  private table: THREE.Group;
  private tableTop: THREE.Mesh;
  private mat: THREE.Mesh;
  private props: THREE.Group | null = null;
  /** Height of the wooden plinths under the design (0 = none); the table sits this much lower. */
  private baseH = 0;
  private woodMat = (() => {
    // Walnut plinths: scanned dark wood; extruded geometry has UVs in mm, so one tile = 1/1400 of a UV unit.
    const m = new THREE.MeshStandardMaterial({ color: '#7a4b2a', roughness: 0.5, metalness: 0 });
    applyPbr(m, 'dark_wood', 1 / 700, 1 / 700, 700 / 250);
    return m;
  })();
  private post!: PostFX;
  /** Loaded HDR of the current room (null while loading / for the plain studio). */
  private hdrTex: THREE.Texture | null = null;
  private propsKey = '';
  private roomEnv: THREE.Texture;
  /** Current ambience (realistic mode) and the user's tweaks of it. */
  ambience: Ambience = AMBIENCES[0];
  ambienceLoading = false;
  onAmbienceChange: () => void = () => {};
  private sun: THREE.DirectionalLight;
  private hemi: THREE.HemisphereLight;
  /** While capturing a screenshot: no hover / selection styling. */
  private capturing = false;
  /** Panes that would be painted by a click (paint-mode hover preview). */
  private preview = new Set<string>();
  private lastModifiers = { shift: false, alt: false };
  /** Pane under the cursor while painting. */
  private previewAnchor: string | null = null;

  showLabels = false;
  /** Called after every rendered frame (overlays that follow the model). */
  onFrame: () => void = () => {};
  private hud: HTMLDivElement;
  /** Skip the render loop (e.g. while the project picker covers the viewport). */
  paused = false;
  mode: RenderMode = 'realistic';
  /** Glass id being painted, or null when not in paint mode. */
  brush: string | null = null;
  onHoverInfo: (text: string) => void = () => {};
  onBrushChange: (brush: string | null) => void = () => {};

  private mats = {
    hover: new THREE.MeshBasicMaterial({ color: 0xe0782f, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false }),
    selected: new THREE.MeshPhysicalMaterial({
      color: 0x7fd6c2, metalness: 0, roughness: 0.06, transparent: true, opacity: 0.34, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.4,
    }),
    door: new THREE.MeshPhysicalMaterial({
      color: 0xf0c27a, metalness: 0, roughness: 0.08, transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.2,
    }),
    handle: new THREE.MeshBasicMaterial({ color: ACCENT, depthTest: false }),
    handleCount: new THREE.MeshBasicMaterial({ color: '#4f9fd9', depthTest: false }),
    handleShape: new THREE.MeshBasicMaterial({ color: '#d96f9a', depthTest: false }),
    handleHover: new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false }),
    handleRing: new THREE.MeshBasicMaterial({ color: 0x1f2321, depthTest: false }),
  };

  constructor(private host: HTMLElement, private store: Store) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    host.appendChild(this.renderer.domElement);
    this.post = new PostFX(this.renderer, this.scene, this.camera);
    this.hud = document.createElement('div');
    this.hud.className = 'hud';
    host.appendChild(this.hud);
    this.labelRenderer.domElement.className = 'label-layer';
    host.appendChild(this.labelRenderer.domElement);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.roomEnv = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.roomEnv;
    this.hemi = new THREE.HemisphereLight(0xffffff, 0xb9b3a8, 1.2);
    this.sun = new THREE.DirectionalLight(0xfff3e2, 2.2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.radius = 4;
    this.scene.add(this.hemi, this.sun, this.sun.target);

    // Ground: schematic grid + soft blob, or a realistic table top.
    this.blob = this.makeBlob();
    this.grid = new THREE.GridHelper(4000, 80, 0xdccfa9, 0xe9dfc3);
    (this.grid.material as THREE.Material).transparent = true;
    (this.grid.material as THREE.Material).opacity = 0.7;
    this.grid.position.y = -1;
    // Round table top with an edge (unit size; scaled to the design in rebuild()).
    this.table = new THREE.Group();
    this.tableTop = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 128, 1), [
      new THREE.MeshStandardMaterial({ color: 0x8a6a45, roughness: 0.7 }),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, envMapIntensity: 0.6 }),
      new THREE.MeshStandardMaterial({ color: 0x222222 }),
    ]);
    this.tableTop.receiveShadow = true;
    this.mat = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ map: cuttingMatTexture(), roughness: 0.9, envMapIntensity: 0.4 }));
    this.mat.rotation.x = -Math.PI / 2;
    this.mat.receiveShadow = true;
    this.table.add(this.tableTop, this.mat);
    this.scene.add(this.blob, this.grid, this.table);
    this.scene.add(this.model, this.handleGroup, this.labelGroup);

    this.dragAxis = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 1, 0)]),
      new THREE.LineDashedMaterial({ color: ACCENT, dashSize: 8, gapSize: 6, depthTest: false }),
    );
    this.dragAxis.visible = false;
    this.dragAxis.renderOrder = 10;
    this.scene.add(this.dragAxis);

    this.camera.position.set(900, 620, 1100);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.minDistance = 80;
    this.controls.maxDistance = 20000;

    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', this.onDown);
    el.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    el.addEventListener('dblclick', () => this.frame());
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();

    store.on((c) => {
      if (c.design) this.rebuild();
      else this.restyle();
      if (c.frame) this.frame();
    });
    this.applyMode();
    this.rebuild();
    this.frame(false);
    this.renderer.setAnimationLoop(() => this.tick());
  }

  // ------------------------------------------------------------ modes

  setMode(mode: RenderMode) {
    if (mode === this.mode) return;
    this.mode = mode;
    this.applyMode();
    this.rebuild();
  }

  setBrush(brush: string | null) {
    this.brush = brush;
    this.preview.clear();
    this.renderer.domElement.style.cursor = brush !== null ? 'crosshair' : '';
    this.onBrushChange(brush);
    this.restyle();
  }

  /** Switch the realistic room (HDRI lighting + background + table). Tweaks override the preset's defaults. */
  async setAmbience(id: string, tweaks: AmbienceTweaks = {}) {
    const base = AMBIENCES.find((a) => a.id === id) ?? AMBIENCES[0];
    this.ambience = { ...base, ...tweaks };
    if (base.hdr) {
      this.ambienceLoading = true;
      this.onAmbienceChange();
      try {
        await loadHdr(base.hdr);
      } finally {
        this.ambienceLoading = false;
      }
    }
    this.applyMode();
    this.onAmbienceChange();
  }

  tweakAmbience(t: AmbienceTweaks) {
    this.ambience = { ...this.ambience, ...t };
    this.applyMode();
  }

  private applyMode() {
    const real = this.mode === 'realistic';
    const a = this.ambience;
    this.grid.visible = !real;
    this.blob.visible = !real;
    this.table.visible = real;
    this.hemi.intensity = real ? (a.hdr ? 0.15 : 0.5) : 1.2;
    this.sun.intensity = real ? a.sun : 0;
    this.renderer.toneMappingExposure = real ? a.exposure : 1;
    const rot = THREE.MathUtils.degToRad(a.rotation);
    this.scene.backgroundRotation.set(0, rot, 0);
    this.scene.environmentRotation.set(0, rot, 0);
    if (real && a.hdr) {
      // Already loaded by setAmbience (cached promise); fall back to the room until it resolves.
      loadHdr(a.hdr).then((tex) => {
        if (this.mode !== 'realistic' || this.ambience.hdr !== a.hdr) return;
        this.hdrTex = tex;
        this.scene.environment = tex;
        this.scene.background = tex;
        this.scene.backgroundBlurriness = this.ambience.blur;
        this.scene.environmentIntensity = 1;
      });
    } else {
      this.hdrTex = null;
      this.scene.environment = this.roomEnv;
      this.scene.background = new THREE.Color(real ? '#cfc9bf' : '#f4eedb');
      this.scene.backgroundBlurriness = 0;
      this.scene.environmentIntensity = real ? 0.9 : 1;
    }
    if (real) {
      const look = tableLook(a.table);
      const [side, top] = this.tableTop.material as THREE.MeshStandardMaterial[];
      if (look.pbr) {
        // Repeat is set in layoutTable(); imperfections tile every ~30 cm.
        applyPbr(top, look.pbr, 1, 1, look.tileMM / 300);
        applyPbr(side, look.pbr, 1, 1, look.tileMM / 300);
        side.color.set(look.side).lerp(new THREE.Color(0xffffff), 0.5);
      } else {
        top.map = tableTexture(a.table);
        top.normalMap = null;
        top.roughnessMap = null;
        // Same texture as a bump map: plank seams and marble veins catch the light.
        top.bumpMap = a.table === 'studio' ? null : top.map;
        top.bumpScale = a.table === 'marble' ? 0.25 : 0.9;
        top.color.set(0xffffff);
        top.roughness = look.roughness;
        addImperfections(top, { scale: look.tileMM / 300, rough: 0.25, dirt: 0.08 });
        side.map = null;
        side.normalMap = null;
        side.roughnessMap = null;
        side.color.set(look.side);
        side.roughness = look.roughness + 0.1;
      }
      top.needsUpdate = true;
      side.needsUpdate = true;
      this.mat.visible = !!a.mat;
      this.layoutTable();
    }
  }

  /** Size the table, mat and texture repeat to the design. */
  private layoutTable() {
    // The table is a fixed piece of furniture: it never grows or moves with the design.
    const a = this.ambience;
    const radius = TABLE_RADIUS;
    const thick = 32;
    this.table.position.set(0, -this.baseH, 0);
    this.tableTop.scale.set(radius, thick, radius);
    this.tableTop.position.y = -thick / 2 - 1.2;
    const look = tableLook(this.ambience.table);
    const [side, top] = this.tableTop.material as THREE.MeshStandardMaterial[];
    const rep = (2 * radius) / look.tileMM;
    for (const t of [top.map, top.normalMap, top.roughnessMap]) t?.repeat.set(rep, rep);
    // The rim: once around (2πr) by the table thickness.
    for (const t of [side.map, side.normalMap, side.roughnessMap]) t?.repeat.set((2 * Math.PI * radius) / look.tileMM, thick / look.tileMM);
    const matSize = 600;
    this.mat.scale.set(matSize, matSize * 0.75, 1);
    this.mat.position.y = -0.7;
    const mt = (this.mat.material as THREE.MeshStandardMaterial).map!;
    mt.repeat.set(matSize / 300, (matSize * 0.75) / 300);

    // Props: rebuilt only when what they depend on changes (not on every drag frame).
    const solved = this.store.solved;
    const key = `${a.tools}:${a.cozy}:${solved.panes.length}:${solved.design.name}:${Object.keys(solved.design.paint ?? {}).length}`;
    if (key !== this.propsKey) {
      this.propsKey = key;
      if (this.props) {
        this.props.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
        this.table.remove(this.props);
        this.props = null;
      }
      if (a.tools || a.cozy) {
        this.props = buildProps(solved, PROPS_RING, { tools: a.tools, cozy: a.cozy });
        this.table.add(this.props);
      }
    }
  }

  private makeBlob(): THREE.Mesh {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    grad.addColorStop(0, 'rgba(120,112,98,0.30)');
    grad.addColorStop(0.55, 'rgba(120,112,98,0.10)');
    grad.addColorStop(1, 'rgba(120,112,98,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 256);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
    m.rotation.x = -Math.PI / 2;
    m.position.y = -0.5;
    return m;
  }

  // ------------------------------------------------------------ build

  private disposeGroup(g: THREE.Group) {
    g.traverse((o) => {
      if ((o as THREE.Mesh).geometry) (o as THREE.Mesh).geometry.dispose();
      if (o instanceof CSS2DObject) o.element.remove();
    });
    g.clear();
  }

  /** Triangulate a planar (possibly non-convex) pane, with UVs in mm of the pane plane. */
  private paneGeometry(pane: Pane): THREE.BufferGeometry {
    const o = new THREE.Vector3(...pane.pts[0]);
    const n = new THREE.Vector3(...pane.normal);
    const u = new THREE.Vector3(...pane.pts[1]).sub(o).normalize();
    const v = new THREE.Vector3().crossVectors(n, u);
    const flat = pane.pts.map((p) => {
      const d = new THREE.Vector3(...p).sub(o);
      return new THREE.Vector2(d.dot(u), d.dot(v));
    });
    const tris = THREE.ShapeUtils.triangulateShape(flat, []);
    let h = 0;
    for (const ch of pane.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const offU = (h % 997) / 97;
    const offV = ((h >>> 10) % 991) / 89;
    const pos: number[] = [];
    const uv: number[] = [];
    for (const t of tris) for (const i of t) {
      pos.push(...pane.pts[i]);
      // UVs in mm of the pane plane (true texture scale); each piece "cut" from a different spot of the sheet.
      uv.push(flat[i].x / UV_MM + offU, flat[i].y / UV_MM + offV);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.computeVertexNormals();
    return geo;
  }

  private rebuild() {
    const { solved } = this.store;
    this.disposeGroup(this.model);
    this.selLines = null;
    this.paneMeshes = [];

    for (const pane of solved.panes) {
      const geo = this.paneGeometry(pane);
      const mesh = new THREE.Mesh(geo);
      mesh.userData = { pane };
      mesh.renderOrder = 1;
      if (this.mode === 'realistic') {
        // Layered stained glass: this mesh filters (multiply), children add opal body and reflections.
        const body = new THREE.Mesh(geo);
        body.renderOrder = 2;
        const shine = new THREE.Mesh(geo);
        shine.renderOrder = 3;
        mesh.add(body, shine);
      }
      this.paneMeshes.push(mesh);
      this.model.add(mesh);
    }

    this.buildWoodBases();

    if (this.mode === 'schematic') {
      const seg: number[] = [];
      for (const [a, b] of solved.edges) seg.push(...a, ...b);
      const lg = new LineSegmentsGeometry();
      lg.setPositions(seg.length ? seg : [0, 0, 0, 0, 0, 0]);
      const lines = new LineSegments2(lg, this.lineMat);
      lines.renderOrder = 2;
      this.model.add(lines);
    } else {
      this.buildCame();
    }

    const { min, max } = solved.bounds;
    const cx = (min[0] + max[0]) / 2;
    const cz = (min[2] + max[2]) / 2;
    const span = Math.max(max[0] - min[0], max[2] - min[2], 200);
    this.blob.position.set(cx, -0.5 - this.baseH, cz);
    this.grid.position.y = -1 - this.baseH;
    this.blob.scale.set(span * 1.8, span * 1.8, 1);
    if (this.mode === 'realistic') this.layoutTable();
    // Sun from the upper left-front; shadow camera hugs the design.
    const h = Math.max(max[1] - min[1], 100);
    this.sun.position.set(cx - span * 0.9, h * 2.6 + span, cz + span * 0.7);
    this.sun.target.position.set(cx, 0, cz);
    const sc = this.sun.shadow.camera;
    const r = Math.max(span, h) * 1.4;
    sc.left = -r; sc.right = r; sc.top = r; sc.bottom = -r;
    sc.near = 1; sc.far = r * 8;
    sc.updateProjectionMatrix();

    this.restyle();
  }

  /** Cute moulded wooden plinths under root bodies that ask for one (two rounded tiers following the footprint). */
  private buildWoodBases() {
    const BASE = 24;
    this.baseH = 0;
    for (const m of this.store.solved.modules) {
      if (m.node.parent || m.node.type !== 'body' || m.node.params.woodBase !== true) continue;
      this.baseH = BASE;
      const tier = (grow: number, depth: number, bevel: number, bottom: number) => {
        const ring = offsetConvex(m.base.pts, grow);
        const shape = new THREE.Shape(ring.map((q) => {
          const w = toWorld(m.base, q, 0);
          return new THREE.Vector2(w[0], -w[2]);
        }));
        const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 4, curveSegments: 4 });
        geo.rotateX(-Math.PI / 2);
        const mesh = new THREE.Mesh(geo, this.woodMat);
        mesh.position.y = bottom + bevel;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.model.add(mesh);
      };
      tier(19, 10, 3, -BASE); // wide foot
      tier(8, 4, 2, -8); // top step the glass stands on
    }
  }

  /** Lead came / solder seams: an oval bead along every edge, oriented between the adjacent panes, plus solder blobs at the joints. */
  private buildCame() {
    const { solved, design } = this.store;
    const width = design.settings.cameWidth;
    const depth = design.settings.glassThickness + 2.2;
    const normals = new Map<string, THREE.Vector3[]>();
    for (const p of solved.panes) {
      for (let i = 0; i < p.pts.length; i++) {
        const a = edgeKey(p.pts[i]);
        const b = edgeKey(p.pts[(i + 1) % p.pts.length]);
        const k = a < b ? `${a}|${b}` : `${b}|${a}`;
        const list = normals.get(k) ?? [];
        list.push(new THREE.Vector3(...p.normal));
        normals.set(k, list);
      }
    }
    const unit = new THREE.CylinderGeometry(0.5, 0.5, 1, 10, 1, true);
    const parts: THREE.BufferGeometry[] = [];
    const joints = new Map<string, THREE.Vector3>();
    const m = new THREE.Matrix4();
    const glassHalf = design.settings.glassThickness / 2;
    const sinkOf = new Map<string, THREE.Vector3>();
    // Corners that lie under a continuous roof: other came ending there is trimmed so it stays under the glass.
    const sunkCorners = new Set<string>();
    solved.edges.forEach(([a, b], ei) => {
      if (solved.edgeSink[ei]) {
        sunkCorners.add(edgeKey(a));
        sunkCorners.add(edgeKey(b));
      }
    });
    for (let ei = 0; ei < solved.edges.length; ei++) {
      const [a, b] = solved.edges[ei];
      const sink = solved.edgeSink[ei];
      const A = new THREE.Vector3(...a);
      const B = new THREE.Vector3(...b);
      const dir = B.clone().sub(A);
      let len = dir.length();
      if (len < 0.01) continue;
      dir.divideScalar(len);
      const ka = edgeKey(a);
      const kb = edgeKey(b);
      const ns = normals.get(ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`) ?? [new THREE.Vector3(0, 1, 0)];
      const out = ns.reduce((s, n) => s.add(n), new THREE.Vector3());
      if (out.lengthSq() < 1e-6) out.copy(ns[0]);
      out.sub(dir.clone().multiplyScalar(out.dot(dir))).normalize();
      const side = new THREE.Vector3().crossVectors(dir, out).normalize();
      if (!sink) {
        const trim = depth / 2 + glassHalf;
        let t0 = 0;
        let t1 = len;
        if (sunkCorners.has(ka)) t0 = Math.min(trim, len / 3);
        if (sunkCorners.has(kb)) t1 = len - Math.min(trim, len / 3);
        if (t0 > 0 || t1 < len) {
          B.copy(A).addScaledVector(dir, t1);
          A.addScaledVector(dir, t0);
          len = t1 - t0;
        }
      }
      const center = A.clone().add(B).multiplyScalar(0.5);
      if (sink) {
        // Seam under a continuous roof: tuck the whole bead beneath the roof glass (still visible through it).
        const n = new THREE.Vector3(...sink);
        const reach = Math.abs(side.dot(n)) * (width / 2) + Math.abs(out.dot(n)) * (depth / 2);
        const shift = n.multiplyScalar(-(reach + glassHalf + 0.3));
        center.add(shift);
        sinkOf.set(ka, shift);
        sinkOf.set(kb, shift);
      }
      m.makeBasis(side.multiplyScalar(width), dir.clone().multiplyScalar(len), out.clone().multiplyScalar(depth));
      m.setPosition(center);
      parts.push(unit.clone().applyMatrix4(m));
      // Solder blobs sit on the true corners (A/B may have been trimmed above).
      if (!joints.has(ka)) joints.set(ka, new THREE.Vector3(...a));
      if (!joints.has(kb)) joints.set(kb, new THREE.Vector3(...b));
    }
    if (!parts.length) return;
    const came = new THREE.Mesh(mergeGeometries(parts), cameMaterial(design.settings.cameColor));
    for (const p of parts) p.dispose();
    came.castShadow = true;
    came.receiveShadow = true;
    this.model.add(came);

    const blobs = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 14, 10), cameMaterial(design.settings.cameColor), joints.size);
    let i = 0;
    const s = new THREE.Vector3(width * 0.6, width * 0.6, width * 0.6);
    const q = new THREE.Quaternion();
    for (const [k, p] of joints) {
      // Solder blobs on sunk seams sit under the roof glass too.
      const shift = sinkOf.get(k);
      blobs.setMatrixAt(i++, m.compose(shift ? p.clone().add(shift) : p, q, s));
    }
    blobs.castShadow = true;
    this.model.add(blobs);
  }

  refresh() {
    this.restyle();
  }

  /** Materials / selection / hover / handles / labels — no geometry rebuild of the panes. */
  private restyle() {
    const { solved, design } = this.store;
    const selected = this.capturing ? null : this.store.selected;
    const hoverPane = this.capturing ? null : this.store.hoverPane;
    const real = this.mode === 'realistic';
    const brushGlass = this.brush !== null ? glassById(this.brush) : null;

    for (const m of this.paneMeshes) {
      const pane: Pane = m.userData.pane;
      const previewing = !this.capturing && brushGlass && this.preview.has(pane.id);
      const glass = previewing ? brushGlass : glassById(design.paint?.[pane.paintId ?? pane.id]);
      if (real) {
        const set = realisticGlass(glass);
        m.material = set.filter;
        const [body, shine] = m.children as THREE.Mesh[];
        if (body) {
          body.visible = !!set.body;
          if (set.body) body.material = set.body;
          shine.material = set.shine;
        }
      } else if (previewing) {
        m.material = schematicGlass(glass);
      } else if (this.brush === null && pane.id === hoverPane && !this.drag) {
        m.material = this.mats.hover;
      } else if (pane.moduleId === selected && this.brush === null && glass.id === 'clear') {
        m.material = this.mats.selected;
      } else if (pane.kind === 'door' && glass.id === 'clear') {
        m.material = this.mats.door;
      } else {
        m.material = schematicGlass(glass);
      }
    }

    // Outline the selected module with a coloured line (both modes).
    if (this.selLines) {
      this.selLines.geometry.dispose();
      this.model.remove(this.selLines);
      this.selLines = null;
    }
    const sm = solved.modules.find((m) => m.node.id === selected);
    const outlinePanes = sm ? sm.panes : real && hoverPane && this.brush === null ? solved.panes.filter((p) => p.id === hoverPane) : [];
    if (outlinePanes.length) {
      const seg: number[] = [];
      for (const p of outlinePanes) for (let i = 0; i < p.pts.length; i++) seg.push(...p.pts[i], ...p.pts[(i + 1) % p.pts.length]);
      const g = new LineSegmentsGeometry();
      g.setPositions(seg);
      this.selLines = new LineSegments2(g, this.selLineMat);
      this.selLines.renderOrder = 3;
      this.model.add(this.selLines);
    }

    // Handles of the selected module (not while painting).
    this.disposeGroup(this.handleGroup);
    this.handleMeshes = [];
    if (sm && this.brush === null) {
      sm.handles.forEach((h, i) => {
        const mat = i === this.hoverHandle ? this.mats.handleHover : h.kind === 'count' ? this.mats.handleCount : h.kind === 'shape' ? this.mats.handleShape : this.mats.handle;
        const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), mat);
        mesh.position.set(...h.pos);
        mesh.userData = { handle: h, index: i };
        mesh.renderOrder = 20;
        const ring = new THREE.Mesh(new THREE.SphereGeometry(1.45, 20, 14), this.mats.handleRing);
        ring.renderOrder = 19;
        mesh.add(ring);
        this.handleMeshes.push(mesh);
        this.handleGroup.add(mesh);
      });
    }

    // Pane labels only when switched on (they are distracting while editing).
    this.disposeGroup(this.labelGroup);
    for (const p of solved.panes) {
      if (!this.showLabels || this.capturing) continue;
      const el = document.createElement('div');
      el.className = 'pane-label' + (p.id === hoverPane ? ' hot' : '');
      el.textContent = p.id;
      const o = new CSS2DObject(el);
      const c = centroid3(p.pts);
      o.position.set(c[0] + p.normal[0] * 2, c[1] + p.normal[1] * 2, c[2] + p.normal[2] * 2);
      this.labelGroup.add(o);
    }
  }

  // ------------------------------------------------------------ camera

  private framing(dir: THREE.Vector3, pad = 1.02) {
    const { min, max } = this.store.solved.bounds;
    const center = new THREE.Vector3((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
    const radius = Math.max(new THREE.Vector3(...max).distanceTo(new THREE.Vector3(...min)) / 2, 150);
    const vfov = THREE.MathUtils.degToRad(this.camera.fov / 2);
    const hfov = Math.atan(Math.tan(vfov) * this.camera.aspect);
    const dist = (radius / Math.sin(Math.min(vfov, hfov))) * pad;
    return { center, pos: center.clone().add(dir.clone().normalize().multiplyScalar(dist)) };
  }

  /** Fit the design in view; `pad` > 1 leaves more room around it; `from` sets the viewing direction (else kept). */
  frame(animate = true, pad = 1.02, from?: [number, number, number]) {
    const dir = from ? new THREE.Vector3(...from).normalize() : this.camera.position.clone().sub(this.controls.target).normalize();
    if (dir.lengthSq() < 0.5) dir.set(0.6, 0.42, 0.68);
    const { center, pos } = this.framing(dir, pad);
    if (!animate) {
      this.controls.target.copy(center);
      this.camera.position.copy(pos);
      return;
    }
    const fromT = this.controls.target.clone();
    const fromP = this.camera.position.clone();
    const t0 = performance.now();
    const step = () => {
      const k = Math.min(1, (performance.now() - t0) / 450);
      const e = 1 - Math.pow(1 - k, 3);
      this.controls.target.lerpVectors(fromT, center, e);
      this.camera.position.lerpVectors(fromP, pos, e);
      if (k < 1) requestAnimationFrame(step);
    };
    step();
  }

  private resize() {
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.labelRenderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.post.setSize(w, h);
    this.lineMat.resolution.set(w, h);
    this.selLineMat.resolution.set(w, h);
  }

  private tick() {
    if (this.paused) return;
    this.controls.update();
    const px = 6.5;
    const fovScale = (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))) / this.host.clientHeight;
    for (const m of this.handleMeshes) {
      const d = m.position.distanceTo(this.camera.position);
      m.scale.setScalar(d * fovScale * px * (m.userData.index === this.hoverHandle ? 1.35 : 1));
    }
    this.renderFrame();
    this.labelRenderer.render(this.scene, this.camera);
    this.onFrame();
  }


  /** Screen position (px inside the viewport) of a world point, or null when behind the camera. */
  screenPos(p: THREE.Vector3): { x: number; y: number } | null {
    const v = p.clone().project(this.camera);
    if (v.z > 1) return null;
    return { x: ((v.x + 1) / 2) * this.host.clientWidth, y: ((1 - v.y) / 2) * this.host.clientHeight };
  }

  /** Client (page) position of a grip of a module, for pointing at it from overlays. */
  handleClientPos(moduleId: string, param: string): { x: number; y: number } | null {
    const sm = this.store.solved.modules.find((m) => m.node.id === moduleId);
    const h = sm?.handles.find((x) => x.param === param);
    if (!h) return null;
    const s = this.screenPos(new THREE.Vector3(...h.pos));
    if (!s) return null;
    const r = this.host.getBoundingClientRect();
    return { x: r.left + s.x, y: r.top + s.y };
  }

  /** Slow turntable (used to show off a finished design). */
  set autoRotate(on: boolean) {
    this.controls.autoRotate = on;
    this.controls.autoRotateSpeed = 0.8;
  }

  get dragging(): boolean {
    return this.drag !== null && this.drag.kind !== 'click';
  }

  /** What is under a screen point: a module (via its glass) and the spot on the table. */
  pickAt(clientX: number, clientY: number): { moduleId: string | null; ground: [number, number] | null } {
    const r = this.renderer.domElement.getBoundingClientRect();
    if (clientX < r.left || clientX > r.right || clientY < r.top || clientY > r.bottom) return { moduleId: null, ground: null };
    this.pointer.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hit = this.raycaster.intersectObjects(this.paneMeshes, false)[0];
    const g = this.groundPoint();
    return { moduleId: hit ? (hit.object.userData.pane as Pane).moduleId : null, ground: g ? clampToBuild([Math.round(g.x / 10) * 10, Math.round(g.z / 10) * 10]) : null };
  }

  private showHud(text: string | null, e?: PointerEvent) {
    if (!text) {
      this.hud.classList.remove('show');
      return;
    }
    this.hud.textContent = text;
    this.hud.classList.add('show');
    if (e) {
      const r = this.host.getBoundingClientRect();
      this.hud.style.left = `${e.clientX - r.left + 16}px`;
      this.hud.style.top = `${e.clientY - r.top + 14}px`;
    }
  }

  private renderFrame() {
    const a = this.ambience;
    this.post.render({
      realistic: this.mode === 'realistic',
      hdr: this.mode === 'realistic' && a.hdr ? this.hdrTex : null,
      painted: a.painted,
      warmth: a.warmth,
      toon: a.toon,
      hideForInk: [this.selLines, this.handleGroup, this.dragAxis],
      blur: a.blur,
      rotationY: THREE.MathUtils.degToRad(a.rotation),
    });
  }

  /**
   * Render any design (not necessarily the open one) in the pretty view and return a small JPEG.
   * The open design, selection and camera are restored afterwards; nothing is committed.
   */
  async thumbnail(design: GlassDesign | null, w = 480, h = 320): Promise<string> {
    const st = this.store;
    const saved = { design: st.design, solved: st.solved, selected: st.selected, hover: st.hoverPane };
    if (this.ambience.hdr) {
      const tex = await loadHdr(this.ambience.hdr);
      this.hdrTex = tex;
      if (this.mode === 'realistic') this.scene.environment = tex;
    }
    if (design) {
      st.design = design;
      st.solved = solveDesign(design);
    }
    st.selected = null;
    st.hoverPane = null;
    this.rebuild();
    let url: string;
    try {
      url = await this.screenshotView('iso', 'realistic');
    } finally {
      st.design = saved.design;
      st.solved = saved.solved;
      st.selected = saved.selected;
      st.hoverPane = saved.hover;
      this.rebuild();
    }
    const img = await new Promise<HTMLImageElement>((resolve) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.src = url;
    });
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const k = Math.max(w / img.width, h / img.height) * 1.12; // cover + a little zoom
    c.getContext('2d')!.drawImage(img, (w - img.width * k) / 2, (h - img.height * k) / 2, img.width * k, img.height * k);
    return c.toDataURL('image/jpeg', 0.84);
  }

  /** PNG data URL from a standard view, optionally in another render mode (used by the MCP bridge). */
  async screenshotView(view: ShotView, mode?: RenderMode, ambience?: string, tweaks: AmbienceTweaks = {}): Promise<string> {
    const savedPos = this.camera.position.clone();
    const savedTarget = this.controls.target.clone();
    const savedMode = this.mode;
    const savedAmbience = this.ambience;
    if (mode) this.setMode(mode);
    if (ambience && (ambience !== this.ambience.id || Object.keys(tweaks).length)) {
      await this.setAmbience(ambience, tweaks);
      await new Promise((r) => setTimeout(r, 50)); // let the environment apply
    }
    const dirs = { iso: [0.6, 0.42, 0.68], front: [0, 0.12, 1], side: [1, 0.12, 0], top: [0, 1, 0.001] } as const;
    if (view !== 'current') {
      const { center, pos } = this.framing(new THREE.Vector3(...dirs[view]));
      this.camera.position.copy(pos);
      this.camera.lookAt(center);
    }
    this.capturing = true;
    this.restyle();
    this.renderFrame();
    const url = this.renderer.domElement.toDataURL('image/png');
    this.capturing = false;
    if (ambience && (ambience !== savedAmbience.id || Object.keys(tweaks).length)) {
      this.ambience = savedAmbience;
      this.applyMode();
      this.onAmbienceChange();
    }
    if (mode) this.setMode(savedMode);
    this.restyle();
    this.camera.position.copy(savedPos);
    this.controls.target.copy(savedTarget);
    this.camera.lookAt(savedTarget);
    return url;
  }

  // ------------------------------------------------------------ picking & dragging

  private setPointer(e: PointerEvent) {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
  }

  private pick(): Hit {
    const hh = this.raycaster.intersectObjects(this.handleMeshes, false);
    if (hh.length) return { kind: 'handle', handle: hh[0].object.userData.handle, index: hh[0].object.userData.index };
    const ph = this.raycaster.intersectObjects(this.paneMeshes, false);
    if (ph.length) return { kind: 'pane', pane: ph[0].object.userData.pane };
    return null;
  }

  /** Panes a paint click affects: the pane, its whole row (⇧) or its whole module (⌥). */
  private paintTargets(pane: Pane, shift: boolean, alt: boolean): string[] {
    const panes = this.store.solved.panes.filter((p) => p.moduleId === pane.moduleId);
    if (alt) return panes.map((p) => p.id);
    if (shift) {
      const sameKind = (p: Pane) => (p.kind === 'door' ? 'wall' : p.kind) === (pane.kind === 'door' ? 'wall' : pane.kind);
      return panes.filter((p) => sameKind(p) && (pane.row === undefined || p.row === pane.row)).map((p) => p.id);
    }
    return [pane.id];
  }

  private rootOf(id: string): string {
    const byId = new Map(this.store.design.modules.map((m) => [m.id, m]));
    let cur = byId.get(id);
    while (cur?.parent && byId.has(cur.parent)) cur = byId.get(cur.parent);
    return cur?.id ?? id;
  }

  private groundPoint(): THREE.Vector3 | null {
    const p = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), p) ? p : null;
  }

  private onDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    this.setPointer(e);
    const hit = this.pick();

    if (this.brush !== null) {
      if (hit?.kind === 'pane') {
        const ids = this.paintTargets(hit.pane, e.shiftKey, e.altKey);
        const brush = this.brush;
        this.store.update((d) => {
          const paint = { ...(d.paint ?? {}) };
          const byId = new Map(this.store.solved.panes.map((p) => [p.id, p.paintId ?? p.id]));
          for (const id of ids) {
            const key = byId.get(id) ?? id;
            if (brush === 'clear') delete paint[key];
            else paint[key] = brush;
          }
          d.paint = paint;
        });
      } else {
        this.drag = { kind: 'click', downX: e.clientX, downY: e.clientY };
      }
      return;
    }

    if (hit?.kind === 'handle') {
      const node = this.store.design.modules.find((m) => m.id === hit.handle.moduleId)!;
      const spec = SPECS[node.type].find((s) => s.key === hit.handle.param) as NumberSpec;
      this.drag = {
        kind: 'handle', handle: hit.handle, spec, start: Number(node.params[hit.handle.param]),
        origin: new THREE.Vector3(...hit.handle.pos), dir: new THREE.Vector3(...hit.handle.dir).normalize(),
      };
      this.controls.enabled = false;
      const a = this.drag.origin.clone().addScaledVector(this.drag.dir, -5000);
      const b = this.drag.origin.clone().addScaledVector(this.drag.dir, 5000);
      this.dragAxis.geometry.setFromPoints([a, b]);
      this.dragAxis.computeLineDistances();
      this.dragAxis.visible = true;
      return;
    }
    if (hit?.kind === 'pane') {
      const id = hit.pane.moduleId;
      const root = this.rootOf(id);
      const node = this.store.design.modules.find((m) => m.id === root)!;
      const grab = this.groundPoint();
      this.store.select(id);
      if (grab) {
        this.drag = { kind: 'move', rootId: root, startPos: [...node.position], grab, moved: false, downX: e.clientX, downY: e.clientY };
        this.controls.enabled = false;
      }
      return;
    }
    this.drag = { kind: 'click', downX: e.clientX, downY: e.clientY };
  };

  private onMove = (e: PointerEvent) => {
    this.setPointer(e);
    const d = this.drag;
    if (d?.kind === 'handle') {
      const ray = this.raycaster.ray;
      const w0 = d.origin.clone().sub(ray.origin);
      const b = d.dir.dot(ray.direction);
      const denom = 1 - b * b;
      if (denom < 1e-4) return;
      const t = (b * ray.direction.dot(w0) - d.dir.dot(w0)) / denom;
      let v = d.start + t * d.handle.factor;
      const step = e.altKey ? d.spec.step / 5 : d.spec.step;
      v = Math.round(v / step) * step;
      v = Math.min(d.spec.max, Math.max(d.spec.min, v));
      if (d.spec.int) v = Math.round(v);
      const cur = this.store.design.modules.find((m) => m.id === d.handle.moduleId)?.params[d.handle.param];
      if (cur !== v) {
        this.store.update((des) => {
          const m = des.modules.find((x) => x.id === d.handle.moduleId);
          if (m) m.params[d.handle.param] = v;
        }, false);
      }
      this.onHoverInfo(`${d.handle.label}: ${+v.toFixed(2)}${d.spec.unit ? ' ' + d.spec.unit : ''}   (hold ⌥ for fine steps)`);
      const shown = d.spec.int ? String(v) : d.spec.unit === 'mm' ? `${Math.round(v)} mm` : d.spec.unit ? `${+v.toFixed(1)} ${d.spec.unit}` : `${Math.round(v * 100)} %`;
      this.showHud(`${d.handle.label}  ${shown}`, e);
      return;
    }
    if (d?.kind === 'move') {
      if (!d.moved && Math.hypot(e.clientX - d.downX, e.clientY - d.downY) < 4) return;
      d.moved = true;
      const p = this.groundPoint();
      if (!p) return;
      const snap = e.altKey ? 1 : 10;
      const [nx, nz] = clampToBuild([
        Math.round((d.startPos[0] + p.x - d.grab.x) / snap) * snap,
        Math.round((d.startPos[1] + p.z - d.grab.z) / snap) * snap,
      ]);
      this.store.update((des) => {
        const m = des.modules.find((x) => x.id === d.rootId);
        if (m) m.position = [nx, nz];
      }, false);
      this.onHoverInfo(`Position ${nx}, ${nz} mm   (snaps to 10 mm, hold ⌥ for 1 mm)`);
      this.showHud(null);
      return;
    }
    if (d) return;
    const hit = this.pick();

    if (this.brush !== null) {
      const ids = hit?.kind === 'pane' ? this.paintTargets(hit.pane, e.shiftKey, e.altKey) : [];
      this.previewAnchor = hit?.kind === 'pane' ? hit.pane.id : null;
      const changed = ids.length !== this.preview.size || ids.some((id) => !this.preview.has(id));
      this.lastModifiers = { shift: e.shiftKey, alt: e.altKey };
      if (changed) {
        this.preview = new Set(ids);
        this.restyle();
      }
      this.onHoverInfo(hit?.kind === 'pane'
        ? `Paint ${ids.length > 1 ? `${ids.length} panes` : hit.pane.id} with ${glassById(this.brush).name}   ·   ⇧ whole row · ⌥ whole module · Esc to stop`
        : `Painting with ${glassById(this.brush).name}: click a pane   ·   ⇧ whole row · ⌥ whole module · Esc to stop`);
      return;
    }

    const hIdx = hit?.kind === 'handle' ? hit.index : -1;
    if (hIdx !== this.hoverHandle) {
      this.hoverHandle = hIdx;
      this.restyle();
    }
    this.renderer.domElement.style.cursor = hit?.kind === 'handle' ? 'grab' : hit?.kind === 'pane' ? 'pointer' : '';
    this.store.hover(hit?.kind === 'pane' ? hit.pane.id : null);
    this.showHud(hit?.kind === 'handle' ? `${hit.handle.label}${hit.handle.kind === 'count' ? '  ↕ drag for more / fewer' : ''}` : null, e);
    this.onHoverInfo(
      hit?.kind === 'handle' ? `Drag to change ${hit.handle.label.toLowerCase()}`
      : hit?.kind === 'pane' ? `Pane ${hit.pane.id} · ${hit.pane.kind} · ${glassById(this.store.design.paint?.[hit.pane.paintId ?? hit.pane.id]).name}`
      : '',
    );
  };

  /** Re-evaluate the paint preview when ⇧/⌥ change without the mouse moving. */
  modifiersChanged(shift: boolean, alt: boolean) {
    if (this.brush === null || (shift === this.lastModifiers.shift && alt === this.lastModifiers.alt)) return;
    this.lastModifiers = { shift, alt };
    const pane = this.previewAnchor ? this.store.solved.panes.find((p) => p.id === this.previewAnchor) : undefined;
    if (!pane) return;
    this.preview = new Set(this.paintTargets(pane, shift, alt));
    this.restyle();
  }

  private onUp = (e: PointerEvent) => {
    const d = this.drag;
    this.drag = null;
    this.controls.enabled = true;
    this.dragAxis.visible = false;
    this.showHud(null);
    if (!d) return;
    if (d.kind === 'handle' || (d.kind === 'move' && d.moved)) {
      this.store.set(this.store.design, { commit: true });
    } else if (d.kind === 'click' && Math.hypot(e.clientX - d.downX, e.clientY - d.downY) < 4 && this.brush === null) {
      this.store.select(null);
    }
  };
}
