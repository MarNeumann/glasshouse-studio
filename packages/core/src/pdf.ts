import {
  PDFDocument,
  type PDFFont,
  type PDFPage,
  StandardFonts,
  clip,
  closePath,
  endPath,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  rgb,
  setDashPattern,
  setLineWidth,
  setStrokingRgbColor,
  stroke,
} from 'pdf-lib';
import type { Vec2 } from './math.ts';
import { type FlatPiece, designStats, flattenDesign, glassUsage } from './flatten.ts';
import { glassById } from './glass.ts';
import type { SolvedDesign } from './types.ts';

export type PageSize = 'A4' | 'A3' | 'Letter';
export const PAGE_SIZES: Record<PageSize, [number, number]> = { A4: [210, 297], A3: [297, 420], Letter: [215.9, 279.4] };

export interface PdfOptions {
  /** A picture of the model for the cover (PNG or JPEG bytes). */
  cover?: Uint8Array;
  pageSize?: PageSize;
  /** One drawing per unique shape with a quantity (true, default) or every pane separately. */
  group?: boolean;
}

const MM = 72 / 25.4;
const MARGIN = 10;
const HEADER = 10;
const FOOTER = 14;
const GAP = 6;
const LABEL = 5;
const OVERLAP = 12;

interface Placement {
  piece: FlatPiece;
  index: number;
  x: number;
  /** Top edge measured downward from the top of the printable area. */
  top: number;
}

export async function exportPdf(solved: SolvedDesign, opts: PdfOptions = {}): Promise<Uint8Array> {
  const size = PAGE_SIZES[opts.pageSize ?? 'A4'];
  const [pw, ph] = size;
  const doc = await PDFDocument.create();
  doc.setTitle(`${solved.design.name} — cut sheets`);
  doc.setCreator('Glasshouse Studio');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const serif = await doc.embedFont(StandardFonts.TimesRomanBoldItalic);
  const pieces = flattenDesign(solved, { group: opts.group ?? true });

  const areaW = pw - 2 * MARGIN;
  const areaH = ph - 2 * MARGIN - HEADER - FOOTER;
  const areaTop = ph - MARGIN - HEADER; // mm from bottom

  // ---- cover + parts list
  await drawCover(doc, solved, pieces, size, { font, bold, serif }, opts.cover);
  const partsStart = doc.getPageCount();
  drawPartsList(doc, solved, pieces, size, { font, bold, serif });
  void partsStart;

  // ---- shelf packing
  const fits = (p: FlatPiece) => p.width <= areaW && p.height + LABEL <= areaH;
  const order = pieces.map((p, i) => ({ p, i })).sort((a, b) => b.p.height - a.p.height);
  const pages: Placement[][] = [];
  let page: Placement[] = [];
  let x = 0, top = 0, shelfH = 0;
  const oversized: { p: FlatPiece; i: number }[] = [];
  for (const { p, i } of order) {
    if (!fits(p)) {
      oversized.push({ p, i });
      continue;
    }
    const h = p.height + LABEL;
    if (x + p.width > areaW) {
      x = 0;
      top += shelfH + GAP;
      shelfH = 0;
    }
    if (top + h > areaH) {
      pages.push(page);
      page = [];
      x = 0; top = 0; shelfH = 0;
    }
    page.push({ piece: p, index: i, x, top });
    x += p.width + GAP;
    shelfH = Math.max(shelfH, h);
  }
  if (page.length) pages.push(page);

  for (const placements of pages) {
    const pg = doc.addPage([pw * MM, ph * MM]);
    for (const pl of placements) {
      const ox = MARGIN + pl.x;
      const oy = areaTop - pl.top - pl.piece.height; // bottom of the piece's box
      drawPiece(pg, pl.piece, ox, oy);
      drawLabel(pg, pl.piece, pl.index, ox, oy, font, bold);
      swatchDot(pg, pl.piece.glass, ox + pl.piece.width - 2.5, oy + pl.piece.height + 2.5, 1.6);
    }
  }

  // ---- oversized pieces tiled across several sheets
  for (const { p, i } of oversized) {
    const stepX = areaW - OVERLAP;
    const stepY = areaH - OVERLAP;
    const cols = Math.max(1, Math.ceil((p.width - OVERLAP) / stepX));
    const rows = Math.max(1, Math.ceil((p.height - OVERLAP) / stepY));
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const pg = doc.addPage([pw * MM, ph * MM]);
        const tx = c * stepX;
        const ty = r * stepY;
        pg.pushOperators(pushGraphicsState(), rectangle(MARGIN * MM, (areaTop - areaH) * MM, areaW * MM, areaH * MM), clip(), endPath());
        const ox = MARGIN - tx;
        const oy = areaTop - areaH - ty;
        drawPiece(pg, p, ox, oy);
        // Registration crosses on a 40 mm lattice in piece coordinates: they coincide on overlapping sheets.
        for (let gx = 0; gx <= p.width; gx += 40) {
          for (let gy = 0; gy <= p.height; gy += 40) {
            const px = ox + gx, py = oy + gy;
            if (px < MARGIN || px > MARGIN + areaW || py < areaTop - areaH || py > areaTop) continue;
            cross(pg, px, py);
          }
        }
        pg.pushOperators(popGraphicsState());
        pg.drawRectangle({ x: MARGIN * MM, y: (areaTop - areaH) * MM, width: areaW * MM, height: areaH * MM, borderColor: rgb(0.75, 0.75, 0.75), borderWidth: 0.4, borderDashArray: [3, 3] });
        pg.drawText(`#${i + 1}  ${p.ids.join(', ')}${p.ids.length > 1 ? `  (cut ×${p.ids.length})` : ''} — sheet ${r * cols + c + 1} of ${rows * cols} (row ${r + 1}, column ${c + 1}). Overlap ${OVERLAP} mm: tape sheets so the + marks line up.`, {
          x: MARGIN * MM, y: (areaTop + 1) * MM, size: 6.5, font, color: MUTED, maxWidth: areaW * MM,
        });
      }
    }
  }

  // ---- header / footer on every page but the cover
  const all = doc.getPages();
  all.forEach((pg, n) => {
    if (n === 0) return;
    pg.drawText(solved.design.name, { x: MARGIN * MM, y: (ph - MARGIN - 4.5) * MM, size: 12, font: serif, color: INK });
    const pn = `page ${n + 1} of ${all.length}`;
    pg.drawText(pn, { x: (pw - MARGIN) * MM - font.widthOfTextAtSize(pn, 8), y: (ph - MARGIN - 4) * MM, size: 8, font, color: MUTED });
    pg.drawLine({ start: { x: MARGIN * MM, y: (ph - MARGIN - 6) * MM }, end: { x: (pw - MARGIN) * MM, y: (ph - MARGIN - 6) * MM }, thickness: 0.8, color: TEAL });
    scaleBar(pg, MARGIN, MARGIN + 3, font);
    pg.drawText('Print at 100 % ("actual size"). Cut on the solid line — the dashed line is the design outline. The coloured dot shows the glass.', {
      x: (MARGIN + 60) * MM, y: (MARGIN + 4) * MM, size: 6.5, font, color: MUTED, maxWidth: (pw - 2 * MARGIN - 60) * MM,
    });
  });

  return doc.save();
}

