// The Avengers base interior: a compact hub built once, far above the map (no game object ever goes there on its own).
//
//   south wall   lift doors (leave the base), save terminal, briefing screens
//   centre       holo-table (mission board + fast travel) under a projected cone of light
//   north wall   a big panoramic window looking out over the city (a snapshot of the real city, see camp.js) with the hero lineup in front of it
//   west wall    armoury: Iron Man suit cases + weapon rack      south-west: parked quinjet
//   east wall    medical bay: two scanner beds
//
// Everything is merged into a handful of meshes (about a dozen draw calls) with vertex colours, plus a few canvas textures.
// Local coordinates: origin at the middle of the floor, +x east, +z south (towards the lift doors), +y up. The room is 44 x 30 x 9.5 m.
import * as THREE from 'three';
import { Bucket, mulberry32 } from '../geo.js';
import { WEAPONS } from '../../weapons/defs.js';

export const ROOM = { hx: 22, hz: 15, h: 9.5 };
const STEEL = [0.08, 0.095, 0.125], STEEL_L = [0.19, 0.215, 0.26], STEEL_D = [0.04, 0.05, 0.065], WHITE = [0.82, 0.86, 0.9];
const CYAN = [0.6, 1.9, 2.8], BLUE = [0.5, 1.2, 2.6], GREEN = [0.5, 2.4, 1.2], ORANGE = [2.8, 1.5, 0.4], WARM = [2.2, 1.9, 1.4];

const cv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d', { willReadFrequently: true })]; };
const tex = (c, srgb = true) => { const t = new THREE.CanvasTexture(c); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 4; return t; };

/** hero figure recipes for the lineup (visual only; colours are [r, g, b] 0..1) */
export const FIGURES = [
  { id: 'spiderman', name: 'SPIDER-MAN', body: [0.75, 0.07, 0.09], accent: [0.08, 0.16, 0.55], head: [0.75, 0.07, 0.09], eye: [2, 2, 2] },
  { id: 'ironman', name: 'IRON MAN', body: [0.62, 0.05, 0.06], accent: [0.85, 0.62, 0.14], head: [0.85, 0.62, 0.14], eye: [0.6, 2.2, 3], chest: [0.8, 2.4, 3.4] },
  { id: 'hulk', name: 'HULK', body: [0.22, 0.58, 0.2], accent: [0.33, 0.2, 0.46], head: [0.22, 0.58, 0.2], s: 1.38, wide: 1.55 },
  { id: 'thor', name: 'THOR', body: [0.14, 0.16, 0.22], accent: [0.62, 0.08, 0.08], head: [0.8, 0.62, 0.5], hair: [0.85, 0.7, 0.25], cape: [0.62, 0.08, 0.08], s: 1.1, wide: 1.15 },
  { id: 'wolverine', name: 'WOLVERINE', body: [0.9, 0.72, 0.1], accent: [0.08, 0.16, 0.5], head: [0.08, 0.16, 0.5], s: 0.92, wide: 1.1 },
  { id: 'captain', name: 'CAPTAIN AMERICA', body: [0.08, 0.16, 0.5], accent: [0.8, 0.8, 0.84], head: [0.08, 0.16, 0.5], shield: [0.7, 0.08, 0.1] },
  { id: 'hawkeye', name: 'HAWKEYE', body: [0.3, 0.14, 0.45], accent: [0.08, 0.06, 0.1], head: [0.8, 0.62, 0.5], hair: [0.25, 0.18, 0.1] },
  { id: 'scarlet', name: 'SCARLET WITCH', body: [0.6, 0.05, 0.16], accent: [0.28, 0.03, 0.08], head: [0.8, 0.62, 0.5], hair: [0.35, 0.14, 0.07], cape: [0.4, 0.04, 0.1], aura: [2.4, 0.3, 0.5] },
  { id: 'venom', name: 'VENOM', body: [0.04, 0.04, 0.05], accent: [0.01, 0.01, 0.02], head: [0.04, 0.04, 0.05], eye: [2.6, 2.6, 2.6], s: 1.28, wide: 1.45 },
  { id: 'carnage', name: 'CARNAGE', body: [0.55, 0.03, 0.04], accent: [0.04, 0.02, 0.03], head: [0.55, 0.03, 0.04], eye: [2.6, 2.6, 2.6], s: 1.1, wide: 0.95 },
  { id: 'antivenom', name: 'ANTI-VENOM', body: [0.88, 0.9, 0.94], accent: [0.55, 0.58, 0.64], head: [0.88, 0.9, 0.94], eye: [0.9, 1.8, 2.8], s: 1.28, wide: 1.45 },
];

export class Interior {
  constructor(game, origin, opts = {}) {
    this.game = game;
    this.title = opts.title ?? 'AVENGERS TOWER';
    this.origin = origin.clone();
    this.group = new THREE.Group();
    this.group.position.copy(origin);
    this.group.visible = true;
    this.boxes = [];
    this.zones = {};
    this.anim = [];
    this.t = 0;
    this.windowMesh = null;
    this._rng = mulberry32(7771);
  }

  // ---------------------------------------------------------------------------------------------------------- physics helper
  box(id, x0, y0, z0, x1, y1, z1) {
    const o = this.origin;
    const b = this.game.physics.addBox(new THREE.Vector3(o.x + x0, o.y + y0, o.z + z0), new THREE.Vector3(o.x + x1, o.y + y1, o.z + z1), { type: 'base', id, height: o.y + y1 });
    this.boxes.push(b);
    return b;
  }

