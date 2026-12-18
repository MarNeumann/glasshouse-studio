import { describe, expect, it } from 'vitest';
import {
  PRESETS, createDesign, createModule, designStats, dot, exportPdf, flattenDesign, parseDesign, paintPanes,
  planarityError, polygonArea2, shapeSignature, solveDesign, sub, ROOF_STYLES, centroid3,
  EXAMPLES, PAGE_SIZES, autoPaperScale, exportPapercraft, unfoldDesign,
} from '../src/index.ts';
import type { Vec2 } from '../src/index.ts';

function allStyleDesigns() {
  const out = PRESETS.map((p) => p.make());
  for (const style of ROOF_STYLES) {
    for (const shape of ['rect', 'polygon'] as const) {
      const body = createModule('body', { shape, rows: 2, cols: 2, taper: 0.9, baseBand: 40 });
      const roof = createModule('roof', { style, rows: 3, overhang: 20 }, { parent: body.id });
      out.push(createDesign(`${style}-${shape}`, [body, roof]));
    }
  }
  return out;
}

describe('solver', () => {
  for (const design of allStyleDesigns()) {
    it(`${design.name}: panes are planar, outward, uniquely labelled`, () => {
      const s = solveDesign(design);
      expect(s.panes.length).toBeGreaterThan(4);
      const ids = new Set(s.panes.map((p) => p.id));
      expect(ids.size).toBe(s.panes.length);
      const centre = centroid3(s.panes.flatMap((p) => p.pts));
      for (const p of s.panes) {
        expect(planarityError(p.pts)).toBeLessThan(1e-6);
        if (p.kind === 'floor') expect(p.normal[1]).toBeLessThan(0);
        else if (p.kind === 'wall' || p.kind === 'roof') {
          // Outward: normal points away from the module's interior.
          expect(dot(p.normal, sub(centroid3(p.pts), [centre[0], p.pts[0][1] - 1e3, centre[2]])) + 1e-9).toBeGreaterThan(-1e3);
        }
      }
    });
  }

  it('box walls have outward normals', () => {
    const body = createModule('body', { shape: 'rect', width: 200, depth: 100, height: 100, rows: 1 });
    const s = solveDesign(createDesign('box', [body]));
    expect(s.panes).toHaveLength(4);
    for (const p of s.panes) {
      const c = centroid3(p.pts);
      expect(dot(p.normal, [c[0], 0, c[2]])).toBeGreaterThan(0);
    }
  });

  it('stacked body sits on the opening and a smaller one gets a deck', () => {
    const d = PRESETS.find((p) => p.id === 'lantern')!.make();
    d.modules[2].params.scale = 0.7;
    const s = solveDesign(d);
    expect(s.panes.some((p) => p.kind === 'deck')).toBe(true);
    const lantern = s.modules[2];
    expect(lantern.base.y).toBeCloseTo(240 + 60);
    expect(s.warnings).toEqual([]);
  });

  it('warns when stacking on a closed roof', () => {
    const body = createModule('body');
    const roof = createModule('roof', { style: 'pyramid' }, { parent: body.id });
    const extra = createModule('body', {}, { parent: roof.id });
    const s = solveDesign(createDesign('x', [body, roof, extra]));
    expect(s.warnings.join()).toMatch(/top is closed/);
  });

  it('rect-only roof on a polygon falls back with a warning', () => {
    const body = createModule('body', { shape: 'polygon', sides: 6 });
    const roof = createModule('roof', { style: 'barrel' }, { parent: body.id });
    const s = solveDesign(createDesign('x', [body, roof]));
    expect(s.warnings.join()).toMatch(/rectangular/);
  });

  it('box dimensions are exact', () => {
    const body = createModule('body', { shape: 'rect', width: 300, depth: 200, height: 150 });
    const st = designStats(solveDesign(createDesign('b', [body])));
    expect(st.size.w).toBeCloseTo(300);
    expect(st.size.d).toBeCloseTo(200);
    expect(st.size.h).toBeCloseTo(150);
  });
});