function pathOps(pts: Vec2[], ox: number, oy: number) {
  const ops = [moveTo((ox + pts[0][0]) * MM, (oy + pts[0][1]) * MM)];
  for (let i = 1; i < pts.length; i++) ops.push(lineTo((ox + pts[i][0]) * MM, (oy + pts[i][1]) * MM));
  ops.push(closePath());
  return ops;
}

function drawPiece(pg: PDFPage, p: FlatPiece, ox: number, oy: number): void {
  pg.pushOperators(
    pushGraphicsState(),
    setStrokingRgbColor(0.6, 0.6, 0.6), setLineWidth(0.35), setDashPattern([2, 1.5], 0),
    ...pathOps(p.outline, ox, oy), stroke(),
    popGraphicsState(),
    pushGraphicsState(),
    setStrokingRgbColor(0, 0, 0), setLineWidth(0.7),
    ...pathOps(p.cut, ox, oy), stroke(),
    popGraphicsState(),
  );
}

function drawLabel(pg: PDFPage, p: FlatPiece, index: number, ox: number, oy: number, font: PDFFont, bold: PDFFont): void {
  const main = `#${index + 1}${p.ids.length > 1 ? ` ×${p.ids.length}` : ''}${p.kind === 'door' ? ' DOOR' : ''}`;
  const sub = `${glassById(p.glass).name} · ${p.ids.length > 3 ? `${p.ids.slice(0, 3).join(', ')} …` : p.ids.join(', ')}`;
  const cx = p.cut.reduce((s, q) => s + q[0], 0) / p.cut.length;
  const cy = p.cut.reduce((s, q) => s + q[1], 0) / p.cut.length;
  const wMain = bold.widthOfTextAtSize(main, 8) / MM;
  const wSub = font.widthOfTextAtSize(sub, 5.5) / MM;
  // Inside the piece when there's room, otherwise in the label strip under it.
  if (p.height > 14 && Math.max(wMain, wSub) < p.width * 0.6) {
    pg.drawText(main, { x: (ox + cx - wMain / 2) * MM, y: (oy + cy) * MM, size: 8, font: bold });
    pg.drawText(sub, { x: (ox + cx - wSub / 2) * MM, y: (oy + cy - 3) * MM, size: 5.5, font, color: rgb(0.3, 0.3, 0.3) });
  } else {
    pg.drawText(`${main}  ${sub}`, { x: ox * MM, y: (oy - 3.5) * MM, size: 6, font, maxWidth: Math.max(p.width, 30) * MM });
  }
}

