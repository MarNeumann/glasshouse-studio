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

function finish(d: GlassDesign, opts: { came?: CameColor; jointWidth?: number; glassThickness?: number; thicknessByGlass?: Record<string, number> } = {}): GlassDesign {
  d.settings = {
    ...d.settings,
    cameColor: opts.came ?? d.settings.cameColor,
    jointWidth: opts.jointWidth ?? d.settings.jointWidth,
    glassThickness: opts.glassThickness ?? d.settings.glassThickness,
    ...(opts.thicknessByGlass ? { thicknessByGlass: opts.thicknessByGlass } : {}),
  };
  return d;
}

/** The first example is the default project. */
export const EXAMPLES: Example[] = [
  {
    id: 'hexagon-swag',
    name: 'Hexagon with arched eaves',
    description: 'Six-sided terrarium on a wooden base; the roof glass runs on past the walls in soft arches.',
    reference: 'reference/hexagon-swag.jpg',
    notes: 'About 30 cm across. Black came, clear glass, hexagonal body, pyramid roof whose glass runs on past the walls, its edge curving in soft arches between the corners, finial on top.',
    make: () =>
      finish(
        stack('Hexagon with arched eaves', [
          ['body', { shape: 'polygon', sides: 6, diameter: 300, height: 235, rows: 1, woodBase: true }, 'Hexagon body'],
          ['roof', { style: 'pyramid', height: 170, overhang: 34, eaveStyle: 'continuous', eaveArch: 'round', eaveArchRise: 12 }, 'Roof'],
        ]),
        { came: 'black' },
      ),
  },
  {
    id: 'octagon-arches',
    name: 'Octagon with arches',
    description: 'Emerald streaky bands, clear arched windows, a seedy glass roof with flared eaves and a little lantern on top.',
    reference: 'reference/octagon-arches.jpg',
    notes: 'About 38 cm across. Emerald streaky bands at the bottom and under the roof, clear arched windows, seedy glass roof with wide flared eaves, a small lantern with a pointed cap, on a wooden base.',
    make: () =>
      finish(
        painted(
          stack('Octagon with arches', [
            ['body', { shape: 'polygon', sides: 8, diameter: 380, height: 250, rows: 1, baseBand: 55, topBand: 45, archRow: 2, archStyle: 'round', archRise: 30, woodBase: true }, 'Octagon body'],
            ['roof', { style: 'pyramid', height: 65, topRatio: 0.4, overhang: 79, eaveStyle: 'flared', eaveDrop: 30 }, 'Pyramid lid'],
            ['body', { height: 40, rows: 1, taper: 0.3, door: 1 }, 'Lantern'],
            ['roof', { style: 'pyramid', height: 40 }, 'Lantern cap'],
          ]),
          [
            [0, { row: 1 }, 'emerald-streaky'],
            [0, { row: 3 }, 'emerald-streaky'],
            [1, { kind: 'roof', row: 1 }, 'clear-seedy'],
          ],
        ),
        { jointWidth: 1, glassThickness: 3, thicknessByGlass: { 'emerald-streaky': 4.5 } },
      ),
  },
  {
    id: 'victorian-vault',
    name: 'Victorian vault',
    description: 'Long glasshouse with a violet opal base, gothic arches in the leading and a taller crossing vault.',
    reference: 'reference/victorian-vault.jpg',
    notes: 'About 46 × 29 cm. Violet/white opal streaky base band, clear walls with pointed arches in every bay, faceted barrel vault with a taller crossing vault flush with the front, on a wooden board.',
    make: () => {
      const walls = { rows: 1, baseBand: 52, topBand: 34, archRow: 2, archStyle: 'pointed', archRise: 30 };
      const hall = createModule('body', { shape: 'rect', width: 460, depth: 290, height: 230, cols: 6, woodBase: true, ...walls }, { name: 'Hall' });
      const vault = createModule('roof', { style: 'barrel', height: 112, rows: 8, axis: 'x' }, { parent: hall.id, name: 'Barrel vault' });
      const cross = createModule('body', { shape: 'rect', width: 170, depth: 290, height: 230, cols: 2, ...walls }, { name: 'Crossing' });
      const crossVault = createModule('roof', { style: 'barrel', height: 150, rows: 8, axis: 'z' }, { parent: cross.id, name: 'Crossing vault' });
      let d = createDesign('Victorian vault', [hall, vault, cross, crossVault]);
      d = painted(d, [
        [0, { row: 1 }, 'violet-streaky'],
        [2, { row: 1 }, 'violet-streaky'],
      ]);
      return finish(d, { came: 'black' });
    },
  },
  {
    id: 'conservatory',
    name: 'Domed conservatory',
    description: 'Arched wings under barrel vaults, a taller arched crossing and a central tower with lantern and dome.',
    reference: 'reference/conservatory.jpg',
    notes: 'About 48 cm long. Brass-coloured came. Wings with round-arched windows and barrel vaults, a taller crossing with a big front arch, and an octagonal tower with a lantern and dome rising from the middle.',
    make: () => {
      const wing = createModule('body', { shape: 'rect', width: 480, depth: 210, height: 200, rows: 1, cols: 6, topBand: 30, archRow: 1, archStyle: 'round', archRise: 26, woodBase: true }, { name: 'Wings' });
      const wingRoof = createModule('roof', { style: 'barrel', height: 85, rows: 6, axis: 'x' }, { parent: wing.id, name: 'Wing vault' });
      const cross = createModule('body', { shape: 'rect', width: 150, depth: 210, height: 250, rows: 1, cols: 1, topBand: 36, archRow: 1, archStyle: 'round', archRise: 32 }, { name: 'Crossing' });
      const crossRoof = createModule('roof', { style: 'barrel', height: 78, rows: 6, axis: 'z' }, { parent: cross.id, name: 'Crossing vault' });
      const tower = createModule('body', { shape: 'polygon', sides: 8, diameter: 150, height: 370, rows: 1, topBand: 24, archRow: 1, archStyle: 'round', archRise: 20 }, { name: 'Tower' });
      const shoulder = createModule('roof', { style: 'pyramid', height: 22, topRatio: 0.74, overhang: 10, eaveStyle: 'continuous' }, { parent: tower.id, name: 'Tower shoulder' });
      const lantern = createModule('body', { height: 80, rows: 1, topBand: 14, archRow: 1, archStyle: 'round', archRise: 10 }, { parent: shoulder.id, name: 'Lantern' });
      const dome = createModule('roof', { style: 'dome', height: 82, rows: 4 }, { parent: lantern.id, name: 'Dome' });
      return finish(createDesign('Domed conservatory', [wing, wingRoof, cross, crossRoof, tower, shoulder, lantern, dome] as ModuleNode[]), { came: 'copper' });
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
          ['body', { shape: 'polygon', sides: 8, diameter: 300, height: 280, rows: 1, woodBase: true }, 'Octagon body'],
          ['roof', { style: 'pyramid', height: 165, rows: 1, overhang: 10, eaveStyle: 'continuous' }, 'Spire'],
        ]),
        { came: 'lead' },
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
            ['roof', { style: 'pyramid', height: 110, topRatio: 0.4, overhang: 24, eaveStyle: 'continuous' }, 'Main roof'],
            ['body', { height: 30, rows: 1 }, 'Lantern'],
            ['roof', { style: 'pyramid', height: 72, overhang: 16, eaveStyle: 'continuous' }, 'Lantern roof'],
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
            ['body', { shape: 'polygon', sides: 8, diameter: 400, height: 195, rows: 1, baseBand: 46, topBand: 22 }, 'Octagon body'],
            ['roof', { style: 'pyramid', height: 105, overhang: 6, eaveStyle: 'continuous' }, 'Pyramid lid'],
          ]),
          [
            [0, { row: 1 }, 'emerald-streaky'],
            [0, { row: 3 }, 'emerald-streaky'],
          ],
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
          ['body', { shape: 'polygon', sides: 8, diameter: 400, height: 230, rows: 2, baseBand: 60, door: 2, woodBase: true }, 'Octagon body'],
          ['roof', { style: 'dome', height: 135, rows: 2, topRatio: 0.42 }, 'Dome'],
        ]),
        { came: 'black' },
      ),
  },
  {
    id: 'hip-cottage',
    name: 'Hip-roof cottage',
    description: 'Low house with narrow bands, arched windows and a tall hip roof with wavy flared eaves.',
    reference: 'reference/hip-cottage.jpg',
    notes: 'About 38 × 24 cm. Dark lead came, clear glass, low walls with thin bands and arched windows, tall hip roof with a flared eave whose edge waves between the corners, two finials, wooden base.',
    make: () =>
      finish(
        stack('Hip-roof cottage', [
          ['body', { shape: 'rect', width: 380, depth: 240, height: 140, rows: 1, cols: 3, baseBand: 20, topBand: 20, archRow: 2, archStyle: 'round', archRise: 17, woodBase: true }, 'Cottage body'],
          ['roof', { style: 'hip', height: 190, ridge: 0.55, overhang: 34, eaveStyle: 'flared', eaveArch: 'swag', eaveArchRise: 16, eaveDrop: 22 }, 'Hip roof'],
        ]),
        { came: 'lead' },
      ),
  },
  {
    id: 'square-tower',
    name: 'My first glasshouse',
    description: 'Tall square tower with an emerald base band and arched windows, a faceted dome with arched eaves, a flaring lantern and a pointed cap.',
    reference: 'reference/square-tower.jpg',
    notes: 'About 26 × 26 cm and 81 cm tall. Lead came, clear glass with an emerald green band at the bottom, two columns of tall panes per side under round arches, a top band; a three-ring faceted dome whose glass runs on past the walls in arches, a lantern that widens upward with swag arches, a pyramid cap with arched eaves, on a wooden base.',
    make: () =>
      painted(
        stack('My first glasshouse', [
          ['body', { shape: 'polygon', sides: 4, diameter: 315, height: 540, rows: 1, cols: 2, baseBand: 50, topBand: 90, archRow: 2, archStyle: 'round', archRise: 30, woodBase: true }, 'Tower'],
          ['roof', { style: 'dome', height: 45, rows: 3, topRatio: 0.6, overhang: 29, eaveStyle: 'continuous', eaveArch: 'round', eaveArchRise: 37 }, 'Dome'],
          ['body', { height: 80, rows: 1, baseBand: 60, taper: 1.23, archRow: 1, archStyle: 'swag', archRise: 35 }, 'Lantern'],
          ['roof', { style: 'pyramid', height: 145, overhang: 30, eaveStyle: 'continuous', eaveArch: 'round', eaveArchRise: 39 }, 'Cap'],
        ]),
        [[0, { row: 1 }, 'emerald']],
      ),
  },
];
