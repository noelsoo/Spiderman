// Iron Man armour builder: angular, faceted plates (chamfered lofts + folded extruded plates), five suits from SUITS.
// Same CharacterModel contract and rig joint names as every other procedural character (see docs/ARCHITECTURE.md#models).
// Extra API on the returned model:
//   model.suitId, model.setAssembly(u) / model.assembly   plate-by-plate suit-up (u 0..1, onLock(seg, worldPos) callback)
//   model.setPower(p)        eye slits, reactor and palm discs power level 0..1
//   model.setCloak(a)        translucent cloak (0..1)
//   model.thrusters          [palmL, palmR, bootL, bootR] glow meshes (setThrusters(level) override)
//   model.shoulderCannon     muzzle Object3D (War Machine) and model.spinCannon(rate)
import * as THREE from 'three';
import { buildRig, makeDims, ProcModel, J } from './rig.js';
import { G, phys, std, withRim, glowInstance, angularArmorMaps, arcDiamondTexture, arcHexTexture, arcTexture, qk } from './common.js';
import { loft, plate, sideProfile, merge, frontZ } from './ironman_geo.js';
import { SUITS, isSuit, loadSuitId } from './ironman_suits.js';

const V3 = THREE.Vector3, V2 = THREE.Vector2;
const clamp = THREE.MathUtils.clamp;
const cg = (r, n) => G(`imcirc|${r}|${n}`, () => new THREE.CircleGeometry(r, n));
const pg = (w, h) => G(`implane|${w}|${h}`, () => new THREE.PlaneGeometry(w, h));
const sec = (y, rx, zf, zb = zf, c = 0.4, x0 = 0, z0 = 0) => ({ y, rx, zf, zb, c, x0, z0 });
const hash = (i) => { const x = Math.sin(i * 12.9898 + 4.1414) * 43758.5453; return x - Math.floor(x); };
const easeOutBack = (t) => { const c1 = 1.9, c3 = c1 + 1; return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2; };

// assembly segments: window start / spread (in suit-up progress units 0..1) and the joint whose position reports the lock
const SEGS = { feet: [0.0, 0.2], legs: [0.14, 0.2], torso: [0.34, 0.22], arms: [0.5, 0.2], head: [0.7, 0.14] };
const PART_DUR = 0.16;

