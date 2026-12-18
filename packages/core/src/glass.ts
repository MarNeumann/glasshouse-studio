import { solveDesign } from './solve.ts';
import type { CameColor, GlassDesign, Pane, SolvedDesign } from './types.ts';

/**
 * Colour pattern of the sheet (how the glass was mixed):
 * cathedral = one transparent colour · streaky = 2–3 colours pulled into long streaks while rolling ·
 * wispy = transparent colour with white opal wisps "like smoke" · baroque = heavily swirled, colours folded through each other ·
 * opal = dense milky glass that lets light through but no image.
 */
export type GlassKind = 'cathedral' | 'streaky' | 'wispy' | 'baroque' | 'opal';

/** Surface rolled into the sheet. */
export type GlassSurface = 'smooth' | 'seedy' | 'hammered' | 'ripple' | 'granite' | 'frosted';

export interface GlassMaterial {
  id: string;
  name: string;
  kind: GlassKind;
  surface: GlassSurface;
  /** Main colour (hex). */
  color: string;
  /** Second colour: streaks, wisps, swirls or opal mottling. */
  color2?: string;
  /** Optional third streak colour. */
  color3?: string;
  /** 0 = fully transparent … 1 = fully opal (streaky / baroque). */
  opal?: number;
}

export const DEFAULT_GLASS = 'clear';

export const GLASS_LIBRARY: GlassMaterial[] = [
  { id: 'clear', name: 'Clear', kind: 'cathedral', surface: 'smooth', color: '#f3f8f6' },
  { id: 'clear-seedy', name: 'Clear seedy', kind: 'cathedral', surface: 'seedy', color: '#eef6f2' },
  { id: 'clear-hammered', name: 'Clear hammered', kind: 'cathedral', surface: 'hammered', color: '#eef5f2' },
  { id: 'clear-ripple', name: 'Clear ripple', kind: 'cathedral', surface: 'ripple', color: '#f0f6f4' },
  { id: 'clear-granite', name: 'Clear granite', kind: 'cathedral', surface: 'granite', color: '#f0f5f3' },
  { id: 'frosted', name: 'Frosted', kind: 'cathedral', surface: 'frosted', color: '#f1f4f3' },
  { id: 'clear-wispy', name: 'Clear wispy', kind: 'wispy', surface: 'smooth', color: '#eef4f2', color2: '#fbfaf6' },
  { id: 'emerald', name: 'Emerald green', kind: 'cathedral', surface: 'smooth', color: '#1f7a4c' },
  { id: 'emerald-streaky', name: 'Emerald streaky', kind: 'streaky', surface: 'smooth', color: '#0f4a2c', color2: '#3f9a63', color3: '#9cc9a4', opal: 0.15 },
  { id: 'green-ripple', name: 'Green ripple', kind: 'cathedral', surface: 'ripple', color: '#3c8a5a' },
  { id: 'moss-opal', name: 'Moss opal', kind: 'opal', surface: 'smooth', color: '#6f9c74', color2: '#a9c7a3' },
  { id: 'sea-streaky', name: 'Sea streaky', kind: 'streaky', surface: 'smooth', color: '#1d4f86', color2: '#2f8f86', color3: '#8fc7c0', opal: 0 },
  { id: 'cobalt', name: 'Cobalt blue', kind: 'cathedral', surface: 'smooth', color: '#264f9e' },
  { id: 'aqua', name: 'Aqua', kind: 'cathedral', surface: 'granite', color: '#6cc3c0' },
  { id: 'blue-baroque', name: 'Blue baroque', kind: 'baroque', surface: 'smooth', color: '#2c4f8c', color2: '#d9e4ee', opal: 0.35 },
  { id: 'amber', name: 'Amber', kind: 'cathedral', surface: 'smooth', color: '#c8861f' },
  { id: 'honey-seedy', name: 'Honey seedy', kind: 'cathedral', surface: 'seedy', color: '#d9a74a' },
  { id: 'amber-wispy', name: 'Amber wispy', kind: 'wispy', surface: 'smooth', color: '#b8741c', color2: '#f6eedc' },
  { id: 'fire-streaky', name: 'Fire streaky', kind: 'streaky', surface: 'ripple', color: '#8e1420', color2: '#d8571c', color3: '#f0b43a', opal: 0 },
  { id: 'ruby', name: 'Ruby red', kind: 'cathedral', surface: 'smooth', color: '#a3182c' },
  { id: 'violet-streaky', name: 'Violet opal streaky', kind: 'streaky', surface: 'smooth', color: '#4f3e72', color2: '#ece6f1', color3: '#8b78a8', opal: 0.85 },
  { id: 'white-opal', name: 'White opal', kind: 'opal', surface: 'smooth', color: '#f1eee6', color2: '#ffffff' },
  { id: 'smoke', name: 'Smoke grey', kind: 'cathedral', surface: 'smooth', color: '#6d6c68' },
];

