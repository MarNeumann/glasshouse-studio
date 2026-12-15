import './style.css';
import { startBridge } from './bridge.ts';
import { EXAMPLES } from '@glasshouse/core';
import { Home } from './home.ts';
import { mountQuickbar } from './quickbar.ts';
import { Tour } from './tour.ts';
import { sfx } from './sound.ts';
import { music } from './music.ts';
import { migrateLegacyDesign } from './projects.ts';
import { Store } from './store.ts';
import { Actions, mountUI } from './ui.ts';
import { Viewport } from './viewport.ts';

const app = document.getElementById('app')!;
app.className = 'app';
app.textContent = '';

const store = new Store();
const viewportHost = document.createElement('main');
viewportHost.className = 'viewport';
app.append(viewportHost);
const viewport = new Viewport(viewportHost, store);
// The pretty view (in the workshop) is always where the app starts.
try {
  const amb = JSON.parse(localStorage.getItem('glasshouse.ambience.v2') ?? 'null');
  if (amb?.id) {
    const tweaks = Object.fromEntries(['rotation', 'blur', 'exposure', 'table', 'mat', 'tools', 'cozy', 'painted', 'warmth', 'toon'].filter((k) => amb[k] !== undefined).map((k) => [k, amb[k]]));
    viewport.setAmbience(amb.id, tweaks);
  }
} catch {
  /* ignore */
}
const actions = new Actions(store, viewport);
const ui = mountUI(app, store, viewport, actions, viewportHost, () => home.show());
const home = new Home(store, viewport, document.body);
mountQuickbar(viewportHost, store, viewport, actions);
// Start straight in the editor: the default project (first example) on first run, afterwards the last project.
migrateLegacyDesign().then(async () => {
  if (!localStorage.getItem('glasshouse.defaultProject.v1')) {
    localStorage.setItem('glasshouse.defaultProject.v1', '1');
    await home.newFromExample(EXAMPLES[0]);
  } else if (!(await home.reopenLast())) {
    await home.newFromExample(EXAMPLES[0]);
  }
  // The first project is on the table: the loading bar turns into a "Let's go" button. Its click is the user gesture
  // browsers need before any sound — so music and sound effects start right with it.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const loading = document.getElementById('loading');
    if (!loading) return;
    const note = loading.querySelector<HTMLElement>('.note');
    if (note) note.textContent = 'All set — come on in!';
    loading.classList.add('ready');
    const go = loading.querySelector<HTMLButtonElement>('.go');
    go?.focus();
    const enter = () => {
      loading.removeEventListener('click', enter);
      window.removeEventListener('keydown', onKey);
      loading.classList.add('done');
      sfx.sparkle();
      setTimeout(() => loading.remove(), 600);
      // Dev aid: `VITE_TOUR_STEP=6 npm run tauri dev` jumps straight to that tour step (on the default house).
      const devStep = import.meta.env.DEV ? Number(import.meta.env.VITE_TOUR_STEP ?? NaN) : NaN;
      if (Number.isFinite(devStep)) {
        setTimeout(async () => {
          await home.newFromExample(EXAMPLES[0]);
          const body = store.design.modules.find((m) => m.type === 'body' && !m.parent);
          if (body) actions.setParams(body.id, { rows: 2 }); // so the "rows → 1" task isn't already done
          tour.start(devStep);
        }, 700);
      }
      // First visit: show the finished house, the key tools, then build it together.
      else if (!Tour.seen) setTimeout(() => tour.start(), 700);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        enter();
      }
    };
    loading.addEventListener('click', enter);
    window.addEventListener('keydown', onKey);
  }));
});
const tour = new Tour(store, viewport, actions, home);
// Background music (⋯ menu): starts with the first click — webviews block sound before that.
music.autostart();
// Preview the tour on the open project (agent / dev aid): optional start step.
window.addEventListener('glasshouse:tour-preview', (e) => {
  const step = (e as CustomEvent<number>).detail;
  if (step < 0) tour.stop();
  else tour.start(step);
});
window.addEventListener('glasshouse:tour', async () => {
  await home.newFromExample(EXAMPLES[0]);
  tour.start();
});
startBridge(store, viewport, ui.setAgentStatus);

// ⇧ / ⌥ widen the paint preview (row / module) without moving the mouse.
for (const type of ['keydown', 'keyup'] as const) {
  window.addEventListener(type, (e) => viewport.modifiersChanged(e.shiftKey, e.altKey));
}

window.addEventListener('keydown', (e) => {
  if (home.visible) return;
  const t = e.target as HTMLElement;
  if (t.matches('input, select, textarea')) return;
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    if (e.shiftKey) actions.redo();
    else actions.undo();
  } else if (mod && e.key.toLowerCase() === 's') {
    e.preventDefault();
    actions.save();
  } else if (mod && e.key.toLowerCase() === 'o') {
    e.preventDefault();
    actions.open();
  } else if (mod && e.key.toLowerCase() === 'e') {
    e.preventDefault();
    if (e.shiftKey) actions.exportPapercraft();
    else actions.exportPdf();
  } else if (mod) {
    return;
  } else if (e.key === 'Delete' || e.key === 'Backspace') {
    actions.deleteSelected();
  } else if (e.key === 'Escape') {
    if (viewport.brush !== null) viewport.setBrush(null);
    else store.select(null);
  } else if (e.key === 'v') {
    actions.toggleMode();
  } else if (e.key === 'd') {
    actions.duplicateSelected();
  } else if (e.key === 'r' || e.key === 'R') {
    actions.rotateSelected(e.shiftKey ? -15 : 15);
  } else if (e.key === 'l') {
    actions.toggleLabels();
  } else if (e.key === 'f') {
    actions.frame();
  }
});

// Expose for debugging in the devtools console.
Object.assign(window, { glasshouse: { store, viewport, actions, music } });

// ---- whimsical sound design
// Any button: a tiny pop (specific actions add their own sound on top).
document.addEventListener('click', (e) => {
  if ((e.target as HTMLElement).closest('button, .swatch, .chip, summary')) sfx.pop();
}, true);
// Design changes: plop when parts appear, drop when they go, tink when glass is painted, pop on selecting.
{
  let modules = store.design.modules.length;
  let paint = JSON.stringify(store.design.paint ?? {});
  let selected = store.selected;
  store.on((c) => {
    if (c.design && c.source !== 'load') {
      const n = store.design.modules.length;
      if (n > modules) sfx.plop();
      else if (n < modules) sfx.drop();
      const p = JSON.stringify(store.design.paint ?? {});
      if (p !== paint) sfx.tink();
      paint = p;
    }
    if (c.source === 'load') paint = JSON.stringify(store.design.paint ?? {});
    modules = store.design.modules.length;
    if (store.selected !== selected && store.selected) sfx.pop();
    selected = store.selected;
  });
}
