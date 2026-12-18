import { type Vec2, cross, dot, norm, polygonArea2, sub } from './math.ts';
import { glassById, glassThickness } from './glass.ts';
import { offsetConvex } from './solve.ts';
import type { Pane, PaneKind, SolvedDesign } from './types.ts';

/** A pane laid flat, ready to be cut. All 2D coordinates are in mm. */
export interface FlatPiece {
  /** Pane ids that share this exact shape (mirror images count as the same piece). */
  ids: string[];
  kind: PaneKind;
  /** Glass material id (GLASS_LIBRARY). */
  glass: string;
  /** Thickness of that glass in this design, mm. */
  thickness: number;
  /** Design outline (centre of the joints). */
  outline: Vec2[];
  /** Cut line: outline inset by half the joint width. */
  cut: Vec2[];
  /** Bounding box of `outline` after rotating for the tightest fit, origin at (0, 0). */
  width: number;
  height: number;
  /** Area of the cut piece, mm². */
  area: number;
  warnings: string[];
}

/** Express a planar 3D pane in its own 2D coordinate system (seen from outside, CCW). */
export function flattenPane(pane: Pane): Vec2[] {
  const o = pane.pts[0];
  const u = norm(sub(pane.pts[1], o));
  const v = cross(pane.normal, u);
  const pts = pane.pts.map((p): Vec2 => [dot(sub(p, o), u), dot(sub(p, o), v)]);
  return polygonArea2(pts) < 0 ? pts.reverse() : pts;
}

/** Rotate so the bounding box is smallest (tested against every edge direction), then move to origin. */
export function fitRotation(pts: Vec2[], extra: Vec2[][] = []): { pts: Vec2[]; extra: Vec2[][]; width: number; height: number } {
  let best = { angle: 0, area: Infinity, landscape: true };
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const ang = -Math.atan2(b[1] - a[1], b[0] - a[0]);
    const r = rotate(pts, ang);
    const bb = bbox(r);
    const area = bb.w * bb.h;
    if (area < best.area - 1e-6) best = { angle: ang, area, landscape: bb.w >= bb.h };
  }
  // Prefer landscape: it packs better on rows of a page.
  const angle = best.landscape ? best.angle : best.angle + Math.PI / 2;
  const r = rotate(pts, angle);
  const bb = bbox(r);
  const shift = (q: Vec2[]) => rotate(q, angle).map((p): Vec2 => [p[0] - bb.x, p[1] - bb.y]);
  return { pts: shift(pts), extra: extra.map(shift), width: bb.w, height: bb.h };
}

function rotate(pts: Vec2[], a: number): Vec2[] {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return pts.map((p): Vec2 => [p[0] * c - p[1] * s, p[0] * s + p[1] * c]);
}

export function bbox(pts: Vec2[]): { x: number; y: number; w: number; h: number } {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) {
    x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]);
    x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/**
 * Shape fingerprint invariant to rotation, translation and mirroring: the cyclic sequence of
 * (edge length, turn angle), rounded to 0.2 mm / 0.2°, in its lexicographically smallest form.
 */
export function shapeSignature(pts: Vec2[]): string {
  const tokens = (q: Vec2[]): string[] =>
    q.map((a, i) => {
      const b = q[(i + 1) % q.length];
      const c = q[(i + 2) % q.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const ang = Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]);
      const turn = (((((ang * 180) / Math.PI) % 360) + 540) % 360) - 180;
      return `${Math.round(len * 5)}:${Math.round(turn * 5)}`;
    });
  // Mirror image: flip x and reverse the order so it stays counter-clockwise.
  const mirrored = pts.map((p): Vec2 => [-p[0], p[1]]).reverse();
  const forms: string[] = [];
  for (const seq of [tokens(pts), tokens(mirrored)]) {
    for (let i = 0; i < seq.length; i++) forms.push([...seq.slice(i), ...seq.slice(0, i)].join('|'));
  }
  forms.sort();
  return forms[0];
}

/**
 * Shortest distance between two real corners (turn > 15°), measured along the outline, so the
 * many small segments of a curved edge don't count as short edges.
 */
