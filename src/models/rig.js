// Articulated humanoid rig (nested Object3D joints) + procedural animation + tint/variant plumbing.
// Left = +X, right = -X, forward = +Z, up = +Y. Joint rotations use XYZ Euler.
//   rotation.x < 0 swings a hanging limb FORWARD; knee rotation.x > 0 bends the shin backward.
//   shoulder rotation.z > 0 raises the LEFT arm outwards (RIGHT arm uses negative z).
import * as THREE from 'three';

const V3 = THREE.Vector3;
const clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp, TAU = Math.PI * 2;
const sm = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };

// joint indices
export const J = { H: 0, SP: 1, CH: 2, NK: 3, HD: 4, AL: 5, AR: 6, EL: 7, ER: 8, WL: 9, WR: 10, TL: 11, TR: 12, KL: 13, KR: 14, FL: 15, FR: 16 };
const NJ = 17, POSK = NJ; // pseudo joint index for hips position offset in keys
const MIR = [0, 1, 2, 3, 4, 6, 5, 8, 7, 10, 9, 12, 11, 14, 13, 16, 15];
const JNAMES = ['hips', 'spine', 'chest', 'neck', 'head', 'shL', 'shR', 'elL', 'elR', 'wrL', 'wrR', 'thL', 'thR', 'knL', 'knR', 'ftL', 'ftR'];

export function mirrorKey(k) { return k.map(([j, x, y, z]) => (j === POSK ? [j, -x, y, z] : [MIR[j], x, -y, -z])); }

// ------------------------------------------------------------------ rig
export function makeDims(k = 1, o = {}) {
  const b = { footH: 0.09, shin: 0.43, thigh: 0.45, drop: 0.04, hipW: 0.10, pelvis: 0.05, spine: 0.20, chest: 0.34, neck: 0.07, headR: 0.115, shW: 0.20, upper: 0.30, fore: 0.27, hand: 0.09 };
  const d = {};
  for (const key in b) d[key] = b[key] * k;
  Object.assign(d, o);
  d.k = k;
  return d;
}

export function buildRig(d, headScaleY = 1.05) {
  const group = new THREE.Group();
  const mk = (parent, x, y, z, name) => { const o = new THREE.Object3D(); o.position.set(x, y, z); o.name = name; parent.add(o); return o; };
  const hipsY = d.footH + d.shin + d.thigh + d.drop;
  const hips = mk(group, 0, hipsY, 0, 'hips');
  const spine = mk(hips, 0, d.pelvis, 0, 'spine');
  const chest = mk(spine, 0, d.spine, 0, 'chest');
  const neck = mk(chest, 0, d.chest, 0, 'neck');
  const head = mk(neck, 0, d.neck, 0, 'head');
  const shY = d.chest - 0.07 * d.k;
  const shL = mk(chest, d.shW, shY, 0, 'shL'), shR = mk(chest, -d.shW, shY, 0, 'shR');
  const elL = mk(shL, 0, -d.upper, 0, 'elL'), elR = mk(shR, 0, -d.upper, 0, 'elR');
  const wrL = mk(elL, 0, -d.fore, 0, 'wrL'), wrR = mk(elR, 0, -d.fore, 0, 'wrR');
  const thL = mk(hips, d.hipW, -d.drop, 0, 'thL'), thR = mk(hips, -d.hipW, -d.drop, 0, 'thR');
  const knL = mk(thL, 0, -d.thigh, 0, 'knL'), knR = mk(thR, 0, -d.thigh, 0, 'knR');
  const ftL = mk(knL, 0, -d.shin, 0, 'ftL'), ftR = mk(knR, 0, -d.shin, 0, 'ftR');
  const handL = mk(wrL, 0, -d.hand * 0.55, 0, 'handL'), handR = mk(wrR, 0, -d.hand * 0.55, 0, 'handR');
  const chestPt = mk(chest, 0, d.chest * 0.55, d.k * 0.14, 'chestPt');
  const joints = [hips, spine, chest, neck, head, shL, shR, elL, elR, wrL, wrR, thL, thR, knL, knR, ftL, ftR];
  const height = hipsY + d.pelvis + d.spine + d.chest + d.neck + d.headR * headScaleY * 1.95;
  return { group, joints, hipsY, handL, handR, chestPt, height, dims: d };
}

// ------------------------------------------------------------------ pose container
class Pose {
  constructor() { this.r = new Float32Array(NJ * 3); this.hp = new Float32Array(3); this.ikT = new Float32Array(6); this.ikP = new Float32Array(6); this.ikOn = [0, 0]; this.reset(); }
  reset() { this.r.fill(0); this.hp.fill(0); this.flat = 1; this.ground = true; this.rate = 14; this.rifle = 0; this.aim = 0; this.zeta = 1; this.ikOn[0] = this.ikOn[1] = 0; }
  /** arm IK target in chest space. side 0 = right, 1 = left. pole = elbow direction hint (optional) */
  ik(side, x, y, z, px = side ? 0.55 : -0.55, py = -1, pz = -0.35) {
    const i = side * 3; this.ikT[i] = x; this.ikT[i + 1] = y; this.ikT[i + 2] = z; this.ikP[i] = px; this.ikP[i + 1] = py; this.ikP[i + 2] = pz; this.ikOn[side] = 1;
  }
  set(j, x, y = 0, z = 0) { const i = j * 3; this.r[i] = x; this.r[i + 1] = y; this.r[i + 2] = z; }
  add(j, x, y = 0, z = 0) { const i = j * 3; this.r[i] += x; this.r[i + 1] += y; this.r[i + 2] += z; }
  pos(x, y, z) { this.hp[0] = x; this.hp[1] = y; this.hp[2] = z; }
  /** Blend toward an absolute key (array of [joint,x,y,z]) with weight w. */
  mix(key, w) {
    if (w <= 0.0001) return;
    for (const [j, x, y, z] of key) {
      if (j === POSK) { this.hp[0] = lerp(this.hp[0], x, w); this.hp[1] = lerp(this.hp[1], y, w); this.hp[2] = lerp(this.hp[2], z, w); }
      else { const i = j * 3; this.r[i] = lerp(this.r[i], x, w); this.r[i + 1] = lerp(this.r[i + 1], y, w); this.r[i + 2] = lerp(this.r[i + 2], z, w); }
    }
  }
}

// ------------------------------------------------------------------ attack keys (right-handed; left via mirrorKey)
const { H, SP, CH, NK, HD, AL, AR, EL, ER, WL, WR, TL, TR, KL, KR, FL, FR } = J;
const K = {
  jabW: [[AR, 0.55, 0, -0.15], [ER, -1.9, 0, 0], [AL, -0.9, 0, 0.35], [EL, -1.5, 0, 0], [CH, 0.05, -0.3, 0], [SP, 0, -0.15, 0], [H, 0.05, 0.1, 0], [TL, -0.35, 0, 0.12], [KL, 0.4, 0, 0], [TR, 0.35, 0, -0.1], [KR, 0.5, 0, 0]],
  jabS: [[AR, -1.5, 0, -0.12], [ER, -0.12, 0, 0], [AL, -0.5, 0, 0.35], [EL, -1.6, 0, 0], [CH, 0.12, 0.5, 0], [SP, 0, 0.2, 0], [H, 0.15, -0.1, 0], [HD, 0, -0.3, 0], [TL, -0.6, 0, 0.12], [KL, 0.5, 0, 0], [TR, 0.3, 0, -0.12], [KR, 0.2, 0, 0], [POSK, 0, 0, 0.12]],
  hookW: [[AL, -0.2, 0.55, 1.5], [EL, -1.5, 0, 0], [AR, -0.7, 0, -0.35], [ER, -1.6, 0, 0], [CH, 0.05, 0.45, 0], [H, 0.05, 0.25, 0], [TL, -0.3, 0, 0.15], [KL, 0.4, 0, 0], [TR, 0.4, 0, -0.1], [KR, 0.5, 0, 0]],
  hookS: [[AL, -0.2, -1.2, 1.5], [EL, -1.35, 0, 0], [AR, -0.7, 0, -0.35], [ER, -1.6, 0, 0], [CH, 0.1, -0.7, 0], [H, 0.1, -0.2, 0], [HD, 0, 0.35, 0], [TL, -0.5, 0, 0.12], [KL, 0.4, 0, 0], [TR, 0.3, 0, -0.1], [KR, 0.25, 0, 0], [POSK, 0, 0, 0.1]],
  bigW: [[AR, 1.25, -0.2, -0.5], [ER, -1.0, 0, 0], [AL, -1.0, 0, 0.4], [EL, -1.2, 0, 0], [CH, -0.08, -0.75, 0], [SP, 0, -0.2, 0], [H, -0.05, -0.3, 0], [TL, -0.55, 0, 0.2], [KL, 0.75, 0, 0], [TR, 0.5, 0, -0.2], [KR, 0.8, 0, 0], [POSK, 0, 0, -0.1]],
  bigS: [[AR, -1.65, 0, -0.1], [ER, -0.08, 0, 0], [AL, -0.3, 0, 0.5], [EL, -1.6, 0, 0], [CH, 0.2, 0.9, 0], [SP, 0, 0.25, 0], [H, 0.28, 0.25, 0], [HD, 0, -0.4, 0], [TL, -0.9, 0, 0.18], [KL, 0.8, 0, 0], [TR, 0.7, 0, -0.2], [KR, 0.1, 0, 0], [POSK, 0, 0, 0.3]],
  kickW: [[TR, -1.15, 0, -0.1], [KR, 1.8, 0, 0], [H, -0.1, 0, 0], [CH, -0.1, 0, 0], [AL, -0.6, 0, 0.7], [EL, -0.5, 0, 0], [AR, -0.2, 0, -0.9], [ER, -0.5, 0, 0], [KL, 0.3, 0, 0]],
  kickS: [[TR, -1.6, 0, -0.1], [KR, 0.12, 0, 0], [FR, 0.5, 0, 0], [H, -0.3, 0.2, 0], [CH, -0.25, 0, 0], [HD, 0.15, 0, 0], [AL, -0.3, 0, 1.1], [EL, -0.4, 0, 0], [AR, 0.5, 0, -1.2], [ER, -0.4, 0, 0], [KL, 0.3, 0, 0], [TL, 0.05, 0, 0.05]],
  upW: [[AR, 0.45, 0, -0.2], [ER, -1.7, 0, 0], [AL, -0.8, 0, 0.3], [EL, -1.8, 0, 0], [CH, 0.28, -0.35, 0], [H, 0.2, 0.1, 0], [TL, -0.95, 0, 0.1], [KL, 1.5, 0, 0], [TR, 0.5, 0, -0.1], [KR, 1.4, 0, 0]],
  upS: [[AR, -2.75, 0, -0.1], [ER, -0.3, 0, 0], [AL, -0.8, 0, 0.35], [EL, -1.7, 0, 0], [CH, -0.18, 0.55, 0], [H, -0.05, -0.1, 0], [HD, -0.3, -0.3, 0], [TL, -0.2, 0, 0.1], [KL, 0.25, 0, 0], [TR, 0.1, 0, -0.1], [KR, 0.05, 0, 0]],
  thrW: [[AR, 2.7, 0, -0.4], [ER, -1.0, 0, 0], [AL, -1.3, 0, 0.3], [EL, -0.4, 0, 0], [CH, -0.2, -0.6, 0], [H, -0.1, -0.2, 0], [TL, -0.5, 0, 0.15], [KL, 0.5, 0, 0], [TR, 0.5, 0, -0.1], [KR, 0.6, 0, 0]],
  thrS: [[AR, -1.7, 0, -0.1], [ER, -0.15, 0, 0], [AL, 0.3, 0, 0.5], [EL, -0.8, 0, 0], [CH, 0.35, 0.75, 0], [H, 0.2, 0.2, 0], [TL, -0.75, 0, 0.12], [KL, 0.5, 0, 0], [TR, 0.6, 0, -0.1], [KR, 0.2, 0, 0], [POSK, 0, 0, 0.15]],
  thr2W: [[AL, 2.9, 0, 0.25], [AR, 2.9, 0, -0.25], [EL, -0.5, 0, 0], [ER, -0.5, 0, 0], [CH, -0.45, 0, 0], [H, -0.2, 0, 0], [HD, -0.3, 0, 0], [TL, -0.4, 0, 0.2], [KL, 0.5, 0, 0], [TR, 0.3, 0, -0.2], [KR, 0.5, 0, 0]],
  thr2S: [[AL, -1.25, 0, 0.12], [AR, -1.25, 0, -0.12], [EL, -0.2, 0, 0], [ER, -0.2, 0, 0], [CH, 0.55, 0, 0], [H, 0.3, 0, 0], [HD, 0.1, 0, 0], [TL, -0.7, 0, 0.2], [KL, 0.6, 0, 0], [TR, 0.5, 0, -0.2], [KR, 0.2, 0, 0], [POSK, 0, 0, 0.2]],
  smashW: [[AL, -3.05, 0, 0.18], [AR, -3.05, 0, -0.18], [EL, -0.35, 0, 0], [ER, -0.35, 0, 0], [CH, -0.3, 0, 0], [H, -0.2, 0, 0], [HD, -0.25, 0, 0], [TL, -0.2, 0, 0.2], [KL, 0.4, 0, 0], [TR, 0.2, 0, -0.2], [KR, 0.4, 0, 0]],
  smashS: [[AL, -0.9, 0, 0.12], [AR, -0.9, 0, -0.12], [EL, -0.25, 0, 0], [ER, -0.25, 0, 0], [CH, 0.6, 0, 0], [H, 0.4, 0, 0], [HD, 0.25, 0, 0], [TL, -0.55, 0, 0.2], [KL, 0.8, 0, 0], [TR, -0.25, 0, -0.2], [KR, 0.6, 0, 0], [POSK, 0, 0, 0.25]],
  catS: [[AR, -1.35, 0, -0.2], [ER, -0.35, 0, 0], [AL, -0.5, 0, 0.45], [EL, -1.3, 0, 0], [CH, 0.12, 0.45, 0], [H, 0.08, 0.1, 0], [HD, 0, -0.25, 0], [TL, -0.5, 0, 0.12], [KL, 0.45, 0, 0], [TR, 0.4, 0, -0.1], [KR, 0.3, 0, 0]],
  land: [[H, 0.35, 0, 0], [CH, 0.25, 0, 0], [TL, -1.0, 0, 0.15], [TR, -0.9, 0, -0.15], [KL, 1.7, 0, 0], [KR, 1.6, 0, 0], [AL, -0.4, 0, 0.7], [AR, -0.4, 0, -0.7], [EL, -0.5, 0, 0], [ER, -0.5, 0, 0]],
};
const KL_ = {}; // mirrored (left) versions
for (const n of ['jabW', 'jabS', 'bigW', 'bigS', 'kickW', 'kickS', 'upW', 'upS', 'thrW', 'thrS']) KL_[n] = mirrorKey(K[n]);

