import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';

/** Objects on this layer make up the sky the water and the boat reflect. */
export const SKY_LAYER = 1;

const cloudVert = /* glsl */ `
  varying vec3 vWorld;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorld = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
    gl_Position.z = gl_Position.w; // always on the far plane
  }
`;

/** A layer of fair-weather cumulus on a plane 1.2 km up, drifting with the wind. */
const cloudFrag = /* glsl */ `
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uHorizon;
  uniform float uCover;   // 0 = clear, 1 = overcast
  uniform vec2 uDrift;
  varying vec3 vWorld;
  float hash(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
  float noise(vec2 x) {
    vec2 i = floor(x), f = fract(x);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash(i), b = hash(i + vec2(1.0, 0.0)), c = hash(i + vec2(0.0, 1.0)), d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }
  float fbm(vec2 p) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
    return s;
  }
  float density(vec2 p) {
    float th = mix(0.68, 0.22, uCover);
    return smoothstep(th, th + 0.22, fbm(p));
  }
  void main() {
    vec3 dir = normalize(vWorld - cameraPosition);
    if (dir.y < 0.005) discard;
    vec2 p = (cameraPosition.xz + dir.xz * (1200.0 / dir.y)) / 900.0 + uDrift;
    float d = density(p);
    if (d < 0.003) discard;
    // light: thinner towards the sun, so the sunny side of each cloud is brighter
    float toward = density(p + normalize(uSunDir.xz + 1e-4) * 0.06);
    float lit = clamp(1.0 - (toward - d) * 1.5 - d * 0.35, 0.25, 1.0);
    // brightness relative to the HDR sky behind (which runs ~2–4 near the horizon)
    vec3 base = mix(vec3(1.5, 1.6, 1.75), vec3(1.9, 1.95, 2.05), uCover);
    vec3 col = mix(base, uSunColor * 5.0, lit * (1.0 - 0.6 * uCover));
    float sunGlow = pow(max(dot(dir, uSunDir), 0.0), 8.0);
    col += uSunColor * sunGlow * 3.0 * (1.0 - d);
    // far clouds fade into the horizon haze
    float haze = smoothstep(0.0, 0.18, dir.y);
    col = mix(uHorizon, col, haze);
    gl_FragColor = vec4(col, d * haze);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export class SkyDome {
  readonly group = new THREE.Group();
  readonly sky = new Sky();
  readonly clouds: THREE.Mesh;
  readonly cloudU: Record<string, THREE.IUniform>;
  private cubeRT = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType });
  private cubeCam: THREE.CubeCamera;
  private lastCube = -1e9;

  constructor() {
    this.sky.scale.setScalar(5000);
    this.sky.renderOrder = -2;
    // this Sky has its own (whole-sky, whitish) cloud layer: switch it off, the cumulus below replace it
    const su = this.sky.material.uniforms;
    if (su.cloudCoverage) su.cloudCoverage.value = 0;
    if (su.cloudDensity) su.cloudDensity.value = 0;
    this.cloudU = {
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uSunColor: { value: new THREE.Color(1, 0.97, 0.92) },
      uHorizon: { value: new THREE.Color(0xc4d2de) },
      uCover: { value: 0.3 },
      uDrift: { value: new THREE.Vector2() },
    };
    this.clouds = new THREE.Mesh(
      new THREE.SphereGeometry(4000, 32, 16),
      new THREE.ShaderMaterial({ vertexShader: cloudVert, fragmentShader: cloudFrag, uniforms: this.cloudU, side: THREE.BackSide, transparent: true, depthWrite: false }),
    );
    this.clouds.renderOrder = -1;
    this.clouds.frustumCulled = false;
    this.sky.frustumCulled = false;
    for (const o of [this.sky, this.clouds]) { o.layers.enable(SKY_LAYER); this.group.add(o); }
    this.cubeCam = new THREE.CubeCamera(1, 9000, this.cubeRT);
    for (const c of this.cubeCam.children) c.layers.set(SKY_LAYER);
    this.group.add(this.cubeCam);
  }

  get envTexture(): THREE.Texture { return this.cubeRT.texture; }

  /** Keep the dome centred on the camera (the sky is at infinity), drift the clouds, re-capture now and then. */
  update(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, t: number, wind: { x: number; z: number }, force = false) {
    this.sky.position.copy(camera.position);
    this.clouds.position.copy(camera.position);
    // cloud-base winds are stronger than at the surface; 3× the surface wind, in noise units (900 m)
    (this.cloudU.uDrift.value as THREE.Vector2).set(-wind.x * 3 * t / 900, -wind.z * 3 * t / 900);
    if (force || Math.abs(t - this.lastCube) > 2) {
      this.lastCube = t;
      this.cubeCam.position.copy(camera.position);
      this.cubeCam.update(renderer, scene);
    }
  }
}