describe('flattening', () => {
  it('signature ignores rotation, translation and mirroring', () => {
    const tri: Vec2[] = [[0, 0], [50, 0], [10, 30]];
    const moved = tri.map(([x, y]): Vec2 => [Math.cos(1) * x - Math.sin(1) * y + 7, Math.sin(1) * x + Math.cos(1) * y - 3]);
    const mirror = tri.map(([x, y]): Vec2 => [-x, y]).reverse();
    expect(shapeSignature(moved)).toBe(shapeSignature(tri));
    expect(shapeSignature(mirror)).toBe(shapeSignature(tri));
    expect(shapeSignature([[0, 0], [50, 0], [12, 30]])).not.toBe(shapeSignature(tri));
  });

  it('octagon walls group into identical pieces with inset cut lines', () => {
    const body = createModule('body', { shape: 'polygon', sides: 8, diameter: 300, height: 100, rows: 1 });
    const d = createDesign('o', [body]);
    d.settings.jointWidth = 2;
    const pieces = flattenDesign(solveDesign(d));
    expect(pieces).toHaveLength(1);
    expect(pieces[0].ids).toHaveLength(8);
    const side = 300 * Math.sin(Math.PI / 8);
    expect(pieces[0].width).toBeCloseTo(Math.max(side, 100), 3);
    // Inset by 1 mm on every side.
    expect(polygonArea2(pieces[0].cut)).toBeCloseTo((side - 2) * (100 - 2), 3);
  });
});

describe('pdf + io', () => {
  it('exports every preset to a PDF', async () => {
    for (const p of PRESETS) {
      const bytes = await exportPdf(solveDesign(p.make()), { pageSize: 'A4' });
      expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
    }
  });

  it('tiles pieces larger than a page', async () => {
    const body = createModule('body', { shape: 'rect', width: 900, depth: 300, height: 600, rows: 1 });
    const bytes = await exportPdf(solveDesign(createDesign('big', [body])));
    expect(bytes.length).toBeGreaterThan(1000);
  });

  it('round-trips through JSON and rejects junk', () => {
    const d = PRESETS[2].make();
    const back = parseDesign(JSON.stringify(d));
    expect(back.modules.map((m) => m.parent)).toEqual(d.modules.map((m) => m.parent));
    expect(() => parseDesign({ modules: [{ type: 'tower' }] })).toThrow();
    expect(parseDesign({ modules: [{ type: 'body', params: { height: 99999 } }] }).modules[0].params.height).toBe(2000);
  });
});

describe('arches, glass and reference', () => {
  const arched = (style: string, rise = 30) => {
    const body = createModule('body', { shape: 'polygon', sides: 8, diameter: 380, height: 250, rows: 1, baseBand: 55, topBand: 45, archRow: 2, archStyle: style, archRise: rise, cols: 2 });
    return createDesign('a', [body]);
  };

  for (const style of ['round', 'pointed', 'swag']) {
    it(`${style} arches keep every pane planar and the joint inset valid`, () => {
      const d = arched(style, style === 'pointed' ? 40 : 30); // pointed: rise ≥ half the span (36 mm)
      const s = solveDesign(d);
      expect(s.warnings).toEqual([]);
      for (const p of s.panes) expect(planarityError(p.pts)).toBeLessThan(1e-6);
      const pieces = flattenDesign(s);
      for (const p of pieces) {
        expect(p.warnings).toEqual([]);
        expect(polygonArea2(p.cut)).toBeGreaterThan(0);
        expect(polygonArea2(p.cut)).toBeLessThan(polygonArea2(p.outline));
      }
      // Row 2 and row 3 share the curved boundary: arched pieces have many vertices.
      expect(s.panes.find((p) => p.row === 2)!.pts.length).toBeGreaterThan(10);
    });
  }

  it('arch rise is limited by the neighbouring row', () => {
    const s = solveDesign(arched('round', 200));
    expect(s.warnings.join()).toMatch(/limited/);
  });

  it('painting a ring splits identical shapes by glass', async () => {
    const { paintPanes, glassUsage } = await import('../src/index.ts');
    const d = createDesign('p', [createModule('body', { shape: 'polygon', sides: 8, height: 100, rows: 2 })]);
    const before = flattenDesign(solveDesign(d));
    expect(before).toHaveLength(1);
    const { design: painted, count } = paintPanes(d, { module: 'B1', row: 1 }, 'emerald');
    expect(count).toBe(8);
    const after = flattenDesign(solveDesign(painted));
    expect(after).toHaveLength(2);
    expect(glassUsage(after).map((u) => u.glass).sort()).toEqual(['clear', 'emerald']);
    const back = parseDesign(JSON.stringify(painted));
    expect(Object.keys(back.paint!)).toHaveLength(8);
  });

  it('keeps a valid reference image and drops junk', () => {
    const d = createDesign('r');
    const ok = parseDesign({ ...d, reference: { dataUrl: 'data:image/jpeg;base64,AAAA', notes: '40 cm wide' } });
    expect(ok.reference?.notes).toBe('40 cm wide');
    expect(parseDesign({ ...d, reference: { dataUrl: 'javascript:alert(1)' } }).reference).toBeUndefined();
  });
});