/** attack envelope: -1 = fully wound up, +1 = fully struck */
function atk(t, w, s, h, r) {
  if (t < w) return -sm(t / w);
  if (t < w + s) return -1 + 2 * sm((t - w) / s);
  if (t < w + s + h) return 1;
  const k = (t - w - s - h) / r; return k >= 1 ? 0 : 1 - sm(k);
}

// ------------------------------------------------------------------ default profile
const PROF = {
  stance: 'ready', cadence: 1, stride: 1, armSwing: 1, lean: 1, bob: 1, flyStyle: 'super', flipDodge: true,
  shoot: 'palm', throwStyle: 'one', rifle: false, hunch: 0, wide: 0, tempo: 1, hover: 'iron',
};

function stance(p, f, legs = true) {
  switch (f.stance) {
    case 'ready':
      // relaxed but alert: arms hang slightly away from the body with a soft elbow bend, light stagger in the legs
      p.set(AL, 0.06, 0, 0.2); p.set(AR, -0.04, 0, -0.2); p.set(EL, -0.38); p.set(ER, -0.46);
      p.set(CH, 0.05, -0.06); p.set(SP, 0.03, -0.08); p.set(HD, -0.04, -0.06); p.set(H, 0.03, 0.12);
      if (legs) { p.set(TL, -0.12, 0, 0.09); p.set(TR, 0.1, 0, -0.09); p.set(KL, 0.24); p.set(KR, 0.18); }
      break;
    case 'hulk':
      p.set(AL, 0.05, 0.1, 0.5 + f.wide); p.set(AR, 0.05, -0.1, -0.5 - f.wide); p.set(EL, -0.5); p.set(ER, -0.5);
      p.set(CH, 0.18); p.set(HD, -0.12); p.set(H, 0.06);
      if (legs) { p.set(TL, 0, 0, 0.22); p.set(TR, 0, 0, -0.22); p.set(KL, 0.22); p.set(KR, 0.22); }
      break;
    case 'feral':
      p.set(AL, -0.25, 0, 0.42); p.set(AR, -0.25, 0, -0.42); p.set(EL, -1.25); p.set(ER, -1.25);
      p.set(CH, 0.2, -0.08); p.set(SP, 0.08, -0.1); p.set(HD, -0.14, -0.08); p.set(H, 0.1, 0.12);
      if (legs) { p.set(TL, -0.3, 0, 0.26); p.set(TR, 0.14, 0, -0.26); p.set(KL, 0.62); p.set(KR, 0.5); }
      break;
    case 'brute': // Venom: hunched, wide-set heavy arms, fists forward, planted legs
      p.set(AL, 0.12, 0.12, 0.66 + f.wide); p.set(AR, 0.12, -0.12, -0.66 - f.wide); p.set(EL, -0.75); p.set(ER, -0.75);
      p.set(CH, 0.12); p.set(SP, 0.06); p.set(HD, -0.02); p.set(NK, -0.06); p.set(H, 0.08);
      if (legs) { p.set(TL, 0, 0, 0.3); p.set(TR, 0, 0, -0.3); p.set(KL, 0.32); p.set(KR, 0.32); }
      break;
    case 'wiry': // Carnage: coiled predator crouch, claws up, knees bent
      p.set(AL, -0.4, 0, 0.5); p.set(AR, -0.4, 0, -0.5); p.set(EL, -1.55); p.set(ER, -1.55);
      p.set(CH, 0.26, -0.12); p.set(SP, 0.12, -0.1); p.set(HD, -0.22, -0.1); p.set(H, 0.16, 0.15);
      if (legs) { p.set(TL, -0.42, 0, 0.3); p.set(TR, 0.2, 0, -0.3); p.set(KL, 0.85); p.set(KR, 0.66); }
      break;
    case 'saint': // Anti-Venom: upright, chest open, calm authority
      p.set(AL, 0.0, 0, 0.3); p.set(AR, 0.0, 0, -0.3); p.set(EL, -0.45); p.set(ER, -0.45);
      p.set(CH, -0.05); p.set(HD, 0.02); p.set(H, 0.02);
      if (legs) { p.set(TL, 0, 0, 0.14); p.set(TR, 0, 0, -0.14); p.set(KL, 0.08); p.set(KR, 0.08); }
      break;
    case 'thug':
      p.set(AL, -0.12, 0, 0.14); p.set(AR, -0.12, 0, -0.14); p.set(EL, -0.55); p.set(ER, -0.55);
      p.set(CH, 0.12); p.set(HD, 0.1); p.set(NK, 0.1);
      if (legs) { p.set(TL, 0, 0, 0.08); p.set(TR, 0, 0, -0.08); p.set(KL, 0.1); p.set(KR, 0.1); }
      break;
    case 'rifle':
      p.set(CH, 0.05, 0.1); p.set(HD, 0, -0.1);
      if (legs) { p.set(TL, -0.12, 0, 0.1); p.set(TR, 0.1, 0, -0.1); p.set(KL, 0.2); p.set(KR, 0.2); }
      break;
    default: // relaxed / proud
      p.set(AL, 0.04, 0, 0.12); p.set(AR, 0.04, 0, -0.12); p.set(EL, -0.15); p.set(ER, -0.15);
      if (legs) { p.set(TL, 0, 0, 0.06); p.set(TR, 0, 0, -0.06); p.set(KL, 0.05); p.set(KR, 0.05); }
      p.set(CH, -0.03);
  }
}

// ------------------------------------------------------------------ state poses: (m, p, c) with c = {t, sp, dt, tm, vl, st, f}
const S = {};
S.idle = (m, p, c) => {
  const br = Math.sin(c.tm * 1.9), f = c.f;
  stance(p, f);
  p.add(CH, br * 0.018 + f.hunch * 0.0, Math.sin(c.tm * 0.4) * 0.03);
  p.add(NK, -br * 0.01); p.add(HD, 0, Math.sin(c.tm * 0.37) * 0.08);
  p.add(AL, 0, 0, br * 0.015); p.add(AR, 0, 0, -br * 0.015);
  p.hp[1] = br * 0.004;
  const ld = m._landA * Math.exp(-m._landT * 6.5);
  if (ld > 0.02) { p.mix(K.land, clamp(ld * 0.55, 0, 0.9)); p.hp[1] -= 0.05 * ld; }
  // weight shifts, per-instance phase
  const ws = Math.sin(c.tm * 0.23 + m.seed) * Math.sin(c.tm * 0.11 + m.seed * 2.1);
  p.hp[0] = ws * 0.018; p.add(H, 0, 0, ws * 0.02); p.add(TL, ws * 0.05, 0, ws * 0.03); p.add(TR, -ws * 0.05, 0, ws * 0.03);
  p.add(HD, Math.sin(c.tm * 0.17 + m.seed) * 0.03, 0, 0);
  if (f.stance === 'brute') { // heavy slow breathing, shoulders heave, head sways low
    const hv = Math.sin(c.tm * 1.3);
    p.add(CH, hv * 0.035); p.add(AL, 0, 0, hv * 0.05); p.add(AR, 0, 0, -hv * 0.05); p.add(HD, Math.sin(c.tm * 0.6) * 0.05, Math.sin(c.tm * 0.5) * 0.12); p.hp[1] = hv * 0.012;
  } else if (f.stance === 'wiry') { // twitchy: sudden head snaps and finger-claw flexes
    const tw = Math.pow(Math.max(0, Math.sin(c.tm * 1.7 + m.seed)), 14), tw2 = Math.pow(Math.max(0, Math.sin(c.tm * 2.9 + m.seed * 2)), 20);
    p.add(HD, tw * 0.18, tw * 0.5 - tw2 * 0.4); p.add(CH, 0, tw2 * 0.15); p.add(AL, tw2 * 0.15, 0, 0); p.add(AR, -tw * 0.12, 0, 0);
    p.hp[1] = Math.sin(c.tm * 4.2) * 0.008 - 0.02;
  } else if (f.stance === 'saint') { // slow, composed float
    p.hp[1] = Math.sin(c.tm * 1.1) * 0.01; p.add(AL, 0, 0, Math.sin(c.tm * 0.9) * 0.04); p.add(AR, 0, 0, -Math.sin(c.tm * 0.9) * 0.04);
  }
};
// Two-bone leg IK in the sagittal plane. Target = ankle (z forward, y down is negative) relative to the hip joint, upright frame.
// Writes world-frame thigh angle (_ik.a, rotation.x convention: negative = forward) and knee flexion (_ik.k).
const _ik = { a: 0, k: 0 };
function legIK(d, z, y) {
  const L1 = d.thigh, L2 = d.shin;
  const D = clamp(Math.hypot(z, y), Math.abs(L1 - L2) + 0.01, L1 + L2 - 0.004);
  const cg = clamp((L1 * L1 + L2 * L2 - D * D) / (2 * L1 * L2), -1, 1);
  const cp = clamp((L1 * L1 + D * D - L2 * L2) / (2 * L1 * D), -1, 1);
  _ik.k = Math.PI - Math.acos(cg);
  _ik.a = Math.atan2(-z, -y) - Math.acos(cp);
}

/**
 * Procedural gait with real foot locking. A foot that touches down is pinned to a WORLD point; every frame its position in the
 * hip frame is recomputed from where the hero actually is, so a planted foot cannot slide whatever the speed does (accelerating,
 * braking, turning, stairs). The pelvis rides an inverted pendulum over the stance feet (height = what the leg can reach), swing feet
 * arc to the next touch-down point sized from the current speed. Cadence, duty factor, step length and the leg-reach limit come from
 * the smoothed ground speed and the leg length, so a short-legged hero takes shorter, quicker steps.
 */
