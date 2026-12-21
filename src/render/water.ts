import * as THREE from 'three';
import type { WaveField } from '../physics/waves';
import type { WindField } from '../physics/environment';
import type { Boat } from '../physics/boat';

export const MAX_WAVES = 16;
/** Wake trail points kept (one dropped every TRAIL_DT s of sim time). */
export const TRAIL_N = 40;
const TRAIL_DT = 0.3;

/**
 * Ocean surface displaced on the GPU by exactly the same wave components the physics uses,
 * so what you see is what the hull feels. Gust patches from the wind field darken the water.
 * Shading is done in linear light and goes through the renderer's tone mapping like everything else.
 */
const vert = /* glsl */ `
  #define MAXW ${MAX_WAVES}
  uniform vec4 uWave[MAXW];   // kx, kz, amp, phaseNow
  uniform int uCount;
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying float vSlope;
  varying float vEta;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    float eta = 0.0, dx = 0.0, dz = 0.0;
    for (int i = 0; i < MAXW; i++) {
      if (i >= uCount) break;
      vec4 w = uWave[i];
      float th = w.x * wp.x + w.y * wp.z + w.w;
      eta += w.z * cos(th);
      float s = -w.z * sin(th);
      dx += s * w.x;
      dz += s * w.y;
    }
    wp.y += eta;
    vNormal = normalize(vec3(-dx, 1.0, -dz));
    vSlope = length(vec2(dx, dz));
    vEta = eta;
    vWorld = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const frag = /* glsl */ `
  #define TRAIL_N ${TRAIL_N}
  uniform samplerCube uEnv;   // the sky (with clouds), rendered linear
  uniform float uEnvOK;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uDeep;
  uniform vec3 uShallow;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform vec4 uGust[4];      // kx, kz, phaseNow, _
  uniform float uGustAmp;
  uniform float uRipple;
  uniform float uTime;
  uniform vec2 uWindDir;      // unit, the way the wind blows
  uniform float uCaps;        // whitecap coverage, 0..~0.1
  uniform vec4 uTrail[TRAIL_N]; // x, z, distance behind the boat along the track (m), age (s)
  uniform float uTrailV[TRAIL_N]; // boat speed through the water when the point was dropped (m/s)
  uniform int uTrailCount;
  uniform vec4 uWakeBox;      // min x,z  max x,z of everything the wake can touch
  uniform vec4 uHull;         // stern x,z  bow x,z (waterline)
  uniform vec2 uHullB;        // waterline half-beam, speed through the water
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying float vSlope;
  varying float vEta;

  float gust(vec2 p) {
    float g = 0.0;
    for (int i = 0; i < 4; i++) g += sin(uGust[i].x * p.x + uGust[i].y * p.y + uGust[i].z);
    return g / sqrt(2.0);
  }
  float hash(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
  // value noise with analytic derivatives: (value, d/dx, d/dy)
  vec3 noised(vec2 x) {
    vec2 i = floor(x), f = fract(x);
    vec2 u = f * f * (3.0 - 2.0 * f), du = 6.0 * f * (1.0 - f);
    float a = hash(i), b = hash(i + vec2(1.0, 0.0)), c = hash(i + vec2(0.0, 1.0)), d = hash(i + vec2(1.0, 1.0));
    return vec3(a + (b - a) * u.x + (c - a) * u.y + (a - b - c + d) * u.x * u.y,
                du * (vec2(b - a, c - a) + (a - b - c + d) * u.yx));
  }
  float noise(vec2 x) { return noised(x).x; }

  // Wind ripples: a few octaves of noise, stretched across the wind and drifting downwind.
  vec2 ripples(vec2 p, float px) {
    vec2 wd = uWindDir, wc = vec2(-wd.y, wd.x);
    vec2 q = vec2(dot(p, wd), dot(p, wc));
    vec2 g = vec2(0.0);
    float amp = 1.0, f = 1.9;
    for (int o = 0; o < 4; o++) {
      // fade an octave out before it gets smaller than a pixel (stops the shimmer/moire)
      float fade = 1.0 - smoothstep(0.25, 0.7, px * f);
      vec2 s = vec2(q.x * f - uTime * (0.9 + 0.35 * float(o)), q.y * f * 0.45) + float(o) * 17.3;
      vec3 n = noised(s);
      g += amp * fade * vec2(n.y * f, n.z * f * 0.45);
      amp *= 0.55; f *= 2.1;
    }
    // back to world x/z
    return g.x * wd + g.y * wc;
  }

  float fbm3(vec2 p) { return 0.55 * noise(p) + 0.3 * noise(p * 2.3 + 5.1) + 0.15 * noise(p * 5.1 + 1.7); }

  // What the boat leaves behind it, from the trail of transom positions:
  //  x: white water — churned, lacy foam straight behind the transom; only really there once she's fast
  //  y: the two arms of the Kelvin wave pattern (19.5° either side of the track)
  //  z: the slick — a smoothed strip where the hull has flattened the ripples, visible even at low speed
  vec3 wake(vec2 p) {
    float best = 1e6, sAlong = 0.0, age = 0.0, v = 0.0;
    for (int i = 0; i < TRAIL_N - 1; i++) {
      if (i + 1 >= uTrailCount) break;
      vec4 A = uTrail[i], B = uTrail[i + 1];
      vec2 ab = B.xy - A.xy;
      float t = clamp(dot(p - A.xy, ab) / max(dot(ab, ab), 1e-4), 0.0, 1.0);
      float d = length(p - A.xy - ab * t);
      if (d < best) { best = d; sAlong = mix(A.z, B.z, t); age = mix(A.w, B.w, t); v = mix(uTrailV[i], uTrailV[i + 1], t); }
    }
    float halfW = uHullB.x * 0.45 + 0.07 * sAlong;
    float core = 1.0 - smoothstep(halfW * 0.3, halfW, best);
    // white water: ~nothing at 4 kn, plenty once planing (~10 kn+)
    float fast = smoothstep(2.2, 5.5, v);
    float lace = fbm3(p * 3.0 + vec2(age * 0.7, 0.0));
    float churn = core * fast * smoothstep(0.35 + 0.05 * age, 0.6 + 0.05 * age, lace) * exp(-age / 6.0);
    churn = max(churn, core * fast * exp(-age / 0.6) * 0.8); // solid right at the transom
    float armD = abs(best - 0.354 * sAlong);
    float arm = exp(-armD * armD / (0.03 + 0.015 * sAlong)) * exp(-sAlong / 15.0) * smoothstep(1.0, 3.5, v) * smoothstep(0.5, 3.0, sAlong);
    float slick = (1.0 - smoothstep(halfW * 0.8, halfW * 1.6, best)) * exp(-age / 20.0) * smoothstep(0.6, 1.8, v);
    return vec3(churn, arm, slick);
  }

  // White water round the hull at the waterline: a small bow wave, growing with speed.
  float hullFoam(vec2 p) {
    vec2 st = uHull.xy, bw = uHull.zw;
    vec2 ax = bw - st;
    float L = length(ax);
    if (L < 0.1) return 0.0;
    ax /= L;
    vec2 r = p - st;
    float t = dot(r, ax) / L;
    if (t < 0.0 || t > 1.12) return 0.0;
    float lat = abs(dot(r, vec2(-ax.y, ax.x)));
    float tt = clamp(t, 0.0, 1.0);
    float hb = uHullB.x * mix(0.82, 1.0, smoothstep(0.0, 0.35, tt)) * clamp(1.0 - pow(max(tt - 0.4, 0.0) / 0.6, 1.7), 0.0, 1.0);
    float v = uHullB.y;
    float spd = smoothstep(1.2, 5.0, v);
    // the bow wave sits forward; when planing the spray sheet runs further aft
    float where = smoothstep(0.55, 0.85, tt) + smoothstep(3.5, 6.0, v) * 0.6 * smoothstep(0.25, 0.6, tt);
    float band = 0.04 + 0.2 * spd;
    float out_ = lat - hb;
    float f = smoothstep(-0.03, 0.02, out_) * (1.0 - smoothstep(0.0, band, out_));
    f *= spd * clamp(where, 0.0, 1.0) * (1.0 - smoothstep(1.0, 1.12, t));
    return f * smoothstep(0.35, 0.65, fbm3(p * 7.0 + uTime * 1.5));
  }

  vec3 skyAt(vec3 r) {
    r.y = max(r.y, 0.0);
    r = normalize(r + vec3(0.0, 0.02, 0.0));
    vec3 grad = mix(uHorizon, uZenith, clamp(r.y * 1.6, 0.0, 1.0));
    return uEnvOK > 0.5 ? textureCube(uEnv, r).rgb : grad;
  }

  void main() {
    float dist = length(cameraPosition - vWorld);
    float px = dist * 0.0015 + 0.002;       // rough metres per pixel
    vec3 n = normalize(vNormal);
    bool nearWake = all(greaterThan(vWorld.xz, uWakeBox.xy)) && all(lessThan(vWorld.xz, uWakeBox.zw));
    vec3 wk = nearWake ? wake(vWorld.xz) : vec3(0.0);
    float g = gust(vWorld.xz);
    float rip = uRipple * (1.0 + 0.7 * g * uGustAmp) * (1.0 - 0.75 * wk.z);
    vec2 rg = ripples(vWorld.xz, px) * 0.028 * rip;
    n = normalize(n + vec3(-rg.x, 0.0, -rg.y));
    vec3 v = normalize(cameraPosition - vWorld);
    float cosV = max(dot(n, v), 0.0);
    // Schlick Fresnel, capped: a rough sea never reflects like a mirror even at grazing angles
    float fres = min(0.02 + 0.98 * pow(1.0 - cosV, 5.0), 0.6);
    vec3 r = reflect(-v, n);
    vec3 sky = skyAt(r);
    // water body: light scattered back up out of the water, brighter where the wave is thin (crests)
    float sunUp = max(uSunDir.y, 0.0);
    vec3 body = mix(uDeep, uShallow, clamp(0.35 + vEta * 1.6 + 0.4 * vSlope, 0.0, 1.0));
    float back = pow(max(dot(v, -vec3(uSunDir.x, 0.0, uSunDir.z)), 0.0), 3.0) * clamp(vEta * 4.0 + 0.3, 0.0, 1.0);
    body += uShallow * back * 0.8;
    body *= (0.35 + 0.65 * sunUp) * length(uSunColor) * 0.6 + 0.25;
    // gusts read as darker, rougher patches, like on the real water
    body *= 1.0 - 0.15 * clamp(g * uGustAmp, -1.0, 1.0);
    vec3 col = mix(body, sky, fres);
    // sun: a tight glint off each ripple and a broader sheen
    float sd = max(dot(r, uSunDir), 0.0);
    col += uSunColor * (pow(sd, 900.0) * 18.0 + pow(sd, 120.0) * 1.2 + pow(sd, 12.0) * 0.05);
    // whitecaps: breaking crests on steep waves, plus wind-driven white horses
    float capN = noise(vWorld.xz * 0.35 + uWindDir * uTime * 0.6) * noise(vWorld.xz * 1.3 - uWindDir * uTime * 0.4);
    float caps = smoothstep(1.0 - uCaps * 4.0, 1.0 - uCaps * 4.0 + 0.08, capN + 0.3 * clamp(vEta * 3.0, 0.0, 1.0)) * step(0.001, uCaps);
    float foam = max(smoothstep(0.32, 0.55, vSlope + 0.05 * noise(vWorld.xz * 1.7)), caps);
    if (nearWake) {
      foam = max(foam, wk.x);
      col += uZenith * 0.25 * wk.y;         // the wake's wave arms catch the light
      foam = max(foam, hullFoam(vWorld.xz));
    }
    // foam is a bright diffuse white, lit by sun and sky (HDR units, like the sky)
    vec3 foamCol = vec3(0.9, 0.93, 0.95) * (0.4 + 0.6 * sunUp) * length(uSunColor) * 1.7 + uZenith * 0.3;
    col = mix(col, foamCol, clamp(foam, 0.0, 1.0) * 0.85);
    float f = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
    col = mix(col, uFogColor, clamp(f, 0.0, 1.0));
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** Non-uniform grid: ~0.5 m spacing under the boat, stretching to kilometres at the edge. */
function buildGrid(N = 384, R = 1500, a = 0.06): THREE.BufferGeometry {
  const map = (u: number) => R * (a * u + (1 - a) * u ** 5);
  const pos = new Float32Array((N + 1) * (N + 1) * 3);
  let k = 0;
  for (let j = 0; j <= N; j++) {
    const z = map((j / N) * 2 - 1);
    for (let i = 0; i <= N; i++) {
      pos[k++] = map((i / N) * 2 - 1);
      pos[k++] = 0;
      pos[k++] = z;
    }
  }
  const idx = new Uint32Array(N * N * 6);
  k = 0;
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const a0 = j * (N + 1) + i, a1 = a0 + 1, b0 = a0 + N + 1, b1 = b0 + 1;
      idx[k++] = a0; idx[k++] = b0; idx[k++] = a1;
      idx[k++] = a1; idx[k++] = b0; idx[k++] = b1;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), R * 2);
  return geo;
}

