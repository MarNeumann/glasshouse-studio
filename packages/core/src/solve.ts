import {
  type Vec2,
  type Vec3,
  add,
  centroid3,
  cross2,
  dedupeRing3,
  dist,
  dot,
  lerp3,
  norm,
  polygonArea2,
  polygonNormal,
  rad,
  scale,
  sub,
} from './math.ts';
import { joinModules } from './joins.ts';
import { RECT_ONLY_STYLES, normalizeParams } from './specs.ts';
import type {
  Footprint,
  GlassDesign,
  Handle,
  ModuleNode,
  Pane,
  PaneKind,
  Params,
  SolvedDesign,
  SolvedModule,
} from './types.ts';

// ---------------------------------------------------------------- frames & rings

/** Rotate a local (x, z) offset about +Y by `deg` (same convention as three.js `rotation.y`). */
export function rotY(v: Vec2, degs: number): Vec2 {
  const a = rad(degs);
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [v[0] * c + v[1] * s, -v[0] * s + v[1] * c];
}

export function toWorld(fp: Pick<Footprint, 'origin' | 'rotation'>, p: Vec2, y: number): Vec3 {
  const r = rotY(p, fp.rotation);
  return [fp.origin[0] + r[0], y, fp.origin[1] + r[1]];
}

export function dirToWorld(fp: Pick<Footprint, 'rotation'>, d: Vec3): Vec3 {
  const r = rotY([d[0], d[2]], fp.rotation);
  return [r[0], d[1], r[1]];
}

/** Make a ring counter-clockwise in the (x, z) plane (positive shoelace area). */
function ccw(pts: Vec2[]): Vec2[] {
  return polygonArea2(pts) < 0 ? [...pts].reverse() : pts;
}

export function rectRing(w: number, d: number): Vec2[] {
  return ccw([
    [-w / 2, -d / 2],
    [w / 2, -d / 2],
    [w / 2, d / 2],
    [-w / 2, d / 2],
  ]);
}

/** Regular polygon with a flat side facing +X (and, for even n, facing +Z). */
export function polygonRing(sides: number, diameter: number): Vec2[] {
  const r = diameter / 2;
  const pts: Vec2[] = [];
  for (let i = 0; i < sides; i++) {
    const a = Math.PI / sides + (2 * Math.PI * i) / sides;
    pts.push([r * Math.cos(a), r * Math.sin(a)]);
  }
  return ccw(pts);
}

export const scaleRing = (pts: Vec2[], s: number): Vec2[] => pts.map((p) => [p[0] * s, p[1] * s]);

/**
 * Offset a ring outward by `d` (negative = inward), keeping every edge parallel to the original
 * (so the band between two rings is made of planar trapezoids). Exact for convex rings; for
 * non-convex ones (arched pieces) it is correct as long as |d| is small against the curvature,
 * which holds for joint allowances of a millimetre or two.
 */
export function offsetConvex(pts: Vec2[], d: number): Vec2[] {
  const sign = polygonArea2(pts) >= 0 ? 1 : -1;
  const n = pts.length;
  const normals: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const ex = b[0] - a[0];
    const ey = b[1] - a[1];
    const l = Math.hypot(ex, ey) || 1;
    normals.push([(sign * ey) / l, (-sign * ex) / l]);
  }
  return pts.map((p, i) => {
    const n1 = normals[(i - 1 + n) % n];
    const n2 = normals[i];
    const k = d / Math.max(0.05, 1 + n1[0] * n2[0] + n1[1] * n2[1]);
    return [p[0] + (n1[0] + n2[0]) * k, p[1] + (n1[1] + n2[1]) * k];
  });
}

// ---------------------------------------------------------------- pane helpers

interface Ctx {
  code: string;
  node: ModuleNode;
  panes: Pane[];
}

/** Add a pane, deduplicating collapsed vertices and orienting its normal along `outward`. */
function pushPane(ctx: Ctx, id: string, kind: PaneKind, pts: Vec3[], outward: Vec3, grid?: { face: number; row: number; col?: number }): void {
  let ring = dedupeRing3(pts, 0.01);
  if (ring.length < 3) return;
  let normal = polygonNormal(ring);
  if (dot(normal, outward) < 0) {
    ring = [...ring].reverse();
    normal = [-normal[0], -normal[1], -normal[2]];
  }
  ctx.panes.push({ id, moduleId: ctx.node.id, kind, pts: ring, normal, ...grid });
}

/**
 * Subdivide a planar quad face A-B (bottom) / D-C (top) into a cols × rows grid. Collapsed
 * corners (C == D) turn the top row into triangles. vs are cumulative row fractions [0 … 1].
 */
