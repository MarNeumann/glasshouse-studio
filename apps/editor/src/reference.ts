import type { ReferenceImage } from '@glasshouse/core';
import type { Store } from './store.ts';

const MAX_SIDE = 1400;

/** Downscale an image file to a JPEG data URL so it can live inside the design file. */
export async function fileToDataUrl(file: Blob): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('Not an image the browser can read.'));
      i.src = url;
    });
    const k = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k);
    c.height = Math.round(img.naturalHeight * k);
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.86);
  } finally {
    URL.revokeObjectURL(url);
  }
}

const CAMERA_ICON =
  '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="M5 11h5l2-3h8l2 3h5v14H5z"/><circle cx="16" cy="17.5" r="4.5"/></svg>';

/**
 * Reference photo, living in the viewport: a small button in the top-left corner (with a thumbnail once a
 * photo is set) opens a card with the photo, notes and actions. Drop a photo anywhere on the viewport or
 * paste it. The photo is stored in the design, so it is saved with the file and reaches the MCP agent.
 */
export function mountReference(store: Store, viewportHost: HTMLElement) {
  let open = false;
  let rendered = '';

  const toggle = document.createElement('button');
  toggle.className = 'ref-toggle';
  const panel = document.createElement('div');
  panel.className = 'ref-panel';
  viewportHost.append(toggle, panel);

  const setReference = (ref: ReferenceImage | undefined) =>
    store.update((d) => {
      if (ref) d.reference = ref;
      else delete d.reference;
    });

  const load = async (file: File | Blob, name?: string) => {
    if (!file.type.startsWith('image/')) return;
    try {
      const dataUrl = await fileToDataUrl(file);
      open = true;
      setReference({ dataUrl, name: name ?? (file as File).name ?? 'pasted image', notes: store.design.reference?.notes });
    } catch (e) {
      alert((e as Error).message);
    }
  };

  const choose = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = () => input.files?.[0] && load(input.files[0]);
    input.click();
  };

  const render = () => {
    const ref = store.design.reference;
    const key = `${ref?.dataUrl.length ?? 0}:${ref?.dataUrl.slice(-64) ?? ''}:${ref?.notes ?? ''}:${open}`;
    if (key === rendered) return;
    rendered = key;

    toggle.classList.toggle('on', open);
    toggle.title = open ? 'Hide reference photo' : 'Show reference photo';
    toggle.innerHTML = ref
      ? `<img src="${ref.dataUrl}" alt=""><span>Reference</span>`
      : `${CAMERA_ICON}<span>Add reference</span>`;

    panel.classList.toggle('show', open);
    panel.innerHTML = '';
    if (!open) return;

    const head = document.createElement('div');
    head.className = 'ref-head';
    head.innerHTML = '<h3>Reference photo</h3>';
    const actions = document.createElement('div');
    actions.className = 'ref-actions';
    const mk = (label: string, title: string, fn: () => void) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.title = title;
      b.onclick = fn;
      actions.append(b);
    };
    if (ref) {
      mk('Replace', 'Pick another photo', choose);
      mk('Remove', 'Remove the photo', () => setReference(undefined));
    }
    mk('×', 'Close', () => { open = false; render(); });
    head.append(actions);
    panel.append(head);

    if (!ref) {
      const drop = document.createElement('button');
      drop.className = 'ref-drop';
      drop.innerHTML = `${CAMERA_ICON}<b>Drop a photo here</b><span>or paste it (⌘V) · click to choose</span>`;
      drop.onclick = choose;
      panel.append(drop);
    } else {
      const img = document.createElement('img');
      img.className = 'ref-img';
      img.src = ref.dataUrl;
      panel.append(img);
      const notes = document.createElement('textarea');
      notes.className = 'ref-notes';
      notes.placeholder = 'Notes: size, which glass goes where…';
      notes.value = ref.notes ?? '';
      notes.onchange = () => setReference({ ...ref, notes: notes.value.trim() || undefined });
      panel.append(notes);
    }
    const hint = document.createElement('p');
    hint.className = 'ref-hint';
    hint.innerHTML = 'Ask Claude to <i>“build the glasshouse from my reference photo”</i> — it reads this photo and your notes.';
    panel.append(hint);
  };

  toggle.addEventListener('click', () => { open = !open; render(); });

  // Drop anywhere on the viewport; paste anywhere outside text fields.
  viewportHost.addEventListener('dragover', (e) => {
    if (e.dataTransfer?.types.includes('Files')) {
      e.preventDefault();
      viewportHost.classList.add('dropping');
    }
  });
  viewportHost.addEventListener('dragleave', () => viewportHost.classList.remove('dropping'));
  viewportHost.addEventListener('drop', (e) => {
    viewportHost.classList.remove('dropping');
    const f = e.dataTransfer?.files?.[0];
    if (f) {
      e.preventDefault();
      load(f);
    }
  });
  window.addEventListener('paste', (e) => {
    const t = e.target as HTMLElement;
    if (t.matches?.('input, textarea')) return;
    const item = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith('image/'));
    const f = item?.getAsFile();
    if (f) {
      e.preventDefault();
      load(f, 'pasted image');
    }
  });

  store.on((c) => c.design && render());
  render();
}
