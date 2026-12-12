import { type GlassDesign, parseDesign } from '@glasshouse/core';

export const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

const slug = (s: string) => s.trim().replace(/[^\w\- ]+/g, '').replace(/\s+/g, '-').toLowerCase() || 'glasshouse';

function download(data: BlobPart, filename: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Returns the saved path/filename, or null if the user cancelled. */
export async function saveDesignFile(design: GlassDesign): Promise<string | null> {
  const json = JSON.stringify(design, null, 2);
  const name = `${slug(design.name)}.glasshouse.json`;
  if (isTauri) {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const { writeTextFile } = await import('@tauri-apps/plugin-fs');
    const path = await save({ defaultPath: name, filters: [{ name: 'Glasshouse design', extensions: ['json'] }] });
    if (!path) return null;
    await writeTextFile(path, json);
    return path;
  }
  download(json, name, 'application/json');
  return name;
}

export async function openDesignFile(): Promise<GlassDesign | null> {
  if (isTauri) {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const { readTextFile } = await import('@tauri-apps/plugin-fs');
    const path = await open({ multiple: false, filters: [{ name: 'Glasshouse design', extensions: ['json'] }] });
    if (!path || Array.isArray(path)) return null;
    return parseDesign(await readTextFile(path));
  }
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return resolve(null);
      try {
        resolve(parseDesign(await f.text()));
      } catch (e) {
        reject(e);
      }
    };
    input.click();
  });
}

export async function savePdfFile(bytes: Uint8Array, designName: string, suffix = 'cut-sheets'): Promise<string | null> {
  const name = `${slug(designName)}-${suffix}.pdf`;
  if (isTauri) {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const { writeFile } = await import('@tauri-apps/plugin-fs');
    const path = await save({ defaultPath: name, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (!path) return null;
    await writeFile(path, bytes);
    return path;
  }
  download(bytes.slice().buffer as ArrayBuffer, name, 'application/pdf');
  return name;
}