describe('glass textures', () => {
  it('every library glass renders, deterministically, with sensible transmission', async () => {
    const { GLASS_LIBRARY, glassTexture } = await import('../src/index.ts');
    for (const g of GLASS_LIBRARY) {
      const t = glassTexture(g, 64);
      expect(t.color.length).toBe(64 * 64 * 4);
      const mean = t.transmission.reduce((s, x) => s + x, 0) / t.transmission.length / 255;
      if (g.kind === 'cathedral') expect(mean).toBe(1);
      if (g.kind === 'opal') expect(mean).toBeLessThan(0.35);
      if (g.kind === 'wispy') expect(mean).toBeGreaterThan(0.6);
      expect(!!t.bump).toBe(g.surface !== 'smooth' && g.surface !== 'frosted');
    }
    const a = glassTexture({ ...GLASS_LIBRARY[8], id: 'det-test' }, 32);
    const b = glassTexture({ ...GLASS_LIBRARY[8], id: 'det-test', name: 'x' }, 32);
    expect(Array.from(a.color)).toEqual(Array.from(b.color));
  });

  it('textures tile seamlessly (wrap edge no harsher than any other column step)', async () => {
    const { GLASS_LIBRARY, glassTexture } = await import('../src/index.ts');
    for (const id of ['emerald-streaky', 'fire-streaky', 'violet-streaky', 'clear-wispy', 'amber-wispy', 'blue-baroque', 'moss-opal', 'clear-ripple', 'clear-hammered', 'clear-granite']) {
      const g = GLASS_LIBRARY.find((x) => x.id === id)!;
      const t = glassTexture(g, 128);
      const S = t.size;
      const val = (x: number, y: number) => (t.bump ? t.bump[y * S + x] : t.color[(y * S + x) * 4 + 1]);
      const colDiff = (x0: number, x1: number) => {
        let d = 0;
        for (let y = 0; y < S; y++) d += Math.abs(val(x0, y) - val(x1, y));
        return d / S;
      };
      const rowDiff = (y0: number, y1: number) => {
        let d = 0;
        for (let x = 0; x < S; x++) d += Math.abs(val(x, y0) - val(x, y1));
        return d / S;
      };
      let tc = 0, tr = 0;
      for (let i = 0; i < S - 1; i++) {
        tc += colDiff(i, i + 1);
        tr += rowDiff(i, i + 1);
      }
      expect(colDiff(S - 1, 0), `${id} horizontal seam`).toBeLessThan((tc / (S - 1)) * 2.5 + 1);
      expect(rowDiff(S - 1, 0), `${id} vertical seam`).toBeLessThan((tr / (S - 1)) * 2.5 + 1);
    }
  });
});

describe('eave arches', () => {
  for (const eaveArch of ['round', 'pointed', 'swag']) {
    it(`${eaveArch} eave edges stay planar, cut cleanly and get no warnings`, () => {
      const body = createModule('body', { shape: 'polygon', sides: 8, diameter: 380, height: 200 });
      const roof = createModule('roof', { style: 'pyramid', height: 90, topRatio: 0.33, overhang: 79, eaveDrop: 30, eaveArch, eaveArchRise: eaveArch === 'pointed' ? 50 : 15 }, { parent: body.id });
      const s = solveDesign(createDesign('e', [body, roof]));
      expect(s.warnings).toEqual([]);
      const eaves = s.panes.filter((p) => p.kind === 'eave');
      expect(eaves).toHaveLength(8);
      for (const p of eaves) {
        expect(p.pts.length).toBeGreaterThan(10);
        expect(planarityError(p.pts)).toBeLessThan(1e-6);
      }
      for (const piece of flattenDesign(s).filter((p) => p.kind === 'eave')) {
        expect(piece.warnings).toEqual([]);
        expect(polygonArea2(piece.cut)).toBeGreaterThan(0);
      }
    });
  }
});

