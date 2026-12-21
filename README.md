# Dinghy Sailing Sim

A 3D physics simulation of two-person trapeze dinghies, running in the browser: the **ISO** (asymmetric
gennaker on a sprit) and the **420** (symmetric spinnaker on a pole). Every environmental factor and every boat
control is a live variable.

```bash
npm install
npm run dev        # open the printed URL (add ?boat=420 to start in the 420)
npm test           # physics regression tests (headless)
npm run build      # static build in dist/
```

## Boats

Pick the boat at the top of the panel (or `?boat=420` in the URL). The physics is the same code for both;
each class is one definition in `src/physics/classes.ts` (hull lines, cockpit, rig, foils, how the kite and
mainsheet are rigged, where the crew sit, default setup).

| | ISO | 420 |
|---|---|---|
| Length × beam | 4.74 × 1.75 m (2.0 m over wings) | 4.20 × 1.63 m |
| Rigged weight | 114 kg | ≈100 kg |
| Upwind sail | 14.3 m² | 10.25 m² (7.45 main + 2.8 jib) |
| Kite | 18.8 m² asymmetric, retracting sprit | 9 m² symmetric, on a pole |
| Hull | wide, flat aft sections (skiff) | rounder bilge, more V and rocker, narrower transom |
| Board | daggerboard (slides up) | pivoting centreboard (swings aft) |
| Mainsheet | aft, off a transom bridle | centre, from a ratchet block on the floor |
| Trapeze | crew | crew |
| Wings | optional | none |

What's different on the 420, and why it matters on the water:

- **Symmetric spinnaker on a pole.** The tack sits on the pole end, to windward, and the luff moves with it.
  **O/I** square the pole back / ease it forward. Auto-trim squares it to the apparent wind
  (pole angle off the bow ≈ AWA − 90°). In a gybe the pole goes end-for-end through the forestay at
  hand speed. A symmetric kite is broader and, reaching with the pole on the forestay, can't hold its luff straight,
  so it loses lift as the apparent wind comes forward of about 110°. That's why the 420 kite reaches less
  well than the ISO's asymmetric.
- **Pivoting centreboard.** Raising it swings the blade aft and up into the case: less depth *and* the centre of
  lateral resistance moves aft (more lee helm), as on the real boat. Fully up, it's all inside the case.
- **Centre mainsheet.** The block is on the floor right under the boom, so the sheet pulls the boom down hard
  and can centre it. There's no bridle to adjust.
- **Less form stability.** GZ peaks at about 0.17 m at 30° (the ISO is about 0.26 m at 25°), and vanishes at about 60°.
- **Pace.** In 12 kn the sim gives about 5.0 kn upwind (ISO 5.7) and on a 16 kn kite reach about 11.6 kn (ISO 14.1).
  RYA Portsmouth Yardsticks are about 1105 (420) vs 922 (ISO), so the ratio is in the right place.
  Absolute reaching speeds share the ISO's likely optimism (see limitations).

## What's modelled

**Rigid body (6 DOF).** Position/velocity of the combined CG, quaternion attitude, body-frame angular velocity,
full inertia tensor rebuilt every step from hull, rig and crew positions. When the crew move, the system CG
stays put and the hull moves under them (momentum conserved). Hydrodynamic added mass in surge/heave/sway and
roll/pitch/yaw. Fixed 200 Hz step, semi-implicit Euler; stiff terms (sheets, sail-in-water) are integrated implicitly.

**Hydrostatics.** The hull's sealed tanks (side tanks, under-floor, bow and stern) are filled with ~900 volume cells. The open,
self-draining cockpit is left out, because it holds sea, not floatation (fine across the boat, because the righting moment comes
from a thin wedge at the bilge); each one's submerged fraction is computed
against the *local wave surface* at any attitude, so buoyancy, centre of buoyancy, wave-induced heave/pitch/roll
and capsize all fall out of the same calculation.

**Hull hydrodynamics.**
- Skin friction on ~200 surface panels (ITTC-57 line, Reynolds number from speed, length and water viscosity).
- Cross-flow pressure drag/damping on those panels, using the *water-relative* velocity (tide + wave orbitals).
- Residuary (wave-making) resistance vs Froude number with heel/trim penalties; hump around Fn 0.6.
- Planing lift vs Froude number whose centre moves with trim, plus stagnation pressure on the bow rocker
  when it digs in. That's where the pitch stiffness at speed comes from.
- Munk moment (a hull sliding sideways wants to turn broadside, which gives weather helm).
- Immersed-transom drag at low speed (the wide transom drags an eddy until it runs dry), which is why weight forward pays in light air.
- Heave and pitch damping from wave radiation (heave damping ratio about 0.35), plus realistic added mass (about 1.6× displacement).
  Wave pressure is felt at hull depth (Froude–Krylov, fading as e^−kd), not at the surface. Result: in regular head seas the hull
  slices through chop shorter than itself (heave under 0.1 of the wave at λ ≈ L/2, about 0.3 at λ ≈ 0.8 L) and rides waves
  much longer than itself (about 1×).
