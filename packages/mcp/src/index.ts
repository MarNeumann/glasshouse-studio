#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import {
  type GlassDesign,
  type ModuleNode,
  type ParamSpec,
  CAME_COLORS,
  EXAMPLES,
  GLASS_LIBRARY,
  PAGE_SIZES,
  PRESETS,
  paintPanes,
  SPECS,
  createDesign,
  createModule,
  defaultDesign,
  designStats,
  exportPdf,
  exportPapercraft,
  unfoldDesign,
  flattenDesign,
  glassUsage,
  normalizeParams,
  parseDesign,
  removeModule,
  solveDesign,
} from '@glasshouse/core';
import { EditorBridge } from './bridge.ts';
import { renderPng } from './render.ts';

// updatedAt 0: until the agent edits something, an editor that connects keeps its own design.
let design: GlassDesign = { ...defaultDesign(), updatedAt: 0 };
const bridge = new EditorBridge(() => design, (d) => (design = d));

const server = new McpServer(
  { name: 'glasshouse', version: '0.1.0' },
  {
    instructions:
      'Design glass terrariums / glasshouses for Glasshouse Studio. A design is a tree of parametric modules: ' +
      '"body" (walls on a rect or regular-polygon footprint) and "roof" (pyramid, hip, gable, dome, barrel). Modules stack: ' +
      'a module with `parent` sits on its parent\'s top opening. Call get_catalog first, then build with add_module / update_module, ' +
      'and check your work with render_preview (compare it with the reference image the user gave you). All lengths are mm. ' +
      'If the user has put a reference photo into the editor, get_reference_image returns it with their notes — that is the starting point for auto-modelling. ' +
      'Assign stained glass with paint_glass (whole rows or modules at once) and set the came colour with set_settings. ' +
      'Edits appear live in the Glasshouse editor when it is open.',
  },
);

// ------------------------------------------------------------------ helpers

const text = (s: string) => ({ content: [{ type: 'text' as const, text: s }] });
const fail = (s: string) => ({ content: [{ type: 'text' as const, text: s }], isError: true });

function summary(): string {
  const solved = solveDesign(design);
  const st = designStats(solved);
  const lines = [
    `"${design.name}": ${st.size.w.toFixed(0)} × ${st.size.d.toFixed(0)} × ${st.size.h.toFixed(0)} mm (W×D×H), ${st.panes} panes, ${st.uniquePieces} distinct shapes, ${(st.glassArea * 1e4).toFixed(0)} cm² glass.`,
    `Editor: ${bridge.connected ? 'connected (changes are live)' : 'not connected'}. Reference image: ${design.reference ? 'yes (get_reference_image)' : 'none'}.`,
    `Came: ${design.settings.cameColor}, ${design.settings.cameWidth} mm. Glass: ${glassUsage(flattenDesign(solved)).map((u) => `${u.glass} ${(u.area * 1e4).toFixed(0)} cm²`).join(', ') || '—'}.`,
    'Modules:',
  ];
  for (const m of solved.modules) {
    const parent = m.node.parent ? solved.modules.find((x) => x.node.id === m.node.parent)?.code : null;
    const p = Object.entries(m.node.params)
      .filter(([k]) => SPECS[m.node.type].find((s) => s.key === k && (!s.when || s.when(m.node.params, m.node))))
      .map(([k, v]) => `${k}=${v}`)
      .join(' ');
    lines.push(
      `  ${m.code} id=${m.node.id} "${m.node.name}" ${m.node.type} ${parent ? `on ${parent}` : `at (${m.node.position.join(', ')}) rot ${m.node.rotation}°`} ` +
        `· base y=${m.base.y.toFixed(0)}..top y=${m.top.y.toFixed(0)} · top ${m.topClosed ? 'closed' : 'open'} · ${m.panes.length} panes\n     ${p}`,
    );
  }
  if (solved.warnings.length) lines.push('Warnings:', ...solved.warnings.map((w) => `  ⚠ ${w}`));
  return lines.join('\n');
}

/** Accept a module id or its code (B1, R2 …). */
function findModule(ref: string): ModuleNode | undefined {
  const byId = design.modules.find((m) => m.id === ref);
  if (byId) return byId;
  const solved = solveDesign(design);
  return solved.modules.find((m) => m.code.toLowerCase() === ref.toLowerCase())?.node;
}

