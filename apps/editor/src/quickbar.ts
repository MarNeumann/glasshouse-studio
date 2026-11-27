/**
 * Floating quick bar above the selected part: the few choices you make most, right where you are working,
 * so the side panel is rarely needed. Follows the part on screen; hides while dragging.
 */
import * as THREE from 'three';
import { type ModuleNode, type RoofStyle } from '@glasshouse/core';
import type { Store } from './store.ts';
import { type Actions, ICONS } from './ui.ts';
import type { Viewport } from './viewport.ts';

const ROOFS: { style: RoofStyle; icon: string; label: string; rectOnly?: boolean }[] = [
  { style: 'pyramid', icon: ICONS.pyramid, label: 'Pyramid' },
  { style: 'hip', icon: ICONS.hip, label: 'Hip', rectOnly: true },
  { style: 'gable', icon: ICONS.gable, label: 'Gable', rectOnly: true },
  { style: 'dome', icon: ICONS.dome, label: 'Dome' },
  { style: 'barrel', icon: ICONS.barrel, label: 'Vault', rectOnly: true },
];

const cycle = <T,>(list: T[], cur: T): T => list[(list.indexOf(cur) + 1) % list.length];

export function mountQuickbar(host: HTMLElement, store: Store, viewport: Viewport, actions: Actions) {
  const bar = document.createElement('div');
  bar.className = 'quickbar';
  host.append(bar);
  let anchor: THREE.Vector3 | null = null;
  let key = '';

  const btn = (html: string, title: string, onclick: () => void, cls = '', id = '') => {
    const b = document.createElement('button');
    if (id) b.dataset.qb = id;
    b.className = `qb ${cls}`;
    b.innerHTML = html;
    b.title = title;
    b.onclick = (e) => {
      e.stopPropagation();
      onclick();
    };
    return b;
  };
  const sep = () => Object.assign(document.createElement('i'), { className: 'qb-sep' });

  const render = () => {
    const m = store.design.modules.find((x) => x.id === store.selected);
    const sm = m && store.solved.modules.find((x) => x.node.id === m.id);
    if (!m || !sm || !sm.panes.length) {
      bar.classList.remove('show');
      anchor = null;
      key = '';
      return;
    }
    // Anchor just above the part.
    let top = -Infinity;
    const c = new THREE.Vector3();
    let n = 0;
    for (const p of sm.panes) for (const q of p.pts) {
      top = Math.max(top, q[1]);
      c.x += q[0];
      c.z += q[2];
      n++;
    }
    anchor = new THREE.Vector3(c.x / n, top + 18, c.z / n);

    const k = JSON.stringify([m.id, m.params, actions.canStack(m.id), sm.base.rect ? 1 : 0]);
    if (k === key) return;
    key = k;
    bar.innerHTML = '';
    if (m.type === 'body') renderBody(m, !!sm.base.rect);
    else renderRoof(m, !!sm.base.rect);
    bar.append(sep(),
      btn(ICONS.copy, 'Copy (D)', () => actions.duplicateSelected()),
      btn(ICONS.trash, 'Remove (⌫)', () => actions.deleteSelected(), 'danger'));
    bar.classList.add('show');
  };

  const renderBody = (m: ModuleNode, rect: boolean) => {
    const p = m.params;
    if (!m.parent && p.shape === 'polygon') {
      const sides = Number(p.sides);
      bar.append(
        btn('−', 'Fewer sides', () => actions.setParams(m.id, { sides: Math.max(3, sides - 1) }), 'step'),
        Object.assign(document.createElement('span'), { className: 'qb-val', textContent: `${sides} sides` }),
        btn('+', 'More sides', () => actions.setParams(m.id, { sides: Math.min(24, sides + 1) }), 'step'),
        sep(),
      );
    }
    const arch = String(p.archRow) === '0' ? 'none' : String(p.archStyle);
    const nextArch = cycle(['none', 'round', 'pointed', 'swag'], arch);
    bar.append(btn(`<b>Arches</b> ${arch === 'none' ? 'off' : arch}`, 'Arched tops on the windows — click to change', () => {
      if (nextArch === 'none') actions.setParams(m.id, { archRow: 0 });
      else {
        // Arch the top window row; the arch needs glass above it, so add a slim top band if there is none.
        const hasTop = Number(p.topBand) > 0;
        const total = Number(p.rows) + (Number(p.baseBand) > 0 ? 1 : 0) + (hasTop ? 1 : 0);
        const row = Number(p.archRow) > 0 ? Number(p.archRow) : hasTop ? total - 1 : total;
        actions.setParams(m.id, { archStyle: nextArch, archRow: row, ...(hasTop ? {} : { topBand: 40 }) });
      }
    }, arch !== 'none' ? 'on' : '', 'arches'));
    bar.append(btn('<b>Door</b>', 'Add or remove a door on the front', () => actions.setParams(m.id, { door: Number(p.door) > 0 ? 0 : 1 }), Number(p.door) > 0 ? 'on' : '', 'door'));
    if (!m.parent) bar.append(btn('<b>Wood base</b>', 'Stand it on a little wooden plinth', () => actions.setParams(m.id, { woodBase: !p.woodBase }), p.woodBase ? 'on' : '', 'woodbase'));
    if (actions.canStack(m.id)) {
      bar.append(sep(), Object.assign(document.createElement('span'), { className: 'qb-label', textContent: 'Add roof' }));
      for (const r of ROOFS) {
        if (r.rectOnly && !rect) continue;
        bar.append(btn(r.icon, `Put a ${r.label.toLowerCase()} roof on it`, () => actions.addRoofOn(m.id, r.style), 'icon'));
      }
    }
  };

  const renderRoof = (m: ModuleNode, rect: boolean) => {
    const p = m.params;
    for (const r of ROOFS) {
      if (r.rectOnly && !rect) continue;
      bar.append(btn(r.icon, r.label, () => actions.setParams(m.id, { style: r.style, ...(r.style === 'dome' && Number(p.rows) < 3 ? { rows: 4 } : {}) }), `icon ${p.style === r.style ? 'on' : ''}`));
    }
    bar.append(sep());
    const eave = Number(p.overhang) > 0 ? String(p.eaveStyle) : 'none';
    const nextEave = cycle(['none', 'flared', 'continuous'], eave);
    bar.append(btn(`<b>Eave</b> ${eave === 'none' ? 'off' : eave}`, 'Roof overhang — click to change', () =>
      actions.setParams(m.id, nextEave === 'none' ? { overhang: 0 } : { overhang: Number(p.overhang) > 0 ? Number(p.overhang) : 30, eaveStyle: nextEave }), eave !== 'none' ? 'on' : '', 'eave'));
    if (eave !== 'none') {
      const edge = String(p.eaveArch);
      bar.append(btn(`<b>Edge</b> ${edge === 'none' ? 'straight' : edge}`, 'Shape of the eave edge — click to change', () =>
        actions.setParams(m.id, { eaveArch: cycle(['none', 'swag', 'round', 'pointed'], edge) }), edge !== 'none' ? 'on' : '', 'edge'));
    }
    if (p.style === 'pyramid' || p.style === 'dome') {
      const open = Number(p.topRatio) > 0.01;
      bar.append(btn('<b>Open top</b>', 'Cut the tip off so a lantern can sit on it', () => actions.setParams(m.id, { topRatio: open ? 0 : 0.4 }), open ? 'on' : ''));
    }
    if (actions.canStack(m.id)) bar.append(btn(`${ICONS.lantern}<b>Lantern</b>`, 'Put a little lantern tower on top', () => actions.addLanternOn(m.id)));
  };

  // Follow the part every frame.
  viewport.onFrame = () => {
    if (!anchor || viewport.dragging || viewport.brush !== null) {
      bar.style.opacity = '0';
      bar.style.pointerEvents = 'none';
      return;
    }
    const s = viewport.screenPos(anchor);
    if (!s) return;
    const w = bar.offsetWidth;
    const x = Math.max(10, Math.min(host.clientWidth - w - 10, s.x - w / 2));
    const y = Math.max(56, s.y - bar.offsetHeight - 10);
    bar.style.transform = `translate(${x}px, ${y}px)`;
    bar.style.opacity = '1';
    bar.style.pointerEvents = 'auto';
  };

  store.on(() => render());
  render();
}
