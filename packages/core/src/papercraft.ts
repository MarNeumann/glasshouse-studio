import {
  PDFDocument,
  type PDFFont,
  type PDFPage,
  StandardFonts,
  closePath,
  degrees,
  fill,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  setDashPattern,
  setFillingRgbColor,
  setLineCap,
  setLineJoin,
  setLineWidth,
  setStrokingRgbColor,
  stroke,
  LineCapStyle,
  LineJoinStyle,
} from 'pdf-lib';
import { type Vec2, type Vec3, centroid3, cross, dot, norm, polygonArea2, sub } from './math.ts';
import { glassById } from './glass.ts';
import { PAGE_SIZES, type PageSize } from './pdf.ts';
import { CARD, CREAM, INK, LINE, MM, MUTED, TEAL, TINTS, roundRect, scaleBar } from './pdfstyle.ts';
import type { PaneKind, SolvedDesign } from './types.ts';

/**
 * Paper model export: the panes are unfolded into connected nets (pieces that hang together along fold lines),
 * every remaining seam gets a numbered glue tab on one side and the same number on the matching edge.
 * The printed side is the outside of the model.
 */

export interface PapercraftOptions {
  pageSize?: PageSize;
  /** Paper mm per model mm (0.5 = 1:2). 'auto' (default): the largest scale up to 1:1 at which every pane fits a page. */
  scale?: number | 'auto';
  /** Glue tab height on paper, mm (default 6). */
  tabHeight?: number;
  /** Print glass colours and came lines (default true). Off = plain outline for colouring in. */
  color?: boolean;
  /** A picture of the model for the cover (PNG or JPEG bytes). */
  cover?: Uint8Array;
}

export type FoldKind = 'mountain' | 'valley' | 'flat';
export interface NetFace { paneId: string; glass: string; kind: PaneKind; pts: Vec2[] }
export interface NetFold { a: Vec2; b: Vec2; kind: FoldKind }
/** Glue tab; pts[0] → pts[1] is the fold line where it hangs on its face. */
export interface NetTab { pts: Vec2[]; label: string; note?: string }
/** Edge number printed inside a face along a → b (a → b runs counter-clockwise around the face). */
export interface NetMark { a: Vec2; b: Vec2; label: string }
export interface NetIsland {
  name: string;
  faces: NetFace[];
  folds: NetFold[];
  cuts: [Vec2, Vec2][];
  tabs: NetTab[];
  marks: NetMark[];
  /** Bounding box including tabs; geometry starts at (0, 0). Paper mm. */
  width: number;
  height: number;
}
export interface Papercraft {
  /** Paper mm per model mm. */
  scale: number;
  islands: NetIsland[];
  /** Number of glue seams (highest tab number). */
  seams: number;
  warnings: string[];
}

const MARGIN = 10;
const HEADER = 10;
const FOOTER = 14;
const GAP = 4;
/** Room above each part for its letter. */
const LETTER = 5;
const TOL = 0.05; // model mm: vertex welding and collinearity

/** Printable area per page (mm) for nets. */
function netArea(pageSize: PageSize): [number, number] {
  const [pw, ph] = PAGE_SIZES[pageSize];
  return [pw - 2 * MARGIN, ph - 2 * MARGIN - HEADER - FOOTER - LETTER];
}

// ---------------------------------------------------------------- 2D helpers

const sub2 = (a: Vec2, b: Vec2): Vec2 => [a[0] - b[0], a[1] - b[1]];
const len2 = (a: Vec2) => Math.hypot(a[0], a[1]);
const lerp2 = (a: Vec2, b: Vec2, t: number): Vec2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const near2 = (a: Vec2, b: Vec2, tol: number) => Math.abs(a[0] - b[0]) < tol && Math.abs(a[1] - b[1]) < tol;

interface Xf { c: number; s: number; tx: number; ty: number }
const apply = (t: Xf, p: Vec2): Vec2 => [p[0] * t.c - p[1] * t.s + t.tx, p[0] * t.s + p[1] * t.c + t.ty];

