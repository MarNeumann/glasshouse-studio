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
  const pieces = flattenDesign(solved, { group: opts.group ?? true });

  const areaW = pw - 2 * MARGIN;
  const areaH = ph - 2 * MARGIN - HEADER - FOOTER;
  const areaTop = ph - MARGIN - HEADER; // mm from bottom

  // ---- parts list
  drawPartsList(doc, solved, pieces, size, font, bold);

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
          x: MARGIN * MM, y: (areaTop + 3) * MM, size: 7, font, color: rgb(0.2, 0.2, 0.2), maxWidth: areaW * MM,
        });
      }
    }
  }

  // ---- header / footer on every page
  const all = doc.getPages();
  all.forEach((pg, n) => {
    pg.drawText(solved.design.name, { x: MARGIN * MM, y: (ph - MARGIN - 4) * MM, size: 9, font: bold });
    pg.drawText(`Page ${n + 1} / ${all.length}`, { x: (pw - MARGIN - 22) * MM, y: (ph - MARGIN - 4) * MM, size: 8, font });
    scaleBar(pg, MARGIN, MARGIN + 3, font);
    pg.drawText('Print at 100 % / "actual size". Solid line = cut line (joint allowance removed). Dashed = design outline.', {
      x: (MARGIN + 60) * MM, y: (MARGIN + 4) * MM, size: 6.5, font, color: rgb(0.35, 0.35, 0.35), maxWidth: (pw - 2 * MARGIN - 60) * MM,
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

function drawPartsList(doc: PDFDocument, solved: SolvedDesign, pieces: FlatPiece[], size: [number, number], font: PDFFont, bold: PDFFont): void {
  const [pw, ph] = size;
  const st = designStats(solved);
  const s = solved.design.settings;
  let pg = doc.addPage([pw * MM, ph * MM]);
  let y = ph - MARGIN - HEADER - 6;
  const line = (text: string, sz = 9, f = font, x = MARGIN) => {
    pg.drawText(text, { x: x * MM, y: y * MM, size: sz, font: f });
  };
  line('Parts list', 16, bold);
  y -= 9;
  line(`Overall size ${st.size.w.toFixed(0)} × ${st.size.d.toFixed(0)} × ${st.size.h.toFixed(0)} mm (W × D × H)   ·   ${st.panes} panes, ${st.uniquePieces} distinct shapes`);
  y -= 5;
  line(`Glass ${st.glassArea.toFixed(3)} m² at ${s.glassThickness} mm   ·   joints ${st.jointLength.toFixed(2)} m   ·   joint allowance ${s.jointWidth} mm (cut lines inset ${(s.jointWidth / 2).toFixed(2)} mm)`);
  y -= 10;
  for (const u of glassUsage(pieces)) {
    line(`${u.name}: ${(u.area * 1e4).toFixed(0)} cm² in ${u.pieces} pieces`, 8.5);
    y -= 4.5;
  }
  y -= 5;
  const cols = [MARGIN, MARGIN + 10, MARGIN + 20, MARGIN + 34, MARGIN + 58, MARGIN + 90];
  const header = ['#', 'Qty', 'Kind', 'Size (mm)', 'Glass', 'Pane ids'];
  header.forEach((h, i) => pg.drawText(h, { x: cols[i] * MM, y: y * MM, size: 8, font: bold }));
  y -= 5;
  pieces.forEach((p, i) => {
    if (y < MARGIN + FOOTER + 4) {
      pg = doc.addPage([pw * MM, ph * MM]);
      y = ph - MARGIN - HEADER - 6;
    }
    const row = [`${i + 1}`, `${p.ids.length}`, p.kind, `${p.width.toFixed(1)} × ${p.height.toFixed(1)}`, glassById(p.glass).name];
    row.forEach((t, c) => pg.drawText(t, { x: cols[c] * MM, y: y * MM, size: c === 4 ? 7 : 8, font }));
    pg.drawText(p.ids.join(', '), { x: cols[5] * MM, y: y * MM, size: 7, font, maxWidth: (pw - MARGIN - cols[5]) * MM, lineHeight: 8 });
    const extraLines = Math.floor(font.widthOfTextAtSize(p.ids.join(', '), 7) / ((pw - MARGIN - cols[5]) * MM));
    y -= 4.5 + extraLines * 2.9;
  });
  const warnings = [...solved.warnings, ...pieces.flatMap((p) => p.warnings)];
  if (warnings.length) {
    y -= 4;
    line('Warnings', 10, bold);
    y -= 5;
    for (const w of warnings.slice(0, 20)) {
      line(`• ${w}`, 7.5);
      y -= 4;
    }
  }
}
