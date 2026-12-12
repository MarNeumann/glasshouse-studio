# Glasshouse Studio — notes for Claude

Editor for glass terrariums: parametric modules → planar labelled glass panes → 1:1 PDF cut sheets. See README.md.

* npm workspaces: `packages/core` (pure TS geometry + pdf-lib export, imported as source `@glasshouse/core`),
  `apps/editor` (Vite + Three.js, Tauri v2 in `src-tauri`), `packages/mcp` (MCP stdio server, bundled with esbuild).
* Check work with `npm run typecheck && npm test && npm run build:web`. The Tauri dev window (`npm run tauri dev`)
  hot-reloads the editor.
* Param definitions live once in `packages/core/src/specs.ts`; the inspector UI, normalisation and the MCP catalog are all
  generated from them — add new params there.
* Geometry invariants (tested): every pane planar, normals outward, ids unique. Roof bands are built from rings that are
  scaled or offset copies of the footprint, which is what keeps every pane planar.
* World units are mm, Y up. Footprint rotation follows three.js `rotation.y` (`rotY` in solve.ts).
* Editor ↔ MCP: WebSocket on 127.0.0.1:7317; the newer design (by `updatedAt`) wins when the editor (re)connects.
* Glass library + came colours: `packages/core/src/glass.ts`; assignments live in `design.paint` (pane id → glass id).
  Pane ids encode face/row/col and panes also carry `face`/`row`/`col` fields — use those for row-wise operations.
* Arched panes are non-convex polylines (16 segments per arch); the viewport triangulates with `ShapeUtils`, the cut-line
  offset (`offsetConvex`) is fine for them at joint-sized offsets.
* `design.reference` holds the reference photo as a downscaled JPEG data URL; the MCP `get_design json` omits it and
  `set_design` keeps the existing one.
* Glass textures: `glassTexture(g, size)` in core (pure, deterministic, periodic noise — keep every noise frequency an
  integer multiple of its period or the tile gets a seam; a test checks this). Editor turns them into DataTextures in
  `materials.ts` (UVs are mm/100, texture `repeat` = 100/tileMM).
* Rooms: `apps/editor/src/ambience.ts` (HDRIs in public/env, procedural tables). `render_preview` accepts `ambience`.
* Realistic glass is NOT three.js transmission (that hides glass seen through glass). Each pane = filter (multiply
  blending, glass colour × transmission) + optional opal body (alpha-blended) + additive reflection ("shine").
  See `realisticGlass()` in apps/editor/src/materials.ts.
* Pretty view renders through `apps/editor/src/postfx.ts` (EffectComposer, linear HDR → OutputPass): the room photo
  is rendered separately and Kuwahara-painted into a screen-space background; then bloom + warm grade + vignette.
  Lighting/reflections still use the unpainted HDR.
* Projects live in IndexedDB (`apps/editor/src/projects.ts`); `home.ts` is the picker + session (autosave, thumbnails via
  `viewport.thumbnail(design)`, which renders any design without touching the open one). Examples: `packages/core/src/examples.ts`
  with photos in `apps/editor/public/reference/`.
* Joins: `packages/core/src/joins.ts` subtracts other stacks' convex module solids from each pane (half-space clipping).
  Split panes keep `paintId` = original id — always look up glass with `pane.paintId ?? pane.id`.
* Handles carry `kind` (size/count/shape); the quick bar (`apps/editor/src/quickbar.ts`) follows the selection via
  `viewport.onFrame` + `screenPos`.
* Onboarding = `apps/editor/src/tour.ts` (speech bubbles only, no character; the unused Pip owl lives in `pip.ts`/`pip3d.ts`): chat bubbles, every step waits for the user;
  task steps detect completion and then wait for a click. Loading screen lives in `apps/editor/index.html`.
* Surfaces get light imperfections (`imperfections.ts`): injected via onBeforeCompile for mapped materials, or used
  as roughness maps (glass shine, metals). Scanned woods (Poly Haven CC0) are in `public/tex`, see `applyPbr()`.
* Music: audio files in `apps/editor/music/` are bundled automatically (import.meta.glob) and played via `<audio>`;
  settings in `apps/editor/src/music.config.ts` (shuffle, volume, SoundCloud fallback when the folder is empty).
  Sound can only start with a user gesture — the "Let's go" button on the loading screen is that gesture.
* Paper model export: `packages/core/src/papercraft.ts`. `unfoldDesign` welds pane vertices, links edges (exact shared,
  partial overlap from joins, or "under" another pane for continuous eaves), unfolds greedily into islands that fit a
  page (coplanar neighbours first, then longest seam; overlap + page-fit checks), then puts one numbered glue tab per
  seam. `exportPapercraft` draws it; shared PDF look (theme, ruler, swatches) lives in `pdfstyle.ts`.