function convexHull(pts: Vec2[]): Vec2[] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cr = (o: Vec2, a: Vec2, b: Vec2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Vec2[] = [];
  for (const q of p) {
    while (lower.length >= 2 && cr(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: Vec2[] = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (upper.length >= 2 && cr(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/** Smallest-area bounding rectangle (rotating calipers over hull edges): rotation angle and size. */
function minRect(pts: Vec2[]): { angle: number; w: number; h: number } {
  const hull = convexHull(pts);
  let best = { angle: 0, w: 0, h: 0, area: Infinity };
  const n = hull.length;
  for (let i = 0; i < Math.max(1, n); i++) {
    const a = hull[i] ?? [0, 0];
    const b = hull[(i + 1) % n] ?? [1, 0];
    const ang = -Math.atan2(b[1] - a[1], b[0] - a[0]);
    const c = Math.cos(ang), s = Math.sin(ang);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of hull) {
      const x = p[0] * c - p[1] * s, y = p[0] * s + p[1] * c;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    const area = (x1 - x0) * (y1 - y0);
    if (area < best.area - 1e-9) best = { angle: ang, w: x1 - x0, h: y1 - y0, area };
  }
  return best;
}

const fitsIn = (w: number, h: number, W: number, H: number) => (w <= W && h <= H) || (h <= W && w <= H);

function ccw(p: Vec2[]): Vec2[] {
  return polygonArea2(p) < 0 ? [...p].reverse() : p;
}

function pointInPoly(q: Vec2, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (a[1] > q[1] !== b[1] > q[1] && q[0] < ((b[0] - a[0]) * (q[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/** Proper crossing of two segments (touching ends or collinear overlap don't count). */
function segmentsCross(a1: Vec2, a2: Vec2, b1: Vec2, b2: Vec2, eps = 0.01): boolean {
  const side = (p: Vec2, q: Vec2, r: Vec2) => {
    const l = len2(sub2(q, p)) || 1;
    return ((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])) / l;
  };
  const d1 = side(b1, b2, a1), d2 = side(b1, b2, a2), d3 = side(a1, a2, b1), d4 = side(a1, a2, b2);
  return ((d1 > eps && d2 < -eps) || (d1 < -eps && d2 > eps)) && ((d3 > eps && d4 < -eps) || (d3 < -eps && d4 > eps));
}

/** Points just inside a CCW polygon, next to each edge midpoint. */
function probes(p: Vec2[]): Vec2[] {
  return p.map((a, i) => {
    const b = p[(i + 1) % p.length];
    const d = sub2(b, a);
    const l = len2(d) || 1;
    const k = Math.min(0.05, 0.1 * l) / l;
    return [(a[0] + b[0]) / 2 - d[1] * k, (a[1] + b[1]) / 2 + d[0] * k];
  });
}

interface Poly { pts: Vec2[]; probes: Vec2[]; box: [number, number, number, number] }
function poly(pts: Vec2[]): Poly {
  const p = ccw(pts);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const q of p) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); }
  return { pts: p, probes: probes(p), box: [x0, y0, x1, y1] };
}

function overlaps(A: Poly, B: Poly): boolean {
  if (A.box[2] < B.box[0] || B.box[2] < A.box[0] || A.box[3] < B.box[1] || B.box[3] < A.box[1]) return false;
  const a = A.pts, b = B.pts;
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      if (segmentsCross(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length])) return true;
    }
  }
  return A.probes.some((q) => pointInPoly(q, b)) || B.probes.some((q) => pointInPoly(q, a));
}

// ---------------------------------------------------------------- topology

type Link =
  | { type: 'shared'; other: number; oe: number }
  | { type: 'partial'; partners: { other: number; mid: Vec3; a: Vec3; b: Vec3 }[]; tab: boolean }
  | { type: 'under'; other: number }
  | { type: 'free' };

interface PaneGeo {
  id: string;
  glass: string;
  kind: PaneKind;
  pts: Vec3[];
  vid: number[];
  normal: Vec3;
  o: Vec3; u: Vec3; v: Vec3;
  /** Local 2D outline (paper mm), index-aligned with pts. */
  loc: Vec2[];
}

function weld(all: Vec3[][]): number[][] {
  const cells = new Map<string, number[]>();
  const pos: Vec3[] = [];
  const key = (x: number, y: number, z: number) => `${x},${y},${z}`;
  return all.map((pts) =>
    pts.map((p) => {
      const cx = Math.floor(p[0]), cy = Math.floor(p[1]), cz = Math.floor(p[2]);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
        for (const id of cells.get(key(cx + dx, cy + dy, cz + dz)) ?? []) {
          const q = pos[id];
          if (Math.abs(q[0] - p[0]) < TOL && Math.abs(q[1] - p[1]) < TOL && Math.abs(q[2] - p[2]) < TOL) return id;
        }
      }
      const id = pos.length;
      pos.push(p);
      const k = key(cx, cy, cz);
      (cells.get(k) ?? cells.set(k, []).get(k)!).push(id);
      return id;
    }),
  );
}

function distToLine(p: Vec3, a: Vec3, b: Vec3): { d: number; t: number } {
  const ab = sub(b, a);
  const l2 = dot(ab, ab) || 1;
  const t = dot(sub(p, a), ab) / l2;
  const q: Vec3 = [a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t];
  return { d: Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]), t };
}

function buildLinks(P: PaneGeo[]): Link[][] {
  const links: Link[][] = P.map((p) => p.pts.map((): Link => ({ type: 'free' })));
  const bySeg = new Map<string, [number, number][]>();
  P.forEach((p, i) => p.vid.forEach((a, e) => {
    const b = p.vid[(e + 1) % p.vid.length];
    const k = a < b ? `${a}-${b}` : `${b}-${a}`;
    (bySeg.get(k) ?? bySeg.set(k, []).get(k)!).push([i, e]);
  }));
  for (const list of bySeg.values()) {
    if (list.length < 2) continue;
    // Pair each edge with the first one running the other way (consistent outward orientation).
    for (const [i, e] of list) {
      const a = P[i].vid[e];
      const partner = list.find(([j, f]) => j !== i && P[j].vid[f] === P[i].vid[(e + 1) % P[i].vid.length] && P[j].vid[(f + 1) % P[j].vid.length] === a);
      if (partner) links[i][e] = { type: 'shared', other: partner[0], oe: partner[1] };
    }
  }

  // Edges without an exact partner: partial overlaps (T-junctions from joins / different subdivisions) or edges that
  // end on another pane's surface (wall tops under a continuous eave).
  const edgeBox = (a: Vec3, b: Vec3) => [Math.min(a[0], b[0]) - TOL, Math.min(a[1], b[1]) - TOL, Math.min(a[2], b[2]) - TOL, Math.max(a[0], b[0]) + TOL, Math.max(a[1], b[1]) + TOL, Math.max(a[2], b[2]) + TOL];
  const boxHit = (x: number[], y: number[]) => x[0] <= y[3] && y[0] <= x[3] && x[1] <= y[4] && y[1] <= x[4] && x[2] <= y[5] && y[2] <= x[5];
  P.forEach((p, i) => p.pts.forEach((A, e) => {
    if (links[i][e].type !== 'free') return;
    const B = p.pts[(e + 1) % p.pts.length];
    const L = Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]);
    const bx = edgeBox(A, B);
    const partners: { other: number; mid: Vec3; a: Vec3; b: Vec3; len: number }[] = [];
    P.forEach((q, j) => {
      if (j === i) return;
      q.pts.forEach((C, f) => {
        const D = q.pts[(f + 1) % q.pts.length];
        if (!boxHit(bx, edgeBox(C, D))) return;
        const c = distToLine(C, A, B), d = distToLine(D, A, B);
        if (c.d > TOL || d.d > TOL) return;
        const t0 = Math.max(0, Math.min(c.t, d.t)), t1 = Math.min(1, Math.max(c.t, d.t));
        if ((t1 - t0) * L < 0.5) return;
        const at = (t: number): Vec3 => [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t];
        partners.push({ other: j, a: at(t0), b: at(t1), mid: at((t0 + t1) / 2), len: Math.hypot(D[0] - C[0], D[1] - C[1], D[2] - C[2]) });
      });
    });
    if (partners.length) {
      const minLen = Math.min(...partners.map((q) => q.len));
      const tab = L < minLen - TOL || (Math.abs(L - minLen) <= TOL && partners.every((q) => i < q.other));
      links[i][e] = { type: 'partial', partners: partners.map(({ len: _len, ...q }) => q), tab };
      return;
    }
    const mid: Vec3 = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2];
    for (let j = 0; j < P.length; j++) {
      if (j === i) continue;
      const q = P[j];
      if (Math.abs(dot(sub(mid, q.o), q.normal)) > 0.2) continue;
      const m2: Vec2 = [dot(sub(mid, q.o), q.u), dot(sub(mid, q.o), q.v)];
      const loc = q.pts.map((pt): Vec2 => [dot(sub(pt, q.o), q.u), dot(sub(pt, q.o), q.v)]);
      if (pointInPoly(m2, loc)) {
        links[i][e] = { type: 'under', other: j };
        return;
      }
    }
  }));
  return links;
}

