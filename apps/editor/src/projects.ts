import { type GlassDesign, parseDesign } from '@glasshouse/core';

/** A saved project: the design plus a rendered thumbnail. Stored in IndexedDB (designs can carry photos). */
export interface Project {
  id: string;
  name: string;
  design: GlassDesign;
  /** JPEG data URL of the pretty view. */
  thumb?: string;
  /** Example id it was started from, if any. */
  example?: string;
  createdAt: number;
  updatedAt: number;
}

const DB = 'glasshouse';
const STORE = 'projects';
let dbp: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  dbp ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const r = fn(d.transaction(STORE, mode).objectStore(STORE));
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export async function listProjects(): Promise<Project[]> {
  const all = (await tx<Project[]>('readonly', (s) => s.getAll())) ?? [];
  return all.sort((a, b) => b.updatedAt - a.updatedAt);
}

export const getProject = (id: string) => tx<Project | undefined>('readonly', (s) => s.get(id));
export const putProject = (p: Project) => tx('readwrite', (s) => s.put(p)).then(() => p);
export const deleteProject = (id: string) => tx('readwrite', (s) => s.delete(id)).then(() => undefined);

export function newProjectId(): string {
  return `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

/** First run after the project picker was introduced: the design that used to live in localStorage becomes a project. */
export async function migrateLegacyDesign(): Promise<void> {
  if (localStorage.getItem('glasshouse.migrated.v1')) return;
  const raw = localStorage.getItem('glasshouse.design.v1');
  if (raw && (await listProjects()).length === 0) {
    try {
      const design = parseDesign(raw);
      if (design.modules.length) {
        await putProject({ id: newProjectId(), name: design.name, design, createdAt: Date.now(), updatedAt: design.updatedAt || Date.now() });
      }
    } catch {
      /* unreadable old design: skip */
    }
  }
  localStorage.setItem('glasshouse.migrated.v1', '1');
}

export function timeAgo(t: number): string {
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.round(s / 86400)} days ago`;
  return new Date(t).toLocaleDateString();
}