function commit(d: GlassDesign, opts: { frame?: boolean; select?: string } = {}) {
  design = { ...d, updatedAt: Date.now() };
  bridge.push(opts);
}

function describeSpec(s: ParamSpec): string {
  const range = s.kind === 'number' ? ` ${s.min}…${s.max}${s.unit ? ' ' + s.unit : ''}${s.int ? ' (integer)' : ''}` : s.kind === 'enum' ? ` one of ${s.options.join(' | ')}` : ' true/false';
  return `  - ${s.key}:${range}, default ${JSON.stringify(s.default)} — ${s.help}`;
}

const paramsSchema = z
  .record(z.string(), z.union([z.number(), z.string(), z.boolean()]))
  .describe('Module parameters (see get_catalog). Unknown keys are ignored; numbers are clamped to range.');

// ------------------------------------------------------------------ tools

server.registerTool(
  'get_catalog',
  { description: 'Module types, every parameter with range and meaning, presets, and tips for turning a reference photo into modules.', annotations: { readOnlyHint: true } },
  async () =>
    text(
      [
        'MODULE TYPES',
        'body — vertical (or tapered) walls. Root bodies stand on the ground and define a footprint; stacked bodies inherit the opening they sit on (scaled by `scale`).',
        ...SPECS.body.map(describeSpec),
        '',
        'roof — sits on a body (or stands on the ground with its own footprint).',
        ...SPECS.roof.map(describeSpec),
        '',
        'PRESETS (new_design preset=…):',
        ...PRESETS.map((p) => `  - ${p.id}: ${p.name} — ${p.description}`),
        'EXAMPLES rebuilt from reference photos (new_design example=…, photo attached):',
        ...EXAMPLES.map((e) => `  - ${e.id}: ${e.name} — ${e.description}`),
        '',
        'TIPS FOR MATCHING A REFERENCE IMAGE',
        '  1. Count the sides of the footprint (rect vs 6/8-gon) and estimate overall width/height ratios; pick a believable real size (tabletop terrariums are ~250–500 mm wide).',
        '  2. Count horizontal rows and vertical columns of panes per wall face; a differently coloured bottom row → baseBand.',
        '  3. Roof: pointed → pyramid; ridge + sloped ends → hip; ridge + vertical triangular ends → gable; rounded → dome (polygon) or barrel (rect). A flared skirt → overhang + eaveDrop.',
        '  4. Towers / lanterns: give the roof below a topRatio > 0 (open top), add a body with parent = that roof, then a roof on it.',
        '  5. Several wings side by side: separate root modules with position/rotation (they are not joined; joints between intersecting volumes are not modelled yet).',
        '  6. Always check with render_preview (front + iso) and compare proportions with the reference before finishing.',
        '',
        'GLASS (paint_glass glass=…):',
        ...GLASS_LIBRARY.map((g) => `  - ${g.id}: ${g.name} (${g.kind}, ${g.surface} surface, ${g.color}${g.color2 ? ' / ' + g.color2 : ''})`),
        `CAME COLOURS (set_settings cameColor=…): ${CAME_COLORS.map((c) => `${c.id} (${c.name})`).join(', ')}`,
        '  Arches: a body with archRow = n curves the top edge of row n in every face (round / pointed / swag). Rows count from the bottom and include baseBand / topBand rows.',
        '',
        `SETTINGS: jointWidth (mm gap for foil/came, cut lines inset by half), glassThickness (mm, standard), thicknessByGlass (mm per glass id where it differs). PDF page sizes: ${Object.keys(PAGE_SIZES).join(', ')}.`,
      ].join('\n'),
    ),
);

server.registerTool(
  'get_design',
  { description: 'Summary of the current design (modules with codes, ids, params, size, warnings). Set json=true for the raw document.', inputSchema: { json: z.boolean().optional() }, annotations: { readOnlyHint: true } },
  async ({ json }) =>
    text(json
      ? JSON.stringify({ ...design, reference: design.reference ? { ...design.reference, dataUrl: '<image omitted — use get_reference_image>' } : undefined }, null, 2)
      : summary()),
);