// ---------------------------------------------------------------- unfolding

function niceScale(s: number): number {
  const den = [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50, 75, 100];
  return 1 / (den.find((d) => 1 / d <= s + 1e-9) ?? Math.ceil(1 / s));
}

/**
 * Largest nice scale ≤ 1:1 at which the model is at most a page-width big (a desk-sized paper model that
 * unfolds into a handful of parts) and every pane, plus room for tabs, fits on one page.
 */
export function autoPaperScale(solved: SolvedDesign, pageSize: PageSize = 'A4', tabHeight = 6): number {
  const [W, H] = netArea(pageSize);
  const { min, max } = solved.bounds;
  let s = Math.min(1, Math.min(W, H) / Math.max(1, max[0] - min[0], max[1] - min[1], max[2] - min[2]));
  for (const pane of solved.panes) {
    const o = pane.pts[0];
    const u = norm(sub(pane.pts[1], o));
    const v = cross(pane.normal, u);
    const r = minRect(pane.pts.map((p): Vec2 => [dot(sub(p, o), u), dot(sub(p, o), v)]));
    const w = Math.max(r.w, r.h), h = Math.min(r.w, r.h);
    const AW = Math.max(W, H) - 2 * tabHeight, AH = Math.min(W, H) - 2 * tabHeight;
    s = Math.min(s, AW / Math.max(w, 1e-6), AH / Math.max(h, 1e-6));
  }
  return niceScale(Math.max(s, 0.01));
}

