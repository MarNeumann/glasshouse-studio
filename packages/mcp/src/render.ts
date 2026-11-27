import { type SolvedDesign, type Vec3, centroid3, cross, dot, norm } from '@glasshouse/core';

export type View = 'iso' | 'front' | 'side' | 'top';

const VIEW_DIRS: Record<View, Vec3> = {
  iso: [0.6, 0.42, 0.68],
  front: [0, 0.12, 1],
  side: [1, 0.12, 0],
  top: [0, 1, 0.0001],
};

/**
 * Headless preview: orthographic projection of the panes, painter-sorted, as SVG.
 * Good enough for an agent to compare proportions with a reference photo.
 */
export function renderSvg(solved: SolvedDesign, view: View, size = 900): string {
  const eye = norm(VIEW_DIRS[view]);
  const upHint: Vec3 = view === 'top' ? [0, 0, -1] : [0, 1, 0];
  const right = norm(cross(upHint, eye));
  const up = cross(eye, right);
  const proj = (p: Vec3): [number, number] => [dot(p, right), -dot(p, up)];

  const polys = solved.panes.map((pane) => ({
    pane,
    pts: pane.pts.map(proj),
    depth: dot(centroid3(pane.pts), eye),
    facing: dot(pane.normal, eye) > 0,
  }));
  polys.sort((a, b) => a.depth - b.depth);

  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of polys) for (const [x, y] of p.pts) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  if (!Number.isFinite(x0)) { x0 = -100; y0 = -100; x1 = 100; y1 = 100; }
  const pad = Math.max(x1 - x0, y1 - y0) * 0.08;
  const vb = [x0 - pad, y0 - pad, x1 - x0 + 2 * pad, y1 - y0 + 2 * pad];
  const h = Math.round((size * vb[3]) / vb[2]);
  const sw = (vb[2] / size) * 1.8;

  const fill = (kind: string, facing: boolean) =>
    kind === 'door' ? '#f3d9a4' : kind === 'eave' || kind === 'roof' || kind === 'cap' ? (facing ? '#bfe3d8' : '#d9eee8') : facing ? '#cfe9e1' : '#e4f2ee';

  const body = polys
    .map((p) => `<polygon points="${p.pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')}" fill="${fill(p.pane.kind, p.facing)}" fill-opacity="${p.facing ? 0.55 : 0.35}" stroke="#2b2f2d" stroke-opacity="${p.facing ? 1 : 0.35}" stroke-width="${sw.toFixed(2)}" stroke-linejoin="round"/>`)
    .join('\n');
  // Ground line for non-top views.
  const ground = view === 'top' ? '' : `<line x1="${vb[0]}" x2="${vb[0] + vb[2]}" y1="0" y2="0" stroke="#b8b3a7" stroke-width="${sw}" stroke-dasharray="${sw * 4} ${sw * 3}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${h}" viewBox="${vb.join(' ')}"><rect x="${vb[0]}" y="${vb[1]}" width="${vb[2]}" height="${vb[3]}" fill="#f2f1ec"/>${ground}\n${body}</svg>`;
}

export async function renderPng(solved: SolvedDesign, view: View): Promise<Buffer> {
  const { Resvg } = await import('@resvg/resvg-js');
  return Buffer.from(new Resvg(renderSvg(solved, view), { fitTo: { mode: 'width', value: 900 } }).render().asPng());
}

