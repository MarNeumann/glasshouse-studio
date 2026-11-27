/**
 * Cosy look for the pretty view.
 *
 *  1. The room photo is rendered on its own (same camera, rotation and blur) and run through a Kuwahara
 *     filter: photo detail melts into soft painted patches while shapes and content stay the same.
 *     It is then used as a flat screen background, so the photo still lights the glass but *looks* painted.
 *  2. The whole frame gets a gentle warm grade (warm highlights, lifted warm shadows, soft vignette) and a
 *     little bloom on glints. Everything runs in linear HDR; OutputPass tone-maps at the very end.
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

const VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

/** Classic 4-sector Kuwahara + a light "storybook" grade (saturation, warmth, softer contrast). */
const PAINT_FRAG = /* glsl */ `
uniform sampler2D tex;
uniform vec2 texel;
uniform float warmth;
varying vec2 vUv;
const int R = 4;
void main() {
  vec3 mean[4];
  vec3 sq[4];
  for (int k = 0; k < 4; k++) { mean[k] = vec3(0.0); sq[k] = vec3(0.0); }
  for (int j = -R; j <= R; j++) {
    for (int i = -R; i <= R; i++) {
      vec3 c = texture2D(tex, vUv + vec2(float(i), float(j)) * texel).rgb;
      c = c / (1.0 + c); // compress HDR so bright lamps don't dominate the variance
      vec3 c2 = c * c;
      if (i <= 0 && j <= 0) { mean[0] += c; sq[0] += c2; }
      if (i >= 0 && j <= 0) { mean[1] += c; sq[1] += c2; }
      if (i <= 0 && j >= 0) { mean[2] += c; sq[2] += c2; }
      if (i >= 0 && j >= 0) { mean[3] += c; sq[3] += c2; }
    }
  }
  float n = float((R + 1) * (R + 1));
  vec3 best = vec3(0.0);
  float bestVar = 1e9;
  for (int k = 0; k < 4; k++) {
    vec3 m = mean[k] / n;
    vec3 v = abs(sq[k] / n - m * m);
    float s = v.r + v.g + v.b;
    if (s < bestVar) { bestVar = s; best = m; }
  }
  vec3 c = best / max(vec3(1e-4), 1.0 - best); // back to HDR
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, 1.0 + 0.14 * warmth);                       // a touch more colour
  c = mix(vec3(l), c, 1.0) * mix(vec3(1.0), vec3(1.08, 1.0, 0.86), warmth); // warm it up
  c = mix(c, vec3(l) * vec3(1.02, 0.98, 0.92), 0.08);               // soften towards a warm paper tone
  gl_FragColor = vec4(c, 1.0);
}`;

/** Light Kuwahara over the whole frame (radius 2): unifies the scene with the painted background. */
const SOFTPAINT_FRAG = /* glsl */ `
uniform sampler2D tDiffuse;
uniform vec2 texel;
uniform float amount;
varying vec2 vUv;
const int R = 2;
void main() {
  vec3 orig = texture2D(tDiffuse, vUv).rgb;
  vec3 mean[4];
  vec3 sq[4];
  for (int k = 0; k < 4; k++) { mean[k] = vec3(0.0); sq[k] = vec3(0.0); }
  for (int j = -R; j <= R; j++) {
    for (int i = -R; i <= R; i++) {
      vec3 c = texture2D(tDiffuse, vUv + vec2(float(i), float(j)) * texel).rgb;
      c = c / (1.0 + c);
      vec3 c2 = c * c;
      if (i <= 0 && j <= 0) { mean[0] += c; sq[0] += c2; }
      if (i >= 0 && j <= 0) { mean[1] += c; sq[1] += c2; }
      if (i <= 0 && j >= 0) { mean[2] += c; sq[2] += c2; }
      if (i >= 0 && j >= 0) { mean[3] += c; sq[3] += c2; }
    }
  }
  float n = float((R + 1) * (R + 1));
  vec3 best = vec3(0.0);
  float bestVar = 1e9;
  for (int k = 0; k < 4; k++) {
    vec3 m = mean[k] / n;
    vec3 v = abs(sq[k] / n - m * m);
    float s = v.r + v.g + v.b;
    if (s < bestVar) { bestVar = s; best = m; }
  }
  vec3 painted = best / max(vec3(1e-4), 1.0 - best);
  gl_FragColor = vec4(mix(orig, painted, amount), 1.0);
}`;