function cross(pg: PDFPage, x: number, y: number): void {
  pg.pushOperators(
    pushGraphicsState(), setStrokingRgbColor(0.85, 0.1, 0.1), setLineWidth(0.4),
    moveTo((x - 3) * MM, y * MM), lineTo((x + 3) * MM, y * MM),
    moveTo(x * MM, (y - 3) * MM), lineTo(x * MM, (y + 3) * MM), stroke(),
    popGraphicsState(),
  );
}

function scaleBar(pg: PDFPage, x: number, y: number, font: PDFFont): void {
  const ops = [pushGraphicsState(), setLineWidth(0.5), setStrokingRgbColor(0, 0, 0), moveTo(x * MM, y * MM), lineTo((x + 50) * MM, y * MM)];
  for (let t = 0; t <= 50; t += 10) ops.push(moveTo((x + t) * MM, y * MM), lineTo((x + t) * MM, (y + (t % 50 === 0 ? 2.5 : 1.5)) * MM));
  ops.push(stroke(), popGraphicsState());
  pg.pushOperators(...ops);
  pg.drawText('50 mm', { x: (x + 52) * MM, y: (y - 0.6) * MM, size: 6, font });
}

// ---------------------------------------------------------------- theme

const INK = rgb(0.33, 0.25, 0.17);
const MUTED = rgb(0.6, 0.53, 0.44);
const CREAM = rgb(0.985, 0.965, 0.925);
const CARD = rgb(1, 0.993, 0.972);
const LINE = rgb(0.9, 0.86, 0.78);
const TEAL = rgb(0.18, 0.7, 0.62);
const TINTS = [rgb(0.88, 0.96, 0.93), rgb(0.99, 0.95, 0.81), rgb(1, 0.9, 0.93), rgb(0.87, 0.94, 0.98)];