function runCycle(m, p, c, sprint, k = 1, o = null) {
  const f = c.f, d = m.dims, dt = c.dt, kk = d.k;
  if (!o) m._gaitUsed = true;
  const settle = o && o.settle;
  const vIn = settle ? 1.0 : m._spH > 0.25 ? m._spH : c.sp;
  m._gv += (vIn - m._gv) * (1 - Math.exp(-24 * dt));
  const v = Math.max(0.05, m._gv);
  const Lg = d.thigh + d.shin, Lm = Lg * 0.985;
  stance(p, f, false);
  const gaitK = f.gait ? clamp((v - 1.0) / 5.0, 0, 1) : 1;
  const mv = clamp(v / 8, 0, 1);
  const skid = m._skid;
  // ---- posture: hip height range, how deep the legs flex while running
  const crouch = f.stance === 'wiry' ? 0.2 : f.knuckle ? 0.09 : f.stance === 'feral' ? 0.07 : 0;
  const bend = lerp(0.03, 0.14, clamp(v / 8, 0, 1)) + crouch + skid * 0.1;
  const landDip = m._landA * Math.exp(-m._landT * 6.5);
  const Hmin = Lg * (0.88 - 0.08 * mv - crouch * 0.8 - skid * 0.06 - landDip * 0.12);
  const halfReach = Math.sqrt(Math.max(0.0036, Lm * Lm - Hmin * Hmin)) * 0.97;   // margin: a foot at full excursion can still lift off
  const flex = Math.max(0, Lm - (1 - bend) * Lg) + landDip * Lg * 0.16;
  // ---- cadence / duty factor / step length from speed, limited by what the legs can reach
  const ls = Math.min(0.3 + 0.3 * v, 1.35) * kk * f.stride * (sprint ? 1.05 : 1) * (f.gait ? 0.85 : 1);
  const fqMax = 2.7 * f.cadence * k;
  let fq = clamp(v / (2 * ls), 0.25, fqMax);
  let beta = clamp(0.66 - 0.034 * v, 0.28, 0.66);
  const Smax = 2 * halfReach;
  let S = v * beta / fq;
  if (S > Smax) { fq = Math.min(fqMax, v * beta / Smax); S = Math.min(Smax, v * beta / fq); }
  if (S > Smax * 0.999) beta = clamp(S * fq / v, 0.1, 0.66);       // out of cadence: spend less of the cycle on the ground (bounding)
  S = v * beta / fq;
  if (settle) S *= Math.max(0, 1 - m._settleT / 0.45);
  // phase advances with the DISTANCE travelled, so the stance foot reaches the end of its excursion exactly when the stance ends,
  // whatever the speed does (a time-driven phase would drag a locked foot while accelerating); settling in place is time-driven
  if (!m._gaitPrev && !settle && v < 3) m.gph = (m._gphFlip = !m._gphFlip) ? beta * 0.5 : (beta * 0.5 + 0.5) % 1;   // first step starts with a foot mid-stance, feet near the idle stance
  if (!(o && o.hold)) m.gph = (m.gph + (settle ? dt * 1.4 : Math.min(vIn * dt * beta / Math.max(S, 0.05), dt * fqMax * 1.6))) % 1;
  if (!o) m._gaitUsed = true;
  const ph = m.gph, xL = ph, xR = (ph + 0.5) % 1;
  const fl = Math.cos(ph * TAU), fr = -fl;
  m._beta = beta;
  const run = 1 - clamp((beta - 0.42) / 0.12, 0, 1); // 1 = running gait, 0 = walking gait
  const s = (ph * 2) % 1;
  let flight = 0;
  const q = s / (2 * beta);
  if (beta < 0.5 && q >= 1) flight = Lg * 0.55 * (0.5 - beta) * Math.sin(Math.PI * (s - 2 * beta) / (1 - 2 * beta)) * f.bob;
  // ---- upper body (needs the pelvis pitch before the legs are solved)
  const accLean = clamp(m._acc * 0.010, -0.1, 0.14) * mv;
  const lean = (0.04 + 0.016 * Math.min(v, 12)) * f.lean * (sprint ? 1.2 : 1) * (f.gait ? 0.35 + 0.65 * gaitK : 1) + accLean - skid * 0.4 + landDip * 0.22;
  const turn = -clamp(m.yawRate * 0.028, -0.3, 0.3) * mv;
  const sway = Math.cos((ph - beta * 0.5) * TAU); // +1 = weight over the left foot
  const twist = lerp(0.07, 0.14, mv) * (f.gait ? 0.6 + 0.4 * gaitK : 1);
  p.set(H, lean, -twist * fl, sway * lerp(0.035, 0.05, run) + turn);
  p.set(SP, 0.03 + Math.abs(fl) * 0.01, twist * 1.15 * fl, -sway * 0.025);
  p.set(CH, 0.05 + landDip * 0.2, twist * 0.6 * fl, -sway * 0.02);
  p.set(HD, -(lean + 0.03) * 0.8, -twist * 0.7 * fl, -turn * 0.4);
  const aa = (0.2 + 0.045 * Math.min(v, 12)) * f.armSwing * (sprint ? 1.15 : 1) * (f.gait ? 0.5 + 0.5 * gaitK : 1);
  const spreadL = p.r[AL * 3 + 2], spreadR = p.r[AR * 3 + 2];
  const eb = f.gait ? lerp(0.22, 1.0, gaitK) : (f.stance === 'hulk' ? 0.8 : lerp(0.3, 1.1, clamp(v / 6, 0, 1)));
  p.set(AL, fl * aa - 0.08, 0, spreadL * 0.5 + 0.1); p.set(AR, fr * aa - 0.08, 0, spreadR * 0.5 - 0.1);
  p.set(EL, -eb - 0.3 * Math.max(0, -fl) - (sprint ? 0.3 : 0)); p.set(ER, -eb - 0.3 * Math.max(0, -fr) - (sprint ? 0.3 : 0));
  p.hp[0] = sway * 0.03 * kk * f.bob;
  if (skid > 0.05) { // braking: arms flare out for balance
    p.add(AL, -0.2 * skid, 0, 0.35 * skid); p.add(AR, -0.2 * skid, 0, -0.35 * skid);
  }
  if (f.stance === 'wiry') { // low predator sprint: arms thrown wide and back, snaking spine
    p.set(H, 0.62 + lean * 0.3, -fl * 0.3, sway * 0.04); p.set(CH, 0.25, fl * 0.35); p.set(SP, 0.1, fl * 0.22); p.set(HD, -0.62, -fl * 0.1);
    p.set(AL, -0.55 - fl * 0.9, 0, 0.55); p.set(AR, -0.55 - fr * 0.9, 0, -0.55); p.set(EL, -1.0 - Math.max(0, -fl) * 0.5); p.set(ER, -1.0 - Math.max(0, -fr) * 0.5);
  } else if (f.stance === 'saint') { // upright, smooth, minimal bob
    p.set(H, 0.05 + v * 0.006, -fl * 0.05, sway * 0.02); p.set(CH, -0.02, fl * 0.08); p.set(HD, 0, 0);
    p.set(AL, fl * aa * 0.7, 0, 0.22); p.set(AR, fr * aa * 0.7, 0, -0.22);
  }
  if (f.knuckle) { // gorilla run: body slammed forward on each step, knuckles near the ground
    p.set(H, 0.5 + Math.max(0, Math.sin(ph * 2 * TAU)) * 0.05, -fl * 0.2, sway * 0.05); p.set(CH, 0.3, fl * 0.25); p.set(SP, 0.1, fl * 0.15); p.set(HD, -0.55, 0);
    p.set(AL, -0.15 + fl * 0.65, 0, 0.32 + f.wide); p.set(AR, -0.15 + fr * 0.65, 0, -0.32 - f.wide); p.set(EL, -0.18 - Math.max(0, -fl) * 0.4); p.set(ER, -0.18 - Math.max(0, -fr) * 0.4);
  }
  // ---- legs: stance feet are pinned to the world, swing feet arc to the next touch-down
  const hx = o && o.hx !== undefined ? o.hx : p.r[H * 3];
  const zc = (0.03 + 0.04 * mv) * kk + skid * 0.12 * Lg;
  const lift = (0.05 + 0.014 * Math.min(v, 12)) * kk * (f.stance === 'saint' ? 0.7 : 1);
  const toeMax = 0.6;
  const g = m._wp || m.group.position, sc = m._wp ? 1 : (m.group.scale.x || 1), yaw = m._yawW, sy = Math.sin(yaw), cy = Math.cos(yaw);
  const Ts = (1 - beta) / fq, mcap = 1.5 * S + 0.3 * kk;
  const latBase = d.hipW + 0.04 * Lg + f.wide * 0.1 * Lg;
  const zs = m._z, zIn = m._zin;
  // 1) horizontal foot position (in the hip frame) for each foot
  const stanceH = [Infinity, Infinity];
  for (let sd = 0; sd < 2; sd++) {
    const x = sd ? xR : xL, pl = m._pl[sd], lat = latBase * (sd ? -1 : 1);
    if (x < beta) {
      if (!pl.on) { // touch-down: pin the foot where the swing ended (or mid-stance on entry)
        const z0 = zIn[sd] ? zs[sd] : zc + S * (0.5 - x / beta);
        pl.on = true; pl.wx = g.x + (lat * cy + z0 * sy) * sc; pl.wz = g.z + (-lat * sy + z0 * cy) * sc;
      }
      const dx = pl.wx - g.x, dz = pl.wz - g.z;
      let z = (dx * sy + dz * cy) / sc;
      pl.lat = (dx * cy - dz * sy) / sc - lat;
      zs[sd] = Math.max(z, zc - halfReach * 1.05); zIn[sd] = true;
      m._zlo[sd] = zs[sd];
      stanceH[sd] = Math.sqrt(Math.max(0.01, Lm * Lm - zs[sd] * zs[sd]));
    } else {
      pl.on = false; pl.lat = 0;
      const w = (x - beta) / (1 - beta), w2 = w * w, w3 = w2 * w;
      const zlo = m._zlo[sd], ztd = zc + S * 0.5;
      const m0 = -clamp(v * Ts, 0, mcap);
      zs[sd] = (2 * w3 - 3 * w2 + 1) * zlo + (w3 - 2 * w2 + w) * m0 + (-2 * w3 + 3 * w2) * ztd + (w3 - w2) * m0;
      zIn[sd] = true;
    }
  }
  // 2) pelvis height: inverted pendulum over the lowest-reaching stance foot, smoothed
  const hs0 = Math.min(stanceH[0], stanceH[1]);
  const Htar = (hs0 < Infinity ? hs0 : m._H0 ) - flex;
  m._H0 = hs0 < Infinity ? hs0 : m._H0;
  m._H += (Htar - m._H) * (1 - Math.exp(-40 * dt));
  const H_ = Math.min(m._H, Lm - 0.002);
  // 3) solve both legs
  for (let sd = 0; sd < 2; sd++) {
    const x = sd ? xR : xL;
    let y = -H_, toe = 0;
    if (x < beta) {
      const u = x / beta;
      toe = toeMax * sm((u - 0.72) / 0.28);
    } else {
      const w = (x - beta) / (1 - beta);
      y += lift * Math.sin(Math.PI * w) * (1 + 0.5 * (1 - w) * run);
      toe = toeMax * (1 - sm(w / 0.3)) * 0.8 - 0.22 * sm((w - 0.72) / 0.28);
    }
    legIK(d, zs[sd], y);
    const tj = sd ? TR : TL, kj = sd ? KR : KL, fj = sd ? FR : FL;
    const swingOut = x >= beta ? Math.sin(Math.PI * (x - beta) / (1 - beta)) * 0.05 : 0;
    const lat = (m._pl[sd].lat || 0) - p.hp[0] - p.r[H * 3 + 2] * H_;   // the pelvis sways and rolls over the stance foot: counter it so the pinned foot stays put sideways
    p.set(tj, _ik.a - hx, 0, (0.04 + f.wide * 0.1 + swingOut) * (sd ? -1 : 1) + clamp(Math.atan2(lat, H_), -0.5, 0.5));
    p.set(kj, _ik.k); p.set(fj, toe);
  }
  p.hp[1] = flight;
  p.flat = 0.8; p.rate = 38; p.zeta = 1;
}
S.run = (m, p, c) => runCycle(m, p, c, false);
S.sprint = (m, p, c) => runCycle(m, p, c, true);
S.charge = (m, p, c) => {
  if (c.f.charge === 'shield') { S.block(m, p, c, true); return; }
  runCycle(m, p, c, true, 1.15);
  p.set(H, 0.75 * c.f.lean, 0.25, 0); p.set(HD, -0.6, -0.2, 0); p.set(CH, 0.2, -0.2);
  p.set(AL, -1.25, 0, 0.35); p.set(AR, -1.25, 0, -0.35); p.set(EL, -1.8); p.set(ER, -1.8);
};
S.jump = (m, p, c) => {
  m.fallSpeed = 4;
  stance(p, c.f, false);
  p.ground = false; p.flat = 0; p.rate = 15;
  const up = c.vl.y > 0 ? clamp(c.vl.y / 10, 0, 1) : 0; // 1 right at take-off, fades toward the apex
  const push = Math.exp(-c.t * 14);                   // take-off: legs drive fully straight, body stretches, arms swing up
  p.set(AL, -2.2 + 0.5 * (1 - up), 0, 0.4); p.set(AR, -1.0, 0, -0.75); p.set(EL, -0.35); p.set(ER, -0.5);
  p.set(TL, -0.95, 0, 0.12); p.set(KL, 1.35); p.set(TR, 0.3, 0, -0.12); p.set(KR, 0.95);
  p.set(H, 0.08); p.set(HD, -0.15); p.set(CH, -0.08); p.set(SP, 0, 0.12);
  p.set(FL, 0.4); p.set(FR, 0.8);
  p.mix([[TL, 0.0, 0, 0.06], [TR, 0.1, 0, -0.06], [KL, 0.05, 0, 0], [KR, 0.1, 0, 0], [FL, 0.9, 0, 0], [FR, 0.9, 0, 0], [AL, -2.6, 0, 0.35], [AR, -2.4, 0, -0.35], [CH, -0.18, 0, 0]], push * 0.9);
  p.set(SP, 0, 0.12 * (1 - push));
};
S.fall = (m, p, c) => {
  m.fallSpeed = Math.max(m.fallSpeed || 0, -(c.vl.y || 0));
  stance(p, c.f, false);
  p.ground = false; p.flat = 0; p.rate = 9;
  const w = Math.sin(c.tm * 9) * 0.12, fs = clamp((-(c.vl.y || 0)) / 14, 0, 1); // faster fall: arms flare wider and up, legs stretch
  p.set(AL, -0.7 - fs * 0.7 + w, 0, 0.85 + fs * 0.35); p.set(AR, -0.7 - fs * 0.7 - w, 0, -0.85 - fs * 0.35); p.set(EL, -0.45 + fs * 0.2); p.set(ER, -0.45 + fs * 0.2);
  p.set(TL, -0.3 + fs * 0.1, 0, 0.22); p.set(KL, 0.55 - fs * 0.3 + w); p.set(TR, 0.2, 0, -0.22); p.set(KR, 0.7 - fs * 0.35 - w);
  p.set(H, 0.1); p.set(HD, -0.2); p.set(CH, 0.04 - fs * 0.1);
  p.set(FL, 0.5); p.set(FR, 0.5);
};
/** Head-first dive (Spider-Man): arms swept back along the body, legs together and trailing. Hero code: setAnim('dive'). */
S.dive = (m, p, c) => {
  p.ground = false; p.flat = 0; p.rate = 12;
  p.set(H, m.customRotation ? 0 : 1.35); p.set(CH, -0.1); p.set(SP, 0); p.set(HD, -0.7); p.set(NK, -0.25);
  p.set(AL, 0.5, 0, 0.14); p.set(AR, 0.5, 0, -0.14); p.set(EL, -0.12); p.set(ER, -0.12); p.set(WL, 0.2); p.set(WR, 0.2);
  const fl = Math.sin(c.tm * 11) * 0.04;
  p.set(TL, 0.15 + fl, 0, 0.05); p.set(TR, 0.2 - fl, 0, -0.05); p.set(KL, 0.12); p.set(KR, 0.2); p.set(FL, 1.0); p.set(FR, 1.0);
};
const HEROLAND = [[H, 0.55, 0, 0], [CH, 0.35, 0, 0], [HD, -0.5, 0, 0], [TL, -1.7, 0, 0.2], [KL, 2.05, 0, 0], [TR, 0.75, 0, -0.25], [KR, 2.3, 0, 0], [FR, 1.0, 0, 0],
  [AR, -0.35, 0, -0.5], [ER, -0.2, 0, 0], [AL, 0.55, 0, 1.0], [EL, -0.35, 0, 0], [POSK, 0, -0.05, 0]];
