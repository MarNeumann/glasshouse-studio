import { type PDFPage, type PDFFont, lineTo, moveTo, popGraphicsState, pushGraphicsState, rgb, setLineWidth, setStrokingRgbColor, stroke } from 'pdf-lib';
import { glassById } from './glass.ts';

/** Shared look of the PDF exports (cut sheets, paper model). Coordinates in mm unless noted. */

export const MM = 72 / 25.4;

// ---------------------------------------------------------------- theme

export const INK = rgb(0.33, 0.25, 0.17);
export const MUTED = rgb(0.6, 0.53, 0.44);
export const CREAM = rgb(0.985, 0.965, 0.925);
export const CARD = rgb(1, 0.993, 0.972);
export const LINE = rgb(0.9, 0.86, 0.78);
export const TEAL = rgb(0.18, 0.7, 0.62);
export const TINTS = [rgb(0.88, 0.96, 0.93), rgb(0.99, 0.95, 0.81), rgb(1, 0.9, 0.93), rgb(0.87, 0.94, 0.98)];

export function hexRgb(hex: string) {
  const v = parseInt(hex.replace('#', ''), 16);
  return rgb(((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255);
}

/** Rounded rectangle; (x, y) = bottom-left in mm. */
export function roundRect(pg: PDFPage, x: number, y: number, w: number, h: number, r: number, o: { color?: ReturnType<typeof rgb>; border?: ReturnType<typeof rgb>; borderWidth?: number }) {
  const W = w * MM, H = h * MM, R = Math.min(r * MM, W / 2, H / 2);
  const path = `M ${R} 0 H ${W - R} Q ${W} 0 ${W} ${R} V ${H - R} Q ${W} ${H} ${W - R} ${H} H ${R} Q 0 ${H} 0 ${H - R} V ${R} Q 0 0 ${R} 0 Z`;
  pg.drawSvgPath(path, { x: x * MM, y: (y + h) * MM, color: o.color, borderColor: o.border, borderWidth: o.borderWidth ?? (o.border ? 0.8 : 0) });
}

/** Glass colour dot (two halves for streaky / wispy / baroque glass). */
export function swatchDot(pg: PDFPage, glassId: string, cx: number, cy: number, r: number) {
  const g = glassById(glassId);
  pg.drawCircle({ x: cx * MM, y: cy * MM, size: r * MM, color: hexRgb(g.color), borderColor: rgb(0.45, 0.38, 0.3), borderWidth: 0.4 });
  if (g.color2) {
    const R = r * MM;
    pg.drawSvgPath(`M 0 ${-R} A ${R} ${R} 0 0 1 0 ${R} Z`, { x: cx * MM, y: cy * MM, color: hexRgb(g.color2) });
  }
}

export function scaleBar(pg: PDFPage, x: number, y: number, font: PDFFont): void {
  const ops = [pushGraphicsState(), setLineWidth(0.5), setStrokingRgbColor(0, 0, 0), moveTo(x * MM, y * MM), lineTo((x + 50) * MM, y * MM)];
  for (let t = 0; t <= 50; t += 10) ops.push(moveTo((x + t) * MM, y * MM), lineTo((x + t) * MM, (y + (t % 50 === 0 ? 2.5 : 1.5)) * MM));
  ops.push(stroke(), popGraphicsState());
  pg.pushOperators(...ops);
  pg.drawText('50 mm', { x: (x + 52) * MM, y: (y - 0.6) * MM, size: 6, font });
}


/** 0.5 → "1:2", 1 → "1:1", 2 → "2:1". */
export function scaleLabel(s: number): string {
  return s >= 1 ? `${+s.toFixed(2)}:1` : `1:${+(1 / s).toFixed(2)}`;
}

/** "4.5 mm" without trailing zeros. */
export const mmText = (v: number) => `${+v.toFixed(2)} mm`;