export const CAME_COLORS: { id: CameColor; name: string; color: string; metalness: number; roughness: number }[] = [
  { id: 'lead', name: 'Lead grey', color: '#5f6366', metalness: 0.85, roughness: 0.5 },
  { id: 'black', name: 'Black patina', color: '#27282a', metalness: 0.65, roughness: 0.48 },
  { id: 'copper', name: 'Copper patina', color: '#b8683a', metalness: 1, roughness: 0.32 },
];

const byId = new Map(GLASS_LIBRARY.map((g) => [g.id, g]));

export function glassById(id: string | undefined): GlassMaterial {
  return byId.get(id ?? DEFAULT_GLASS) ?? byId.get(DEFAULT_GLASS)!;
}

export function paneGlass(design: GlassDesign, paneId: string): GlassMaterial {
  return glassById(design.paint?.[paneId]);
}

export interface PaneFilter {
  /** Module id or code (B1, R2 …). */
  module?: string;
  /** Row / band number (1 = bottom). */
  row?: number;
  /** Face number (1…n). */
  face?: number;
  kind?: Pane['kind'];
  /** Explicit pane ids. */
  panes?: string[];
}

export function selectPanes(solved: SolvedDesign, f: PaneFilter): Pane[] {
  const mod = f.module
    ? solved.modules.find((m) => m.node.id === f.module || m.code.toLowerCase() === f.module!.toLowerCase())
    : undefined;
  if (f.module && !mod) return [];
  return solved.panes.filter(
    (p) =>
      (!mod || p.moduleId === mod.node.id) &&
      (f.row === undefined || p.row === f.row) &&
      (f.face === undefined || p.face === f.face) &&
      (!f.kind || p.kind === f.kind) &&
      (!f.panes || f.panes.includes(p.id) || (!!p.paintId && f.panes.includes(p.paintId))),
  );
}

/** Assign a glass to every pane matching the filter. `glass` = null removes the assignment. */
export function paintPanes(design: GlassDesign, f: PaneFilter, glass: string | null): { design: GlassDesign; count: number } {
  const panes = selectPanes(solveDesign(design), f);
  const paint = { ...(design.paint ?? {}) };
  for (const p of panes) {
    const key = p.paintId ?? p.id;
    if (glass === null || glass === DEFAULT_GLASS) delete paint[key];
    else paint[key] = glass;
  }
  return { design: { ...design, paint, updatedAt: Date.now() }, count: panes.length };
}

/** Drop assignments that point at panes which no longer exist (e.g. after reducing rows). */
export function prunePaint(solved: SolvedDesign): Record<string, string> {
  const ids = new Set(solved.panes.map((p) => p.paintId ?? p.id));
  return Object.fromEntries(Object.entries(solved.design.paint ?? {}).filter(([id, g]) => ids.has(id) && byId.has(g)));
}

/** Thickness (mm) of a glass material in this design: its own setting, else the design's default. */
export function glassThickness(settings: GlassDesign['settings'], glassId: string): number {
  return settings.thicknessByGlass?.[glassId] ?? settings.glassThickness;
}
