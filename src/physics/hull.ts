import { clamp, smoothstep } from './math';
import type { HullSpec } from './classes';

/**
 * Parametric planing-dinghy hull built from a class's principal dimensions and a few shape
 * numbers (see classes.ts). Body frame: origin at the transom on the centreline at the lowest
 * point of the rocker; x forward (bow at x = L), y up, z to starboard. `s` = 0 at the transom … 1 at the bow.
 *
 * These are plausible shapes, not copies of the real lines plans.
 */
export interface Cell { x: number; y: number; z: number; vol: number; hx: number; hy: number; hz: number; col: number }
export interface Panel { x: number; y: number; z: number; nx: number; ny: number; nz: number; area: number; size: number }

/** Buoyancy grid resolution. Fine across the boat: the righting moment comes from a thin wedge at the bilge. */
export const CELL_GRID = { ns: 20, nv: 5, nz: 10 };

export class Hull {
  readonly L: number;
  readonly B: number;
  constructor(public readonly spec: HullSpec) {
    this.L = spec.L;
    this.B = spec.B;
  }
  get cockpit() { return this.spec.cockpit; }

  /** Deck-level half-beam fraction (of B/2): transom beam → max beam → fine bow. */
  beamFrac(s: number): number {
    const { maxBeamS: m, transomBeam: t0, bowFineExp } = this.spec;
    s = clamp(s, 0, 1);
    if (s < m) return t0 + (1 - t0) * Math.sin((Math.PI / 2) * (s / m));
    const u = (s - m) / (1 - m);
    return Math.pow(Math.max(0, 1 - u * u), bowFineExp);
  }

  /** Bottom (keel line) height — the rocker. */
  keelY(s: number): number {
    const r = this.spec.rocker;
    s = clamp(s, 0, 1);
    if (s < r.aftS) return r.aftRise * ((r.aftS - s) / r.aftS) ** 2;
    return r.bowRise * ((s - r.aftS) / (1 - r.aftS)) ** r.bowExp;
  }

  /** Sheer (gunwale) height. */
  sheerY(s: number): number {
    const h = this.spec.sheer;
    s = clamp(s, 0, 1);
    return h.aft + h.lin * s + h.cub * s ** 3;
  }

  /** Deck height at body x (m). */
  deckAt(x: number): number { return this.sheerY(x / this.L); }

  /** Section fullness exponent: fuller aft (planing), finer V forward. */
  sectionPower(s: number): number {
    const p = this.spec.section;
    return p.aft - p.fwdDrop * smoothstep(0.55, 1, s);
  }

  /** Half-breadth of the hull at station s and height y (0 outside the hull). */
  halfBreadth(s: number, y: number): number {
    const yk = this.keelY(s);
    const ys = this.sheerY(s);
    if (y <= yk || y > ys + 1e-9) return 0;
    const t = (y - yk) / (ys - yk);
    const p = this.sectionPower(s);
    return (this.B / 2) * this.beamFrac(s) * Math.pow(1 - Math.pow(1 - t, p), 1 / p);
  }

  /** Point on the hull skin: t = 0 keel … 1 sheer, side = ±1 (starboard +). */
  hullPoint(s: number, t: number, side: number): [number, number, number] {
    const yk = this.keelY(s);
    const ys = this.sheerY(s);
    const y = yk + t * (ys - yk);
    const p = this.sectionPower(s);
    const hb = (this.B / 2) * this.beamFrac(s) * Math.pow(Math.max(0, 1 - Math.pow(1 - t, p)), 1 / p);
    return [s * this.L, y, side * hb];
  }

  /** Half-beam of the gunwale at body x (m). */
  gunwaleZ(x: number): number { return this.hullPoint(clamp(x / this.L, 0, 1), 1, 1)[2]; }

  /** Inner edge of the side decks (the coaming) at station s. */
  cockpitInnerZ(s: number): number {
    return Math.max(0.12, (this.B / 2) * this.beamFrac(s) - this.spec.cockpit.sideDeckW);
  }

  private inCockpit(s: number, y: number, z: number): boolean {
    const c = this.spec.cockpit;
    return s > c.aftS && s < c.fwdS && y > c.floorY && Math.abs(z) < this.cockpitInnerZ(s);
  }

  /** Volume cells filling the (sealed, self-draining) hull — used for buoyancy at any attitude. */
  buildCells(ns = CELL_GRID.ns, nv = CELL_GRID.nv, nz = CELL_GRID.nz): Cell[] {
    const cells: Cell[] = [];
    const L = this.L;
    const dx = L / ns;
    for (let i = 0; i < ns; i++) {
      const s = (i + 0.5) / ns;
      const yk = this.keelY(s);
      const ys = this.sheerY(s);
      const dy = (ys - yk) / nv;
      for (let j = 0; j < nv; j++) {
        const y = yk + (j + 0.5) * dy;
        const hb = this.halfBreadth(s, y);
        if (hb <= 1e-4) continue;
        const dz = (2 * hb) / nz;
        for (let k = 0; k < nz; k++) {
          if (this.inCockpit(s, y, -hb + (k + 0.5) * dz)) continue; // open cockpit: not buoyant
          cells.push({ x: s * L, y, z: -hb + (k + 0.5) * dz, vol: dx * dy * dz, hx: dx / 2, hy: dy / 2, hz: dz / 2, col: i * nz + k });
        }
      }
    }
    return cells;
  }

  /** Skin panels (outward normals) — used for wetted area, skin friction and cross-flow damping. */
  buildPanels(ns = 20, nt = 5): Panel[] {
    const panels: Panel[] = [];
    const L = this.L;
    const push = (a: number[], b: number[], c: number[], d: number[], ref: number[]) => {
      const cx = (a[0] + b[0] + c[0] + d[0]) / 4;
      const cy = (a[1] + b[1] + c[1] + d[1]) / 4;
      const cz = (a[2] + b[2] + c[2] + d[2]) / 4;
      const e1 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const e2 = [d[0] - b[0], d[1] - b[1], d[2] - b[2]];
      let nx = e1[1] * e2[2] - e1[2] * e2[1];
      let ny = e1[2] * e2[0] - e1[0] * e2[2];
      let nz = e1[0] * e2[1] - e1[1] * e2[0];
      const len = Math.hypot(nx, ny, nz);
      if (len < 1e-8) return;
      nx /= len; ny /= len; nz /= len;
      if (nx * (cx - ref[0]) + ny * (cy - ref[1]) + nz * (cz - ref[2]) < 0) { nx = -nx; ny = -ny; nz = -nz; }
      const area = len / 2;
      panels.push({ x: cx, y: cy, z: cz, nx, ny, nz, area, size: Math.sqrt(area) });
    };
    const hp = (s: number, t: number, side: number) => this.hullPoint(s, t, side);
    for (const side of [-1, 1]) {
      for (let i = 0; i < ns; i++) {
        const s0 = i / ns, s1 = (i + 1) / ns;
        const sm = (s0 + s1) / 2;
        const ref = [sm * L, (this.keelY(sm) + this.sheerY(sm)) / 2 + 0.05, 0];
        for (let j = 0; j < nt; j++) {
          const t0 = j / nt, t1 = (j + 1) / nt;
          push(hp(s0, t0, side), hp(s1, t0, side), hp(s1, t1, side), hp(s0, t1, side), ref);
        }
      }
    }
    // Transom
    for (let j = 0; j < nt; j++) {
      const t0 = j / nt, t1 = (j + 1) / nt;
      push(hp(0, t0, -1), hp(0, t0, 1), hp(0, t1, 1), hp(0, t1, -1), [1, 0.25, 0]);
    }
    return panels;
  }
}
