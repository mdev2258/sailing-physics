/**
 * Boat classes. Everything that differs between one dinghy and another lives here: hull lines,
 * cockpit, rig, foils, how the mainsheet and kite are rigged, where the crew sit, and the default
 * setup. The physics in boat.ts / hull.ts is the same for every class.
 *
 * Body frame: origin at the transom on the centreline at the lowest point of the rocker;
 * x forward (bow at x = L), y up, z to starboard. Hull stations use s = x / L.
 */
import type { BoatSetup } from './params';

export type BoatClassId = 'iso' | '420';
type Table = ReadonlyArray<readonly [number, number]>;

export interface HullSpec {
  L: number; // length overall (m)
  B: number; // max beam at the gunwale (m)
  maxBeamS: number; // station of max beam
  transomBeam: number; // deck half-beam at the transom, as a fraction of max
  bowFineExp: number; // how quickly the deck narrows to the bow (lower = fuller bow)
  rocker: { aftS: number; aftRise: number; bowRise: number; bowExp: number };
  sheer: { aft: number; lin: number; cub: number }; // sheer height = aft + lin·s + cub·s³
  section: { aft: number; fwdDrop: number }; // section fullness exponent: 1 = V, 2 = round, 2.4 = boxy
  /** Open, self-draining cockpit: above the floor and inboard of the side tanks it holds sea, not flotation. */
  cockpit: { aftS: number; fwdS: number; sideDeckW: number; floorY: number; strapZ: number };
}

export interface FoilDef { x: number; span: number; chord: number; strips: number }

export type KiteRig =
  | { kind: 'asym'; spritLength: number } // asymmetric on a retracting bowsprit, tack on the centreline
  | { kind: 'sym'; poleLength: number; poleH: number; minDeg: number; maxDeg: number }; // symmetric, tack on a pole to windward

export type MainsheetRig =
  | { kind: 'bridle'; x: number; halfSpan: number; minLength: number; maxLength: number } // aft sheeting off a transom bridle
  | { kind: 'centre'; x: number }; // centre mainsheet: boom to a ratchet block on the floor

export interface BoatClass {
  id: BoatClassId;
  name: string;
  hull: HullSpec;
  rig: {
    mastX: number; // mast step, from the transom (m)
    mastHeight: number; // above deck
    mastRadius: number;
    boomAbove: number; // gooseneck above deck
    houndsH: number; // jib halyard / trapeze wires
    kiteHeadH: number;
    jibTackBack: number; // jib tack, back from the bow
    kite: KiteRig;
  };
  /** Daggerboard slides vertically; a centreboard pivots up and aft into its case. */
  board: FoilDef & { pivot: boolean; caseH: number; clMax: number };
  rudder: FoilDef & { maxDeg: number };
  mainsheet: MainsheetRig;
  wings: { x0: number; x1: number; massEachKg: number } | null;
  /** Normal helming and crewing spots (x, m from the transom) and how far fore/aft they can move. */
  crew: { helmX: number; crewX: number; helmRange: [number, number]; crewRange: [number, number] };
  mass: { hullCgS: number; hullCgY: number; hullK: [number, number, number]; rigCgH: number };
  /** Residuary (wave-making) resistance / weight vs Froude number. */
  resid: Table;
  /** Dynamic (planing) lift / weight vs Froude number. */
  lift: Table;
  setup: BoatSetup;
  /** Sources and what's guessed, for the README and the UI. */
  notes: string;
}

// ---------------------------------------------------------------------------------------------
// ISO: 4.74 m skiff, wide flat aft sections, asymmetric kite on a sprit, optional wings.
// ---------------------------------------------------------------------------------------------
export const ISO: BoatClass = {
  id: 'iso',
  name: 'ISO',
  hull: {
    L: 4.74, B: 1.75, maxBeamS: 0.42, transomBeam: 0.8, bowFineExp: 0.7,
    rocker: { aftS: 0.35, aftRise: 0.025, bowRise: 0.33, bowExp: 2.2 },
    sheer: { aft: 0.42, lin: 0.06, cub: 0.12 },
    section: { aft: 2.4, fwdDrop: 0.8 },
    cockpit: { aftS: 0.04, fwdS: 0.6, sideDeckW: 0.3, floorY: 0.27, strapZ: 0.28 },
  },
  rig: {
    mastX: 2.85, mastHeight: 6.3, mastRadius: 0.035, boomAbove: 0.85, houndsH: 4.6, kiteHeadH: 5.8, jibTackBack: 0.15,
    kite: { kind: 'asym', spritLength: 1.15 },
  },
  board: { x: 2.7, span: 1.0, chord: 0.3, strips: 5, pivot: false, caseH: 0, clMax: 1.1 },
  rudder: { x: -0.1, span: 0.8, chord: 0.24, strips: 4, maxDeg: 35 },
  mainsheet: { kind: 'bridle', x: 0.08, halfSpan: 0.45, minLength: 0.92, maxLength: 1.6 },
  wings: { x0: 0.95, x1: 2.65, massEachKg: 3.5 },
  crew: { helmX: 1.45, crewX: 2.15, helmRange: [0.4, 2.6], crewRange: [1.0, 3.4] },
  mass: { hullCgS: 0.42, hullCgY: 0.24, hullK: [0.45, 1.3, 1.25], rigCgH: 2.6 },
  resid: [
    [0, 0], [0.2, 0.003], [0.3, 0.01], [0.35, 0.018], [0.4, 0.03], [0.45, 0.05], [0.5, 0.072], [0.55, 0.09],
    [0.6, 0.1], [0.7, 0.1], [0.8, 0.092], [1.0, 0.078], [1.3, 0.068], [2.0, 0.068],
  ],
  lift: [[0, 0], [0.4, 0], [0.5, 0.05], [0.7, 0.2], [1.0, 0.35], [1.5, 0.45], [3, 0.5]],
  setup: {
    // 100 kg hull, 14.3 m² upwind (main/jib split estimated), 18.8 m² asymmetric.
    hullMassKg: 100, rigMassKg: 14, helmMassKg: 72, crewMassKg: 65,
    mainAreaM2: 10.4, jibAreaM2: 3.9, gennakerAreaM2: 18.8, mastRakeDeg: 5,
    // 1.75 m hull, 2.0 m over the wings (published ISO beams)
    wings: false, wingWidthM: 0.125,
  },
  notes: 'LOA 4.74 m, beam 1.75 m (2.0 m over wings), hull 100 kg, 14.3 m² upwind, 18.8 m² gennaker. Lines, rig geometry and foils estimated.',
};

