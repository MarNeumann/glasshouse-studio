import { WebSocketServer, type WebSocket } from 'ws';
import { type GlassDesign, parseDesign } from '@glasshouse/core';

export const BRIDGE_PORT = Number(process.env.GLASSHOUSE_BRIDGE_PORT ?? 7317);

type View = 'current' | 'iso' | 'front' | 'side' | 'top';

const LOCAL_ORIGIN = /^(https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?|tauri:\/\/localhost|https?:\/\/tauri\.localhost)$/;
/** Extra page origins allowed to connect, e.g. the GitHub Pages build: GLASSHOUSE_ALLOWED_ORIGINS=https://you.github.io */
const EXTRA_ORIGINS = (process.env.GLASSHOUSE_ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);

/**
 * Local WebSocket the Glasshouse editor connects to. The open editor is the source of truth:
 * when it connects, its design replaces ours; agent edits are pushed to it immediately.
 */
export class EditorBridge {
  private editor: WebSocket | null = null;
  private pending = new Map<string, (dataUrl: string) => void>();
  private seq = 0;
  status = 'starting';

  constructor(
    private getDesign: () => GlassDesign,
    private onEditorDesign: (d: GlassDesign) => void,
  ) {
    const wss = new WebSocketServer({ host: '127.0.0.1', port: BRIDGE_PORT });
    wss.on('listening', () => (this.status = `listening on ws://127.0.0.1:${BRIDGE_PORT}`));
    wss.on('error', (e: NodeJS.ErrnoException) => {
      this.status = e.code === 'EADDRINUSE' ? `port ${BRIDGE_PORT} busy (another glasshouse MCP server is running?) — working headless` : `bridge error: ${e.message}`;
      process.stderr.write(`[glasshouse-mcp] ${this.status}\n`);
    });
    wss.on('connection', (ws, req) => {
      // Only accept local editor pages / Tauri windows (blocks random websites from driving the bridge).
      const origin = req.headers.origin ?? '';
      if (origin && !LOCAL_ORIGIN.test(origin) && !EXTRA_ORIGINS.includes(origin)) {
        ws.close(1008, 'origin not allowed');
        return;
      }
      this.editor?.close();
      this.editor = ws;
      ws.on('message', (raw) => this.onMessage(String(raw)));
      ws.on('close', () => {
        if (this.editor === ws) this.editor = null;
      });
    });
  }

  get connected(): boolean {
    return this.editor?.readyState === 1;
  }

  private onMessage(raw: string) {
    let msg: { type: string; design?: unknown; id?: string; dataUrl?: string };
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if ((msg.type === 'hello' || msg.type === 'design') && msg.design) {
      let incoming: GlassDesign;
      try {
        incoming = parseDesign(msg.design);
      } catch {
        return;
      }
      // On (re)connect the newer design wins: the agent may have edited while the editor was away.
      if (msg.type === 'hello' && this.getDesign().updatedAt > incoming.updatedAt) this.push({ frame: true });
      else this.onEditorDesign(incoming);
    } else if (msg.type === 'screenshot' && msg.id && msg.dataUrl !== undefined) {
      this.pending.get(msg.id)?.(msg.dataUrl);
      this.pending.delete(msg.id);
    }
  }

  push(opts: { frame?: boolean; select?: string } = {}) {
    if (!this.connected) return;
    this.editor!.send(JSON.stringify({ type: 'set_design', design: this.getDesign(), ...opts }));
  }

  /** Click an element of the editor UI (CSS selector). */
  click(selector: string) {
    if (this.connected) this.editor!.send(JSON.stringify({ type: 'click', selector }));
    return this.connected;
  }

  /** Start the onboarding tour in the editor (optionally at a step). */
  tour(step = 0) {
    if (this.connected) this.editor!.send(JSON.stringify({ type: 'tour', step }));
    return this.connected;
  }

  /** Snapshot of the whole editor UI (desktop app only). */
  ui(timeoutMs = 12000): Promise<string | null> {
    if (!this.connected) return Promise.resolve(null);
    const id = `u${++this.seq}`;
    return new Promise((resolve) => {
      const timer = setTimeout(() => { this.pending.delete(id); resolve(null); }, timeoutMs);
      this.pending.set(id, (url) => { clearTimeout(timer); resolve(url || null); });
      this.editor!.send(JSON.stringify({ type: 'ui', id }));
    });
  }

  screenshot(view: View, mode?: 'schematic' | 'realistic', ambience?: string, roomRotation?: number, timeoutMs = 15000): Promise<string | null> {
    if (!this.connected) return Promise.resolve(null);
    const id = `s${++this.seq}`;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        resolve(null);
      }, timeoutMs);
      this.pending.set(id, (url) => {
        clearTimeout(timer);
        resolve(url);
      });
      this.editor!.send(JSON.stringify({ type: 'screenshot', id, view, mode, ambience, roomRotation }));
    });
  }
}