S.land = (m, p, c) => {
  S.idle(m, p, c);
  const fs = clamp((m.fallSpeed || 8) / 13, 0.3, 1.25);
  if ((c.f.landStyle === 'hero' || m.id === 'spiderman' || c.st === 'superland') && fs > 0.75) { // superhero landing: kneel, fist to the ground, hold, then rise
    const w = c.t < 0.55 ? sm(c.t / 0.12) : 1 - sm((c.t - 0.55) / 0.35);
    p.mix(HEROLAND, w); p.rate = 16; p.ground = true; return;
  }
  // squash on impact, then ease back up (recovery slower than the hit)
  const imp = sm(c.t / 0.05) * Math.exp(-Math.max(0, c.t - 0.05) * 5.5);
  p.mix(K.land, imp * 1.0 * fs);
  p.add(CH, 0.1 * imp * fs); p.hp[1] -= 0.03 * fs * imp;
  p.rate = 26; p.zeta = 0.7;
};
S.superland = (m, p, c) => S.land(m, p, c);
S.wallcrawl = (m, p, c) => S.wallrun(m, p, c);
S.swing = (m, p, c) => {
  const side = m.swingArm, v = c.vl;
  const hs = Math.hypot(v.x, v.z);
  const pitch = m.customRotation ? 0 : clamp(-Math.atan2(v.y, Math.max(hs, 3)) * 0.8, -0.9, 0.7);
  p.ground = false; p.flat = 0; p.rate = 9;
  const aJ = side > 0 ? AL : AR, aE = side > 0 ? EL : ER, oJ = side > 0 ? AR : AL, oE = side > 0 ? ER : EL;
  // reaching arm: toward the web anchor if known
  if (m.webDir) {
    const q = new THREE.Quaternion().setFromUnitVectors(new V3(0, -1, 0), m.webDir);
    const e = new THREE.Euler().setFromQuaternion(q, 'XYZ');
    p.set(aJ, e.x, e.y, e.z);
  } else p.set(aJ, -2.7, 0, side * 0.25);
  p.set(aE, -0.12);
  p.set(oJ, 1.0 + 0.12 * Math.sin(c.tm * 3), 0, -side * 0.6); p.set(oE, -0.55);
  // legs tuck at the bottom of the arc (falling / level) and stretch out as the swing rises toward release
  const tuck = clamp(0.95 - v.y * 0.07, 0.12, 1.0) + 0.05 * Math.sin(c.tm * 2.3);
  // SM2 swing: leading leg reaches forward and bends, trailing leg drops back; both stretch long at the top of the arc
  p.set(TL, -0.95 + 0.55 * (1 - tuck), 0, 0.12); p.set(KL, 0.5 + 1.0 * tuck); p.set(TR, 0.45 - 0.4 * (1 - tuck), 0, -0.1); p.set(KR, 0.35 + 1.1 * tuck);
  p.add(oJ, 0.4 * tuck, 0, 0);
  p.set(FL, 0.7); p.set(FR, 0.7);
  p.set(H, pitch, 0, -side * 0.12); p.set(CH, 0.1, side * 0.32, -side * 0.08); p.set(HD, -pitch * 0.5 - 0.1, 0, 0);
};
/** Spider-Man SM2 perch: deep crouch on the balls of the feet, knees wide, right hand planted between the feet, left forearm on the knee, head up scanning. */
S.perch = (m, p, c) => {
  const br = Math.sin(c.tm * 1.7), scan = Math.sin(c.tm * 0.45) * 0.5 + Math.sin(c.tm * 0.19) * 0.25;
  p.ground = true; p.flat = 1; p.rate = 9; p.zeta = 1;
  p.set(H, 0.6, 0, 0); p.set(SP, 0.2, 0, 0); p.set(CH, 0.3 + br * 0.012, 0.12, 0); p.set(NK, -0.25, 0, 0);
  p.set(HD, -0.85 + Math.sin(c.tm * 0.31) * 0.05, scan * 0.8, 0);
  p.set(TL, -1.95, 0, 0.55); p.set(TR, -2.0, 0, -0.55); p.set(KL, 2.0); p.set(KR, 2.05);
  p.set(FL, 0.75); p.set(FR, 0.75);
  p.set(AR, -1.3, 0, 0.0); p.set(ER, -0.35); p.set(WR, 0.25);
  p.set(AL, -0.75, 0, 0.42); p.set(EL, -1.25); p.set(WL, 0.2);
  p.pos(0, 0.06, 0.03);
};
S.zip = (m, p, c) => {
  const v = c.vl; const hs = Math.hypot(v.x, v.z);
  p.ground = false; p.flat = 0; p.rate = 12;
  const side = m.swingArm;
  p.set(H, m.customRotation ? 0 : clamp(Math.PI / 2 - Math.atan2(v.y, Math.max(hs, 0.5)), 0.15, 2.5) * 0.85, 0, 0);
  p.set(AL, -2.9, 0, 0.1); p.set(AR, -2.9, 0, -0.1); p.set(EL, -0.1); p.set(ER, -0.1);
  if (side > 0) p.set(AR, 0.4, 0, -0.3); else p.set(AL, 0.4, 0, 0.3);
  p.set(TL, 0.35, 0, 0.12); p.set(TR, 0.55, 0, -0.1); p.set(KL, 0.3); p.set(KR, 0.15); p.set(FL, 0.9); p.set(FR, 0.9);
  p.set(HD, -0.7); p.set(NK, -0.3);
};
// SM2 wall crawl. Local frame while on a wall: +Y = direction of travel along the wall, +Z = into the wall (chest to the wall).
// Phase is driven by distance travelled. Group A = right hand + left foot, group B = left hand + right foot (spider crawl);
// at sprint speed the pairs merge into a bounding scramble (both hands plant, both legs kick).
S.wallrun = (m, p, c) => {
  const f = c.f;
  const bound = sm((c.sp - 9.5) / 3.5);
  m.phase += c.dt * c.sp * lerp(2.0, 1.5, bound) * (f.cadence || 1);
  const ph = m.phase, a = Math.sin(ph), b = Math.sin(ph + Math.PI * (1 - bound));
  const ex = m.extra; (ex.plant ||= [0, 0]); ex.plant[0] = sm(0.5 - b * 1.2); ex.plant[1] = sm(0.5 - a * 1.2); ex.wall = 1;
  p.ground = false; p.flat = 0; p.rate = 26; p.zeta = 0.8;
  p.set(H, 0.08 - bound * 0.08, 0, (a - b) * 0.05 + bound * 0); p.pos(0, -0.12 + bound * Math.sin(ph * 2) * 0.03, 0.04);
  p.set(SP, 0.04, (a - b) * 0.1, 0); p.set(CH, 0.05, (a - b) * 0.14, (a - b) * 0.04); p.set(NK, -0.35, 0, 0); p.set(HD, -0.55, Math.sin(ph * 0.5) * 0.08, 0);
  // arms: reach above the head with elbows out, pull down while planted
  p.set(AR, -2.45 - a * 0.55, 0, -(0.6 + a * 0.18)); p.set(ER, -0.35 - Math.max(0, -a) * 1.0); p.set(WR, -0.5, 0, 0);
  p.set(AL, -2.45 - b * 0.55, 0, 0.6 + b * 0.18); p.set(EL, -0.35 - Math.max(0, -b) * 1.0); p.set(WL, -0.5, 0, 0);
  // legs: knees splayed out toward the wall, opposite-limb push
  p.set(TL, -1.2 - a * 0.5, 0, 0.5 + a * 0.2); p.set(KL, 1.25 + a * 0.6); p.set(FL, 0.7);
  p.set(TR, -1.2 - b * 0.5, 0, -(0.5 + b * 0.2)); p.set(KR, 1.25 + b * 0.6); p.set(FR, 0.7);
};
S.wallidle = (m, p, c) => {
  const br = Math.sin(c.tm * 1.7), sc = Math.sin(c.tm * 0.5) * 0.7 + Math.sin(c.tm * 0.23) * 0.3;
  const ex = m.extra; (ex.plant ||= [0, 0]); ex.plant[0] = ex.plant[1] = 1; ex.wall = 1;
  p.ground = false; p.flat = 0; p.rate = 10; p.zeta = 1;
  p.set(H, 0.06, 0, 0); p.pos(0, -0.12, 0.05);
  p.set(AL, -2.5, 0, 0.7 + br * 0.02); p.set(AR, -2.45, 0, -0.72 - br * 0.02); p.set(EL, -0.4); p.set(ER, -0.42); p.set(WL, -0.5); p.set(WR, -0.5);
  p.set(TL, -1.3, 0, 0.7); p.set(TR, -1.25, 0, -0.72); p.set(KL, 1.4 + br * 0.03); p.set(KR, 1.35 - br * 0.03); p.set(FL, 0.7); p.set(FR, 0.7);
  p.set(SP, 0.03, sc * 0.1, 0); p.set(CH, 0.05 + br * 0.02, sc * 0.12, 0); p.set(NK, -0.3, sc * 0.35, 0); p.set(HD, -0.5 + Math.sin(c.tm * 0.37) * 0.12, sc * 0.55, 0);
};
S.glide = (m, p, c) => {
  const v = c.vl; const hs = Math.hypot(v.x, v.z);
  const climb = Math.atan2(v.y, Math.max(hs, 3));
  p.ground = false; p.flat = 0; p.rate = 7;
  const sway = Math.sin(c.tm * 1.6) * 0.05;
  const bank = clamp(c.yawRate * 0.09, -0.7, 0.7);
  p.set(H, m.customRotation ? 0 : 1.12 - climb * 0.6, m.customRotation ? 0 : -bank * 0.8, 0);
  p.set(AL, 0.2, -0.2, 1.5 + sway); p.set(AR, 0.2, 0.2, -1.5 - sway); p.set(EL, -0.08); p.set(ER, -0.08);
  p.set(TL, 0.15, 0, 0.4); p.set(TR, 0.15, 0, -0.4); p.set(KL, 0.1); p.set(KR, 0.1);
  p.set(FL, 0.9); p.set(FR, 0.9); p.set(HD, -0.85); p.set(NK, -0.2);
};
function flyPitch(c, base = 1.25) {
  const v = c.vl; const hs = Math.hypot(v.x, v.z); const sp = Math.hypot(hs, v.y);
  const k = clamp((sp - 2) / 8, 0, 1);
  const climb = Math.atan2(v.y, Math.max(hs, 0.5));
  return lerp(0.12, clamp(Math.PI / 2 - climb, 0.1, 2.6) * (base / (Math.PI / 2)), k);
}
S.fly = (m, p, c) => {
  const f = c.f, hov = Math.sin(c.tm * 3) * 0.03;
  p.ground = false; p.flat = 0; p.rate = 8;
  const pitch = m.customRotation ? 0 : flyPitch(c, f.flyStyle === 'iron' ? 1.35 : f.flyStyle === 'witch' ? 0.85 : 1.25);
  const bank = clamp(c.yawRate * 0.1, -0.8, 0.8), kk = Math.sin(clamp(pitch, 0, 1.6));
  p.set(H, pitch, m.customRotation ? 0 : -bank * kk * 0.9, m.customRotation ? 0 : -bank * (1 - kk));
  if (f.flyStyle === 'witch') {
    const w2 = Math.sin(c.tm * 2.2) * 0.06;
    p.set(AL, -0.2 + w2, 0, 1.15); p.set(AR, -0.2 - w2, 0, -1.15); p.set(EL, -0.25); p.set(ER, -0.25);
    p.set(WL, -0.35); p.set(WR, -0.35);
    p.set(TL, 0.42, 0, 0.1); p.set(TR, 0.5, 0, -0.06); p.set(KL, 0.5 + w2); p.set(KR, 0.62 - w2); p.set(FL, 1.0); p.set(FR, 1.0);
    p.set(HD, -0.5 * (m.customRotation ? 1 : kk)); p.set(NK, -0.1); p.set(CH, -0.12, 0, 0);
  } else if (f.flyStyle === 'iron') {
    p.set(AL, 0.45, 0, 0.18); p.set(AR, 0.45, 0, -0.18); p.set(EL, -0.1); p.set(ER, -0.1);
    p.set(TL, 0.12, 0, 0.05); p.set(TR, 0.12, 0, -0.05); p.set(KL, 0.08); p.set(KR, 0.08); p.set(FL, 1.0); p.set(FR, 1.0);
    p.set(HD, -0.9 * (m.customRotation ? 1 : kk)); p.set(NK, -0.2);
  } else {
    p.set(AR, -3.0 + hov, 0, -0.05); p.set(ER, -0.05); p.set(AL, 0.35, 0, 0.25); p.set(EL, -0.5);
    p.set(TL, 0.18, 0, 0.08); p.set(TR, 0.12, 0, -0.06); p.set(KL, 0.35); p.set(KR, 0.2); p.set(FL, 0.9); p.set(FR, 0.9);
    p.set(HD, -0.85 * (m.customRotation ? 1 : kk)); p.set(NK, -0.2); p.set(CH, -0.05, 0.1);
  }
  p.hp[1] = hov;
};
S.hover = (m, p, c) => {
  const f = c.f, b = Math.sin(c.tm * 2.4);
  p.ground = false; p.flat = 0; p.rate = 8;
  p.set(H, 0.06 + b * 0.015, 0, 0);
  if (f.hover === 'witch') {
    p.set(AL, -0.1, 0, 1.2 + b * 0.05); p.set(AR, -0.1, 0, -1.2 - b * 0.05); p.set(EL, -0.3); p.set(ER, -0.3);
    p.set(WL, -0.4); p.set(WR, -0.4);
    p.set(TL, 0.28, 0, 0.06); p.set(TR, 0.34, 0, -0.04); p.set(KL, 0.75 + b * 0.05); p.set(KR, 0.9 - b * 0.05); p.set(FL, 1.1); p.set(FR, 1.1);
    p.set(CH, -0.1); p.set(HD, 0.05, Math.sin(c.tm * 0.5) * 0.15);
    p.set(H, 0.02 + b * 0.015, 0, 0); p.hp[1] = b * 0.05;
    return;
  }
  if (f.hover === 'iron') {
    p.set(AL, -0.15, 0, 0.55); p.set(AR, -0.15, 0, -0.55); p.set(EL, -0.55); p.set(ER, -0.55);
    p.set(WL, -0.5); p.set(WR, -0.5);
    p.set(TL, -0.1, 0, 0.12); p.set(TR, 0.12, 0, -0.12); p.set(KL, 0.25); p.set(KR, 0.4); p.set(FL, 0.8); p.set(FR, 0.8);
  } else {
    p.set(AL, 0.1, 0, 0.3); p.set(AR, -0.5, 0, -0.35); p.set(EL, -0.4); p.set(ER, -0.9);
    p.set(TL, -0.15, 0, 0.1); p.set(TR, 0.1, 0, -0.1); p.set(KL, 0.3); p.set(KR, 0.5); p.set(FL, 0.7); p.set(FR, 0.7);
  }
  p.set(CH, 0.02); p.set(HD, 0, Math.sin(c.tm * 0.5) * 0.15);
  p.hp[1] = b * 0.03;
};
S.dash = (m, p, c) => {
  p.ground = false; p.flat = 0; p.rate = 22;
  p.set(H, 0.95, 0, 0); p.pos(0, -0.05, 0);
  p.set(AL, 0.95, 0, 0.25); p.set(AR, 0.95, 0, -0.25); p.set(EL, -0.4); p.set(ER, -0.4);
  p.set(TL, 0.65, 0, 0.1); p.set(KL, 0.5); p.set(TR, -0.5, 0, -0.1); p.set(KR, 0.2); p.set(FL, 0.9); p.set(FR, 0.9);
  p.set(HD, -0.7);
};
S.dodge = (m, p, c) => {
  if (!c.f.flipDodge) { S.dash(m, p, c); return; }
  p.ground = false; p.flat = 0; p.rate = 40;
  const dur = 0.48, a = clamp(c.t / dur, 0, 1);
  const tuck = Math.sin(clamp(a * 1.15, 0, 1) * Math.PI);
  p.set(H, a * Math.PI * 2 * (m.flipDir ?? 1), 0, 0);
  p.pos(0, 0.32 * tuck, 0);
  p.set(TL, -1.7 * tuck, 0, 0.1); p.set(TR, -1.7 * tuck, 0, -0.1); p.set(KL, 2.0 * tuck); p.set(KR, 2.0 * tuck);
  p.set(AL, -1.3 * tuck, 0, 0.3); p.set(AR, -1.3 * tuck, 0, -0.3); p.set(EL, -1.6 * tuck); p.set(ER, -1.6 * tuck);
  p.set(CH, 0.5 * tuck); p.set(HD, 0.3 * tuck);
};
S.punch1 = (m, p, c) => { stance(p, c.f); const a = atk(c.t, 0.07, 0.07, 0.1, 0.26); p.mix(K.jabW, Math.max(0, -a)); p.mix(K.jabS, Math.max(0, a)); p.rate = 30; };
S.punch2 = (m, p, c) => { stance(p, c.f); const a = atk(c.t, 0.07, 0.07, 0.1, 0.26); p.mix(K.hookW, Math.max(0, -a)); p.mix(K.hookS, Math.max(0, a)); p.rate = 30; };
S.punch3 = (m, p, c) => { stance(p, c.f); const a = atk(c.t, 0.14, 0.08, 0.14, 0.32); p.mix(K.bigW, Math.max(0, -a)); p.mix(K.bigS, Math.max(0, a)); p.rate = 28; };
S.kick = (m, p, c) => { stance(p, c.f); const a = atk(c.t, 0.1, 0.07, 0.12, 0.28); p.mix(K.kickW, Math.max(0, -a)); p.mix(K.kickS, Math.max(0, a)); p.rate = 28; };
S.uppercut = (m, p, c) => { stance(p, c.f); const a = atk(c.t, 0.12, 0.08, 0.14, 0.3); p.mix(K.upW, Math.max(0, -a)); p.mix(K.upS, Math.max(0, a)); p.rate = 28; };
S.throw = (m, p, c) => {
  stance(p, c.f); const a = atk(c.t, 0.18, 0.08, 0.15, 0.3); p.rate = 26;
  const two = c.f.throwStyle === 'two';
  p.mix(two ? K.thr2W : K.thrW, Math.max(0, -a)); p.mix(two ? K.thr2S : K.thrS, Math.max(0, a));
};
S.catch = (m, p, c) => { // Thor: arm snaps out to catch Mjolnir, then recoils with the impact
  stance(p, c.f); const w = c.t < 0.08 ? 1 : Math.max(0, 1 - sm((c.t - 0.08) / 0.34)); p.mix(K.catS, w);
  const rc = c.t < 0.2 ? Math.sin(Math.min(1, c.t / 0.2) * Math.PI) : 0; p.add(CH, -0.12 * rc, 0, 0); p.add(AR, 0.3 * rc, 0, 0); p.rate = 30;
};
S.smash = (m, p, c) => { stance(p, c.f); const a = atk(c.t, 0.3, 0.09, 0.2, 0.4); p.mix(K.smashW, Math.max(0, -a)); p.mix(K.smashS, Math.max(0, a)); p.rate = 26; };
/** two-handed ranged hold. Chest-space IK targets keep the grip hand pointing straight along +Z. */
S.aim = (m, p, c) => {
  const f = c.f, k = m.dims.k;
  stance(p, f);
  p.rate = 16;
  if (m.rifleCfg) { p.aim = 1; p.set(CH, 0.05, 0.25); p.set(HD, 0, -0.2); p.set(H, 0.04, 0.2, 0); return; }
  const br = Math.sin(c.tm * 1.9) * 0.01;
  const ap = m._aimP, sa = Math.sin(ap), ca = Math.cos(ap), piv = 0.27 * k;
  const IK = (side, x, y, z, a, b, d) => { const ry = y - piv; p.ik(side, x, piv + ry * ca + z * sa, z * ca - ry * sa, a, b, d); }; // rotate target about the shoulder line by camera pitch
  p.add(CH, -ap * 0.25); p.add(SP, -ap * 0.1);
  if (f.aimStyle === 'web') { // Spider-Man: one arm thrust out, wrist cocked up, other arm guards
    p.set(H, 0.06, 0.1, 0); p.set(CH, 0.08 - ap * 0.25, 0.2); p.set(HD, -0.05, -0.15); p.set(TL, -0.3, 0, 0.2); p.set(TR, 0.22, 0, -0.2); p.set(KL, 0.5); p.set(KR, 0.42);
    IK(0, -0.07 * k, 0.28 * k + br, 0.62 * k); p.set(WR, -0.7);
    p.set(AL, -0.5, 0, 0.45); p.set(EL, -1.45);
    return;
  }
  if (f.aimStyle === 'bow') {
    const dr = m.draw;
    p.set(CH, 0.03, 0.55, 0); p.set(SP, 0, 0.1); p.set(H, 0.02, -0.25, 0); p.set(HD, 0, -0.62 - dr * 0.12, 0.0);
    p.set(TL, -0.24, 0, 0.2); p.set(TR, 0.2, 0, -0.2); p.set(KL, 0.3); p.set(KR, 0.25);
    IK(1, 0.1 * k, 0.32 * k + br, 0.64 * k);                                    // bow hand, arm straight
    IK(0, lerp(-0.04, -0.15, dr) * k, lerp(0.3, 0.485, dr) * k, lerp(0.44, 0.12, dr) * k, -1, 0.1, -0.85); // string hand to the cheek, elbow back/out
    return;
  }
  p.set(CH, 0.05, 0, 0); p.set(HD, -0.06, 0, 0); p.set(H, 0.04, 0.0, 0);
  p.set(TL, -0.26, 0, 0.14); p.set(TR, 0.2, 0, -0.14); p.set(KL, 0.32); p.set(KR, 0.28);
  const rec = m._rec || 0;
  IK(0, -0.075 * k, (0.27 + br) * k, (0.5 - 0.05 * rec) * k);
  IK(1, -0.02 * k, (0.265 + br) * k, 0.63 * k, 0.6, -1, -0.2);
};
S.block = (m, p, c, charging) => {
  const f = c.f;
  if (charging) runCycle(m, p, c, true, 1.1); else stance(p, f);
  p.rate = 16;
  const b = Math.sin(c.tm * 3) * 0.02;
  p.set(AL, -1.05, 0, 0.12); p.set(EL, -1.75 + b);
  p.set(AR, charging ? p.r[AR * 3] : -0.8, 0, -0.3); if (!charging) p.set(ER, -1.7); 
  p.set(CH, 0.14, 0.3, 0); p.set(HD, -0.08, -0.25, 0); p.set(H, charging ? 0.35 : 0.1, charging ? 0.0 : 0.12, 0);
  if (!charging) { p.set(TL, -0.3, 0, 0.16); p.set(KL, 0.55); p.set(TR, 0.32, 0, -0.16); p.set(KR, 0.5); }
};
S.shoot = (m, p, c) => {
  if (c.f.shoot === 'gun') { m._rec = Math.exp(-c.t * 16); S.aim(m, p, c); p.add(CH, -0.05 * m._rec); p.rate = 24; return; }
  if (c.f.shoot === 'bow') { S.aim(m, p, c); p.rate = 24; return; }
  stance(p, c.f);
  const rec = Math.exp(-c.t * 14);
  p.rate = 22;
  if (c.f.shoot === 'rifle') { p.aim = 1; p.set(CH, 0.05, 0.25); p.set(HD, 0, -0.2); p.set(H, 0.04, 0.2, 0); p.add(CH, -0.04 * rec); return; }
  p.set(AR, -1.52 + 0.14 * rec, 0, -0.1); p.set(ER, -0.06); p.set(WR, c.f.shoot === 'web' ? -0.5 * rec : 0);
  p.set(AL, -0.75, 0, 0.45); p.set(EL, -1.5);
  p.set(CH, 0.05 - 0.05 * rec, 0.35); p.set(HD, 0, -0.3); p.set(H, 0.04, 0.1);
  if (c.f.stance === 'ready') { p.set(TL, -0.4, 0, 0.14); p.set(KL, 0.45); p.set(TR, 0.3, 0, -0.14); p.set(KR, 0.4); }
};
S.cast = (m, p, c) => {
  stance(p, c.f);
  const tr = Math.sin(c.tm * 40) * 0.02, e = sm(c.t / 0.2);
  p.rate = 12;
  if (c.f.castStyle === 'hex') { // arms thrust forward and out, fingers splayed
    p.mix([[AL, -1.75, 0, 0.55], [AR, -1.75, 0, -0.55], [EL, -0.25, 0, 0], [ER, -0.25, 0, 0], [CH, 0.1, 0, 0], [HD, -0.15, 0, 0], [H, 0.02, 0, 0],
      [TL, -0.28, 0, 0.18], [TR, 0.22, 0, -0.18], [KL, 0.35, 0, 0], [KR, 0.3, 0, 0], [WL, -0.5, 0, 0], [WR, -0.5, 0, 0]], e);
    p.add(AL, tr, 0, tr); p.add(AR, -tr, 0, tr);
    return;
  }
  p.mix([[AL, -2.7, 0, 0.75], [AR, -2.7, 0, -0.75], [EL, -0.3, 0, 0], [ER, -0.3, 0, 0], [CH, -0.22, 0, 0], [HD, -0.45, 0, 0], [H, -0.04, 0, 0],
    [TL, -0.1, 0, 0.22], [TR, 0.1, 0, -0.22], [KL, 0.2, 0, 0], [KR, 0.2, 0, 0], [WL, -0.3, 0, 0], [WR, -0.3, 0, 0]], e);
  p.add(AL, tr, 0, tr); p.add(AR, -tr, 0, tr);
};
S.stunned = (m, p, c) => {
  stance(p, m._stunProf || (m._stunProf = { ...c.f, stance: 'thug' }));
  const w = Math.sin(c.tm * 5);
  p.rate = 10;
  p.set(CH, 0.4, w * 0.12, w * 0.1); p.set(NK, 0.3, 0, w * 0.15); p.set(HD, 0.35, 0, -w * 0.25);
  p.set(AL, -0.3, 0, 0.3); p.set(AR, -0.2, 0, -0.35); p.set(EL, -0.5); p.set(ER, -0.7);
  p.set(TL, -0.35, 0, 0.12); p.set(KL, 0.6 + w * 0.1); p.set(TR, 0.1, 0, -0.12); p.set(KR, 0.5 - w * 0.1);
  p.set(H, 0.15, w * 0.15, w * 0.08);
};
S.dead = (m, p, c) => {
  p.ground = false; p.flat = 0; p.rate = 5.5;
  const roll = m.deadRoll ?? 0;
  const t = sm(c.t / 0.55);
  p.set(H, -Math.PI / 2 * t, 0, roll * t);
  p.pos(0, 0.17 * m.dims.k - m.hipsBase + 0.0, 0);
  p.hp[1] = lerp(0, p.hp[1], t);
  p.set(AL, 0.1, 0, 0.8); p.set(AR, 0.2, 0, -0.9); p.set(EL, -0.2); p.set(ER, -0.35);
  p.set(TL, 0, 0, 0.18); p.set(TR, 0, 0, -0.22); p.set(KL, 0.1); p.set(KR, 0.15); p.set(HD, 0.15, 0.3, 0.1);
  p.set(FL, 0.4); p.set(FR, 0.3);
};

