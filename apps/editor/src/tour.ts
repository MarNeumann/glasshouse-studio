/**
 * Onboarding: show the finished default house, point at the key tools, then build that house together from
 * scratch. Build steps watch the design and move on by themselves; every step can also be done for you.
 */
import type { ModuleNode } from '@glasshouse/core';
import type { Home } from './home.ts';
import type { Store } from './store.ts';
import type { Actions } from './ui.ts';
import type { Viewport } from './viewport.ts';

const DONE_KEY = 'glasshouse.onboarded.v1';

interface Step {
  title: string;
  body: string;
  /** Element (or a point on the model) to highlight. */
  target?: () => HTMLElement | { x: number; y: number } | null;
  /** Build steps finish themselves once this is true. */
  done?: () => boolean;
  /** "Do it for me". */
  doIt?: () => void;
  enter?: () => void;
  next?: string;
}

export class Tour {
  private card = document.createElement('div');
  private spot = document.createElement('div');
  private steps: Step[] = [];
  private i = 0;
  private raf = 0;
  private unsub: (() => void) | null = null;
  private advancing = false;

  constructor(private store: Store, private viewport: Viewport, private actions: Actions, private home: Home) {
    this.card.className = 'tour-card';
    this.spot.className = 'tour-spot';
    document.body.append(this.spot, this.card);
  }

  static get seen() {
    return !!localStorage.getItem(DONE_KEY);
  }

  // ------------------------------------------------------------------ helpers for steps

  private body(): ModuleNode | undefined {
    return this.store.design.modules.find((m) => m.type === 'body' && !m.parent && m.params.shape === 'polygon' && Number(m.params.sides) === 6);
  }
  private roof(): ModuleNode | undefined {
    const b = this.body();
    return b && this.store.design.modules.find((m) => m.type === 'roof' && m.parent === b.id);
  }
  private el = (sel: string) => () => document.querySelector<HTMLElement>(sel);

