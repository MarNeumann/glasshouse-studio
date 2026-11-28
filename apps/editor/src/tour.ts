/**
 * Onboarding: a short chat in speech bubbles. the tour shows off the finished house and the
 * key tools, asks whether you're ready, then builds the same house with you from scratch. Nothing moves on by
 * itself — every bubble waits for you.
 */
import { EXAMPLES, type ModuleNode } from '@glasshouse/core';
import { designFromExample } from './defaults.ts';
import type { Home } from './home.ts';
import { sfx } from './sound.ts';
import type { Store } from './store.ts';
import type { Actions } from './ui.ts';
import type { Viewport } from './viewport.ts';

const DONE_KEY = 'glasshouse.onboarded.v1';
const PRAISE = ['Perfect!', 'Lovely!', 'Nicely done!', 'Wonderful — look at that!', 'Just like that!'];

type Kind = 'info' | 'task' | 'ready';

interface Step {
  id?: string;
  kind: Kind;
  text: string;
  target?: () => HTMLElement | { x: number; y: number } | null;
  /** Task steps are done when this turns true. */
  done?: () => boolean;
  doIt?: () => void;
  enter?: () => void;
  /** Camera / selection set-up; run early (during the praise for the previous step) so the view is ready. */
  prepare?: () => void;
  /** Done-condition depends on the page, not the design: re-checked every frame. */
  watchDom?: boolean;
  /** About the side panel: the bubble moves next to it (bottom-right, tail pointing at it) and the panel glows. */
  panel?: boolean;
}

export class Tour {
  private root = document.createElement('div');
  private spot = document.createElement('div');
  private steps: Step[] = [];
  private i = 0;
  private raf = 0;
  private typing = 0;
  private unsub: (() => void) | null = null;
  private praised = false;
  private prepared = -1;
  /** Which side of the viewport the bubble is on (moves next to the side panel for panel steps). */
  private side: 'left' | 'right' = 'left';
  private renderToken = 0;

  constructor(private store: Store, private viewport: Viewport, private actions: Actions, private home: Home) {
    this.root.className = 'pip-chat';
    this.spot.className = 'tour-spot';
    document.body.append(this.spot, this.root);
  }

  static get seen() {
    return !!localStorage.getItem(DONE_KEY);
  }

  // ------------------------------------------------------------------ helpers

  private body(): ModuleNode | undefined {
    return this.store.design.modules.find((m) => m.type === 'body' && !m.parent && m.params.shape === 'polygon' && Number(m.params.sides) === 6);
  }
  private roof(): ModuleNode | undefined {
    const b = this.body();
    return b && this.store.design.modules.find((m) => m.type === 'roof' && m.parent === b.id);
  }
  private el = (sel: string) => () => document.querySelector<HTMLElement>(sel);
  private select(m: ModuleNode | undefined) {
    if (m) this.store.select(m.id);
  }

