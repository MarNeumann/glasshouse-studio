/**
 * Pip in 3D: a small, soft-shaded owl rendered in its own little canvas next to the speech bubble.
 * Plump plum body, cream-pink facial discs, big glossy amber eyes, scalloped belly, and a teal workshop apron
 * with a pocket, a pencil and a stained-glass badge. Moods: idle (breathing, blinking), talk (head tilt, beak),
 * happy (hop + wing flaps).
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export type PipMood = 'idle' | 'talk' | 'happy';

const W = 220;
const H = 240;

const soft = (color: string, roughness = 0.85, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, ...extra });

/** Scalloped feather pattern for the belly (canvas texture). */
function featherTexture(base: string, line: string): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = base;
  g.fillRect(0, 0, 256, 256);
  g.strokeStyle = line;
  g.lineWidth = 3;
  for (let row = 0; row < 9; row++) {
    const y = 14 + row * 30;
    const off = row % 2 ? 16 : 0;
    for (let x = -32 + off; x < 288; x += 32) {
      g.beginPath();
      g.arc(x + 16, y, 15, 0.15 * Math.PI, 0.85 * Math.PI);
      g.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class PipAvatar {
  readonly canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(28, W / H, 0.1, 50);
  private root = new THREE.Group();
  private head = new THREE.Group();
  private eyes = new THREE.Group();
  private beakLow: THREE.Mesh;
  private wingL = new THREE.Group();
  private wingR = new THREE.Group();
  private raf = 0;
  private mood: PipMood = 'idle';
  private moodSince = 0;
  private nextBlink = 2;
  private running = false;

  constructor() {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(W, H, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.canvas = this.renderer.domElement;
    this.canvas.className = 'pip3d';

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.55;
    this.scene.add(new THREE.HemisphereLight('#fff4e6', '#7a5a6a', 1.1));
    const key = new THREE.DirectionalLight('#fff1dc', 2.0);
    key.position.set(2, 3, 4);
    const rim = new THREE.DirectionalLight('#ffd7f0', 1.6);
    rim.position.set(-3, 2, -3);
    this.scene.add(key, rim);

    this.camera.position.set(0, 0.15, 6.2);
    this.camera.lookAt(0, -0.1, 0);
    this.build();
    this.scene.add(this.root);
    this.beakLow = this.head.getObjectByName('beakLow') as THREE.Mesh;
  }

  private build() {
    const plum = soft('#7e4279');
    const plumDark = soft('#5e2c63');
    const cream = soft('#f6e2d8', 0.9);
    const orange = soft('#ec8a3b', 0.6);
    const teal = soft('#3fa596', 0.75);
    const tealDark = soft('#2d7f73', 0.75);

    // Body (one egg, owls have no neck).
    const body = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 40), plum);
    body.scale.set(1, 1.1, 0.95);
    this.root.add(body);

    // Belly with scalloped feathers.
    const belly = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 32), soft('#ffffff', 0.9, { map: featherTexture('#f3dcd2', '#ddb3a9') }));
    belly.scale.set(0.5, 0.36, 0.3);
    belly.position.set(0, -0.1, 0.76);
    this.root.add(belly);

    // Head parts move together.
    this.root.add(this.head);
    const tuftGeo = new THREE.ConeGeometry(0.16, 0.48, 16);
    for (const side of [-1, 1]) {
      const tuft = new THREE.Mesh(tuftGeo, side < 0 ? plumDark : plum);
      tuft.position.set(0.52 * side, 1.0, 0.15);
      tuft.rotation.z = -0.55 * side;
      this.head.add(tuft);

      // Facial disc.
      const disc = new THREE.Mesh(new THREE.SphereGeometry(0.43, 36, 24), cream);
      disc.scale.set(1, 1, 0.32);
      disc.position.set(0.37 * side, 0.32, 0.8);
      this.head.add(disc);

      // Eye: amber iris, glossy black pupil, two highlights.
      const eye = new THREE.Group();
      eye.position.set(0.37 * side, 0, 0.92);
      const iris = new THREE.Mesh(new THREE.SphereGeometry(0.27, 32, 24), new THREE.MeshPhysicalMaterial({ color: '#f5a62c', roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.05 }));
      iris.scale.set(1, 1, 0.45);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.025, 10, 40), soft('#5a2a1a'));
      ring.position.z = 0.02;
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.17, 28, 20), new THREE.MeshPhysicalMaterial({ color: '#170d08', roughness: 0.1, clearcoat: 1 }));
      pupil.scale.set(1, 1, 0.5);
      pupil.position.set(-0.01 * side, -0.01, 0.07);
      const hi = new THREE.Mesh(new THREE.SphereGeometry(0.055, 16, 12), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
      hi.position.set(0.07, 0.08, 0.16);
      const hi2 = new THREE.Mesh(new THREE.SphereGeometry(0.025, 12, 8), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
      hi2.position.set(-0.05, -0.07, 0.15);
      eye.add(iris, ring, pupil, hi, hi2);
      this.eyes.add(eye);

      // Rosy cheek.
      const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 12), soft('#f3a1b8', 0.9, { transparent: true, opacity: 0.75 }));
      cheek.scale.set(1.2, 0.6, 0.3);
      cheek.position.set(0.62 * side, 0.05, 0.78);
      this.head.add(cheek);
    }
    this.eyes.position.y = 0.33; // blink pivot at eye height
    this.head.add(this.eyes);

    // Beak: upper and lower half (the lower one opens when Pip talks).
    const beakUp = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.22, 20), orange);
    beakUp.rotation.x = Math.PI;
    beakUp.position.set(0, 0.12, 1.0);
    beakUp.scale.set(1, 1, 0.7);
    const beakLow = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.1, 16), soft('#d16f2a', 0.6));
    beakLow.name = 'beakLow';
    beakLow.rotation.x = Math.PI;
    beakLow.position.set(0, 0.02, 0.97);
    this.head.add(beakUp, beakLow);

    // Wings, pivoting at the shoulder.
    for (const [wing, side] of [[this.wingL, -1], [this.wingR, 1]] as const) {
      const w = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 20), side < 0 ? plumDark : soft('#743a6c'));
      w.scale.set(0.24, 0.62, 0.5);
      w.position.set(0, -0.5, 0);
      wing.add(w);
      wing.position.set(0.93 * side, 0.15, -0.05);
      wing.rotation.z = 0.12 * side;
      this.root.add(wing);
    }

    // Workshop apron: a patch of a slightly larger copy of the body, so it hugs Pip's round belly.
    teal.side = THREE.DoubleSide;
    const apron = new THREE.Mesh(new THREE.SphereGeometry(1.03, 48, 24, Math.PI / 2 - 0.95, 1.9, 1.78, 0.9), teal);
    apron.scale.set(1, 1.1, 0.95);
    this.root.add(apron);
    // Rolled top edge and neck straps.
    const edge = new THREE.Mesh(new THREE.SphereGeometry(1.045, 48, 2, Math.PI / 2 - 0.97, 1.94, 1.76, 0.04), tealDark);
    edge.scale.set(1, 1.1, 0.95);
    this.root.add(edge);
    for (const side of [-1, 1]) {
      const strap = new THREE.Mesh(new THREE.CapsuleGeometry(0.03, 0.34, 4, 8), tealDark);
      strap.position.set(0.6 * side, -0.05, 0.72);
      strap.rotation.z = 0.55 * side;
      strap.rotation.x = -0.5;
      this.root.add(strap);
    }
    // Pocket with a pencil, and a little stained-glass badge.
    const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.24, 0.04), tealDark);
    pocket.position.set(0.3, -0.66, 0.79);
    pocket.rotation.set(0.35, 0.36, 0);
    this.root.add(pocket);
    const pencil = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.3, 6), soft('#f2c230', 0.5));
    pencil.position.set(0.37, -0.52, 0.83);
    pencil.rotation.set(0.3, 0, -0.25);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.06, 6), soft('#e3c497'));
    tip.position.set(0.41, -0.37, 0.86);
    tip.rotation.set(0.3, 0, -0.25);
    this.root.add(pencil, tip);
    const badge = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.03, 6), new THREE.MeshPhysicalMaterial({ color: '#f7d453', roughness: 0.15, clearcoat: 1 }));
    badge.position.set(-0.3, -0.42, 0.9);
    badge.rotation.set(Math.PI / 2 - 0.25, 0, 0);
    badge.rotation.order = 'YXZ';
    badge.rotation.y = -0.3;
    this.root.add(badge);

    // Little feet with three toes each.
    for (const side of [-1, 1]) {
      for (let k = -1; k <= 1; k++) {
        const toe = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.1, 4, 8), orange);
        toe.rotation.x = Math.PI / 2;
        toe.rotation.y = k * 0.35;
        toe.position.set(0.32 * side + k * 0.08, -1.12, 0.45);
        this.root.add(toe);
      }
    }
    this.root.position.y = 0.05;
    this.root.rotation.y = 0.28; // turned a little towards the speech bubble
  }

  /** One still frame as a PNG data URL (used for checking Pip's look). */
  snapshot(): string {
    this.animate(0.5);
    this.renderer.render(this.scene, this.camera);
    return this.canvas.toDataURL('image/png');
  }

  setMood(m: PipMood) {
    if (m === this.mood) return;
    this.mood = m;
    this.moodSince = performance.now() / 1000;
  }

  start() {
    if (this.running) return;
    this.running = true;
    const t0 = performance.now() / 1000;
    const loop = () => {
      if (!this.running) return;
      this.animate(performance.now() / 1000 - t0);
      this.renderer.render(this.scene, this.camera);
      this.raf = requestAnimationFrame(loop);
    };
    loop();
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  private animate(t: number) {
    const since = performance.now() / 1000 - this.moodSince;
    // Breathing + gentle sway.
    const breathe = Math.sin(t * 2.2) * 0.015;
    this.root.scale.set(1 + breathe, 1 - breathe, 1 + breathe);
    this.root.rotation.y = 0.28 + Math.sin(t * 0.6) * 0.08;
    let y = 0.05 + Math.sin(t * 1.6) * 0.02;
    let tilt = Math.sin(t * 0.9) * 0.03;
    let flap = 0;
    let beak = 0;
    if (this.mood === 'talk') {
      tilt += Math.sin(t * 7) * 0.05;
      beak = Math.max(0, Math.sin(t * 16)) * 0.05;
    } else if (this.mood === 'happy') {
      const k = Math.max(0, 1 - since / 1.6);
      y += Math.abs(Math.sin(since * 7)) * 0.3 * k;
      flap = Math.sin(since * 22) * 0.6 * k;
      tilt += Math.sin(since * 5) * 0.08 * k;
      if (since > 1.6) this.setMood('idle');
    }
    this.root.position.y = y;
    this.head.rotation.z = tilt;
    this.wingL.rotation.z = -0.12 - flap;
    this.wingR.rotation.z = 0.12 + flap;
    this.beakLow.position.y = 0.02 - beak;
    // Blink every few seconds.
    if (t > this.nextBlink) {
      const b = t - this.nextBlink;
      const s = b < 0.07 ? 1 - b / 0.07 : b < 0.14 ? (b - 0.07) / 0.07 : 1;
      this.eyes.scale.y = Math.max(0.08, s);
      if (b >= 0.14) this.nextBlink = t + 2.2 + Math.random() * 3;
    } else this.eyes.scale.y = 1;
  }
}
