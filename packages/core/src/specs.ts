import type { ModuleNode, ModuleType, Params } from './types.ts';

export type RoofStyle = 'pyramid' | 'hip' | 'gable' | 'dome' | 'barrel';
export const ROOF_STYLES: RoofStyle[] = ['pyramid', 'hip', 'gable', 'dome', 'barrel'];
/** Roof styles that need a rectangular base. */
export const RECT_ONLY_STYLES: RoofStyle[] = ['hip', 'gable', 'barrel'];

interface SpecBase {
  key: string;
  label: string;
  help: string;
  /** Return false to hide the param (e.g. width only matters for a rectangular root). */
  when?: (p: Params, node: ModuleNode) => boolean;
}
export interface NumberSpec extends SpecBase {
  kind: 'number';
  min: number;
  max: number;
  step: number;
  unit?: string;
  default: number;
  /** Must be a whole number. */
  int?: boolean;
}
export interface EnumSpec extends SpecBase {
  kind: 'enum';
  options: string[];
  default: string;
}
export interface BoolSpec extends SpecBase {
  kind: 'bool';
  default: boolean;
}
export type ParamSpec = NumberSpec | EnumSpec | BoolSpec;

const isRoot = (_p: Params, n: ModuleNode) => !n.parent;
const rootRect = (p: Params, n: ModuleNode) => !n.parent && p.shape === 'rect';
const rootPoly = (p: Params, n: ModuleNode) => !n.parent && p.shape === 'polygon';

/** Footprint params shared by bodies and by roofs placed directly on the ground. */
const FOOTPRINT: ParamSpec[] = [
  { key: 'shape', kind: 'enum', label: 'Footprint', options: ['rect', 'polygon'], default: 'polygon', when: isRoot,
    help: 'rect = box with width × depth; polygon = regular n-gon (hexagon, octagon …).' },
  { key: 'width', kind: 'number', label: 'Width', unit: 'mm', min: 40, max: 2000, step: 5, default: 360, when: rootRect,
    help: 'Outer size along the local X axis.' },
  { key: 'depth', kind: 'number', label: 'Depth', unit: 'mm', min: 40, max: 2000, step: 5, default: 260, when: rootRect,
    help: 'Outer size along the local Z axis.' },
  { key: 'sides', kind: 'number', label: 'Sides', min: 3, max: 24, step: 1, int: true, default: 8, when: rootPoly,
    help: 'Number of sides of the regular polygon footprint.' },
  { key: 'diameter', kind: 'number', label: 'Diameter', unit: 'mm', min: 40, max: 2000, step: 5, default: 320, when: rootPoly,
    help: 'Corner-to-corner diameter of the polygon footprint.' },
  { key: 'scale', kind: 'number', label: 'Scale on parent', min: 0.2, max: 1, step: 0.01, default: 1, when: (_p, n) => !!n.parent,
    help: 'Size relative to the opening it sits on. Below 1 a flat glass deck fills the gap.' },
];

export const BODY_SPECS: ParamSpec[] = [
  ...FOOTPRINT,
  { key: 'height', kind: 'number', label: 'Height', unit: 'mm', min: 20, max: 2000, step: 5, default: 240,
    help: 'Wall height.' },
  { key: 'rows', kind: 'number', label: 'Rows', min: 1, max: 12, step: 1, int: true, default: 2,
    help: 'Horizontal subdivisions of every wall face.' },
  { key: 'cols', kind: 'number', label: 'Columns / face', min: 1, max: 12, step: 1, int: true, default: 1,
    help: 'Vertical subdivisions of every wall face.' },
  { key: 'baseBand', kind: 'number', label: 'Base band', unit: 'mm', min: 0, max: 400, step: 5, default: 0,
    help: 'Height of a separate bottom row (e.g. a coloured band). 0 = rows are evenly split.' },
  { key: 'topBand', kind: 'number', label: 'Top band', unit: 'mm', min: 0, max: 400, step: 5, default: 0,
    help: 'Height of a separate top row (e.g. a coloured frieze under the roof). 0 = none.' },
  { key: 'archRow', kind: 'number', label: 'Arch over row', min: 0, max: 14, step: 1, int: true, default: 0,
    help: 'Curve the top edge of this row (counted from the bottom, bands included) into an arch in every face / column. 0 = straight.' },
  { key: 'archStyle', kind: 'enum', label: 'Arch style', options: ['round', 'pointed', 'swag'], default: 'round',
    when: (p) => Number(p.archRow) > 0,
    help: 'round = segmental arch, pointed = gothic arch, swag = curve hanging downward.' },
  { key: 'archRise', kind: 'number', label: 'Arch rise', unit: 'mm', min: 2, max: 300, step: 1, default: 30,
    when: (p) => Number(p.archRow) > 0,
    help: 'How far the arch rises above (or for swag: dips below) the straight row line. Limited so the neighbouring row keeps its glass.' },
  { key: 'taper', kind: 'number', label: 'Taper', min: 0.3, max: 1.6, step: 0.01, default: 1,
    help: 'Top size relative to the bottom. <1 leans walls inward, >1 flares them out.' },
  { key: 'door', kind: 'number', label: 'Door on face', min: 0, max: 24, step: 1, int: true, default: 0,
    help: 'Face number (1…n) that gets a door; 0 = no door. Door panes are marked on the cut sheets.' },
  { key: 'woodBase', kind: 'bool', label: 'Wooden base', default: false, when: isRoot,
    help: 'Stand it on a little moulded wooden plinth (just for looks; not part of the cut sheets).' },
  { key: 'floor', kind: 'bool', label: 'Glass floor', default: false, when: isRoot,
    help: 'Add a glass bottom pane (off when it stands on a tray or wooden base).' },
];

