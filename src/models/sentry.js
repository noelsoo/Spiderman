// THE SENTRY (Robert Reynolds) and his dark side THE VOID: one rig, two forms swapped with setVariant('sentry' | 'void').
//   Sentry: tall, powerful build, dark navy suit, gold sunburst-and-chevron chest motif, gold belt / gauntlets / boots, blue cape,
//           blond hair, glowing golden aura.
//   Void:   same body as a black-purple shadow being: ashen skin, black hair, burning red eyes, shadow tendrils, a dark aura
//           that swallows the light, gold trim turned to dull violet metal with red veins.
// model.fx = { power: 0..1 } is written by the hero (aura strength); model.form is 'sentry' | 'void'.
import * as THREE from 'three';
import { buildRig, makeDims, ProcModel, J } from './rig.js';
import {
  G, std, metal, glow, glowInstance, phys, withRim, sphereGeo, boxGeo, cylGeo, coneGeo, mergeParts, seg, Tendril, symMat,
  fabricNormal, matteFabricNormal, drawTex, rng,
} from './common.js';
import { P, addHook, buildBody, skullHead, patch, addEars, finish, curvedPlane } from './characters.js';
import { tab, hairMaterial, hairCardsGeo, hairCardMaterial, faceMaterial } from './face.js';
import { addCloth } from './heroes2.js';

const V3 = THREE.Vector3, V2 = THREE.Vector2;
const clamp = THREE.MathUtils.clamp;

const GOLD = 0xf2c14e;

/** sunburst + chevron chest emblem (no letters): twelve rays around a gold disc with a bold downward chevron on it */
function emblemTex(void_) {
  return drawTex(void_ ? 'sentryEmblemVoid' : 'sentryEmblem', 256, 256, (ctx, W) => {
    ctx.clearRect(0, 0, W, W);
    const c = W / 2, base = void_ ? ['#6a1a8a', '#c0102a', '#2a0a3a'] : ['#fff2b0', '#f2c14e', '#a8741c'];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2, long = i % 2 === 0, R = W * (long ? 0.49 : 0.36), w = long ? 0.11 : 0.09;
      const g = ctx.createLinearGradient(c, c, c + Math.cos(a) * R, c + Math.sin(a) * R);
      g.addColorStop(0, base[0]); g.addColorStop(1, base[1]);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(c + Math.cos(a - w) * W * 0.2, c + Math.sin(a - w) * W * 0.2); ctx.lineTo(c + Math.cos(a) * R, c + Math.sin(a) * R); ctx.lineTo(c + Math.cos(a + w) * W * 0.2, c + Math.sin(a + w) * W * 0.2); ctx.closePath(); ctx.fill();
    }
    const d = ctx.createRadialGradient(c - 10, c - 12, 4, c, c, W * 0.24);
    d.addColorStop(0, base[0]); d.addColorStop(0.6, base[1]); d.addColorStop(1, base[2]);
    ctx.fillStyle = d; ctx.beginPath(); ctx.arc(c, c, W * 0.22, 0, 6.3); ctx.fill();
    // chevron cut into the disc (dark), with a gold inner edge
    ctx.fillStyle = void_ ? '#05020a' : '#0c1634';
    ctx.beginPath(); ctx.moveTo(c - W * 0.16, c - W * 0.1); ctx.lineTo(c, c + W * 0.08); ctx.lineTo(c + W * 0.16, c - W * 0.1); ctx.lineTo(c + W * 0.16, c - W * 0.02); ctx.lineTo(c, c + W * 0.17); ctx.lineTo(c - W * 0.16, c - W * 0.02); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = base[0]; ctx.lineWidth = 3; ctx.stroke();
  }, { clamp: true });
}

function suitTex(void_) {
  return drawTex(void_ ? 'sentrySuitVoid' : 'sentrySuit', 256, 256, (ctx, W, H) => {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    if (void_) { g.addColorStop(0, '#120a1e'); g.addColorStop(1, '#07030c'); } else { g.addColorStop(0, '#1a2a62'); g.addColorStop(1, '#0c1534'); }
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const r = rng(void_ ? 4 : 2);
    for (let i = 0; i < 900; i++) { ctx.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.12)' : (void_ ? 'rgba(160,60,200,0.05)' : 'rgba(120,150,255,0.05)'); ctx.fillRect(r() * W, r() * H, 2 + r() * 4, 2 + r() * 4); }
    // panel seams
    ctx.strokeStyle = void_ ? 'rgba(220,30,60,0.55)' : 'rgba(242,193,78,0.5)'; ctx.lineWidth = 2;
    for (const x of [0.25, 0.5, 0.75]) { ctx.beginPath(); ctx.moveTo(W * x, 0); ctx.lineTo(W * x, H); ctx.stroke(); }
  });
}

