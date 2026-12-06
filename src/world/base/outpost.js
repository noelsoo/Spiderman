// Avengers Outpost (Singapore): a smaller base on a Marina Bay Financial Centre tower roof. A raised deck covers the roof clutter, a glass
// hangar holds the entrance, a landing pad juts out over the bay side and a free-standing "A" sign crowns it. Added after the city is
// built (no random numbers used), so the Singapore layout and random streams are unchanged.
import * as THREE from 'three';
import { Bucket } from '../geo.js';
import { addBox, emitBox } from '../sg/builders.js';
import { emblemA } from './tower.js';

const STEEL = [0.1, 0.11, 0.14], STEEL_L = [0.34, 0.37, 0.42];
const HDR_A = [1.15, 2.0, 3.5], HDR_W = [1.7, 1.6, 1.3];

export function buildAvengersOutpost(ctx) {
  // the roof: the tower of the Marina Bay Financial Centre nearest the bay's south shore
  let best = null, bd = 1e9;
  for (const s of ctx.specs) {
    if (s.h < 150) continue;
    const t = s.tiers[s.tiers.length - 1];
    if (t.x1 - t.x0 < 36 || t.z1 - t.z0 < 44) continue;
    const d = Math.hypot(s.cx + 150, s.cz - 245);
    if (d < bd) { bd = d; best = { s, t }; }
  }
  if (!best) return null;
  const { t } = best;
  const cx = (t.x0 + t.x1) / 2, yR = t.y1, yD = yR + 4;
  const trim = new Bucket();
  const night = (x, z) => ctx.chunks.bucket(x, z, 'white');
  const dx0 = t.x0 + 1.5, dx1 = t.x1 - 1.5, dz0 = t.z0 + 1.5, dz1 = t.z1 - 1.5;

  // ---- deck on pylons ----------------------------------------------------------------------------------------------------
  const wb = night(cx, dz0);
  wb.boxClosed(dx0, yD - 1.0, dz0, dx1, yD, dz1, 3, [0.2, 0.22, 0.27]);
  for (const x of [dx0 + 1.5, cx, dx1 - 1.5]) for (const z of [dz0 + 1.5, (dz0 + dz1) / 2, dz1 - 1.5]) wb.boxAll(x - 0.5, yR, z - 0.5, x + 0.5, yD - 1.0, z + 0.5, 1, STEEL);
  addBox(ctx, dx0, yD - 1.0, dz0, dx1, yD, dz1, 'roof', 'outpost_deck');
  trim.walls(dx0 - 0.1, yD - 0.35, dz0 - 0.1, dx1 + 0.1, yD, dz1 + 0.1, 1, 1, 0, HDR_A);

  // ---- landing pad cantilevered over the north (bay) edge ---------------------------------------------------------------------
  const padW = 26, padD = 24, px0 = cx - padW / 2, px1 = cx + padW / 2, pz1 = dz0, pz0 = dz0 - padD;
  wb.boxClosed(px0, yD - 2.6, pz0, px1, yD, pz1, 3, [0.24, 0.26, 0.3]);
  for (const sx of [px0 + 2, cx, px1 - 2]) wb.cylBetween([sx, yD - 2.6, pz0 + 1.2], [sx, yD - 30, pz1], 0.5, STEEL_L);
  trim.walls(px0, yD, pz0, px1, yD + 0.3, pz1, 1, 1, 0, HDR_A);
  for (const [lx, lz] of [[px0 + 0.8, pz0 + 0.8], [px1 - 0.8, pz0 + 0.8]]) {
    wb.boxAll(lx - 0.15, yD, lz - 0.15, lx + 0.15, yD + 2.2, lz + 0.15, 1, STEEL);
    trim.boxAll(lx - 0.35, yD + 2.2, lz - 0.35, lx + 0.35, yD + 2.9, lz + 0.35, 1, [0.4, 2.4, 6.0]);
  }
  addBox(ctx, px0, yD - 2.6, pz0, px1, yD, pz1, 'roof', 'outpost_pad');
  const padMat = new THREE.MeshStandardMaterial({ map: ctx.T.pad, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const decal = new THREE.Mesh(new THREE.PlaneGeometry(padW - 2, padD - 3), padMat);
  decal.rotation.x = -Math.PI / 2; decal.rotateZ(Math.PI); decal.position.set(cx, yD + 0.06, (pz0 + pz1) / 2 - 0.5);   // the A reads upright from the landing side
  ctx.group.add(decal);

  // ---- hangar (entrance) on the south half of the deck --------------------------------------------------------------------------
  const hx0 = cx - 15, hx1 = cx + 15, hz0 = dz0 + 18, hz1 = dz0 + 40, hy = yD + 11;
  emitBox(ctx, 'glassBlue', hx0, yD, hz0, hx1, hy, hz1, { id: 'outpost_hangar', type: 'building' });
  trim.walls(hx0 - 0.2, hy - 1.6, hz0 - 0.2, hx1 + 0.2, hy - 1.0, hz1 + 0.2, 1, 1, 0, HDR_A);
  const door = { x0: cx - 5, x1: cx + 5, z: hz0 - 0.15 };
  const lamp = ctx.chunks.bucket(cx, hz0, 'beacon');
  lamp.quad([door.x0, yD, door.z], [door.x1, yD, door.z], [door.x1, yD + 5, door.z], [door.x0, yD + 5, door.z], 0, 0, -1, 0, 0, 1, 1, HDR_W);
  // winding: the door faces the pad (-z): flip so it is visible from outside
  lamp.quad([door.x1, yD, door.z], [door.x0, yD, door.z], [door.x0, yD + 5, door.z], [door.x1, yD + 5, door.z], 0, 0, -1, 0, 0, 1, 1, HDR_W);
  wb.boxAll(door.x0 - 0.6, yD, hz0 - 0.5, door.x0, yD + 5.6, hz0, 1, STEEL); wb.boxAll(door.x1, yD, hz0 - 0.5, door.x1 + 0.6, yD + 5.6, hz0, 1, STEEL);
  wb.boxAll(door.x0 - 0.6, yD + 5, hz0 - 0.5, door.x1 + 0.6, yD + 5.6, hz0, 1, STEEL);

  // ---- the A: free-standing sign on the hangar roof, readable from the bay and from the city ----------------------------------------
  const aw = 22, ah = 30, ay = hy + 1.5, az = (hz0 + hz1) / 2;
  wb.boxAll(cx - aw / 2 + 1, hy, az - 0.4, cx - aw / 2 + 2.2, ay + 2, az + 0.4, 1, STEEL);
  wb.boxAll(cx + aw / 2 - 2.2, hy, az - 0.4, cx + aw / 2 - 1, ay + 2, az + 0.4, 1, STEEL);
  emblemA(trim, '-z', az - 0.5, cx, ay, aw, ah, HDR_A);        // faces the bay
  emblemA(trim, '+z', az + 0.5, cx, ay, aw, ah, HDR_A);        // faces the city
  addBox(ctx, cx - aw / 2 + 1, hy, az - 0.4, cx - aw / 2 + 2.2, ay + 2, az + 0.4, 'roof', 'outpost_post');
  addBox(ctx, cx + aw / 2 - 2.2, hy, az - 0.4, cx + aw / 2 - 1, ay + 2, az + 0.4, 'roof', 'outpost_post');
  // beacon mast
  wb.boxAll(cx - 0.4, ay + ah, az - 0.4, cx + 0.4, ay + ah + 10, az + 0.4, 1, STEEL_L);
  trim.boxAll(cx - 0.7, ay + ah + 10, az - 0.7, cx + 0.7, ay + ah + 12.4, az + 0.7, 1, [7, 0.4, 0.3]);

  // ---- emissive meshes ---------------------------------------------------------------------------------------------------------------------
  const trimMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  const trimMesh = new THREE.Mesh(trim.toGeometry(), trimMat);
  trimMesh.matrixAutoUpdate = false; trimMesh.name = 'outpost-trim';
  ctx.group.add(trimMesh);
  ctx.towerMat = trimMat;

  const padSpawn = new THREE.Vector3(cx, yD + 0.1, pz0 + 7);
  ctx.landmarks['Avengers Outpost'] = new THREE.Vector3(cx, ay + ah, az);
  ctx.landmarks['Avengers Pad'] = padSpawn.clone();
  const base = {
    id: 'avengers-outpost', name: 'Avengers Outpost', short: 'AVENGERS OUTPOST',
    iconPos: new THREE.Vector3(cx, 0, (t.z0 + t.z1) / 2), iconSize: [t.x1 - t.x0, t.z1 - t.z0],
    pad: { pos: padSpawn, yaw: Math.PI },
    padIds: ['outpost_pad'],
    doors: [
      { id: 'hangar', label: 'Enter Avengers Outpost', rect: [door.x0, door.x1, hz0 - 3.6, hz0 + 0.4], yMin: yD - 2, yMax: yD + 6, press: new THREE.Vector3(cx, yD + 0.1, hz0 - 2), auto: true },
    ],
    window: { cam: new THREE.Vector3(cx, yD + 14, pz0 - 4), look: new THREE.Vector3(cx + 330, yD - 60, pz0 - 120) },
  };
  ctx.baseSite = base;
  return base;
}
