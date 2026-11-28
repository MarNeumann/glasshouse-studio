import { parseDesign } from '@glasshouse/core';
import type { Store } from './store.ts';
import type { Viewport } from './viewport.ts';

/** Port the glasshouse MCP server listens on for the editor (see packages/mcp). */
export const BRIDGE_PORT = 7317;

type ServerMsg =
  | { type: 'set_design'; design: unknown; frame?: boolean; select?: string }
  | { type: 'screenshot'; id: string; view?: 'current' | 'iso' | 'front' | 'side' | 'top'; mode?: 'schematic' | 'realistic'; ambience?: string; roomRotation?: number }
  | { type: 'select'; id: string | null }
  | { type: 'ui'; id: string }
  | { type: 'tour'; step?: number }
  | { type: 'click'; selector: string };

/**
 * Keeps the editor in sync with a locally running MCP server so an agent can edit the
 * design while you watch. Silently retries; harmless when no server is running.
 */
export function startBridge(store: Store, viewport: Viewport, onStatus: (connected: boolean) => void) {
  let ws: WebSocket | null = null;
  let retry = 0;

  const send = (msg: unknown) => {
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  };

  const connect = () => {
    try {
      ws = new WebSocket(`ws://127.0.0.1:${BRIDGE_PORT}/editor`);
    } catch {
      schedule();
      return;
    }
    ws.onopen = () => {
      retry = 0;
      onStatus(true);
      send({ type: 'hello', design: store.design });
    };
    ws.onclose = () => {
      onStatus(false);
      schedule();
    };
    ws.onerror = () => ws?.close();
    ws.onmessage = async (ev) => {
      let msg: ServerMsg;
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      if (msg.type === 'set_design') {
        try {
          const d = parseDesign(msg.design);
          store.set(d, { commit: true, source: 'remote', frame: msg.frame });
          if (msg.select !== undefined) store.select(msg.select);
        } catch (e) {
          send({ type: 'error', message: (e as Error).message });
        }
      } else if (msg.type === 'ui') {
        // Snapshot of the whole UI, taken natively by the webview (works even if the window is on another Space).
        try {
          const { invoke } = await import('@tauri-apps/api/core');
          send({ type: 'screenshot', id: msg.id, dataUrl: await invoke<string>('ui_snapshot') });
        } catch (e) {
          send({ type: 'screenshot', id: msg.id, dataUrl: '', error: String(e) });
        }
      } else if (msg.type === 'click') {
        document.querySelector<HTMLElement>(msg.selector)?.click();
      } else if (msg.type === 'tour') {
        window.dispatchEvent(new CustomEvent('glasshouse:tour-preview', { detail: msg.step ?? 0 }));
      } else if (msg.type === 'select') {
        store.select(msg.id);
      } else if (msg.type === 'screenshot') {
        send({ type: 'screenshot', id: msg.id, dataUrl: await viewport.screenshotView(msg.view ?? 'current', msg.mode, msg.ambience, msg.roomRotation === undefined ? {} : { rotation: msg.roomRotation }) });
      }
    };
  };

  const schedule = () => {
    retry = Math.min(retry + 1, 3);
    setTimeout(connect, 1000 * retry);
  };

  // Push every finished user edit to the server (remote-originated changes are not echoed).
  store.on((c) => {
    if (c.design && c.commit && c.source !== 'remote') send({ type: 'design', design: store.design });
  });

  connect();
}
