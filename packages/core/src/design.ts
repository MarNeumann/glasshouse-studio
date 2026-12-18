import type { Vec2 } from './math.ts';
import { CAME_COLORS, GLASS_LIBRARY, type PaneFilter, paintPanes } from './glass.ts';
import { defaultParams, normalizeParams } from './specs.ts';
import type { CameColor, DesignSettings, GlassDesign, ModuleNode, ModuleType, Params, ReferenceImage } from './types.ts';

export const DEFAULT_SETTINGS: DesignSettings = { jointWidth: 1, glassThickness: 3, cameColor: 'lead', cameWidth: 4 };

let counter = 0;
export function newId(prefix = 'm'): string {
  counter = (counter + 1) % 1e6;
  return `${prefix}${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

export function createModule(
  type: ModuleType,
  params: Params = {},
  opts: { parent?: string; position?: Vec2; rotation?: number; name?: string; id?: string } = {},
): ModuleNode {
  const node: ModuleNode = {
    id: opts.id ?? newId(),
    type,
    name: opts.name ?? (type === 'body' ? 'Body' : `${String(params.style ?? 'pyramid')[0].toUpperCase()}${String(params.style ?? 'pyramid').slice(1)} roof`),
    parent: opts.parent,
    position: opts.position ?? [0, 0],
    rotation: opts.rotation ?? 0,
    params: {},
  };
  node.params = normalizeParams(type, { ...defaultParams(type), ...params });
  return node;
}

export function createDesign(name = 'Untitled glasshouse', modules: ModuleNode[] = []): GlassDesign {
  return { format: 'glasshouse', version: 1, name, units: 'mm', settings: { ...DEFAULT_SETTINGS }, modules, updatedAt: Date.now() };
}

/** Build a vertical stack: each module sits on the previous one. */
export function stack(name: string, layers: [ModuleType, Params, string?][]): GlassDesign {
  const mods: ModuleNode[] = [];
  for (const [type, params, label] of layers) {
    mods.push(createModule(type, params, { parent: mods[mods.length - 1]?.id, name: label }));
  }
  return createDesign(name, mods);
}

export interface Preset {
  id: string;
  name: string;
  description: string;
  make: () => GlassDesign;
}

/** Paint a freshly built preset: [module index, filter, glass]. */
export function painted(d: GlassDesign, rules: [number, Omit<PaneFilter, 'module'>, string][]): GlassDesign {
  for (const [i, f, g] of rules) d = paintPanes(d, { ...f, module: d.modules[i].id }, g).design;
  return d;
}

export const PRESETS: Preset[] = [
  {
    id: 'octagon-arches',
    name: 'Octagon with arches',
    description: 'Octagonal terrarium: emerald streaky bands, clear arched windows, a seedy glass roof with flared eaves and a small lid.',
    make: () => {
      const d = painted(
        stack('Octagon with arches', [
          ['body', { shape: 'polygon', sides: 8, diameter: 380, height: 250, rows: 1, baseBand: 55, topBand: 45, archRow: 2, archStyle: 'round', archRise: 30 }, 'Octagon body'],
          ['roof', { style: 'pyramid', height: 90, topRatio: 0.33, overhang: 79, eaveDrop: 30 }, 'Pyramid lid'],
        ]),
        [
          [0, { row: 1 }, 'emerald-streaky'],
          [0, { row: 3 }, 'emerald-streaky'],
          [1, { kind: 'roof', row: 1 }, 'clear-seedy'],
        ],
      );
      d.settings = { ...d.settings, jointWidth: 1, glassThickness: 3, thicknessByGlass: { 'emerald-streaky': 4.5 } };
      return d;
    },
  },
  {
    id: 'octagon',
    name: 'Octagon pyramid',
    description: 'Eight-sided terrarium with a coloured base band and a pointed pyramid lid.',
    make: () =>
      stack('Octagon pyramid', [
        ['body', { shape: 'polygon', sides: 8, diameter: 340, height: 200, rows: 1, baseBand: 45 }, 'Octagon body'],
        ['roof', { style: 'pyramid', height: 120 }, 'Pyramid lid'],
      ]),
  },
  {
    id: 'hip-eaves',
    name: 'Hip roof with flared eaves',
    description: 'Rectangular house whose hip roof sits on a flared glass skirt.',
    make: () =>
      stack('Hip house', [
        ['body', { shape: 'rect', width: 380, depth: 240, height: 190, rows: 1, cols: 2 }, 'House body'],
        ['roof', { style: 'hip', height: 170, ridge: 0.7, overhang: 30, eaveDrop: 28 }, 'Hip roof'],
      ]),
  },
  {
    id: 'lantern',
    name: 'Domed lantern tower',
    description: 'Octagonal body, truncated roof, a lantern stage and a faceted dome.',
    make: () =>
      stack('Lantern tower', [
        ['body', { shape: 'polygon', sides: 8, diameter: 320, height: 240, rows: 2, baseBand: 50 }, 'Main body'],
        ['roof', { style: 'pyramid', height: 60, topRatio: 0.5 }, 'Shoulder'],
        ['body', { height: 90, rows: 1 }, 'Lantern'],
        ['roof', { style: 'dome', height: 90, rows: 4 }, 'Dome'],
      ]),
  },
  {
    id: 'vault',
    name: 'Victorian vault',
    description: 'Long glasshouse with a gridded wall, base band and faceted barrel vault.',
    make: () =>
      stack('Victorian vault', [
        ['body', { shape: 'rect', width: 440, depth: 280, height: 220, rows: 2, cols: 3, baseBand: 55 }, 'Hall'],
        ['roof', { style: 'barrel', height: 130, rows: 8 }, 'Barrel vault'],
      ]),
  },
  {
    id: 'cottage',
    name: 'Cottage with gable',
    description: 'Small rectangular cottage, door on the front face, steep gable roof.',
    make: () =>
      stack('Cottage', [
        ['body', { shape: 'rect', width: 300, depth: 220, height: 170, rows: 2, cols: 3, door: 3 }, 'Cottage body'],
        ['roof', { style: 'gable', height: 150, rows: 2 }, 'Gable roof'],
      ]),
  },
];

export function defaultDesign(): GlassDesign {
  return PRESETS[0].make();
}

export class DesignError extends Error {}

/** Parse and sanity-check untrusted JSON (a file, or an MCP call) into a normalized design. */
export function parseDesign(input: unknown): GlassDesign {
  const raw = typeof input === 'string' ? JSON.parse(input) : input;
  if (!raw || typeof raw !== 'object') throw new DesignError('Design must be a JSON object.');
  const r = raw as Record<string, unknown>;
  if (r.format !== undefined && r.format !== 'glasshouse') throw new DesignError('Not a glasshouse design file.');
  if (!Array.isArray(r.modules)) throw new DesignError('Design needs a "modules" array.');
  const ids = new Set<string>();
  const modules: ModuleNode[] = r.modules.map((m: unknown, i: number) => {
    if (!m || typeof m !== 'object') throw new DesignError(`modules[${i}] is not an object.`);
    const mm = m as Record<string, unknown>;
    if (mm.type !== 'body' && mm.type !== 'roof') throw new DesignError(`modules[${i}].type must be "body" or "roof".`);
    const id = typeof mm.id === 'string' && mm.id ? mm.id : newId();
    if (ids.has(id)) throw new DesignError(`Duplicate module id "${id}".`);
    ids.add(id);
    const pos = Array.isArray(mm.position) && mm.position.length === 2 ? (mm.position.map(Number) as Vec2) : ([0, 0] as Vec2);
    return createModule(mm.type, (mm.params as Params) ?? {}, {
      id,
      name: typeof mm.name === 'string' ? mm.name : undefined,
      parent: typeof mm.parent === 'string' && mm.parent ? mm.parent : undefined,
      position: pos.every(Number.isFinite) ? pos : [0, 0],
      rotation: Number.isFinite(Number(mm.rotation)) ? Number(mm.rotation) : 0,
    });
  });
  for (const m of modules) if (m.parent && !ids.has(m.parent)) m.parent = undefined;
  const s = (r.settings ?? {}) as Record<string, unknown>;
  const jw = Number(s.jointWidth);
  const gt = Number(s.glassThickness);
  const cw = Number(s.cameWidth);
  const glassIds = new Set(GLASS_LIBRARY.map((g) => g.id));
  let byGlass: Record<string, number> | undefined;
  if (s.thicknessByGlass && typeof s.thicknessByGlass === 'object') {
    for (const [k, v] of Object.entries(s.thicknessByGlass as Record<string, unknown>)) {
      const t = Number(v);
      if (glassIds.has(k) && Number.isFinite(t) && t > 0 && t <= 20) (byGlass ??= {})[k] = t;
    }
  }
  const paint: Record<string, string> = {};
  if (r.paint && typeof r.paint === 'object') {
    for (const [k, v] of Object.entries(r.paint as Record<string, unknown>)) if (typeof v === 'string' && glassIds.has(v)) paint[k] = v;
  }
  let reference: ReferenceImage | undefined;
  const ref = r.reference as Record<string, unknown> | undefined;
  if (ref && typeof ref.dataUrl === 'string' && /^data:image\/(png|jpeg|webp);base64,/.test(ref.dataUrl)) {
    reference = {
      dataUrl: ref.dataUrl,
      name: typeof ref.name === 'string' ? ref.name : undefined,
      notes: typeof ref.notes === 'string' ? ref.notes : undefined,
    };
  }
  return {
    format: 'glasshouse',
    version: 1,
    name: typeof r.name === 'string' && r.name ? r.name : 'Untitled glasshouse',
    units: 'mm',
    settings: {
      jointWidth: Number.isFinite(jw) && jw >= 0 && jw <= 10 ? jw : DEFAULT_SETTINGS.jointWidth,
      glassThickness: Number.isFinite(gt) && gt > 0 && gt <= 20 ? gt : DEFAULT_SETTINGS.glassThickness,
      cameColor: CAME_COLORS.some((c) => c.id === s.cameColor) ? (s.cameColor as CameColor) : DEFAULT_SETTINGS.cameColor,
      cameWidth: Number.isFinite(cw) && cw >= 1 && cw <= 15 ? cw : DEFAULT_SETTINGS.cameWidth,
      ...(byGlass ? { thicknessByGlass: byGlass } : {}),
    },
    modules,
    paint,
    reference,
    updatedAt: Number.isFinite(Number(r.updatedAt)) ? Number(r.updatedAt) : Date.now(),
  };
}

/** Ids of a module and everything stacked on it. */
export function subtreeIds(design: GlassDesign, id: string): Set<string> {
  const out = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const m of design.modules) {
      if (m.parent && out.has(m.parent) && !out.has(m.id)) {
        out.add(m.id);
        grew = true;
      }
    }
  }
  return out;
}

export function removeModule(design: GlassDesign, id: string): GlassDesign {
  const drop = subtreeIds(design, id);
  return { ...design, modules: design.modules.filter((m) => !drop.has(m.id)), updatedAt: Date.now() };
}