const ATTACKS = new Set(['punch1', 'punch2', 'punch3', 'kick', 'uppercut', 'throw', 'smash', 'catch', 'shoot', 'cast']);
// states where the hunter holds the rifle with both hands (IK)
const LEGS = [TL, TR, KL, KR, FL, FR];
const LAYER = new Set(['punch1', 'punch2', 'punch3', 'uppercut', 'throw', 'catch', 'smash', 'shoot', 'aim', 'cast', 'block', 'stunned']);
const RIFLE_STATES = new Set(['idle', 'run', 'sprint', 'shoot', 'aim', 'jump', 'fall', 'land', 'swing', 'hover', 'fly', 'glide', 'zip', 'wallrun', 'wallidle']);

// ------------------------------------------------------------------ model
const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _mat = new THREE.Matrix4();
const _pq = new THREE.Quaternion(), _ax = new V3(1, 0, 0), _t3 = new V3(), _pole = new V3(), _a = new V3(), _b = new V3(), _u = new V3(), _f = new V3(), _n = new V3(), _X = new V3(), _Y = new V3(), _Z = new V3(), _E = new V3(), _perp = new V3();

export class ProcModel {
  /**
   * @param {string} id
   * @param {object} rig  from buildRig
   * @param {object} cfg  { prof, variants:{name:{slot:Material}}, variant, hooks:{update(ctx)}, rifle:{node,gripR,gripL} }
   */
  constructor(id, rig, cfg = {}) {
    this.id = id; this.rig = rig; this.group = rig.group; this.dims = rig.dims; this.height = rig.height;
    this.hipsBase = rig.hipsY;
    const j = rig.joints;
    this.j = j;
    this.handR = rig.handR; this.handL = rig.handL; this.chest = rig.chestPt; this.head = j[J.HD];
    this.footL = j[J.FL]; this.footR = j[J.FR];
    this.customRotation = false;
    this.prof = { ...PROF, ...(cfg.prof || {}) };
    this.variants = cfg.variants || null;
    this.variant = null;
    this.hooks = cfg.hooks || null;
    this.rifleCfg = cfg.rifle || null;
    this.parts = [];
    this.pose = new Pose();
    this.cur = new Float32Array(NJ * 3); this.hpCur = new Float32Array(3);
    this.phase = Math.random() * 6.28; this.time = Math.random() * 10;
    this.state = 'idle'; this.swingArm = Math.random() < 0.5 ? 1 : -1; this.flipDir = 1; this.deadRoll = (Math.random() - 0.5) * 0.5;
    this.groundK = 1; this.lastYaw = null; this.yawRate = 0;
    this.vl = new V3(); this.webDir = null; this.tintAmt = 0; this._tint = new THREE.Color(); this._clones = new Map();
    this.thrusters = []; this.extra = {};
    this.seed = Math.random() * 20; this.fallSpeed = 8; this.vel = new Float32Array(NJ * 3); this.hpVel = new Float32Array(3); this._sp = 0; this._acc = 0; this._look = 0; this._lookP = 0; this._aimP = 0;
    this.draw = 0; this._rec = 0; this._al = 0; this._ikp = 0; this._ikr = { x: 0, y: 0, z: 0, e: 0 }; this._cq = new THREE.Quaternion(); this._hq = new THREE.Quaternion();
    this.sx = this.sy = 1;
    this._wpx = 0; this._wpz = 0; this.gph = Math.random(); this._gv = 0; this._spH = 0; this._yawW = 0; this._skid = 0; this._gaitPrev = false; this._layered = false; this._gphFlip = false; this._settleOn = false; this._settleT = 0; this._settleW = 0; this._beta = 0.5; this._landA = 0; this._landT = 9; this._H = 0.8; this._H0 = 0.85; this._z = [0, 0]; this._zin = [false, false]; this._zlo = [-0.3, -0.3]; this._pl = [{ on: false, wx: 0, wz: 0, lat: 0 }, { on: false, wx: 0, wz: 0, lat: 0 }]; this.from = new Float32Array(NJ * 3); this.fromHp = new Float32Array(3); this.blendT = 9; this.blendDur = 0.15;
    this.hit = { t: 9, x: 0, z: 0, k: 0 }; this._hp = null; this._hv = new V3(); this._pvx = 0; this._pvz = 0; this.landT = 9; this.air = 0;
    this._ctx = { t: 0, sp: 0, dt: 0.016, tm: 0, vl: this.vl, st: 'idle', f: this.prof, yawRate: 0, m: this };
  }