interface TrailPt { x: number; z: number; t: number; v: number }

export class Water {
  mesh: THREE.Mesh;
  uniforms: Record<string, THREE.IUniform>;
  private trail: TrailPt[] = [];
  private lastDrop = -1e9;
  private lastT = 0;

  constructor() {
    this.uniforms = {
      uWave: { value: Array.from({ length: MAX_WAVES }, () => new THREE.Vector4()) },
      uCount: { value: 0 },
      uEnv: { value: null },
      uEnvOK: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uSunColor: { value: new THREE.Color(1, 0.95, 0.85) },
      uZenith: { value: new THREE.Color(0x3a6ea5) },
      uHorizon: { value: new THREE.Color(0xb8c8d8) },
      // Solent-ish: green-grey rather than tropical blue
      uDeep: { value: new THREE.Color(0x0e3341) },
      uShallow: { value: new THREE.Color(0x2b7a78) },
      uFogColor: { value: new THREE.Color(0xb8c8d8) },
      uFogDensity: { value: 0.0008 },
      uGust: { value: Array.from({ length: 4 }, () => new THREE.Vector4()) },
      uGustAmp: { value: 0.3 },
      uRipple: { value: 1 },
      uTime: { value: 0 },
      uWindDir: { value: new THREE.Vector2(0, 1) },
      uCaps: { value: 0 },
      uTrail: { value: Array.from({ length: TRAIL_N }, () => new THREE.Vector4()) },
      uTrailV: { value: new Array(TRAIL_N).fill(0) },
      uTrailCount: { value: 0 },
      uWakeBox: { value: new THREE.Vector4() },
      uHull: { value: new THREE.Vector4() },
      uHullB: { value: new THREE.Vector2(0.6, 0) },
    };
    const mat = new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: frag, uniforms: this.uniforms });
    this.mesh = new THREE.Mesh(buildGrid(), mat);
    this.mesh.frustumCulled = false;
  }

  setEnv(tex: THREE.Texture | null) {
    this.uniforms.uEnv.value = tex;
    this.uniforms.uEnvOK.value = tex ? 1 : 0;
  }

  /** Push the current wave/gust state; phases are folded on the CPU in double precision. */
  update(waves: WaveField, wind: WindField, t: number, centerX: number, centerZ: number, windKn: number) {
    const snap = 0.5;
    this.mesh.position.set(Math.round(centerX / snap) * snap, 0, Math.round(centerZ / snap) * snap);
    const arr = this.uniforms.uWave.value as THREE.Vector4[];
    const n = Math.min(waves.comps.length, MAX_WAVES);
    for (let i = 0; i < n; i++) {
      const c = waves.comps[i];
      const ph = (c.phase - c.omega * t) % (2 * Math.PI);
      arr[i].set(c.kx, c.kz, c.amp, ph);
    }
    this.uniforms.uCount.value = n;
    const g = this.uniforms.uGust.value as THREE.Vector4[];
    wind.gusts.forEach((c, i) => {
      // same formula as WindField.gust: sin(k·(x − U t) + w t + φ)
      const ph = (-(c.kx * wind.meanVel.x + c.kz * wind.meanVel.z) * t + c.w * t + c.phi) % (2 * Math.PI);
      g[i].set(c.kx, c.kz, ph, 0);
    });
    this.uniforms.uGustAmp.value = wind.p.gustiness * 1.5;
    this.uniforms.uRipple.value = Math.min(2.2, 0.25 + windKn / 10);
    this.uniforms.uTime.value = t % 1000;
    const mv = wind.meanVel, ml = Math.hypot(mv.x, mv.z);
    if (ml > 1e-3) (this.uniforms.uWindDir.value as THREE.Vector2).set(mv.x / ml, mv.z / ml);
    // whitecap fraction (Monahan & O'Muircheartaigh), exaggerated a bit so 15 kn shows some white horses
    const U = windKn * 0.5144;
    this.uniforms.uCaps.value = Math.min(0.12, 3.84e-6 * U ** 3.41 * 4);
  }

  /**
   * Wake: drop a point at the transom every TRAIL_DT s; the points then drift with the tide,
   * because the wake is left in the water, not on the ground.
   */
  updateWake(b: Boat, t: number, current: { x: number; z: number }) {
    const dt = t - this.lastT;
    this.lastT = t;
    if (dt < 0 || dt > 5) { this.trail.length = 0; this.lastDrop = -1e9; }
    else for (const p of this.trail) { p.x += current.x * dt; p.z += current.z * dt; }
    const o = [0, 0, 0], bow = [0, 0, 0];
    b.toWorldPoint([0.02, 0, 0], o);
    b.toWorldPoint([b.L * 0.98, 0, 0], bow);
    const stw = Math.hypot(b.vel.x - current.x, b.vel.z - current.z);
    if (t - this.lastDrop >= TRAIL_DT) {
      this.lastDrop = t;
      this.trail.unshift({ x: o[0], z: o[2], t, v: stw });
      if (this.trail.length > TRAIL_N - 1) this.trail.length = TRAIL_N - 1;
    }
    // point 0 is always the transom right now, so the wake starts at the boat
    const pts = [{ x: o[0], z: o[2], t, v: stw }, ...this.trail];
    const U = this.uniforms.uTrail.value as THREE.Vector4[];
    const V = this.uniforms.uTrailV.value as number[];
    let s = 0;
    for (let i = 0; i < pts.length && i < TRAIL_N; i++) {
      if (i > 0) s += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
      U[i].set(pts[i].x, pts[i].z, s, t - pts[i].t);
      V[i] = pts[i].v;
    }
    this.uniforms.uTrailCount.value = Math.min(pts.length, TRAIL_N);
    // only pixels inside this box run the wake loop; the Kelvin arms spread at 0.354 m per m of track
    let x0 = Math.min(o[0], bow[0]), x1 = Math.max(o[0], bow[0]), z0 = Math.min(o[2], bow[2]), z1 = Math.max(o[2], bow[2]);
    for (let i = 0; i < pts.length && i < TRAIL_N; i++) { x0 = Math.min(x0, pts[i].x); x1 = Math.max(x1, pts[i].x); z0 = Math.min(z0, pts[i].z); z1 = Math.max(z1, pts[i].z); }
    const m = 2 + 0.4 * Math.min(s, 45);
    (this.uniforms.uWakeBox.value as THREE.Vector4).set(x0 - m, z0 - m, x1 + m, z1 + m);
    (this.uniforms.uHull.value as THREE.Vector4).set(o[0], o[2], bow[0], bow[2]);
    (this.uniforms.uHullB.value as THREE.Vector2).set(b.hull.B * 0.42, stw);
  }
}