function faceGrid(A: Vec3, B: Vec3, C: Vec3, D: Vec3, cols: number, vs: number[]): Vec3[][][] {
  const P = (u: number, v: number) => lerp3(lerp3(A, B, u), lerp3(D, C, u), v);
  const out: Vec3[][][] = [];
  for (let r = 0; r < vs.length - 1; r++) {
    const row: Vec3[][] = [];
    for (let c = 0; c < cols; c++) {
      const u0 = c / cols;
      const u1 = (c + 1) / cols;
      row.push([P(u0, vs[r]), P(u1, vs[r]), P(u1, vs[r + 1]), P(u0, vs[r + 1])]);
    }
    out.push(row);
  }
  return out;
}

const ARCH_SEGMENTS = 16;

/**
 * Height of an arch above its chord at parameter t ∈ [0, 1] for a chord of length L.
 * round = circular segment, pointed = two arcs meeting at the apex (gothic), swag = round, hanging down.
 */
export function archHeight(style: string, t: number, L: number, rise: number): number {
  const x = t * L;
  if (style === 'pointed' && rise >= L / 2) {
    // Each half is an arc through the springing point and the apex, centred on the chord line.
    const cx = (L * L) / 4 / L + (rise * rise) / L;
    const xs = x <= L / 2 ? x : L - x;
    return Math.sqrt(Math.max(0, cx * cx - (xs - cx) * (xs - cx)));
  }
  const R = (L * L) / 4 / (2 * rise) + rise / 2; // circle radius through both ends and the apex
  const h = Math.sqrt(Math.max(0, R * R - (x - L / 2) * (x - L / 2))) - (R - rise);
  return style === 'swag' ? -h : h;
}

const evenSplits = (n: number): number[] => Array.from({ length: n + 1 }, (_, i) => i / n);

function ringCentroidWorld(fp: Footprint): Vec3 {
  return centroid3(fp.pts.map((p) => toWorld(fp, p, fp.y)));
}

const num = (p: Params, k: string) => Number(p[k]);

function rootFootprint(node: ModuleNode, p: Params): Footprint {
  const base = { origin: node.position, rotation: node.rotation, y: 0 };
  if (p.shape === 'rect') {
    const w = num(p, 'width');
    const d = num(p, 'depth');
    return { ...base, pts: rectRing(w, d), rect: { w, d } };
  }
  return { ...base, pts: polygonRing(num(p, 'sides'), num(p, 'diameter')) };
}

/** Index of the footprint edge whose outside faces the default camera (front-right). */
function frontFace(fp: Footprint): number {
  const want = norm([0.6, 0, 0.75]);
  let best = 0;
  let bestDot = -Infinity;
  const n = fp.pts.length;
  for (let i = 0; i < n; i++) {
    const a = fp.pts[i];
    const b = fp.pts[(i + 1) % n];
    const m = dirToWorld(fp, [(a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2]);
    const d = dot(norm(m), want);
    if (d > bestDot) {
      bestDot = d;
      best = i;
    }
  }
  return best;
}

/** Footprint handles (width / depth / diameter) for a module standing on the ground. */
function footprintHandles(node: ModuleNode, p: Params, fp: Footprint, midY: number): Handle[] {
  const hs: Handle[] = [];
  if (p.shape === 'rect') {
    hs.push({ moduleId: node.id, param: 'width', label: 'Width', pos: toWorld(fp, [num(p, 'width') / 2, 0], midY), dir: dirToWorld(fp, [1, 0, 0]), factor: 2 });
    hs.push({ moduleId: node.id, param: 'depth', label: 'Depth', pos: toWorld(fp, [0, num(p, 'depth') / 2], midY), dir: dirToWorld(fp, [0, 0, 1]), factor: 2 });
  } else {
    const n = num(p, 'sides');
    const apothem = (num(p, 'diameter') / 2) * Math.cos(Math.PI / n);
    hs.push({ moduleId: node.id, param: 'diameter', label: 'Diameter', pos: toWorld(fp, [apothem, 0], midY), dir: dirToWorld(fp, [1, 0, 0]), factor: 2 / Math.cos(Math.PI / n) });
  }
  return hs;
}

/** Flat ledge between the parent's opening and a smaller ring sitting on it. */
function deckPanes(ctx: Ctx, outer: Footprint, inner: Vec2[]): void {
  const n = outer.pts.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    pushPane(ctx, `${ctx.code}-D${i + 1}`, 'deck', [
      toWorld(outer, outer.pts[i], outer.y),
      toWorld(outer, outer.pts[j], outer.y),
      toWorld(outer, inner[j], outer.y),
      toWorld(outer, inner[i], outer.y),
    ], [0, 1, 0]);
  }
}