  /** call once after the builder finished: jumps joints to the idle pose */
  snap() {
    this.update(0.016, { state: 'idle', t: 0, speed: 0 }, null);
    this.cur.set(this.pose.r); this.hpCur.set(this.pose.hp); this.vel.fill(0);
    this.groundK = 1;
    this.update(0.016, { state: 'idle', t: 0, speed: 0 }, null);
    this.group.updateMatrixWorld(true);
  }

  /** register a mesh (shared geometry/material) for variants, shadows and tint */
  reg(mesh, slot, o = {}) {
    mesh.castShadow = o.cast ?? true; mesh.receiveShadow = false;
    if (slot) mesh.userData.slot = slot;
    if (o.only) mesh.userData.only = o.only;
    mesh.userData.mat = mesh.material;
    this.parts.push(mesh);
    return mesh;
  }

  setVariant(name) {
    if (!this.variants || !this.variants[name]) return;
    this.variant = name;
    const map = this.variants[name];
    for (const m of this.parts) {
      const s = m.userData.slot;
      if (s && map[s]) { m.userData.mat = map[s]; }
      if (m.userData.only) m.visible = m.userData.only === name;
      m.material = this._matFor(m.userData.mat);
    }
    this.onVariant?.(name);
  }
  _matFor(mat) {
    if (this.tintAmt <= 0.001 || !mat.emissive || mat.isMeshBasicMaterial) return mat;
    let c = this._clones.get(mat);
    if (!c) { c = mat.clone(); c.userData.baseEm = mat.emissive.clone(); c.userData.baseI = mat.emissiveIntensity ?? 1; this._clones.set(mat, c); }
    c.emissive.copy(c.userData.baseEm).lerp(this._tint, this.tintAmt);
    c.emissiveIntensity = lerp(c.userData.baseI, 1.6, this.tintAmt);
    return c;
  }
  setTint(color, amount = 0) {
    const a = clamp(amount, 0, 1);
    if (a < 0.002 && this.tintAmt < 0.002) return;
    if (color !== undefined && color !== null) { this._tc = this._tc ?? new THREE.Color(); this._tc.set(color); if (this._tcHex === this._tc.getHex() && Math.abs(a - this.tintAmt) < 0.004) return; this._tcHex = this._tc.getHex(); }
    this.tintAmt = clamp(amount, 0, 1);
    if (color !== undefined && color !== null) this._tint.set(color);
    for (const m of this.parts) m.material = this._matFor(m.userData.mat);
  }