function hexRgb(hex: string) {
  const v = parseInt(hex.replace('#', ''), 16);
  return rgb(((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255);
}

/** Rounded rectangle; (x, y) = bottom-left in mm. */
function roundRect(pg: PDFPage, x: number, y: number, w: number, h: number, r: number, o: { color?: ReturnType<typeof rgb>; border?: ReturnType<typeof rgb>; borderWidth?: number }) {
  const W = w * MM, H = h * MM, R = Math.min(r * MM, W / 2, H / 2);
  const path = `M ${R} 0 H ${W - R} Q ${W} 0 ${W} ${R} V ${H - R} Q ${W} ${H} ${W - R} ${H} H ${R} Q 0 ${H} 0 ${H - R} V ${R} Q 0 0 ${R} 0 Z`;
  pg.drawSvgPath(path, { x: x * MM, y: (y + h) * MM, color: o.color, borderColor: o.border, borderWidth: o.borderWidth ?? (o.border ? 0.8 : 0) });
}

/** Glass colour dot (two halves for streaky / wispy / baroque glass). */
function swatchDot(pg: PDFPage, glassId: string, cx: number, cy: number, r: number) {
  const g = glassById(glassId);
  pg.drawCircle({ x: cx * MM, y: cy * MM, size: r * MM, color: hexRgb(g.color), borderColor: rgb(0.45, 0.38, 0.3), borderWidth: 0.4 });
  if (g.color2) {
    const R = r * MM;
    pg.drawSvgPath(`M 0 ${-R} A ${R} ${R} 0 0 1 0 ${R} Z`, { x: cx * MM, y: cy * MM, color: hexRgb(g.color2) });
  }
}

async function drawCover(doc: PDFDocument, solved: SolvedDesign, pieces: FlatPiece[], size: [number, number], f: { font: PDFFont; bold: PDFFont; serif: PDFFont }, cover?: Uint8Array) {
  const [pw, ph] = size;
  const pg = doc.addPage([pw * MM, ph * MM]);
  const st = designStats(solved);
  const s = solved.design.settings;
  pg.drawRectangle({ x: 0, y: 0, width: pw * MM, height: ph * MM, color: CREAM });
  // soft dotted texture
  for (let y = 6; y < ph; y += 7) for (let x = 6 + ((y / 7) % 2) * 3.5; x < pw; x += 7) pg.drawCircle({ x: x * MM, y: y * MM, size: 0.25 * MM, color: rgb(0.93, 0.9, 0.83) });

  const M = 16;
  let y = ph - 22;
  const kicker = 'STAINED-GLASS TERRARIUM  ·  CUT SHEETS';
  pg.drawText(kicker, { x: M * MM, y: y * MM, size: 8, font: f.bold, color: TEAL });
  y -= 13;
  pg.drawText(solved.design.name, { x: M * MM, y: y * MM, size: 30, font: f.serif, color: INK, maxWidth: (pw - 2 * M) * MM });

  // The render, mounted like a photo.
  y -= 8;
  const boxW = pw - 2 * M;
  let boxH = 112;
  if (cover) {
    const isPng = cover[0] === 0x89 && cover[1] === 0x50;
    const img = isPng ? await doc.embedPng(cover) : await doc.embedJpg(cover);
    boxH = Math.min(122, ((boxW - 8) * img.height) / img.width + 8);
    roundRect(pg, M + 1.2, y - boxH - 1.6, boxW, boxH, 6, { color: rgb(0.88, 0.84, 0.75) });
    roundRect(pg, M, y - boxH, boxW, boxH, 6, { color: CARD, border: LINE });
    const iw = boxW - 8, ih = boxH - 8;
    const k = Math.min(iw / img.width, ih / img.height);
    const dw = img.width * k, dh = img.height * k;
    pg.drawImage(img, { x: (M + 4 + (iw - dw) / 2) * MM, y: (y - boxH + 4 + (ih - dh) / 2) * MM, width: dw * MM, height: dh * MM });
  } else {
    boxH = 0;
  }
  y -= boxH + 10;

  // Stat chips.
  const chips: [string, string][] = [
    [`${(st.size.w / 10).toFixed(0)}×${(st.size.d / 10).toFixed(0)}×${(st.size.h / 10).toFixed(0)} cm`, 'size (W × D × H)'],
    [String(st.panes), 'glass pieces'],
    [String(st.uniquePieces), 'different shapes'],
    [`${st.jointLength.toFixed(1)} m`, 'of lead / foil'],
  ];
  const cw = (boxW - 3 * 4) / 4;
  chips.forEach(([v, l], i) => {
    const x = M + i * (cw + 4);
    roundRect(pg, x, y - 17, cw, 17, 4, { color: TINTS[i] });
    pg.drawText(v, { x: (x + 4) * MM, y: (y - 8) * MM, size: 12, font: f.bold, color: INK });
    pg.drawText(l, { x: (x + 4) * MM, y: (y - 13.5) * MM, size: 7, font: f.font, color: MUTED });
  });
  y -= 27;

  // Glass shopping list + how-to, side by side.
  const colW = (boxW - 6) / 2;
  const usage = glassUsage(pieces);
  const listH = Math.max(38, 14 + usage.length * 7);
  roundRect(pg, M, y - listH, colW, listH, 5, { color: CARD, border: LINE });
  pg.drawText('Glass you will need', { x: (M + 5) * MM, y: (y - 8) * MM, size: 12, font: f.serif, color: INK });
  usage.forEach((u, i) => {
    const ry = y - 16 - i * 7;
    swatchDot(pg, u.glass, M + 7, ry + 1.2, 2);
    pg.drawText(u.name, { x: (M + 12) * MM, y: ry * MM, size: 8.5, font: f.bold, color: INK });
    const right = `${(u.area * 1e4).toFixed(0)} cm²  ·  ${u.pieces}×`;
    pg.drawText(right, { x: (M + colW - 5) * MM - f.font.widthOfTextAtSize(right, 8), y: ry * MM, size: 8, font: f.font, color: MUTED });
  });
  const hx = M + colW + 6;
  roundRect(pg, hx, y - listH, colW, listH, 5, { color: CARD, border: LINE });
  pg.drawText('How to use these sheets', { x: (hx + 5) * MM, y: (y - 8) * MM, size: 12, font: f.serif, color: INK });
  const steps = [
    'Print at 100 % and check the 50 mm ruler.',
    'Cut on the solid line (dashed = outline).',
    '×3 next to a piece: cut it three times.',
    `Glass ${s.glassThickness} mm, joint ${s.jointWidth} mm (taken off).`,
  ];
  steps.forEach((t, i) => {
    const ry = y - 16 - i * 7;
    pg.drawCircle({ x: (hx + 7) * MM, y: (ry + 1.2) * MM, size: 2.2 * MM, color: TEAL });
    pg.drawText(String(i + 1), { x: (hx + 6.2) * MM, y: (ry + 0.1) * MM, size: 7, font: f.bold, color: rgb(1, 1, 1) });
    pg.drawText(t, { x: (hx + 12) * MM, y: ry * MM, size: 7.5, font: f.font, color: INK, maxWidth: (colW - 16) * MM });
  });

  const foot = `Made with Glasshouse Studio  ·  ${new Date(solved.design.updatedAt || Date.now()).toLocaleDateString('en-GB')}`;
  pg.drawText(foot, { x: (pw / 2) * MM - f.font.widthOfTextAtSize(foot, 8) / 2, y: 12 * MM, size: 8, font: f.font, color: MUTED });
}

function drawPartsList(doc: PDFDocument, solved: SolvedDesign, pieces: FlatPiece[], size: [number, number], f: { font: PDFFont; bold: PDFFont; serif: PDFFont }): void {
  const [pw, ph] = size;
  let pg = doc.addPage([pw * MM, ph * MM]);
  let y = ph - MARGIN - HEADER - 8;
  pg.drawText('Parts list', { x: MARGIN * MM, y: y * MM, size: 20, font: f.serif, color: INK });
  y -= 10;
  const cols = [MARGIN + 3, MARGIN + 13, MARGIN + 23, MARGIN + 38, MARGIN + 64, MARGIN + 104];
  const header = ['#', 'Qty', 'Kind', 'Size (mm)', 'Glass', 'Pane ids'];
  const headerRow = () => {
    roundRect(pg, MARGIN, y - 2.2, pw - 2 * MARGIN, 7, 3.5, { color: TINTS[0] });
    header.forEach((h, i) => pg.drawText(h, { x: cols[i] * MM, y: y * MM, size: 8, font: f.bold, color: INK }));
    y -= 7.5;
  };
  headerRow();
  const idsW = (pw - MARGIN - cols[5] - 2) * MM;
  pieces.forEach((p, i) => {
    const idsText = p.ids.join(', ');
    const lines = Math.max(1, Math.ceil(f.font.widthOfTextAtSize(idsText, 7) / idsW));
    const rowH = 4 + lines * 3;
    if (y - rowH < MARGIN + FOOTER + 4) {
      pg = doc.addPage([pw * MM, ph * MM]);
      y = ph - MARGIN - HEADER - 8;
      headerRow();
    }
    if (i % 2 === 0) roundRect(pg, MARGIN, y - rowH + 3.2, pw - 2 * MARGIN, rowH, 2.5, { color: CREAM });
    const row = [`${i + 1}`, `${p.ids.length}`, p.kind, `${p.width.toFixed(1)} × ${p.height.toFixed(1)}`];
    row.forEach((t, c) => pg.drawText(t, { x: cols[c] * MM, y: y * MM, size: 8, font: c === 0 ? f.bold : f.font, color: INK }));
    swatchDot(pg, p.glass, cols[4] + 1.6, y + 1, 1.6);
    pg.drawText(glassById(p.glass).name, { x: (cols[4] + 5) * MM, y: y * MM, size: 7.5, font: f.font, color: INK });
    pg.drawText(idsText, { x: cols[5] * MM, y: y * MM, size: 7, font: f.font, color: MUTED, maxWidth: idsW, lineHeight: 8.5 });
    y -= rowH;
  });
  const warnings = [...solved.warnings, ...pieces.flatMap((p) => p.warnings)];
  if (warnings.length) {
    y -= 4;
    pg.drawText('Good to know', { x: MARGIN * MM, y: y * MM, size: 12, font: f.serif, color: INK });
    y -= 6;
    for (const w of warnings.slice(0, 20)) {
      pg.drawText(`•  ${w}`, { x: MARGIN * MM, y: y * MM, size: 7.5, font: f.font, color: INK, maxWidth: (pw - 2 * MARGIN) * MM });
      y -= 4.5;
    }
  }
}