  private buildSteps(): Step[] {
    const anyRoof = () => this.store.design.modules.find((m) => m.type === 'roof');
    return [
      // ---------------------------------------------------------------- show & tell
      {
        title: 'Welcome to Glasshouse Studio',
        body: 'This little hexagon terrarium was designed right here. Every piece of glass is flat, numbered and ready to print in real size — so you can cut it and build it for real.',
        enter: () => {
          this.store.select(null);
          this.viewport.autoRotate = true;
        },
        next: 'Show me around',
      },
      {
        title: 'Walls & roofs',
        body: 'Everything starts with these shapes. Click one, or drag it onto the table — or onto another part to stack it.',
        target: this.el('.toolbar'),
        enter: () => (this.viewport.autoRotate = false),
      },
      {
        title: 'Click a part to change it',
        body: 'The bar above the selected part changes its look — roof style, eaves, arches, a wooden base. The orange dots change its size: just drag them.',
        target: this.el('.quickbar.show'),
        enter: () => {
          const r = anyRoof();
          if (r) this.store.select(r.id);
        },
      },
      {
        title: 'Stained glass',
        body: 'In Glass you pick real kinds of stained glass — streaky, seedy, opal — and paint them onto the panes.',
        target: this.el('[data-tab="glass"]'),
        enter: () => this.store.select(null),
      },
      {
        title: 'Print the pieces',
        body: 'Print gives you cut sheets with every piece in real size, numbered, with the gap for the lead already taken off.',
        target: this.el('[data-tab="print"]'),
      },
      {
        title: 'Make it cosy',
        body: 'Room puts your glasshouse into a workshop, an attic, a café… with a table and tools to match.',
        target: this.el('.room-btn'),
      },
      {
        title: "Let's build this house together",
        body: 'We start with an empty table and build the hexagon step by step. It only takes a minute.',
        next: "Let's go!",
      },
      // ---------------------------------------------------------------- build together
      {
        title: '1 · Walls',
        body: 'Drag the <b>Hexagon</b> from the left onto the table (or just click it).',
        target: this.el('[data-tool="hexagon"]'),
        done: () => !!this.body(),
        doIt: () => this.actions.addBodyAt('polygon', 6, [0, 0]),
      },
      {
        title: '2 · Taller walls',
        body: 'Drag the <b>orange dot on top</b> of the walls upwards until it says about <b>230 mm</b>.',
        target: () => {
          const b = this.body();
          return b ? this.viewport.handleClientPos(b.id, 'height') : null;
        },
        enter: () => {
          const b = this.body();
          if (b) this.store.select(b.id);
        },
        done: () => Number(this.body()?.params.height) >= 225,
        doIt: () => {
          const b = this.body();
          if (b) this.actions.setParams(b.id, { height: 235, diameter: 300 });
        },
      },
      {
        title: '3 · The side panel',
        body: 'The panel on the right shows everything about the selected part. Set <b>Rows</b> to <b>1</b>, so each side is one tall pane of glass.',
        target: () => (document.querySelector<HTMLElement>('.page.show input[data-key="rows"]')?.closest('.field') as HTMLElement | null) ?? this.el('.inspector')(),
        enter: () => {
          const b = this.body();
          if (b) this.store.select(b.id);
          document.querySelector<HTMLButtonElement>('[data-tab="build"]')?.click();
        },
        done: () => Number(this.body()?.params.rows) === 1,
        doIt: () => {
          const b = this.body();
          if (b) this.actions.setParams(b.id, { rows: 1 });
        },
      },
      {
        title: 'More options',
        body: 'The things you need most are on top. Rarer settings — like doors, taper or exact placement — are tucked away under <b>More options</b>. Glass and Print have their own tabs up top.',
        target: () => this.el('.page.show details.advanced summary')() ?? this.el('.inspector')(),
      },
      {
        title: '4 · A roof',
        body: 'Now drag the <b>Pyramid</b> roof onto your hexagon.',
        target: this.el('[data-tool="pyramid"]'),
        done: () => this.roof()?.params.style === 'pyramid',
        doIt: () => {
          const b = this.body();
          if (b) this.actions.addRoofOn(b.id, 'pyramid');
        },
      },
      {
        title: '5 · A pointy roof',
        body: 'Drag the <b>orange dot on the tip</b> of the roof up to about <b>170 mm</b>.',
        target: () => {
          const r = this.roof();
          return r ? this.viewport.handleClientPos(r.id, 'height') : null;
        },
        enter: () => {
          const r = this.roof();
          if (r) this.store.select(r.id);
        },
        done: () => Number(this.roof()?.params.height) >= 160,
        doIt: () => {
          const r = this.roof();
          if (r) this.actions.setParams(r.id, { height: 170 });
        },
      },
      {
        title: '6 · Eaves',
        body: 'Click <b>Eave</b> in the bar above the roof until it says <b>continuous</b> — the roof glass now runs on past the walls.',
        target: this.el('[data-qb="eave"]'),
        enter: () => {
          const r = this.roof();
          if (r) this.store.select(r.id);
        },
        done: () => Number(this.roof()?.params.overhang) > 0 && this.roof()?.params.eaveStyle === 'continuous',
        doIt: () => {
          const r = this.roof();
          if (r) this.actions.setParams(r.id, { overhang: 34, eaveStyle: 'continuous' });
        },
      },
      {
        title: '7 · A curvy edge',
        body: 'Click <b>Edge</b> until it says <b>round</b>: the eave edge now curves in soft arches between the corners.',
        target: this.el('[data-qb="edge"]'),
        done: () => this.roof()?.params.eaveArch === 'round',
        doIt: () => {
          const r = this.roof();
          if (r) this.actions.setParams(r.id, { eaveArch: 'round', eaveArchRise: 12 });
        },
      },
      {
        title: '8 · A wooden base',
        body: 'Click the walls, then <b>Wood base</b> in the bar above them.',
        target: () => this.el('[data-qb="woodbase"]')() ?? this.el('[data-tool="hexagon"]')(),
        enter: () => {
          const b = this.body();
          if (b) this.store.select(b.id);
        },
        done: () => this.body()?.params.woodBase === true,
        doIt: () => {
          const b = this.body();
          if (b) this.actions.setParams(b.id, { woodBase: true });
        },
      },
      {
        title: 'Ta-da! Your first glasshouse',
        body: 'That’s the whole house — built by you. Paint it in <b>Glass</b>, print the pieces in <b>Print</b>, or keep building. You can replay this tour from the ⋯ menu.',
        enter: () => {
          this.store.select(null);
          this.viewport.autoRotate = true;
          this.viewport.frame();
        },
        next: 'Finish',
      },
    ];
  }

