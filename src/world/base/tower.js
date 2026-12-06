// Avengers Tower (New York): a tall glass-and-steel tower in the style of the MCU Avengers Tower.
// Stepped glass shafts, an asymmetric tapering crown (a tall west spine and a lower east shoulder), a big illuminated "A" emblem
// on the upper shaft, a cantilevered quinjet landing pad with a lit doorway, a glass lobby pavilion and lit floor bands.
// Everything is merged into the city's chunk buckets (no extra draw calls except one emissive trim mesh with its own day/night
// response) and uses no random numbers, so the city generator's random streams are untouched.
import * as THREE from 'three';
import { Bucket } from '../geo.js';
import { STYLES } from '../materials.js';
import { emitTier, addBox, farBox, colX, rowZ } from '../city.js';

const STEEL = [0.1, 0.11, 0.14];
const STEEL_L = [0.34, 0.37, 0.42];
const HDR_A = [1.15, 2.0, 3.5];      // the emblem and floor-band glow (blue-white)
const HDR_W = [0.85, 0.78, 0.6];      // warm doorway light

/** Quad with a computed outward normal (a, b, c, d counter-clockwise seen from outside). */
export function quadN(bk, a, b, c, d, u0, v0, u1, v1, col) {
  const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
  const nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0];
  const l = Math.hypot(nx, ny, nz) || 1;
  bk.quad(a, b, c, d, nx / l, ny / l, nz / l, u0, v0, u1, v1, col);
}

/** Rectangular frustum (tapering prism): four sloped glass faces + a flat roof. bot / top = [x0, x1, z0, z1]. */
function frustum(ctx, style, bot, top, y0, y1, id, o = {}) {
  const st = o.st, cx = (bot[0] + bot[1]) / 2, cz = (bot[2] + bot[3]) / 2;
  const b = ctx.chunks.bucket(cx, cz, st.mat);
  const [bx0, bx1, bz0, bz1] = bot, [tx0, tx1, tz0, tz1] = top;
  const v0 = y0 / st.th, v1 = y1 / st.th, tw = st.tw, uo = o.uOff || 0;
  const w0 = (bx1 - bx0) / tw, w1 = (bz1 - bz0) / tw;
  quadN(b, [bx0, y0, bz1], [bx1, y0, bz1], [tx1, y1, tz1], [tx0, y1, tz1], uo, v0, uo + w0, v1, o.col);
  quadN(b, [bx1, y0, bz0], [bx0, y0, bz0], [tx0, y1, tz0], [tx1, y1, tz0], uo, v0, uo + w0, v1, o.col);
  quadN(b, [bx1, y0, bz1], [bx1, y0, bz0], [tx1, y1, tz0], [tx1, y1, tz1], uo, v0, uo + w1, v1, o.col);
  quadN(b, [bx0, y0, bz0], [bx0, y0, bz1], [tx0, y1, tz1], [tx0, y1, tz0], uo, v0, uo + w1, v1, o.col);
  ctx.chunks.bucket(cx, cz, 'roof').top(tx0, tz0, tx1, tz1, y1, 8, [0.85, 0.85, 0.85]);
  // physics + far LOD follow the taper in short steps, inset to the narrower end of each step so the visual skin is never inside the box
  const n = o.steps || 6;
  for (let k = 0; k < n; k++) {
    const t0 = k / n, t1 = (k + 1) / n;
    const lerp = (a, c, t) => a + (c - a) * t;
    const r = [lerp(bx0, tx0, t1), lerp(bx1, tx1, t1), lerp(bz0, tz0, t1), lerp(bz1, tz1, t1)];
    const ya = lerp(y0, y1, t0), yb = lerp(y0, y1, t1);
    addBox(ctx, r[0], ya, r[2], r[1], yb, r[3], 'building', `${id}${k}`);
    const m = [lerp(bx0, tx0, (t0 + t1) / 2), lerp(bx1, tx1, (t0 + t1) / 2), lerp(bz0, tz0, (t0 + t1) / 2), lerp(bz1, tz1, (t0 + t1) / 2)];
    farBox(ctx, m[0], ya, m[2], m[1], yb, m[3], o.tint);
  }
}

