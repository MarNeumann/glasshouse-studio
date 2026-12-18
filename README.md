# Glasshouse Studio

A small, very specialised 3D editor for designing glass terrariums and glasshouses (stained-glass / Tiffany style),
and printing every glass piece **1:1 as PDF cut sheets** — papercraft, but with glass.

You place and drag parametric modules (bodies and roofs); the editor builds the glass house from them, keeping every
pane flat and labelled. An MCP server lets a Claude agent design from a reference photo while you watch.

Reference photos that inspired the module set live in [`docs/reference/`](docs/reference/).

## Layout

```
packages/core     geometry kernel (TypeScript, no UI): modules → planar labelled panes → flat pieces → PDF
apps/editor       Vite + Three.js editor; Tauri v2 desktop shell in apps/editor/src-tauri; also builds as a web app
packages/mcp      MCP server (stdio) + WebSocket bridge to the open editor
```

## Run it

```sh
npm install
npm run tauri dev      # desktop app (needs Rust ≥ 1.90)
npm run dev            # same editor in the browser at http://127.0.0.1:5173
npm test               # core geometry + PDF tests
npm run typecheck
```

## Projects

The app opens on a project picker: *Begin new project*, your recently edited projects (saved automatically in the
browser/app storage with a rendered thumbnail), and example projects — each rebuilt from one of the reference photos
in `docs/reference`, with the photo attached. *Projects* in the top bar (or the logo) goes back to the picker.

## Modelling

* **Body** — walls on a rectangular or regular-polygon footprint: height, rows, columns, base band, taper, door face, glass floor.
* **Roof** — pyramid, hip, gable, faceted dome, faceted barrel vault; optional flared eave skirt; pyramid/dome can be truncated
  (`Top opening`) so a lantern can sit on top.
* **Arches**: `Arch over row` curves the top edge of a row in every face/column (round, pointed/gothic, or a hanging swag);
  `Base band` / `Top band` add separate bottom / top rows, e.g. the coloured frieze above arched windows.
* **Glass**: pick a stained glass in *Glass & came* and click panes (⇧ = whole row, ⌥ = whole module). The cut sheets group
  pieces per glass and list the area needed per glass.
* **Realistic view** (`V`): transmissive glass with surface textures (streaky, opal, seedy, hammered, frosted), metal came
  in lead grey, black or copper patina, solder joints and shadows.
* **Glass textures** are procedural and tile seamlessly (`packages/core/src/glasstex.ts`): colour pattern
  (cathedral, streaky, wispy, baroque, opal) × rolled surface (smooth, seedy, hammered, ripple, granite, frosted), with an
  opal-density map so opal parts really block light. Streaks run in the roll direction with meanders, folds, crisp and
  feathered boundaries and hairline threads.
* **Look & feel**: calm, rounded, Nintendo-style UI. Right side has three tabs — Build (parts + settings, extras under
  *More options*), Glass (paint + lead colour) and Print (cut sheets). Pane names only show with the labels button.
* **Cartoon look** (room menu): ink outlines from normal/depth edges and a soft paint filter over the whole frame.
* **Rooms** (pretty view, *Room* button in the top bar; sliders under *Advanced*): studio, workshop with workbench + cutting mat, fireside evening,
  pine attic, cosy café, veranda, winter parlour — CC0 HDRIs from [Poly Haven](https://polyhaven.com) in
  `apps/editor/public/env`, with procedural table tops. Rotate the room, blur the background, adjust the light.
* **Reference photo**: the *Reference* button in the top-left corner of the viewport opens the photo card; drop or paste
  a photo anywhere on the viewport. It is saved in the design and is what Claude models from (`get_reference_image`, prompt `model_from_reference`).
* **Joins**: separate stacks that overlap (a crossing vault, a tower through wings) are joined — glass inside another
  volume is removed and panes are split along the intersection, so every piece is still cuttable.
* **Eaves**: *flared* (a separate skirt) or *continuous* (the roof glass runs on past the walls), with straight, round,
  pointed or swag edges. **Wooden base**: a moulded plinth under any body (looks only, not on the cut sheets).
* **Direct editing**: drag the grips on the model — orange = sizes, blue = rows/columns, pink = bands, arches, taper,
  openings. A quick bar floats above the selected part (roof style, eaves, arches, door, wood base, add roof/lantern).
  Drag shapes from the left toolbar onto the table or onto a part.
* Modules **stack**: select a module with an open top and click a tool to put the next module on it.
* Drag a piece to move its whole stack, drag the orange handles to resize (⌥ for fine steps), `R` rotates, `D` duplicates.

Every pane gets a stable id like `B1-3.2` (module B1, face 3, row 2). Identical shapes are grouped on the cut sheets
with a quantity. Cut lines are inset by half the **joint width** (copper foil + solder ≈ 0.8–1 mm, lead came heart ≈ 1.5–2 mm).
Pieces bigger than the paper are tiled across sheets with overlap and registration marks.

## Designing with Claude (MCP)

`.mcp.json` registers the server for Claude Code in this repo (it rebuilds itself on start). Open the editor, start Claude
Code here, give it a photo and ask it to model it. The editor shows **Agent connected** and updates live; the agent can
take screenshots of the editor (`render_preview`) to compare with the reference.

Tools: `get_catalog`, `get_reference_image`, `get_design`, `new_design`, `set_design`, `add_module`, `update_module`,
`remove_module`, `paint_glass`, `set_settings`, `render_preview` (schematic or realistic), `list_pieces`, `export_pdf`,
`save_design`, `load_design`. Prompt: `model_from_reference`.

For other MCP clients: `npm run build:mcp`, then run `node packages/mcp/dist/index.js` over stdio.
The bridge listens on `ws://127.0.0.1:7317` (`GLASSHOUSE_BRIDGE_PORT`) and only accepts local editor origins; to let
the GitHub Pages build connect, set `GLASSHOUSE_ALLOWED_ORIGINS=https://<you>.github.io`.

## CI / releases

* `.github/workflows/ci.yml` — typecheck, tests, builds; deploys the web editor to GitHub Pages from `main`
  (enable *Settings → Pages → Source: GitHub Actions*).
* `.github/workflows/release.yml` — push a `v*` tag to build macOS (arm64 + x64), Windows and Linux installers into a draft release.

## Not yet

* Curved/decorative leading patterns inside a pane, finials and metal trims.
