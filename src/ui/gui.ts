import GUI from 'lil-gui';
import { applyAssistLevel, type AssistLevel, type SimParams } from '../physics/params';
import { BOAT_CLASSES, type BoatClass, type BoatClassId } from '../physics/classes';

export interface ViewOptions {
  paused: boolean;
  timeScale: number;
  camera: 'orbit' | 'chase' | 'top' | 'trim';
  showForces: boolean;
  showFlow: boolean;
  showCentres: boolean;
  showTrack: boolean;
  forceScaleN: number;
}

export interface GuiActions {
  reset: () => void;
  rightBoat: () => void;
  startAt: (twaDeg: number) => void;
  trimMode: () => void;
  assistChanged: () => void;
  setClass: (id: BoatClassId) => void;
}

/** The panel, plus a hook to relabel/hide controls when the boat class changes. */
export interface SimGui { gui: GUI; setClass: (cls: BoatClass) => void }

type Ctl = ReturnType<GUI['add']>;
/** Names and visibility for the class-dependent controls. */
export interface ClassCtls {
  kiteHoist?: Ctl; kiteSheet?: Ctl; kiteArea?: Ctl; pole?: Ctl; bridle?: Ctl; wings?: Ctl; wingWidth?: Ctl; board?: Ctl;
}
export function applyClassToCtls(k: ClassCtls, cls: BoatClass) {
  const sym = cls.rig.kite.kind === 'sym';
  const kite = sym ? 'Spinnaker' : 'Gennaker';
  k.kiteHoist?.name(`${kite} hoisted (G)`);
  k.kiteSheet?.name(`${kite} sheet  E/D`);
  k.kiteArea?.name(`${kite} area (m²)`);
  k.pole?.show(sym);
  if (cls.mainsheet.kind === 'bridle') k.bridle?.min(cls.mainsheet.minLength).max(cls.mainsheet.maxLength).show();
  else k.bridle?.hide();
  k.wings?.show(!!cls.wings);
  k.wingWidth?.show(!!cls.wings);
  k.board?.name(`${cls.board.pivot ? 'Centreboard' : 'Daggerboard'} down  B/N`);
}

