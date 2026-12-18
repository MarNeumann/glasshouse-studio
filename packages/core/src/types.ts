import type { Vec2, Vec3 } from './math.ts';

export type ModuleType = 'body' | 'roof';

export type ParamValue = number | string | boolean;
export type Params = Record<string, ParamValue>;

export interface ModuleNode {
  id: string;
  type: ModuleType;
  name: string;
  /** Stack on top of this module's top opening. Root modules have no parent. */
  parent?: string;
  /** Root modules only: footprint centre on the ground plane, mm (x, z). */
  position: Vec2;
  /** Root modules only: rotation about the vertical axis, degrees. */
  rotation: number;
  params: Params;
}

export interface DesignSettings {
  /** Gap between neighbouring glass pieces taken up by foil+solder or the came heart (mm). Cut lines are inset by half of this. */
  jointWidth: number;
  /** Glass thickness in mm (shown on cut sheets; also used by the realistic renderer). */
  glassThickness: number;
  /** Per glass material (glass id → mm) where it differs from `glassThickness`, e.g. a thicker opal or streaky sheet. */
  thicknessByGlass?: Record<string, number>;
  /** Finish of the lead came / solder seams in the realistic view. */
  cameColor: CameColor;
  /** Visible width of the came / solder bead in mm (realistic view only). */
  cameWidth: number;
}

export type CameColor = 'lead' | 'black' | 'copper';

export interface GlassDesign {
  format: 'glasshouse';
  version: 1;
  name: string;
  units: 'mm';
  settings: DesignSettings;
  modules: ModuleNode[];
  /** Glass assignment: pane id → glass material id (see GLASS_LIBRARY). Unpainted panes use clear glass. */
  paint?: Record<string, string>;
  /** Reference photo the design is modelled after (shown in the editor, read by the MCP agent). */
  reference?: ReferenceImage;
  /** ms epoch of last modification (used for sync conflict resolution). */
  updatedAt: number;
}

/** wall/door: vertical-ish body panes; roof; eave: flared skirt; deck: flat ledge between a module and a smaller one on top; cap: flat lid; floor: glass bottom. */
export type PaneKind = 'wall' | 'door' | 'roof' | 'eave' | 'deck' | 'cap' | 'floor';

export interface Pane {
  /** Human-readable, stable label, e.g. "B1-3.2" (module code, face, row[, column]). */
  id: string;
  moduleId: string;
  kind: PaneKind;
  /** Vertices in world space (mm, Y up), counter-clockwise seen from outside. */
  pts: Vec3[];
  normal: Vec3;
  /** Grid position within the module (1-based), when the pane comes from a face grid. */
  face?: number;
  row?: number;
  col?: number;
  /** When a pane was split by a join, the original pane id (glass assignments are stored under it). */
  paintId?: string;
}

/** A horizontal ring of the structure in module-local coordinates. */
export interface Footprint {
  /** Local 2D outline (x, z) around the module origin. CCW seen from above. */
  pts: Vec2[];
  /** World height of the ring. */
  y: number;
  /** World origin (x, z) and rotation (deg) of the module frame. */
  origin: Vec2;
  rotation: number;
  /** Set when the outline is an axis-aligned rectangle (enables gable/hip/barrel). */
  rect?: { w: number; d: number };
}

export interface Handle {
  moduleId: string;
  param: string;
  label: string;
  /** World position of the grip. */
  pos: Vec3;
  /** World unit direction to drag along. */
  dir: Vec3;
  /** Param change per mm of drag along dir. */
  factor: number;
  /** size = dimensions, count = rows/columns (whole numbers), shape = bands, arches, taper, openings. */
  kind?: 'size' | 'count' | 'shape';
}

export interface SolvedModule {
  node: ModuleNode;
  /** Short code used in pane labels, e.g. B1, R2. */
  code: string;
  base: Footprint;
  top: Footprint;
  /** True when the top ring has (near) zero area: nothing can sit on it. */
  topClosed: boolean;
  panes: Pane[];
  handles: Handle[];
  warnings: string[];
}

export interface SolvedDesign {
  design: GlassDesign;
  modules: SolvedModule[];
  panes: Pane[];
  /** Unique edges (for rendering came / foil lines). */
  edges: [Vec3, Vec3][];
  /**
   * Per edge: the outward normal of a roof pane that runs on over it (continuous eaves over wall tops), else null.
   * Renderers sink the came under that glass instead of letting it poke through.
   */
  edgeSink: (Vec3 | null)[];
  bounds: { min: Vec3; max: Vec3 };
  warnings: string[];
}

export interface ReferenceImage {
  /** data: URL (JPEG/PNG), downscaled by the editor to keep files small. */
  dataUrl: string;
  name?: string;
  /** Free-text notes for the agent (e.g. "about 40 cm wide"). */
  notes?: string;
}