function blueCape() {
  return drawTex('sentryCape', 256, 256, (ctx, W, H) => {
    const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#0e1c4c'); g.addColorStop(0.5, '#1a3280'); g.addColorStop(1, '#2a4cb0');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 10; i++) { const x = (i + 0.5) / 10 * W, f = ctx.createLinearGradient(x - 12, 0, x + 12, 0); f.addColorStop(0, 'rgba(0,0,0,0)'); f.addColorStop(0.5, i & 1 ? 'rgba(0,0,10,0.25)' : 'rgba(140,170,255,0.14)'); f.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = f; ctx.fillRect(x - 12, 0, 24, H); }
    ctx.fillStyle = 'rgba(242,193,78,0.9)'; ctx.fillRect(0, H - 14, W, 6); ctx.fillStyle = 'rgba(10,20,60,0.6)'; ctx.fillRect(0, H - 8, W, 8);
  });
}

export function buildSentry() {
  const dims = makeDims(1.04, { headR: 0.11, shW: 0.225 });
  const rig = buildRig(dims, 1.05);
  const model = new ProcModel('sentry', rig, { prof: { stance: 'ready', cadence: 0.96, stride: 1.08, armSwing: 1.0, lean: 1.0, shoot: 'palm', aimStyle: 'gun', flyStyle: 'super', hover: 'thor', flipDodge: true, landStyle: 'hero' } });
  const k = dims.k;
  const matte = () => ({ normalMap: matteFabricNormal('sentrymatte', 3, 0.35), normalScale: new V2(0.45, 0.45) });
  const fab = () => ({ normalMap: fabricNormal(6, 0.5, 'sentryfab'), normalScale: new V2(0.6, 0.6) });
  const mk = (map, color, o = {}) => phys(color, { map, roughness: 0.55, ...matte(), sheen: 0.3, sheenRoughness: 0.6, ...o });
  // ---- Sentry (S) and Void (V) materials: per-form sets, assigned to slots through the model variants
  const sSuit = withRim(mk(suitTex(false), 0xffffff, { sheenColor: new THREE.Color(0x6a88ff) }), 0xffd780, 0.12);
  const vSuit = withRim(mk(suitTex(true), 0xffffff, { sheenColor: new THREE.Color(0x8a2ad0), roughness: 0.42, emissive: 0x14041e, emissiveIntensity: 1 }), 0xb02aff, 0.45);
  const sDark = withRim(phys(0x0a1230, { roughness: 0.5, ...matte() }), 0xffd780, 0.08);
  const vDark = withRim(phys(0x05020a, { roughness: 0.4, emissive: 0x0c0214, emissiveIntensity: 1 }), 0x8a1aff, 0.4);
  const sGold = metal(GOLD, { roughness: 0.28, emissive: 0x4a3008, emissiveIntensity: 0.7 });
  const vGold = metal(0x1c0c28, { roughness: 0.32, emissive: 0x3a0610, emissiveIntensity: 0.8 });
  const sSkin = std(0xe9bd98, { roughness: 0.6 });
  const vSkin = std(0x4a3d58, { roughness: 0.55, emissive: 0x120818, emissiveIntensity: 1 });
  const sCape = phys(0xffffff, { map: blueCape(), roughness: 0.6, sheen: 0.25, sheenColor: new THREE.Color(0x4a6aff), color: 0xb8c4ff, side: THREE.DoubleSide, normalMap: fabricNormal(8, 0.5, 'sentrycape'), normalScale: new V2(0.5, 0.5) });
  const vCape = phys(0x07030c, { roughness: 0.55, sheen: 0.8, sheenColor: new THREE.Color(0xc0102a), side: THREE.DoubleSide, normalMap: fabricNormal(8, 0.5, 'sentrycape'), normalScale: new V2(0.5, 0.5), emissive: 0x3a0612, emissiveIntensity: 1 });
  const sHair = hairMaterial('#e0b84e', { hi: '#fbe38a', seed: 23, sheen: 0xfff0b0, rough: 0.42 });
  const vHair = hairMaterial('#0a0610', { hi: '#3a1850', seed: 23, sheen: 0x8a2ad0, rough: 0.5 });
  const sCard = hairCardMaterial('#e0b84e', '#fbe38a', { seed: 23 }), vCard = hairCardMaterial('#0a0610', '#3a1850', { seed: 23 });
  const SK = { brow: 0.06, jawBone: 0.075, chin: 0.1, chinW: 0.3, taper: 0.15, cheek: 0.05, nose: 0.19, socket: 0.05 };
  const sHead = skullHead('sentry', SK, { skin: '#e9bd98', iris: '#5aa8e8', brow: '#a8802c', lip: '#b0605a', mood: 'stern', browW: 0.05, seed: 71, eyeSize: 1.3 });
  const vFace = faceMaterial({ skin: '#4a3d58', shade: '#241a30', iris: '#ff2a18', brow: '#0a0610', lip: '#2a1830', mood: 'stern', browW: 0.055, seed: 71, eyeSize: 1.3, pupil: '#ff3a20', white: '#7a2030', bag: 0.35 });
  model.variants = {
    sentry: { chest: sSuit, abdomen: sSuit, pelvis: sDark, neck: sSkin, head: sHead.mat, shoulder: sSuit, upperArm: sSuit, foreArm: sSuit, hand: sDark, thigh: sSuit, shin: sSuit, foot: sGold, gold: sGold, cape: sCape, hair: sHair, card: sCard, dark: sDark },
    void: { chest: vSuit, abdomen: vSuit, pelvis: vDark, neck: vSkin, head: vFace, shoulder: vSuit, upperArm: vSuit, foreArm: vSuit, hand: vDark, thigh: vSuit, shin: vSuit, foot: vGold, gold: vGold, cape: vCape, hair: vHair, card: vCard, dark: vDark },
  };
  const S0 = model.variants.sentry;
  const info = buildBody(model, {
    headGeo: sHead.headGeo, skull: sHead.skull,
    mats: S0,
    torso: { sx: 1.5, sz: 0.9, chestR: 1.2, waistR: 0.92 },
    head: { R: 0.11, sx: 0.92, sy: 1.08, sz: 1.0 },
    arm: { u0: 0.062, u1: 0.05, f0: 0.05, f1: 0.04, ub: 0.15, fb: 0.15 },
    leg: { t0: 0.098, t1: 0.066, s0: 0.066, s1: 0.045, tb: 0.1, sb: 0.1 },
    foot: [0.06, 0.052, 0.155], hand: [0.048, 0.058, 0.054], pelvis: [0.4, 0.2, 0.28], armM: 1.1, neckR: 0.058,
  });
  const hj = model.j[J.HD], cj = model.j[J.CH], H = info.headInfo, hr = H.R;
  // ---- chest emblem (curved decal) in both forms
  const cr = info.chestRad(0.2 * k);
  const emS = phys(0xffffff, { map: emblemTex(false), transparent: true, alphaTest: 0.2, roughness: 0.3, metalness: 0.3, emissive: 0x6a4a10, emissiveMap: emblemTex(false), emissiveIntensity: 0.6, side: THREE.DoubleSide });
  const emV = phys(0xffffff, { map: emblemTex(true), transparent: true, alphaTest: 0.2, roughness: 0.4, metalness: 0.2, emissive: 0x802030, emissiveMap: emblemTex(true), emissiveIntensity: 0.9, side: THREE.DoubleSide });
  model.variants.sentry.emblem = emS; model.variants.void.emblem = emV;
  P(model, cj, curvedPlane(0.38 * k, 0.38 * k, cr.rx, cr.rz, 0.004), emS, { pos: [0, 0.2 * k, 0], cast: false, slot: 'emblem' });
  // ---- belt with a sun-disc buckle, shoulder rounds, collar
  P(model, model.j[J.SP], cylGeo(0.15 * k, 0.156 * k, 0.06 * k, seg(18, 10)), sGold, { pos: [0, 0.055 * k, 0], scale: [1.35, 1, 0.86], slot: 'gold' });
  P(model, model.j[J.SP], cylGeo(0.05 * k, 0.05 * k, 0.025, seg(14, 8)), sGold, { pos: [0, 0.055 * k, 0.135 * k], rot: [Math.PI / 2, 0, 0], slot: 'gold' });
  for (const s of [1, -1]) {
    P(model, model.j[s > 0 ? J.AL : J.AR], sphereGeo(1, seg(14, 8), 8), sGold, { pos: [s * 0.01 * k, 0.0, 0], scale: [0.092 * k, 0.062 * k, 0.092 * k], slot: 'gold' });
  }
  P(model, cj, cylGeo(0.075 * k, 0.1 * k, 0.05 * k, seg(14, 8)), sGold, { pos: [0, 0.37 * k, -0.01 * k], scale: [1.4, 1, 1.0], slot: 'gold' });
  // gauntlets, boots
  for (const s of [1, -1]) {
    P(model, model.j[s > 0 ? J.EL : J.ER], cylGeo(0.058 * k, 0.047 * k, dims.fore * 0.5, seg(14, 8)), sGold, { pos: [0, -dims.fore * 0.72, 0], slot: 'gold' });
    P(model, model.j[s > 0 ? J.EL : J.ER], cylGeo(0.066 * k, 0.062 * k, 0.026 * k, seg(14, 8)), sGold, { pos: [0, -dims.fore * 0.44, 0], slot: 'gold' });
    P(model, model.j[s > 0 ? J.KL : J.KR], cylGeo(0.068 * k, 0.054 * k, dims.shin * 0.58, seg(14, 8)), sGold, { pos: [0, -dims.shin * 0.68, 0], slot: 'gold' });
    P(model, model.j[s > 0 ? J.KL : J.KR], cylGeo(0.075 * k, 0.072 * k, 0.024 * k, seg(14, 8)), sGold, { pos: [0, -dims.shin * 0.38, 0], slot: 'gold' });
  }
  // ---- hair: swept-back blond (Void: black) + cards
  const hairP = patch(model, H, 'sentryhair', { na: seg(42, 24), nb: 12, top: () => Math.PI / 2, bot: tab([[0, 0.66], [0.5, 0.6], [0.9, 0.38], [1.3, 0.14], [1.8, -0.1], [3.14, -0.3]]), thick: (a, l, t) => 0.045 + 0.02 * Math.sin(a * 7 + t * 3) * t }, sHair, { cast: true });
  hairP.userData.slot = 'hair'; hairP.userData.mat = sHair;
  const cardP = P(model, hj, hairCardsGeo(H, 'sentry', { a0: 0.5, a1: 2.9, n: 14, len: 0.035, lenJit: 0.4, w: 0.024, thick: 0.05, lat0: 0.8, latMid: 0.55, layers: 2, flare: 0.006, seed: 23 }), sCard, { pos: [0, H.y0, 0], cast: false, slot: 'card' });
  addEars(model, H, sSkin);
  model.parts[model.parts.length - 1].userData.slot = 'neck';
  // ---- cape (blue; Void: black with red sheen)
  const cape = addCloth(model, cj, { R: 11, C: 12, len: 1.12 * k, w0: 0.3 * k, w1: 0.74 * k, anchor: new V3(0, 0.35 * k, -0.135 * k), mat: sCape, resp: 1, base: 0.1, billow: 0.06, folds: 0.025, foldN: 10, ph: Math.random() * 6, k });
  cape.userData.slot = 'cape';
  // ---- Void extras (only in the void variant): burning red eyes, shadow tendrils
  const eyeM = glow(0xff1a10, 3.4);
  for (const s of [1, -1]) {
    P(model, hj, sphereGeo(1, 10, 8), eyeM, { pos: [s * hr * 0.37, H.y0 + hr * 0.1, hr * H.sz * 0.88], scale: [hr * 0.2, hr * 0.085, hr * 0.07], rot: [0, -s * 0.3, s * 0.14], cast: false, only: 'void' });
    P(model, hj, sphereGeo(1, 10, 8), glowInstance(0xff2a18, 1.6, { opacity: 0.55 }), { pos: [s * hr * 0.37, H.y0 + hr * 0.1, hr * H.sz * 0.9], scale: [hr * 0.34, hr * 0.17, hr * 0.12], cast: false, only: 'void' });
  }
  const tendM = symMat({ id: 'void', color: 0x07030c, rim: 0xff1a30, rimK: 0.75, rough: 0.25 });
  const tends = [];
  const roots = [[0.16, 0.3, -0.14, 0.9, 0.55, -0.4], [-0.16, 0.3, -0.14, -0.9, 0.55, -0.4], [0.05, 0.34, -0.15, 0.2, 0.9, -0.5], [-0.05, 0.34, -0.15, -0.2, 0.9, -0.5],
    [0.22, 0.12, -0.12, 1.0, -0.1, -0.6], [-0.22, 0.12, -0.12, -1.0, -0.1, -0.6]];
  roots.forEach((r, i) => {
    const t = new Tendril({ segs: 14, radial: 6, r0: 0.05 * k, r1: 0.008, material: tendM, ref: new V3(0, 1, 0) });
    t.mesh.visible = false; cj.add(t.mesh); tends.push({ t, r, ph: i * 1.7 });
  });
  // ---- auras: golden glow (Sentry) / light-eating dark haze (Void), soft radial sprites behind the body
  const auraTex = G('sentryAuraTex', () => {
    const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d', { willReadFrequently: true });
    const g = x.createRadialGradient(64, 64, 4, 64, 64, 64); g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(0.45, 'rgba(255,255,255,0.4)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(c); return { userData: {}, dispose() {}, tex: t };
  }).tex;
  const aura = new THREE.Sprite(new THREE.SpriteMaterial({ map: auraTex, color: new THREE.Color(0xffc850).multiplyScalar(1.4), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  aura.scale.set(2.3 * k, 3.1 * k, 1); aura.position.set(0, rig.height * 0.5, -0.1); aura.renderOrder = 2;
  model.group.add(aura);
  const voidAura = new THREE.Sprite(new THREE.SpriteMaterial({ map: auraTex, color: 0x08020e, transparent: true, opacity: 0, depthWrite: false }));
  voidAura.scale.set(2.5 * k, 3.3 * k, 1); voidAura.position.copy(aura.position); voidAura.renderOrder = 2;
  model.group.add(voidAura);
  model.fx = { power: 0 };
  model.form = 'sentry';
  model.setForm = (f) => { model.form = f; model.setVariant(f); };
  model.onVariant = (name) => {
    model.form = name;
    for (const x of tends) x.t.mesh.visible = name === 'void';
    aura.visible = name === 'sentry'; voidAura.visible = name === 'void';
  };
  const tmpD = new V3();
  addHook(model, (c, m) => {
    const pw = clamp(m.fx.power, 0, 1);
    if (m.form === 'sentry') {
      const pulse = 1 + Math.sin(c.tm * 3.1) * 0.05;
      aura.material.opacity = (0.28 + pw * 0.5) * pulse; const sc = 1 + pw * 0.3;
      aura.scale.set(2.3 * k * sc, 3.1 * k * sc, 1);
    } else {
      voidAura.material.opacity = 0.55 + pw * 0.3 + Math.sin(c.tm * 2.3) * 0.05;
      const sc = 1 + pw * 0.25 + Math.sin(c.tm * 1.7) * 0.03;
      voidAura.scale.set(2.5 * k * sc, 3.3 * k * sc, 1);
      const rage = c.st === 'smash' || c.st === 'cast' || c.st.startsWith('punch') ? 1 : 0.4 + pw * 0.6;
      for (const { t, r, ph } of tends) {
        tmpD.set(r[3], r[4], r[5]).normalize();
        const len = (0.75 + pw * 0.45) * k;
        t.update((u, out) => {
          const w1 = Math.sin(c.tm * (2 + rage * 3) + ph + u * 5.5) * 0.18 * u * (0.6 + rage), w2 = Math.cos(c.tm * 1.6 + ph * 1.3 + u * 4) * 0.12 * u;
          out.set(r[0] * k + tmpD.x * len * u + w1, r[1] * k + tmpD.y * len * u * (1 - 0.6 * u) + w2, r[2] * k + tmpD.z * len * u);
        });
      }
    }
  }, () => { tends.forEach((x) => x.t.dispose()); aura.material.dispose(); voidAura.material.dispose(); });
  finish(model, 'sentry');
  model.onVariant('sentry');
  return model;
}
