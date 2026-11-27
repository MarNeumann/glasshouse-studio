/**
 * Example projects, each rebuilt from one of the reference photos in docs/reference.
 * The photo travels with the example (served by the editor from public/reference/<id>.jpg).
 */
import { createDesign, createModule, painted, stack } from './design.ts';
import type { CameColor, GlassDesign, ModuleNode } from './types.ts';

export interface Example {
  id: string;
  name: string;
  description: string;
  /** Path of the reference photo, relative to the editor's public folder. */
  reference: string;
  /** Notes stored with the reference photo (what the agent reads). */
  notes: string;
  make: () => GlassDesign;
}

function finish(d: GlassDesign, opts: { came?: CameColor; jointWidth?: number; glassThickness?: number } = {}): GlassDesign {
  d.settings = {
    ...d.settings,
    cameColor: opts.came ?? d.settings.cameColor,
    jointWidth: opts.jointWidth ?? d.settings.jointWidth,
    glassThickness: opts.glassThickness ?? d.settings.glassThickness,
  };
  return d;
}

export const EXAMPLES: Example[] = [
  {
    id: 'octagon-arches',
    name: 'Octagon with arches',
    description: 'Emerald streaky bands, clear arched windows, a seedy glass roof with flared eaves.',
    reference: 'reference/octagon-arches.jpg',
    notes: 'About 38 cm across. Emerald streaky bands at the bottom and under the roof, clear arched windows, seedy glass roof, small knob on top.',
    make: () =>
      finish(
        painted(
          stack('Octagon with arches', [
            ['body', { shape: 'polygon', sides: 8, diameter: 380, height: 250, rows: 1, baseBand: 55, topBand: 45, archRow: 2, archStyle: 'round', archRise: 30 }, 'Octagon body'],
            ['roof', { style: 'pyramid', height: 90, topRatio: 0.33, overhang: 79, eaveDrop: 30 }, 'Pyramid lid'],
          ]),
          [
            [0, { row: 1 }, 'emerald-streaky'],
            [0, { row: 3 }, 'emerald-streaky'],
            [1, { kind: 'roof', row: 1 }, 'clear-seedy'],
          ],
        ),
        { jointWidth: 2.6, glassThickness: 6.5 },
      ),
  },
  {
    id: 'victorian-vault',
    name: 'Victorian vault',
    description: 'Long glasshouse with a violet opal base, gothic arches in the leading and crossing barrel vaults.',
    reference: 'reference/victorian-vault.jpg',
    notes: 'About 45 × 30 cm. Violet/white opal streaky base band, clear walls with pointed arches in the leading, faceted barrel vault with a taller crossing vault in the middle.',
    make: () => {
      const hall = createModule('body', { shape: 'rect', width: 460, depth: 290, height: 230, rows: 2, cols: 4, baseBand: 55, archRow: 2, archStyle: 'pointed', archRise: 60 }, { name: 'Hall' });
      const vault = createModule('roof', { style: 'barrel', height: 115, rows: 8, axis: 'x' }, { parent: hall.id, name: 'Barrel vault' });
      const cross = createModule('body', { shape: 'rect', width: 190, depth: 300, height: 230, rows: 2, cols: 2, baseBand: 55, archRow: 2, archStyle: 'pointed', archRise: 60 }, { name: 'Crossing' });
      const crossVault = createModule('roof', { style: 'barrel', height: 150, rows: 8, axis: 'z' }, { parent: cross.id, name: 'Crossing vault' });
      let d = createDesign('Victorian vault', [hall, vault, cross, crossVault]);
      d = painted(d, [
        [0, { row: 1 }, 'violet-streaky'],
        [2, { row: 1 }, 'violet-streaky'],
      ]);
      return finish(d, { came: 'lead' });
    },
  },
  {
    id: 'conservatory',
    name: 'Domed conservatory',
    description: 'Arched wings with a barrel roof and a central tower crowned by a lantern and a faceted dome.',
    reference: 'reference/conservatory.jpg',
    notes: 'About 48 cm long. Brass-coloured came. Wings with round-arched windows and barrel vaults, central octagonal tower with a lantern and dome.',
    make: () => {
      const wing = createModule('body', { shape: 'rect', width: 480, depth: 210, height: 200, rows: 1, cols: 6, topBand: 30, archRow: 1, archStyle: 'round', archRise: 26 }, { name: 'Wings' });
      const wingRoof = createModule('roof', { style: 'barrel', height: 85, rows: 6, axis: 'x' }, { parent: wing.id, name: 'Wing vault' });
      const tower = createModule('body', { shape: 'polygon', sides: 8, diameter: 210, height: 290, rows: 2, topBand: 30, archRow: 2, archStyle: 'round', archRise: 25 }, { name: 'Tower' });
      const shoulder = createModule('roof', { style: 'pyramid', height: 35, topRatio: 0.62 }, { parent: tower.id, name: 'Tower shoulder' });
      const lantern = createModule('body', { height: 95, rows: 1, topBand: 18, archRow: 1, archStyle: 'round', archRise: 14 }, { parent: shoulder.id, name: 'Lantern' });
      const dome = createModule('roof', { style: 'dome', height: 95, rows: 4 }, { parent: lantern.id, name: 'Dome' });
      return finish(createDesign('Domed conservatory', [wing, wingRoof, tower, shoulder, lantern, dome] as ModuleNode[]), { came: 'copper' });
    },
  },
  {
    id: 'octagon-spire',
    name: 'Octagon spire',
    description: 'Tall, simple octagon with big clear panes and a steep pointed roof.',
    reference: 'reference/octagon-spire.jpg',
    notes: 'About 30 cm across, 45 cm tall. One tall clear pane per side, steep pyramid roof, finial on top, wooden base.',
    make: () =>
      finish(
        stack('Octagon spire', [
          ['body', { shape: 'polygon', sides: 8, diameter: 300, height: 280, rows: 1 }, 'Octagon body'],
          ['roof', { style: 'pyramid', height: 165, rows: 1 }, 'Spire'],
        ]),
        { came: 'black' },
      ),
  },
  {
    id: 'gazebo',
    name: 'Garden gazebo',
    description: 'Octagonal gazebo with arched windows, double doors and a two-tier roof with eaves.',
    reference: 'reference/gazebo.jpg',
    notes: 'About 38 cm across. Antique brass came, arched windows, doors on the front, textured glass roof with eaves and a small lantern roof on top.',
    make: () =>
      finish(
        painted(
          stack('Garden gazebo', [
            ['body', { shape: 'polygon', sides: 8, diameter: 380, height: 250, rows: 1, topBand: 28, archRow: 1, archStyle: 'round', archRise: 24, door: 3 }, 'Gazebo'],
            ['roof', { style: 'pyramid', height: 105, topRatio: 0.42, overhang: 22, eaveDrop: 8 }, 'Main roof'],
            ['body', { height: 32, rows: 1 }, 'Lantern'],
            ['roof', { style: 'pyramid', height: 70, overhang: 18, eaveDrop: 6 }, 'Lantern roof'],
          ]),
          [
            [1, { kind: 'roof' }, 'clear-hammered'],
            [3, { kind: 'roof' }, 'clear-hammered'],
          ],
        ),
        { came: 'copper' },
      ),
  },
  {
    id: 'emerald-octagon',
    name: 'Emerald octagon',
    description: 'Eight-sided terrarium with a deep green base band and a clear pointed lid.',
    reference: 'reference/emerald-octagon.jpg',
    notes: 'About 40 cm across. Dark green opal-ish band at the bottom, clear walls, clear pyramid lid with a small knob.',
    make: () =>
      finish(
        painted(
          stack('Emerald octagon', [
            ['body', { shape: 'polygon', sides: 8, diameter: 400, height: 190, rows: 1, baseBand: 48 }, 'Octagon body'],
            ['roof', { style: 'pyramid', height: 110 }, 'Pyramid lid'],
          ]),
          [[0, { row: 1 }, 'emerald-streaky']],
        ),
        { came: 'lead' },
      ),
  },
  {
    id: 'faceted-dome',
    name: 'Faceted dome',
    description: 'Octagon with three rows of panes, a door, and a faceted dome on top.',
    reference: 'reference/faceted-dome.jpg',
    notes: 'About 40 cm across. Black came, clear glass, three rows of panes on the walls, an opening door, a dome of three rings with a small flat top.',
    make: () =>
      finish(
        stack('Faceted dome', [
          ['body', { shape: 'polygon', sides: 8, diameter: 400, height: 230, rows: 2, baseBand: 60, door: 2 }, 'Octagon body'],
          ['roof', { style: 'dome', height: 150, rows: 3, topRatio: 0.32 }, 'Dome'],
        ]),
        { came: 'black' },
      ),
  },
  {
    id: 'hexagon-swag',
    name: 'Hexagon with swag eaves',
    description: 'Six-sided terrarium with a pointed roof whose eaves hang in soft curves.',
    reference: 'reference/hexagon-swag.jpg',
    notes: 'About 30 cm across. Black came, clear glass, hexagonal body, pyramid roof with a flared eave whose edge curves down between the corners, finial on top.',
    make: () =>
      finish(
        stack('Hexagon with swag eaves', [
          ['body', { shape: 'polygon', sides: 6, diameter: 300, height: 235, rows: 1 }, 'Hexagon body'],
          ['roof', { style: 'pyramid', height: 170, overhang: 32, eaveDrop: 12, eaveArch: 'swag', eaveArchRise: 14 }, 'Roof'],
        ]),
        { came: 'black' },
      ),
  },
  {
    id: 'hip-cottage',
    name: 'Hip-roof cottage',
    description: 'Low house with a tall hip roof and wavy flared eaves.',
    reference: 'reference/hip-cottage.jpg',
    notes: 'About 38 × 24 cm. Dark lead came, clear glass, low walls, tall hip roof with a flared eave whose edge waves between the corners, two finials.',
    make: () =>
      finish(
        stack('Hip-roof cottage', [
          ['body', { shape: 'rect', width: 380, depth: 240, height: 140, rows: 1, cols: 2 }, 'Cottage body'],
          ['roof', { style: 'hip', height: 190, ridge: 0.55, overhang: 34, eaveDrop: 22, eaveArch: 'swag', eaveArchRise: 16 }, 'Hip roof'],
        ]),
        { came: 'lead' },
      ),
  },
];