/** Resolve the base ring of a module: own footprint for roots, parent's opening for stacked ones. */
function baseFor(ctx: Ctx, p: Params, parent: SolvedModule | undefined): Footprint {
  if (!parent) return rootFootprint(ctx.node, p);
  const s = num(p, 'scale');
  const top = parent.top;
  const fp: Footprint = { pts: scaleRing(top.pts, s), y: top.y, origin: top.origin, rotation: top.rotation };
  if (top.rect) fp.rect = { w: top.rect.w * s, d: top.rect.d * s };
  if (s < 0.999) deckPanes(ctx, top, fp.pts);
  return fp;
}

// ---------------------------------------------------------------- bodies

function solveBody(ctx: Ctx, p: Params, parent: SolvedModule | undefined, warnings: string[]): Omit<SolvedModule, 'node' | 'code' | 'panes' | 'warnings'> {
  const { node, code } = ctx;
  const base = baseFor(ctx, p, parent);
  const H = num(p, 'height');
  const taper = num(p, 'taper');
  const rows = num(p, 'rows');
  const cols = num(p, 'cols');
  const y0 = base.y;
  const y1 = y0 + H;
  const top: Footprint = { pts: scaleRing(base.pts, taper), y: y1, origin: base.origin, rotation: base.rotation };
  if (base.rect) top.rect = { w: base.rect.w * taper, d: base.rect.d * taper };

  // Row heights: optional base band + evenly split middle rows + optional top band.
  let band = num(p, 'baseBand');
  let topBand = num(p, 'topBand');
  if (band + topBand > H - 10) {
    warnings.push(`${code}: base band + top band are taller than the wall — bands ignored.`);
    band = 0;
    topBand = 0;
  }
  const heights: number[] = [];
  if (band > 0) heights.push(band);
  const rest = H - band - topBand;
  for (let i = 0; i < rows; i++) heights.push(rest / rows);
  if (topBand > 0) heights.push(topBand);
  const vs = [0];
  for (const h of heights) vs.push(vs[vs.length - 1] + h / H);
  vs[vs.length - 1] = 1;
  const nRows = heights.length;

  // Arch: replaces the straight boundary on top of row `archRow` with a curve in every cell.
  const archRow = num(p, 'archRow');
  const archStyle = String(p.archStyle);
  let archRise = num(p, 'archRise');
  if (archRow > 0 && archRow >= nRows) {
    warnings.push(`${code}: arch over row ${archRow} needs a row above it (this body has ${nRows} rows).`);
  }
  const archIdx = archRow > 0 && archRow < nRows ? archRow : -1; // boundary index in vs
  if (archIdx > 0) {
    // Keep at least 3 mm of glass in the row the curve bulges into.
    const room = archStyle === 'swag' ? heights[archIdx - 1] : heights[archIdx];
    if (archRise > room - 3) {
      archRise = Math.max(1, room - 3);
      warnings.push(`${code}: arch rise limited to ${archRise.toFixed(0)} mm by the neighbouring row.`);
    }
  }

  const door = num(p, 'door');
  const nFaces = base.pts.length;
  if (door > nFaces) warnings.push(`${code}: door face ${door} does not exist (module has ${nFaces} faces).`);
  const doorCols = cols % 2 === 1 ? [(cols - 1) / 2] : [cols / 2 - 1, cols / 2];
  const center: Vec3 = add(ringCentroidWorld(base), [0, H / 2, 0]);

  for (let f = 0; f < nFaces; f++) {
    const g = (f + 1) % nFaces;
    const A = toWorld(base, base.pts[f], y0);
    const B = toWorld(base, base.pts[g], y0);
    const C = toWorld(top, top.pts[g], y1);
    const D = toWorld(top, top.pts[f], y1);
    const P = (u: number, v: number) => lerp3(lerp3(A, B, u), lerp3(D, C, u), v);
    /** Boundary k of column c, left → right. */
    const boundary = (k: number, c: number): Vec3[] => {
      const u0 = c / cols;
      const u1 = (c + 1) / cols;
      if (k !== archIdx) return [P(u0, vs[k]), P(u1, vs[k])];
      const left = P(u0, vs[k]);
      const right = P(u1, vs[k]);
      const L = dist(left, right);
      const out: Vec3[] = [];
      const n = ARCH_SEGMENTS;
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const u = u0 + (u1 - u0) * t;
        const base3 = P(u, vs[k]);
        const up = norm(sub(lerp3(D, C, u), lerp3(A, B, u)));
        out.push(add(base3, scale(up, archHeight(archStyle, t, L, archRise))));
      }
      return out;
    };
    for (let r = 0; r < nRows; r++) {
      for (let c = 0; c < cols; c++) {
        const pts = [...boundary(r, c), ...boundary(r + 1, c).reverse()];
        const isDoor = door === f + 1 && doorCols.includes(c) && (nRows === 1 || r < nRows - 1);
        let id = `${code}-${f + 1}`;
        if (nRows > 1) id += `.${r + 1}`;
        if (cols > 1) id += `.${c + 1}`;
        pushPane(ctx, id, isDoor ? 'door' : 'wall', pts, sub(centroid3(pts), center), { face: f + 1, row: r + 1, col: c + 1 });
      }
    }
  }

  if (!parent && p.floor === true) {
    pushPane(ctx, `${code}-F`, 'floor', base.pts.map((q) => toWorld(base, q, y0)), [0, -1, 0]);
  }

  const handles: Handle[] = [
    { moduleId: node.id, param: 'height', label: 'Height', pos: ringCentroidWorld(top), dir: [0, 1, 0], factor: 1 },
  ];
  if (!parent) handles.push(...footprintHandles(node, p, base, y0 + H / 2));

  // Grips on the face that looks towards the default camera.
  {
    const fi = frontFace(base);
    const g = (fi + 1) % nFaces;
    const A = toWorld(base, base.pts[fi], y0);
    const B = toWorld(base, base.pts[g], y0);
    const C = toWorld(top, top.pts[g], y1);
    const D = toWorld(top, top.pts[fi], y1);
    const P = (u: number, v: number) => lerp3(lerp3(A, B, u), lerp3(D, C, u), v);
    const mid = P(0.5, 0.5);
    const out = norm([mid[0] - center[0], 0, mid[2] - center[2]]);
    const lift = (q: Vec3): Vec3 => add(q, scale(out, 6));
    const upFace = norm(sub(P(0.5, 1), P(0.5, 0)));
    const along = norm(sub(B, A));
    const id = node.id;
    handles.push(
      { moduleId: id, param: 'rows', label: 'Rows', kind: 'count', pos: lift(P(1, 0.5)), dir: upFace, factor: 1 / 45 },
      { moduleId: id, param: 'cols', label: 'Columns', kind: 'count', pos: lift(P(0.5, 0)), dir: along, factor: 1 / 45 },
      { moduleId: id, param: 'baseBand', label: 'Base band', kind: 'shape', pos: lift(P(0.22, band / H)), dir: upFace, factor: 1 },
      { moduleId: id, param: 'topBand', label: 'Top band', kind: 'shape', pos: lift(P(0.22, 1 - topBand / H)), dir: [-upFace[0], -upFace[1], -upFace[2]], factor: 1 },
    );
    if (archIdx > 0) {
      const u = (Math.floor(cols / 2) + 0.5) / cols;
      const L = dist(P(u - 0.5 / cols, vs[archIdx]), P(u + 0.5 / cols, vs[archIdx]));
      const apex = add(P(u, vs[archIdx]), scale(upFace, archHeight(archStyle, 0.5, L, archRise)));
      handles.push({ moduleId: id, param: 'archRise', label: 'Arch', kind: 'shape', pos: lift(apex), dir: archStyle === 'swag' ? [-upFace[0], -upFace[1], -upFace[2]] : upFace, factor: 1 });
    }
    const topC = ringCentroidWorld(top);
    const rBase = Math.hypot(...base.pts[fi]) || 1;
    handles.push({ moduleId: id, param: 'taper', label: 'Taper', kind: 'shape', pos: D, dir: norm([D[0] - topC[0], 0, D[2] - topC[2]]), factor: 1 / rBase });
    if (parent) {
      const s0 = num(p, 'scale');
      handles.push({ moduleId: id, param: 'scale', label: 'Size on parent', kind: 'size', pos: A, dir: norm([A[0] - center[0], 0, A[2] - center[2]]), factor: s0 / rBase });
    }
  }

  return { base, top, topClosed: Math.abs(polygonArea2(top.pts)) < 1, handles };
}