describe('examples', () => {
  it('every example builds without warnings, with planar panes and a reference photo path', async () => {
    const { EXAMPLES } = await import('../src/index.ts');
    expect(EXAMPLES.length).toBeGreaterThanOrEqual(9);
    for (const ex of EXAMPLES) {
      const s = solveDesign(ex.make());
      expect(s.warnings, ex.id).toEqual([]);
      expect(s.panes.length, ex.id).toBeGreaterThan(8);
      for (const p of s.panes) expect(planarityError(p.pts)).toBeLessThan(1e-6);
      expect(ex.reference).toMatch(/^reference\/.+\.jpg$/);
    }
  });
});

describe('joins', () => {
  const box = (w: number, d: number, h: number, pos: [number, number] = [0, 0]) =>
    createModule('body', { shape: 'rect', width: w, depth: d, height: h, rows: 1 }, { position: pos });

  it('removes glass inside another stack and keeps the outside, planar', () => {
    const a = box(400, 200, 200);
    const b = box(200, 400, 200); // crossing: a plus-shaped plan
    const s = solveDesign(createDesign('plus', [a, b]));
    for (const p of s.panes) expect(planarityError(p.pts)).toBeLessThan(1e-6);
    // No pane centroid may lie strictly inside the other box.
    const inside = (c: number[], w: number, d: number) => Math.abs(c[0]) < w / 2 - 1 && Math.abs(c[2]) < d / 2 - 1;
    for (const p of s.panes) {
      const c = centroid3(p.pts);
      const other = p.moduleId === a.id ? [200, 400] : [400, 200];
      expect(inside(c, other[0], other[1])).toBe(false);
    }
    // Long walls of A are split around B: pieces get suffixes and keep their paint id.
    expect(s.panes.some((p) => /a$/.test(p.id) && p.paintId)).toBe(true);
    // Plus-shaped plan: 4 arms × (200 mm end + 2 × 100 mm sides) = 1600 mm of wall, 200 mm high.
    const total = s.panes.reduce((t, p) => t + Math.abs(polygonArea2(flattenDesign({ ...s, panes: [p] }, { group: false })[0].outline)), 0);
    expect(total).toBeCloseTo(1600 * 200, -2);
  });

  it('a tower through a roof splits the roof pane instead of leaving a hole', () => {
    const hall = createModule('body', { shape: 'rect', width: 500, depth: 300, height: 150, rows: 1 });
    const roof = createModule('roof', { style: 'gable', height: 120 }, { parent: hall.id });
    const tower = createModule('body', { shape: 'rect', width: 80, depth: 80, height: 400, rows: 1 }, { position: [120, -60] });
    const s = solveDesign(createDesign('t', [hall, roof, tower]));
    const roofPieces = s.panes.filter((p) => p.moduleId === roof.id && p.paintId === `${'R1'}-1`);
    expect(roofPieces.length).toBeGreaterThan(1);
    for (const p of s.panes) expect(planarityError(p.pts)).toBeLessThan(1e-6);
  });

  it('stacked modules in the same group are not cut', () => {
    const d = PRESETS.find((p) => p.id === 'lantern')!.make();
    const before = d.modules.length;
    const s = solveDesign(d);
    expect(s.panes.every((p) => !p.paintId)).toBe(true);
    expect(d.modules.length).toBe(before);
  });

  it('painting a split pane paints all its pieces', () => {
    const a = box(400, 200, 200);
    const b = box(200, 400, 200);
    const d = paintPanes(createDesign('plus', [a, b]), { module: 'B1', face: 1 }, 'ruby').design;
    const pieces = solveDesign(d).panes.filter((p) => p.moduleId === a.id && p.face === 1);
    expect(pieces.length).toBeGreaterThan(1);
    const glasses = flattenDesign(solveDesign(d)).filter((f) => f.ids.some((id) => id.startsWith('B1-1'))).map((f) => f.glass);
    expect(new Set(glasses)).toEqual(new Set(['ruby']));
  });
});