// ---------------------------------------------------------------------------------------------
// 420: 4.20 m round-bilge trainer/racer, symmetric spinnaker on a pole, single trapeze,
// pivoting centreboard, centre mainsheet.
// ---------------------------------------------------------------------------------------------
export const C420: BoatClass = {
  id: '420',
  name: '420',
  hull: {
    // Rounder, more V'd sections than a skiff, more rocker aft, a narrower transom and a deeper cockpit.
    L: 4.2, B: 1.63, maxBeamS: 0.45, transomBeam: 0.66, bowFineExp: 0.75,
    rocker: { aftS: 0.4, aftRise: 0.04, bowRise: 0.3, bowExp: 2.0 },
    sheer: { aft: 0.42, lin: 0.05, cub: 0.1 },
    section: { aft: 1.85, fwdDrop: 0.5 },
    cockpit: { aftS: 0.03, fwdS: 0.6, sideDeckW: 0.22, floorY: 0.2, strapZ: 0.25 },
  },
  rig: {
    mastX: 2.5, mastHeight: 5.95, mastRadius: 0.032, boomAbove: 0.78, houndsH: 4.45, kiteHeadH: 4.75, jibTackBack: 0.08,
    kite: { kind: 'sym', poleLength: 1.6, poleH: 1.1, minDeg: 6, maxDeg: 88 },
  },
  // Centreboard pivots near the top of its case; raising it swings the blade aft and up.
  board: { x: 2.45, span: 0.95, chord: 0.34, strips: 6, pivot: true, caseH: 0.3, clMax: 1.05 },
  rudder: { x: -0.08, span: 0.75, chord: 0.22, strips: 4, maxDeg: 35 },
  mainsheet: { kind: 'centre', x: 1.75 },
  wings: null,
  crew: { helmX: 1.3, crewX: 1.95, helmRange: [0.4, 2.3], crewRange: [0.9, 3.0] },
  mass: { hullCgS: 0.43, hullCgY: 0.22, hullK: [0.42, 1.15, 1.1], rigCgH: 2.4 },
  // Round bilge and more rocker: a little more wave-making through the hump, later and less planing lift.
  resid: [
    [0, 0], [0.2, 0.003], [0.3, 0.011], [0.35, 0.02], [0.4, 0.034], [0.45, 0.057], [0.5, 0.082], [0.55, 0.1],
    [0.6, 0.112], [0.7, 0.114], [0.8, 0.106], [1.0, 0.09], [1.3, 0.078], [2.0, 0.078],
  ],
  lift: [[0, 0], [0.45, 0], [0.55, 0.04], [0.75, 0.16], [1.0, 0.28], [1.5, 0.38], [3, 0.42]],
  setup: {
    // ≈100 kg rigged (published displacement), 7.45 + 2.8 = 10.25 m² upwind (published total), 9 m² spinnaker.
    hullMassKg: 86, rigMassKg: 14, helmMassKg: 58, crewMassKg: 64,
    mainAreaM2: 7.45, jibAreaM2: 2.8, gennakerAreaM2: 9, mastRakeDeg: 5,
    wings: false, wingWidthM: 0,
  },
  notes: 'LOA 4.20 m, beam 1.63 m, ≈100 kg rigged, 10.25 m² upwind (7.45 main + 2.8 jib), 9 m² spinnaker. Lines, rig heights, pole and foils estimated.',
};

export const BOAT_CLASSES: Record<BoatClassId, BoatClass> = { iso: ISO, '420': C420 };
export const boatClass = (id: BoatClassId): BoatClass => BOAT_CLASSES[id] ?? ISO;