server.registerTool(
  'new_design',
  {
    description: 'Start a new design, empty or from a preset. Replaces the current design (the editor keeps undo history).',
    inputSchema: {
      name: z.string().optional(),
      preset: z.enum(PRESETS.map((p) => p.id) as [string, ...string[]]).optional(),
      example: z.enum(EXAMPLES.map((e) => e.id) as [string, ...string[]]).optional().describe('Start from an example rebuilt from a reference photo (the photo is attached).'),
    },
  },
  async ({ name, preset, example }) => {
    const ex = example ? EXAMPLES.find((e) => e.id === example) : undefined;
    const d = ex ? ex.make() : preset ? PRESETS.find((p) => p.id === preset)!.make() : createDesign(name ?? 'Untitled glasshouse');
    if (ex) {
      try {
        const bytes = await readFile(resolve('apps/editor/public', ex.reference));
        d.reference = { dataUrl: `data:image/jpeg;base64,${bytes.toString('base64')}`, name: ex.name, notes: ex.notes };
      } catch {
        /* photo not found from this working directory: the example still works */
      }
    }
    if (name) d.name = name;
    commit(d, { frame: true });
    return text(summary());
  },
);

server.registerTool(
  'set_design',
  { description: 'Replace the whole design with a glasshouse JSON document (same shape as get_design json=true).', inputSchema: { design: z.any() } },
  async ({ design: input }) => {
    try {
      const d = parseDesign(input);
      // get_design json omits the image data; never let a round-trip drop the user's reference photo.
      if (!d.reference && design.reference) d.reference = design.reference;
      commit(d, { frame: true });
      return text(summary());
    } catch (e) {
      return fail(`Invalid design: ${(e as Error).message}`);
    }
  },
);

server.registerTool(
  'add_module',
  {
    description: 'Add a body or roof. With `parent` (id or code like B1) it stacks on that module\'s top opening; otherwise it stands on the ground at `position`.',
    inputSchema: {
      type: z.enum(['body', 'roof']),
      params: paramsSchema.optional(),
      parent: z.string().optional().describe('Id or code (B1, R1 …) of the module to sit on.'),
      position: z.tuple([z.number(), z.number()]).optional().describe('Ground position [x, z] in mm (root modules only).'),
      rotation: z.number().optional().describe('Degrees about the vertical axis (root modules only).'),
      name: z.string().optional(),
    },
  },
  async ({ type, params, parent, position, rotation, name }) => {
    let parentId: string | undefined;
    if (parent) {
      const p = findModule(parent);
      if (!p) return fail(`No module "${parent}".`);
      const sp = solveDesign(design).modules.find((m) => m.node.id === p.id);
      if (sp?.topClosed) return fail(`${sp.code} has a closed top. Give it an opening first (roof topRatio > 0, or stack on a body).`);
      parentId = p.id;
    }
    const node = createModule(type, params ?? {}, { parent: parentId, position, rotation, name });
    commit({ ...design, modules: [...design.modules, node] }, { select: node.id });
    const code = solveDesign(design).modules.find((m) => m.node.id === node.id)?.code;
    return text(`Added ${code} (id ${node.id}).\n\n${summary()}`);
  },
);

server.registerTool(
  'update_module',
  {
    description: 'Change a module: merge `params`, rename, move/rotate (root modules), or re-parent (parent = id/code, or "" for the ground).',
    inputSchema: {
      module: z.string().describe('Id or code (B1, R2 …).'),
      params: paramsSchema.optional(),
      name: z.string().optional(),
      position: z.tuple([z.number(), z.number()]).optional(),
      rotation: z.number().optional(),
      parent: z.string().optional(),
    },
  },
  async ({ module, params, name, position, rotation, parent }) => {
    const m = findModule(module);
    if (!m) return fail(`No module "${module}".`);
    const d: GlassDesign = structuredClone(design);
    const t = d.modules.find((x) => x.id === m.id)!;
    if (params) t.params = normalizeParams(t.type, { ...t.params, ...params });
    if (name) t.name = name;
    if (position) t.position = position;
    if (rotation !== undefined) t.rotation = rotation;
    if (parent !== undefined) {
      if (parent === '') t.parent = undefined;
      else {
        const p = findModule(parent);
        if (!p) return fail(`No module "${parent}".`);
        if (p.id === t.id) return fail('A module cannot sit on itself.');
        t.parent = p.id;
      }
    }
    commit(d, { select: t.id });
    return text(summary());
  },
);