export function unfoldDesign(solved: SolvedDesign, opts: Omit<PapercraftOptions, 'cover' | 'color'> = {}): Papercraft {
  const pageSize = opts.pageSize ?? 'A4';
  const tabH = opts.tabHeight ?? 6;
  const scale = opts.scale === undefined || opts.scale === 'auto' ? autoPaperScale(solved, pageSize, tabH) : opts.scale;
  const [W, H] = netArea(pageSize);
  const warnings: string[] = [];

  const vids = weld(solved.panes.map((p) => p.pts));
  const P: PaneGeo[] = solved.panes.map((pane, i) => {
    const o = pane.pts[0];
    const u = norm(sub(pane.pts[1], o));
    const v = cross(pane.normal, u);
    return {
      id: pane.id,
      glass: glassById(solved.design.paint?.[pane.paintId ?? pane.id]).id,
      kind: pane.kind,
      pts: pane.pts,
      vid: vids[i],
      normal: pane.normal,
      o, u, v,
      loc: pane.pts.map((p): Vec2 => [dot(sub(p, o), u) * scale, dot(sub(p, o), v) * scale]),
    };
  });
  const links = buildLinks(P);
  const n = P.length;

  const coplanar = (i: number, j: number) => dot(P[i].normal, P[j].normal) > 0.99995;
  const pairShared = new Map<string, number>();
  const pk = (i: number, j: number) => (i < j ? `${i}|${j}` : `${j}|${i}`);
  links.forEach((ls, i) => ls.forEach((l) => { if (l.type === 'shared' && i < l.other) pairShared.set(pk(i, l.other), (pairShared.get(pk(i, l.other)) ?? 0) + 1); }));
  const foldable = (i: number, j: number) => coplanar(i, j) || pairShared.get(pk(i, j)) === 1;

  const xf: (Xf | null)[] = new Array(n).fill(null);
  const pts2: Vec2[][] = new Array(n);
  const islandOf: number[] = new Array(n).fill(-1);
  const islands: number[][] = [];
  const folded = new Set<string>(); // `${pane}:${edge}`
  const area = (i: number) => Math.abs(polygonArea2(P[i].loc));

  const foldKind = (i: number, e: number, j: number): FoldKind => {
    if (coplanar(i, j)) return 'flat';
    const s = dot(sub(centroid3(P[j].pts), P[i].pts[e]), P[i].normal);
    return s < 0 ? 'mountain' : 'valley';
  };

  const order = [...P.keys()].sort((a, b) => area(b) - area(a));
  for (const start of order) {
    if (islandOf[start] >= 0) continue;
    const isl = islands.length;
    const members = [start];
    islands.push(members);
    xf[start] = { c: 1, s: 0, tx: 0, ty: 0 };
    pts2[start] = P[start].loc.map((p) => apply(xf[start]!, p));
    islandOf[start] = isl;
    const polys: Poly[] = [poly(pts2[start])];
    let cloud: Vec2[] = convexHull(pts2[start]);
    if (!fitsIn(minRect(cloud).w, minRect(cloud).h, W - 2 * tabH, H - 2 * tabH)) warnings.push(`${P[start].id} is larger than a page at this scale.`);
    const rejected = new Set<string>();

    for (;;) {
      // Best candidate edge: coplanar neighbours first, then the longest seam.
      let best: { i: number; e: number; j: number; f: number; score: number } | null = null;
      for (const i of members) {
        links[i].forEach((l, e) => {
          if (l.type !== 'shared' || islandOf[l.other] >= 0 || rejected.has(`${i}:${e}`) || !foldable(i, l.other)) return;
          const L = len2(sub2(P[i].loc[(e + 1) % P[i].loc.length], P[i].loc[e]));
          const score = (coplanar(i, l.other) ? 1e6 : 0) + L;
          if (!best || score > best.score) best = { i, e, j: l.other, f: l.oe, score };
        });
      }
      if (!best) break;
      const { i, e, j, f } = best as { i: number; e: number; j: number; f: number };
      const Pa = pts2[i][e], Pb = pts2[i][(e + 1) % pts2[i].length];
      const Qa = P[j].loc[f], Qb = P[j].loc[(f + 1) % P[j].loc.length];
      const rot = Math.atan2(Pa[1] - Pb[1], Pa[0] - Pb[0]) - Math.atan2(Qb[1] - Qa[1], Qb[0] - Qa[0]);
      const c = Math.cos(rot), s = Math.sin(rot);
      const t: Xf = { c, s, tx: Pb[0] - (Qa[0] * c - Qa[1] * s), ty: Pb[1] - (Qa[0] * s + Qa[1] * c) };
      const cand = P[j].loc.map((p) => apply(t, p));
      const cp = poly(cand);
      const nextCloud = convexHull([...cloud, ...cand]);
      const r = minRect(nextCloud);
      if (polys.some((q) => overlaps(cp, q)) || !fitsIn(r.w, r.h, W - 2 * tabH, H - 2 * tabH)) {
        rejected.add(`${i}:${e}`);
        continue;
      }
      xf[j] = t;
      pts2[j] = cand;
      islandOf[j] = isl;
      members.push(j);
      polys.push(cp);
      cloud = nextCloud;
      folded.add(`${i}:${e}`);
      folded.add(`${j}:${f}`);
      // Seams that happen to line up already (closing a loop, coplanar runs) need no tab either.
      links[j].forEach((l, g) => {
        if (l.type !== 'shared' || islandOf[l.other] !== isl || folded.has(`${j}:${g}`)) return;
        const a = pts2[j][g], b = pts2[j][(g + 1) % pts2[j].length];
        const o = pts2[l.other], oa = o[l.oe], ob = o[(l.oe + 1) % o.length];
        if (near2(a, ob, 0.01) && near2(b, oa, 0.01)) {
          folded.add(`${j}:${g}`);
          folded.add(`${l.other}:${l.oe}`);
        }
      });
    }
  }

  // ---- seams, tabs, numbers
  const project = (pane: number, p: Vec3): Vec2 => {
    const q = P[pane];
    return apply(xf[pane]!, [dot(sub(p, q.o), q.u) * scale, dot(sub(p, q.o), q.v) * scale]);
  };
  const numbers = new Map<string, number>();
  const num = (i: number, j: number) => {
    const k = pk(i, j);
    if (!numbers.has(k)) numbers.set(k, numbers.size + 1);
    return numbers.get(k)!;
  };
  const out = islands.map((members, isl): NetIsland => ({
    name: islandName(isl),
    faces: members.map((i) => ({ paneId: P[i].id, glass: P[i].glass, kind: P[i].kind, pts: pts2[i] })),
    folds: [], cuts: [], tabs: [], marks: [], width: 0, height: 0,
  }));
  const blockers: Poly[][] = islands.map((members) => members.map((i) => poly(pts2[i])));
  const tabbed = new Set<string>();

  const makeTab = (i: number, e: number, k: number): Vec2[] | null => {
    const a = pts2[i][e], b = pts2[i][(e + 1) % pts2[i].length];
    const d = sub2(b, a);
    const L = len2(d);
    if (L < 3) return null;
    const u: Vec2 = [d[0] / L, d[1] / L];
    const nrm: Vec2 = [u[1], -u[0]]; // outside of a CCW face
    const h = Math.min(tabH, 0.45 * L) * k;
    const inset = Math.min(h, 0.35 * L);
    return [a, b, [b[0] - u[0] * inset + nrm[0] * h, b[1] - u[1] * inset + nrm[1] * h], [a[0] + u[0] * inset + nrm[0] * h, a[1] + u[1] * inset + nrm[1] * h]];
  };
  /** Try sides in order at shrinking heights; returns the chosen side. */
  const placeTab = (sides: [number, number][], label: string, note?: string): [number, number] | null => {
    for (const k of [1, 0.6, 0.35]) {
      for (const [i, e] of sides) {
        const t = makeTab(i, e, k);
        if (!t) continue;
        const tp = poly(t);
        if (blockers[islandOf[i]].some((q) => overlaps(tp, q))) continue;
        blockers[islandOf[i]].push(tp);
        out[islandOf[i]].tabs.push({ pts: t, label, note });
        tabbed.add(`${i}:${e}`);
        return [i, e];
      }
    }
    // No room anywhere: keep the tab small on the first side anyway; overlapping a neighbour is better than no glue.
    const [i, e] = sides[0];
    const t = makeTab(i, e, 0.35);
    if (!t) return null;
    out[islandOf[i]].tabs.push({ pts: t, label, note });
    tabbed.add(`${i}:${e}`);
    return [i, e];
  };
  const edge2 = (i: number, e: number): [Vec2, Vec2] => [pts2[i][e], pts2[i][(e + 1) % pts2[i].length]];

  // Walk islands in order so the numbers run through the sheets.
  const preferredSide = new Map<string, number>();
  const seen = new Set<string>();
  islands.forEach((members, isl) => {
    for (const i of members) {
      links[i].forEach((l, e) => {
        const [a, b] = edge2(i, e);
        if (folded.has(`${i}:${e}`)) {
          if (l.type === 'shared' && i < l.other) out[isl].folds.push({ a, b, kind: foldKind(i, e, l.other) });
          return;
        }
        if (l.type === 'shared') {
          if (seen.has(`${i}:${e}`)) return; // handled from the other side already
          seen.add(`${i}:${e}`);
          seen.add(`${l.other}:${l.oe}`);
          const k = num(i, l.other);
          const pref = preferredSide.get(pk(i, l.other));
          const sides: [number, number][] = pref === l.other ? [[l.other, l.oe], [i, e]] : [[i, e], [l.other, l.oe]];
          const side = placeTab(sides, String(k));
          if (side) {
            preferredSide.set(pk(i, l.other), side[0]);
            const [mi, me] = side[0] === i ? [l.other, l.oe] : [i, e];
            const [ma, mb] = edge2(mi, me);
            out[islandOf[mi]].marks.push({ a: ma, b: mb, label: String(k) });
          } else {
            out[isl].marks.push({ a, b, label: String(k) });
          }
        } else if (l.type === 'partial') {
          if (!l.tab) return;
          const labels: string[] = [];
          for (const q of l.partners) {
            const k = num(i, q.other);
            labels.push(String(k));
            // Mark the stretch on the partner's edge, as seen in its net.
            out[islandOf[q.other]].marks.push({ a: project(q.other, q.b), b: project(q.other, q.a), label: String(k) });
          }
          placeTab([[i, e]], [...new Set(labels)].join('/'));
        } else if (l.type === 'under') {
          const k = num(i, l.other);
          placeTab([[i, e]], String(k), `under ${P[l.other].id}`);
          // Number on the covering pane, next to where the edge meets it underneath.
          const A = P[i].pts[e], B = P[i].pts[(e + 1) % P[i].pts.length];
          out[islandOf[l.other]].marks.push({ a: project(l.other, B), b: project(l.other, A), label: `${k}` });
        }
      });
    }
  });

  // Cut lines: every face edge that is neither a fold nor a tab hinge; tab hinges become mountain folds.
  islands.forEach((members, isl) => {
    for (const i of members) {
      links[i].forEach((_l, e) => {
        if (folded.has(`${i}:${e}`)) return;
        const [a, b] = edge2(i, e);
        if (tabbed.has(`${i}:${e}`)) out[isl].folds.push({ a, b, kind: 'mountain' });
        else out[isl].cuts.push([a, b]);
      });
    }
    for (const t of out[isl].tabs) for (let q = 1; q < t.pts.length; q++) out[isl].cuts.push([t.pts[q], t.pts[(q + 1) % t.pts.length]]);
  });

  // Normalise every island: tightest rotation, origin at (0, 0), turned to fit the page.
  for (const isl of out) normaliseIsland(isl, W, H);
  return { scale, islands: out, seams: numbers.size, warnings };
}

