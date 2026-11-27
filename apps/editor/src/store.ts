import { type GlassDesign, type SolvedDesign, defaultDesign, parseDesign, solveDesign } from '@glasshouse/core';

export type ChangeSource = 'user' | 'remote' | 'load';

export interface Change {
  /** The design changed (vs. only selection/hover). */
  design: boolean;
  /** A finished edit (undo step) rather than an in-progress drag. */
  commit: boolean;
  source: ChangeSource;
  /** Re-frame the camera (new document). */
  frame?: boolean;
}

type Listener = (c: Change) => void;

const STORAGE_KEY = 'glasshouse.design.v1';
const MAX_UNDO = 100;

export class Store {
  design: GlassDesign;
  solved: SolvedDesign;
  selected: string | null = null;
  hoverPane: string | null = null;
  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private lastCommitted: string;
  private listeners = new Set<Listener>();

  constructor() {
    this.design = this.restore() ?? defaultDesign();
    this.solved = solveDesign(this.design);
    this.lastCommitted = JSON.stringify({ ...this.design, updatedAt: 0 });
  }

  private restore(): GlassDesign | null {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? parseDesign(raw) : null;
    } catch {
      return null;
    }
  }

  on(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(c: Change) {
    for (const fn of this.listeners) fn(c);
  }

  /** Replace the design. `commit: false` is used while dragging; commit once at the end. */
  set(design: GlassDesign, opts: { commit?: boolean; source?: ChangeSource; frame?: boolean } = {}) {
    const commit = opts.commit ?? true;
    this.design = { ...design, updatedAt: Date.now() };
    this.solved = solveDesign(this.design);
    if (this.selected && !this.design.modules.some((m) => m.id === this.selected)) this.selected = null;
    if (commit) this.commit();
    this.emit({ design: true, commit, source: opts.source ?? 'user', frame: opts.frame });
  }

  /** Mutate a deep copy of the design. */
  update(fn: (d: GlassDesign) => void, commit = true) {
    const copy: GlassDesign = structuredClone(this.design);
    fn(copy);
    this.set(copy, { commit });
  }

  /** Record the current design as an undo step (if it changed since the last one). */
  commit() {
    const json = JSON.stringify({ ...this.design, updatedAt: 0 });
    if (json === this.lastCommitted) return;
    this.undoStack.push(this.lastCommitted);
    if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
    this.redoStack = [];
    this.lastCommitted = json;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.design));
    } catch {
      /* storage full or unavailable */
    }
  }

  /** Open a project: replaces the design and starts a fresh undo history. */
  open(design: GlassDesign) {
    this.selected = null;
    this.hoverPane = null;
    this.undoStack = [];
    this.redoStack = [];
    this.design = { ...design };
    this.solved = solveDesign(this.design);
    this.lastCommitted = JSON.stringify({ ...this.design, updatedAt: 0 });
    this.emit({ design: true, commit: true, source: 'load', frame: true });
  }

  load(design: GlassDesign, source: ChangeSource = 'load') {
    this.selected = null;
    this.set(design, { commit: true, source, frame: true });
  }

  undo() {
    const prev = this.undoStack.pop();
    if (!prev) return;
    this.redoStack.push(this.lastCommitted);
    this.restoreSnapshot(prev);
  }

  redo() {
    const next = this.redoStack.pop();
    if (!next) return;
    this.undoStack.push(this.lastCommitted);
    this.restoreSnapshot(next);
  }

  get canUndo() {
    return this.undoStack.length > 0;
  }
  get canRedo() {
    return this.redoStack.length > 0;
  }

  private restoreSnapshot(json: string) {
    this.lastCommitted = json;
    this.design = { ...parseDesign(json), updatedAt: Date.now() };
    this.solved = solveDesign(this.design);
    if (this.selected && !this.design.modules.some((m) => m.id === this.selected)) this.selected = null;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(this.design));
    this.emit({ design: true, commit: true, source: 'user' });
  }

  select(id: string | null) {
    if (id === this.selected) return;
    this.selected = id;
    this.emit({ design: false, commit: false, source: 'user' });
  }

  hover(paneId: string | null) {
    if (paneId === this.hoverPane) return;
    this.hoverPane = paneId;
    this.emit({ design: false, commit: false, source: 'user' });
  }
}