  // ---- hammer hooks etc. are installed by character builders on the instance.

  update(dt, anim, entity) {
    dt = Math.min(Math.max(dt, 0), 0.05);
    const st = (anim && anim.state) || 'idle';
    this._yawW = entity && entity.yaw !== undefined ? entity.yaw : this.group.rotation.y;
    // entities whose model sits under a moving, scaled parent (pedestrians) pass their ground position in model units so locked feet stay pinned in the world
    this._wp = entity && entity.wp ? entity.wp : null;
    if (this._wp) { // teleported (respawned elsewhere) or resumed after a long gap: drop the world pins instead of dragging the feet across the map
      const wp = this._wp, jump = Math.hypot(wp.x - this._wpx, wp.z - this._wpz);
      if (jump > 1.5) { const pl = this._pl; pl[0].on = pl[1].on = false; this._zin[0] = this._zin[1] = false; }
      this._wpx = wp.x; this._wpz = wp.z;
    }
    if (st !== this.state) this._stateChange(this.state, st);
    this.time += dt;
    const t = anim && anim.t !== undefined ? anim.t : 0;
    const sp = anim && anim.speed ? anim.speed : 0;
    // local velocity / turn rate
    if (entity && entity.vel && !this.customRotation) {
      const sy = Math.sin(entity.yaw || 0), cy = Math.cos(entity.yaw || 0), v = entity.vel;
      this.vl.set(v.x * cy - v.z * sy, v.y, v.x * sy + v.z * cy);
    } else if (entity && entity.vel) this.vl.set(0, entity.vel.y, Math.hypot(entity.vel.x, entity.vel.z));
    else this.vl.set(0, 0, 0);
    if (entity && entity.yaw !== undefined && dt > 0) {
      if (this.lastYaw !== null) { let d = entity.yaw - this.lastYaw; d = Math.atan2(Math.sin(d), Math.cos(d)); this.yawRate = lerp(this.yawRate, d / dt, 1 - Math.exp(-8 * dt)); }
      this.lastYaw = entity.yaw;
    }
    // web anchor
    this.webDir = null;
    if (st === 'swing' && entity) {
      if (entity.swingSide) this.swingArm = entity.swingSide > 0 ? 1 : -1;
      const anc = entity.swingAnchor || entity.anchor || entity.webAnchor;
      if (anc && anc.isVector3) {
        const g = this.group.position, sy = Math.sin(entity.yaw || 0), cy = Math.cos(entity.yaw || 0);
        const dx = anc.x - g.x, dy = anc.y - (g.y + this.height * 0.8), dz = anc.z - g.z;
        const d = _a.set(dx * cy - dz * sy, dy, dx * sy + dz * cy).normalize();
        if (d.y > 0.97) d.x += 0.15 * this.swingArm;
        this.webDir = (this._wd ||= new V3()).copy(d).normalize();
      }
    }

    const cam = entity && entity.game && entity.game.cam;
    const spH = Math.hypot(this.vl.x, this.vl.z); this._spH = spH;
    if (dt > 0) { this._acc = lerp(this._acc, clamp((spH - this._sp) / dt, -40, 40), 1 - Math.exp(-6 * dt)); this._sp = spH; }
    this._aimP += (((st === 'aim' || st === 'shoot') && cam ? clamp(cam.pitch || 0, -1.0, 0.9) : 0) - this._aimP) * (1 - Math.exp(-10 * dt));
    // bow draw / gun recoil envelopes
    this.draw += ((st === 'aim' ? 1 : 0) - this.draw) * (1 - Math.exp(-(st === 'shoot' ? 45 : st === 'aim' ? 6 : 8) * dt));
    this._rec *= Math.exp(-14 * dt);
    // hit reaction: explicit hitReact() or an hp drop on the entity (direction from the knockback velocity change)
    if (entity && typeof entity.hp === 'number') {
      if (this._hp !== null && entity.hp < this._hp - 0.01 && entity.hp > 0 && this.hit.t > 0.12) {
        const v = entity.vel; let dx = v ? v.x - this._pvx : 0, dz = v ? v.z - this._pvz : 0;
        if (dx * dx + dz * dz < 0.25) { dx = -Math.sin(entity.yaw || 0); dz = -Math.cos(entity.yaw || 0); }
        this.hitReact(_t3.set(dx, 0, dz).normalize(), clamp((this._hp - entity.hp) / 25, 0.4, 1.3), true);
      }
      this._hp = entity.hp;
    }
    if (entity && entity.vel) { this._pvx = entity.vel.x; this._pvz = entity.vel.z; }
    this.hit.t += dt;
    const p = this.pose; p.reset();
    const c = this._ctx; c.t = t; c.sp = sp; c.dt = dt; c.tm = this.time; c.st = st; c.yawRate = this.yawRate;
    this._skid += (((entity && entity.skid) || 0) * (spH > 3 ? 1 : 0) - this._skid) * (1 - Math.exp(-14 * dt));
    this._landT += dt;
    this._gaitUsed = false; this._layered = false;
    (S[st] || S.idle)(this, p, c);
    // attacking / aiming on the move: the legs keep running underneath the upper-body action (no skating)
    if (LAYER.has(st) && spH > 0.8) this._layered = true;
    if (this._layered) this._layerLegs(p, c, sm((spH - 0.8) / 1.7) * (st === 'uppercut' ? 0.5 : 1), { hx: p.r[H * 3] }, spH > 9);
    // coming to a stop: take small closing steps until both feet are down, instead of sliding into the idle stance
    if (this._gaitPrev && !this._gaitUsed && st === 'idle' && p.ground && spH < 0.8 && !this._settleOn) { this._settleOn = true; this._settleT = 0; this._settleW = 1; }
    if (this._settleOn && (st !== 'idle' || spH > 0.8 || !p.ground)) { this._settleOn = false; this._settleW = 0; }
    if (this._settleOn) {
      this._settleT += dt;
      this._layerLegs(p, c, 1, { settle: true, hx: p.r[H * 3] }, false);
      if (this._settleT > 0.45 && this.gph < this._beta - 0.02 && (this.gph + 0.5) % 1 < this._beta - 0.02) this._settleOn = false;
    } else if (this._settleW > 0.01 && st === 'idle') {
      this._settleW = Math.max(0, this._settleW - dt / 0.14);   // hand the legs back to the idle stance
      this._layerLegs(p, c, this._settleW, { settle: true, hold: true, hx: p.r[H * 3] }, false);
    }
    this._gaitPrev = this._gaitUsed || this._settleOn || this._layered;
    if (!this._gaitUsed && !this._layered && !this._settleOn && this._settleW <= 0.01) { const pl = this._pl; pl[0].on = pl[1].on = false; this._zin[0] = this._zin[1] = false; }

    this._extras(p, st, c, dt);
    // time-based cross-fade from the pose captured at the last state change
    if (this.blendT < this.blendDur) {
      this.blendT += dt;
      const w = sm(this.blendT / this.blendDur), fr = this.from, tr0 = p.r;
      // gait into gait (a punch while sprinting): the legs stay on the locked gait, a frozen pose would drag the feet at speed
      const keep = this._fromGait && (this._gaitUsed || this._layered || this._settleOn);
      const lg = this._legKeep || (this._legKeep = new Float32Array(18));
      if (keep) for (let n = 0; n < 6; n++) for (let i = 0; i < 3; i++) lg[n * 3 + i] = tr0[LEGS[n] * 3 + i];
      for (let i = 0; i < NJ * 3; i++) tr0[i] = fr[i] + (tr0[i] - fr[i]) * w;
      if (keep) for (let n = 0; n < 6; n++) for (let i = 0; i < 3; i++) tr0[LEGS[n] * 3 + i] = lg[n * 3 + i];
      for (let i = 0; i < 3; i++) p.hp[i] = this.fromHp[i] + (p.hp[i] - this.fromHp[i]) * w;
    }
    // turn / acceleration lean (standing only; the gait handles its own)
    if (p.ground && st === 'idle') {
      const mv = clamp(spH / 8, 0, 1);
      p.r[H * 3] += clamp(this._acc * 0.010, -0.1, 0.14) * mv; p.r[H * 3 + 2] += -clamp(this.yawRate * 0.028, -0.3, 0.3) * mv;
    }
    if (st.charAt(0) === 'p' && st.length === 6 || st === 'kick' || st === 'uppercut' || st === 'throw' || st === 'catch' || st === 'smash') p.zeta = Math.min(p.zeta, 0.58);
    // critically (or slightly under-) damped spring per joint: overshoot + follow-through
    const k = 1 - Math.exp(-p.rate * (this.prof.tempo || 1) * dt);
    const cur = this.cur, tr = p.r, vel = this.vel;
    {
      const om = p.rate * (this.prof.tempo || 1) * 1.35, zz = p.zeta;
      const n = Math.min(8, Math.max(1, Math.ceil(om * dt / 0.4))), h = dt / n, o2 = om * om, zo = 2 * zz * om;
      for (let sp2 = 0; sp2 < n; sp2++) for (let i = 0; i < NJ * 3; i++) { vel[i] += (o2 * (tr[i] - cur[i]) - zo * vel[i]) * h; cur[i] += vel[i] * h; }
    }
    for (let i = 0; i < 3; i++) this.hpCur[i] += (p.hp[i] - this.hpCur[i]) * k;

    // rifle IK (hunter)
    if (this.rifleCfg) this._rifle(p, st, dt, k);
    // pose-driven arm IK (aim / bow)
    this._ikp += ((p.ikOn[0] || p.ikOn[1] ? 1 : 0) - this._ikp) * (1 - Math.exp(-14 * dt));
    if (this._ikp > 0.01) {
      for (let sd = 0; sd < 2; sd++) {
        if (!p.ikOn[sd]) continue;
        const i = sd * 3, aj = sd ? AL : AR, ej = sd ? EL : ER;
        _t3.set(p.ikT[i], p.ikT[i + 1], p.ikT[i + 2]); _pole.set(p.ikP[i], p.ikP[i + 1], p.ikP[i + 2]);
        const r = this._solveArm(this.j[aj].position, _t3, sd ? 1 : -1, _pole), w = this._ikp, ci = aj * 3;
        cur[ci] = lerp(cur[ci], r.x, w); cur[ci + 1] = lerp(cur[ci + 1], r.y, w); cur[ci + 2] = lerp(cur[ci + 2], r.z, w);
        cur[ej * 3] = lerp(cur[ej * 3], r.e, w); vel[ci] = vel[ci + 1] = vel[ci + 2] = vel[ej * 3] = 0;
      }
    }

    // ground snapping
    const d = this.dims;
    const hx = cur[H * 3];
    const eff = (tj, kj) => {
      const tx = hx + cur[tj * 3], kx = cur[kj * 3], tz = cur[tj * 3 + 2];
      return (d.thigh * Math.cos(tx) + d.shin * Math.cos(tx + kx)) * Math.cos(tz);
    };
    const need = Math.max(eff(TL, KL), eff(TR, KR)) + d.footH + d.drop;
    this.groundK += ((p.ground ? 1 : 0) - this.groundK) * (1 - Math.exp(-14 * dt));
    const freeY = this.hipsBase + this.hpCur[1];
    const snapY = need + this.hpCur[1];
    const hy = lerp(freeY, snapY, this.groundK);

    // apply
    const J_ = this.j;
    for (let i = 0; i < NJ; i++) J_[i].rotation.set(cur[i * 3], cur[i * 3 + 1], cur[i * 3 + 2]);
    J_[H].position.set(this.hpCur[0], hy, this.hpCur[2]);
    // head looks toward the camera aim; torso follows a little
    let ly = 0, lp = 0;
    if (cam && cam.forward && st !== 'dead' && st !== 'dodge' && st !== 'wallrun' && st !== 'wallidle') {
      let rel = Math.atan2(cam.forward.x, cam.forward.z) - (entity.yaw || 0); rel = Math.atan2(Math.sin(rel), Math.cos(rel));
      ly = clamp(rel, -1.0, 1.0) * (p.ground ? 1 : 0.5); lp = clamp(cam.pitch || 0, -0.8, 0.8);
    }
    this._look += (ly - this._look) * (1 - Math.exp(-7 * dt)); this._lookP += (lp - this._lookP) * (1 - Math.exp(-7 * dt));
    if (Math.abs(this._look) > 0.002 || Math.abs(this._lookP) > 0.002) {
      J_[HD].rotation.y += this._look * 0.4; J_[NK].rotation.y += this._look * 0.2; J_[CH].rotation.y += this._look * 0.08;
      J_[HD].rotation.x -= this._lookP * 0.35 * (st === 'aim' || st === 'shoot' ? 0.4 : 1);
    }
    // foot flatten
    const fl = p.flat * this.groundK;
    J_[FL].rotation.x = cur[FL * 3] + -(hx + cur[TL * 3] + cur[KL * 3]) * fl;
    J_[FR].rotation.x = cur[FR * 3] + -(hx + cur[TR * 3] + cur[KR * 3]) * fl;

    // keep the right hand's frame aligned with the character (so +Z of a gun parented to handR points forward)
    const alWant = (st === 'aim' || st === 'shoot') && this.prof.alignHand !== 'none' ? 1 : 0;
    this._al += (alWant - this._al) * (1 - Math.exp(-16 * dt));
    if (this._al > 0.01 || this.handR.quaternion.w < 0.9999) {
      if (this._al <= 0.01) this.handR.quaternion.identity();
      else {
        const q = this._cq.copy(J_[H].quaternion).multiply(J_[SP].quaternion).multiply(J_[CH].quaternion).multiply(J_[AR].quaternion).multiply(J_[ER].quaternion).multiply(J_[WR].quaternion);
        q.invert().multiply(_pq.setFromAxisAngle(_ax, -this._aimP));
        this.handR.quaternion.identity().slerp(q, this._al);
      }
    }

    if (this.hooks && this.hooks.update) this.hooks.update(c, this);
  }

