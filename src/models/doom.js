// DOCTOR DOOM and the DOOMBOT: green hooded cloak and tunic over grey armour plates, an iron mask with eye slits, glowing gauntlets,
// and a hex-patterned force shield (model.fx.shield 0..1, model.fx.hit pulses). Built on the shared humanoid rig, then baked into a few
// SkinnedMeshes (the cloak and the shield stay separate: they deform / animate every frame).
import * as THREE from 'three';
import { buildRig, makeDims, ProcModel, J } from './rig.js';
import {
  G, std, metal, glow, glowInstance, phys, withRim, sphereGeo, boxGeo, cylGeo, coneGeo, mergeParts, seg, armorMaps, fabricNormal, matteFabricNormal, drawTex, rng,
} from './common.js';
import { P, addHook, buildBody, finish } from './characters.js';
import { addCloth } from './heroes2.js';
import { bakeSkinned } from './skinbake.js';
import { registerModel } from './index.js';

const V3 = THREE.Vector3, V2 = THREE.Vector2;
const clamp = THREE.MathUtils.clamp;

const cloth = (color, o = {}) => withRim(phys(color, { roughness: 0.7, normalMap: fabricNormal(6, 0.55, 'doomfab'), normalScale: new V2(0.8, 0.8), sheen: 0.35, sheenRoughness: 0.7, sheenColor: new THREE.Color(color).multiplyScalar(1.8), ...o }), new THREE.Color(color).multiplyScalar(2).getHex(), 0.08);