  private buildSteps(): Step[] {
    return [
      {
        kind: 'info',
        text: 'Hello, and welcome to <b>Glasshouse Studio</b>! This little terrarium was made right here — every piece of glass is flat, numbered and ready to print in real size.',
        enter: () => {
          this.store.select(null);
          this.viewport.autoRotate = true;
          // Show off the whole cosy table while we look around.
          this.actions.tweakAmbience({ mat: true, tools: true, cozy: true });
        },
      },
      {
        kind: 'info',
        text: 'All the <b>walls and roofs</b> live over here. Click one — or drag it onto the table, or right onto another part to stack it.',
        target: this.el('.toolbar'),
        enter: () => (this.viewport.autoRotate = false),
      },
      {
        kind: 'info',
        text: 'Click any part and a little <b>bar</b> pops up above it: roof style, eaves, arches, a wooden base… The <b>orange dots</b> change its size — just drag them!',
        target: this.el('.quickbar.show'),
        enter: () => this.select(this.store.design.modules.find((m) => m.type === 'roof')),
      },
      {
        id: 'ready',
        kind: 'ready',
        text: 'So… shall we build <b>this very house</b> together, from scratch? It only takes a minute — I’ll show you every step!',
        enter: () => {
          this.store.select(null);
          this.viewport.autoRotate = true;
          this.viewport.frame(true, 1.15);
          sfx.sparkle();
        },
      },
      // ---------------------------------------------------------------- build together
      {
        kind: 'task',
        text: 'Here’s an empty table. First the walls! Drag the <b>Hexagon</b> from the left onto the table — or just click it.',
        target: this.el('[data-tool="hexagon"]'),
        done: () => !!this.body(),
        doIt: () => this.actions.addBodyAt('polygon', 6, [0, 0]),
      },
      {
        kind: 'task',
        text: 'Let’s make them taller. Drag the <b>orange dot on top</b> upwards until it says about <b>230 mm</b>.',
        target: () => {
          const b = this.body();
          return b ? this.viewport.handleClientPos(b.id, 'height') : null;
        },
        // Step back so the dot (and some room above it) is in view.
        prepare: () => {
          this.select(this.body());
          this.viewport.frame(true, 2.1);
        },
        done: () => Number(this.body()?.params.height) >= 225,
        doIt: () => {
          const b = this.body();
          if (b) this.actions.setParams(b.id, { height: 235, diameter: 300 });
        },
      },
      {
        kind: 'task',
        panel: true,
        text: 'This is the <b>side panel</b> — it shows everything about the part you picked. Set <b>Rows</b> to <b>1</b>, so each side is one tall pane of glass.',
        target: () => (document.querySelector<HTMLElement>('.page.show input[data-key="rows"]')?.closest('.field') as HTMLElement | null) ?? this.el('.inspector')(),
        enter: () => {
          this.select(this.body());
          document.querySelector<HTMLButtonElement>('[data-tab="build"]')?.click();
        },
        done: () => Number(this.body()?.params.rows) === 1,
        doIt: () => {
          const b = this.body();
          if (b) this.actions.setParams(b.id, { rows: 1 });
        },
      },
      {
        kind: 'info',
        panel: true,
        text: 'The things you need most are on top. Rarer settings — doors, taper, exact placement — are tucked away under <b>More options</b>.',
        target: () => this.el('.page.show details.advanced summary')() ?? this.el('.inspector')(),
      },
      {
        kind: 'task',
        text: 'Now a roof! Drag the <b>Pyramid</b> onto your hexagon.',
        target: this.el('[data-tool="pyramid"]'),
        done: () => this.roof()?.params.style === 'pyramid',
        doIt: () => {
          const b = this.body();
          if (b) this.actions.addRoofOn(b.id, 'pyramid');
        },
      },
      {
        kind: 'task',
        text: 'A nice pointy roof, please: drag the <b>orange dot on the tip</b> up to about <b>170 mm</b>.',
        target: () => {
          const r = this.roof();
          return r ? this.viewport.handleClientPos(r.id, 'height') : null;
        },
        prepare: () => {
          this.select(this.roof());
          this.viewport.frame(true, 1.8);
        },
        done: () => Number(this.roof()?.params.height) >= 160,
        doIt: () => {
          const r = this.roof();
          if (r) this.actions.setParams(r.id, { height: 170 });
        },
      },
      {
        kind: 'task',
        text: 'Click <b>Eave</b> in the bar above the roof until it says <b>continuous</b> — the roof glass now runs on past the walls.',
        target: this.el('[data-qb="eave"]'),
        enter: () => this.select(this.roof()),
        done: () => Number(this.roof()?.params.overhang) > 0 && this.roof()?.params.eaveStyle === 'continuous',
        doIt: () => {
          const r = this.roof();
          if (r) this.actions.setParams(r.id, { overhang: 34, eaveStyle: 'continuous' });
        },
      },
      {
        kind: 'task',
        text: 'Ooh, and now click <b>Edge</b> until it says <b>round</b>: the eave curves in soft little arches.',
        target: this.el('[data-qb="edge"]'),
        enter: () => this.select(this.roof()),
        done: () => this.roof()?.params.eaveArch === 'round',
        doIt: () => {
          const r = this.roof();
          if (r) this.actions.setParams(r.id, { eaveArch: 'round', eaveArchRise: 12 });
        },
      },
      {
        id: 'end',
        kind: 'info',
        text: 'Ta-da! You built it all by yourself! Paint it with stained glass, print the pieces, or keep on building. You can replay this tour from the <b>⋯</b> menu.',
        enter: () => {
          this.store.select(null);
          this.viewport.autoRotate = true;
          this.viewport.frame(true, 1.15);
        },
      },
    ];
  }

  // ------------------------------------------------------------------ flow

  start(fromStep = 0) {
    // The bubble lives inside the 3D viewport (bottom-left), so it can never overlap its border or the panels.
    const host = document.querySelector<HTMLElement>('.viewport');
    if (host && this.root.parentElement !== host) host.append(this.root);
    this.steps = this.buildSteps();
    this.i = Math.max(0, Math.min(fromStep, this.steps.length - 1));
    document.body.classList.add('touring');
    this.unsub?.();
    // Only finished changes count: not every frame of a drag, and never while the user still holds a grip.
    this.unsub = this.store.on((c) => {
      if (c.design && !c.commit) return;
      if (this.viewport.dragging) return;
      this.check();
    });
    this.show();
    cancelAnimationFrame(this.raf);
    const follow = () => {
      this.place();
      this.raf = requestAnimationFrame(follow);
    };
    follow();
  }