- The resulting stability curve: draft about 9.5 cm, GM about 0.95 m, GZ peaking at about 0.26 m at 25°, vanishing at about 65°.

**Foils.** Daggerboard (adjustable depth) and rudder in strip theory: finite-aspect-ratio lift slope, stall,
post-stall flat-plate behaviour to 180°, induced drag, loss of lift near the surface, and board downwash on the rudder.

**Sails.** Main, jib and gennaker, each split into horizontal strips that see their own apparent wind
(wind gradient, gusts, boat roll/pitch/yaw rates, heel geometry). Each sail swings freely about its luff and is
held only by its sheet (a one-sided rope), so they flog, weathervane, back and gybe on their own.
Backwinded soft sails at small angles flog rather than make lift. Slot effect: the jib's downwash heads the main and the
main's upwash lifts the jib. Leeches stretch open under load, so sails twist off in gusts. With the kite up, the jib is blanketed and the
main sits in downwash.

**Control lines** (led to both side decks, as on the real boat). Each one changes the sail shape
(depth, twist, groove width, how far in the sheet can bring the sail), and the forces follow from that:

| Line | Effect |
|---|---|
| Downhaul | flattens the luff, pulls the draft forward (wider groove), opens the top leech |
| Kicker | holds the leech down at any boom angle, so it controls twist when the main is eased; bends the mast, which flattens the top |
| Outhaul | flattens the foot, fading out by about ⅔ height |
| Jib barber hauler | pulls the lead in and down: tighter sheeting angle, firmer jib leech |
| Mainsheet bridle length | short = block low, sheet pulls down (tight leech) but the boom slides to leeward and can't centre; long = block high, boom centres but the leech twists |
| Forestay / rig tension | less forestay sag (flatter jib, narrower groove, points higher), plus some mast pre-bend |

The HUD shows the resulting main and jib depth, twist and sheet stop so you can see what each line did.

**Flow lines (V).** For a few sections of each sail, the incoming arrow is the apparent wind the physics
actually computed for that section. The flow lines either side are a schematic driven by its angle of attack:
attached and leaving the leech when trimmed, separating into a wake when stalled, flapping past when luffing.
The dashes move at a fraction of the real flow speed.

**Crew.** Helm and crew weights, and their positions fore/aft and athwartships (leeward → centre → side deck → full hike / flat on
the wire). **Wings** on or off: with them on, the rail you sit and trapeze from moves out (default 0.125 m each side,
from the published 1.75 m hull / 2.0 m overall beam). That's more leverage for 7 kg, and the wing tips drag if you heel
hard. In the sim wings cost a little speed below about 12 kn and pay off above about 16 kn. They move at finite speed, swap sides through tacks and gybes, and their mass and windage are real.

**Environment.**

| Group | Variables |
|---|---|
| Wind | speed, direction, gustiness, gust size (patches travel with the wind and show on the water), oscillating shifts, gradient |
| Weather | air temp, pressure, humidity → **air density**; water temp, salinity → **water density and viscosity**; rain, fog, cloud (visual) |
| Waves | JONSWAP wind-sea (auto from wind + fetch, or manual Hs/Tp), direction and spread, swell; finite-depth dispersion; depth-limited breaking |
| Tide | range, charted depth, hours from HW, stream rate/direction. The stream moves the water (so the boat), Doppler-shifts and steepens waves, and sets the depth. You can run aground. |

**Assists (optional).** Auto-hike (PI on heel), auto-trim (sheets to target angle of attack, eases the main
and kite when overpowered, throws the boom across in a gybe), autopilot. They only move the same controls you would;
no forces are faked. Turn them off and sail it yourself.

## How much help? (M)

The physics is the same on every level; only the virtual crew's jobs change.

| Level | Steering | Sheets | Hiking | Extras |
|---|---|---|---|---|
| **Easy** (default) | ←/→ turn the boat at a steady rate and it holds the course | auto-trimmed | auto | won't pinch into irons (hold into the wind to tack), auto-right after a capsize |
| **Normal** | same as Easy | you (W/S, Q/A, E/D) | auto | auto-right |
| **Realistic** | ←/→ move the tiller | you | you (Z/X) | none, press R to right it |

T tacks or gybes on any level. Touching a sheet key switches auto-trim off, and the level shows as "Custom".

## Instruments

- **Points-of-sail dial** (north-up): RYA zones round the true wind, the boat at its heading with the boom on
  its real side, a dashed course-over-ground line (shows tide and leeway), plus point of sail, tack, TWA and AWA.
  The wind defaults to coming from true north, so the north-up top camera reads like the classic diagram.