server.registerTool(
  'remove_module',
  { description: 'Delete a module and everything stacked on it.', inputSchema: { module: z.string() }, annotations: { destructiveHint: true } },
  async ({ module }) => {
    const m = findModule(module);
    if (!m) return fail(`No module "${module}".`);
    commit(removeModule(design, m.id));
    return text(summary());
  },
);

server.registerTool(
  'set_settings',
  {
    description: 'Design name and cut-sheet settings.',
    inputSchema: {
      name: z.string().optional(),
      jointWidth: z.number().min(0).max(10).optional(),
      glassThickness: z.number().min(0.5).max(20).optional().describe('Standard glass thickness, mm.'),
      thicknessByGlass: z.record(z.string(), z.number().min(0.5).max(20).nullable()).optional()
        .describe('Thickness per glass id where it differs from the standard (e.g. {"emerald": 4.5}); null removes an entry.'),
      cameColor: z.enum(['lead', 'black', 'copper']).optional(),
      cameWidth: z.number().min(1).max(15).optional(),
    },
  },
  async ({ name, jointWidth, glassThickness, thicknessByGlass, cameColor, cameWidth }) => {
    const d = structuredClone(design);
    if (name) d.name = name;
    if (cameColor) d.settings.cameColor = cameColor;
    if (cameWidth !== undefined) d.settings.cameWidth = cameWidth;
    if (jointWidth !== undefined) d.settings.jointWidth = jointWidth;
    if (glassThickness !== undefined) d.settings.glassThickness = glassThickness;
    if (thicknessByGlass) {
      const map = { ...(d.settings.thicknessByGlass ?? {}) };
      for (const [id, t] of Object.entries(thicknessByGlass)) {
        if (!GLASS_LIBRARY.some((g) => g.id === id)) return text(`Unknown glass id: ${id}`);
        if (t === null) delete map[id];
        else map[id] = t;
      }
      d.settings.thicknessByGlass = Object.keys(map).length ? map : undefined;
    }
    commit(d);
    return text(summary());
  },
);

server.registerTool(
  'render_preview',
  {
    description: 'Picture of the current design. Uses the live editor render when it is open, otherwise a headless line drawing. Use it to compare with the reference image.',
    inputSchema: {
      view: z.enum(['iso', 'front', 'side', 'top']).default('iso'),
      mode: z.enum(['schematic', 'realistic']).default('schematic').describe('realistic = stained glass, metal came and shadows (editor only).'),
      ambience: z.enum(['studio', 'workshop', 'fireplace', 'attic', 'cafe', 'veranda', 'parlour']).optional()
        .describe('Realistic mode only: room to photograph it in (just for this picture; the user\'s view is restored).'),
      roomRotation: z.number().min(0).max(360).optional().describe('With ambience: turn the room (degrees) for this picture.'),
    },
    annotations: { readOnlyHint: true },
  },
  async ({ view, mode, ambience, roomRotation }) => {
    const url = await bridge.screenshot(view, ambience ? 'realistic' : mode, ambience, roomRotation);
    if (url) {
      return { content: [{ type: 'image' as const, data: url.replace(/^data:image\/png;base64,/, ''), mimeType: 'image/png' }, { type: 'text' as const, text: `Editor render, ${view} view, ${mode}.` }] };
    }
    const png = await renderPng(solveDesign(design), view);
    return { content: [{ type: 'image' as const, data: png.toString('base64'), mimeType: 'image/png' }, { type: 'text' as const, text: `Headless ${view} view (editor not connected).` }] };
  },
);