  /** Run the gait into a scratch pose and mix its legs (and pelvis bob) over the current pose with weight w. */
  _layerLegs(p, c, w, o, sprint) {
    if (w <= 0.001) return;
    const q = this._lp || (this._lp = new Pose());
    q.reset();
    if (o.hold) { o.settle = true; }
    runCycle(this, q, c, sprint, 1, o);
    for (const j of [TL, TR, KL, KR, FL, FR]) for (let i = 0; i < 3; i++) p.r[j * 3 + i] = lerp(p.r[j * 3 + i], q.r[j * 3 + i], w);
    p.hp[1] = lerp(p.hp[1], q.hp[1], w); p.flat = lerp(p.flat, q.flat, w);
  }

  /** Landing absorb: the gait / idle pose squash the legs for a moment, scaled by the impact speed (m/s). */
  onLand(impact) { this._landA = clamp((impact - 4) / 16, 0, 1.4); this._landT = 0; }

  /** Directional flinch. dirWorld = direction the hit pushes the body (horizontal), strength ~0.4..1.3. Hero.takeDamage calls this; enemies are detected via hp drop. */
  hitReact(dirWorld, strength = 1, auto = false) {
    const sy = Math.sin(this.lastYaw || 0), cy = Math.cos(this.lastYaw || 0), h = this.hit;
    h.x = dirWorld.x * cy - dirWorld.z * sy; h.z = dirWorld.x * sy + dirWorld.z * cy; h.k = strength; h.t = 0;
  }

  _extras(p, st, c, dt) {
    const h = this.hit;
    if (h.t < 0.7 && st !== 'dead' && st !== 'dodge' && st !== 'stunned') {
      const e = h.k * 1.5 * Math.exp(-h.t * 5.5) * sm(h.t / 0.04), lx = h.x, lz = h.z;
      const bk = -lz * e, fw = Math.max(0, lz) * e;
      p.add(CH, -0.42 * bk + 0.4 * fw, lx * 0.3 * e, -lx * 0.3 * e); p.add(H, -0.12 * bk + 0.12 * fw, 0, -lx * 0.1 * e); p.add(SP, -0.1 * bk, lx * 0.3 * e, 0);
      p.add(HD, -0.35 * bk + 0.2 * fw, -lx * 0.3 * e, lx * 0.25 * e);
      p.add(AL, 0.5 * bk - 0.3 * fw, 0, 0.35 * e); p.add(AR, 0.5 * bk - 0.3 * fw, 0, -0.35 * e);
      p.add(TL, 0, 0, 0.0); p.add(KL, 0.25 * e); p.add(KR, 0.25 * e);
      p.hp[2] += lz * 0.05 * e; p.hp[0] += lx * 0.03 * e;
      p.rate = Math.max(p.rate, 26); p.zeta = Math.min(p.zeta, 0.7);
    }
  }

  _stateChange(prev, next) {
    this.from.set(this.cur); this.fromHp.set(this.hpCur); this._fromGait = this._gaitPrev;
    const fast = ATTACKS.has(next), wasAtk = ATTACKS.has(prev);
    const gait = (n) => n === 'run' || n === 'sprint';
    this.blendDur = next === 'dead' ? 0.1 : fast ? 0.07 : wasAtk ? 0.16 : (next === 'idle' && gait(prev)) ? 0.12 : (gait(next) && (prev === 'idle' || gait(prev))) ? 0.06 : 0.15;
    this.blendT = 0;
    if (next === 'land') this.landT = 0;
    if (prev === 'fall' || prev === 'jump' || prev === 'swing' || prev === 'glide') { /* keep fallSpeed */ }
    if (prev === 'dodge' && this.cur) this.cur[H * 3] = ((this.cur[H * 3] % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI;
    if (next === 'swing' && !this._fixedSide) this.swingArm *= -1;
    if (next === 'dodge') this.flipDir = 1;
    if (next !== 'wallrun' && next !== 'wallidle') this.extra.wall = 0;
    this.state = next;
  }

  _rifle(p, st, dt, k) {
    const rc = this.rifleCfg; const node = rc.node;
    const ik = RIFLE_STATES.has(st) ? 1 : 0;
    this._ik = lerp(this._ik ?? 0, ik, 1 - Math.exp(-12 * dt));
    this._aim = lerp(this._aim ?? 0, p.aim, 1 - Math.exp(-14 * dt));
    const a = this._aim;
    node.position.set(lerp(rc.carry.pos[0], rc.aim.pos[0], a), lerp(rc.carry.pos[1], rc.aim.pos[1], a), lerp(rc.carry.pos[2], rc.aim.pos[2], a));
    node.rotation.set(lerp(rc.carry.rot[0], rc.aim.rot[0], a), lerp(rc.carry.rot[1], rc.aim.rot[1], a), 0);
    if (this._ik < 0.02) { node.visible = true; return; }
    node.updateMatrix();
    const shR = this.j[J.AR].position, shL = this.j[J.AL].position;
    const tR = _b.copy(rc.gripR).applyMatrix4(node.matrix).clone();
    const tL = _a.copy(rc.gripL).applyMatrix4(node.matrix).clone();
    const ikR = { ...this._solveArm(shR, tR, -1) }, ikL = { ...this._solveArm(shL, tL, 1) };
    const w = this._ik;
    for (const [side, r, aj, ej] of [[-1, ikR, AR, ER], [1, ikL, AL, EL]]) {
      if (!r) continue;
      const i = aj * 3, ei = ej * 3;
      this.cur[i] = lerp(this.cur[i], r.x, w); this.cur[i + 1] = lerp(this.cur[i + 1], r.y, w); this.cur[i + 2] = lerp(this.cur[i + 2], r.z, w);
      this.cur[ei] = lerp(this.cur[ei], r.e, w);
      this.vel[i] = this.vel[i + 1] = this.vel[i + 2] = this.vel[ei] = 0;
    }
  }

  /** two-bone IK in chest space; returns euler for shoulder + elbow flexion */
  _solveArm(sh, target, side, pole) {
    const A = this.dims.upper, B = this.dims.fore + this.dims.hand * 0.35;
    const d = _f.copy(target).sub(sh); let dist = d.length();
    dist = clamp(dist, Math.abs(A - B) + 0.01, A + B - 0.005);
    d.normalize();
    const cosB = clamp((A * A + dist * dist - B * B) / (2 * A * dist), -1, 1), beta = Math.acos(cosB);
    if (pole) _perp.copy(pole); else _perp.set(side * 0.55, -1, -0.35);
    _perp.normalize();
    _perp.addScaledVector(d, -_perp.dot(d)).normalize();
    _E.copy(sh).addScaledVector(d, A * cosB).addScaledVector(_perp, A * Math.sin(beta));
    _u.copy(_E).sub(sh).normalize();
    const T = _n.copy(sh).addScaledVector(d, dist);
    const fdir = _Z.copy(T).sub(_E).normalize();
    const eAng = Math.acos(clamp(_u.dot(fdir), -1, 1));
    const nrm = _X.crossVectors(_u, fdir);
    if (nrm.lengthSq() < 1e-8) nrm.set(1, 0, 0);
    nrm.normalize();
    _X.copy(nrm).negate();
    _Y.copy(_u).negate();
    _Z.crossVectors(_X, _Y);
    _mat.makeBasis(_X, _Y, _Z);
    _q.setFromRotationMatrix(_mat);
    _e.setFromQuaternion(_q, 'XYZ');
    const e = eAng;
    const o = this._ikr; o.x = _e.x; o.y = _e.y; o.z = _e.z; o.e = -e;
    return o;
  }

  dispose() {
    this.group.removeFromParent();
    for (const c of this._clones.values()) c.dispose();
    this._clones.clear();
    this.hooks?.dispose?.(this);
  }
}