  /** Close the tour without changing anything (used by the preview tool). */
  stop() {
    this.finish();
  }

  private finish() {
    localStorage.setItem(DONE_KEY, '1');
    document.body.classList.remove('touring');
    this.viewport.autoRotate = false;
    this.root.classList.remove('show');
    document.body.classList.remove('tour-panel');
    this.spot.classList.remove('show');
    cancelAnimationFrame(this.raf);
    clearInterval(this.typing);
    this.unsub?.();
    this.unsub = null;
  }

  private async next() {
    sfx.pop();
    if (this.steps[this.i]?.id === 'end') return this.finish();
    if (this.steps[this.i]?.id === 'ready') {
      sfx.sparkle();
      this.viewport.autoRotate = false;
      // A clear table to build on.
      this.actions.tweakAmbience({ tools: false, cozy: false });
      await this.home.newBlank();
      // The photo of the house we're about to build comes along as the project's reference.
      const ref = (await designFromExample(EXAMPLES[0])).reference;
      this.store.update((d) => {
        d.name = 'My first glasshouse';
        if (ref) d.reference = ref;
      });
      // Look down onto the empty table from a friendly height (not flat along the table top).
      this.viewport.frame(true, 3.4, [0.55, 0.52, 0.66]);
    }
    this.i++;
    if (this.i >= this.steps.length) return this.finish();
    this.show();
  }

  /** A task was completed: cheer and waits for you to continue. */
  private check() {
    const s = this.steps[this.i];
    if (s?.kind !== 'task' || this.praised || !s.done?.()) return;
    this.praised = true;
    sfx.chime();
    // Get the next view ready during the praise.
    const nxt = this.steps[this.i + 1];
    if (nxt?.prepare) {
      nxt.prepare();
      this.prepared = this.i + 1;
    }
    this.render(PRAISE[Math.floor(Math.random() * PRAISE.length)], true);
  }

  private show() {
    const s = this.steps[this.i];
    this.praised = false;
    s.enter?.();
    if (s.prepare && this.prepared !== this.i) s.prepare();
    this.prepared = this.i;
    this.render(s.text, s.kind !== 'task');
    if (s.kind === 'task' && s.done?.()) this.check();
  }

  /** Draw the speech bubble. When it changes sides it poofs away and plops back in at its new spot. */
  private render(text: string, canContinue: boolean) {
    const side = this.steps[this.i]?.panel ? 'right' : 'left';
    const token = ++this.renderToken;
    const old = this.root.querySelector<HTMLElement>('.pip-bubble');
    if (old && this.root.classList.contains('show') && side !== this.side) {
      this.side = side;
      clearInterval(this.typing);
      this.typing = 0;
      old.classList.add('poof');
      this.puff(old);
      sfx.bubbleOut();
      setTimeout(() => {
        if (token !== this.renderToken) return;
        this.draw(text, canContinue, true);
        sfx.bubbleIn();
      }, 240);
      return;
    }
    this.side = side;
    this.draw(text, canContinue, false);
  }