server.registerTool(
  'get_reference_image',
  {
    description: 'The reference photo the user placed in the editor (plus their notes). Start auto-modelling from this.',
    annotations: { readOnlyHint: true },
  },
  async () => {
    const ref = design.reference;
    if (!ref) {
      return text(bridge.connected
        ? 'No reference image yet. Ask the user to drop a photo into the "Reference" panel (bottom right of the editor).'
        : 'No reference image, and the editor is not connected. Ask the user to open Glasshouse Studio and drop a photo into the "Reference" panel.');
    }
    const m = /^data:(image\/[a-z]+);base64,(.*)$/.exec(ref.dataUrl);
    if (!m) return fail('Reference image is not a base64 data URL.');
    return {
      content: [
        { type: 'image' as const, data: m[2], mimeType: m[1] },
        { type: 'text' as const, text: `Reference "${ref.name ?? 'image'}".${ref.notes ? ` User notes: ${ref.notes}` : ' No notes — estimate a believable size (tabletop terrariums are ~250–500 mm wide).'}` },
      ],
    };
  },
);

server.registerTool(
  'paint_glass',
  {
    description: 'Assign a stained glass (see get_catalog) to panes. Filter by module (id/code), row (1 = bottom, bands count), face, kind and/or explicit pane ids. glass="clear" resets.',
    inputSchema: {
      glass: z.enum(GLASS_LIBRARY.map((g) => g.id) as [string, ...string[]]),
      module: z.string().optional(),
      row: z.number().int().optional(),
      face: z.number().int().optional(),
      kind: z.enum(['wall', 'door', 'roof', 'eave', 'deck', 'cap', 'floor']).optional(),
      panes: z.array(z.string()).optional(),
    },
  },
  async ({ glass, ...filter }) => {
    if (!filter.module && filter.row === undefined && filter.face === undefined && !filter.kind && !filter.panes) {
      return fail('Give at least one filter (module, row, face, kind or panes) — use module="B1" to paint a whole module.');
    }
    const { design: d, count } = paintPanes(design, filter, glass);
    if (!count) return fail('No panes matched that filter. Check get_design for module codes and row counts.');
    commit(d);
    return text(`Painted ${count} pane(s) with ${glass}.\n\n${summary()}`);
  },
);

server.registerTool(
  'ui_screenshot',
  {
    description: 'A picture of the whole editor window as the user sees it (panels, menus, the tour). Desktop app only; works even when the window is hidden behind others.',
    annotations: { readOnlyHint: true },
  },
  async () => {
    const url = await bridge.ui();
    if (!url) return fail('Editor not connected, not the desktop app, or the snapshot failed.');
    return { content: [{ type: 'image' as const, data: url.replace(/^data:image\/png;base64,/, ''), mimeType: 'image/png' }] };
  },
);

server.registerTool(
  'ui_click',
  { description: 'Click an element of the editor UI by CSS selector (e.g. ".more-btn" opens the ⋯ menu). Pair with ui_screenshot.', inputSchema: { selector: z.string() } },
  async ({ selector }) => (bridge.click(selector) ? text(`Clicked ${selector}.`) : fail('Editor not connected.')),
);

server.registerTool(
  'show_tour',
  { description: 'Start the guided onboarding tour in the open editor (on the current project), optionally at a given step.', inputSchema: { step: z.number().int().min(-1).optional().describe('-1 closes the tour.') } },
  async ({ step }) => (bridge.tour(step ?? 0) ? text(step === -1 ? 'Tour closed.' : 'Tour started.') : fail('Editor not connected.')),
);

server.registerTool(
  'list_pieces',
  {
    description: 'The flat glass pieces that will be printed: ids, quantity, kind and size (mm), after grouping identical shapes.',
    annotations: { readOnlyHint: true },
  },
  async () => {
    const pieces = flattenDesign(solveDesign(design));
    return text(pieces.map((p, i) => `#${i + 1} ×${p.ids.length} ${p.kind} ${p.width.toFixed(1)}×${p.height.toFixed(1)} mm, ${p.glass} ${p.thickness} mm — ${p.ids.join(', ')}${p.warnings.length ? ` ⚠ ${p.warnings.join('; ')}` : ''}`).join('\n') || 'No pieces.');
  },
);

