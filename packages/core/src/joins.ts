/**
 * Joining intersecting volumes.
 *
 * Every module (body frustum, pyramid, hip, gable, dome, barrel) encloses a convex solid. Modules that stand in
 * different stacks ("groups") may overlap — a crossing vault through a hall, a tower through wings. For each pane we
 * subtract the solids of all *other* groups: the part inside is removed, the rest is split along the intersection.
 *
 * Because each solid is convex, `pane − solid` is computed exactly with half-space clipping:
 *   pieces = ⋃ᵢ  pane ∩ outside(hᵢ) ∩ inside(h₁…hᵢ₋₁)
 * Every resulting piece is planar and (for convex panes) convex; a solid poking through the middle of a pane yields
 * several pieces around it instead of a pane with a hole — which is what you can actually cut from glass.
 */
import { type Vec3, add, cross, dot, len, sub } from './math.ts';
import type { Pane, SolvedModule } from './types.ts';

interface Plane {
  n: Vec3;
  d: number;
}

export interface Solid {
  group: string;
  planes: Plane[];
  min: Vec3;
  max: Vec3;
}

/** Exact planes: a wall flush against another stack's wall is "inside" it, so touching volumes merge into one room. */
const EPS = 0;
/** Pieces smaller than this (mm²) or thinner than MIN_WIDTH (mm) are dropped as numerical slivers. */
const MIN_AREA = 2;
const MIN_WIDTH = 1;

function perimeter(pts: Vec3[]): number {
  let t = 0;
  for (let i = 0; i < pts.length; i++) t += len(sub(pts[(i + 1) % pts.length], pts[i]));
  return t;
}

/** Keep a piece only if it is a real piece of glass, not a sliver along a cut. */
const solidPiece = (pts: Vec3[]) => {
  if (pts.length < 3) return false;
  const a = area(pts);
  return a >= MIN_AREA && (2 * a) / perimeter(pts) >= MIN_WIDTH / 2;
};

function area(pts: Vec3[]): number {
  let n: Vec3 = [0, 0, 0];
  for (let i = 0; i < pts.length; i++) n = add(n, cross(pts[i], pts[(i + 1) % pts.length]));
  return len(n) / 2;
}

/** Sutherland–Hodgman: keep the part with n·x ≤ d. */
function clip(pts: Vec3[], n: Vec3, d: number): Vec3[] {
  const out: Vec3[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const da = dot(n, a) - d;
    const db = dot(n, b) - d;
    if (da <= 0) out.push(a);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
      const t = da / (da - db);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
    }
  }
  // Drop consecutive duplicates.
  return out.filter((p, i) => {
    const q = out[(i + out.length - 1) % out.length];
    return out.length < 2 || Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) + Math.abs(p[2] - q[2]) > 1e-4;
  });
}

const neg = (v: Vec3): Vec3 => [-v[0], -v[1], -v[2]];

/** The convex solid enclosed by a module: its face planes (eaves and decks are thin flaps, not volume) + bottom/top. */
export function moduleSolid(m: SolvedModule, group: string): Solid | null {
  const planes = new Map<string, Plane>();
  const addPlane = (n: Vec3, p: Vec3) => {
    const l = len(n);
    if (l < 1e-9) return;
    const u: Vec3 = [n[0] / l, n[1] / l, n[2] / l];
    const d = dot(u, p);
    const key = `${Math.round(u[0] * 1e4)},${Math.round(u[1] * 1e4)},${Math.round(u[2] * 1e4)},${Math.round(d * 10)}`;
    if (!planes.has(key)) planes.set(key, { n: u, d });
  };
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const p of m.panes) {
    if (p.kind === 'eave' || p.kind === 'deck') continue;
    addPlane(p.normal, p.pts[0]);
    for (const q of p.pts) for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], q[k]);
      max[k] = Math.max(max[k], q[k]);
    }
  }
  if (planes.size < 3) return null;
  // Bottom and (open) top close the solid.
  addPlane([0, -1, 0], [0, m.base.y, 0]);
  if (!m.topClosed) addPlane([0, 1, 0], [0, m.top.y, 0]);
  return { group, planes: [...planes.values()], min, max };
}

function overlapsBox(pts: Vec3[], s: Solid): boolean {
  for (let k = 0; k < 3; k++) {
    let lo = Infinity;
    let hi = -Infinity;
    for (const p of pts) {
      lo = Math.min(lo, p[k]);
      hi = Math.max(hi, p[k]);
    }
    if (hi < s.min[k] + EPS || lo > s.max[k] - EPS) return false;
  }
  return true;
}

/** pane − solid, as a list of planar pieces (empty if the pane is fully inside). */
export function subtractSolid(pts: Vec3[], s: Solid): Vec3[][] {
  if (!overlapsBox(pts, s)) return [pts];
  // Quick test: does the pane reach inside at all?
  let inside = pts;
  for (const h of s.planes) {
    inside = clip(inside, h.n, h.d - EPS);
    if (inside.length < 3) return [pts];
  }
  if (area(inside) < MIN_AREA) return [pts];
  const pieces: Vec3[][] = [];
  let rest = pts;
  for (const h of s.planes) {
    const outside = clip(rest, neg(h.n), -(h.d - EPS));
    if (solidPiece(outside)) pieces.push(outside);
    rest = clip(rest, h.n, h.d - EPS);
    if (rest.length < 3) break;
  }
  return pieces;
}

/**
 * Cut every pane against the solids of the other groups. Pieces keep the original pane id when it stays whole,
 * otherwise get a, b, c… suffixes; `paintId` points back to the original so glass assignments carry over.
 */
export function joinModules(modules: SolvedModule[], groupOf: (moduleId: string) => string): void {
  const solids = modules.map((m) => moduleSolid(m, groupOf(m.node.id))).filter((s): s is Solid => !!s);
  const groups = new Set(solids.map((s) => s.group));
  if (groups.size < 2) return;
  for (const m of modules) {
    const g = groupOf(m.node.id);
    const others = solids.filter((s) => s.group !== g);
    const next: Pane[] = [];
    for (const pane of m.panes) {
      if (pane.kind === 'floor') {
        next.push(pane);
        continue;
      }
      let parts: Vec3[][] = [pane.pts];
      for (const s of others) parts = parts.flatMap((p) => subtractSolid(p, s));
      if (parts.length === 1 && parts[0] === pane.pts) {
        next.push(pane);
        continue;
      }
      parts.forEach((pts, i) => {
        next.push({
          ...pane,
          id: parts.length === 1 ? pane.id : `${pane.id}${String.fromCharCode(97 + (i % 26))}${i >= 26 ? Math.floor(i / 26) : ''}`,
          pts,
          paintId: pane.paintId ?? pane.id,
        });
      });
    }
    m.panes = next;
  }
}