export const ROOF_SPECS: ParamSpec[] = [
  ...FOOTPRINT,
  { key: 'style', kind: 'enum', label: 'Style', options: ROOF_STYLES, default: 'pyramid',
    help: 'pyramid: any footprint, to a point. dome: faceted dome. hip / gable / barrel need a rectangular base.' },
  { key: 'height', kind: 'number', label: 'Height', unit: 'mm', min: 10, max: 2000, step: 5, default: 160,
    help: 'Rise from eave to apex / ridge.' },
  { key: 'rows', kind: 'number', label: 'Rows', min: 1, max: 16, step: 1, int: true, default: 1,
    help: 'Pyramid/hip/gable: bands up the slope. Dome: rings of facets. Barrel: facets across the vault.' },
  { key: 'topRatio', kind: 'number', label: 'Top opening', min: 0, max: 0.9, step: 0.01, default: 0,
    when: (p) => p.style === 'pyramid' || p.style === 'dome',
    help: 'Truncate the roof: size of the top ring relative to the base. Something (a lantern) can then sit on it; otherwise it gets a flat cap.' },
  { key: 'ridge', kind: 'number', label: 'Ridge length', min: 0, max: 1, step: 0.01, default: 1,
    when: (p) => p.style === 'hip',
    help: 'Hip ridge as a fraction of (length − width). 1 = equal pitch on all sides, 0 = pyramid.' },
  { key: 'axis', kind: 'enum', label: 'Ridge axis', options: ['auto', 'x', 'z'], default: 'auto',
    when: (p) => p.style === 'hip' || p.style === 'gable' || p.style === 'barrel',
    help: 'Direction of the ridge / vault. auto = along the longer side.' },
  { key: 'overhang', kind: 'number', label: 'Eave overhang', unit: 'mm', min: 0, max: 200, step: 1, default: 0,
    help: 'Adds a flared glass skirt around the roof base that sticks out this far.' },
  { key: 'eaveStyle', kind: 'enum', label: 'Eave style', options: ['flared', 'continuous'], default: 'flared',
    when: (p) => Number(p.overhang) > 0,
    help: 'flared = a separate skirt with its own angle (set by Eave drop); continuous = the roof glass simply runs on past the walls in one piece.' },
  { key: 'eaveArch', kind: 'enum', label: 'Eave edge', options: ['none', 'round', 'pointed', 'swag'], default: 'none',
    when: (p) => Number(p.overhang) > 0,
    help: 'Shape of the free edge of the eave: straight, scalloped arches (round / pointed) cut into the eave, or a swag hanging down between the corners.' },
  { key: 'eaveArchRise', kind: 'number', label: 'Eave arch', unit: 'mm', min: 2, max: 150, step: 1, default: 12,
    when: (p) => Number(p.overhang) > 0 && p.eaveArch !== 'none' && p.eaveArch !== undefined,
    help: 'How deep the eave arches are.' },
  { key: 'eaveDrop', kind: 'number', label: 'Eave drop', unit: 'mm', min: -100, max: 200, step: 1, default: 20,
    when: (p) => Number(p.overhang) > 0 && p.eaveStyle !== 'continuous',
    help: 'How far the skirt edge hangs below the roof base (negative = flares upward).' },
];

export const SPECS: Record<ModuleType, ParamSpec[]> = { body: BODY_SPECS, roof: ROOF_SPECS };

export function defaultParams(type: ModuleType): Params {
  const out: Params = {};
  for (const s of SPECS[type]) out[s.key] = s.default;
  return out;
}

/** Fill missing params with defaults and clamp numbers into range. */
export function normalizeParams(type: ModuleType, params: Params): Params {
  const out: Params = {};
  for (const s of SPECS[type]) {
    const v = params[s.key];
    if (s.kind === 'number') {
      let n = typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : s.default;
      n = Math.min(s.max, Math.max(s.min, n));
      if (s.int) n = Math.round(n);
      out[s.key] = n;
    } else if (s.kind === 'enum') {
      out[s.key] = typeof v === 'string' && s.options.includes(v) ? v : s.default;
    } else {
      out[s.key] = typeof v === 'boolean' ? v : s.default;
    }
  }
  return out;
}

export function visibleSpecs(node: ModuleNode): ParamSpec[] {
  return SPECS[node.type].filter((s) => !s.when || s.when(node.params, node));
}
