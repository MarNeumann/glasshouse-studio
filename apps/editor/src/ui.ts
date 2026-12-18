import {
  type ModuleNode,
  type PageSize,
  type Params,
  type ParamSpec,
  type RoofStyle,
  PAGE_SIZES,
  PRESETS,
  createModule,
  designStats,
  autoPaperScale,
  exportPapercraft,
  exportPdf,
  newId,
  removeModule,
  subtreeIds,
  visibleSpecs,
  CAME_COLORS,
  GLASS_LIBRARY,
  flattenDesign,
  glassById,
  glassUsage,
  glassThickness,
} from '@glasshouse/core';
import { openDesignFile, saveDesignFile, savePdfFile } from './io.ts';
import { AMBIENCES, type AmbienceTweaks, TABLE_STYLES, envUrl } from './ambience.ts';
import { swatchUrl } from './materials.ts';
import { sfx } from './sound.ts';
import { music } from './music.ts';
import { mountReference } from './reference.ts';
import type { Store } from './store.ts';
import { type RenderMode, type Viewport, clampToBuild } from './viewport.ts';

// ------------------------------------------------------------------ icons

const svg = (body: string) =>
  `<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round">${body}</svg>`;
export const ICONS = {
  box: svg('<path d="M6 11l10-5 10 5v12l-10 5-10-5z"/><path d="M6 11l10 5 10-5M16 16v12"/>'),
  hex: svg('<path d="M9 6h14l6 10-6 10H9L3 16z"/><path d="M16 6v20" opacity=".35"/>'),
  oct: svg('<path d="M11 4h10l7 7v10l-7 7H11l-7-7V11z"/>'),
  pyramid: svg('<path d="M16 4L4 26h24z"/><path d="M16 4l3 22" opacity=".45"/>'),
  hip: svg('<path d="M10 9h12l7 15H3z"/><path d="M10 9l-3 15M22 9l3 15" opacity=".45"/>'),
  gable: svg('<path d="M4 24l6-15h12l6 15z"/><path d="M10 9L6 24" opacity=".45"/><path d="M22 9l6 15"/>'),
  dome: svg('<path d="M4 24h24"/><path d="M5 24c0-7 5-13 11-13s11 6 11 13"/><path d="M16 11v13M10 13l-2 11M22 13l2 11" opacity=".45"/>'),
  barrel: svg('<path d="M4 24V15a6 6 0 0112 0v9"/><path d="M10 9h14a6 6 0 016 6v9H16"/>'),
  lantern: svg('<path d="M9 28V17h14v11"/><path d="M7 17l9-6 9 6"/><path d="M13 11V7h6v4"/><path d="M12 7l4-4 4 4"/>'),
  open: svg('<path d="M4 9h9l3 3h12v14H4z"/>'),
  save: svg('<path d="M6 4h16l4 4v20H6z"/><path d="M10 4v7h10V4M10 28v-9h12v9"/>'),
  pdf: svg('<path d="M8 3h11l6 6v20H8z"/><path d="M19 3v6h6"/><path d="M12 17h9M12 21h9M12 25h5"/>'),
  undo: svg('<path d="M10 9L5 14l5 5"/><path d="M5 14h14a7 7 0 010 14h-4"/>'),
  redo: svg('<path d="M22 9l5 5-5 5"/><path d="M27 14H13a7 7 0 000 14h4"/>'),
  labels: svg('<path d="M5 7h22v14H14l-6 5v-5H5z"/><path d="M10 12h12M10 16h8"/>'),
  frame: svg('<path d="M4 11V4h7M21 4h7v7M28 21v7h-7M11 28H4v-7"/><circle cx="16" cy="16" r="4"/>'),
  trash: svg('<path d="M6 9h20M12 9V5h8v4M8 9l1.5 19h13L24 9"/>'),
  copy: svg('<rect x="10" y="10" width="17" height="17" rx="2"/><path d="M6 21V6a1 1 0 011-1h14"/>'),
  rotate: svg('<path d="M26 16a10 10 0 11-3-7.2"/><path d="M26 4v6h-6"/>'),
  build: svg('<path d="M5 15l11-9 11 9"/><path d="M8 13v13h16V13"/><path d="M13 26v-7h6v7"/>'),
  glass: svg('<path d="M16 4c6.6 0 12 4.6 12 10.2 0 3.5-2.8 5.3-5.6 5.3h-2.6c-1.7 0-2.6 1.5-1.8 2.9.9 1.6-.2 3.6-2 3.6C9.4 26 4 21.4 4 15S9.4 4 16 4z"/><circle cx="10" cy="14" r="1.8" fill="currentColor"/><circle cx="14" cy="9" r="1.8" fill="currentColor"/><circle cx="20" cy="9.5" r="1.8" fill="currentColor"/><circle cx="23.5" cy="14" r="1.8" fill="currentColor"/>'),
  photo: svg('<rect x="4" y="7" width="24" height="19" rx="4"/><circle cx="12" cy="14" r="2.5"/><path d="M4 23l7-6 5 4 5-5 7 6"/>'),
  paper: svg('<path d="M4 9l9-4 6 3 9-3v18l-9 4-6-3-9 4z"/><path d="M13 5v18M19 8v18" opacity=".45"/>'),
  print: svg('<path d="M9 12V5h14v7"/><rect x="4" y="12" width="24" height="10" rx="3"/><path d="M9 18h14v9H9z"/><circle cx="23" cy="15.5" r="1" fill="currentColor"/>'),
  room: svg('<path d="M4 15L16 5l12 10"/><path d="M7 13v13h18V13"/><path d="M16 23.5s-4.5-2.6-4.5-5.6a2.3 2.3 0 014.5-.9 2.3 2.3 0 014.5.9c0 3-4.5 5.6-4.5 5.6z" fill="currentColor" stroke="none"/>'),
  pencil: svg('<path d="M20 6l6 6L12 26H6v-6z"/><path d="M17 9l6 6"/>'),
  sparkle: svg('<path d="M16 3l2.6 7.4L26 13l-7.4 2.6L16 23l-2.6-7.4L6 13l7.4-2.6z" fill="currentColor" stroke="none"/><path d="M25 21l1 3 3 1-3 1-1 3-1-3-3-1 3-1z" fill="currentColor" stroke="none"/>'),
  leaf: svg('<path d="M6 26C6 13 14 6 27 5c0 13-7 21-19 21z" fill="currentColor" stroke="none"/><path d="M6 26c5-6 10-10 16-14" stroke="#fffaf0" stroke-width="1.8"/>'),
  chevron: svg('<path d="M11 13l5 5 5-5"/>'),
  music: svg('<path d="M12 23V8l14-3v15"/><circle cx="9" cy="23" r="3"/><circle cx="23" cy="20" r="3"/>'),
  sound: svg('<path d="M6 13h5l7-6v18l-7-6H6z"/><path d="M22 11c2 1.5 2 8.5 0 10M25 8c4 3 4 13 0 16"/>'),
  more: svg('<circle cx="9" cy="16" r="1.8" fill="currentColor"/><circle cx="16" cy="16" r="1.8" fill="currentColor"/><circle cx="23" cy="16" r="1.8" fill="currentColor"/>'),
  grid: svg('<rect x="5" y="5" width="9" height="9" rx="2.5"/><rect x="18" y="5" width="9" height="9" rx="2.5"/><rect x="5" y="18" width="9" height="9" rx="2.5"/><rect x="18" y="18" width="9" height="9" rx="2.5"/>'),
  plus: svg('<path d="M16 7v18M7 16h18"/>'),
  help: svg('<circle cx="16" cy="16" r="12"/><path d="M12.5 12.5a3.5 3.5 0 117 0c0 2.5-3.5 2.8-3.5 5.5"/><circle cx="16" cy="22.5" r="1" fill="currentColor"/>'),
  robot: svg('<rect x="6" y="11" width="20" height="14" rx="5"/><circle cx="12.5" cy="18" r="1.8" fill="currentColor"/><circle cx="19.5" cy="18" r="1.8" fill="currentColor"/><path d="M16 11V7M13 5h6"/>'),
};