function islandName(i: number): string {
  let s = '';
  i += 1;
  while (i > 0) {
    const r = (i - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    i = Math.floor((i - 1) / 26);
  }
  return s;
}

function mapIsland(isl: NetIsland, f: (p: Vec2) => Vec2): void {
  for (const fc of isl.faces) fc.pts = fc.pts.map(f);
  isl.folds = isl.folds.map((l) => ({ ...l, a: f(l.a), b: f(l.b) }));
  isl.cuts = isl.cuts.map(([a, b]) => [f(a), f(b)]);
  isl.tabs = isl.tabs.map((t) => ({ ...t, pts: t.pts.map(f) }));
  isl.marks = isl.marks.map((m) => ({ ...m, a: f(m.a), b: f(m.b) }));
}

function normaliseIsland(isl: NetIsland, W: number, H: number): void {
  const all = [...isl.faces.flatMap((f) => f.pts), ...isl.tabs.flatMap((t) => t.pts)];
  const r = minRect(all);
  let ang = r.angle;
  // Landscape packs better on shelves; turn upright only when it would not fit otherwise.
  const long = Math.max(r.w, r.h), short = Math.min(r.w, r.h);
  const wantLandscape = long <= W && short <= H;
  if ((r.w >= r.h) !== wantLandscape) ang += Math.PI / 2;
  const c = Math.cos(ang), s = Math.sin(ang);
  const rot = (p: Vec2): Vec2 => [p[0] * c - p[1] * s, p[0] * s + p[1] * c];
  const rp = all.map(rot);
  const x0 = Math.min(...rp.map((p) => p[0])), y0 = Math.min(...rp.map((p) => p[1]));
  mapIsland(isl, (p) => { const q = rot(p); return [q[0] - x0, q[1] - y0]; });
  isl.width = Math.max(...rp.map((p) => p[0])) - x0;
  isl.height = Math.max(...rp.map((p) => p[1])) - y0;
}

// ---------------------------------------------------------------- PDF

const CAME: Record<string, [number, number, number]> = { lead: [0.36, 0.37, 0.39], black: [0.12, 0.12, 0.13], copper: [0.62, 0.38, 0.2] };

function ops(pts: Vec2[], ox: number, oy: number, close = true) {
  const o = [moveTo((ox + pts[0][0]) * MM, (oy + pts[0][1]) * MM)];
  for (let i = 1; i < pts.length; i++) o.push(lineTo((ox + pts[i][0]) * MM, (oy + pts[i][1]) * MM));
  if (close) o.push(closePath());
  return o;
}

function luminance(hex: string): number {
  const v = parseInt(hex.replace('#', ''), 16);
  return (0.2126 * ((v >> 16) & 255) + 0.7152 * ((v >> 8) & 255) + 0.0722 * (v & 255)) / 255;
}

/** Text centred on point m, running along direction a → b (kept upright). */
function textAlong(pg: PDFPage, text: string, m: Vec2, a: Vec2, b: Vec2, size: number, font: PDFFont, color: ReturnType<typeof rgb>): void {
  let ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
  if (ang > Math.PI / 2 || ang < -Math.PI / 2) ang += Math.PI;
  const w = font.widthOfTextAtSize(text, size) / MM;
  const h = (size * 0.7) / MM;
  const c = Math.cos(ang), s = Math.sin(ang);
  const x = m[0] - (c * w) / 2 + (s * h) / 2;
  const y = m[1] - (s * w) / 2 - (c * h) / 2;
  pg.drawText(text, { x: x * MM, y: y * MM, size, font, color, rotate: degrees((ang * 180) / Math.PI) });
}

function drawIsland(pg: PDFPage, isl: NetIsland, ox: number, oy: number, o: { color: boolean; came: [number, number, number]; cameW: number; font: PDFFont; bold: PDFFont }): void {
  const glassOf = new Map(isl.faces.map((f) => [f.paneId, glassById(f.glass)]));
  // tabs
  for (const t of isl.tabs) pg.pushOperators(pushGraphicsState(), setFillingRgbColor(0.94, 0.92, 0.88), ...ops(t.pts, ox, oy), fill(), popGraphicsState());
  // faces
  for (const f of isl.faces) {
    const g = glassOf.get(f.paneId)!;
    const [r, gg, b] = o.color ? hexToTriple(g.color) : [1, 1, 1];
    pg.pushOperators(pushGraphicsState(), setFillingRgbColor(r, gg, b), ...ops(f.pts, ox, oy), fill(), popGraphicsState());
  }
  // came lines along every face edge (half of each band ends up on either side of a seam)
  if (o.color) {
    const [r, g, b] = o.came;
    for (const f of isl.faces) pg.pushOperators(pushGraphicsState(), setStrokingRgbColor(r, g, b), setLineWidth(o.cameW * MM), setLineJoin(LineJoinStyle.Round), ...ops(f.pts, ox, oy), stroke(), popGraphicsState());
  }
  // folds
  for (const l of isl.folds) {
    const light = o.color;
    const col: [number, number, number] = l.kind === 'flat' ? (light ? [0.75, 0.75, 0.75] : [0.7, 0.7, 0.7]) : light ? [1, 1, 1] : [0.15, 0.15, 0.15];
    const dash = l.kind === 'mountain' ? [4, 1.2, 0.6, 1.2] : l.kind === 'valley' ? [2.2, 1.4] : [0.6, 1.6];
    pg.pushOperators(pushGraphicsState(), setStrokingRgbColor(...col), setLineWidth(0.45), setLineCap(LineCapStyle.Butt), setDashPattern(dash, 0),
      moveTo((ox + l.a[0]) * MM, (oy + l.a[1]) * MM), lineTo((ox + l.b[0]) * MM, (oy + l.b[1]) * MM), stroke(), popGraphicsState());
  }
  // cuts
  const cutOps = isl.cuts.flatMap(([a, b]) => [moveTo((ox + a[0]) * MM, (oy + a[1]) * MM), lineTo((ox + b[0]) * MM, (oy + b[1]) * MM)]);
  pg.pushOperators(pushGraphicsState(), setStrokingRgbColor(0, 0, 0), setLineWidth(0.6), setLineCap(LineCapStyle.Round), ...cutOps, stroke(), popGraphicsState());

  // tab numbers
  for (const t of isl.tabs) {
    const [a, b] = t.pts;
    const top = [t.pts[2], t.pts[3]];
    const m: Vec2 = [(a[0] + b[0] + top[0][0] + top[1][0]) / 4, (a[1] + b[1] + top[0][1] + top[1][1]) / 4];
    const L = len2(sub2(b, a));
    const hgt = len2(sub2(lerp2(top[0], top[1], 0.5), lerp2(a, b, 0.5)));
    const size = Math.max(3.5, Math.min(7, hgt * MM * 0.55));
    const txt = t.note && o.font.widthOfTextAtSize(`${t.label} ${t.note}`, size) / MM < L * 0.6 ? `${t.label} ${t.note}` : t.label;
    if (o.bold.widthOfTextAtSize(txt, size) / MM > L * 0.8) continue;
    textAlong(pg, txt, [ox + m[0], oy + m[1]], a, b, size, o.bold, rgb(0.35, 0.3, 0.25));
  }
  // edge numbers inside faces
  for (const mk of isl.marks) {
    const d = sub2(mk.b, mk.a);
    const L = len2(d);
    if (L < 2) continue;
    const inward: Vec2 = [-d[1] / L, d[0] / L];
    const size = Math.max(3.5, Math.min(6, L * MM * 0.25));
    const off = o.cameW / 2 + (size * 0.5) / MM + 0.8;
    const m: Vec2 = [(mk.a[0] + mk.b[0]) / 2 + inward[0] * off, (mk.a[1] + mk.b[1]) / 2 + inward[1] * off];
    const face = isl.faces.find((f) => pointInPoly(m, f.pts));
    const dark = o.color && face && luminance(glassById(face.glass).color) < 0.45;
    textAlong(pg, mk.label, [ox + m[0], oy + m[1]], mk.a, mk.b, size, o.bold, dark ? rgb(1, 1, 1) : rgb(0.2, 0.18, 0.15));
  }
  // island letter + pane ids, small
  for (const f of isl.faces) {
    const cx = f.pts.reduce((s, p) => s + p[0], 0) / f.pts.length, cy = f.pts.reduce((s, p) => s + p[1], 0) / f.pts.length;
    const w = o.font.widthOfTextAtSize(f.paneId, 4) / MM;
    const bb = f.pts.reduce((s, p) => Math.min(s, Math.hypot(p[0] - cx, p[1] - cy)), Infinity);
    if (bb < w / 2 + 1) continue;
    const dark = o.color && luminance(glassById(f.glass).color) < 0.45;
    pg.drawText(f.paneId, { x: (ox + cx - w / 2) * MM, y: (oy + cy - 0.7) * MM, size: 4, font: o.font, color: dark ? rgb(0.85, 0.85, 0.85) : rgb(0.55, 0.52, 0.48) });
  }
}

function hexToTriple(hex: string): [number, number, number] {
  const v = parseInt(hex.replace('#', ''), 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
}

const ratio = (s: number) => (s >= 1 ? '1:1' : `1:${+(1 / s).toFixed(2)}`);

export async function exportPapercraft(solved: SolvedDesign, opts: PapercraftOptions = {}): Promise<Uint8Array> {
  const pageSize = opts.pageSize ?? 'A4';
  const [pw, ph] = PAGE_SIZES[pageSize];
  const [W, H] = netArea(pageSize);
  const net = unfoldDesign(solved, opts);
  const color = opts.color ?? true;
  const s = solved.design.settings;
  const came = CAME[s.cameColor] ?? CAME.lead;
  const cameW = Math.min(1.6, Math.max(0.35, s.cameWidth * net.scale));

  const doc = await PDFDocument.create();
  doc.setTitle(`${solved.design.name} — paper model`);
  doc.setCreator('Glasshouse Studio');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const serif = await doc.embedFont(StandardFonts.TimesRomanBoldItalic);

  // ---- shelf packing (islands are already turned to fit)
  type Pl = { isl: NetIsland; x: number; top: number };
  const pages: Pl[][] = [];
  let page: Pl[] = [];
  let x = 0, top = 0, shelf = 0;
  const sorted = [...net.islands].sort((a, b) => b.height - a.height);
  for (const isl of sorted) {
    const h = isl.height + LETTER;
    if (x + isl.width > W) { x = 0; top += shelf + GAP; shelf = 0; }
    if (top + h > H && page.length) { pages.push(page); page = []; x = 0; top = 0; shelf = 0; }
    page.push({ isl, x, top });
    x += isl.width + GAP;
    shelf = Math.max(shelf, h);
  }
  if (page.length) pages.push(page);

  await drawPaperCover(doc, solved, net, pages.length, [pw, ph], { font, bold, serif }, opts.cover, color);

  const areaTop = ph - MARGIN - HEADER;
  for (const placements of pages) {
    const pg = doc.addPage([pw * MM, ph * MM]);
    for (const pl of placements) {
      const ox = MARGIN + pl.x;
      const oy = areaTop - pl.top - LETTER - pl.isl.height;
      pg.drawText(pl.isl.name, { x: ox * MM, y: (oy + pl.isl.height + 1) * MM, size: 8, font: bold, color: TEAL });
      drawIsland(pg, pl.isl, ox, oy, { color, came, cameW, font, bold });
    }
  }

  const all = doc.getPages();
  all.forEach((pg, n) => {
    if (n === 0) return;
    pg.drawText(solved.design.name, { x: MARGIN * MM, y: (ph - MARGIN - 4.5) * MM, size: 12, font: serif, color: INK });
    const right = `paper model ${ratio(net.scale)}  ·  page ${n + 1} of ${all.length}`;
    pg.drawText(right, { x: (pw - MARGIN) * MM - font.widthOfTextAtSize(right, 8), y: (ph - MARGIN - 4) * MM, size: 8, font, color: MUTED });
    pg.drawLine({ start: { x: MARGIN * MM, y: (ph - MARGIN - 6) * MM }, end: { x: (pw - MARGIN) * MM, y: (ph - MARGIN - 6) * MM }, thickness: 0.8, color: TEAL });
    scaleBar(pg, MARGIN, MARGIN + 3, font);
    legend(pg, MARGIN + 66, MARGIN + 3.2, font, false);
  });
  return doc.save();
}

/** Line key: cut, mountain, valley, glue tab. */
function legend(pg: PDFPage, x: number, y: number, font: PDFFont, big: boolean): number {
  const size = big ? 8 : 6.5;
  const len = big ? 14 : 9;
  const step = big ? 0 : 30;
  const items: [string, number[] | null, [number, number, number]][] = [
    ['cut', null, [0, 0, 0]],
    ['mountain fold', [4, 1.2, 0.6, 1.2], [0.15, 0.15, 0.15]],
    ['valley fold', [2.2, 1.4], [0.15, 0.15, 0.15]],
  ];
  let cx = x, cy = y;
  for (const [label, dash, col] of items) {
    const o = [pushGraphicsState(), setStrokingRgbColor(...col), setLineWidth(big ? 0.7 : 0.55)];
    if (dash) o.push(setDashPattern(dash, 0));
    o.push(moveTo(cx * MM, (cy + 0.8) * MM), lineTo((cx + len) * MM, (cy + 0.8) * MM), stroke(), popGraphicsState());
    pg.pushOperators(...o);
    pg.drawText(label, { x: (cx + len + 2) * MM, y: cy * MM, size, font, color: INK });
    if (big) cy -= 7;
    else cx += step;
  }
  // tab sample
  const tw = big ? 14 : 9, th = big ? 4 : 2.6;
  const tab: Vec2[] = [[cx, cy - 0.4], [cx + tw, cy - 0.4], [cx + tw - th, cy - 0.4 + th], [cx + th, cy - 0.4 + th]];
  pg.pushOperators(pushGraphicsState(), setFillingRgbColor(0.94, 0.92, 0.88), ...ops(tab, 0, 0), fill(), setStrokingRgbColor(0, 0, 0), setLineWidth(0.5), ...ops(tab, 0, 0), stroke(), popGraphicsState());
  pg.drawText(big ? 'glue tab: glue it under the edge with the same number' : 'glue under the same number', { x: (cx + tw + 2) * MM, y: cy * MM, size, font, color: INK });
  return big ? y - cy + 7 : 0;
}

async function drawPaperCover(doc: PDFDocument, solved: SolvedDesign, net: Papercraft, sheets: number, size: [number, number], f: { font: PDFFont; bold: PDFFont; serif: PDFFont }, cover: Uint8Array | undefined, color: boolean) {
  const [pw, ph] = size;
  const pg = doc.addPage([pw * MM, ph * MM]);
  pg.drawRectangle({ x: 0, y: 0, width: pw * MM, height: ph * MM, color: CREAM });
  for (let y = 6; y < ph; y += 7) for (let x = 6 + ((y / 7) % 2) * 3.5; x < pw; x += 7) pg.drawCircle({ x: x * MM, y: y * MM, size: 0.25 * MM, color: rgb(0.93, 0.9, 0.83) });

  const M = 16;
  let y = ph - 22;
  pg.drawText('STAINED-GLASS TERRARIUM  ·  PAPER MODEL', { x: M * MM, y: y * MM, size: 8, font: f.bold, color: TEAL });
  y -= 13;
  pg.drawText(solved.design.name, { x: M * MM, y: y * MM, size: 30, font: f.serif, color: INK, maxWidth: (pw - 2 * M) * MM });
  y -= 8;
  const boxW = pw - 2 * M;
  if (cover) {
    const isPng = cover[0] === 0x89 && cover[1] === 0x50;
    const img = isPng ? await doc.embedPng(cover) : await doc.embedJpg(cover);
    const boxH = Math.min(110, ((boxW - 8) * img.height) / img.width + 8);
    roundRect(pg, M + 1.2, y - boxH - 1.6, boxW, boxH, 6, { color: rgb(0.88, 0.84, 0.75) });
    roundRect(pg, M, y - boxH, boxW, boxH, 6, { color: CARD, border: LINE });
    const iw = boxW - 8, ih = boxH - 8;
    const k = Math.min(iw / img.width, ih / img.height);
    const dw = img.width * k, dh = img.height * k;
    pg.drawImage(img, { x: (M + 4 + (iw - dw) / 2) * MM, y: (y - boxH + 4 + (ih - dh) / 2) * MM, width: dw * MM, height: dh * MM });
    y -= boxH + 10;
  } else {
    y -= 4;
  }

  const { min, max } = solved.bounds;
  const sz = (v: number) => ((v * net.scale) / 10).toFixed(v * net.scale < 100 ? 1 : 0);
  const chips: [string, string][] = [
    [`${sz(max[0] - min[0])}×${sz(max[2] - min[2])}×${sz(max[1] - min[1])} cm`, 'model size (W × D × H)'],
    [ratio(net.scale), 'scale'],
    [String(net.islands.length), 'parts to cut out'],
    [String(net.seams), 'numbered seams'],
  ];
  const cw = (boxW - 3 * 4) / 4;
  chips.forEach(([v, l], i) => {
    const x = M + i * (cw + 4);
    roundRect(pg, x, y - 17, cw, 17, 4, { color: TINTS[i] });
    pg.drawText(v, { x: (x + 4) * MM, y: (y - 8) * MM, size: 12, font: f.bold, color: INK });
    pg.drawText(l, { x: (x + 4) * MM, y: (y - 13.5) * MM, size: 7, font: f.font, color: MUTED });
  });
  y -= 27;

  const colW = (boxW - 6) / 2;
  const boxH = 56;
  roundRect(pg, M, y - boxH, colW, boxH, 5, { color: CARD, border: LINE });
  pg.drawText('Line key', { x: (M + 5) * MM, y: (y - 8) * MM, size: 12, font: f.serif, color: INK });
  legend(pg, M + 6, y - 17, f.font, true);
  pg.drawText(color ? 'Folds are drawn in white on the dark came lines.' : 'Print on thin card (160–200 g/m²).', { x: (M + 6) * MM, y: (y - boxH + 5) * MM, size: 6.5, font: f.font, color: MUTED, maxWidth: (colW - 10) * MM });

  const hx = M + colW + 6;
  roundRect(pg, hx, y - boxH, colW, boxH, 5, { color: CARD, border: LINE });
  pg.drawText('How to build it', { x: (hx + 5) * MM, y: (y - 8) * MM, size: 12, font: f.serif, color: INK });
  const steps = [
    `Print all ${sheets} sheet${sheets === 1 ? '' : 's'} at 100 % on thin card; check the 50 mm ruler.`,
    'Score every fold with an empty pen along a ruler.',
    'Cut out each part on the solid lines.',
    'Mountain folds go away from you, valley folds towards you.',
    'Glue each tab under the edge with the same number.',
  ];
  steps.forEach((t, i) => {
    const ry = y - 16 - i * 7.6;
    pg.drawCircle({ x: (hx + 7) * MM, y: (ry + 1.2) * MM, size: 2.2 * MM, color: TEAL });
    pg.drawText(String(i + 1), { x: (hx + 6.2) * MM, y: (ry + 0.1) * MM, size: 7, font: f.bold, color: rgb(1, 1, 1) });
    pg.drawText(t, { x: (hx + 12) * MM, y: ry * MM, size: 7.5, font: f.font, color: INK, maxWidth: (colW - 16) * MM, lineHeight: 8.5 });
  });

  if (net.warnings.length) {
    let wy = y - boxH - 8;
    for (const w of net.warnings.slice(0, 6)) {
      pg.drawText(`•  ${w}`, { x: M * MM, y: wy * MM, size: 7, font: f.font, color: INK });
      wy -= 4.5;
    }
  }
  const foot = `Made with Glasshouse Studio  ·  ${new Date(solved.design.updatedAt || Date.now()).toLocaleDateString('en-GB')}`;
  pg.drawText(foot, { x: (pw / 2) * MM - f.font.widthOfTextAtSize(foot, 8) / 2, y: 12 * MM, size: 8, font: f.font, color: MUTED });
}