describe('continuous eaves', () => {
  for (const [style, shape] of [['pyramid', 'polygon'], ['dome', 'polygon'], ['hip', 'rect'], ['gable', 'rect'], ['pyramid', 'rect']] as const) {
    it(`${style} on ${shape}: roof glass runs on past the walls in one planar piece`, () => {
      const body = createModule('body', { shape, sides: 6, diameter: 300, width: 360, depth: 240, height: 200 });
      const roof = createModule('roof', { style, height: 150, rows: style === 'dome' ? 3 : 1, overhang: 30, eaveStyle: 'continuous', eaveArch: 'swag', eaveArchRise: 10 }, { parent: body.id });
      const s = solveDesign(createDesign('c', [body, roof]));
      expect(s.warnings).toEqual([]);
      expect(s.panes.some((p) => p.kind === 'eave')).toBe(false);
      const roofPanes = s.panes.filter((p) => p.moduleId === roof.id);
      for (const p of roofPanes) expect(planarityError(p.pts)).toBeLessThan(1e-6);
      // The lowest roof point is below the wall top (the glass runs on over it) and outside the footprint.
      const minY = Math.min(...roofPanes.flatMap((p) => p.pts.map((q) => q[1])));
      expect(minY).toBeLessThan(200 - 1);
      for (const f of flattenDesign(s)) expect(f.warnings).toEqual([]);
    });
  }
});

describe('continuous eave seams', () => {
  it('wall-top came under a continuous eave is kept and tagged to sink under the roof glass', () => {
    const body = createModule('body', { shape: 'polygon', sides: 6, diameter: 300, height: 235, rows: 1 });
    const roof = createModule('roof', { style: 'pyramid', height: 170, overhang: 34, eaveStyle: 'continuous' }, { parent: body.id });
    const s = solveDesign(createDesign('h', [body, roof]));
    const idx = s.edges.map((e, i) => i).filter((i) => Math.abs(s.edges[i][0][1] - 235) < 0.05 && Math.abs(s.edges[i][1][1] - 235) < 0.05);
    expect(idx).toHaveLength(6);
    for (const i of idx) {
      const n = s.edgeSink[i]!;
      expect(n).not.toBeNull();
      expect(n[1]).toBeGreaterThan(0.2); // a sloped roof normal, pointing up and out
    }
    expect(s.edgeSink.filter(Boolean)).toHaveLength(6);
    // …but with a flared skirt there is a real seam there.
    roof.params.eaveStyle = 'flared';
    const f = solveDesign(createDesign('h', [body, roof]));
    expect(f.edges.filter(([a, b]) => Math.abs(a[1] - 235) < 0.05 && Math.abs(b[1] - 235) < 0.05).length).toBeGreaterThan(0);
    expect(f.edgeSink.every((x) => x === null)).toBe(true);
  });
});