// ------------------------------------------------------------------ dom helpers

function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, unknown> = {}, ...kids: (Node | string | null | false)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    else if (k === 'html') el.innerHTML = String(v);
    else if (k === 'class') el.className = String(v);
    else el.setAttribute(k, String(v));
  }
  for (const c of kids) if (c !== null && c !== false) el.append(c);
  return el;
}

let toastTimer = 0;
export function toast(msg: string, kind: 'info' | 'error' = 'info') {
  const el = document.getElementById('toast')!;
  el.textContent = msg;
  el.className = `toast show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (el.className = 'toast'), kind === 'error' ? 6000 : 3200);
}

// ------------------------------------------------------------------ actions

export interface PdfSettings {
  pageSize: PageSize;
  group: boolean;
  /** Build size relative to the design (0.5 = 1:2). */
  scale: number;
}

export interface PaperSettings {
  /** Paper mm per model mm, or 'auto'. */
  scale: number | 'auto';
  color: boolean;
}

export class Actions {
  pdf: PdfSettings = { pageSize: 'A4', group: true, scale: 1 };
  paper: PaperSettings = { scale: 'auto', color: true };
  constructor(private store: Store, private viewport: Viewport) {}

  private get sel(): ModuleNode | undefined {
    return this.store.design.modules.find((m) => m.id === this.store.selected);
  }

  /** Can something be stacked on this module (open top, nothing on it yet)? */
  canStack(id: string): boolean {
    return this.canStackOn(this.store.design.modules.find((m) => m.id === id));
  }

  setParams(id: string, params: Record<string, number | string | boolean>) {
    this.store.update((d) => {
      const m = d.modules.find((x) => x.id === id);
      if (m) Object.assign(m.params, params);
    });
  }

  addRoofOn(parentId: string, style: RoofStyle) {
    const extra: Record<string, number> = style === 'dome' ? { rows: 4, height: 140 } : style === 'barrel' ? { rows: 8, height: 130 } : {};
    this.add(createModule('roof', { style, ...extra }, { parent: parentId }));
  }

  addLanternOn(parentId: string) {
    const body = createModule('body', { height: 80, rows: 1, scale: 1 }, { parent: parentId, name: 'Lantern' });
    const cap = createModule('roof', { style: 'pyramid', height: 70 }, { parent: body.id, name: 'Lantern cap' });
    this.store.update((d) => d.modules.push(body, cap));
    this.store.select(body.id);
  }

  addBodyAt(shape: 'rect' | 'polygon', sides: number, pos: [number, number]) {
    const params: Params = shape === 'rect' ? { shape, width: 360, depth: 240 } : { shape, sides, diameter: 320 };
    const name = shape === 'rect' ? 'Box body' : sides === 6 ? 'Hexagon body' : sides === 8 ? 'Octagon body' : `${sides}-gon body`;
    this.add(createModule('body', { ...params, height: 220, rows: 2 }, { position: pos, name }));
  }

  addTierOn(parentId: string) {
    this.add(createModule('body', { height: 120, rows: 1 }, { parent: parentId, name: 'Tier' }));
  }

  addRoofAt(style: RoofStyle, pos: [number, number]) {
    this.add(createModule('roof', { style, shape: style === 'pyramid' || style === 'dome' ? 'polygon' : 'rect' }, { position: pos }));
  }

  /** A tool dropped from the toolbar onto the viewport. */
  dropTool(tool: { kind: 'body'; shape: 'rect' | 'polygon'; sides: number } | { kind: 'roof'; style: RoofStyle } | { kind: 'lantern' }, clientX: number, clientY: number) {
    const { moduleId, ground } = this.viewport.pickAt(clientX, clientY);
    // Dropped onto a part: stack on it, or on the highest open part of that stack.
    let target = moduleId;
    if (target && !this.canStack(target)) {
      const kids = (id: string) => this.store.design.modules.filter((m) => m.parent === id);
      let cur = target;
      for (let i = 0; i < 20; i++) {
        const k = kids(cur)[0];
        if (!k) break;
        cur = k.id;
      }
      target = this.canStack(cur) ? cur : null;
      if (!target && moduleId) {
        toast('That part has a closed top — open it first or drop next to it.');
        return;
      }
    }
    if (tool.kind === 'roof') {
      if (target) this.addRoofOn(target, tool.style);
      else if (ground) this.addRoofAt(tool.style, ground);
    } else if (tool.kind === 'lantern') {
      if (target) this.addLanternOn(target);
      else toast('Drop the lantern onto a roof with an open top.');
    } else {
      if (target) this.addTierOn(target);
      else if (ground) this.addBodyAt(tool.shape, tool.sides, ground);
    }
  }

  private canStackOn(m: ModuleNode | undefined): m is ModuleNode {
    if (!m) return false;
    const solved = this.store.solved.modules.find((s) => s.node.id === m.id);
    const hasChild = this.store.design.modules.some((x) => x.parent === m.id);
    return !!solved && !solved.topClosed && !hasChild;
  }

  /** A free spot on the ground to the right of everything. */
  private freeSpot(halfWidth: number): [number, number] {
    const { min, max } = this.store.solved.bounds;
    if (!this.store.design.modules.length) return [0, 0];
    return clampToBuild([Math.round((max[0] + 80 + halfWidth) / 10) * 10, Math.round((min[2] + max[2]) / 20) * 10]);
  }

  private add(node: ModuleNode) {
    this.store.update((d) => {
      d.modules.push(node);
    });
    this.store.select(node.id);
  }

  addBody(shape: 'rect' | 'polygon', sides = 8) {
    const sel = this.sel;
    if (this.canStackOn(sel)) {
      this.add(createModule('body', { height: 120, rows: 1 }, { parent: sel.id, name: 'Tier' }));
      toast('Stacked a tier on the selected module.');
      return;
    }
    const params: Params = shape === 'rect' ? { shape, width: 360, depth: 240 } : { shape, sides, diameter: 320 };
    const half = shape === 'rect' ? 180 : 160;
    const name = shape === 'rect' ? 'Box body' : sides === 6 ? 'Hexagon body' : sides === 8 ? 'Octagon body' : `${sides}-gon body`;
    this.add(createModule('body', { ...params, height: 220, rows: 2 }, { position: this.freeSpot(half), name }));
  }

  addRoof(style: RoofStyle) {
    const sel = this.sel;
    const extra: Record<string, number> = style === 'dome' ? { rows: 4, height: 140 } : style === 'barrel' ? { rows: 8, height: 130 } : {};
    if (this.canStackOn(sel)) {
      this.add(createModule('roof', { style, ...extra }, { parent: sel.id }));
      return;
    }
    // No open target selected: put it on the first open module that has nothing on top.
    const target = this.store.design.modules.find((m) => this.canStackOn(m));
    if (target && !sel) {
      this.add(createModule('roof', { style, ...extra }, { parent: target.id }));
      toast(`Added the roof on ${this.store.solved.modules.find((m) => m.node.id === target.id)?.code}.`);
      return;
    }
    if (sel) {
      toast('The selected module already has something on top (or is closed). Placing the roof on the ground.', 'info');
    }
    this.add(createModule('roof', { style, shape: style === 'pyramid' || style === 'dome' ? 'polygon' : 'rect', ...extra }, { position: this.freeSpot(180) }));
  }

  addLantern() {
    const base = this.sel;
    if (!this.canStackOn(base)) {
      toast('Select a module with an open top (e.g. a roof with “Top opening” > 0) to put a lantern on it.', 'info');
      return;
    }
    const body = createModule('body', { height: 80, rows: 1, scale: 1 }, { parent: base.id, name: 'Lantern' });
    const dome = createModule('roof', { style: 'pyramid', height: 70 }, { parent: body.id, name: 'Lantern cap' });
    this.store.update((d) => d.modules.push(body, dome));
    this.store.select(body.id);
  }

  deleteSelected() {
    const id = this.store.selected;
    if (!id) return;
    this.store.set(removeModule(this.store.design, id));
  }

  duplicateSelected() {
    const sel = this.sel;
    if (!sel) return;
    const ids = subtreeIds(this.store.design, sel.id);
    const map = new Map([...ids].map((i) => [i, newId()]));
    const copies = this.store.design.modules
      .filter((m) => ids.has(m.id))
      .map((m): ModuleNode => ({
        ...structuredClone(m),
        id: map.get(m.id)!,
        parent: m.id === sel.id ? undefined : map.get(m.parent!),
      }));
    // Copy of a stacked module goes to the ground next to the design.
    const root = copies[0];
    const { max } = this.store.solved.bounds;
    root.position = clampToBuild([Math.round((max[0] + 250) / 10) * 10, root.position[1]]);
    if (sel.parent) {
      // A stacked module has no footprint of its own: take it from the module it stood on.
      const anc = this.store.solved.modules.find((m) => m.node.id === sel.parent);
      if (anc?.top.rect) Object.assign(root.params, { shape: 'rect', width: Math.round(anc.top.rect.w), depth: Math.round(anc.top.rect.d) });
      else if (anc) Object.assign(root.params, { shape: 'polygon', sides: anc.top.pts.length, diameter: Math.round(2 * Math.hypot(...anc.top.pts[0])) });
    }
    this.store.update((d) => d.modules.push(...copies));
    this.store.select(root.id);
  }

  private rootId(id: string) {
    const byId = new Map(this.store.design.modules.map((m) => [m.id, m]));
    let cur = byId.get(id);
    while (cur?.parent && byId.has(cur.parent)) cur = byId.get(cur.parent);
    return cur!.id;
  }

  rotateSelected(deg: number) {
    const sel = this.sel;
    if (!sel) return;
    const root = this.rootId(sel.id);
    this.store.update((d) => {
      const m = d.modules.find((x) => x.id === root)!;
      m.rotation = (((m.rotation + deg) % 360) + 360) % 360;
    });
  }

  newFromPreset(id: string) {
    const p = PRESETS.find((x) => x.id === id);
    if (!p) return;
    this.store.load(p.make());
    toast(`${p.name} — press Undo to go back.`);
  }

  async open() {
    try {
      const d = await openDesignFile();
      if (d) {
        this.store.load(d);
        toast(`Opened “${d.name}”.`);
      }
    } catch (e) {
      toast(`Could not open: ${(e as Error).message}`, 'error');
    }
  }

  async save() {
    try {
      const where = await saveDesignFile(this.store.design);
      if (where) toast(`Saved ${where}`);
    } catch (e) {
      toast(`Could not save: ${(e as Error).message}`, 'error');
    }
  }

  /** A pretty render of the model for a cover page (optional). */
  private async coverShot(): Promise<Uint8Array | undefined> {
    try {
      const url = await this.viewport.thumbnail(null, 1600, 1000);
      return Uint8Array.from(atob(url.split(',')[1]), (c) => c.charCodeAt(0));
    } catch {
      return undefined;
    }
  }

  async exportPapercraft() {
    try {
      if (!this.store.solved.panes.length) return toast('Nothing to export yet.', 'error');
      const cover = await this.coverShot();
      const bytes = await exportPapercraft(this.store.solved, { pageSize: this.pdf.pageSize, ...this.paper, cover });
      const where = await savePdfFile(bytes, this.store.design.name, 'paper-model');
      if (where) toast(`Exported paper model → ${where}`);
    } catch (e) {
      toast(`Paper model export failed: ${(e as Error).message}`, 'error');
    }
  }

  async exportPdf() {
    try {
      if (!this.store.solved.panes.length) return toast('Nothing to export yet.', 'error');
      const cover = await this.coverShot();
      const bytes = await exportPdf(this.store.solved, { ...this.pdf, cover });
      const where = await savePdfFile(bytes, this.store.design.name, this.pdf.scale === 1 ? 'cut-sheets' : `cut-sheets-${this.pdf.scale >= 1 ? +this.pdf.scale.toFixed(2) + '-1' : '1-' + +(1 / this.pdf.scale).toFixed(2)}`);
      if (where) toast(`Exported cut sheets → ${where}`);
    } catch (e) {
      toast(`PDF export failed: ${(e as Error).message}`, 'error');
    }
  }

  undo() {
    sfx.whoosh();
    this.store.undo();
  }
  redo() {
    sfx.whoosh();
    this.store.redo();
  }
  frame() { this.viewport.frame(); }

  setMode(mode: RenderMode) {
    if (mode !== this.viewport.mode) sfx.whoosh();
    this.viewport.setMode(mode);
    document.querySelectorAll<HTMLButtonElement>('.mode-toggle button').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
  }

  setAmbience(id: string, tweaks: AmbienceTweaks = {}) {
    if (this.viewport.mode !== 'realistic') this.setMode('realistic');
    this.viewport.setAmbience(id, tweaks).then(() => this.saveAmbience());
  }
  tweakAmbience(t: AmbienceTweaks) {
    this.viewport.tweakAmbience(t);
    this.saveAmbience();
    if (!('rotation' in t || 'blur' in t || 'exposure' in t || 'warmth' in t)) this.viewport.onAmbienceChange();
  }
  private saveAmbience() {
    const a = this.viewport.ambience;
    const { id, rotation, blur, exposure, table, mat, tools, cozy, painted, warmth, toon } = a;
    localStorage.setItem('glasshouse.ambience.v2', JSON.stringify({ id, rotation, blur, exposure, table, mat, tools, cozy, painted, warmth, toon }));
  }
  toggleMode() {
    this.setMode(this.viewport.mode === 'realistic' ? 'schematic' : 'realistic');
  }
  /** Pick a glass to paint with (same glass again = stop painting). */
  setBrush(glass: string | null) {
    this.viewport.setBrush(glass === this.viewport.brush ? null : glass);
  }

  toggleLabels() {
    this.viewport.showLabels = !this.viewport.showLabels;
    this.viewport.refresh();
  }
}

// ------------------------------------------------------------------ friendly copy

const OPTION_LABELS: Record<string, string> = {
  none: 'Straight',
  rect: 'Box', polygon: 'Polygon', pyramid: 'Pyramid', hip: 'Hip', gable: 'Gable', dome: 'Dome', barrel: 'Vault',
  auto: 'Auto', x: 'Along X', z: 'Along Z', round: 'Round', pointed: 'Pointed', swag: 'Swag',
};
/** Params tucked away under "More options". */
const ADVANCED = new Set(['scale', 'taper', 'door', 'floor', 'archStyle', 'archRise', 'ridge', 'axis', 'eaveDrop']);

type Tab = 'build' | 'glass' | 'print';
const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'build', label: 'Build', icon: ICONS.build },
  { id: 'glass', label: 'Glass', icon: ICONS.glass },
  { id: 'print', label: 'Print', icon: ICONS.print },
];

let activeTab: Tab = 'build';
let moreOpen = false;
/** True while an inspector slider is mid-drag. */
let sliderActive = false;

// ------------------------------------------------------------------ popovers

let openPopover: { el: HTMLElement; anchor: HTMLElement; close: () => void } | null = null;

function togglePopover(anchor: HTMLElement, build: (pop: HTMLElement) => void, cls = ''): HTMLElement | null {
  if (openPopover?.anchor === anchor) {
    openPopover.close();
    return null;
  }
  openPopover?.close();
  sfx.bloop();
  const pop = h('div', { class: `popover ${cls}` });
  build(pop);
  document.body.append(pop);
  const r = anchor.getBoundingClientRect();
  const w = pop.offsetWidth;
  pop.style.top = `${r.bottom + 10}px`;
  pop.style.left = `${Math.max(10, Math.min(window.innerWidth - w - 10, r.left + r.width / 2 - w / 2))}px`;
  pop.style.setProperty('--arrow-x', `${r.left + r.width / 2 - parseFloat(pop.style.left)}px`);
  anchor.classList.add('open');
  const onDown = (e: PointerEvent) => {
    if (!pop.contains(e.target as Node) && !anchor.contains(e.target as Node)) close();
  };
  const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
  const close = () => {
    pop.remove();
    anchor.classList.remove('open');
    window.removeEventListener('pointerdown', onDown, true);
    window.removeEventListener('keydown', onKey);
    if (openPopover?.el === pop) openPopover = null;
  };
  window.addEventListener('pointerdown', onDown, true);
  window.addEventListener('keydown', onKey);
  openPopover = { el: pop, anchor, close };
  return pop;
}

// ------------------------------------------------------------------ layout

export function mountUI(root: HTMLElement, store: Store, viewport: Viewport, actions: Actions, viewportHost: HTMLElement, onHome: () => void) {
  root.innerHTML = '';

  // ---- left: building blocks
  type ToolSpec = Parameters<Actions['dropTool']>[0];
  const tool = (icon: string, label: string, onclick: () => void, title: string, tint: string, spec?: ToolSpec) => {
    const btn = h('button', { class: `tool ${tint}`, 'data-tool': label.toLowerCase(), title: `${title} — or drag it onto the table / a part`, html: `<i>${icon}</i><span>${label}</span>` });
    let dragged = false;
    btn.addEventListener('click', () => {
      if (!dragged) onclick();
      dragged = false;
    });
    if (spec) {
      btn.addEventListener('pointerdown', (down: PointerEvent) => {
        if (down.button !== 0) return;
        let ghost: HTMLElement | null = null;
        const move = (e: PointerEvent) => {
          if (!ghost && Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) < 6) return;
          if (!ghost) {
            ghost = h('div', { class: `drag-ghost ${tint}`, html: icon });
            document.body.append(ghost);
            dragged = true;
          }
          ghost.style.left = `${e.clientX}px`;
          ghost.style.top = `${e.clientY}px`;
        };
        const up = (e: PointerEvent) => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
          if (ghost) {
            ghost.remove();
            actions.dropTool(spec, e.clientX, e.clientY);
          }
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
      });
    }
    return btn;
  };
  const toolbar = h('aside', { class: 'toolbar' },
    h('div', { class: 'tool-group-label' }, 'Walls'),
    tool(ICONS.box, 'Box', () => actions.addBody('rect'), 'Add a box', 'sky', { kind: 'body', shape: 'rect', sides: 4 }),
    tool(ICONS.hex, 'Hexagon', () => actions.addBody('polygon', 6), 'Add a six-sided body', 'sky', { kind: 'body', shape: 'polygon', sides: 6 }),
    tool(ICONS.oct, 'Octagon', () => actions.addBody('polygon', 8), 'Add an eight-sided body', 'sky', { kind: 'body', shape: 'polygon', sides: 8 }),
    h('div', { class: 'tool-group-label' }, 'Roofs'),
    tool(ICONS.pyramid, 'Pyramid', () => actions.addRoof('pyramid'), 'Pointy pyramid roof', 'peach', { kind: 'roof', style: 'pyramid' }),
    tool(ICONS.hip, 'Hip', () => actions.addRoof('hip'), 'Hip roof (for boxes)', 'peach', { kind: 'roof', style: 'hip' }),
    tool(ICONS.gable, 'Gable', () => actions.addRoof('gable'), 'Gable roof (for boxes)', 'peach', { kind: 'roof', style: 'gable' }),
    tool(ICONS.dome, 'Dome', () => actions.addRoof('dome'), 'Round dome', 'peach', { kind: 'roof', style: 'dome' }),
    tool(ICONS.barrel, 'Vault', () => actions.addRoof('barrel'), 'Rounded vault (for boxes)', 'peach', { kind: 'roof', style: 'barrel' }),
    h('div', { class: 'tool-group-label' }, 'Extras'),
    tool(ICONS.lantern, 'Lantern', () => actions.addLantern(), 'Little tower on a roof with an opening', 'pink', { kind: 'lantern' }),
  );

  // ---- top bar
  const iconBtn = (icon: string, title: string, onclick: () => void, cls = '') => h('button', { class: `seg-btn ${cls}`, title, onclick, html: icon });
  const undoBtn = iconBtn(ICONS.undo, 'Undo (⌘Z)', () => actions.undo());
  const redoBtn = iconBtn(ICONS.redo, 'Redo (⇧⌘Z)', () => actions.redo());
  let helperOnline = false;

  const roomBtn: HTMLButtonElement = h('button', { class: 'pill room-btn', title: 'Pick a room for the pretty view', html: `${ICONS.room}Room`, onclick: () =>
    togglePopover(roomBtn, (pop) => renderRoomMenu(pop, viewport, actions), 'rooms') });

  const modeToggle = h('div', { class: 'mode-toggle', title: 'Pretty or sketch view (V)' },
    h('button', { 'data-mode': 'realistic', class: viewport.mode === 'realistic' ? 'on' : '', onclick: () => actions.setMode('realistic'), html: `${ICONS.sparkle}Pretty` }),
    h('button', { 'data-mode': 'schematic', class: viewport.mode === 'schematic' ? 'on' : '', onclick: () => actions.setMode('schematic'), html: `${ICONS.pencil}Sketch` }),
  );

  /** Everything you need only now and then lives in the ⋯ menu. */
  const moreBtn: HTMLButtonElement = h('button', { class: 'pill more-btn', title: 'More', html: ICONS.more, onclick: () =>
    togglePopover(moreBtn, (pop) => {
      const item = (icon: string, label: string, keys: string, fn: () => void) =>
        h('button', { class: 'menu-item', onclick: () => { openPopover?.close(); fn(); } },
          h('span', { html: icon }), h('b', {}, label), keys ? h('kbd', {}, keys) : null);
      /** On/off entries show a little switch instead of a highlight (and keep the menu open). */
      const toggle = (icon: string, label: string, keys: string, on: () => boolean, fn: () => void) => {
        const sw = h('i', { class: `mini-switch ${on() ? 'on' : ''}` });
        return h('button', { class: 'menu-item', onclick: () => { fn(); setTimeout(() => sw.classList.toggle('on', on()), 60); } },
          h('span', { html: icon }), h('b', {}, label), h('span', { class: 'menu-right' }, keys ? h('kbd', {}, keys) : null, sw));
      };
      pop.append(
        item(ICONS.open, 'Open file…', '⌘O', () => actions.open()),
        item(ICONS.save, 'Save to file…', '⌘S', () => actions.save()),
        item(ICONS.print, 'Print cut sheets…', '⌘E', () => actions.exportPdf()),
        item(ICONS.paper, 'Paper model…', '⇧⌘E', () => actions.exportPapercraft()),
        h('div', { class: 'menu-sep' }),
        toggle(ICONS.labels, 'Piece names', 'L', () => viewport.showLabels, () => actions.toggleLabels()),
        item(ICONS.frame, 'Show everything', 'F', () => actions.frame()),
        item(ICONS.sparkle, 'Replay tour', '', () => window.dispatchEvent(new Event('glasshouse:tour'))),
        toggle(ICONS.sound, 'Sounds', '', () => !sfx.muted, () => sfx.setMuted(!sfx.muted)),
        toggle(ICONS.music, 'Music', '', () => music.playing || music.starting, () => music.toggle()),
        h('div', { class: 'menu-sep' }),
        h('div', { class: `menu-note ${helperOnline ? 'on' : ''}`, html: `${ICONS.robot}<span>${helperOnline ? 'Claude helper is connected' : 'Claude helper not connected'}</span>` }),
      );
    }, 'menu') });

  const nameInput = h('input', { class: 'name-tag', value: store.design.name, title: 'Rename', spellcheck: 'false', onchange: (e: Event) => {
    const v = (e.target as HTMLInputElement).value.trim() || 'My glasshouse';
    store.update((d) => { d.name = v; });
  } });
  const topbar = h('header', { class: 'topbar' },
    h('button', { class: 'brand', title: 'All projects', onclick: () => onHome(), html: `<i>${ICONS.leaf}</i>` }),
    h('nav', { class: 'crumbs' },
      h('button', { class: 'crumb', onclick: () => { openPopover?.close(); onHome(); } }, 'Projects'),
      h('span', { class: 'crumb-sep', html: ICONS.chevron }),
      nameInput),
    h('div', { class: 'spacer' }),
    h('div', { class: 'seg' }, undoBtn, redoBtn),
    modeToggle,
    roomBtn,
    moreBtn,
  );

  // ---- right: tabs
  const tabBar = h('nav', { class: 'tabs' });
  const pages: Record<Tab, HTMLElement> = {
    build: h('div', { class: 'page' }),
    glass: h('div', { class: 'page' }),
    print: h('div', { class: 'page' }),
  };
  const pageHost = h('div', { class: 'pages' }, ...Object.values(pages));
  const inspector = h('aside', { class: 'inspector' }, tabBar, pageHost);

  const setTab = (t: Tab) => {
    if (t !== 'glass' && viewport.brush !== null) viewport.setBrush(null);
    activeTab = t;
    renderTabs();
    refresh();
  };
  const renderTabs = () => {
    tabBar.innerHTML = '';
    for (const t of TABS) {
      tabBar.append(h('button', { class: `tab ${activeTab === t.id ? 'on' : ''}`, 'data-tab': t.id, onclick: () => setTab(t.id), html: `${t.icon}<span>${t.label}</span>` }));
    }
    for (const [id, el] of Object.entries(pages)) el.classList.toggle('show', id === activeTab);
  };

  // ---- bottom
  const status = h('footer', { class: 'status' });
  const hoverInfo = h('span', { class: 'hover-info' });
  const stats = h('span', { class: 'stats' });
  status.append(hoverInfo, stats);
  viewport.onHoverInfo = (t) => (hoverInfo.textContent = t);

  const hint = h('div', { class: 'viewport-hint' }, 'Drag a part to move it · orange dots change its size · scroll to zoom');

  root.append(topbar, toolbar, viewportHost, inspector, status, h('div', { id: 'toast', class: 'toast' }));
  viewportHost.append(hint);

  const refresh = (inspectorToo = true) => {
    if (document.activeElement !== nameInput) nameInput.value = store.design.name;
    undoBtn.disabled = !store.canUndo;
    redoBtn.disabled = !store.canRedo;
    const st = designStats(store.solved);
    stats.textContent = store.solved.panes.length
      ? `${(st.size.w / 10).toFixed(0)} × ${(st.size.d / 10).toFixed(0)} × ${(st.size.h / 10).toFixed(0)} cm · ${st.panes} glass pieces`
      : 'Pick a shape on the left to start building';
    if (!inspectorToo) return;
    const page = pages[activeTab];
    const scroll = pageHost.scrollTop;
    const focusKey = (document.activeElement as HTMLElement | null)?.dataset?.key;
    if (activeTab === 'build') renderBuild(page, store, actions);
    else if (activeTab === 'glass') renderGlass(page, store, actions, viewport);
    else if (activeTab === 'print') renderPrint(page, store, actions);
    pageHost.scrollTop = scroll;
    if (focusKey) page.querySelector<HTMLElement>(`[data-key="${focusKey}"]`)?.focus();
  };

  viewport.onBrushChange = () => refresh();
  mountReference(store, viewportHost);
  let lastSelected: string | null = store.selected;
  store.on((c) => {
    if (!c.design && store.selected === lastSelected) return;
    if (store.selected !== lastSelected && store.selected && activeTab !== 'build' && viewport.brush === null) {
      activeTab = 'build';
      renderTabs();
    }
    lastSelected = store.selected;
    refresh(!(c.design && !c.commit && sliderActive));
  });
  renderTabs();
  refresh();

  return {
    setAgentStatus(connected: boolean) {
      helperOnline = connected;
    },
  };
}

// ------------------------------------------------------------------ rooms menu

function renderRoomMenu(pop: HTMLElement, viewport: Viewport, actions: Actions) {
  const render = () => {
    const a = viewport.ambience;
    const base = AMBIENCES.find((x) => x.id === a.id) ?? AMBIENCES[0];
    const wasOpen = pop.querySelector('details')?.open ?? false;
    pop.innerHTML = '';
    const slider = (label: string, key: 'rotation' | 'blur' | 'exposure' | 'warmth', min: number, max: number, step: number) => {
      const input = h('input', { type: 'range', min, max, step, value: String(a[key]) });
      input.addEventListener('input', () => actions.tweakAmbience({ [key]: Number(input.value) }));
      return h('label', { class: 'amb-slider' }, h('span', {}, label), input);
    };
    const toggle = (label: string, key: 'mat' | 'tools' | 'cozy' | 'painted' | 'toon') =>
      h('label', { class: 'toggle' },
        h('input', { type: 'checkbox', class: 'switch', checked: a[key] ? 'checked' : false, onchange: (e: Event) => actions.tweakAmbience({ [key]: (e.target as HTMLInputElement).checked }) }),
        h('span', {}, label));
    pop.append(
      h('div', { class: 'pop-title' }, 'Where should it stand?'),
      h('div', { class: 'rooms-grid' }, ...AMBIENCES.map((x) =>
        h('button', {
          class: `room-card ${x.id === a.id ? 'on' : ''} ${x.id === a.id && viewport.ambienceLoading ? 'loading' : ''}`,
          style: x.hdr ? `background-image:url(${envUrl(`${x.hdr}_thumb.jpg`)})` : '',
          onclick: () => actions.setAmbience(x.id),
        }, h('span', {}, x.name)))),
      h('div', { class: 'pop-section' }, 'Table'),
      h('div', { class: 'chips' }, ...TABLE_STYLES.map((t) =>
        h('button', { class: `chip ${a.table === t.id ? 'on' : ''}`, onclick: () => actions.tweakAmbience({ table: t.id }) }, t.name))),
      h('div', { class: 'toggles' },
        toggle('Cutting mat', 'mat'),
        toggle('Glass tools', 'tools'),
        toggle('Tea & plant', 'cozy'),
        toggle('Cartoon look', 'toon')),
      h('details', { class: 'advanced', open: wasOpen ? 'open' : false },
        h('summary', { html: `${ICONS.chevron}Advanced` }),
        slider('Turn room', 'rotation', 0, 360, 1),
        a.hdr ? slider('Soft background', 'blur', 0, 0.3, 0.005) : null,
        slider('Light', 'exposure', 0.4, 2.5, 0.01),
        slider('Warmth', 'warmth', 0, 1, 0.01),
        a.hdr ? h('div', { class: 'toggles' }, toggle('Painted background', 'painted')) : null,
        h('button', { class: 'pill small', onclick: () => {
          const { rotation, blur, exposure, table, mat, tools, cozy, painted, warmth, toon } = base;
          actions.setAmbience(base.id, { rotation, blur, exposure, table, mat, tools, cozy, painted, warmth, toon });
        } }, 'Reset this room'),
      ),
    );
  };
  viewport.onAmbienceChange = () => pop.isConnected && render();
  render();
}

// ------------------------------------------------------------------ fields

function field(spec: ParamSpec, value: unknown, onInput: (v: number | string | boolean, commit: boolean) => void): HTMLElement {
  const label = h('label', { title: spec.help }, spec.label);
  if (spec.kind === 'enum') {
    return h('div', { class: 'field' }, label,
      h('div', { class: 'chips' }, ...spec.options.map((o) =>
        h('button', { class: `chip ${o === value ? 'on' : ''}`, 'data-key': `${spec.key}:${o}`, onclick: () => onInput(o, true) }, OPTION_LABELS[o] ?? o))));
  }
  if (spec.kind === 'bool') {
    const cb = h('input', { type: 'checkbox', class: 'switch', 'data-key': spec.key, checked: value ? 'checked' : false, onchange: (e: Event) => onInput((e.target as HTMLInputElement).checked, true) });
    return h('div', { class: 'field row' }, label, cb);
  }
  const range = h('input', { type: 'range', min: spec.min, max: spec.max, step: spec.step, value: String(value) });
  const num = h('input', { type: 'number', class: 'value', min: spec.min, max: spec.max, step: spec.step, value: String(value), 'data-key': spec.key });
  range.addEventListener('input', () => { sliderActive = true; num.value = range.value; onInput(Number(range.value), false); });
  range.addEventListener('change', () => { sliderActive = false; onInput(Number(range.value), true); });
  num.addEventListener('change', () => { if (num.value !== '') onInput(Number(num.value), true); });
  return h('div', { class: 'field' },
    h('div', { class: 'field-head' }, label, h('span', { class: 'value-wrap' }, num, spec.unit ? h('small', {}, spec.unit) : '')),
    range);
}

// ------------------------------------------------------------------ build tab

function renderBuild(page: HTMLElement, store: Store, actions: Actions) {
  page.innerHTML = '';
  const { design, solved } = store;
  const codes = new Map(solved.modules.map((m) => [m.node.id, m.code]));
  const kids = (parent: string | undefined) => design.modules.filter((m) => (m.parent ?? undefined) === parent);
  const parts = h('div', { class: 'parts' });
  const walk = (parent: string | undefined, depth: number) => {
    for (const m of kids(parent)) {
      parts.append(h('button', {
        class: `part ${m.type} ${m.id === store.selected ? 'on' : ''}`,
        style: `margin-left:${depth * 16}px`,
        onclick: () => store.select(m.id === store.selected ? null : m.id),
      },
        h('i', {}, codes.get(m.id) ?? '?'),
        h('span', {}, m.name),
        h('small', {}, m.type === 'roof' ? OPTION_LABELS[String(m.params.style)] ?? '' : m.parent ? 'tier' : m.params.shape === 'rect' ? 'box' : `${m.params.sides} sides`)));
      walk(m.id, depth + 1);
    }
  };
  walk(undefined, 0);
  page.append(h('section', { class: 'card' },
    h('h3', {}, 'Your glasshouse'),
    design.modules.length ? parts : h('p', { class: 'muted' }, 'Nothing here yet — pick a shape on the left!')));

  const sel = design.modules.find((m) => m.id === store.selected);
  if (sel) page.append(renderPart(store, actions, sel));
  else {
    page.append(h('section', { class: 'card tip' },
      h('div', { class: 'tip-face', html: ICONS.leaf }),
      h('div', {},
        h('b', {}, 'Select a part to change it'),
        h('p', {}, 'Add walls and roofs from the left, paint them in Glass, and print the pieces when you’re happy.'))));
  }

  if (solved.warnings.length) {
    page.append(h('section', { class: 'card note' }, h('b', {}, 'Psst!'), ...solved.warnings.map((w) => h('p', {}, w))));
  }
}

function renderPart(store: Store, actions: Actions, m: ModuleNode): HTMLElement {
  const sm = store.solved.modules.find((x) => x.node.id === m.id);
  const parentCode = m.parent ? store.solved.modules.find((x) => x.node.id === m.parent)?.code : undefined;
  const set = (key: string, v: number | string | boolean, commit: boolean) =>
    store.update((d) => {
      const t = d.modules.find((x) => x.id === m.id);
      if (t) t.params[key] = v;
    }, commit);
  const specs = visibleSpecs(m);
  const card = h('section', { class: `card part-card ${m.type}` },
    h('div', { class: 'part-head' },
      h('i', {}, sm?.code ?? ''),
      h('input', { class: 'part-name', value: m.name, 'data-key': '__name', spellcheck: 'false', onchange: (e: Event) => {
        const v = (e.target as HTMLInputElement).value;
        store.update((d) => { const t = d.modules.find((x) => x.id === m.id); if (t) t.name = v || t.name; });
      } }),
    ),
    h('p', { class: 'muted' }, m.type === 'roof' ? 'A roof' : 'Walls', parentCode ? ` sitting on ${parentCode}` : ' standing on the table', sm ? ` · ${sm.panes.length} glass pieces` : ''),
  );
  for (const spec of specs.filter((s) => !ADVANCED.has(s.key))) card.append(field(spec, m.params[spec.key], (v, c) => set(spec.key, v, c)));

  const more = h('details', { class: 'advanced', open: moreOpen ? 'open' : false }, h('summary', { html: `${ICONS.chevron}More options` }));
  more.addEventListener('toggle', () => (moreOpen = more.open));
  for (const spec of specs.filter((s) => ADVANCED.has(s.key))) more.append(field(spec, m.params[spec.key], (v, c) => set(spec.key, v, c)));
  if (!m.parent) {
    const pos = (axis: 0 | 1, label: string) =>
      h('div', { class: 'field row' }, h('label', {}, label), h('span', { class: 'value-wrap' },
        h('input', { type: 'number', class: 'value', step: 10, value: String(m.position[axis]), 'data-key': `__pos${axis}`, onchange: (e: Event) => {
          const v = Number((e.target as HTMLInputElement).value);
          store.update((d) => { const t = d.modules.find((x) => x.id === m.id); if (t) t.position[axis] = v; });
        } }), h('small', {}, 'mm')));
    more.append(pos(0, 'Left / right'), pos(1, 'Front / back'),
      field({ key: '__rot', kind: 'number', label: 'Turn', min: 0, max: 359, step: 1, default: 0, unit: '°', help: 'Turn it around' }, m.rotation, (v, c) =>
        store.update((d) => { const t = d.modules.find((x) => x.id === m.id); if (t) t.rotation = Number(v); }, c)));
  }
  card.append(more);
  card.append(h('div', { class: 'part-actions' },
    h('button', { class: 'pill', onclick: () => actions.duplicateSelected(), html: `${ICONS.copy}Copy` }),
    !m.parent ? h('button', { class: 'pill', onclick: () => actions.rotateSelected(45), html: `${ICONS.rotate}Turn` }) : null,
    h('button', { class: 'pill danger', onclick: () => actions.deleteSelected(), html: `${ICONS.trash}Remove` }),
  ));
  return card;
}

// ------------------------------------------------------------------ glass tab

function renderGlass(page: HTMLElement, store: Store, actions: Actions, viewport: Viewport) {
  page.innerHTML = '';
  const brush = viewport.brush;
  page.append(h('section', { class: 'card' },
    h('h3', {}, 'Pick a glass'),
    h('div', { class: 'swatches' }, ...GLASS_LIBRARY.map((g) =>
      h('button', {
        class: `swatch ${brush === g.id ? 'on' : ''}`,
        title: g.name,
        style: `background-image:url(${swatchUrl(g)})`,
        onclick: () => actions.setBrush(g.id),
      }))),
    brush !== null
      ? h('div', { class: 'bubble-note' },
          h('b', {}, glassById(brush).name),
          h('p', {}, 'Click glass pieces to paint them. Hold ⇧ for a whole row, ⌥ for the whole part.'),
          h('button', { class: 'pill small', onclick: () => actions.setBrush(null) }, 'Done painting'))
      : h('p', { class: 'muted' }, 'Choose a glass, then click on your glasshouse to paint it.'),
  ));

  const came = store.design.settings.cameColor;
  page.append(h('section', { class: 'card' },
    h('h3', {}, 'Lead lines'),
    h('div', { class: 'came-chips' }, ...CAME_COLORS.map((c) =>
      h('button', { class: `came ${c.id === came ? 'on' : ''}`, onclick: () => store.update((d) => { d.settings.cameColor = c.id; }) },
        h('i', { style: `background:${c.color}` }), h('span', {}, c.name.split(' ')[0])))),
    field({ key: 'cameWidth', kind: 'number', label: 'Thickness', unit: 'mm', min: 1, max: 12, step: 0.5, default: 4,
      help: 'How wide the lead lines look in the pretty view.' },
      store.design.settings.cameWidth, (v, c) => store.update((d) => { d.settings.cameWidth = Number(v); }, c)),
  ));

  const usage = glassUsage(flattenDesign(store.solved));
  if (usage.length) {
    page.append(h('section', { class: 'card' },
      h('h3', {}, 'Glass you need'),
      h('div', { class: 'usage' }, ...usage.map((u) =>
        h('div', {}, h('i', { style: `background-image:url(${swatchUrl(glassById(u.glass))})` }), h('span', {}, u.name),
          h('b', {}, `${(u.area * 1e4).toFixed(0)} cm²`), h('small', {}, `${u.pieces}×`))))));
  }
}

// ------------------------------------------------------------------ print tab

/** One thickness per glass type used in the design (blank = the standard thickness). */
function thicknessList(store: Store): HTMLElement {
  const s = store.design.settings;
  const usage = glassUsage(flattenDesign(store.solved));
  if (usage.length < 1) return h('div', {});
  const set = (id: string, v: number) => store.update((d) => {
    const map = { ...(d.settings.thicknessByGlass ?? {}) };
    if (!Number.isFinite(v) || v <= 0 || v === d.settings.glassThickness) delete map[id];
    else map[id] = Math.min(20, v);
    d.settings.thicknessByGlass = Object.keys(map).length ? map : undefined;
  }, true);
  return h('div', { class: 'field' },
    h('label', { title: 'Opal, streaky or antique sheets are often thicker than clear glass' }, 'Thickness per glass'),
    h('div', { class: 'usage thickness' }, ...usage.map((u) => {
      const own = s.thicknessByGlass?.[u.glass];
      const num = h('input', { type: 'number', class: 'value', min: 1, max: 20, step: 0.5, value: String(glassThickness(s, u.glass)), 'data-key': `thickness:${u.glass}` }) as HTMLInputElement;
      num.addEventListener('change', () => set(u.glass, num.value === '' ? NaN : Number(num.value)));
      return h('div', { class: own !== undefined ? 'own' : '' },
        h('i', { style: `background-image:url(${swatchUrl(glassById(u.glass))})` }), h('span', {}, u.name),
        h('span', { class: 'value-wrap' }, num, h('small', {}, 'mm')));
    })));
}

function renderPrint(page: HTMLElement, store: Store, actions: Actions) {
  page.innerHTML = '';
  const s = store.design.settings;
  const ratio = (v: number) => (v >= 1 ? `${+v.toFixed(2)}:1` : `1:${+(1 / v).toFixed(2)}`);
  const st = designStats(store.solved, actions.pdf.scale);
  const tile = (value: string, label: string, tint: string) => h('div', { class: `stat ${tint}` }, h('b', {}, value), h('span', {}, label));
  page.append(h('section', { class: 'card' },
    h('h3', {}, 'Your pieces'),
    h('div', { class: 'stats-grid' },
      tile(`${(st.size.w / 10).toFixed(0)}×${(st.size.d / 10).toFixed(0)}×${(st.size.h / 10).toFixed(0)}`, 'cm big', 'sky'),
      tile(String(st.panes), 'glass pieces', 'mint'),
      tile(String(st.uniquePieces), 'different shapes', 'peach'),
      tile(`${(st.jointLength).toFixed(1)} m`, 'of lead line', 'pink'),
    ),
    h('button', { class: 'big-print', onclick: () => actions.exportPdf(), html: `${ICONS.print}Print cut sheets` }),
    h('p', { class: 'muted center' }, actions.pdf.scale === 1
      ? 'Every piece in real size, with a little ruler to check your printer.'
      : `A ${ratio(actions.pdf.scale)} version of your design — joints and glass stay real millimetres.`),
  ));

  const setSetting = (key: 'jointWidth' | 'glassThickness', v: number, commit: boolean) =>
    store.update((d) => { d.settings[key] = v; }, commit);
  page.append(h('section', { class: 'card' },
    h('h3', {}, 'Cutting'),
    field({ key: 'jointWidth', kind: 'number', label: 'Gap between pieces', unit: 'mm', min: 0, max: 6, step: 0.1, default: 1.2,
      help: 'Room for copper foil + solder (≈1–1.5 mm) or lead came (≈1.5–2 mm). Cut lines are moved in by half.' }, s.jointWidth, (v, c) => setSetting('jointWidth', Number(v), c)),
    field({ key: 'glassThickness', kind: 'number', label: 'Glass thickness', unit: 'mm', min: 1, max: 10, step: 0.5, default: 3,
      help: 'Standard thickness, printed on the sheets. Glass types can differ below.' }, s.glassThickness, (v, c) => setSetting('glassThickness', Number(v), c)),
    thicknessList(store),
    h('div', { class: 'field' }, h('label', { title: 'Build a smaller (or bigger) version: the pieces shrink, joints and glass stay real millimetres' }, 'Scale'),
      h('div', { class: 'chips' }, ...[1, 2 / 3, 0.5, 1 / 3, 0.25].map((v) =>
        h('button', { class: `chip ${Math.abs(v - actions.pdf.scale) < 1e-9 ? 'on' : ''}`, onclick: () => { actions.pdf.scale = v; renderPrint(page, store, actions); } }, ratio(v))))),
    h('div', { class: 'field' }, h('label', {}, 'Paper'),
      h('div', { class: 'chips' }, ...(Object.keys(PAGE_SIZES) as PageSize[]).map((k) =>
        h('button', { class: `chip ${k === actions.pdf.pageSize ? 'on' : ''}`, onclick: () => { actions.pdf.pageSize = k; renderPrint(page, store, actions); } }, k)))),
    h('div', { class: 'field row' }, h('label', { title: 'Draw each shape once and write how many you need' }, 'Group same pieces'),
      h('input', { type: 'checkbox', class: 'switch', checked: actions.pdf.group ? 'checked' : false, onchange: (e: Event) => (actions.pdf.group = (e.target as HTMLInputElement).checked) })),
  ));

  // Paper model: the same house unfolded into nets with numbered glue tabs.
  const auto = autoPaperScale(store.solved, actions.pdf.pageSize);
  const scales: (number | 'auto')[] = ['auto', 1, 0.5, 1 / 3, 0.25, 0.2];
  const ps = actions.paper;
  page.append(h('section', { class: 'card' },
    h('h3', {}, 'Paper model'),
    h('p', { class: 'muted' }, 'Try your design in paper first: every pane unfolded into parts with fold lines and numbered glue tabs.'),
    h('div', { class: 'field' }, h('label', {}, 'Scale'),
      h('div', { class: 'chips' }, ...scales.map((v) =>
        h('button', { class: `chip ${v === ps.scale ? 'on' : ''}`, onclick: () => { ps.scale = v; renderPrint(page, store, actions); } },
          v === 'auto' ? `Auto (${ratio(auto)})` : ratio(v))))),
    h('div', { class: 'field row' }, h('label', { title: 'Print the glass colours and lead lines, or plain outlines to colour in yourself' }, 'Glass colours'),
      h('input', { type: 'checkbox', class: 'switch', checked: ps.color ? 'checked' : false, onchange: (e: Event) => (ps.color = (e.target as HTMLInputElement).checked) })),
    h('button', { class: 'big-print paper', onclick: () => actions.exportPapercraft(), html: `${ICONS.paper}Print paper model` }),
  ));
}