// ---------------------------------------------------------------- roofs

/** Rings of (scale, height) lofted over the base footprint; scale 0 = apex. */
function loft(ctx: Ctx, base: Footprint, rings: [number, number][], kind: PaneKind): void {
  const n = base.pts.length;
  const ref = ringCentroidWorld(base);
  const bands = rings.length - 1;
  for (let k = 0; k < bands; k++) {
    const [s0, h0] = rings[k];
    const [s1, h1] = rings[k + 1];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const pts: Vec3[] = [
        toWorld(base, [base.pts[i][0] * s0, base.pts[i][1] * s0], base.y + h0),
        toWorld(base, [base.pts[j][0] * s0, base.pts[j][1] * s0], base.y + h0),
        toWorld(base, [base.pts[j][0] * s1, base.pts[j][1] * s1], base.y + h1),
        toWorld(base, [base.pts[i][0] * s1, base.pts[i][1] * s1], base.y + h1),
      ];
      const id = bands > 1 ? `${ctx.code}-${i + 1}.${k + 1}` : `${ctx.code}-${i + 1}`;
      pushPane(ctx, id, kind, pts, sub(centroid3(pts), ref), { face: i + 1, row: k + 1 });
    }
  }
}

function solveRoof(ctx: Ctx, p: Params, parent: SolvedModule | undefined, hasChild: boolean, warnings: string[]): Omit<SolvedModule, 'node' | 'code' | 'panes' | 'warnings'> {
  const { node, code } = ctx;
  const base = baseFor(ctx, p, parent);
  const H = num(p, 'height');
  const rows = num(p, 'rows');
  let style = String(p.style);
  const y0 = base.y;
  const ref = ringCentroidWorld(base);
  const handles: Handle[] = [];
  if (!parent) handles.push(...footprintHandles(node, p, base, y0));

  // Flared skirt below the roof proper.
  const overhang = num(p, 'overhang');
  const continuous = overhang > 0 && p.eaveStyle === 'continuous' && style !== 'barrel';
  const roofStart = ctx.panes.length;
  if (overhang > 0 && !continuous) {
    const outer = offsetConvex(base.pts, overhang);
    const yE = y0 - num(p, 'eaveDrop');
    const n = base.pts.length;
    const eaveArch = String(p.eaveArch);
    let eaveRise = num(p, 'eaveArchRise');
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const A = toWorld(base, base.pts[i], y0);
      const B = toWorld(base, base.pts[j], y0);
      const C = toWorld(base, outer[j], yE);
      const D = toWorld(base, outer[i], yE);
      let lower: Vec3[] = [C, D];
      if (eaveArch !== 'none') {
        // Curve the free (outer) edge within the pane's plane: round/pointed cut up into the skirt, swag hangs out.
        const slant = dist(lerp3(A, B, 0.5), lerp3(D, C, 0.5));
        const maxRise = eaveArch === 'swag' ? slant * 1.5 : slant - 4;
        if (eaveRise > maxRise) {
          eaveRise = Math.max(1, maxRise);
          if (i === 0) warnings.push(`${code}: eave arch limited to ${eaveRise.toFixed(0)} mm by the eave width.`);
        }
        const L = dist(D, C);
        lower = [];
        for (let k = 0; k <= ARCH_SEGMENTS; k++) {
          const t = k / ARCH_SEGMENTS;
          const edge = lerp3(C, D, t);
          const toBase = norm(sub(lerp3(B, A, t), edge));
          lower.push(add(edge, scale(toBase, archHeight(eaveArch, t, L, eaveRise))));
        }
      }
      const pts: Vec3[] = [A, B, ...lower];
      pushPane(ctx, `${code}-E${i + 1}`, 'eave', pts, sub(centroid3(pts), ref), { face: i + 1, row: 0 });
    }
    const mid: Vec2 = [(outer[0][0] + outer[1][0]) / 2, (outer[0][1] + outer[1][1]) / 2];
    const l = Math.hypot(mid[0], mid[1]) || 1;
    handles.push({ moduleId: node.id, param: 'overhang', label: 'Overhang', pos: toWorld(base, mid, yE), dir: dirToWorld(base, [mid[0] / l, 0, mid[1] / l]), factor: 1 });
  }

  if (RECT_ONLY_STYLES.includes(style as never) && !base.rect) {
    warnings.push(`${code}: ${style} roofs need a rectangular base — showing a pyramid instead.`);
    style = 'pyramid';
  }

  let top: Footprint = { pts: scaleRing(base.pts, 0), y: y0 + H, origin: base.origin, rotation: base.rotation };
  let apex: Vec3 = add(ref, [0, H, 0]);

  if (style === 'pyramid' || style === 'dome') {
    const tr = num(p, 'topRatio');
    const rings: [number, number][] = [];
    if (style === 'pyramid') {
      for (let k = 0; k <= rows; k++) rings.push([1 - ((1 - tr) * k) / rows, (H * k) / rows]);
    } else {
      const bands = Math.max(rows, 2);
      const phiMax = Math.acos(tr);
      for (let k = 0; k <= bands; k++) {
        const phi = (phiMax * k) / bands;
        rings.push([Math.cos(phi), (H * Math.sin(phi)) / Math.sin(phiMax)]);
      }
    }
    loft(ctx, base, rings, 'roof');
    top = { pts: scaleRing(base.pts, tr), y: y0 + H, origin: base.origin, rotation: base.rotation };
    if (base.rect) top.rect = { w: base.rect.w * tr, d: base.rect.d * tr };
    if (tr > 0.01 && !hasChild) {
      pushPane(ctx, `${code}-C`, 'cap', top.pts.map((q) => toWorld(top, q, top.y)), [0, 1, 0]);
    }
  } else {
    // Rectangular styles, built in an (along, across) frame aligned with the ridge.
    const { w, d } = base.rect!;
    const axis = p.axis === 'auto' ? (w >= d ? 'x' : 'z') : String(p.axis);
    const L = axis === 'x' ? w : d;
    const S = axis === 'x' ? d : w;
    const P = (a: number, c: number, h: number): Vec3 => toWorld(base, axis === 'x' ? [a, c] : [c, a], y0 + h);
    const face = (id: string, A: Vec3, B: Vec3, C: Vec3, D: Vec3) => {
      const vs = evenSplits(rows);
      const faceNo = Number(id.slice(id.lastIndexOf('-') + 1));
      faceGrid(A, B, C, D, 1, vs).forEach((row, r) =>
        pushPane(ctx, rows > 1 ? `${id}.${r + 1}` : id, 'roof', row[0], sub(centroid3(row[0]), ref), { face: faceNo, row: r + 1 }),
      );
    };

    if (style === 'hip' || style === 'gable') {
      const r = style === 'gable' ? L / 2 : (Math.max(0, L - S) / 2) * num(p, 'ridge');
      face(`${code}-1`, P(-L / 2, -S / 2, 0), P(L / 2, -S / 2, 0), P(r, 0, H), P(-r, 0, H));
      face(`${code}-2`, P(L / 2, -S / 2, 0), P(L / 2, S / 2, 0), P(r, 0, H), P(r, 0, H));
      face(`${code}-3`, P(L / 2, S / 2, 0), P(-L / 2, S / 2, 0), P(-r, 0, H), P(r, 0, H));
      face(`${code}-4`, P(-L / 2, S / 2, 0), P(-L / 2, -S / 2, 0), P(-r, 0, H), P(-r, 0, H));
    } else if (style === 'barrel') {
      const n = Math.max(rows, 2);
      const prof: [number, number][] = [];
      for (let j = 0; j <= n; j++) {
        const t = (Math.PI * j) / n;
        prof.push([(-S / 2) * Math.cos(t), H * Math.sin(t)]);
      }
      for (let j = 0; j < n; j++) {
        const [c0, h0] = prof[j];
        const [c1, h1] = prof[j + 1];
        const strip = [P(-L / 2, c0, h0), P(L / 2, c0, h0), P(L / 2, c1, h1), P(-L / 2, c1, h1)];
        pushPane(ctx, `${code}-${j + 1}`, 'roof', strip, sub(centroid3(strip), ref), { face: 1, row: j + 1 });
        for (const [end, tag] of [[L / 2, 'A'], [-L / 2, 'B']] as const) {
          const pts = [P(end, c0, 0), P(end, c1, 0), P(end, c1, h1), P(end, c0, h0)];
          pushPane(ctx, `${code}-${tag}${j + 1}`, 'roof', pts, sub(centroid3(pts), ref));
        }
      }
    }
    apex = P(0, 0, H);
  }

  // Shape grips: opening at the top, number of bands, hip ridge, flared eave drop.
  {
    const fi = frontFace(base);
    const g = (fi + 1) % base.pts.length;
    const edgeMid = lerp3(toWorld(base, base.pts[fi], y0), toWorld(base, base.pts[g], y0), 0.5);
    const out = norm([edgeMid[0] - ref[0], 0, edgeMid[2] - ref[2]]);
    const slopeMid = lerp3(edgeMid, apex, 0.5);
    handles.push({ moduleId: node.id, param: 'rows', label: style === 'dome' ? 'Rings' : 'Rows', kind: 'count', pos: add(slopeMid, scale(out, 6)), dir: norm(sub(apex, edgeMid)), factor: 1 / 40 });
    if (style === 'pyramid' || style === 'dome') {
      const tr = num(p, 'topRatio');
      const v0 = base.pts[fi];
      const r0 = Math.hypot(v0[0], v0[1]) || 1;
      const corner = toWorld(base, [v0[0] * tr, v0[1] * tr], y0 + H);
      const outward = dirToWorld(base, [v0[0] / r0, 0, v0[1] / r0]);
      handles.push({ moduleId: node.id, param: 'topRatio', label: 'Top opening', kind: 'shape', pos: tr > 0.01 ? corner : add(corner, scale(outward, 4)), dir: outward, factor: 1 / r0 });
    }
    if (style === 'hip' && base.rect) {
      const { w, d } = base.rect;
      const axisX = p.axis === 'auto' ? w >= d : p.axis === 'x';
      const L = axisX ? w : d;
      const S = axisX ? d : w;
      const r = (Math.max(0, L - S) / 2) * num(p, 'ridge');
      if (L > S) {
        handles.push({ moduleId: node.id, param: 'ridge', label: 'Ridge', kind: 'shape', pos: toWorld(base, axisX ? [r, 0] : [0, r], y0 + H), dir: dirToWorld(base, axisX ? [1, 0, 0] : [0, 0, 1]), factor: 1 / ((L - S) / 2) });
      }
    }
    if (overhang > 0 && !continuous) {
      const outer = offsetConvex(base.pts, overhang);
      const yE = y0 - num(p, 'eaveDrop');
      const q = lerp3(toWorld(base, outer[g], yE), toWorld(base, outer[(g + 1) % outer.length], yE), 0.5);
      handles.push({ moduleId: node.id, param: 'eaveDrop', label: 'Eave drop', kind: 'shape', pos: q, dir: [0, -1, 0], factor: 1 });
    }
  }

  if (continuous) {
    const h = extendRoofFaces(ctx, roofStart, y0, overhang, String(p.eaveArch), num(p, 'eaveArchRise'), warnings);
    if (h) handles.push({ moduleId: node.id, param: 'overhang', label: 'Overhang', pos: h.pos, dir: h.dir, factor: 1 });
  }
  handles.push({ moduleId: node.id, param: 'height', label: 'Height', pos: apex, dir: [0, 1, 0], factor: 1 });
  return { base, top, topClosed: Math.abs(polygonArea2(top.pts)) < 1, handles };
}