- **Centres** (K):
  - **CE**: where the total sail force acts.
  - **CLR**: where the sideways water force acts, from the hull, board and rudder plus the Munk couple,
    averaged over about a second.
  - **G** (boat + crew) and **B** (centroid of displaced water). Lines through G (weight, down) and B
    (buoyancy, up) show the righting couple, and the gap between them is **GZ**.
  - **M**: the transverse metacentre, shown once heeled more than 4°.
  - **HUD lead figures:** "CE ahead of CLR" is the live lead, near zero when the boat is balanced because the
    rudder makes up the rest. "Design" is the geometric lead from sail-area and underwater-area centroids.

- **Heel gauge**: clinometer seen from astern, with the hull section tilting, the crew drawn where they are,
  and your heel target marked. Green is flat, amber is losing drive, red is on the way over.
- **Sail trim mode (L)**: the boat steers itself at a chosen true wind angle (following any shifts) and the
  crew hike for you. The camera sits behind the helm looking up the rig, and the panel holds only sails,
  control lines and point-of-sail presets. A score shows your 2-second-average speed (VMG upwind and downwind)
  against the best you've managed at that angle and wind, so you can tell whether a change helped.
  In trim mode ←/→ change the wind angle and T changes tack.

## Controls

| Key | Action |
|---|---|
| ←/→ | rudder (springs back to centre) |
| W/S, Q/A, E/D | main, jib, gennaker sheet in/out |
| G | hoist/drop gennaker / spinnaker |
| O/I | spinnaker pole squared back / eased forward (420) |
| B/N | daggerboard / centreboard up/down |
| Z/X | crew out/in |
| H | auto-hike · **P** autopilot · **T** tack/gybe onto the mirror TWA |
| R | right a capsized boat |
| F | force arrows (sails, board, rudder, buoyancy, gravity, hull) |
| V | flow over the sails: green flowing, amber luffing, red stalled |
| K | the boat's centres: CE, CLR, G, B, M and the GZ righting lever |
| C | orbit / chase / top camera |
| L | sail trim mode on/off |
| Space | pause · **1–5** time scale |

All variables are also in the panel on the right. `window.sim` is exposed in the browser console.

## Honest limitations

- **Not calibrated against a real ISO polar.** Upwind numbers look right (≈6 kn in 12 kn), but kite-reaching
  speeds in 16 kn+ are probably 15–20% optimistic. The obvious next step is calibrating against logged GPS tracks.
- Dimensions from public sources: LOA 4.74 m, beam 1.75 m (2.0 m over the wings), hull 100 kg,
  14.3 m² upwind, 18.8 m² gennaker. The main/jib split, rig geometry, foil sizes and hull lines are
  plausible estimates, not class drawings. Everything is a variable or a number in `src/physics/classes.ts`.
- Linear (Airy) waves, no wave breaking on the boat, no spray, no cockpit flooding, no righting procedure
  (R puts it upright, as if you'd done it).
- The tide is a single harmonic with slack at HW/LW. Real harbours (Chichester included) are messier.
- **420 numbers.** Length, beam, rigged weight and the 10.25 m² upwind total are published figures. The 7.45/2.8 m²
  main/jib split and the 9 m² spinnaker are the commonly quoted class figures, but I haven't checked them against the
  current class rules. The hull lines, rig heights, mast position, pole length (1.6 m) and foil sizes are estimates.
  The mast position was set so the boat carries a touch of weather helm upwind.
- The spinnaker pole has no mass or windage, and there's no separate guy/sheet load: the guy sets the pole
  angle and the sheet stops the clew, as for the other sails.
- Older club 420s sheet from the transom. The sim has the modern centre-mainsheet layout.
- More boats (470, 49er) are next. Adding one is mostly a new entry in `classes.ts`.

## Layout

```
src/physics/   pure TypeScript physics. No DOM; runs in Node for tests
  classes.ts     boat class definitions (ISO, 420): hull, rig, foils, rigging, defaults
  sim.ts         fixed-step loop (setClass swaps boats)
  boat.ts        rigid body, hull, foils, sails, crew
  hull.ts        parametric hull (from a class's hull spec), volume cells, skin panels
  coeffs.ts      lift/drag models (foils, soft sails, 0–180°)
  environment.ts weather → densities, tide, wind field
  waves.ts       spectrum, dispersion, orbital velocities
  assist.ts      auto-hike / auto-trim / autopilot
src/render/    three.js
  water.ts       GPU sea (same wave components as physics), wind ripples, whitecaps, wake/slick, bow wave
  sky.ts         physical sky + drifting cumulus; captured to a cube map the sea and boat reflect
  boatView.ts    hull, rigging, sheets, sails, crew (everything casts shadows)
  sailTextures.ts sail cloth: seams, battens, tell-tales, window, class mark and sail number
src/ui/        lil-gui variables panel, HUD instruments
tests/         vitest physics checks
```