/** Toon ink lines from normal + depth discontinuities. */
const OUTLINE_FRAG = /* glsl */ `
#include <packing>
uniform sampler2D tDiffuse;
uniform sampler2D tNormal;
uniform sampler2D tDepth;
uniform vec2 texel;
uniform float near;
uniform float far;
uniform float strength;
uniform vec3 ink;
varying vec2 vUv;
float lin(vec2 uv) {
  float d = texture2D(tDepth, uv).x;
  return perspectiveDepthToViewZ(d, near, far);
}
void main() {
  vec3 c = texture2D(tDiffuse, vUv).rgb;
  vec2 o[4];
  o[0] = vec2(texel.x, 0.0); o[1] = vec2(-texel.x, 0.0); o[2] = vec2(0.0, texel.y); o[3] = vec2(0.0, -texel.y);
  vec3 n0 = texture2D(tNormal, vUv).rgb * 2.0 - 1.0;
  float z0 = lin(vUv);
  float edge = 0.0;
  for (int k = 0; k < 4; k++) {
    vec3 n = texture2D(tNormal, vUv + o[k]).rgb * 2.0 - 1.0;
    float z = lin(vUv + o[k]);
    float dn = 1.0 - clamp(dot(normalize(n0 + 1e-5), normalize(n + 1e-5)), 0.0, 1.0);
    float dz = abs(z - z0) / max(1.0, -min(z, z0));
    edge = max(edge, max(smoothstep(0.25, 0.6, dn), smoothstep(0.012, 0.03, dz)));
  }
  gl_FragColor = vec4(mix(c, ink * (0.35 + 0.4 * c), edge * strength), 1.0);
}`;

const GRADE_FRAG = /* glsl */ `
uniform sampler2D tDiffuse;
uniform float warmth;
uniform float vignette;
uniform vec2 aspect;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tDiffuse, vUv).rgb;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  // Warm highlights, warm lifted shadows (like late afternoon light).
  c *= mix(vec3(1.0), vec3(1.06, 1.0, 0.9), warmth);
  c += vec3(0.022, 0.012, 0.0) * warmth * (1.0 - smoothstep(0.0, 0.35, l));
  c = mix(vec3(l), c, 1.0 + 0.06 * warmth);
  // Soft, slightly warm vignette.
  vec2 d = (vUv - 0.5) * aspect;
  float v = smoothstep(0.35, 0.95, length(d) * 1.25);
  c *= 1.0 - vignette * v;
  c += vec3(0.01, 0.005, 0.0) * vignette * v;
  gl_FragColor = vec4(c, 1.0);
}`;

export interface PostState {
  /** Pretty view with an HDR room: paint the background and grade. */
  realistic: boolean;
  hdr: THREE.Texture | null;
  painted: boolean;
  warmth: number;
  /** Cartoon look: ink outlines + soft paint over the whole frame. */
  toon: boolean;
  /** Objects to hide while rendering normals for the outlines (helpers, overlays). */
  hideForInk?: (THREE.Object3D | null)[];
  blur: number;
  rotationY: number;
}

export class PostFX {
  private composer: EffectComposer;
  private grade: ShaderPass;
  private bloom: UnrealBloomPass;
  private bgScene = new THREE.Scene();
  private bgRaw: THREE.WebGLRenderTarget;
  private bgPainted: THREE.WebGLRenderTarget;
  private paint: FullScreenQuad;
  private paintMat: THREE.ShaderMaterial;
  private softPaint: ShaderPass;
  private outline: ShaderPass;
  private normalTarget: THREE.WebGLRenderTarget;
  private normalMat = new THREE.MeshNormalMaterial();

