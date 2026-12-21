import * as THREE from 'three';

/**
 * Canvas textures for the sails. Texture u runs luff → leech along the chord, v foot → head.
 * Each sail gets one texture per face: the back face is drawn mirrored so its lettering reads
 * the right way round from that side, and (like real sails) the starboard number sits higher.
 */
export type SailKind = 'main' | 'jib' | 'kite';
export interface SailMarks { classMark: string; number: string; kiteColor: number; kiteAccent: number }

const W = 512, H = 1024;

function cloth(ctx: CanvasRenderingContext2D, base: string, grain = 10) {
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, W, H);
  // faint woven grain
  const img = ctx.getImageData(0, 0, W, H);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (Math.random() - 0.5) * grain;
    img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
}

/** Panel seams: cross-cut panels run roughly square to the leech. */
function seams(ctx: CanvasRenderingContext2D, n: number, color: string, tilt = 0.08) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  for (let i = 1; i < n; i++) {
    const y = H - (i / n) * H;
    ctx.beginPath();
    ctx.moveTo(0, y + tilt * H * 0.5);
    ctx.lineTo(W, y - tilt * H * 0.5);
    ctx.stroke();
  }
}

/** Corner reinforcement patches. */
function patch(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  ctx.fillStyle = color;
  for (let k = 0; k < 3; k++) {
    ctx.globalAlpha = 0.35;
    ctx.beginPath();
    ctx.arc(x, y, r * (1 - k * 0.28), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/** Sail size, so lettering can be sized in metres despite the texture being stretched over a tapering sail. */
export interface SailShape { height: number; chordAt: (v: number) => number }

/** Lettering `hM` metres tall centred at (u, v), the right shape on the cloth, shrunk to fit the chord. */
function text(ctx: CanvasRenderingContext2D, s: string, u: number, v: number, hM: number, color: string, mirror: boolean, sh: SailShape) {
  const ux = sh.chordAt(v) / W, vy = sh.height / H; // metres per texel across / up the sail
  let px = hM / ux;
  ctx.font = `bold ${px}px Arial, Helvetica, sans-serif`;
  const w = ctx.measureText(s).width;
  if (w > 0.8 * W) { px *= (0.8 * W) / w; ctx.font = `bold ${px}px Arial, Helvetica, sans-serif`; }
  ctx.save();
  ctx.translate(u * W, (1 - v) * H);
  ctx.scale(mirror ? -1 : 1, ux / vy);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(s, 0, 0);
  ctx.restore();
}

function make(draw: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d')!;
  draw(ctx);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

export function sailTextures(kind: SailKind, m: SailMarks, sh: SailShape): [THREE.CanvasTexture, THREE.CanvasTexture] {
  const one = (back: boolean) => make((ctx) => {
    if (kind === 'kite') {
      cloth(ctx, hex(m.kiteColor), 6);
      // a white band and a thin accent stripe, plus horizontal panel seams
      ctx.fillStyle = '#f4f4f2';
      ctx.fillRect(0, H * 0.42, W, H * 0.16);
      ctx.fillStyle = hex(m.kiteAccent);
      ctx.fillRect(0, H * 0.6, W, H * 0.04);
      seams(ctx, 14, 'rgba(0,0,0,0.10)', 0);
      ctx.strokeStyle = 'rgba(0,0,0,0.12)';
      ctx.lineWidth = 2;
      for (let i = 1; i < 4; i++) { ctx.beginPath(); ctx.moveTo((i / 4) * W, 0); ctx.lineTo((i / 4) * W, H); ctx.stroke(); }
      // tapes along luff and leech
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.fillRect(0, 0, 8, H); ctx.fillRect(W - 8, 0, 8, H);
      return;
    }
    cloth(ctx, '#f3f0e6');
    seams(ctx, kind === 'main' ? 11 : 8, 'rgba(120,110,90,0.22)');
    // luff tape / bolt rope and leech tape
    ctx.fillStyle = 'rgba(90,90,90,0.35)';
    ctx.fillRect(0, 0, 10, H);
    ctx.fillStyle = 'rgba(140,130,110,0.25)';
    ctx.fillRect(W - 7, 0, 7, H);
    patch(ctx, 0, H, 90, '#d8d2c2');      // tack
    patch(ctx, W, H, 90, '#d8d2c2');      // clew
    patch(ctx, 0, 0, 70, '#d8d2c2');      // head
    if (kind === 'main') {
      // batten pockets from the leech, top one full length
      const bats = [0.22, 0.42, 0.62, 0.82];
      bats.forEach((v, i) => {
        const y = H * (1 - v);
        const len = i === 3 ? W : W * (0.3 + 0.04 * i);
        ctx.fillStyle = 'rgba(150,140,120,0.45)';
        ctx.fillRect(W - len, y - 9, len, 18);
        ctx.fillStyle = 'rgba(60,60,60,0.5)';
        ctx.fillRect(W - len, y - 3, len, 6);
      });
      // leech tell-tales at the battens
      ctx.fillStyle = back ? '#d23a2a' : '#2e9e4b';
      for (const v of bats) ctx.fillRect(W - 40, H * (1 - v) + 14, 40, 6);
      // class mark near the head, sail number below it; starboard (the back face here) higher
      // the front face looks to starboard: its lettering is mirrored so it reads correctly from there,
      // and (as on real sails) the starboard number sits higher than the port one
      text(ctx, m.classMark, 0.5, 0.74, 0.34, '#1d2a44', !back, sh);
      text(ctx, m.number, 0.5, back ? 0.46 : 0.56, 0.3, '#151515', !back, sh);
    } else {
      // window low down, so the helm can see under the jib
      ctx.fillStyle = 'rgba(70,95,110,0.55)';
      ctx.beginPath();
      ctx.moveTo(W * 0.25, H * 0.72); ctx.lineTo(W * 0.62, H * 0.66); ctx.lineTo(W * 0.62, H * 0.84); ctx.lineTo(W * 0.25, H * 0.88);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(40,40,40,0.4)'; ctx.lineWidth = 4; ctx.stroke();
      // luff tell-tales: green to starboard (front), red to port
      ctx.fillStyle = back ? '#d23a2a' : '#2e9e4b';
      for (const v of [0.25, 0.5, 0.72]) ctx.fillRect(W * 0.12, H * (1 - v), 34, 5);
    }
  });
  return [one(false), one(true)];
}