  // ------------------------------------------------------------------ flow

  start() {
    this.steps = this.buildSteps();
    this.i = 0;
    document.body.classList.add('touring');
    this.unsub?.();
    this.unsub = this.store.on(() => this.check());
    this.show();
    cancelAnimationFrame(this.raf);
    const follow = () => {
      this.place();
      this.raf = requestAnimationFrame(follow);
    };
    follow();
  }

  private finish() {
    localStorage.setItem(DONE_KEY, '1');
    document.body.classList.remove('touring');
    this.viewport.autoRotate = false;
    this.card.classList.remove('show');
    this.spot.classList.remove('show');
    cancelAnimationFrame(this.raf);
    this.unsub?.();
    this.unsub = null;
  }

  private async go(i: number) {
    // Leaving the show-and-tell: start the build on an empty table in a new project.
    if (this.i === 6 && i === 7) {
      await this.home.newBlank();
      this.store.update((d) => {
        d.name = 'My first glasshouse';
      });
    }
    this.i = i;
    if (i >= this.steps.length) return this.finish();
    this.show();
  }

  private check() {
    const s = this.steps[this.i];
    if (!s?.done || this.advancing || !s.done()) return;
    this.advancing = true;
    this.card.classList.add('nice');
    setTimeout(() => {
      this.card.classList.remove('nice');
      this.advancing = false;
      this.go(this.i + 1);
    }, 700);
  }

  private show() {
    const s = this.steps[this.i];
    s.enter?.();
    const build = this.i >= 7 && this.i < this.steps.length - 1;
    const total = this.steps.length;
    this.card.innerHTML = `
      <div class="tour-progress">${this.steps.map((_, k) => `<i class="${k < this.i ? 'past' : k === this.i ? 'now' : ''}"></i>`).join('')}</div>
      <h3>${s.title}</h3>
      <p>${s.body}</p>
      <div class="tour-actions">
        <button class="tour-skip">${this.i === total - 1 ? '' : 'Skip tour'}</button>
        <span></span>
        ${s.doIt ? '<button class="tour-doit">Do it for me</button>' : ''}
        ${s.done ? '' : `<button class="tour-next">${s.next ?? 'Next'}</button>`}
      </div>`;
    this.card.querySelector<HTMLButtonElement>('.tour-skip')!.onclick = () => this.finish();
    this.card.querySelector<HTMLButtonElement>('.tour-next')?.addEventListener('click', () => this.go(this.i + 1));
    this.card.querySelector<HTMLButtonElement>('.tour-doit')?.addEventListener('click', () => s.doIt!());
    this.card.classList.toggle('build', build);
    this.card.classList.add('show');
    this.check();
  }

  /** Keep the highlight on its target (the model moves, the quick bar follows the part). */
  private place() {
    const s = this.steps[this.i];
    const t = s?.target?.();
    if (!t) {
      this.spot.classList.remove('show');
      return;
    }
    let x: number, y: number, w: number, h: number, round: boolean;
    if (t instanceof HTMLElement) {
      const r = t.getBoundingClientRect();
      if (!r.width) return this.spot.classList.remove('show');
      x = r.left - 6; y = r.top - 6; w = r.width + 12; h = r.height + 12; round = false;
    } else {
      x = t.x - 22; y = t.y - 22; w = 44; h = 44; round = true;
    }
    this.spot.style.transform = `translate(${x}px, ${y}px)`;
    this.spot.style.width = `${w}px`;
    this.spot.style.height = `${h}px`;
    this.spot.classList.toggle('round', round);
    this.spot.classList.add('show');
  }
}