/** The big stylised "A": two slanted legs and a crossbar, flat on a face. face = '+z' | '-z' | '+x' | '-x' (the way the face points),
 *  f = the face plane coordinate, c = centre along the face. Lateral axis = the viewer's right as seen from outside. */
export function emblemA(bk, face, f, c, y0, w, h, col) {
  const at = (lat, y) => (face === '+z' ? [c + lat, y, f] : face === '-z' ? [c - lat, y, f] : face === '+x' ? [f, y, c - lat] : [f, y, c + lat]);
  const n = face === '+z' ? [0, 0, 1] : face === '-z' ? [0, 0, -1] : face === '+x' ? [1, 0, 0] : [-1, 0, 0];
  const quad = (bl, br, tr, tl) => bk.quad(at(...bl), at(...br), at(...tr), at(...tl), n[0], n[1], n[2], 0, 0, 1, 1, col);
  const hw = w / 2, leg = w * 0.3, top = y0 + h, ap = w * 0.1;
  quad([-hw, y0], [-hw + leg, y0], [ap, top], [-ap, top]);                 // left leg
  quad([hw - leg, y0], [hw, y0], [ap, top], [-ap, top]);                   // right leg
  const xl = (u) => (-hw + leg) + (ap - (-hw + leg)) * u, xr = (u) => (hw - leg) + (-ap - (hw - leg)) * u;
  const u0 = 0.2, u1 = 0.36;                                               // crossbar between the legs
  quad([xl(u0) - 0.5, y0 + h * u0], [xr(u0) + 0.5, y0 + h * u0], [xr(u1) + 0.5, y0 + h * u1], [xl(u1) - 0.5, y0 + h * u1]);
}

