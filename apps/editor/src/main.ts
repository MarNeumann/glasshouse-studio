import './style.css';
import { startBridge } from './bridge.ts';
import { EXAMPLES } from '@glasshouse/core';
import { Home } from './home.ts';
import { mountQuickbar } from './quickbar.ts';
import { Tour } from './tour.ts';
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
  const amb = JSON.parse(localStorage.getItem('glasshouse.ambience') ?? 'null');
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
  // First visit: show the finished house, the key tools, then build it together.
  if (!Tour.seen) setTimeout(() => tour.start(), 600);
});
const tour = new Tour(store, viewport, actions, home);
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
    actions.exportPdf();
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
Object.assign(window, { glasshouse: { store, viewport, actions } });