  build() {
    const R = ROOM, rng = this._rng;
    const solid = new Bucket(), glow = new Bucket(), holo = new Bucket(), mannequin = new Bucket();
    const labels = this._labelAtlas(), screens = this._screenAtlas();
    const labelB = new Bucket(), screenB = new Bucket();
    this._tex = { labels, screens };

    // ---- shell --------------------------------------------------------------------------------------------------------------
    const { hx, hz, h } = R;
    // physics: floor slab + ceiling + four walls (solid, thick enough that nothing tunnels)
    this.box('base_floor', -hx - 3, -3, -hz - 3, hx + 3, 0, hz + 3);
    this.box('base_ceiling', -hx - 3, h, -hz - 3, hx + 3, h + 2, hz + 3);
    this.box('base_wall_n', -hx - 3, 0, -hz - 3, hx + 3, h, -hz);
    this.box('base_wall_s', -hx - 3, 0, hz, hx + 3, h, hz + 3);
    this.box('base_wall_w', -hx - 3, 0, -hz, -hx, h, hz);
    this.box('base_wall_e', hx, 0, -hz, hx + 3, h, hz);
    // visuals
    solid.boxClosed(-hx - 1, h, -hz - 1, hx + 1, h + 1, hz + 1, 4, STEEL_D);                         // ceiling slab (underside seen from inside)
    // north wall with the panoramic window opening (x -17..17, y 1.2..7.6)
    const WX = 17, WY0 = 1.2, WY1 = 7.6;
    solid.boxClosed(-hx - 1, 0, -hz - 1, -WX, h, -hz + 0.6, 4, STEEL);
    solid.boxClosed(WX, 0, -hz - 1, hx + 1, h, -hz + 0.6, 4, STEEL);
    solid.boxClosed(-WX, 0, -hz - 1, WX, WY0, -hz + 0.6, 4, STEEL);
    solid.boxClosed(-WX, WY1, -hz - 1, WX, h, -hz + 0.6, 4, STEEL);
    // mullions + sill rail
    for (let x = -WX; x <= WX + 0.01; x += 34 / 6) solid.boxAll(x - 0.18, WY0, -hz + 0.1, x + 0.18, WY1, -hz + 0.5, 1, STEEL_L);
    glow.boxAll(-WX, WY0 + 0.0, -hz + 0.55, WX, WY0 + 0.12, -hz + 0.7, 1, BLUE);
    glow.boxAll(-WX, WY1 - 0.12, -hz + 0.55, WX, WY1, -hz + 0.7, 1, BLUE);
    // south / west / east walls
    solid.boxClosed(-hx - 1, 0, hz - 0.6, hx + 1, h, hz + 1, 4, STEEL);
    solid.boxClosed(-hx - 1, 0, -hz - 1, -hx + 0.6, h, hz + 1, 4, STEEL);
    solid.boxClosed(hx - 0.6, 0, -hz - 1, hx + 1, h, hz + 1, 4, STEEL);
    // wall pilasters with vertical light blades (every 8 m on the long walls)
    for (let x = -16; x <= 16; x += 8) {
      solid.boxAll(x - 0.5, 0, hz - 1.1, x + 0.5, h, hz - 0.6, 1, STEEL_L);
      glow.boxAll(x - 0.08, 0.3, hz - 1.15, x + 0.08, h - 0.3, hz - 1.1, 1, CYAN);
    }
    for (let z = -9; z <= 9; z += 6) for (const sx of [-1, 1]) {
      const wx = sx * (hx - 0.6);
      solid.boxAll(sx > 0 ? wx - 0.5 : wx, 0, z - 0.5, sx > 0 ? wx : wx + 0.5, h, z + 0.5, 1, STEEL_L);
      glow.boxAll(sx > 0 ? wx - 0.55 : wx + 0.5, 0.3, z - 0.08, sx > 0 ? wx - 0.5 : wx + 0.55, h - 0.3, z + 0.08, 1, CYAN);
    }
    // floor-level LED skirting and ceiling light panels
    for (const [x0, z0, x1, z1] of [[-hx + 0.6, -hz + 0.6, hx - 0.6, -hz + 0.75], [-hx + 0.6, hz - 0.75, hx - 0.6, hz - 0.6], [-hx + 0.6, -hz + 0.75, -hx + 0.75, hz - 0.75], [hx - 0.75, -hz + 0.75, hx - 0.6, hz - 0.75]]) glow.boxAll(x0, 0.02, z0, x1, 0.1, z1, 1, BLUE);
    for (let ix = -3; ix <= 3; ix++) for (let iz = -2; iz <= 2; iz++) {
      const cx = ix * 5.6, cz = iz * 5.6;
      if (Math.abs(ix) === 3 && Math.abs(iz) === 2) continue;
      glow.quad([cx - 2, h - 0.02, cz + 0.55], [cx + 2, h - 0.02, cz + 0.55], [cx + 2, h - 0.02, cz - 0.55], [cx - 2, h - 0.02, cz - 0.55], 0, -1, 0, 0, 0, 1, 1, [1.7, 1.8, 2.0]);
    }
    for (let ix = -4; ix <= 4; ix++) solid.boxAll(ix * 5.6 - 0.35 + 2.8, h - 0.6, -hz + 0.6, ix * 5.6 + 0.35 + 2.8, h, hz - 0.6, 1, STEEL);    // ceiling ribs

    // ---- floor ---------------------------------------------------------------------------------------------------------------
    const floorTex = this._floorTexture();
    const floorMat = new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.38, metalness: 0.55, envMapIntensity: 0.9 });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(hx * 2, hz * 2), floorMat);
    floor.rotation.x = -Math.PI / 2; floor.position.y = 0.005; floor.receiveShadow = true;
    this.group.add(floor);

    // ---- window backdrop (texture assigned by the base camp each time you come in) -------------------------------------------
    this.windowMat = new THREE.MeshBasicMaterial({ color: 0x223044, toneMapped: true, fog: false });
    const win = new THREE.Mesh(new THREE.PlaneGeometry(WX * 2 + 0.4, WY1 - WY0 + 0.2), this.windowMat);
    win.position.set(0, (WY0 + WY1) / 2, -hz + 0.05);
    this.windowMesh = win; this.group.add(win);
    this.windowAspect = (WX * 2) / (WY1 - WY0);

    // ---- holo table (mission board / fast travel) ---------------------------------------------------------------------------------
    const TX = 0, TZ = 2;
    solid.cylV(TX, 0, TZ, 2.9, 0.35, 24, STEEL_D, 3.2);
    solid.cylV(TX, 0.35, TZ, 1.0, 0.7, 12, STEEL_L, 1.3);
    solid.cylV(TX, 1.05, TZ, 3.35, 0.22, 28, STEEL, 3.5);
    glow.disc(TX, TZ, 3.3, 1.285, 28, [0.2, 0.7, 1.1]);
    for (let a = 0; a < 16; a++) {
      const an = (a / 16) * Math.PI * 2, nx = Math.sin(an), nz = Math.cos(an);
      glow.boxXf(TX + nx * 3.45, 1.15, TZ + nz * 3.45, 0.45, 0.07, 0.12, an, CYAN);
    }
    this.box('base_holo', TX - 3.3, 0, TZ - 3.3, TX + 3.3, 1.28, TZ + 3.3);
    // floor ring under it
    glow.disc(TX, TZ, 4.9, 0.012, 40, [0.04, 0.16, 0.26]);
    glow.disc(TX, TZ, 4.1, 0.014, 40, [0.02, 0.07, 0.12]);
    this.zones.holo = { cx: TX, cz: TZ, r: 5.6 };

    // holographic city above the table (additive, rotates)
    const hb = new Bucket();
    for (let i = 0; i < 150; i++) {
      const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * 2.5;
      const bw = 0.12 + rng() * 0.18, bh = 0.06 + Math.pow(rng(), 2.2) * 0.62, x = Math.cos(a) * r, z = Math.sin(a) * r;
      hb.boxAll(x - bw / 2, 0, z - bw / 2, x + bw / 2, bh, z + bw / 2, 1, [0.1, 0.55 + rng() * 0.4, 1.0]);
    }
    hb.boxAll(-0.55, 0, 0.1, -0.1, 1.5, 0.55, 1, ORANGE);                         // the tower, picked out in gold
    hb.boxAll(-0.45, 1.5, 0.2, -0.22, 1.85, 0.43, 1, ORANGE);
    this.holoCity = new THREE.Mesh(hb.toGeometry(), new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.holoCity.position.set(TX, 1.5, TZ);
    this.group.add(this.holoCity);
    const ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 1.1, 1.8), transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.holoRings = [];
    for (const r of [2.7, 2.2]) {
      const m = new THREE.Mesh(new THREE.RingGeometry(r - 0.04, r, 64), ringMat);
      m.rotation.x = -Math.PI / 2; m.position.set(TX, 1.42, TZ); this.group.add(m); this.holoRings.push(m);
    }
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 0.9, 8, 28, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.1, 0.45, 0.8), transparent: true, opacity: 0.06, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    cone.position.set(TX, 1.3 + 4, TZ); this.group.add(cone);

    // ---- hero lineup in front of the window ---------------------------------------------------------------------------------------
    const LZ = -11.6;
    FIGURES.forEach((f, i) => {
      const x = -15 + i * 3;
      solid.cylV(x, 0, LZ, 1.05, 0.38, 16, STEEL_L, 0.95);
      glow.disc(x, LZ, 1.12, 0.012, 20, [0.05, 0.12, 0.2]);
      const col = f.body[0] + f.body[1] + f.body[2] < 0.4 ? [0.8, 0.8, 0.9] : f.body.map((v) => Math.min(2.4, v * 2.6 + 0.2));
      for (let k = 0; k < 20; k++) {
        const a0 = (k / 20) * Math.PI * 2, a1 = ((k + 1) / 20) * Math.PI * 2;
        glow.quad([x + Math.sin(a0) * 1.0, 0.385, LZ + Math.cos(a0) * 1.0], [x + Math.sin(a1) * 1.0, 0.385, LZ + Math.cos(a1) * 1.0], [x + Math.sin(a1) * 0.9, 0.385, LZ + Math.cos(a1) * 0.9], [x + Math.sin(a0) * 0.9, 0.385, LZ + Math.cos(a0) * 0.9], 0, 1, 0, 0, 0, 1, 1, col);
      }
      this._figure(mannequin, glow, x, 0.38, LZ, 0, f);
      this.box('base_ped_' + f.id, x - 1.0, 0, LZ - 1.0, x + 1.0, 0.38, LZ + 1.0);
      // nameplate on the pedestal front
      this._plate(labelB, x - 0.95, 0.04, LZ + 1.02, 1.9, 0.38, i);
    });
    this.zones.lineup = { x0: -17, x1: 17, z0: -14.5, z1: -8.6 };

    // ---- armoury (west) --------------------------------------------------------------------------------------------------------------
    const AX = -hx;
    for (let k = 0; k < 5; k++) {
      const z = -9.2 + k * 3.7, x0 = AX + 0.6;
      // glass case: dark frame boxes + glowing top / base, a suit mannequin on a plinth
      solid.boxClosed(x0, 0, z - 1.5, x0 + 1.9, 0.3, z + 1.5, 1, STEEL_L);
      solid.boxAll(x0, 0.3, z - 1.55, x0 + 1.9, 3.6, z - 1.45, 1, STEEL_L); solid.boxAll(x0, 0.3, z + 1.45, x0 + 1.9, 3.6, z + 1.55, 1, STEEL_L);
      solid.boxAll(x0, 0.3, z - 1.5, x0 + 0.08, 3.6, z + 1.5, 1, [0.03, 0.05, 0.08]);
      glow.boxAll(x0, 3.6, z - 1.55, x0 + 1.9, 3.72, z + 1.55, 1, k % 2 ? ORANGE : WARM);
      glow.boxAll(x0 + 0.1, 0.3, z - 1.4, x0 + 1.7, 0.36, z + 1.4, 1, [1.8, 1.0, 0.3]);
      glow.boxAll(x0 + 0.1, 0.4, z - 1.4, x0 + 0.14, 3.5, z + 1.4, 1, [0.25, 0.3, 0.4]);
      this._figure(mannequin, glow, x0 + 0.95, 0.36, z, Math.PI / 2, { body: [0.62, 0.05, 0.06], accent: [0.86, 0.64, 0.14], head: [0.86, 0.64, 0.14], eye: [0.6, 2.2, 3], chest: [0.8, 2.4, 3.4], s: 1.12 + (k === 4 ? 0.12 : 0), wide: 1.1 });
    }
    this.box('base_arm_cases', AX, 0, -10.8, AX + 2.5, 3.8, 7.2);
    // weapon rack panel (canvas) on the wall between the cases and the pilasters
    const rack = this._rackTexture();
    const rackMat = new THREE.MeshBasicMaterial({ map: rack, color: new THREE.Color(1.15, 1.15, 1.15) });
    const rm = new THREE.Mesh(new THREE.PlaneGeometry(9.0, 2.9), rackMat);
    rm.position.set(AX + 0.76, 5.7, -3.0); rm.rotation.y = Math.PI / 2;
    this.group.add(rm);
    solid.boxAll(AX + 0.6, 4.2, -7.7, AX + 0.7, 7.3, 1.7, 1, STEEL_L);
    this.zones.armoury = { x0: -hx, x1: -14.2, z0: -12.0, z1: 8.4 };
    labelB.quad([AX + 0.62, 8.0, 1.0], [AX + 0.62, 8.0, -7.0], [AX + 0.62, 8.9, -7.0], [AX + 0.62, 8.9, 1.0], 1, 0, 0, ...this._cell(11));

    // ---- medical bay (east) -------------------------------------------------------------------------------------------------------------
    for (let k = 0; k < 2; k++) {
      const z = -7.5 + k * 6.5, bx = hx - 4.6;
      solid.boxClosed(bx - 1.3, 0.35, z - 1.0, bx + 1.3, 0.95, z + 1.0, 1, WHITE);
      solid.boxClosed(bx - 1.4, 0, z - 1.1, bx + 1.4, 0.35, z + 1.1, 1, STEEL_L);
      solid.boxAll(bx - 1.25, 0.95, z - 0.7, bx - 0.55, 1.2, z + 0.7, 1, [0.9, 0.93, 0.97]);               // pillow
      glow.boxAll(bx - 1.3, 0.35, z - 1.02, bx + 1.3, 0.42, z + 1.02, 1, GREEN);
      // overhead scanner arch (two posts + beam + green scan line)
      for (const sz of [-1.9, 1.9]) solid.boxAll(bx + 0.4 - 0.18, 0, z + sz - 0.18, bx + 0.4 + 0.18, 3.6, z + sz + 0.18, 1, STEEL_L);
      solid.boxAll(bx + 0.2, 3.4, z - 2.0, bx + 0.6, 3.8, z + 2.0, 1, STEEL_L);
      glow.boxAll(bx + 0.3, 3.38, z - 1.9, bx + 0.5, 3.42, z + 1.9, 1, GREEN);
      this.box('base_med_' + k, bx - 1.4, 0, z - 1.1, bx + 1.4, 1.2, z + 1.1);
      // green floor ring
      const rr = new THREE.Mesh(new THREE.RingGeometry(1.85, 1.95, 40), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.3, 1.6, 0.8), transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      rr.rotation.x = -Math.PI / 2; rr.position.set(bx, 0.02, z); this.group.add(rr);
      this.anim.push((t) => { rr.material.opacity = 0.4 + Math.sin(t * 2 + k) * 0.18; });
      const cb = new Bucket();
      cb.boxAll(-0.12, -0.45, -0.12, 0.12, 0.45, 0.12, 1, GREEN); cb.boxAll(-0.45, -0.12, -0.12, 0.45, 0.12, 0.12, 1, GREEN);
      const cross = new THREE.Mesh(cb.toGeometry(), new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }));
      cross.position.set(bx, 2.7, z); this.group.add(cross);
      this.anim.push((t) => { cross.rotation.y = t * 0.9 + k; cross.position.y = 2.7 + Math.sin(t * 1.6 + k) * 0.08; });
    }
    // wall cross sign + supply cabinets
    for (let k = 0; k < 3; k++) {
      solid.boxClosed(hx - 1.9, 0, -11.2 + k * 1.2, hx - 0.65, 2.6, -10.2 + k * 1.2, 1, WHITE);
      glow.boxAll(hx - 1.92, 2.6, -11.2 + k * 1.2, hx - 1.6, 2.7, -10.2 + k * 1.2, 1, GREEN);
    }
    this.box('base_med_cab', hx - 1.9, 0, -11.2, hx - 0.65, 2.7, -7.6);
    labelB.quad([hx - 0.62, 6.6, -8.2], [hx - 0.62, 6.6, -1.8], [hx - 0.62, 7.7, -1.8], [hx - 0.62, 7.7, -8.2], -1, 0, 0, ...this._cell(12));
    this.zones.medical = { x0: 12.4, x1: hx, z0: -12, z1: 3.0 };

    // ---- save terminal (F.R.I.D.A.Y. console) + exit lift ---------------------------------------------------------------------------------
    {
      const x = 10.5, z = 12.4;
      solid.boxClosed(x - 1.4, 0, z - 0.7, x + 1.4, 1.0, z + 0.7, 1, STEEL_L);
      solid.boxXf(x, 1.3, z - 0.1, 2.6, 0.12, 1.2, 0, STEEL, -0.55, 0);
      glow.boxXf(x, 1.32, z - 0.14, 2.3, 0.04, 1.0, 0, [0.5, 1.9, 2.8], -0.55, 0);
      screenB.quad([x + 1.2, 1.5, z + 0.55], [x - 1.2, 1.5, z + 0.55], [x - 1.2, 3.0, z + 0.55], [x + 1.2, 3.0, z + 0.55], 0, 0, -1, ...this._scr(1, -1));
      this.box('base_term', x - 1.4, 0, z - 0.7, x + 1.4, 1.1, z + 0.7);
      this.zones.save = { cx: x, cz: z - 0.5, r: 3.1 };
      // floor ring
      glow.disc(x, z - 1.8, 1.2, 0.012, 18, [0.05, 0.18, 0.28]);
      labelB.quad([x + 1.4, 3.3, hz - 0.62], [x - 1.4, 3.3, hz - 0.62], [x - 1.4, 3.9, hz - 0.62], [x + 1.4, 3.9, hz - 0.62], 0, 0, -1, ...this._cell(14));
    }
    {
      // lift doors in the middle of the south wall
      solid.boxClosed(-3.1, 0, hz - 0.9, 3.1, 4.4, hz - 0.6, 1, [0.3, 0.33, 0.4]);
      solid.boxClosed(-3.4, 0, hz - 1.0, -3.0, 4.7, hz - 0.55, 1, STEEL_L); solid.boxClosed(3.0, 0, hz - 1.0, 3.4, 4.7, hz - 0.55, 1, STEEL_L);
      solid.boxClosed(-3.4, 4.4, hz - 1.0, 3.4, 4.7, hz - 0.55, 1, STEEL_L);
      glow.boxAll(-0.04, 0.2, hz - 1.0, 0.04, 4.3, hz - 0.97, 1, CYAN);
      glow.boxAll(-3.5, 0.0, hz - 1.0, 3.5, 0.08, hz - 0.95, 1, CYAN);
      glow.boxAll(-3.4, 4.7, hz - 1.0, 3.4, 4.85, hz - 0.95, 1, CYAN);
      this.zones.exit = { x0: -4.6, x1: 4.6, z0: hz - 3.6, z1: hz };
      labelB.quad([2.4, 5.2, hz - 0.62], [-2.4, 5.2, hz - 0.62], [-2.4, 6.0, hz - 0.62], [2.4, 6.0, hz - 0.62], 0, 0, -1, ...this._cell(13));
    }
    // briefing screens either side of the lift
    for (const [x, c] of [[-11.5, 0], [14.5, 2]]) {
      screenB.quad([x + 3.6, 2.2, hz - 0.58], [x - 3.6, 2.2, hz - 0.58], [x - 3.6, 6.6, hz - 0.58], [x + 3.6, 6.6, hz - 0.58], 0, 0, -1, ...this._scr(c, -1));
      glow.boxAll(x - 3.75, 2.05, hz - 0.62, x + 3.75, 2.2, hz - 0.58, 1, BLUE);
    }
    // sign plates for the stations (above the holo-table is the title, over the window the base name)
    labelB.quad([-4, 8.0, -hz + 0.62], [4, 8.0, -hz + 0.62], [4, 9.0, -hz + 0.62], [-4, 9.0, -hz + 0.62], 0, 0, 1, ...this._cell(16));
    labelB.quad([-2.6, 5.6, TZ + 0.0], [2.6, 5.6, TZ], [2.6, 6.4, TZ], [-2.6, 6.4, TZ], 0, 0, 1, ...this._cell(17));   // hangs in the cone above the table

    // ---- quinjet parked in the south-west corner (static, behind a rail) ---------------------------------------------------------------
    this._quinjet(solid, glow, -13.0, 0.0, 8.8);
    this.box('base_jet', -19.0, 0.0, 6.9, -6.4, 3.8, 10.7);

    // ---- columns at the four corners of the central deck ----------------------------------------------------------------------------------
    for (const [x, z] of [[-9.4, -6.6], [9.4, -6.6], [-9.4, 9.8], [9.4, 9.8]]) {
      solid.cylV(x, 0, z, 0.55, h, 10, STEEL_L, 0.5);
      glow.boxAll(x - 0.06, 0.3, z + 0.5, x + 0.06, h - 0.3, z + 0.56, 1, CYAN);
      glow.boxAll(x - 0.06, 0.3, z - 0.56, x + 0.06, h - 0.3, z - 0.5, 1, CYAN);
      this.box('base_col', x - 0.5, 0, z - 0.5, x + 0.5, h, z + 0.5);
    }

    // ---- meshes ---------------------------------------------------------------------------------------------------------------------------------
    const mkMesh = (b, mat, cast = false) => { if (b.empty) return null; const m = new THREE.Mesh(b.toGeometry(), mat); m.matrixAutoUpdate = false; m.castShadow = cast; m.receiveShadow = true; this.group.add(m); return m; };
    this.mats = {
      solid: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.5, envMapIntensity: 1.0 }),
      mannequin: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.6, envMapIntensity: 1.2 }),
      glow: new THREE.MeshBasicMaterial({ vertexColors: true }),
      labels: new THREE.MeshBasicMaterial({ map: labels, color: new THREE.Color(1.5, 1.5, 1.5) }),
      screens: new THREE.MeshBasicMaterial({ map: screens, color: new THREE.Color(1.25, 1.25, 1.25) }),
    };
    mkMesh(solid, this.mats.solid); mkMesh(mannequin, this.mats.mannequin, true); mkMesh(glow, this.mats.glow);
    mkMesh(labelB, this.mats.labels); mkMesh(screenB, this.mats.screens);
    return this;
  }

  // ---------------------------------------------------------------------------------------------------------------------------------------- figures
  _figure(b, glow, x, y, z, yaw, f) {
    const s = f.s ?? 1, wd = f.wide ?? 1, c = Math.cos(yaw), si = Math.sin(yaw);
    const P = (ox, oy, oz, sx, sy, sz, col, pitch = 0, roll = 0) => {
      const ex = ox * wd * s, ez = oz * s;
      const wx = x + ex * c + ez * si, wz = z - ex * si + ez * c;
      b.boxXf(wx, y + oy * s, wz, sx * wd * s, sy * s, sz * s, yaw, col, pitch, roll);
    };
    // legs + boots
    for (const sx of [-1, 1]) { P(sx * 0.14, 0.5, 0, 0.2, 0.84, 0.24, f.accent); P(sx * 0.14, 0.06, 0.04, 0.22, 0.12, 0.32, f.accent.map((v) => v * 0.55)); }
    // torso, belt, shoulders, arms
    P(0, 1.22, 0, 0.56, 0.6, 0.3, f.body);
    P(0, 0.9, 0, 0.5, 0.1, 0.28, f.accent.map((v) => v * 0.6));
    for (const sx of [-1, 1]) { P(sx * 0.37, 1.45, 0, 0.2, 0.2, 0.22, f.body); P(sx * 0.42, 1.12, 0.05, 0.14, 0.62, 0.16, f.body, -0.2); P(sx * 0.44, 0.76, 0.1, 0.15, 0.16, 0.17, f.accent); }
    // head
    const hx0 = x, hy0 = y + 1.7 * s, hz0 = z;
    b.addGeo(new THREE.SphereGeometry(0.15 * s * (f.wide > 1.3 ? 1.1 : 1), 10, 8), new THREE.Matrix4().makeTranslation(hx0, hy0, hz0), f.head);
    if (f.hair) b.addGeo(new THREE.SphereGeometry(0.16 * s, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.55), new THREE.Matrix4().makeTranslation(hx0, hy0 + 0.02 * s, hz0 - 0.01 * s), f.hair);
    if (f.eye) {
      const hr = 0.15 * s * (f.wide > 1.3 ? 1.1 : 1), ez = hr * 0.93;
      for (const sx of [-1, 1]) glow.boxXf(hx0 + (sx * 0.055 * s * c + ez * si), hy0 + 0.02 * s, hz0 + (-sx * 0.055 * s * si + ez * c), 0.07 * s, 0.03 * s, 0.03 * s, yaw, f.eye);
    }
    if (f.chest) glow.boxXf(x + 0.16 * s * si, y + 1.3 * s, z + 0.16 * s * c, 0.12 * s, 0.12 * s, 0.03 * s, yaw, f.chest);
    if (f.cape) P(0, 1.1, -0.19, 0.6, 1.0, 0.04, f.cape);
    if (f.shield) { const sx2 = 0.55; b.addGeo(new THREE.CylinderGeometry(0.34 * s, 0.34 * s, 0.05 * s, 18), new THREE.Matrix4().makeRotationZ(Math.PI / 2).premultiply(new THREE.Matrix4().makeTranslation(x + sx2 * s * c, y + 1.15 * s, z - sx2 * s * si)), f.shield); }
    if (f.aura) glow.boxXf(x, y + 1.9 * s, z, 0.32 * s, 0.05 * s, 0.32 * s, yaw, f.aura);
  }

  _quinjet(b, glow, cx, y0, cz) {
    const body = [0.33, 0.37, 0.44], wing = [0.24, 0.27, 0.33], dark = [0.08, 0.09, 0.12], red = [0.55, 0.07, 0.08], canopy = [0.05, 0.14, 0.24];
    const M = new THREE.Matrix4(), S = new THREE.Matrix4(), T = new THREE.Matrix4();
    const ell = (x, y, z, sx, sy, sz, col) => { b.addGeo(new THREE.SphereGeometry(1, 18, 12), M.copy(T.makeTranslation(x, y, z)).multiply(S.makeScale(sx, sy, sz)), col); };
    const cylX = (x, y, z, r, len, col) => { const g = new THREE.CylinderGeometry(r, r, len, 12, 1); g.rotateZ(Math.PI / 2); b.addGeo(g, T.makeTranslation(x, y, z).clone(), col); };
    ell(cx, y0 + 2.2, cz, 5.4, 1.1, 1.75, body);                       // fuselage
    ell(cx + 4.7, y0 + 2.0, cz, 2.6, 0.75, 1.15, body);                // nose
    ell(cx + 3.2, y0 + 2.95, cz, 2.0, 0.55, 1.05, canopy);             // cockpit canopy
    ell(cx - 5.0, y0 + 2.3, cz, 1.6, 0.8, 1.2, body);                  // tail cone
    for (const sz of [-1, 1]) {
      b.boxXf(cx - 1.4, y0 + 2.05, cz + sz * 3.3, 4.4, 0.2, 4.6, sz * 0.42, wing);                   // swept wing
      b.boxXf(cx - 0.4, y0 + 2.2, cz + sz * 1.9, 1.0, 0.24, 0.5, 0, red);                            // red root flash
      cylX(cx - 2.2, y0 + 1.7, cz + sz * 4.3, 0.62, 3.2, dark);                                       // engine pod
      glow.boxXf(cx - 3.85, y0 + 1.7, cz + sz * 4.3, 0.12, 0.8, 0.8, 0, [0.5, 1.8, 3.0]);             // exhaust glow
      b.boxXf(cx - 5.9, y0 + 3.5, cz + sz * 0.9, 1.9, 1.9, 0.12, 0, red, 0, sz * 0.28);               // twin tail fins
      b.boxXf(cx + 1.0, y0 + 0.65, cz + sz * 1.6, 0.18, 1.3, 0.18, 0, dark);                          // landing gear
    }
    b.boxXf(cx - 6.2, y0 + 1.7, cz, 1.9, 0.14, 2.2, 0, dark, 0, 0);                                   // rear ramp
    b.boxXf(cx + 5.0, y0 + 0.7, cz, 0.18, 1.4, 0.18, 0, dark);
    glow.boxXf(cx + 6.6, y0 + 2.05, cz, 0.3, 0.14, 0.5, 0, [2.5, 0.4, 0.4]);                          // nose light
  }

  // ---------------------------------------------------------------------------------------------------------------------------------------- textures
  _cell(i) { const c = i % 4, r = (i / 4) | 0; return [(c) / 4, 1 - (r + 1) / 8, (c + 1) / 4, 1 - r / 8]; }
  _scr(i) { const c = i % 2, r = (i / 2) | 0; return [c / 2 + 0.002, 1 - (r + 1) / 2 + 0.002, (c + 1) / 2 - 0.002, 1 - r / 2 - 0.002]; }
  /** nameplate quad for lineup pedestal i (flat on the pedestal front, facing +z) */
  _plate(b, x, y, z, w, h, i) {
    const [u0, v0, u1, v1] = this._cell(i);
    b.quad([x, y, z], [x + w, y, z], [x + w, y + h, z], [x, y + h, z], 0, 0, 1, u0, v0, u1, v1);
  }

  _labelAtlas() {
    const [c, g] = cv(2048, 1024);
    g.fillStyle = '#04070d'; g.fillRect(0, 0, 2048, 1024);
    const names = FIGURES.map((f) => f.name).concat(['ARMOURY', 'MEDICAL BAY', 'TO THE LANDING PAD', 'SAVE POINT', 'EXIT', this.title, 'MISSION TABLE', '']);
    const cols = FIGURES.map((f) => f.body.some((v) => v > 0.4) ? f.body.map((v) => Math.min(255, 90 + v * 200)) : [170, 175, 190]);
    names.forEach((n, i) => {
      const cx = (i % 4) * 512, cy = Math.floor(i / 4) * 128;
      const col = cols[i] || [120, 215, 255];
      g.fillStyle = 'rgba(8,14,26,0.96)'; g.fillRect(cx + 4, cy + 4, 504, 120);
      g.strokeStyle = `rgb(${col[0] | 0},${col[1] | 0},${col[2] | 0})`; g.lineWidth = 3; g.strokeRect(cx + 6, cy + 6, 500, 116);
      g.fillStyle = g.strokeStyle; g.font = `900 ${n.length > 14 ? 46 : 58}px Impact, "Arial Black", "DejaVu Sans", sans-serif`;
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.shadowColor = g.strokeStyle; g.shadowBlur = 14;
      g.fillText(n, cx + 256, cy + 66, 470); g.shadowBlur = 0;
    });
    // station sign indices: 12 ARMOURY, 13 MEDICAL BAY, 14 save, 15 exit, 16 AVENGERS TOWER ...
    const t = tex(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
  }

  _screenAtlas() {
    const [c, g] = cv(2048, 1024);
    const frame = (x, y, title, fn) => {
      g.fillStyle = '#050b16'; g.fillRect(x, y, 1024, 512);
      g.strokeStyle = '#5fd0ff'; g.lineWidth = 6; g.strokeRect(x + 8, y + 8, 1008, 496);
      g.fillStyle = '#5fd0ff'; g.font = '800 40px "DejaVu Sans", Arial, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'top';
      g.fillText(title, x + 30, y + 24);
      fn(x, y);
    };
    // 0: threat board with a stylised island map
    frame(0, 0, 'THREAT BOARD  /  NEW YORK', (x, y) => {
      g.strokeStyle = 'rgba(95,208,255,0.35)'; g.lineWidth = 2;
      for (let i = 0; i < 12; i++) { g.beginPath(); g.moveTo(x + 40 + i * 75, y + 90); g.lineTo(x + 40 + i * 75, y + 480); g.stroke(); }
      for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(x + 40, y + 100 + i * 70); g.lineTo(x + 980, y + 100 + i * 70); g.stroke(); }
      g.fillStyle = 'rgba(40,120,200,0.55)'; g.beginPath(); g.moveTo(x + 330, y + 480); g.lineTo(x + 420, y + 110); g.lineTo(x + 560, y + 110); g.lineTo(x + 520, y + 480); g.closePath(); g.fill();
      g.strokeStyle = '#8fe2ff'; g.lineWidth = 4; g.stroke();
      for (const [px, py, col] of [[470, 200, '#ff4a5a'], [440, 330, '#ffb13a'], [500, 410, '#ff4a5a'], [610, 260, '#3aff9a']]) { g.fillStyle = col; g.beginPath(); g.arc(x + px, y + py, 14, 0, 6.3); g.fill(); g.strokeStyle = col; g.lineWidth = 3; g.beginPath(); g.arc(x + px, y + py, 28, 0, 6.3); g.stroke(); }
      g.fillStyle = '#ffe58a'; g.font = '700 30px "DejaVu Sans", Arial'; g.fillText('SYMBIOTE ACTIVITY: ELEVATED', x + 640, y + 140);
      g.fillStyle = '#9fe9ff'; g.font = '600 26px "DejaVu Sans", Arial'; g.fillText('Hotspots: 3   Allies: 11', x + 640, y + 190);
    });
    // 1: console
    frame(1024, 0, 'F.R.I.D.A.Y.  /  SAVE', (x, y) => {
      g.fillStyle = '#b6f0ff'; g.font = '700 54px "DejaVu Sans", Arial'; g.textAlign = 'center';
      g.fillText('PROGRESS', x + 512, y + 170); g.fillText('AUTOSAVED', x + 512, y + 240);
      g.font = '600 30px "DejaVu Sans", Arial'; g.fillStyle = '#5fd0ff'; g.fillText('Settings and campaign state are kept for you.', x + 512, y + 340);
      g.fillStyle = '#3aff9a'; g.beginPath(); g.arc(x + 512, y + 430, 14, 0, 6.3); g.fill();
    });
    // 2: roster / systems
    frame(0, 512, 'AVENGERS INITIATIVE', (x, y) => {
      g.fillStyle = '#ffd36a'; g.font = '900 150px Impact, "Arial Black", sans-serif'; g.textAlign = 'center'; g.fillText('A', x + 512, y + 130);
      g.fillStyle = '#9fe9ff'; g.font = '700 34px "DejaVu Sans", Arial'; g.fillText('EARTH\'S MIGHTIEST HEROES', x + 512, y + 330);
      g.fillStyle = '#5fd0ff'; g.font = '600 26px "DejaVu Sans", Arial'; g.fillText('Armoury   Medical   Mission board   Hero lineup', x + 512, y + 400);
    });
    // 3: system status bars
    frame(1024, 512, 'TOWER SYSTEMS', (x, y) => {
      const rows = [['REACTOR', 0.96, '#3aff9a'], ['SHIELDS', 0.82, '#5fd0ff'], ['JET FUEL', 0.64, '#ffd36a'], ['F.R.I.D.A.Y.', 1.0, '#3aff9a']];
      rows.forEach(([n, v, col], i) => { g.fillStyle = '#9fe9ff'; g.font = '700 30px "DejaVu Sans", Arial'; g.textAlign = 'left'; g.fillText(n, x + 40, y + 120 + i * 90); g.fillStyle = '#0c1a2c'; g.fillRect(x + 300, y + 118 + i * 90, 640, 34); g.fillStyle = col; g.fillRect(x + 300, y + 118 + i * 90, 640 * v, 34); });
    });
    const t = tex(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
  }

  _floorTexture() {
    const W = 2048, H = Math.round(2048 * 30 / 44), [c, g] = cv(W, H);
    g.fillStyle = '#0d1119'; g.fillRect(0, 0, W, H);
    const px = W / 44;
    g.strokeStyle = 'rgba(120,170,220,0.10)'; g.lineWidth = 2;
    for (let x = 0; x <= 44; x += 2) { g.beginPath(); g.moveTo(x * px, 0); g.lineTo(x * px, H); g.stroke(); }
    for (let z = 0; z <= 30; z += 2) { g.beginPath(); g.moveTo(0, z * px); g.lineTo(W, z * px); g.stroke(); }
    // darker panel variation
    for (let i = 0; i < 90; i++) { g.fillStyle = `rgba(${10 + (i * 7) % 12},${14 + (i * 5) % 12},${22 + (i * 3) % 14},0.5)`; g.fillRect(((i * 37) % 22) * 2 * px, ((i * 53) % 15) * 2 * px, 2 * px, 2 * px); }
    const C = (x, z) => [(x + 22) * px, (z + 15) * px];
    // central ring + emblem under the holo table
    const [cx, cz] = C(0, 2);
    g.strokeStyle = 'rgba(95,208,255,0.85)'; g.lineWidth = 5;
    for (const r of [4.9, 4.1]) { g.beginPath(); g.arc(cx, cz, r * px, 0, 6.3); g.stroke(); }
    g.fillStyle = 'rgba(40,110,170,0.3)'; g.beginPath(); g.arc(cx, cz, 4.9 * px, 0, 6.3); g.fill();
    for (let k = 0; k < 24; k++) { const a = (k / 24) * 6.283; g.beginPath(); g.moveTo(cx + Math.cos(a) * 4.9 * px, cz + Math.sin(a) * 4.9 * px); g.lineTo(cx + Math.cos(a) * 5.35 * px, cz + Math.sin(a) * 5.35 * px); g.stroke(); }
    // zone markings
    const zone = (x0, z0, x1, z1, col, label) => {
      const [ax, az] = C(x0, z0), [bx, bz] = C(x1, z1);
      g.fillStyle = col.replace(')', ',0.12)').replace('rgb', 'rgba'); g.fillRect(ax, az, bx - ax, bz - az);
      g.strokeStyle = col.replace(')', ',0.8)').replace('rgb', 'rgba'); g.lineWidth = 4; g.setLineDash([26, 18]); g.strokeRect(ax, az, bx - ax, bz - az); g.setLineDash([]);
      g.fillStyle = col.replace(')', ',0.85)').replace('rgb', 'rgba'); g.font = '800 54px "DejaVu Sans", Arial'; g.textAlign = 'center'; g.fillText(label, (ax + bx) / 2, bz - 20);
    };
    zone(-22, -12, -14.2, 8.4, 'rgb(255,170,60)', 'ARMOURY');
    zone(12.4, -12, 22, 3, 'rgb(70,255,150)', 'MEDICAL');
    zone(-4.6, 11.4, 4.6, 15, 'rgb(95,208,255)', 'LIFT');
    // hazard stripes around the quinjet bay
    const [hx0, hz0] = C(-19.6, 6.0), [hx1, hz1] = C(-6.4, 13.4);
    g.save(); g.beginPath(); g.rect(hx0, hz0, hx1 - hx0, hz1 - hz0); g.clip();
    g.lineWidth = 16; g.strokeStyle = 'rgba(255,200,40,0.35)';
    for (let k = -40; k < 40; k++) { g.beginPath(); g.moveTo(hx0 + k * 44, hz0); g.lineTo(hx0 + k * 44 + 90, hz1); g.stroke(); }
    g.restore();
    g.strokeStyle = 'rgba(255,200,40,0.9)'; g.lineWidth = 6; g.strokeRect(hx0, hz0, hx1 - hx0, hz1 - hz0);
    const t = tex(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = 8; return t;
  }

  _rackTexture() {
    const [c, g] = cv(1536, 496);
    g.fillStyle = '#070b14'; g.fillRect(0, 0, 1536, 496);
    g.strokeStyle = '#ffb04a'; g.lineWidth = 6; g.strokeRect(6, 6, 1524, 484);
    g.fillStyle = '#ffb04a'; g.font = '800 40px "DejaVu Sans", Arial'; g.textAlign = 'left'; g.fillText('ARMOURY  /  ISSUED EQUIPMENT', 36, 56);
    // draw each catalogue weapon from its side-view part list
    let defs = [];
    defs = WEAPONS;
    this._rackDefs = defs;
    const cols = 4, cw = 1536 / cols;
    defs.slice(0, 8).forEach((d, i) => {
      const cx = (i % cols) * cw, cy = 90 + Math.floor(i / cols) * 200;
      g.fillStyle = 'rgba(255,176,74,0.07)'; g.fillRect(cx + 18, cy, cw - 36, 180);
      // silhouette
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      for (const [, z0, z1, a, b] of d.parts) { x0 = Math.min(x0, z0); x1 = Math.max(x1, z1); y0 = Math.min(y0, a); y1 = Math.max(y1, b); }
      const k = Math.min((cw - 90) / (x1 - x0), 100 / (y1 - y0 + 1e-3));
      g.fillStyle = '#d6dde8';
      for (const [shape, z0, z1, a, b, , th] of d.parts) {
        const px = cx + 45 + (z0 - x0) * k, py = cy + 30 + (y1 - b) * k;
        g.fillRect(px, py, Math.max(3, (z1 - z0) * k), Math.max(3, (b - a) * k));
        void shape; void th;
      }
      g.fillStyle = '#ffd9a0'; g.font = '700 26px "DejaVu Sans", Arial'; g.textAlign = 'center'; g.fillText(d.name.toUpperCase(), cx + cw / 2, cy + 168);
    });
    const t = tex(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
  }

  // ---------------------------------------------------------------------------------------------------------------------------------------- runtime
  setBackdrop(texture) {
    if (!texture) return;
    this.windowMat.map = texture; this.windowMat.color.setRGB(1, 1, 1); this.windowMat.needsUpdate = true;
  }

  update(dt) {
    this.t += dt;
    if (this.holoCity) this.holoCity.rotation.y += dt * 0.25;
    this.holoRings.forEach((r, i) => { r.position.y = 1.42 + Math.sin(this.t * 1.4 + i * 2) * 0.05; r.rotation.z += dt * (i ? -0.4 : 0.3); });
    for (const f of this.anim) f(this.t);
    const pulse = 1.2 + Math.sin(this.t * 1.7) * 0.08;
    this.mats.screens.color.setScalar(pulse);
  }

  /** world position (Vector3) of a local interior point */
  toWorld(x, y, z, out = new THREE.Vector3()) { return out.set(this.origin.x + x, this.origin.y + y, this.origin.z + z); }

  /** which station zone (if any) holds the local point */
  zoneAt(lx, lz) {
    const Z = this.zones;
    if (Z.exit && lx > Z.exit.x0 && lx < Z.exit.x1 && lz > Z.exit.z0) return 'exit';
    if (Z.save && Math.hypot(lx - Z.save.cx, lz - Z.save.cz) < Z.save.r) return 'save';
    if (Z.holo && Math.hypot(lx - Z.holo.cx, lz - Z.holo.cz) < Z.holo.r) return 'holo';
    if (Z.armoury && lx < Z.armoury.x1 && lz > Z.armoury.z0 && lz < Z.armoury.z1) return 'armoury';
    if (Z.medical && lx > Z.medical.x0 && lz > Z.medical.z0 && lz < Z.medical.z1) return 'medical';
    if (Z.lineup && lz < Z.lineup.z1 && lz > Z.lineup.z0 && lx > Z.lineup.x0 && lx < Z.lineup.x1) return 'lineup';
    return null;
  }
}