export function buildAvengersTower(ctx) {
  const tx = colX(3), tz = rowZ(4);            // block (3, 4): between the 3rd / 4th avenues, Midtown
  const stSteel = STYLES.glassSteel, stBlue = STYLES.glassBlue;
  const tint = { steel: [0.5, 0.58, 0.7], blue: [0.36, 0.52, 0.84] };
  const trim = ctx.baseGlow = new Bucket();    // emissive trim: bands, emblem, beacons (one mesh, day / night scaled)
  const lampW = new Bucket();                  // constant warm lights (doorways)

  // ---- shafts ------------------------------------------------------------------------------------------------------
  const rects = [
    { n: 'avengers0', st: 'glassSteel', x0: tx - 33, x1: tx + 33, z0: tz - 21, z1: tz + 21, y0: 0, y1: 30 },
    { n: 'avengers1', st: 'glassBlue', x0: tx - 27, x1: tx + 27, z0: tz - 19, z1: tz + 19, y0: 30, y1: 110 },
    { n: 'avengers2', st: 'glassBlue', x0: tx - 25, x1: tx + 21, z0: tz - 16, z1: tz + 16, y0: 110, y1: 190 },
    { n: 'avengers3', st: 'glassSteel', x0: tx - 25, x1: tx + 15, z0: tz - 14, z1: tz + 14, y0: 190, y1: 252 },
  ];
  rects.forEach((r, n) => {
    emitTier(ctx, r.st, r.x0, r.y0, r.z0, r.x1, r.y1, r.z1, { id: r.n, type: 'building', uOff: 0.25 * n });
    if (n >= 1) {
      // lit floor bands every six floors, plus a bright crown line on the setback
      for (let y = r.y0 + 10.8; y < r.y1 - 6; y += 21.6) trim.walls(r.x0 - 0.18, y, r.z0 - 0.18, r.x1 + 0.18, y + 0.55, r.z1 + 0.18, 1, 1, 0, [1.7, 2.7, 4.0]);
      trim.walls(r.x0 - 0.3, r.y1 - 2.2, r.z0 - 0.3, r.x1 + 0.3, r.y1 - 1.4, r.z1 + 0.3, 1, 1, 0, HDR_A);
      // dark steel fins up the faces (visual only): three on the long faces, two on the short ones
      const fb = ctx.chunks.bucket(tx, tz, 'street');
      const fin = 0.45, wd = r.x1 - r.x0, dp = r.z1 - r.z0;
      for (const f of [0.2, 0.5, 0.8]) for (const zz of [r.z0 - fin, r.z1]) fb.boxAll(r.x0 + wd * f - 0.5, r.y0, zz, r.x0 + wd * f + 0.5, r.y1, zz + fin, 2, STEEL);
      for (const f of [0.33, 0.66]) for (const xx of [r.x0 - fin, r.x1]) fb.boxAll(xx, r.y0, r.z0 + dp * f - 0.5, xx + fin, r.y1, r.z0 + dp * f + 0.5, 2, STEEL);
      // pale lit spandrel stripes between the fins
      for (const f of [0.35, 0.65]) trim.boxAll(r.x0 + wd * f - 0.12, r.y0 + 2, r.z1 + 0.02, r.x0 + wd * f + 0.12, r.y1 - 3, r.z1 + 0.14, 1, [1.0, 1.7, 2.6]);
    }
  });
  // shoulder ledge where the west shaft rises out of the east roof: a glowing step line
  const t3 = rects[3];
  trim.walls(t3.x0 - 0.3, 189.2, t3.z0 - 0.3, t3.x1 + 0.3, 190.0, t3.z1 + 0.3, 1, 1, 0, HDR_A);

  // ---- asymmetric tapering crown --------------------------------------------------------------------------------------
  // west spine: tall, leans toward the north-west; east shoulder: lower and narrower, so the skyline is lopsided
  const y3 = 252;
  frustum(ctx, 'glassBlue', [t3.x0, t3.x0 + 30, tz - 12, tz + 8], [t3.x0 + 7, t3.x0 + 21, tz - 8, tz - 2], y3, 322, 'avengers_crown',
    { st: stBlue, tint: tint.blue, steps: 7, uOff: 0.3 });
  frustum(ctx, 'glassSteel', [t3.x0 + 28, t3.x1, tz - 14, tz + 10], [t3.x0 + 31, t3.x1 - 3, tz - 9, tz + 2], y3, 298, 'avengers_wing',
    { st: stSteel, tint: tint.steel, steps: 5, uOff: 0.1 });
  // crown rings: glow lines where the spine and wing taper
  const spine = (y) => { const t = (y - y3) / (322 - y3), l = (a, c) => a + (c - a) * t; return [l(t3.x0, t3.x0 + 7), l(t3.x0 + 30, t3.x0 + 21), l(tz - 12, tz - 8), l(tz + 8, tz - 2)]; };
  for (const yy of [280, 296, 311]) {
    const [x0, x1, z0, z1] = spine(yy + 0.5);
    trim.walls(x0 - 0.25, yy, z0 - 0.25, x1 + 0.25, yy + 0.5, z1 + 0.25, 1, 1, 0, HDR_A);
  }
  // masts with red aircraft beacons
  const mx = t3.x0 + 14, mz = tz - 5;
  const mb = ctx.chunks.bucket(mx, mz, 'street');
  mb.boxAll(mx - 0.7, 322, mz - 0.7, mx + 0.7, 360, mz + 0.7, 2, STEEL_L);
  mb.boxAll(mx - 1.6, 322, mz - 1.6, mx + 1.6, 327, mz + 1.6, 2, STEEL_L);
  addBox(ctx, mx - 0.7, 322, mz - 0.7, mx + 0.7, 360, mz + 0.7, 'prop', 'avengers_spire');
  trim.boxAll(mx - 0.9, 360, mz - 0.9, mx + 0.9, 363.4, mz + 0.9, 1, [7, 0.4, 0.3]);
  const wx = t3.x0 + 33, wz = tz - 3;
  mb.boxAll(wx - 0.45, 298, wz - 0.45, wx + 0.45, 322, wz + 0.45, 2, STEEL_L);
  addBox(ctx, wx - 0.45, 298, wz - 0.45, wx + 0.45, 322, wz + 0.45, 'prop', 'avengers_mast2');
  trim.boxAll(wx - 0.7, 322, wz - 0.7, wx + 0.7, 324.6, wz + 0.7, 1, [7, 0.4, 0.3]);
  farBox(ctx, mx - 1, 322, mz - 1, mx + 1, 360, mz + 1, [0.55, 0.58, 0.64]);

  // ---- the "A" emblem ----------------------------------------------------------------------------------------------------
  // centred on each face of the upper shaft, just below the crown
  const ex = (t3.x0 + t3.x1) / 2, ez = tz;
  emblemA(trim, '+z', t3.z1 + 0.28, ex, 205, 21, 32, HDR_A);
  emblemA(trim, '-z', t3.z0 - 0.28, ex, 205, 21, 32, HDR_A);
  emblemA(trim, '+x', t3.x1 + 0.28, ez, 207, 17, 26, HDR_A);
  emblemA(trim, '-x', t3.x0 - 0.28, ez, 207, 17, 26, HDR_A);
  // AVENGERS wordmark (additive sign texture) above the south emblem and on the street-facing podium
  const sb = ctx.signBucket, o = 0.35;
  let sw = 34, sh = sw / 4;
  const sy = 239.5;
  sb.quad([ex - sw / 2, sy, t3.z1 + o], [ex + sw / 2, sy, t3.z1 + o], [ex + sw / 2, sy + sh, t3.z1 + o], [ex - sw / 2, sy + sh, t3.z1 + o], 0, 0, 1, 0, 0, 1, 1);
  sb.quad([ex + sw / 2, sy, t3.z0 - o], [ex - sw / 2, sy, t3.z0 - o], [ex - sw / 2, sy + sh, t3.z0 - o], [ex + sw / 2, sy + sh, t3.z0 - o], 0, 0, -1, 0, 0, 1, 1);
  sw = 22; sh = sw / 4;
  sb.quad([t3.x1 + o, sy, ez + sw / 2], [t3.x1 + o, sy, ez - sw / 2], [t3.x1 + o, sy + sh, ez - sw / 2], [t3.x1 + o, sy + sh, ez + sw / 2], 1, 0, 0, 0, 0, 1, 1);
  sb.quad([t3.x0 - o, sy, ez - sw / 2], [t3.x0 - o, sy, ez + sw / 2], [t3.x0 - o, sy + sh, ez + sw / 2], [t3.x0 - o, sy + sh, ez - sw / 2], -1, 0, 0, 0, 0, 1, 1);

  // ---- landing pad (quinjet deck) cantilevered off the south face of the third shaft ----------------------------------------
  const r2 = rects[2];
  const padY = 185, padX0 = tx - 19, padX1 = tx + 15, padZ0 = r2.z1, padZ1 = r2.z1 + 26, padCx = (padX0 + padX1) / 2;
  const pb = ctx.chunks.bucket(padCx, padZ1, 'street');
  pb.boxClosed(padX0, padY - 3, padZ0, padX1, padY, padZ1, 3, [0.24, 0.26, 0.3]);
  pb.boxClosed(padX0 + 3, padY - 6.5, padZ0, padX1 - 3, padY - 3, padZ1 - 9, 3, [0.18, 0.2, 0.24]);                   // deep girder under the root
  for (const sx of [padX0 + 2, padCx, padX1 - 2]) pb.cylBetween([sx, padY - 3, padZ1 - 1.2], [sx, padY - 46, padZ0], 0.55, STEEL_L);   // struts back to the shaft
  // glowing edge, wing-tip lights, approach lights on the deck
  trim.walls(padX0, padY, padZ0, padX1, padY + 0.3, padZ1, 1, 1, 0, HDR_A);
  for (const [lx, lz] of [[padX0 + 0.8, padZ1 - 0.8], [padX1 - 0.8, padZ1 - 0.8], [padX0 + 0.8, padZ0 + 4], [padX1 - 0.8, padZ0 + 4]]) {
    pb.boxAll(lx - 0.15, padY, lz - 0.15, lx + 0.15, padY + 2.2, lz + 0.15, 1, STEEL);
    trim.boxAll(lx - 0.35, padY + 2.2, lz - 0.35, lx + 0.35, padY + 2.9, lz + 0.35, 1, [0.4, 2.4, 6.0]);
  }
  for (let k = 0; k < 5; k++) trim.boxAll(padCx - 0.3, padY + 0.02, padZ0 + 5 + k * 4, padCx + 0.3, padY + 0.2, padZ0 + 6 + k * 4, 1, [3.0, 3.0, 1.2]);  // centre-line lights
  addBox(ctx, padX0, padY - 3, padZ0, padX1, padY, padZ1, 'roof', 'avengers_pad');
  addBox(ctx, padX0 + 3, padY - 6.5, padZ0, padX1 - 3, padY - 3, padZ1 - 9, 'roof', 'avengers_pad_gird');
  farBox(ctx, padX0, padY - 3, padZ0, padX1, padY, padZ1, [0.5, 0.52, 0.56]);
  const padMat = new THREE.MeshStandardMaterial({ map: ctx.T.pad, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const decal = new THREE.Mesh(new THREE.PlaneGeometry(26, 20), padMat);
  decal.rotation.x = -Math.PI / 2;
  decal.position.set(padCx, padY + 0.06, (padZ0 + padZ1) / 2 + 2);
  decal.receiveShadow = true;
  ctx.group.add(decal);
  // doorway into the tower, behind the pad: warm light spilling out of a dark frame
  const dx0 = padCx - 5, dx1 = padCx + 5, dz = padZ0 + 0.12;
  lampW.quad([dx0, padY, dz], [dx1, padY, dz], [dx1, padY + 4.6, dz], [dx0, padY + 4.6, dz], 0, 0, 1, 0, 0, 1, 1, HDR_W);
  const fr = ctx.chunks.bucket(padCx, dz, 'street');
  fr.boxAll(dx0 - 0.7, padY, dz - 0.05, dx0, padY + 5.3, dz + 0.5, 1, STEEL); fr.boxAll(dx1, padY, dz - 0.05, dx1 + 0.7, padY + 5.3, dz + 0.5, 1, STEEL);
  fr.boxAll(dx0 - 0.7, padY + 4.6, dz - 0.05, dx1 + 0.7, padY + 5.3, dz + 0.3, 1, STEEL);
  trim.boxAll(dx0 - 0.7, padY + 5.3, dz - 0.05, dx1 + 0.7, padY + 5.7, dz + 0.1, 1, HDR_A);

  // ---- lobby pavilion on the street face --------------------------------------------------------------------------------------
  const pv = { x0: tx - 10, x1: tx + 10, z0: rects[0].z1, z1: rects[0].z1 + 4.2 };
  const lb = ctx.chunks.bucket(tx, pv.z1, 'street');
  lb.boxClosed(pv.x0, 0, pv.z0, pv.x1, 8.4, pv.z1, 3, [0.16, 0.18, 0.22]);
  lb.boxClosed(pv.x0 - 3, 8.4, pv.z0, pv.x1 + 3, 9.4, pv.z1 + 1.6, 3, [0.28, 0.3, 0.35]);             // canopy slab
  const fz = pv.z1 + 0.06;
  for (const [a, b] of [[pv.x0 + 1, tx - 0.5], [tx + 0.5, pv.x1 - 1]]) lampW.quad([a, 0.4, fz], [b, 0.4, fz], [b, 6.2, fz], [a, 6.2, fz], 0, 0, 1, 0, 0, 1, 1, HDR_W);   // two lit door leaves
  lb.boxAll(tx - 0.5, 0, pv.z1, tx + 0.5, 6.4, pv.z1 + 0.2, 1, STEEL);
  trim.boxAll(pv.x0 - 3, 9.4, pv.z1 + 1.6 - 0.2, pv.x1 + 3, 9.9, pv.z1 + 1.6, 1, HDR_A);
  trim.boxAll(pv.x0, 8.1, pv.z1 - 0.01, pv.x1, 8.4, pv.z1 + 0.15, 1, [1.4, 2.4, 3.8]);
  addBox(ctx, pv.x0, 0, pv.z0, pv.x1, 8.4, pv.z1, 'building', 'avengers_lobby');
  addBox(ctx, pv.x0 - 3, 8.4, pv.z0, pv.x1 + 3, 9.4, pv.z1 + 1.6, 'building', 'avengers_canopy');
  farBox(ctx, pv.x0 - 3, 0, pv.z0, pv.x1 + 3, 9.4, pv.z1 + 1.6, [0.5, 0.58, 0.7]);
  // wordmark over the doors
  const sw2 = 26, sh2 = sw2 / 4, sy2 = 11.5, zz = rects[0].z1 + 0.35;
  sb.quad([tx - sw2 / 2, sy2, zz], [tx + sw2 / 2, sy2, zz], [tx + sw2 / 2, sy2 + sh2, zz], [tx - sw2 / 2, sy2 + sh2, zz], 0, 0, 1, 0, 0, 1, 1);
  // podium base plinth line
  trim.walls(rects[0].x0 - 0.2, 29.2, rects[0].z0 - 0.2, rects[0].x1 + 0.2, 30, rects[0].z1 + 0.2, 1, 1, 0, HDR_A);

  // ---- emissive meshes (global: always drawn, so the emblem shows from across the city) --------------------------------------
  const trimMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: true, fog: true });
  const trimMesh = new THREE.Mesh(trim.toGeometry(), trimMat);
  trimMesh.matrixAutoUpdate = false; trimMesh.frustumCulled = true; trimMesh.name = 'avengers-trim';
  ctx.group.add(trimMesh);
  ctx.towerMat = trimMat;
  const lampMesh = new THREE.Mesh(lampW.toGeometry(), new THREE.MeshBasicMaterial({ vertexColors: true }));
  lampMesh.matrixAutoUpdate = false; lampMesh.name = 'avengers-doors';
  ctx.group.add(lampMesh);

  // ---- data for the base system / HUD ---------------------------------------------------------------------------------------------
  ctx.landmarks['Avengers Tower'] = new THREE.Vector3(tx, 340, tz);       // block centre: the campaign's "towerBase" snaps to the nearest corner from here
  ctx.landmarks['Avengers Pad'] = new THREE.Vector3(padCx, padY + 0.05, (padZ0 + padZ1) / 2 + 4);
  const base = {
    id: 'avengers-tower', name: 'Avengers Tower', mapName: 'Avengers Tower', short: 'AVENGERS TOWER',
    iconPos: new THREE.Vector3(tx, 0, tz), iconSize: [66, 42],
    pad: { pos: new THREE.Vector3(padCx, padY + 0.1, padZ0 + 15), yaw: 0 },             // where heroes land when they leave the base (facing out over the street)
    doors: [
      { id: 'lobby', label: 'Enter Avengers Tower', rect: [tx - 8, tx + 8, pv.z1 - 0.3, pv.z1 + 3.4], yMin: -1, yMax: 5, press: new THREE.Vector3(tx, 0.2, pv.z1 + 1.6), auto: true },
      { id: 'pad', label: 'Enter Avengers Tower', rect: [padCx - 6, padCx + 6, padZ0 - 0.4, padZ0 + 3.4], yMin: padY - 2, yMax: padY + 6, press: new THREE.Vector3(padCx, padY + 0.1, padZ0 + 2), auto: true },
    ],
    padIds: ['avengers_pad'],
    towerTop: new THREE.Vector3(mx, 330, mz),
    window: { cam: new THREE.Vector3(padCx, padY + 18, padZ1 + 6), look: new THREE.Vector3(padCx + 60, padY - 18, padZ1 + 400) },   // where the base window backdrop is rendered from
  };
  ctx.baseSite = base;
  return base;
}