/** hex grid for the force shield (lines on transparent) */
function hexTexture() {
  return drawTex('doomShield', 256, 256, (ctx, W) => {
    ctx.clearRect(0, 0, W, W);
    ctx.strokeStyle = 'rgba(190,255,215,0.95)'; ctx.lineWidth = 3;
    const R = 24, h = Math.sqrt(3) * R;
    for (let row = -1; row < W / h + 1; row++) for (let col = -1; col < W / (R * 1.5) + 1; col++) {
      const cx = col * R * 1.5, cy = row * h + (col & 1 ? h / 2 : 0);
      ctx.beginPath();
      for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; const x = cx + Math.cos(a) * R * 0.93, y = cy + Math.sin(a) * R * 0.93; if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
      ctx.closePath(); ctx.stroke();
    }
    const g = ctx.createRadialGradient(W / 2, W / 2, 0, W / 2, W / 2, W * 0.7); g.addColorStop(0, 'rgba(120,255,170,0.10)'); g.addColorStop(1, 'rgba(120,255,170,0.0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, W);
  }, { repeat: [3, 2] });
}

export function buildDoom() {
  const dims = makeDims(1.07, { headR: 0.112, shW: 0.215 });
  const rig = buildRig(dims, 1.05);
  const model = new ProcModel('doom', rig, { prof: { stance: 'ready', cadence: 0.9, stride: 1.0, armSwing: 0.7, lean: 0.7, flyStyle: 'iron', hover: 'iron', flipDodge: false, tempo: 0.95 } });
  const k = dims.k;
  const am = armorMaps(3);
  const plate = phys(0xffffff, { map: am.map, normalMap: am.normal, normalScale: new V2(0.9, 0.9), roughnessMap: am.rough, color: 0xc4cad4, metalness: 0.4, roughness: 0.42, clearcoat: 0.2, clearcoatRoughness: 0.45 });
  const iron = phys(0x8c949f, { metalness: 0.45, roughness: 0.34, normalMap: am.normal, normalScale: new V2(0.5, 0.5), clearcoat: 0.3 });
  const tunic = cloth(0x2f7d40, { roughness: 0.62 });
  const cloak = cloth(0x1d5a2c, { roughness: 0.72, side: THREE.DoubleSide });
  const dark = cloth(0x123a1d);
  const trim = metal(0xb0b6c0, { roughness: 0.3, metalness: 0.45 });
  const eyeGlow = glowInstance(0x7dffa0, 2.4, { opacity: 0.9 });
  const palm = glowInstance(0x66ff99, 2.2, { opacity: 0.35 });
  const core = glowInstance(0xc8ffd8, 2.8, { opacity: 0.0 });
  const info = buildBody(model, {
    mats: { default: plate, chest: plate, abdomen: tunic, pelvis: tunic, neck: iron, head: iron, shoulder: plate, upperArm: tunic, foreArm: plate, hand: iron, thigh: tunic, shin: plate, foot: iron },
    torso: { sx: 1.34, sz: 0.86, chestR: 1.12, waistR: 0.92 },
    head: { R: 0.112, sx: 0.94, sy: 1.1, sz: 1.02 },
    arm: { u0: 0.056, u1: 0.047, f0: 0.05, f1: 0.04, ub: 0.1, fb: 0.1, shoulder: 1.3 },
    leg: { t0: 0.09, t1: 0.062, s0: 0.062, s1: 0.045, tb: 0.06, sb: 0.12 },
    foot: [0.06, 0.052, 0.16], hand: [0.046, 0.056, 0.052], pelvis: [0.4, 0.22, 0.28], armM: 1.05, neckR: 0.052,
  });
  const hj = model.j[J.HD], cj = model.j[J.CH], H = info.headInfo, hr = H.R, sx = H.sx, sy = H.sy, sz = H.sz;
  // ---- iron mask: brow ridge, nose, eye slits (dark recess + green glow), mouth grille, cheek rivets
  const slitDark = std(0x05080a, { roughness: 0.9 });
  P(model, hj, boxGeo(hr * 1.5, hr * 0.12, hr * 0.28), iron, { pos: [0, H.y0 + hr * 0.2, hr * sz * 0.84], rot: [0.12, 0, 0] });
  P(model, hj, coneGeo(hr * 0.12, hr * 0.62, 4), iron, { pos: [0, H.y0 - hr * 0.12, hr * sz * 0.98], rot: [Math.PI / 2 - 0.18, Math.PI / 4, 0], scale: [0.8, 1, 1.2] });
  for (const s of [1, -1]) {
    P(model, hj, boxGeo(hr * 0.5, hr * 0.085, hr * 0.1), slitDark, { pos: [s * hr * 0.36, H.y0 + hr * 0.08, hr * sz * 0.93], rot: [0.05, -s * 0.18, -s * 0.12], cast: false });
    P(model, hj, boxGeo(hr * 0.44, hr * 0.045, hr * 0.06), eyeGlow, { pos: [s * hr * 0.36, H.y0 + hr * 0.075, hr * sz * 0.975], rot: [0.05, -s * 0.18, -s * 0.12], cast: false });
    for (const [dx, dy] of [[0.82, -0.18], [0.74, -0.42]]) P(model, hj, sphereGeo(1, 6, 5), trim, { pos: [s * hr * dx * sx, H.y0 + hr * dy, hr * sz * 0.64], scale: [hr * 0.04, hr * 0.04, hr * 0.03] });
    P(model, hj, boxGeo(hr * 0.1, hr * 0.5, hr * 0.12), iron, { pos: [s * hr * 0.64 * sx, H.y0 - hr * 0.42, hr * sz * 0.78], rot: [0.08, -s * 0.5, s * 0.1] });   // cheek plates
  }
  const grill = []; for (let i = 0; i < 4; i++) grill.push({ geo: boxGeo(hr * 0.48, hr * 0.028, hr * 0.05), pos: [0, H.y0 - hr * (0.52 + i * 0.1), hr * sz * 0.9] });
  P(model, hj, mergeParts('doomgrill' + hr, grill), slitDark, { cast: false });
  P(model, hj, boxGeo(hr * 0.34, hr * 0.5, hr * 0.1), iron, { pos: [0, H.y0 - hr * 0.3, hr * sz * 0.9], rot: [-0.05, 0, 0] });   // central faceplate ridge
  // ---- hood (open at the front) + deep cowl over the shoulders
  P(model, hj, G('doomhood', () => new THREE.SphereGeometry(1, seg(22, 10), seg(14, 8), Math.PI / 2 + 1.0, Math.PI * 2 - 2.0, 0, Math.PI * 0.8)), cloak, { pos: [0, H.y0 + hr * 0.06, -hr * 0.2], scale: [hr * 1.18, hr * 1.26, hr * 1.28] });
  P(model, hj, coneGeo(hr * 0.5, hr * 0.7, 8), cloak, { pos: [0, H.y0 + hr * 0.42, -hr * 0.78], rot: [-0.95, 0, 0] });                    // hood peak sagging backwards
  P(model, cj, G('doomcowl', () => new THREE.CylinderGeometry(0.13, 0.21, 0.15, seg(18, 10), 1, true)), cloak, { pos: [0, 0.36 * k, -0.01 * k], scale: [1.05 * k, k, 0.9 * k], cast: false });
  // ---- armour: gorget, chest plate rivets, pauldrons, belt, tunic skirt (tabard)
  const cr = info.chestRad(0.2 * k);
  P(model, cj, cylGeo(0.075 * k, 0.1 * k, 0.05 * k, seg(14, 8)), trim, { pos: [0, 0.35 * k, 0.01 * k], scale: [1.35, 1, 1] });
  P(model, cj, boxGeo(0.2 * k, 0.17 * k, 0.03 * k), iron, { pos: [0, 0.21 * k, cr.rz * 0.98], rot: [-0.05, 0, 0], cast: false });
  P(model, cj, sphereGeo(1, 12, 8), glow(0x7dffa0, 2.2), { pos: [0, 0.21 * k, cr.rz * 1.03], scale: [0.032 * k, 0.032 * k, 0.014 * k], cast: false });
  for (const s of [1, -1]) {
    P(model, model.j[s > 0 ? J.AL : J.AR], sphereGeo(1, seg(14, 8), 8), plate, { pos: [s * 0.012 * k, 0.0, 0], scale: [0.11 * k, 0.07 * k, 0.1 * k] });
    P(model, model.j[s > 0 ? J.AL : J.AR], boxGeo(0.12 * k, 0.014 * k, 0.15 * k), trim, { pos: [s * 0.04 * k, 0.03 * k, 0], rot: [0, 0, -s * 0.35] });
    // gauntlet fins + glowing palm core
    P(model, model.j[s > 0 ? J.EL : J.ER], cylGeo(0.062 * k, 0.05 * k, dims.fore * 0.62, seg(14, 8)), iron, { pos: [0, -dims.fore * 0.62, 0] });
    for (const a of [-1, 1]) P(model, model.j[s > 0 ? J.EL : J.ER], boxGeo(0.012 * k, 0.12 * k, 0.05 * k), trim, { pos: [a * 0.05 * k, -dims.fore * 0.68, -0.015 * k], rot: [0, 0, a * 0.25] });
    const pc = new THREE.Mesh(sphereGeo(1, 12, 8), palm); pc.position.set(0, -dims.hand * 0.5, 0.02 * k); pc.scale.setScalar(0.034 * k); pc.userData.noBake = true; pc.renderOrder = 3;
    model.j[s > 0 ? J.WL : J.WR].add(pc);
    const pc2 = new THREE.Mesh(sphereGeo(1, 12, 8), core); pc2.position.copy(pc.position); pc2.scale.setScalar(0.02 * k); pc2.userData.noBake = true; pc2.renderOrder = 4;
    model.j[s > 0 ? J.WL : J.WR].add(pc2);
    model.parts.push(pc, pc2); pc.userData.mat = palm; pc2.userData.mat = core;
    P(model, model.j[s > 0 ? J.KL : J.KR], cylGeo(0.075 * k, 0.06 * k, 0.05 * k, seg(12, 8)), trim, { pos: [0, -dims.shin * 0.05, 0.01 * k] });   // knee guards
  }
  P(model, model.j[J.SP], cylGeo(0.15 * k, 0.158 * k, 0.07 * k, seg(18, 10)), dark, { pos: [0, 0.05 * k, 0], scale: [1.3, 1, 0.88] });
  P(model, model.j[J.SP], boxGeo(0.06 * k, 0.06 * k, 0.03), trim, { pos: [0, 0.05 * k, 0.135 * k] });
  P(model, model.j[J.H], G('doomskirt' + k, () => new THREE.CylinderGeometry(0.16 * k, 0.21 * k, 0.34 * k, seg(20, 10), 1, true)), tunic, { pos: [0, -0.14 * k, 0], scale: [1.15, 1, 0.9], cast: false });
  // ---- long cloak with sculpted folds (lagged-chain cloth), never baked
  const cape = addCloth(model, cj, { R: 12, C: 14, len: 1.32 * k, w0: 0.34 * k, w1: 0.86 * k, anchor: new V3(0, 0.36 * k, -0.14 * k), mat: cloak, resp: 1, base: 0.1, billow: 0.07, folds: 0.03, foldN: 9, ph: Math.random() * 6, k });
  cape.userData.noBake = true;
  // ---- force shield: hex bubble around the whole body; strength / hit pulse are written by the boss through model.fx
  model.fx = { shield: 0, hit: 0, charge: 0 };
  const hexT = hexTexture();
  const shMat = new THREE.MeshBasicMaterial({ map: hexT, color: new THREE.Color(0x8affb8).multiplyScalar(1.5), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const shell = new THREE.Mesh(sphereGeo(1, 28, 20), shMat);
  shell.scale.set(1.6 * k, 1.45 * k, 1.6 * k); shell.position.set(0, rig.height * 0.5, 0); shell.renderOrder = 5; shell.frustumCulled = false; shell.visible = false;
  model.group.add(shell);
  addHook(model, (c, m) => {
    const f = m.fx;
    f.hit = Math.max(0, f.hit - c.dt * 3.2);
    const a = clamp(f.shield, 0, 1);
    shell.visible = a > 0.02 || f.hit > 0.02;
    if (shell.visible) {
      shMat.opacity = a * (0.22 + 0.06 * Math.sin(c.tm * 4)) + f.hit * 0.55;
      hexT.offset.x = c.tm * 0.02; hexT.offset.y = Math.sin(c.tm * 0.6) * 0.04;
      shell.scale.set(1.6 * k * (1 + f.hit * 0.05), 1.45 * k * (1 + f.hit * 0.05), 1.6 * k * (1 + f.hit * 0.05));
    }
    const cg = clamp(f.charge, 0, 1);
    palm.opacity = 0.3 + cg * 0.7; core.opacity = cg * 0.95;
    const pl = 1 + Math.sin(c.tm * 12) * 0.15 * cg;
    for (const s of [J.WL, J.WR]) { const ch = m.j[s].children; for (const o of ch) if (o.userData.noBake && o.material === palm) o.scale.setScalar(0.034 * k * (1 + cg * 1.6) * pl); else if (o.userData.noBake && o.material === core) o.scale.setScalar(0.02 * k * (1 + cg * 2) * pl); }
    eyeGlow.opacity = 0.7 + 0.25 * Math.sin(c.tm * 2.2) + cg * 0.3;
  }, () => { shMat.dispose(); eyeGlow.dispose(); palm.dispose(); core.dispose(); });
  model.muzzleL = model.handL; model.muzzleR = model.handR;
  bakeSkinned(model);
  return finish(model);
}

/** DOOMBOT: a mass-produced iron-masked automaton: grey plates, green glowing slits, no cloak. */
export function buildDoombot() {
  const dims = makeDims(0.98, { headR: 0.108, shW: 0.2 });
  const rig = buildRig(dims, 1.05);
  const model = new ProcModel('doombot', rig, { prof: { stance: 'thug', cadence: 0.9, stride: 0.95, armSwing: 0.6, lean: 0.8, flipDodge: false, tempo: 0.95 } });
  const k = dims.k;
  const am = armorMaps(5);
  const plate = phys(0xffffff, { map: am.map, normalMap: am.normal, normalScale: new V2(0.9, 0.9), roughnessMap: am.rough, color: 0xaab2bc, metalness: 0.4, roughness: 0.45 });
  const green = phys(0x2a6a38, { metalness: 0.5, roughness: 0.5, normalMap: am.normal, normalScale: new V2(0.5, 0.5) });
  const dark = metal(0x4a525c, { roughness: 0.5, metalness: 0.35 });
  const eye = glow(0x7dffa0, 2.6);
  const info = buildBody(model, {
    mats: { default: plate, chest: plate, abdomen: green, pelvis: dark, neck: dark, head: plate, shoulder: green, upperArm: dark, foreArm: plate, hand: dark, thigh: dark, shin: plate, foot: dark },
    torso: { sx: 1.26, sz: 0.84, chestR: 1.05, waistR: 0.9 },
    head: { R: 0.108, sx: 0.94, sy: 1.1, sz: 1.02 },
    arm: { u0: 0.05, u1: 0.043, f0: 0.046, f1: 0.038, ub: 0.08, fb: 0.1 },
    leg: { t0: 0.082, t1: 0.058, s0: 0.058, s1: 0.042, tb: 0.05, sb: 0.1 },
    foot: [0.058, 0.05, 0.15], hand: [0.042, 0.054, 0.05], pelvis: [0.38, 0.2, 0.26],
  });
  const hj = model.j[J.HD], cj = model.j[J.CH], H = info.headInfo, hr = H.R, sz = H.sz;
  const slit = std(0x05080a, { roughness: 0.9 });
  P(model, hj, boxGeo(hr * 1.4, hr * 0.1, hr * 0.24), plate, { pos: [0, H.y0 + hr * 0.2, hr * sz * 0.84], rot: [0.12, 0, 0] });
  for (const s of [1, -1]) {
    P(model, hj, boxGeo(hr * 0.46, hr * 0.08, hr * 0.08), slit, { pos: [s * hr * 0.34, H.y0 + hr * 0.07, hr * sz * 0.93], rot: [0.05, -s * 0.18, -s * 0.1], cast: false });
    P(model, hj, boxGeo(hr * 0.4, hr * 0.04, hr * 0.05), eye, { pos: [s * hr * 0.34, H.y0 + hr * 0.065, hr * sz * 0.975], rot: [0.05, -s * 0.18, -s * 0.1], cast: false });
    P(model, model.j[s > 0 ? J.EL : J.ER], cylGeo(0.055 * k, 0.045 * k, dims.fore * 0.5, 10), plate, { pos: [0, -dims.fore * 0.66, 0] });
  }
  const grill = []; for (let i = 0; i < 3; i++) grill.push({ geo: boxGeo(hr * 0.4, hr * 0.03, hr * 0.05), pos: [0, H.y0 - hr * (0.5 + i * 0.1), hr * sz * 0.9] });
  P(model, hj, mergeParts('dbgrill' + hr, grill), slit, { cast: false });
  const cr = info.chestRad(0.2 * k);
  P(model, cj, sphereGeo(1, 10, 8), eye, { pos: [0, 0.22 * k, cr.rz * 1.0], scale: [0.03 * k, 0.03 * k, 0.014 * k], cast: false });
  P(model, cj, G('dbcowl', () => new THREE.CylinderGeometry(0.13, 0.2, 0.12, 14, 1, true)), green, { pos: [0, 0.36 * k, 0], scale: [1.25 * k, k, 0.95 * k], cast: false });
  bakeSkinned(model);
  return finish(model);
}

registerModel('doom', buildDoom);
registerModel('doombot', buildDoombot);