/** Every physics variable, grouped like a sailor thinks about them. */
export function buildGui(p: SimParams, view: ViewOptions, act: GuiActions): SimGui {
  const gui = new GUI({ title: 'Dinghy sim — variables', width: 300 });
  const L = (c: ReturnType<GUI['add']>) => c.decimals(2).listen();
  const k: ClassCtls = {};

  const classes = Object.fromEntries(Object.values(BOAT_CLASSES).map((c) => [c.name, c.id]));
  gui.add(p, 'boatClass', classes).name('Boat').listen().onChange((id: BoatClassId) => act.setClass(id));

  const c0 = p.controls;
  const assists = gui.addFolder('How much help?');
  assists.add(c0, 'assistLevel', { 'Easy: steer, crew do the rest': 'easy', 'Normal: you trim': 'normal', 'Realistic: you do it all': 'realistic', Custom: 'custom' })
    .name('Assist level (M)').listen().onChange((v: AssistLevel) => { applyAssistLevel(c0, v); act.assistChanged(); });
  const custom = () => { c0.assistLevel = 'custom'; act.assistChanged(); };
  assists.add(c0, 'steerAssist').name('Steer by course (arrows)').listen().onChange(custom);
  assists.add(c0, 'noGoGuard').name('No-go guard (hold to tack)').listen().onChange(custom);
  assists.add(c0, 'autoRight').name('Auto-right after capsize').listen().onChange(custom);

  const sim = gui.addFolder('Simulation');
  sim.add(view, 'paused').name('Paused (Space)').listen();
  sim.add(view, 'timeScale', { '¼×': 0.25, '½×': 0.5, '1×': 1, '2×': 2, '4×': 4 }).name('Time scale');
  sim.add(view, 'camera', ['orbit', 'chase', 'top']).name('Camera (C)').listen();
  sim.add(view, 'showForces').name('Show forces (F)').listen();
  sim.add(view, 'showFlow').name('Show flow over sails (V)').listen();
  sim.add({ trim: () => act.trimMode() }, 'trim').name('⛵ Sail trim mode (L)');
  sim.add(view, 'showCentres').name('Show centres CE/CLR/G/B/M (K)').listen();
  sim.add(view, 'forceScaleN', 50, 1000, 10).name('Force arrow N per m');
  sim.add(view, 'showTrack').name('Show ground track');
  const start = { twa: 50 };
  sim.add(start, 'twa', -180, 180, 5).name('Restart at TWA°');
  sim.add({ go: () => act.startAt(start.twa) }, 'go').name('↺ Restart at that TWA');
  sim.add(act, 'rightBoat').name('⤴ Right the boat (R)');
  sim.add(act, 'reset').name('↺ Reset everything');

  const wind = gui.addFolder('Wind');
  wind.add(p.wind, 'speedKn', 0, 35, 0.5).name('True wind (kn @10 m)');
  wind.add(p.wind, 'fromDeg', 0, 359, 1).name('From (°T)');
  wind.add(p.wind, 'gustiness', 0, 1, 0.01).name('Gustiness');
  wind.add(p.wind, 'gustScaleM', 20, 400, 5).name('Gust size (m)');
  wind.add(p.wind, 'shiftAmpDeg', 0, 30, 0.5).name('Shift amplitude (°)');
  wind.add(p.wind, 'shiftPeriodS', 10, 900, 5).name('Shift period (s)');
  wind.add(p.wind, 'gradientExp', 0.05, 0.35, 0.005).name('Gradient exponent');

  const wx = gui.addFolder('Weather');
  wx.add(p.weather, 'airTempC', -10, 40, 0.5).name('Air temp (°C)');
  wx.add(p.weather, 'pressureHPa', 950, 1050, 1).name('Pressure (hPa)');
  wx.add(p.weather, 'humidityPct', 0, 100, 1).name('Humidity (%)');
  wx.add(p.weather, 'waterTempC', 0, 32, 0.5).name('Water temp (°C)');
  wx.add(p.weather, 'salinityPSU', 0, 40, 0.5).name('Salinity (PSU)');
  wx.add(p.weather, 'rain', 0, 1, 0.01).name('Rain');
  wx.add(p.weather, 'fog', 0, 1, 0.01).name('Fog');
  wx.add(p.weather, 'cloud', 0, 1, 0.01).name('Cloud');
  wx.close();

  const wv = gui.addFolder('Waves');
  wv.add(p.waves, 'autoFromWind').name('Wind-sea from wind + fetch');
  wv.add(p.waves, 'fetchKm', 0.2, 200, 0.1).name('Fetch (km)');
  wv.add(p.waves, 'heightM', 0, 3, 0.01).name('Hs (m) [manual]');
  wv.add(p.waves, 'periodS', 0.8, 12, 0.1).name('Tp (s) [manual]');
  wv.add(p.waves, 'lockToWind').name('Sea from wind direction');
  wv.add(p.waves, 'fromDeg', 0, 359, 1).name('Sea from (°T)');
  wv.add(p.waves, 'spreadDeg', 0, 90, 1).name('Directional spread (°)');
  wv.add(p.waves, 'swellHeightM', 0, 3, 0.01).name('Swell height (m)');
  wv.add(p.waves, 'swellPeriodS', 4, 20, 0.1).name('Swell period (s)');
  wv.add(p.waves, 'swellFromDeg', 0, 359, 1).name('Swell from (°T)');
  wv.add(p.waves, 'seed', 1, 999, 1).name('Random seed');
  wv.close();

  const td = gui.addFolder('Tide');
  td.add(p.tide, 'rangeM', 0, 8, 0.05).name('Range (m)');
  td.add(p.tide, 'chartDepthM', -2, 20, 0.1).name('Charted depth (m)');
  L(td.add(p.tide, 'hoursFromHW', -6.2, 6.2, 0.05).name('Hours from HW'));
  td.add(p.tide, 'periodH', 11, 13, 0.01).name('Period (h)');
  td.add(p.tide, 'maxStreamKn', 0, 5, 0.05).name('Max stream (kn)');
  td.add(p.tide, 'floodToDeg', 0, 359, 1).name('Flood sets to (°T)');
  td.add(p.tide, 'advanceWithSim').name('Tide clock runs');
  td.close();

  const c = p.controls;
  const helm = gui.addFolder('Helm & foils');
  L(helm.add(c, 'rudderDeg', -35, 35, 0.5).name('Rudder ° (+ = to starboard)  ←/→'));
  k.board = L(helm.add(c, 'boardDown', 0, 1, 0.01).name('Daggerboard down  B/N'));
  (helm.add(c, 'autopilot').name('Autopilot (P)')).listen();
  L(helm.add(c, 'autopilotHeadingDeg', 0, 359, 1).name('Autopilot heading (°)'));

  const sails = gui.addFolder('Sails & strings');
  L(sails.add(c, 'mainsheet', 0, 1, 0.01).name('Mainsheet  W/S'));
  L(sails.add(c, 'jibSheet', 0, 1, 0.01).name('Jib sheet  Q/A'));
  k.kiteHoist = (sails.add(c, 'gennakerHoisted').name('Gennaker hoisted (G)')).listen();
  k.kiteSheet = L(sails.add(c, 'gennakerSheet', 0, 1, 0.01).name('Gennaker sheet  E/D'));
  k.pole = L(sails.add(c, 'poleAft', 0, 1, 0.01).name('Pole: forestay … squared back  I/O'));
  (sails.add(c, 'autoTrim').name('Auto-trim sheets')).listen().onChange(custom);

  // Led to both side decks on the real boat; 0 = fully eased … 1 = bar tight.
  const lines = gui.addFolder('Control lines');
  L(lines.add(c, 'downhaul', 0, 1, 0.01).name('Downhaul (cunningham)'));
  L(lines.add(c, 'kicker', 0, 1, 0.01).name('Kicker'));
  L(lines.add(c, 'outhaul', 0, 1, 0.01).name('Outhaul'));
  L(lines.add(c, 'barberHauler', 0, 1, 0.01).name('Jib barber hauler (in & down)'));
  k.bridle = L(lines.add(c, 'bridleLengthM', 0.9, 1.6, 0.01).name('Mainsheet bridle length (m)'));
  L(lines.add(c, 'forestayTension', 0, 1, 0.01).name('Forestay / rig tension'));

  const crew = gui.addFolder('Crew');
  crew.add(p.setup, 'helmMassKg', 30, 120, 1).name('Helm weight (kg)').listen();
  crew.add(p.setup, 'crewMassKg', 30, 120, 1).name('Crew weight (kg)').listen();
  k.wings = crew.add(p.setup, 'wings').name('Wings fitted').listen();
  L(crew.add(c, 'helmOut', -0.5, 1, 0.01).name('Helm out (0.5 side, 1 hike)'));
  L(crew.add(c, 'helmFwd', -0.8, 0.8, 0.01).name('Helm fore/aft (m)'));
  L(crew.add(c, 'crewOut', -0.5, 1, 0.01).name('Crew out (1 = flat on wire)  Z/X'));
  L(crew.add(c, 'crewFwd', -0.8, 0.8, 0.01).name('Crew fore/aft (m)'));
  crew.add(c, 'side', ['auto', 'port', 'starboard']).name('Side').listen();
  (crew.add(c, 'autoHike').name('Auto-hike (H)')).listen().onChange(custom);
  crew.add(c, 'heelTargetDeg', 0, 20, 0.5).name('Auto-hike heel target (°)');

  const su = gui.addFolder('Boat setup');
  su.add(p.setup, 'hullMassKg', 60, 200, 1).name('Hull mass (kg)').listen();
  su.add(p.setup, 'rigMassKg', 5, 40, 1).name('Rig mass (kg)').listen();
  k.wingWidth = su.add(p.setup, 'wingWidthM', 0.05, 0.4, 0.005).name('Wing width each side (m)').listen();
  su.add(p.setup, 'mainAreaM2', 4, 16, 0.05).name('Main area (m²)').listen();
  su.add(p.setup, 'jibAreaM2', 1, 8, 0.05).name('Jib area (m²)').listen();
  k.kiteArea = su.add(p.setup, 'gennakerAreaM2', 5, 30, 0.1).name('Gennaker area (m²)').listen();
  su.add(p.setup, 'mastRakeDeg', -2, 10, 0.25).name('Mast rake (°)').listen();
  su.close();

  if (window.innerWidth < 700) gui.close();
  return { gui, setClass: (cls) => applyClassToCtls(k, cls) };
}
