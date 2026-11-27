/**
 * Project picker: a separate screen with rows — "your projects" (new + most recently edited) and example
 * projects rebuilt from reference photos. Also owns the session: which project is open, autosave, thumbnails.
 */
import { EXAMPLES, type Example, createDesign } from '@glasshouse/core';
import { designFromExample } from './defaults.ts';
import { type Project, deleteProject, getProject, listProjects, newProjectId, putProject, timeAgo } from './projects.ts';
import type { Store } from './store.ts';
import type { Viewport } from './viewport.ts';

const svg = (body: string) =>
  `<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round">${body}</svg>`;
const PLUS = svg('<path d="M16 8v16M8 16h16"/>');
const LEAF = `<svg viewBox="0 0 32 32"><path d="M6 26C6 13 14 6 27 5c0 13-7 21-19 21z" fill="currentColor"/><path d="M6 26c5-6 10-10 16-14" stroke="#fffdf8" stroke-width="1.8" fill="none"/></svg>`;
const TRASH = svg('<path d="M7 10h18M13 10V7h6v3M9 10l1.4 16h11.2L23 10"/>');

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
}

/** Stable fingerprint of an example's geometry (ids are random per make()). */
function exampleKey(ex: Example): string {
  const d = ex.make();
  const idx = new Map(d.modules.map((m, i) => [m.id, i]));
  const json = JSON.stringify([d.modules.map((m) => [m.type, m.params, m.parent ? idx.get(m.parent) : -1, m.position, m.rotation]), Object.values(d.paint ?? {}).sort(), d.settings]);
  let h = 5381;
  for (let i = 0; i < json.length; i++) h = ((h * 33) ^ json.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

export class Home {
  private root = el('div', 'home');
  private projectsRow = el('div', 'home-row');
  private examplesRow = el('div', 'home-row');
  current: Project | null = null;
  private saveTimer = 0;
  private thumbTimer = 0;
  private thumbQueue: (() => Promise<void>)[] = [];
  private thumbBusy = false;

  constructor(private store: Store, private viewport: Viewport, host: HTMLElement) {
    const header = el('header', 'home-head', `<i class="home-logo">${LEAF}</i><div><b>Glasshouse Studio</b><span>Design stained-glass terrariums and print every piece.</span></div>`);
    const mine = el('section', 'home-section');
    mine.append(el('h2', '', 'Your projects'), this.projectsRow);
    const ex = el('section', 'home-section');
    ex.append(
      el('h2', '', 'Start from an example'),
      el('p', 'home-sub', 'Each one is rebuilt from a real terrarium photo — the photo comes along as your reference.'),
      this.examplesRow,
    );
    this.root.append(header, mine, ex);
    host.append(this.root);

    // Autosave the open project; refresh its thumbnail a little later.
    store.on((c) => {
      if (!c.design || !c.commit || c.source === 'load' || !this.current) return;
      clearTimeout(this.saveTimer);
      this.saveTimer = window.setTimeout(() => this.save(), 500);
      clearTimeout(this.thumbTimer);
      this.thumbTimer = window.setTimeout(() => this.captureThumb(), 2500);
    });
  }

  get visible() {
    return this.root.classList.contains('show');
  }

  private async save() {
    if (!this.current) return;
    const d = this.store.design;
    this.current = { ...this.current, design: d, name: d.name, updatedAt: Date.now() };
    await putProject(this.current);
    localStorage.setItem('glasshouse.currentProject', this.current.id);
  }

  private async captureThumb() {
    if (!this.current || this.visible) return;
    const thumb = await this.viewport.thumbnail(null);
    if (!this.current) return;
    this.current = { ...this.current, thumb };
    await putProject(this.current);
  }

  async show() {
    if (this.current) {
      clearTimeout(this.saveTimer);
      await this.save();
      await this.captureThumb();
    }
    this.viewport.paused = true;
    this.root.classList.add('show');
    await this.render();
  }

  hide() {
    this.root.classList.remove('show');
    this.viewport.paused = false;
  }

  async open(p: Project) {
    this.current = p;
    localStorage.setItem('glasshouse.currentProject', p.id);
    this.store.open(p.design);
    this.hide();
  }

  async newBlank() {
    const design = createDesign('My glasshouse');
    const p: Project = { id: newProjectId(), name: design.name, design, createdAt: Date.now(), updatedAt: Date.now() };
    await putProject(p);
    await this.open(p);
  }

  async newFromExample(ex: Example) {
    const design = await designFromExample(ex);
    const p: Project = { id: newProjectId(), name: design.name, design, example: ex.id, createdAt: Date.now(), updatedAt: Date.now() };
    await putProject(p);
    await this.open(p);
    this.thumbTimer = window.setTimeout(() => this.captureThumb(), 1200);
  }

  /** Reopen the last project (used at start-up when the user asked to skip the picker). */
  async reopenLast(): Promise<boolean> {
    const id = localStorage.getItem('glasshouse.currentProject');
    const p = id ? await getProject(id) : undefined;
    if (!p) return false;
    await this.open(p);
    return true;
  }

  // ------------------------------------------------------------------ rendering

  private async render() {
    const projects = await listProjects();
    this.projectsRow.innerHTML = '';
    const add = el('button', 'home-card new', `<div class="home-new-art">${PLUS}</div><b>Begin new project</b><span>Start with an empty table</span>`);
    add.onclick = () => this.newBlank();
    this.projectsRow.append(add);
    for (const p of projects) this.projectsRow.append(this.projectCard(p));

    this.examplesRow.innerHTML = '';
    for (const ex of EXAMPLES) this.examplesRow.append(this.exampleCard(ex));
    this.runQueue();
  }

  private projectCard(p: Project): HTMLElement {
    const card = el('div', 'home-card project');
    card.tabIndex = 0;
    const art = el('div', 'home-art');
    if (p.thumb) art.style.backgroundImage = `url(${p.thumb})`;
    else this.queue(async () => {
      const thumb = await this.viewport.thumbnail(p.design);
      p.thumb = thumb;
      art.style.backgroundImage = `url(${thumb})`;
      await putProject(p);
    });
    if (p.design.reference) {
      const pin = el('img', 'home-pin');
      pin.src = p.design.reference.dataUrl;
      art.append(pin);
    }
    const del = el('button', 'home-del', TRASH);
    del.title = 'Delete project';
    del.onclick = async (e) => {
      e.stopPropagation();
      if (!del.classList.contains('armed')) {
        del.classList.add('armed');
        del.innerHTML = 'Delete?';
        setTimeout(() => { del.classList.remove('armed'); del.innerHTML = TRASH; }, 2500);
        return;
      }
      await deleteProject(p.id);
      if (this.current?.id === p.id) this.current = null;
      card.remove();
    };
    art.append(del);
    card.append(art, el('b', '', escapeHtml(p.name)), el('span', '', `Edited ${timeAgo(p.updatedAt)}`));
    card.onclick = () => this.open(p);
    card.onkeydown = (e) => e.key === 'Enter' && this.open(p);
    return card;
  }

  private exampleCard(ex: Example): HTMLElement {
    const card = el('button', 'home-card example');
    const art = el('div', 'home-art');
    const key = `glasshouse.exthumb.${ex.id}.${exampleKey(ex)}.${this.viewport.ambience.id}`;
    const cached = localStorage.getItem(key);
    if (cached) art.style.backgroundImage = `url(${cached})`;
    else {
      art.classList.add('loading');
      this.queue(async () => {
        const thumb = await this.viewport.thumbnail(ex.make());
        art.classList.remove('loading');
        art.style.backgroundImage = `url(${thumb})`;
        try {
          localStorage.setItem(key, thumb);
        } catch {
          /* storage full: just regenerate next time */
        }
      });
    }
    const pin = el('img', 'home-pin');
    pin.onerror = () => pin.remove(); // photos are not shipped in every build
    pin.src = new URL(ex.reference, document.baseURI).href;
    art.append(pin);
    card.append(art, el('b', '', ex.name), el('span', '', ex.description));
    card.onclick = () => this.newFromExample(ex);
    return card;
  }

  private queue(job: () => Promise<void>) {
    this.thumbQueue.push(job);
  }

  /** Thumbnails render one at a time, between frames, so the picker stays responsive. */
  private async runQueue() {
    if (this.thumbBusy) return;
    this.thumbBusy = true;
    while (this.thumbQueue.length) {
      const job = this.thumbQueue.shift()!;
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      try {
        await job();
      } catch (e) {
        console.warn('thumbnail failed', e);
      }
    }
    this.thumbBusy = false;
  }
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}