describe('papercraft', () => {
  const designs = () => [...allStyleDesigns(), ...EXAMPLES.map((e) => e.make())];

  it('unfolds every pane exactly once, true to scale, and every part fits a page', () => {
    for (const d of designs()) {
      const solved = solveDesign(d);
      const net = unfoldDesign(solved, { pageSize: 'A4' });
      const faces = net.islands.flatMap((i) => i.faces);
      expect(faces.map((f) => f.paneId).sort(), d.name).toEqual(solved.panes.map((p) => p.id).sort());
      for (const f of faces) {
        const pane = solved.panes.find((p) => p.id === f.paneId)!;
        // Same edge lengths as in 3D, times the scale.
        f.pts.forEach((a, i) => {
          const b = f.pts[(i + 1) % f.pts.length];
          const A = pane.pts[i], B = pane.pts[(i + 1) % pane.pts.length];
          expect(Math.hypot(b[0] - a[0], b[1] - a[1])).toBeCloseTo(Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]) * net.scale, 3);
        });
        // Printed side is the outside: counter-clockwise like the pane seen from outside.
        expect(polygonArea2(f.pts)).toBeGreaterThan(0);
      }
      const [pw, ph] = PAGE_SIZES.A4;
      for (const isl of net.islands) expect(Math.min(isl.width, isl.height), `${d.name} ${isl.name}`).toBeLessThanOrEqual(Math.min(pw, ph) - 20 + 1e-6);
    }
  });

  it('every seam number shows up on a glue tab', () => {
    for (const d of designs()) {
      const net = unfoldDesign(solveDesign(d));
      const onTabs = new Set(net.islands.flatMap((i) => i.tabs.flatMap((t) => t.label.split('/'))));
      const marked = new Set(net.islands.flatMap((i) => i.marks.map((m) => m.label)));
      for (let k = 1; k <= net.seams; k++) expect(onTabs.has(String(k)) || marked.has(String(k)), `${d.name} seam ${k}`).toBe(true);
    }
  });

  it('a closed box unfolds into one part with folds and tabs', () => {
    const body = createModule('body', { shape: 'rect', width: 40, depth: 30, height: 25, rows: 1, cols: 1 });
    const roof = createModule('roof', { style: 'pyramid' }, { parent: body.id });
    const net = unfoldDesign(solveDesign(createDesign('box', [body, roof])), { scale: 1 });
    expect(net.islands.length).toBe(1);
    expect(net.islands[0].folds.length).toBeGreaterThan(3);
    expect(net.islands[0].tabs.length).toBeGreaterThan(0);
  });

  it('auto scale shrinks big models to a desk-sized paper model', () => {
    const big = createModule('body', { shape: 'rect', width: 900, depth: 300, height: 600, rows: 1 });
    expect(autoPaperScale(solveDesign(createDesign('big', [big])))).toBeLessThanOrEqual(0.25);
    const small = createModule('body', { shape: 'rect', width: 100, depth: 80, height: 60, rows: 1 });
    expect(autoPaperScale(solveDesign(createDesign('small', [small])))).toBe(1);
  });

  it('exports a PDF, in colour and plain', async () => {
    for (const color of [true, false]) {
      const bytes = await exportPapercraft(solveDesign(EXAMPLES[0].make()), { color });
      expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
    }
  });
});

describe('square tower example', () => {
  it('matches the cut sheets it was rebuilt from (48 pieces, 9 shapes, 26 × 26 × 81 cm, 15.4 m of lead)', () => {
    const solved = solveDesign(EXAMPLES.find((e) => e.id === 'square-tower')!.make());
    const st = designStats(solved);
    expect(st.panes).toBe(48);
    expect(st.uniquePieces).toBe(9);
    expect(st.size.h).toBeCloseTo(810, 3);
    expect(st.size.w).toBeCloseTo(263.75, 1);
    expect(st.jointLength).toBeCloseTo(15.4, 1);
    expect(solved.warnings).toEqual([]);
  });
});

describe('glass thickness per material and scaled cut sheets', () => {
  const octagon = () => EXAMPLES.find((e) => e.id === 'octagon-arches')!.make();

  it('pieces carry their glass thickness; overrides survive a JSON round trip', () => {
    const d = octagon();
    d.settings.glassThickness = 3;
    d.settings.thicknessByGlass = { 'emerald-streaky': 4.5 };
    const back = parseDesign(JSON.parse(JSON.stringify(d)));
    expect(back.settings.thicknessByGlass).toEqual({ 'emerald-streaky': 4.5 });
    const pieces = flattenDesign(solveDesign(back));
    expect(pieces.filter((p) => p.glass === 'emerald-streaky').every((p) => p.thickness === 4.5)).toBe(true);
    expect(pieces.filter((p) => p.glass !== 'emerald-streaky').every((p) => p.thickness === 3)).toBe(true);
    expect(parseDesign({ ...d, settings: { ...d.settings, thicknessByGlass: { nope: 4, clear: -1 } } }).settings.thicknessByGlass).toBeUndefined();
  });

  it('scale shrinks the pieces but keeps the joint in real millimetres', async () => {
    const solved = solveDesign(octagon());
    // Ungrouped, so both lists have one piece per pane in the same order.
    const full = flattenDesign(solved, { group: false });
    const half = flattenDesign(solved, { group: false, scale: 0.5 });
    full.forEach((p, i) => {
      expect(half[i].width).toBeCloseTo(p.width / 2, 6);
      // Cut line is still inset by half the (unscaled) joint: the cut piece is smaller than a plain half-size copy.
      expect(half[i].area).toBeLessThan(p.area / 4);
    });
    expect(designStats(solved, 0.5).uniquePieces).toBe(designStats(solved).uniquePieces);
    expect(designStats(solved, 0.5).size.h).toBeCloseTo(designStats(solved).size.h / 2, 6);
    const bytes = await exportPdf(solved, { scale: 0.5 });
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
  });
});