export function shortestSide(pts: Vec2[]): number {
  const n = pts.length;
  const seg = pts.map((p, i) => Math.hypot(pts[(i + 1) % n][0] - p[0], pts[(i + 1) % n][1] - p[1]));
  const corners: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = pts[(i - 1 + n) % n], b = pts[i], c = pts[(i + 1) % n];
    const t = Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]);
    const turn = Math.abs(((((t * 180) / Math.PI) % 360) + 540) % 360 - 180);
    if (turn > 15) corners.push(i);
  }
  if (corners.length < 2) return Infinity;
  let best = Infinity;
  for (let k = 0; k < corners.length; k++) {
    const from = corners[k];
    const to = corners[(k + 1) % corners.length];
    let len = 0;
    for (let i = from; i !== to; i = (i + 1) % n) len += seg[i];
    best = Math.min(best, len);
  }
  return best;
}

export interface FlattenOptions {
  /** Merge identical shapes into one piece with several ids (default true). */
  group?: boolean;
  /** Size factor for a smaller (or bigger) build, e.g. 0.5 = 1:2. Joints stay real millimetres. Default 1. */
  scale?: number;
}

export function flattenDesign(solved: SolvedDesign, opts: FlattenOptions = {}): FlatPiece[] {
  const group = opts.group ?? true;
  const half = solved.design.settings.jointWidth / 2;
  const k = opts.scale ?? 1;
  const pieces: FlatPiece[] = [];
  const bySig = new Map<string, FlatPiece>();
  for (const pane of solved.panes) {
    const full = flattenPane(pane);
    const flat = k === 1 ? full : full.map((q): Vec2 => [q[0] * k, q[1] * k]);
    const glass = glassById(solved.design.paint?.[pane.paintId ?? pane.id]).id;
    // Group by the full-size shape, so the same pieces match at every scale.
    const sig = `${pane.kind === 'door' ? 'door' : 'pane'}#${glass}#${shapeSignature(full)}`;
    const existing = group ? bySig.get(sig) : undefined;
    if (existing) {
      existing.ids.push(pane.id);
      continue;
    }
    const warnings: string[] = [];
    let cut = offsetConvex(flat, -half);
    const cutArea = polygonArea2(cut);
    if (cutArea <= 0 || cutArea > polygonArea2(flat)) {
      warnings.push(`${pane.id}: too small for a ${solved.design.settings.jointWidth} mm joint.`);
      cut = flat;
    }
    const fit = fitRotation(flat, [cut]);
    const minEdge = shortestSide(flat);
    if (minEdge < 8) warnings.push(`${pane.id}: has a ${minEdge.toFixed(1)} mm edge — hard to cut.`);
    const piece: FlatPiece = {
      ids: [pane.id],
      kind: pane.kind,
      glass,
      thickness: glassThickness(solved.design.settings, glass),
      outline: fit.pts,
      cut: fit.extra[0],
      width: fit.width,
      height: fit.height,
      area: Math.abs(polygonArea2(fit.extra[0])),
      warnings,
    };
    pieces.push(piece);
    bySig.set(sig, piece);
  }
  return pieces;
}

/** Glass needed per material (m², cut-piece area, without waste). */
export function glassUsage(pieces: FlatPiece[]): { glass: string; name: string; thickness: number; area: number; pieces: number }[] {
  const m = new Map<string, { glass: string; name: string; thickness: number; area: number; pieces: number }>();
  for (const p of pieces) {
    const e = m.get(p.glass) ?? { glass: p.glass, name: glassById(p.glass).name, thickness: p.thickness, area: 0, pieces: 0 };
    e.area += (p.area * p.ids.length) / 1e6;
    e.pieces += p.ids.length;
    m.set(p.glass, e);
  }
  return [...m.values()].sort((a, b) => b.area - a.area);
}

export interface DesignStats {
  panes: number;
  uniquePieces: number;
  /** Total glass area of all cut pieces, m². */
  glassArea: number;
  /** Total joint length (foil / came), m. */
  jointLength: number;
  size: { w: number; d: number; h: number };
}

export function designStats(solved: SolvedDesign, scale = 1): DesignStats {
  const pieces = flattenDesign(solved, { scale });
  const glassArea = pieces.reduce((s, p) => s + p.area * p.ids.length, 0) / 1e6;
  const jointLength = (scale * solved.edges.reduce((s, [a, b]) => s + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), 0)) / 1000;
  const { min, max } = solved.bounds;
  return {
    panes: solved.panes.length,
    uniquePieces: pieces.length,
    glassArea,
    jointLength,
    size: { w: (max[0] - min[0]) * scale, d: (max[2] - min[2]) * scale, h: (max[1] - min[1]) * scale },
  };
}