/**
 * Continuous eave: the roof faces that start on the base ring are extended *in their own plane* past the walls.
 * Each base corner slides outward along its side edge (the hip line / the line to the next ring), by the same
 * factor for all corners, so neighbouring faces stay joined and the eave edge is level. Every roof pane stays one
 * planar piece from the eave edge up to the next ring.
 */
function extendRoofFaces(ctx: Ctx, from: number, y0: number, overhang: number, arch: string, archRise: number, warnings: string[]): { pos: Vec3; dir: Vec3 } | null {
  const onBase = (q: Vec3) => Math.abs(q[1] - y0) < 0.01;
  const faces = ctx.panes.slice(from).filter((pn) => pn.kind === 'roof' && pn.pts.filter(onBase).length === 2);
  if (!faces.length) return null;
  // Horizontal run of a face per unit of extension: use the shallowest face so no eave sticks out further than asked.
  let run = Infinity;
  const sideOf = (pts: Vec3[], i: number): Vec3 => {
    const n = pts.length;
    const prev = pts[(i - 1 + n) % n];
    const next = pts[(i + 1) % n];
    return onBase(prev) ? next : prev; // the neighbour that is not on the base line
  };
  for (const f of faces) {
    f.pts.forEach((q, i) => {
      if (!onBase(q)) return;
      const up = sideOf(f.pts, i);
      run = Math.min(run, Math.hypot(q[0] - up[0], q[2] - up[2]) || Infinity);
    });
  }
  if (!Number.isFinite(run) || run < 1) return null;
  const t = overhang / run;
  let handle: { pos: Vec3; dir: Vec3 } | null = null;
  let rise = archRise;
  for (const f of faces) {
    const n = f.pts.length;
    const idx = f.pts.map((q, i) => (onBase(q) ? i : -1)).filter((i) => i >= 0);
    const ext = new Map<number, Vec3>();
    for (const i of idx) {
      const q = f.pts[i];
      const up = sideOf(f.pts, i);
      ext.set(i, [q[0] + (q[0] - up[0]) * t, q[1] + (q[1] - up[1]) * t, q[2] + (q[2] - up[2]) * t]);
    }
    // Walk the ring; where the two base corners are consecutive, insert the (optionally arched) eave edge.
    const out: Vec3[] = [];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      if (ext.has(i) && ext.has(j)) {
        const A = ext.get(i)!;
        const B = ext.get(j)!;
        if (arch === 'none') out.push(A);
        else {
          const L = dist(A, B);
          const slant = dist(lerp3(A, B, 0.5), lerp3(f.pts[i], f.pts[j], 0.5));
          const maxRise = arch === 'swag' ? slant * 1.5 : slant - 4;
          if (rise > maxRise) {
            rise = Math.max(1, maxRise);
            warnings.push(`${ctx.code}: eave arch limited to ${rise.toFixed(0)} mm by the eave width.`);
          }
          for (let k = 0; k < ARCH_SEGMENTS; k++) {
            const tt = k / ARCH_SEGMENTS;
            const edge = lerp3(A, B, tt);
            const toRoof = norm(sub(lerp3(f.pts[i], f.pts[j], tt), edge));
            out.push(add(edge, scale(toRoof, archHeight(arch, tt, L, rise))));
          }
        }
        if (!handle) {
          const mid = lerp3(A, B, 0.5);
          const inner = lerp3(f.pts[i], f.pts[j], 0.5);
          const d = norm([mid[0] - inner[0], 0, mid[2] - inner[2]]);
          handle = { pos: mid, dir: d };
        }
      } else {
        out.push(ext.get(i) ?? f.pts[i]);
      }
    }
    f.pts = out;
  }
  return handle;
}