export function buildIronManModel(opts = {}) {
  const suitId = isSuit(opts.suit) ? opts.suit : loadSuitId();
  const suit = SUITS[suitId], L = suit.look, ang = L.angular, k = L.k;
  const lm = L.limb, sm = L.shoulder, cmx = 1 + (L.chest - 1) * 0.55, cmz = 1 + (L.chest - 1) * 0.7, gm = L.leg, fm = L.fist;
  const dims = makeDims(k, { headR: 0.11 * k, shW: 0.2 * k * (1 + 0.35 * (sm - 1)), hipW: 0.1 * k * (1 + 0.25 * (gm - 1)) });
  const rig = buildRig(dims, 1.1);
  const model = new ProcModel('ironman', rig, { prof: { stance: 'relaxed', flyStyle: 'iron', hover: 'iron', flipDodge: false, cadence: 0.92, stride: 0.95, armSwing: 0.8, shoot: 'palm', lean: 1.0, landStyle: 'hero' } });
  model.suitId = suitId;
  const j = model.j;
  const disposers = [];
  const rec = [];            // armour parts for the assembly animation
  let nPart = 0;

  // ---------------------------------------------------------------- materials (shared via the cache, except the glow ones)
  const A = angularArmorMaps(ang ? 1 : 2);
  const nS = new V2(ang ? 0.55 : 0.4, ang ? 0.55 : 0.4);
  const paint = (color, o = {}) => withRim(phys(color, { map: A.map, normalMap: A.normal, normalScale: nS, roughnessMap: A.rough, roughness: 0.62, metalness: 0.62, clearcoat: 0.3, clearcoatRoughness: 0.25, ...o }), 0xb08a70, 0.03);
  const gunmetal = L.primary === 0x4d515a;
  const silver = L.primary === 0xc6ccd6;
  const prim = paint(L.primary, silver ? { metalness: 0.92, roughness: 0.5, clearcoat: 0.35 } : gunmetal ? { metalness: 0.9, roughness: 0.55, clearcoat: 0.2 } : {});
  const sec2 = paint(L.secondary, L.secondary === 0xe3aa3a || L.secondary === 0xd29a2e ? { metalness: 0.95, roughness: 0.5, clearcoat: 0.3 } : {});
  const trim = paint(L.trim, { metalness: 0.85, roughness: 0.7, clearcoat: 0.1 });
  const under = std(0x15161a, { roughness: 0.8, metalness: 0.2 });
  const powerMats = [];
  const glowMat = (color, k2 = 1.8, map = null) => {
    const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k2), map, toneMapped: false, transparent: !!map, side: THREE.DoubleSide });
    powerMats.push({ m, base: m.color.clone() });
    disposers.push(() => m.dispose());
    return m;
  };
  const eyeM = glowMat(L.eye, 3.2), palmM = glowMat(L.glow, 2.2, arcTexture()), bootM = glowMat(L.glow, 2.0, arcTexture());
  const reactorTex = L.reactor === 'diamond' ? arcDiamondTexture() : L.reactor === 'hex' ? arcHexTexture() : arcTexture();
  const reactorM = glowMat(0xffffff, 1.55, reactorTex);
  reactorM.color.setRGB(1.5, 1.75, 2.0); powerMats[powerMats.length - 1].base.copy(reactorM.color);

  // ---------------------------------------------------------------- part helpers
  const geo = (name, secs, mx = 1, mz = mx, o = {}) => loft(`${suitId}:${name}`, secs.map((s) => ({ ...s, y: s.y * k, rx: s.rx * mx * k, zf: s.zf * mz * k, zb: (s.zb ?? s.zf) * mz * k, x0: (s.x0 ?? 0) * mx * k, z0: (s.z0 ?? 0) * mz * k })), { round: !ang, n: 18, ...o });
  const scaledSecs = (secs, mx, mz) => secs.map((s) => ({ ...s, y: s.y * k, rx: s.rx * mx * k, zf: s.zf * mz * k, zb: (s.zb ?? s.zf) * mz * k }));
  const part = (seg, joint, g, mat, o = {}) => {
    const m = new THREE.Mesh(g, mat);
    if (o.pos) m.position.set(o.pos[0] * k, o.pos[1] * k, o.pos[2] * k);
    if (o.rot) m.rotation.set(...o.rot);
    if (o.scale) m.scale.set(...(typeof o.scale === 'number' ? [o.scale, o.scale, o.scale] : o.scale));
    joint.add(m);
    model.reg(m, o.slot, { cast: o.cast ?? true });
    if (o.noArmor) return m;
    m.userData.armor = true;
    rec.push({ m, seg, joint, home: { p: m.position.clone(), q: m.quaternion.clone(), s: m.scale.clone() }, delay: (o.delay ?? hash(nPart++)) });
    return m;
  };
  const sides = (fn) => { fn(1); fn(-1); };     // +1 = character's left (+x joints)
  const SC = (v) => v * k;

  // ---------------------------------------------------------------- under-suit (always visible, shows while plates are away)
  const ucyl = (jt, len, r0, r1, seg2 = 'legs') => part(seg2, jt, loft(`${suitId}:u${len}_${r0}_${r1}`, [{ y: 0, rx: r0 * k, zf: r0 * k, c: 0.3 }, { y: -len * k, rx: r1 * k, zf: r1 * k, c: 0.3 }], { round: true, n: 8 }), under, { noArmor: true, cast: false });
  ucyl(j[J.SP], -0.01, 0.1, 0.1);
  part('torso', j[J.SP], loft(`${suitId}:ubody`, [{ y: -0.08 * k, rx: 0.13 * k, zf: 0.085 * k, c: 0.3 }, { y: 0.22 * k, rx: 0.15 * k, zf: 0.095 * k, c: 0.3 }], { round: true, n: 10 }), under, { noArmor: true, cast: false });
  sides((s) => {
    const arm = j[s > 0 ? J.AL : J.AR], el = j[s > 0 ? J.EL : J.ER], th = j[s > 0 ? J.TL : J.TR], kn = j[s > 0 ? J.KL : J.KR];
    ucyl(arm, dims.upper / k, 0.043, 0.04); ucyl(el, dims.fore / k, 0.04, 0.034);
    ucyl(th, dims.thigh / k, 0.07, 0.056); ucyl(kn, dims.shin / k, 0.052, 0.04);
  });
  ucyl(j[J.NK], -0.1, 0.045, 0.05);

  // ---------------------------------------------------------------- feet (boots + sole thrusters)
  const bootPts = [[-0.078, -0.088], [-0.084, -0.01], [-0.052, 0.045], [0.042, 0.05], [0.09, 0.0], [0.15, -0.045], [0.215, -0.066], [0.218, -0.09]];
  const bootGeo = sideProfile(`${suitId}:boot`, bootPts, 0.105 * lm * gm * k * (fm > 1.3 ? 1.1 : 1), ang ? 0.008 : 0.016, { sy: k, sz: k });
  const toeGeo = sideProfile(`${suitId}:toe`, [[0.06, -0.075], [0.1, -0.01], [0.17, -0.05], [0.222, -0.066], [0.222, -0.092], [0.06, -0.092]], 0.09 * lm * gm * k, ang ? 0.006 : 0.012, { sy: k, sz: k });
  sides((s) => {
    const ft = j[s > 0 ? J.FL : J.FR], kn = j[s > 0 ? J.KL : J.KR];
    part('feet', ft, bootGeo, prim, { pos: [0, 0, -0.01], scale: [1, 1, 1] });
    part('feet', ft, toeGeo, sec2, { pos: [0, 0.003, -0.004], scale: [1.04, 1.04, 1.0] });
    // ankle cuff + shin guard bottom
    part('feet', kn, geo('cuff', [sec(-0.33, 0.058, 0.066, 0.06, 0.4), sec(-0.43, 0.066, 0.07, 0.066, 0.4)], gm), sec2, { pos: [0, 0, 0] });
    // sole thruster: dark housing + emissive disc facing down
    part('feet', ft, geo('soleH', [sec(-0.088, 0.05, 0.055, 0.05, 0.4), sec(-0.07, 0.056, 0.062, 0.056, 0.4)], 1), trim, { pos: [0, 0, 0.0] });
    part('feet', ft, cg(0.036 * k, ang ? 8 : 16), bootM, { pos: [0, -0.0905, 0.0], rot: [Math.PI / 2, 0, 0], noArmor: false, cast: false });
  });

  // ---------------------------------------------------------------- legs
  const THI = [sec(0, 0.098, 0.095, 0.085), sec(-0.12, 0.108, 0.105, 0.092), sec(-0.28, 0.096, 0.097, 0.086), sec(-0.45, 0.074, 0.078, 0.07)];
  const SHN = [sec(0, 0.07, 0.07, 0.07), sec(-0.12, 0.077, 0.074, 0.088), sec(-0.28, 0.062, 0.06, 0.07), sec(-0.43, 0.052, 0.055, 0.05)];
  sides((s) => {
    const th = j[s > 0 ? J.TL : J.TR], kn = j[s > 0 ? J.KL : J.KR];
    part('legs', th, geo('thigh', THI, gm), prim, { pos: [0, 0, 0] });
    part('legs', kn, geo('shin', SHN, gm), ang ? prim : sec2, { pos: [0, 0, 0] });
    if (ang) {
      // thigh front plate (raised, chamfered, hugs the thigh) + side blade
      const ts = scaledSecs(THI, gm, gm);
      part('legs', th, plate(`${suitId}:thighP`, [[-0.045, -0.02], [0.045, -0.02], [0.058, -0.2], [0.02, -0.34], [-0.02, -0.34], [-0.058, -0.2]].map(([x, y]) => [x * gm * k, y * k]), 0.012 * k, 0.006 * k, { zOf: (x, y) => frontZ(ts, x, y) + 0.008 * k }), sec2, { pos: [0, 0, 0] });
      part('legs', th, plate(`${suitId}:thighB`, [[0, -0.05], [0.024, -0.12], [0.02, -0.3], [0, -0.38], [-0.02, -0.3], [-0.024, -0.12]].map(([x, y]) => [x * gm * k, y * k]), 0.014 * k, 0.005 * k), trim, { pos: [s * 0.1 * gm, 0, 0.0], rot: [0, s * Math.PI / 2, 0] });
      // faceted knee: front point + side pods
      part('legs', kn, geo('knee', [sec(0.045, 0.012, 0.012, 0.012, 0.3), sec(0.0, 0.062, 0.058, 0.04, 0.45), sec(-0.05, 0.05, 0.05, 0.035, 0.4), sec(-0.075, 0.03, 0.03, 0.02, 0.4)], gm), sec2, { pos: [0, 0.0, 0.035], rot: [-0.25, 0, 0] });
      // shin front ridge
      const ss = scaledSecs(SHN, gm, gm);
      part('legs', kn, plate(`${suitId}:shinP`, [[-0.022, -0.1], [0.022, -0.1], [0.03, -0.26], [0, -0.38], [-0.03, -0.26]].map(([x, y]) => [x * gm * k, y * k]), 0.012 * k, 0.005 * k, { zOf: (x, y) => frontZ(ss, x, y) + 0.008 * k }), sec2, { pos: [0, 0, 0] });
      // calf vent pods
      part('legs', kn, plate(`${suitId}:calf`, [[-0.03, -0.1], [0.03, -0.1], [0.026, -0.24], [-0.026, -0.24]].map(([x, y]) => [x * gm * k, y * k]), 0.01 * k, 0.004 * k), trim, { pos: [0, 0, -0.09 * gm], rot: [0, Math.PI, 0] });
    } else {
      part('legs', kn, geo('kneeR', [sec(0.05, 0.05, 0.05, 0.05, 0.4), sec(-0.05, 0.054, 0.056, 0.05, 0.4)], gm), prim, { pos: [0, 0, 0.0] });
      part('legs', th, geo('thighBand', [sec(-0.3, 0.1, 0.1, 0.09), sec(-0.34, 0.098, 0.099, 0.088)], gm), L.reactor === 'hex' ? sec2 : sec2, { pos: [0, 0, 0] });
    }
  });

  // ---------------------------------------------------------------- pelvis + waist
  part('legs', j[J.H], geo('pelvis', [sec(-0.13, 0.14, 0.1, 0.09, 0.4), sec(-0.03, 0.17, 0.118, 0.1, 0.4), sec(0.07, 0.165, 0.108, 0.092, 0.4)], gm * 1.02, gm), ang ? sec2 : prim, { pos: [0, 0, 0] });
  if (ang) {
    part('legs', j[J.H], plate(`${suitId}:cod`, [[-0.075, 0.05], [0.075, 0.05], [0.045, -0.1], [0, -0.14], [-0.045, -0.1]].map(([x, y]) => [x * gm * k, y * k]), 0.012 * k, 0.006 * k, { fold: 0.5, foldX: 0.0, lift: 0 }), prim, { pos: [0, 0, 0.122 * gm * k / k], rot: [0.2, 0, 0] });
    sides((s) => part('legs', j[J.H], plate(`${suitId}:hipP`, [[0, 0.06], [0.04, 0.0], [0.03, -0.1], [-0.01, -0.12], [-0.04, -0.02]].map(([x, y]) => [x * gm * k, y * k]), 0.014 * k, 0.005 * k), trim, { pos: [s * 0.172 * gm, -0.03, 0], rot: [0, s * Math.PI / 2, 0] }));
  }
  for (let i = 0; i < 3; i++) {
    const y0 = 0.0 + i * 0.075;
    part('torso', j[J.SP], geo('abs' + i, [sec(y0, 0.15 - i * 0.004, 0.098, 0.088, 0.4), sec(y0 + 0.062, 0.153 - i * 0.002, 0.1, 0.09, 0.4)], cmx, cmz), i === 1 ? trim : sec2, { pos: [0, 0, 0] });
  }

  // ---------------------------------------------------------------- torso
  const TOR = [sec(-0.1, 0.155, 0.1, 0.085, 0.38), sec(0.0, 0.185, 0.115, 0.095, 0.4), sec(0.1, 0.235, 0.14, 0.105, 0.42), sec(0.22, 0.275, 0.165, 0.11, 0.42), sec(0.31, 0.285, 0.15, 0.105, 0.4), sec(0.37, 0.2, 0.11, 0.09, 0.45), sec(0.415, 0.085, 0.07, 0.06, 0.5)];
  part('torso', j[J.CH], geo('torso', TOR, cmx, cmz), prim, { pos: [0, 0, 0] });
  const tsc = scaledSecs(TOR, cmx, cmz);
  const tz = (x, y) => frontZ(tsc, x, y, !ang);
  if (ang) {
    // pec plates (gold) as two chamfered trapezoids, ab/rib plates, side blades
    sides((s) => {
      part('torso', j[J.CH], plate(`${suitId}:pec${s}`, [[0.012 * s, 0.318], [0.17 * s, 0.3], [0.222 * s, 0.226], [0.17 * s, 0.13], [0.012 * s, 0.158]].map(([x, y]) => [x * cmx * k, y * k]), 0.014 * k, 0.007 * k, { zOf: (x, y) => tz(x, y) + 0.01 * k }), prim, { pos: [0, 0, 0] });
      part('torso', j[J.CH], plate(`${suitId}:rib${s}`, [[0.03 * s, 0.1], [0.19 * s, 0.1], [0.215 * s, 0.03], [0.1 * s, -0.04], [0.03 * s, -0.01]].map(([x, y]) => [x * cmx * k, y * k]), 0.012 * k, 0.006 * k, { zOf: (x, y) => tz(x, y) + 0.009 * k }), prim, { pos: [0, 0, 0] });
      part('torso', j[J.CH], plate(`${suitId}:side${s}`, [[0, 0.3], [0.03, 0.2], [0.02, 0.0], [-0.02, -0.08], [-0.03, 0.1]].map(([x, y]) => [x * k, y * k]), 0.014 * k, 0.006 * k), sec2, { pos: [s * 0.284 * cmx * 0.92, 0, 0.0], rot: [0, s * Math.PI / 2, 0] });
    });
    // collar wedge
    part('torso', j[J.CH], geo('collar', [sec(0.3, 0.17, 0.095, 0.08, 0.45), sec(0.36, 0.1, 0.08, 0.07, 0.45), sec(0.395, 0.07, 0.06, 0.055, 0.45)], cmx, cmz), sec2, { pos: [0, 0.0, 0.0] });
  } else {
    sides((s) => {
      part('torso', j[J.CH], geo('pecR' + s, [sec(0.16, 0.12, 0.05, 0.05, 0.5, 0, 0), sec(0.22, 0.13, 0.058, 0.05, 0.5), sec(0.28, 0.1, 0.05, 0.05, 0.5)], cmx, cmz), sec2, { pos: [s * 0.1 * cmx, 0, tz(0.1 * cmx * s * k, 0.22 * k) / k - 0.02], rot: [-0.1, 0, 0] });
    });
    part('torso', j[J.CH], geo('collarR', [sec(0.33, 0.15, 0.085, 0.08, 0.5), sec(0.395, 0.07, 0.06, 0.055, 0.5)], cmx, cmz), sec2, { pos: [0, 0, 0] });
  }
  // back plate + thruster pods
  part('torso', j[J.CH], geo('back', [sec(0.0, 0.17, 0.05, 0.05, 0.4, 0, 0), sec(0.28, 0.2, 0.05, 0.05, 0.4)], cmx, cmz), trim, { pos: [0, 0, -0.1 * cmz - 0.03] });
  sides((s) => part('torso', j[J.CH], geo('pod', [sec(-0.04, 0.034, 0.034, 0.034, 0.4), sec(0.16, 0.044, 0.044, 0.044, 0.4)], 1 + (L.chest - 1) * 0.7), prim, { pos: [s * 0.09 * cmx, 0.14, -0.1 * cmz - 0.09], rot: [0.2, 0, 0] }));
  if (L.vents) sides((s) => part('torso', j[J.CH], geo('vent', [sec(0.0, 0.07, 0.05, 0.05, 0.3), sec(0.2, 0.08, 0.09, 0.09, 0.3)], 1.3), trim, { pos: [s * 0.2 * cmx, 0.1, -0.2 * cmz], rot: [0.5, 0, s * 0.2] }));

  // ---------------------------------------------------------------- reactor
  {
    const ry = 0.2, zr = tz(0, ry * k) / k + 0.006;
    const slope = Math.atan2(tz(0, (ry + 0.04) * k) - tz(0, (ry - 0.04) * k), 0.08 * k);
    const grp = new THREE.Group(); grp.position.set(0, ry * k, zr * k); grp.rotation.x = slope;
    j[J.CH].add(grp);
    const gp = (g, mat, o = {}) => { const m = new THREE.Mesh(g, mat); if (o.pos) m.position.set(o.pos[0] * k, o.pos[1] * k, o.pos[2] * k); if (o.rot) m.rotation.set(...o.rot); grp.add(m); model.reg(m, null, { cast: false }); m.userData.armor = true; return m; };
    const reactorParts = [];
    if (L.reactor === 'diamond') {
      const dia = (r1, r2) => [[0, r2], [r1, 0], [0, -r2], [-r1, 0]].map(([x, y]) => [x * k, y * k]);
      reactorParts.push(gp(plate(`${suitId}:rbez`, dia(0.058, 0.082), 0.012 * k, 0.008 * k), sec2, { pos: [0, 0, 0] }));
      reactorParts.push(gp(plate(`${suitId}:rdark`, dia(0.046, 0.068), 0.006 * k, 0.003 * k), trim, { pos: [0, 0, 0.013] }));
      reactorParts.push(gp(pg(0.086 * k, 0.126 * k), reactorM, { pos: [0, 0, 0.0205] }));
      // fine extra detail: corner clips and side bars
      for (const [x, y, r] of [[0, 0.094, 0], [0, -0.094, Math.PI], [0.07, 0, -Math.PI / 2], [-0.07, 0, Math.PI / 2]]) {
        reactorParts.push(gp(plate(`${suitId}:rclip`, [[-0.012, 0], [0.012, 0], [0, 0.026]].map(([a, b]) => [a * k, b * k]), 0.008 * k, 0.003 * k), sec2, { pos: [x, y, 0.004], rot: [0, 0, r] }));
      }
      for (const s of [1, -1]) reactorParts.push(gp(plate(`${suitId}:rbar`, [[-0.006, 0.03], [0.006, 0.03], [0.006, -0.03], [-0.006, -0.03]].map(([a, b]) => [a * k, b * k]), 0.006 * k, 0.003 * k), reactorM, { pos: [s * 0.098, 0, 0.004] }));
    } else {
      const ringG = L.reactor === 'hex' ? loft(`${suitId}:hexring`, [{ y: -0.007 * k, rx: 0.07 * k, zf: 0.07 * k, c: 0.5 }, { y: 0.007 * k, rx: 0.07 * k, zf: 0.07 * k, c: 0.5 }], { round: false }) : G(`imtorus|${k}`, () => new THREE.TorusGeometry(0.066 * k, 0.012 * k, 8, 28));
      const m1 = gp(ringG, sec2, { pos: [0, 0, 0.006], rot: L.reactor === 'hex' ? [Math.PI / 2, 0, 0] : [0, 0, 0] });
      reactorParts.push(m1);
      reactorParts.push(gp(pg(0.118 * k, 0.118 * k), reactorM, { pos: [0, 0, 0.012] }));
    }
    for (const m of reactorParts) { m.userData.armor = true; }
    rec.push({ m: grp, seg: 'torso', joint: j[J.CH], home: { p: grp.position.clone(), q: grp.quaternion.clone(), s: grp.scale.clone() }, delay: 0.7 });
  }

  // ---------------------------------------------------------------- shoulders + arms
  const UP = [sec(0, 0.06, 0.06, 0.06, 0.4), sec(-0.1, 0.059, 0.059, 0.06, 0.4), sec(-0.2, 0.052, 0.054, 0.055, 0.4), sec(-0.3, 0.046, 0.048, 0.048, 0.4)];
  const FOR = [sec(0, 0.048, 0.048, 0.048, 0.4), sec(-0.07, 0.058, 0.056, 0.056, 0.4), sec(-0.19, 0.062, 0.06, 0.058, 0.4), sec(-0.27, 0.05, 0.05, 0.048, 0.4)];
  const PAUL = [sec(-0.06, 0.1, 0.09, 0.09, 0.42), sec(-0.005, 0.118, 0.108, 0.108, 0.42), sec(0.05, 0.1, 0.092, 0.092, 0.45), sec(0.1, 0.055, 0.052, 0.052, 0.45), sec(0.118, 0.022, 0.022, 0.022, 0.45)];
  sides((s) => {
    const sh = j[s > 0 ? J.AL : J.AR], el = j[s > 0 ? J.EL : J.ER], wr = j[s > 0 ? J.WL : J.WR];
    part('arms', sh, geo('pauldron', PAUL, sm), prim, { pos: [s * 0.03 * sm, 0.025, 0], rot: [0, 0, -s * 0.34] });
    if (ang) {
      part('arms', sh, geo('pauldronB', [sec(0.0, 0.112, 0.1, 0.1, 0.42), sec(0.032, 0.1, 0.09, 0.09, 0.45), sec(0.05, 0.045, 0.042, 0.042, 0.45)], sm), sec2, { pos: [s * 0.03 * sm, 0.04, 0], rot: [0, 0, -s * 0.34] });
      part('arms', sh, plate(`${suitId}:pfin`, [[0, 0.07], [0.03, 0.0], [0.02, -0.08], [-0.015, -0.01]].map(([x, y]) => [x * sm * k, y * sm * k]), 0.014 * k, 0.005 * k), trim, { pos: [s * 0.13 * sm, 0.02, 0], rot: [0, s * Math.PI / 2, -s * 0.5] });
    } else {
      part('arms', sh, geo('pauldronR', [sec(0.01, 0.108, 0.1, 0.1, 0.5), sec(0.04, 0.1, 0.092, 0.092, 0.5), sec(0.06, 0.05, 0.048, 0.048, 0.5)], sm), sec2, { pos: [s * 0.03 * sm, 0.034, 0], rot: [0, 0, -s * 0.34] });
    }
    part('arms', sh, geo('upper', UP, lm), prim, { pos: [0, -0.01, 0] });
    part('arms', sh, geo('bicepBand', [sec(-0.2, 0.056, 0.058, 0.058, 0.4), sec(-0.24, 0.055, 0.057, 0.057, 0.4)], lm), sec2, { pos: [0, -0.01, 0] });
    // elbow: angular spike on the back
    part('arms', el, geo('elbow', ang ? [sec(0.04, 0.05, 0.05, 0.05, 0.45), sec(-0.02, 0.058, 0.07, 0.07, 0.45), sec(-0.06, 0.03, 0.02, 0.02, 0.45)] : [sec(0.04, 0.05, 0.05, 0.05, 0.5), sec(-0.04, 0.056, 0.058, 0.058, 0.5)], lm), sec2, { pos: [0, 0, ang ? -0.02 : 0], rot: ang ? [Math.PI / 2 + 0.2, 0, 0] : [0, 0, 0] });
    part('arms', el, geo('fore', FOR, lm), ang ? sec2 : prim, { pos: [0, 0, 0] });
    if (ang) {
      // forearm blade fins + wrist laser housing on the outer face
      part('arms', el, plate(`${suitId}:ffin`, [[0, 0.0], [0.014, -0.06], [0.012, -0.18], [-0.012, -0.22], [-0.014, -0.06]].map(([x, y]) => [x * lm * k, y * k]), 0.012 * k, 0.005 * k), prim, { pos: [s * 0.058 * lm, -0.02, 0.0], rot: [0, s * Math.PI / 2, 0] });
      part('arms', el, geo('laserH', [sec(-0.1, 0.022, 0.022, 0.022, 0.4), sec(-0.22, 0.026, 0.026, 0.026, 0.4)], lm), trim, { pos: [0, 0, 0.05 * lm], rot: [0, 0, 0] });
    }
    // cuff
    part('arms', wr, geo('cuff2', [sec(0.04, 0.052, 0.05, 0.05, 0.4), sec(-0.012, 0.057, 0.054, 0.054, 0.4)], lm), prim, { pos: [0, 0, 0] });
    // hand: palm plate, finger block, thumb
    const hm = fm * lm, hd = dims.hand / k;
    part('arms', wr, geo('palm', [sec(-0.01, 0.05, 0.04, 0.04, 0.4), sec(-0.05, 0.054, 0.044, 0.04, 0.4), sec(-0.092, 0.046, 0.04, 0.036, 0.4)], hm), sec2, { pos: [0, 0, 0] });
    part('arms', wr, geo('fingers', [sec(-0.092, 0.045, 0.04, 0.034, 0.45), sec(-0.134, 0.04, 0.034, 0.03, 0.45)], hm), trim, { pos: [0, 0, 0.006 * hm] });
    part('arms', wr, geo('thumb', [sec(0, 0.014, 0.016, 0.016, 0.4), sec(-0.05, 0.012, 0.014, 0.014, 0.4)], hm), sec2, { pos: [-s * 0.04 * hm, -0.04, 0.03 * hm], rot: [-0.5, 0, -s * 0.3] });
    // repulsor palm: dark ring + emissive disc on the inner face (palms face the thighs)
    const dir = -s;
    const pr = part('arms', wr, loft(`${suitId}:palmR`, [{ y: -0.003 * k, rx: 0.034 * k, zf: 0.034 * k, c: 0.45 }, { y: 0.003 * k, rx: 0.034 * k, zf: 0.034 * k, c: 0.45 }], { round: !ang, n: 14 }), trim, { pos: [dir * 0.0545 * hm, -hd * 0.5 - 0.004, 0.0], rot: [0, 0, dir * Math.PI / 2], cast: false });
    void pr;
    part('arms', wr, cg(0.026 * k * Math.min(hm, 1.4), ang ? 8 : 18), palmM, { pos: [dir * (0.0545 * hm + 0.005 * k), -hd * 0.5 - 0.004, 0.0], rot: [0, dir * Math.PI / 2, 0], cast: false });
  });

  // ---------------------------------------------------------------- head
  buildHelmet();
  function buildHelmet() {
    const hj = j[J.HD], H = L.helmet;
    const hs = H === 'heavy' ? 1.18 : H === 'wm' ? 1.08 : 1.0;
    const cR = !ang || H === 'centurion';
    const CR = [sec(-0.005, 0.052, 0.07, 0.07, 0.5), sec(0.045, 0.088, 0.098, 0.097, 0.45), sec(0.115, 0.103, 0.108, 0.115, 0.42), sec(0.19, 0.092, 0.097, 0.105, 0.45), sec(0.245, 0.062, 0.062, 0.075, 0.5), sec(0.265, 0.026, 0.03, 0.04, 0.5)];
    const wmod = H === 'heavy' ? 1.08 : H === 'wm' ? 1.04 : H === 'centurion' ? 0.95 : 1;
    const crown = sec;
    const hk = hs * k, headC = new THREE.Group(); headC.scale.setScalar(hs); hj.add(headC);
    const mkh = (g, mat, o = {}) => { const m = new THREE.Mesh(g, mat); if (o.pos) m.position.set(o.pos[0] * k, o.pos[1] * k, o.pos[2] * k); if (o.rot) m.rotation.set(...o.rot); if (o.scale) m.scale.set(...o.scale); (o.parent || headC).add(m); model.reg(m, null, { cast: o.cast ?? true }); m.userData.armor = true; rec.push({ m, seg: 'head', joint: o.parent ? hj : hj, home: { p: m.position.clone(), q: m.quaternion.clone(), s: m.scale.clone() }, delay: o.delay ?? hash(nPart++) }); return m; };
    // neck
    const nk = new THREE.Mesh(loft(`${suitId}:neck`, [{ y: -0.04 * k, rx: 0.05 * k, zf: 0.05 * k, c: 0.4 }, { y: 0.05 * k, rx: 0.052 * k, zf: 0.052 * k, c: 0.4 }], { round: true, n: 10 }), trim); nk.position.y = 0; hj.add(nk); model.reg(nk, null, { cast: false });
    // cranium
    const cran = loft(`${suitId}:cran${H}`, CR.map((s) => ({ ...s, y: s.y * k, rx: s.rx * k * wmod, zf: s.zf * k, zb: s.zb * k })), { round: cR, n: 18 });
    mkh(cran, H === 'wm' ? prim : prim, { pos: [0, 0, 0] });
    // faceplate (folded plate), eye slits, mouth seam
    const faceSecs = CR.map((s) => ({ ...s, y: s.y * k, rx: s.rx * k * wmod, zf: s.zf * k }));
    const cz = (x, y) => frontZ(faceSecs, x, y, cR);
    const faceMat = H === 'centurion' ? prim : sec2;
    const FO = H === 'heavy'
      ? [[-0.05, 0.2], [0.05, 0.2], [0.098, 0.17], [0.1, 0.1], [0.092, 0.05], [0.066, 0.01], [0.034, -0.004], [-0.034, -0.004], [-0.066, 0.01], [-0.092, 0.05], [-0.1, 0.1], [-0.098, 0.17]]
      : [[-0.046, 0.205], [0.046, 0.205], [0.085, 0.172], [0.094, 0.122], [0.084, 0.068], [0.062, 0.026], [0.03, 0.0], [-0.03, 0.0], [-0.062, 0.026], [-0.084, 0.068], [-0.094, 0.122], [-0.085, 0.172]];
    const fpts = FO.map(([x, y]) => [x * wmod * k, y * k]);
    // the mask is a planar folded plate floating just in front of the cranium (so it never sinks into the facets)
    const fSlope = cR ? 0.0 : 0.05, fFold = cR ? 0.55 : 1.0, fFx = (cR ? 0.03 : 0.045) * k;
    let need = -1e9;
    for (let a = 0; a <= 12; a++) for (let b = 0; b <= 12; b++) {
      const px = (-0.1 + 0.2 * a / 12) * wmod * k, py = (0.0 + 0.21 * b / 12) * k;
      let inside = false;
      for (let i = 0, q = fpts.length - 1; i < fpts.length; q = i++) { const [xi, yi] = fpts[i], [xq, yq] = fpts[q]; if ((yi > py) !== (yq > py) && px < ((xq - xi) * (py - yi)) / (yq - yi) + xi) inside = !inside; }
      if (inside) need = Math.max(need, cz(px, py) - fSlope * py + fFold * Math.max(0, Math.abs(px) - fFx));
    }
    const fbase = need + 0.006 * k;
    const fz = (x, y) => fbase + fSlope * y - fFold * Math.max(0, Math.abs(x) - fFx);
    const fo = 0;
    mkh(plate(`${suitId}:face${H}`, fpts, 0.01 * k, 0.007 * k, { zOf: (x, y) => fz(x, y) + fo, fold: cR ? 0 : 0.0 }), faceMat, { pos: [0, 0, 0], delay: 0.98 });
    // brow ridge (hotrod / heavy / wm): a dark angled bar under the forehead
    const slant = H === 'wm' ? 0.006 : H === 'heavy' ? 0.01 : 0.022;
    for (const s of [1, -1]) {
      const pts = [[0.012, 0.133 - slant], [0.076, 0.15 + slant * 0.6], [0.079, 0.165 + slant * 0.6], [0.014, 0.147 - slant]].map(([x, y]) => [x * s * wmod * k, y * k]);
      mkh(plate(`${suitId}:eye${H}${s}`, pts, 0.004 * k, 0.003 * k, { zOf: (x, y) => fz(x, y) + fo + 0.0165 * k }), eyeM, { pos: [0, 0, 0], cast: false, delay: 0.99 });
      // cheek line + jaw seam
      mkh(plate(`${suitId}:cheek${H}${s}`, [[0.03, 0.062], [0.082, 0.1], [0.084, 0.092], [0.034, 0.052]].map(([x, y]) => [x * s * wmod * k, y * k]), 0.003 * k, 0.002 * k, { zOf: (x, y) => fz(x, y) + fo + 0.0145 * k }), trim, { cast: false, delay: 0.99 });
    }
    mkh(plate(`${suitId}:mouth${H}`, [[-0.03, 0.03], [0.03, 0.03], [0.025, 0.021], [-0.025, 0.021]].map(([x, y]) => [x * wmod * k, y * k]), 0.003 * k, 0.002 * k, { zOf: (x, y) => fz(x, y) + fo + 0.0145 * k }), trim, { cast: false, delay: 0.99 });
    // nose ridge
    if (ang) mkh(plate(`${suitId}:nose${H}`, [[-0.007, 0.112], [0.007, 0.112], [0.011, 0.05], [0, 0.03], [-0.011, 0.05]].map(([x, y]) => [x * k, y * k]), 0.008 * k, 0.004 * k, { zOf: (x, y) => fz(x, y) + fo + 0.0165 * k }), faceMat, { delay: 0.99 });
    // crown fin / ear pods / jaw
    if (H === 'hotrod' || H === 'heavy' || H === 'wm') {
      mkh(plate(`${suitId}:fin${H}`, [[-0.075, 0.0], [0.07, 0.0], [0.05, 0.05], [-0.06, 0.03]].map(([z, y]) => [z * k, y * k]), 0.016 * k, 0.005 * k), H === 'wm' ? trim : sec2, { pos: [0, 0.255, 0.0], rot: [0, Math.PI / 2, 0] });
    }
    if (H === 'centurion') mkh(plate('cfin', [[-0.07, 0.0], [0.05, 0.0], [0.03, 0.04], [-0.06, 0.03]].map(([z, y]) => [z * k, y * k]), 0.014 * k, 0.005 * k), sec2, { pos: [0, 0.252, 0.0], rot: [0, Math.PI / 2, 0] });
    for (const s of [1, -1]) {
      mkh(loft(`${suitId}:ear${H}`, [{ y: -0.01 * k, rx: 0.036 * k, zf: 0.036 * k, c: 0.4 }, { y: 0.01 * k, rx: 0.036 * k, zf: 0.036 * k, c: 0.4 }], { round: cR, n: 14 }), H === 'centurion' ? sec2 : sec2, { pos: [s * 0.112 * wmod, 0.108, -0.004], rot: [0, 0, Math.PI / 2] });
    }
    // hinge-less "snap": the faceplate pieces carry delay 0.98 so they land last
  }

  // ---------------------------------------------------------------- shoulder cannon (War Machine)
  if (L.cannon) {
    const cj = j[J.CH], s = -1;
    const base = new THREE.Group(); base.position.set(s * 0.215 * cmx * k, 0.4 * k, -0.02 * k); cj.add(base);
    const bm = new THREE.Mesh(geo('cannonBase', [sec(0, 0.06, 0.07, 0.07, 0.4), sec(0.07, 0.05, 0.06, 0.06, 0.4)], 1), trim); base.add(bm); model.reg(bm, null, { cast: true });
    const spin = new THREE.Group(); spin.position.set(0, 0.1 * k, 0.07 * k); base.add(spin);
    const barrel = geo('barrel', [sec(-0.08, 0.026, 0.026, 0.026, 0.4), sec(0.2, 0.026, 0.026, 0.026, 0.4)], 1);
    const bmesh = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const m = new THREE.Mesh(barrel, prim); m.rotation.x = Math.PI / 2; m.position.set(Math.cos(a) * 0.032 * k, Math.sin(a) * 0.032 * k, 0.11 * k); spin.add(m); bmesh.push(m); model.reg(m, null, { cast: false });
    }
    const core = new THREE.Mesh(geo('cannonCore', [sec(-0.06, 0.04, 0.04, 0.04, 0.4), sec(0.32, 0.04, 0.04, 0.04, 0.4)], 1), trim); core.rotation.x = Math.PI / 2; core.position.set(0, 0, 0.08 * k); spin.add(core); model.reg(core, null, { cast: false });
    const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0, 0.34 * k); spin.add(muzzle);
    model.shoulderCannon = muzzle;
    model.spinCannon = (rate, dt) => { spin.rotation.z += rate * dt; };
    rec.push({ m: base, seg: 'arms', joint: cj, home: { p: base.position.clone(), q: base.quaternion.clone(), s: base.scale.clone() }, delay: 0.9 });
  }

  // ---------------------------------------------------------------- thrusters (hands + boots), glow API used by IronMan.js
  const gm1 = glowInstance(L.glow, 2.4, { opacity: 0.4 }), gmFeet = glowInstance(L.glow, 2.4, { opacity: 0.4 });
  disposers.push(() => { gm1.dispose(); gmFeet.dispose(); });
  const mkT = (joint, pos, r, sc, mat) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), mat); m.position.set(...pos); m.scale.set(...sc); joint.add(m); m.renderOrder = 3; m.frustumCulled = false; disposers.push(() => m.geometry.dispose()); return m; };
  const hL = mkT(j[J.WL], [-0.04 * k, -dims.hand * 0.5, 0.0], 0.05 * k, [1, 1, 1], gm1);
  const hR = mkT(j[J.WR], [0.04 * k, -dims.hand * 0.5, 0.0], 0.05 * k, [1, 1, 1], gm1);
  const fL = mkT(j[J.FL], [0, -0.1 * k, 0.0], 0.065 * k, [1, 0.45, 1.1], gmFeet);
  const fR = mkT(j[J.FR], [0, -0.1 * k, 0.0], 0.065 * k, [1, 0.45, 1.1], gmFeet);
  model.thrusters = [hL, hR, fL, fR];
  let override = null;
  model.setThrusters = (lv) => { override = lv == null ? null : clamp(lv, 0, 1); };
  let hk = 0.4, fk = 0.3;
  let powerK = 1;
  model.setPower = (p) => {
    powerK = clamp(p, 0, 1);
    for (const { m, base } of powerMats) m.color.copy(base).multiplyScalar(powerK * powerK);
  };
  model.power = () => powerK;
  hooksAdd((c) => {
    const handHot = c.st === 'shoot' || c.st === 'cast' || c.st === 'hover' ? 1 : 0.35;
    const footHot = c.st === 'fly' || c.st === 'hover' || c.st === 'dash' || c.st === 'jump' || c.st === 'cast' ? 1 : 0.28;
    hk += (handHot - hk) * (1 - Math.exp(-12 * c.dt)); fk += (footHot - fk) * (1 - Math.exp(-10 * c.dt));
    if (override !== null) { hk = fk = override; }
    gm1.opacity = (0.25 + hk * 0.6 + Math.sin(c.tm * 40) * 0.05 * hk) * powerK;
    gmFeet.opacity = (0.2 + fk * 0.65 + Math.sin(c.tm * 37) * 0.06 * fk) * powerK;
  });
  function hooksAdd(fn) {
    if (!model.hooks) model.hooks = { fns: [], disposers: [], update(c, m) { for (const f of this.fns) f(c, m); }, dispose(m) { for (const d of this.disposers) d(m); } };
    model.hooks.fns.push(fn);
  }
  model.hooks = model.hooks || { fns: [], disposers: [], update(c, m) { for (const f of this.fns) f(c, m); }, dispose(m) { for (const d of this.disposers) d(m); } };
  model.hooks.disposers.push(() => { for (const d of disposers) d(); });

  // ---------------------------------------------------------------- cloak (Centurion burst, also usable by others)
  let cloakMat = null, cloak = 0;
  model.setCloak = (a) => {
    a = clamp(a, 0, 1);
    if (Math.abs(a - cloak) < 0.004) return;
    cloak = a;
    if (a > 0.02 && !cloakMat) {
      cloakMat = new THREE.MeshStandardMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0.2, roughness: 0.2, metalness: 0.6, emissive: 0x2a8fb0, emissiveIntensity: 0.6, depthWrite: false });
      disposers.push(() => cloakMat?.dispose());
    }
    if (cloakMat) cloakMat.opacity = 0.08 + 0.55 * (1 - a);
    for (const r of rec) {
      if (!r.m.isMesh) continue;
      r.m.material = a > 0.02 ? cloakMat : model._matFor(r.m.userData.mat);
      r.m.castShadow = a <= 0.02;
    }
    model.cloaked = a > 0.02;
  };

  // ---------------------------------------------------------------- assembly (suit-up)
  const assembly = { u: 1, done: true, locked: new Set(), onLock: null, active: false };
  model.assembly = assembly;
  let away = null;
  const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new V3(), _w = new V3(), _jq = new THREE.Quaternion();
  function computeAway() {
    model.group.updateMatrixWorld(true);
    const ctr = new V3(0, dims.footH + (rig.height - dims.footH) * 0.52, 0);
    away = rec.map((r, i) => {
      r.m.getWorldPosition(_v); model.group.worldToLocal(_v);
      _w.copy(_v).sub(ctr);
      const seg = r.seg;
      if (seg === 'feet') _w.y -= 0.3; else if (seg === 'head') _w.y += 0.3;
      if (_w.lengthSq() < 1e-4) _w.set(0, 1, 0);
      _w.normalize();
      r.joint.getWorldQuaternion(_jq); _jq.invert();
      const d = _w.clone().applyQuaternion(_jq).multiplyScalar(0.55 + hash(i * 3 + 1) * 0.55);
      return { d, ax: new V3(hash(i + 7) - 0.5, hash(i + 11) - 0.5, hash(i + 13) - 0.5).normalize(), spin: (hash(i + 5) - 0.5) * 7 };
    });
  }
  /** u 0..1. Parts fly in from outside the body in segment order (feet, legs, torso, arms, head), helmet faceplate last. */
  model.setAssembly = (u) => {
    assembly.u = u; assembly.active = u < 1;
    if (!away) computeAway();
    const seen = new Set();
    for (let i = 0; i < rec.length; i++) {
      const r = rec[i], a = away[i], [s0, sp] = SEGS[r.seg];
      const st = s0 + sp * clamp(r.delay, 0, 1) * (r.delay > 0.95 ? 1.0 : 1);
      const p = clamp((u - st) / PART_DUR, 0, 1);
      if (u >= 1 || p >= 1) {
        if (!r.done) { r.done = true; r.m.visible = true; r.m.position.copy(r.home.p); r.m.quaternion.copy(r.home.q); r.m.scale.copy(r.home.s); if (assembly.active || u < 1) lock(r); }
        continue;
      }
      r.done = false;
      if (p <= 0) { r.m.visible = false; continue; }
      r.m.visible = true;
      const e = easeOutBack(p), inv = 1 - clamp(e, 0, 1.6);
      r.m.position.copy(r.home.p).addScaledVector(a.d, inv);
      _e.set(a.ax.x * a.spin * inv, a.ax.y * a.spin * inv, a.ax.z * a.spin * inv); _q.setFromEuler(_e);
      r.m.quaternion.copy(r.home.q).multiply(_q);
      r.m.scale.copy(r.home.s).multiplyScalar(0.25 + 0.75 * clamp(p * 1.4, 0, 1));
      void seen;
    }
    function lock(r) {
      if (assembly.locked.has(r.seg + ':' + Math.round(r.delay * 8))) return;
      assembly.locked.add(r.seg + ':' + Math.round(r.delay * 8));
      if (assembly.onLock) { r.m.getWorldPosition(_v); assembly.onLock(r.seg, _v, r.delay); }
    }
    if (u >= 1) { assembly.locked.clear(); }
  };
  model.cancelAssembly = () => { model.setAssembly(1); assembly.onLock = null; };

  // finish: snap to idle, remember the home transforms again (snap does not move meshes) and compute fly-in offsets
  model.snap();
  computeAway();
  return model;
}