  constructor(private renderer: THREE.WebGLRenderer, private scene: THREE.Scene, private camera: THREE.PerspectiveCamera) {
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, rt);
    this.composer.addPass(new RenderPass(scene, camera));
    this.softPaint = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, texel: { value: new THREE.Vector2() }, amount: { value: 0.85 } },
      vertexShader: VERT,
      fragmentShader: SOFTPAINT_FRAG,
    });
    this.composer.addPass(this.softPaint);
    this.normalTarget = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthTexture: new THREE.DepthTexture(1, 1) });
    this.outline = new ShaderPass({
      uniforms: {
        tDiffuse: { value: null }, tNormal: { value: this.normalTarget.texture }, tDepth: { value: this.normalTarget.depthTexture },
        texel: { value: new THREE.Vector2() }, near: { value: 1 }, far: { value: 1000 }, strength: { value: 0.75 },
        ink: { value: new THREE.Color('#3a2a1c').convertSRGBToLinear() },
      },
      vertexShader: VERT,
      fragmentShader: OUTLINE_FRAG,
    });
    this.composer.addPass(this.outline);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.035, 0.35, 3.0);
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, warmth: { value: 0 }, vignette: { value: 0 }, aspect: { value: new THREE.Vector2(1, 1) } },
      vertexShader: VERT,
      fragmentShader: GRADE_FRAG,
    });
    this.composer.addPass(this.grade);
    this.composer.addPass(new OutputPass());

    const opts = { type: THREE.HalfFloatType, depthBuffer: false } as const;
    this.bgRaw = new THREE.WebGLRenderTarget(1, 1, opts);
    this.bgPainted = new THREE.WebGLRenderTarget(1, 1, opts);
    this.paintMat = new THREE.ShaderMaterial({
      uniforms: { tex: { value: null }, texel: { value: new THREE.Vector2() }, warmth: { value: 0.6 } },
      vertexShader: VERT,
      fragmentShader: PAINT_FRAG,
      depthTest: false,
      depthWrite: false,
    });
    this.paint = new FullScreenQuad(this.paintMat);
  }

  setSize(w: number, h: number) {
    const pr = this.renderer.getPixelRatio();
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.bloom.setSize(w * pr, h * pr);
    this.grade.uniforms.aspect.value.set(w / Math.max(w, h), h / Math.max(w, h));
    this.softPaint.uniforms.texel.value.set(1 / (w * pr), 1 / (h * pr));
    this.normalTarget.setSize(Math.round(w * pr), Math.round(h * pr));
    // Ink lines ~1.4 CSS px wide regardless of the screen's pixel ratio.
    this.outline.uniforms.texel.value.set((1.4 * pr) / (w * pr), (1.4 * pr) / (h * pr));
    // The painted background works at reduced resolution: cheaper, and the strokes read as painted.
    const bw = Math.max(1, Math.round((w * pr) / 1.6));
    const bh = Math.max(1, Math.round((h * pr) / 1.6));
    this.bgRaw.setSize(bw, bh);
    this.bgPainted.setSize(bw, bh);
    this.paintMat.uniforms.texel.value.set(1 / bw, 1 / bh);
  }

  /** Normals + depth of the scene (no background, no helpers) for the ink pass. */
  private renderNormals(hide: (THREE.Object3D | null)[]) {
    const r = this.renderer;
    const bg = this.scene.background;
    const vis = hide.map((o) => o?.visible ?? false);
    hide.forEach((o) => o && (o.visible = false));
    this.scene.background = null;
    this.scene.overrideMaterial = this.normalMat;
    const prevTarget = r.getRenderTarget();
    const prevClear = r.getClearColor(new THREE.Color());
    const prevAlpha = r.getClearAlpha();
    const shadows = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    r.setClearColor(0x000000, 1);
    r.setRenderTarget(this.normalTarget);
    r.clear();
    r.render(this.scene, this.camera);
    r.setRenderTarget(prevTarget);
    r.setClearColor(prevClear, prevAlpha);
    r.shadowMap.autoUpdate = shadows;
    this.scene.overrideMaterial = null;
    this.scene.background = bg;
    hide.forEach((o, i) => o && (o.visible = vis[i]));
    this.outline.uniforms.near.value = this.camera.near;
    this.outline.uniforms.far.value = this.camera.far;
  }

  render(s: PostState) {
    const cosy = s.realistic;
    this.bloom.enabled = cosy;
    const toon = cosy && s.toon;
    this.softPaint.enabled = toon;
    this.outline.enabled = toon;
    if (toon) this.renderNormals(s.hideForInk ?? []);
    this.grade.uniforms.warmth.value = cosy ? s.warmth : 0;
    this.grade.uniforms.vignette.value = cosy ? 0.22 + 0.1 * s.warmth : 0;

    if (cosy && s.hdr && s.painted) {
      this.bgScene.background = s.hdr;
      this.bgScene.backgroundBlurriness = s.blur;
      this.bgScene.backgroundRotation.set(0, s.rotationY, 0);
      const prev = this.renderer.getRenderTarget();
      this.renderer.setRenderTarget(this.bgRaw);
      this.renderer.render(this.bgScene, this.camera);
      this.paintMat.uniforms.tex.value = this.bgRaw.texture;
      this.paintMat.uniforms.warmth.value = s.warmth;
      this.renderer.setRenderTarget(this.bgPainted);
      this.paint.render(this.renderer);
      this.renderer.setRenderTarget(prev);
      this.scene.background = this.bgPainted.texture;
    } else if (cosy && s.hdr) {
      this.scene.background = s.hdr;
      this.scene.backgroundBlurriness = s.blur;
    }
    this.composer.render();
  }
}