// ---------------------------------------------------------------- design

const edgeKey = (p: Vec3) => p.map((v) => Math.round(v * 10)).join(',');

export function solveDesign(design: GlassDesign): SolvedDesign {
  const warnings: string[] = [];
  const byId = new Map(design.modules.map((m) => [m.id, m]));
  const children = new Map<string, ModuleNode[]>();
  for (const m of design.modules) {
    if (m.parent && byId.has(m.parent)) {
      const list = children.get(m.parent) ?? [];
      list.push(m);
      children.set(m.parent, list);
    }
  }

  // Stable short codes: B1, B2 … for bodies, R1, R2 … for roofs, in document order.
  const counters = { body: 0, roof: 0 };
  const codes = new Map<string, string>();
  for (const m of design.modules) codes.set(m.id, `${m.type === 'body' ? 'B' : 'R'}${++counters[m.type]}`);

  const solved = new Map<string, SolvedModule>();
  const visit = (node: ModuleNode, parent: SolvedModule | undefined, depth: number) => {
    if (depth > 32) return;
    const code = codes.get(node.id)!;
    const p = normalizeParams(node.type, node.params);
    const ctx: Ctx = { code, node, panes: [] };
    const mw: string[] = [];
    const kids = children.get(node.id) ?? [];
    if (kids.length > 1) mw.push(`${code}: ${kids.length} modules are stacked on it; they will overlap.`);
    const geo = node.type === 'body' ? solveBody(ctx, p, parent, mw) : solveRoof(ctx, p, parent, kids.length > 0, mw);
    const sm: SolvedModule = { node, code, ...geo, panes: ctx.panes, warnings: mw };
    solved.set(node.id, sm);
    warnings.push(...mw);
    for (const k of kids) {
      if (sm.topClosed) {
        const w = `${codes.get(k.id)}: cannot sit on ${code} — its top is closed. Give ${code} a top opening first.`;
        warnings.push(w);
        continue;
      }
      visit(k, sm, depth + 1);
    }
  };
  for (const m of design.modules) {
    if (!m.parent) visit(m, undefined, 0);
    else if (!byId.has(m.parent)) {
      warnings.push(`${codes.get(m.id)}: parent ${m.parent} not found — placed on the ground.`);
      visit({ ...m, parent: undefined }, undefined, 0);
    }
  }

  const modules = design.modules.map((m) => solved.get(m.id)).filter((m): m is SolvedModule => !!m);
  // Intersecting stacks (a crossing vault, a tower through wings) are joined: no glass inside another volume.
  const rootOf = (id: string): string => {
    let cur = byId.get(id);
    while (cur?.parent && byId.has(cur.parent)) cur = byId.get(cur.parent);
    return cur?.id ?? id;
  };
  joinModules(modules, rootOf);
  const panes = modules.flatMap((m) => m.panes);

  const seen = new Set<string>();
  const edges: [Vec3, Vec3][] = [];
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const pane of panes) {
    for (let i = 0; i < pane.pts.length; i++) {
      const a = pane.pts[i];
      const b = pane.pts[(i + 1) % pane.pts.length];
      for (let k = 0; k < 3; k++) {
        min[k] = Math.min(min[k], a[k]);
        max[k] = Math.max(max[k], a[k]);
      }
      if (dist(a, b) < 0.01) continue;
      const ka = edgeKey(a);
      const kb = edgeKey(b);
      const key = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push([a, b]);
    }
  }
  const bounds = panes.length ? { min, max } : { min: [0, 0, 0] as Vec3, max: [0, 0, 0] as Vec3 };
  return { design, modules, panes, edges, bounds, warnings };
}

/** Is the 2D ring convex? (All panes the solver emits should be.) */
export function isConvex(pts: Vec2[]): boolean {
  let sign = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const c = pts[(i + 2) % pts.length];
    const z = cross2([b[0] - a[0], b[1] - a[1]], [c[0] - b[0], c[1] - b[1]]);
    if (Math.abs(z) < 1e-9) continue;
    if (sign === 0) sign = Math.sign(z);
    else if (Math.sign(z) !== sign) return false;
  }
  return true;
}