server.registerTool(
  'export_pdf',
  {
    description: 'Write the cut-sheet PDF (parts list with glass thickness + every piece with joint allowance) to a file. 1:1 unless scale is given.',
    inputSchema: {
      path: z.string().describe('Output .pdf path (relative paths resolve against the server\'s working directory).'),
      pageSize: z.enum(['A4', 'A3', 'Letter']).optional(),
      group: z.boolean().optional(),
      scale: z.number().min(0.1).max(4).optional().describe('Build size relative to the design, e.g. 0.5 for a 1:2 version. Joints and glass stay real millimetres.'),
    },
  },
  async ({ path, pageSize, group, scale }) => {
    const out = resolve(path.endsWith('.pdf') ? path : `${path}.pdf`);
    const solved = solveDesign(design);
    let cover: Uint8Array | undefined;
    const shot = await bridge.screenshot('iso', 'realistic').catch(() => null);
    if (shot) cover = Buffer.from(shot.split(',')[1], 'base64');
    else cover = await renderPng(solved, 'iso').catch(() => undefined);
    await writeFile(out, await exportPdf(solved, { pageSize, group, scale, cover }));
    return text(`Wrote ${out}`);
  },
);

server.registerTool(
  'export_papercraft',
  {
    description: 'Write a paper-model PDF: the panes unfolded into nets with mountain/valley fold lines and numbered glue tabs (printed side = outside).',
    inputSchema: {
      path: z.string().describe('Output .pdf path (relative paths resolve against the server\'s working directory).'),
      pageSize: z.enum(['A4', 'A3', 'Letter']).optional(),
      scale: z.number().positive().max(1).optional().describe('Paper mm per model mm, e.g. 0.5 for 1:2. Default: auto (desk-sized model, every pane fits a page).'),
      color: z.boolean().optional().describe('Print glass colours and came lines (default true).'),
    },
  },
  async ({ path, pageSize, scale, color }) => {
    const out = resolve(path.endsWith('.pdf') ? path : `${path}.pdf`);
    const solved = solveDesign(design);
    let cover: Uint8Array | undefined;
    const shot = await bridge.screenshot('iso', 'realistic').catch(() => null);
    if (shot) cover = Buffer.from(shot.split(',')[1], 'base64');
    else cover = await renderPng(solved, 'iso').catch(() => undefined);
    const net = unfoldDesign(solved, { pageSize, scale });
    await writeFile(out, await exportPapercraft(solved, { pageSize, scale: net.scale, color, cover }));
    return text(`Wrote ${out} — scale 1:${+(1 / net.scale).toFixed(2)}, ${net.islands.length} parts, ${net.seams} glue seams.${net.warnings.length ? ` ⚠ ${net.warnings.join('; ')}` : ''}`);
  },
);

server.registerTool(
  'save_design',
  { description: 'Save the design JSON to a file.', inputSchema: { path: z.string() } },
  async ({ path }) => {
    const out = resolve(path);
    await writeFile(out, JSON.stringify(design, null, 2));
    return text(`Wrote ${out}`);
  },
);

server.registerTool(
  'load_design',
  { description: 'Load a design JSON file (replaces the current design).', inputSchema: { path: z.string() } },
  async ({ path }) => {
    try {
      commit(parseDesign(await readFile(resolve(path), 'utf8')), { frame: true });
      return text(summary());
    } catch (e) {
      return fail(`Could not load: ${(e as Error).message}`);
    }
  },
);

server.registerPrompt(
  'model_from_reference',
  { description: 'Model the reference photo from the editor as a glasshouse design, step by step.' },
  async () => ({
    messages: [
      {
        role: 'user' as const,
        content: {
          type: 'text' as const,
          text: [
            'Model the glass terrarium in the reference photo with the glasshouse tools:',
            '1. get_reference_image and get_catalog. Describe what you see: footprint (rect / n-gon), proportions, rows/columns of panes per face, bands, arches, roof style, towers/lanterns, glass colours, came colour.',
            '2. new_design (empty, with a fitting name), then add_module for each part from the ground up. Use the notes for real size, otherwise estimate.',
            '3. paint_glass for coloured bands / panes, set_settings for cameColor.',
            '4. render_preview front + iso (schematic), compare with the photo, fix proportions and pane counts. Repeat until it matches.',
            '5. Finish with a realistic render_preview and a short summary of what you modelled and any compromises (e.g. joints between volumes are not modelled).',
          ].join('\n'),
        },
      },
    ],
  }),
);

await server.connect(new StdioServerTransport());
process.stderr.write(`[glasshouse-mcp] ready; editor bridge ${bridge.status}\n`);