  /** A little puff of dots where the bubble was. */
  private puff(bubble: HTMLElement) {
    const host = this.root.parentElement;
    if (!host) return;
    const r = bubble.getBoundingClientRect();
    const h = host.getBoundingClientRect();
    const cx = r.left + r.width / 2 - h.left;
    const cy = r.top + r.height / 2 - h.top;
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * Math.PI * 2 + Math.random() * 0.4;
      const d = document.createElement('i');
      d.className = 'pip-puff';
      const size = 8 + Math.random() * 10;
      d.style.cssText = `left:${cx + Math.cos(a) * r.width * 0.3}px;top:${cy + Math.sin(a) * r.height * 0.3}px;width:${size}px;height:${size}px;` +
        `--dx:${Math.cos(a) * (40 + Math.random() * 40)}px;--dy:${Math.sin(a) * (30 + Math.random() * 30)}px`;
      host.append(d);
      setTimeout(() => d.remove(), 600);
    }
  }

  /** Draw the speech bubble; `canContinue` shows the ▼ and makes the bubble clickable. */
  private draw(text: string, canContinue: boolean, plopIn: boolean) {
    const s = this.steps[this.i];
    const ready = s.kind === 'ready';
    this.root.className = `pip-chat show ${ready ? 'ready' : ''} ${s.panel ? 'right' : ''}`;
    document.body.classList.toggle('tour-panel', !!s.panel);
    this.root.innerHTML = `
      <div class="pip-row">
        <div class="pip-bubble ${canContinue && !ready ? 'clickable' : ''} ${plopIn ? 'plop-in' : ''}">
          <p class="pip-text"></p>
          ${ready ? `<div class="pip-options"><button class="pip-choice yes">Yes, let's build!</button></div>` : ''}
          <div class="pip-foot">
            <span class="pip-foot-right">
              ${ready ? '<button class="pip-skip" title="Not now">maybe later</button>' : ''}
              ${s.kind === 'task' && !canContinue && s.doIt ? '<button class="pip-help">do it for me</button>' : ''}
              ${canContinue && !ready ? '<span class="pip-more">▼</span>' : ''}
            </span>
          </div>
        </div>
      </div>`;

    this.root.classList.add('talking');
    const bubble = this.root.querySelector<HTMLElement>('.pip-bubble')!;
    const textEl = this.root.querySelector<HTMLElement>('.pip-text')!;
    this.type(textEl, text);
    bubble.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('button')) return;
      if (this.typing) return this.type(textEl, text, true); // first click: finish the sentence
      if (canContinue && !ready) this.next();
    });
    this.root.querySelector('.pip-help')?.addEventListener('click', () => s.doIt?.());
    this.root.querySelector('.pip-skip')?.addEventListener('click', () => this.finish());
    this.root.querySelector('.pip-choice.yes')?.addEventListener('click', () => this.next());
  }

  /** Typewriter: reveal the text letter by letter (HTML tags stay whole). */
  private type(el: HTMLElement, html: string, instant = false) {
    clearInterval(this.typing);
    this.typing = 0;
    if (instant) {
      el.innerHTML = html;
      return;
    }
    const parts = html.split(/(<[^>]+>)/);
    let shown = '';
    let p = 0;
    let c = 0;
    el.innerHTML = '';
    this.typing = window.setInterval(() => {
      for (let k = 0; k < 2; k++) {
        while (p < parts.length && parts[p].startsWith('<')) shown += parts[p++];
        if (p >= parts.length) {
          clearInterval(this.typing);
          this.typing = 0;
          this.root.classList.remove('talking');
          break;
        }
        if (k === 0 && /\w/.test(parts[p][c])) sfx.babble();
        shown += parts[p][c++];
        if (c >= parts[p].length) {
          p++;
          c = 0;
        }
      }
      el.innerHTML = shown;
    }, 18);
  }

  /** Spot state: eased towards its target; fades (instead of sliding) when the step changes. */
  private spotBox: { x: number; y: number; w: number; h: number } | null = null;
  private spotStep = -1;

  /** Keep the highlight on its target (the model moves, the quick bar follows the part) — calmly. */
  private place() {
    const s = this.steps[this.i];
    if (s?.watchDom && !this.praised) this.check();
    const t = s?.target?.();
    let box: { x: number; y: number; w: number; h: number } | null = null;
    let round = false;
    if (t instanceof HTMLElement) {
      const r = t.getBoundingClientRect();
      if (r.width) box = { x: r.left - 6, y: r.top - 6, w: r.width + 12, h: r.height + 12 };
    } else if (t) {
      box = { x: t.x - 22, y: t.y - 22, w: 44, h: 44 };
      round = true;
    }
    if (!box) {
      this.spot.classList.remove('show');
      this.spotBox = null;
      return;
    }
    if (this.spotStep !== this.i || !this.spotBox) {
      // New target: appear there (fade in), don't fly across the screen.
      this.spotStep = this.i;
      this.spotBox = { ...box };
      this.spot.classList.remove('show');
      void this.spot.offsetWidth;
    } else {
      // Same target moving: glide after it, ignore sub-pixel jitter.
      const b = this.spotBox;
      const k = 0.18;
      for (const key of ['x', 'y', 'w', 'h'] as const) {
        const d = box[key] - b[key];
        if (Math.abs(d) > 0.5) b[key] += d * k;
      }
    }
    const b = this.spotBox;
    this.spot.style.transform = `translate(${b.x}px, ${b.y}px)`;
    this.spot.style.width = `${b.w}px`;
    this.spot.style.height = `${b.h}px`;
    this.spot.classList.toggle('round', round);
    this.spot.classList.add('show');
  }
}
