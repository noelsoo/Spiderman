// Pedestrians and street cops. Peds walk the sidewalk lines next to the blocks (and the crosswalks), idle at corners,
// flee from gunfire / explosions / fast cars, tumble when hit by cars and can be punched or shot.
// Contract: docs/ARCHITECTURE.md#vehicles (game.peds)
//
// API:  list: Ped[] (pos, alive, takeDamage(n,{knockback}))   cops: Ped[]
//       hitByCar(ped, car, speed, dirSign) -> {killed}   ejectDriver(car, doorPos)   scare(pos, r, kind)   blast(pos, r)
//       spawnCops(car, n)   dismissCops()   copsSee(pos, r)
import * as THREE from 'three';
import { buildCharacter } from '../models/index.js';
import { L, nearestAve } from '../world/grid.js';
import { inWater as sgInWater } from '../world/sg/layout.js';
import { signal as trafficSignal } from '../vehicles/traffic.js';
import { GRAVITY, SLIDE_DECEL, REST_BODY, Grid, approach, slide } from './phys.js';

const PZ0 = -595, PZP = 70, PX0 = -400, PXP = 100;
const ZA = 9.6, ZB = 60.4, XA = 12.6, XB = 87.4;
// Sidewalk lines follow the world grid (PX0/PXP = avenueX, PZ0/PZP = streetZ). Walkable x spans are the two islands:
// Manhattan (avenue 0 .. 17) and Brooklyn (avenue -9 .. -7); z spans every street (-14 .. 31).
const Z_MIN = -1578, Z_MAX = 1578, X_MIN = -412.8, X_MAX = 1312.8, BK_MIN = -1312.8, BK_MAX = -1087.2;
const RIVER_MID = (L.RIVER_X + L.FAR_X) / 2;
const xClamp = (v, ref) => (ref < RIVER_MID ? clamp(v, BK_MIN + 6, BK_MAX - 6) : clamp(v, X_MIN + 6, X_MAX - 6));
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const rnd = (a, b) => a + Math.random() * (b - a);
const wrapPi = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const TAU = Math.PI * 2;
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _x = new THREE.Vector3();
const H = 1.75;

function nextCorner(c, dir, zAxis) {
  const base = zAxis ? PZ0 : PX0, per = zAxis ? PZP : PXP, A = zAxis ? ZA : XA, B = zAxis ? ZB : XB;
  const k = Math.floor((c - base) / per + 1e-9), loc = c - base - k * per, e = 0.05;
  if (dir > 0) { if (loc < A - e) return base + k * per + A; if (loc < B - e) return base + k * per + B; return base + (k + 1) * per + A; }
  if (loc > B + e) return base + k * per + B; if (loc > A + e) return base + k * per + A; return base + (k - 1) * per + B;
}
const inRange = (c, zAxis) => (zAxis ? c > Z_MIN && c < Z_MAX : (c > X_MIN && c < X_MAX) || (c > BK_MIN && c < BK_MAX));
function onBlock(c, zAxis) {
  const base = zAxis ? PZ0 : PX0, per = zAxis ? PZP : PXP, A = zAxis ? ZA : XA, B = zAxis ? ZB : XB;
  const loc = ((c - base) % per + per) % per;
  return loc > A - 0.3 && loc < B + 0.3;
}

// ---- Singapore: sidewalk lines derived from world.roads (each avenue / street has a line on both sides)
const SGW = 5, SGMID = 2.5; // sidewalk width, centre offset from the kerb
let SGP = null;
function buildSgLines(roads, lights) {
  const lines = [];
  const mk = (z, f, a0, a1, cross) => {
    const stops = [a0 + 3, a1 - 3], cuts = [];
    for (const [c, w, it] of cross) { stops.push(c - w / 2 - SGMID, c + w / 2 + SGMID); cuts.push([c - w / 2, c + w / 2, it]); }
    stops.sort((x, y) => x - y);
    lines.push({ z, f, a0, a1, stops: stops.filter((v, i) => i === 0 || v - stops[i - 1] > 0.01 ), cuts });
  };
  const light = (i) => lights?.find((l) => l.x === i.x && l.z === i.z) ?? null;
  for (const a of roads.avenues) {
    if (a.highway) continue;
    const cross = roads.intersections.filter((i) => i.x === a.x && !i.highway).map((i) => [i.z, i.sw, light(i)]);
    for (const sd of [-1, 1]) mk(true, a.x + sd * (a.width / 2 + SGMID), a.zMin, a.zMax, cross);
  }
  for (const st of roads.streets) {
    const cross = roads.intersections.filter((i) => i.z === st.z && !i.highway).map((i) => [i.x, i.aw, light(i)]);
    for (const sd of [-1, 1]) mk(false, st.z + sd * (st.width / 2 + SGMID), st.xMin, st.xMax, cross);
  }
  return lines;
}
/** next stop on a Singapore sidewalk line strictly beyond c in direction dir (NaN when none) */
function sgNext(ln, c, dir) {
  const st = ln.stops;
  if (dir > 0) { for (let i = 0; i < st.length; i++) if (st[i] > c + 0.05) return st[i]; return NaN; }
  for (let i = st.length - 1; i >= 0; i--) if (st[i] < c - 0.05) return st[i];
  return NaN;
}
const sgOnWalk = (ln, c) => { for (const [lo, hi] of ln.cuts) if (c > lo && c < hi) return false; return true; };
const sgLineAt = (lines, z, f, c) => { for (const ln of lines) if (ln.z === z && Math.abs(ln.f - f) < 0.02 && c >= ln.a0 - 0.5 && c <= ln.a1 + 0.5) return ln; return null; };

export class Ped {
  constructor(mgr, cop, idx) {
    this.mgr = mgr; this.game = mgr.game; this.cop = cop; this.idx = idx;
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3();
    this.yaw = 0; this.radius = 0.38; this.height = H; this.speedWalk = rnd(1.25, 1.75);
    this.hp = cop ? 70 : 40; this.maxHp = this.hp;
    this.active = false; this.hidden = true; this.dead = false; this.deadT = 0;
    this.state = 'walk'; this.stateT = 0;
    this.airTime = 0; this.carCd = 0; this.tumble = 0; this.downT = 0;
    this.axisZ = true; this.fixed = 0; this.dir = 1; this.corner = 0;
    this.anim = { state: 'idle', t: 0, speed: 0, blend: 0 };
    this.threat = new THREE.Vector3(); this.fireT = rnd(0.6, 1.4); this.atkT = 0; this.strafe = Math.random() < 0.5 ? -1 : 1; this.strafeT = 0;
    this.fightT = 0; this.leaveT = 0; this.y0 = 0;
    // locomotion: real speed and heading (accel and turn-rate limited), lateral lane offset, crossing wait, fall state
    this.speed = 0; this.latPref = rnd(-0.4, 0.4); this.latOff = this.latPref; this.avoidLat = 0; this.vLimit = 99; this.plan = null;
    this.waitT = 0; this.waiting = false; this.runSpeed = rnd(4.6, 6.0); this.spin = 0; this.lieAng = -Math.PI / 2; this.phase = ''; this.riseT = 0; this.wasHurt = 0;
    this.tickRate = 0; this._acc = 0;          // tickRate: seconds between simulation steps (0 = every frame); set by the frame-loop LOD, honoured in update()
    this.mv = { vel: new THREE.Vector3(), wp: new THREE.Vector3(), yaw: 0, hp: this.hp, game: this.game };   // what the rig reads: ground speed in model units, heading, hp
    // region picks the ethnic mix and the cultural clothing (Singapore: Chinese / Malay / Indian / other); lod is by quality tier
    const region = this.game.world?.id === 'singapore' ? 'sg' : 'nyc';
    const lod = (this.game.settings?.quality ?? 'high') === 'low' ? 'low' : 'high';
    this.model = buildCharacter(cop ? 'cop' : 'civilian', { variant: idx, region, lod });
    const mh = this.model.height || H;
    // every person is normalised to H, then scaled by a per-person height factor (shorter / taller people)
    this.k = (H * (this.model.hf ?? 1)) / mh; this.mh = mh;
    this.root = new THREE.Group(); this.root.rotation.order = 'YXZ';
    this.root.add(this.model.group);
    this.root.scale.setScalar(this.k);
    this.model.group.position.set(0, -(H * 0.5) / this.k, 0); // feet on the ground whatever the height factor
    this.root.visible = false;
    this.game.scene.add(this.root);
  }
  get alive() { return this.active && !this.dead; }
  get isPed() { return true; }
  // Enemy-compatible no-op surface, so hero code that treats combat hits as enemies never crashes on a ped.
  get isBoss() { return false; }
  get stunned() { return this.state === 'down'; }
  get webbed() { return (this._webT || 0) > 0; }
  web(s = 2) { this._webT = s; this.takeDamage(1, { kind: 'web' }); }
  launch(o = {}) { if (o.vel) this.vel.copy(o.vel); }
  interrupt() {}
  _stun() {}
  get center() { return _x.set(this.pos.x, this.pos.y + H * 0.55, this.pos.z); }

  setAnim(state, speed = 1) {
    if (this.anim.state !== state) { this.anim.state = state; this.anim.t = 0; }
    this.anim.speed = speed;
  }

  /** Generic damage API (also used by the player's melee / gun checks). */
  takeDamage(n, o = {}) {
    if (!this.active || this.dead) return 0;
    this.hp -= n;
    const kb = o.knockback;
    this.mgr._wasHit(this, n, o);
    if (kb && !this.cop) this.mgr._knock(this, kb);
    else if (kb) { this.vel.x += kb.x * 0.6; this.vel.z += kb.z * 0.6; }
    return n;
  }
}

export class Peds {
  constructor(game) {
    this.game = game;
    this.list = []; this.cops = [];
    this.anchor = new THREE.Vector3();
    this.built = false; this.time = 0;
    this._prevAtk = ''; this._copsDismissed = 0; this._spawnBudget = 0;
    this._lastCrime = 0;
    this._grid = new Grid(2.5, 2048, 256); this._nb = new Int32Array(48);
  }

  async build() {
    const g = this.game;
    const q = g.settings?.quality ?? 'high';
    const n = { low: 24, medium: 40, high: 60, ultra: 80 }[q] ?? 60;
    this.target = n;
    for (let i = 0; i < n + 4; i++) this.list.push(new Ped(this, false, i));
    for (let i = 0; i < 8; i++) { const c = new Ped(this, true, i); this.cops.push(c); this.list.push(c); }
    this.renderR = { low: 45, medium: 55, high: 65, ultra: 80 }[q] ?? 80;
    // wrap fx.explosion so every blast (heroes included) scares / launches pedestrians
    const fx = g.fx;
    if (fx && fx.explosion && !fx._pedWrapped) {
      const orig = fx.explosion.bind(fx);
      fx.explosion = (pos, radius = 4, color) => { orig(pos, radius, color); this.blast(pos, radius * 2.2); };
      fx._pedWrapped = true;
    }
    // gunshots, melee, abilities and blasts reach peds through game.combat (combat._targets includes peds)
    SGP = g.world?.id === 'singapore' && g.world.roads ? { lines: buildSgLines(g.world.roads, g.world.traffic?.list) } : null;
    this.built = true;
    this._setAnchor();
    this.reset();
  }

  reset() {
    if (!this.built) return;
    this._setAnchor();
    for (const p of this.list) { this._deactivate(p); }
    let c = 0;
    for (const p of this.list) {
      if (p.cop) continue;
      if (c++ >= this.target) break;
      this._spawnWalker(p, true);
    }
  }

  /** test hook: a point on a long sidewalk line (x, z) so a test can stand the player where people walk */
  sidewalkPoint() {
    const g = this.game;
    this._setAnchor();
    if (SGP) {
      let best = null;
      for (const ln of SGP.lines) { if (ln.a1 - ln.a0 < 120) continue; if (!best || Math.random() < 0.15) best = ln; }
      if (!best) return null;
      const c = (best.a0 + best.a1) / 2;
      return best.z ? { x: best.f, z: c } : { x: c, z: best.f };
    }
    const ax = this.anchor.x, az = this.anchor.z;
    return { x: PX0 + nearestAve(ax) * PXP + XA, z: az };
  }

  /** test hook: respawn every civilian on the sidewalks within r metres of the anchor (so locomotion can be measured close up) */
  gather(r = 24, n = 1e9) {
    this._setAnchor();
    let k = 0;
    for (const p of this.list) { if (p.cop) continue; this._deactivate(p); if (k < n && this._spawnWalker(p, true, r)) k++; }
    this.target = Math.max(k, 1);   // no top-up beyond what was asked for
    return k;
  }

  _setAnchor() {
    const g = this.game, v = g.vehicles;
    if (v?.driving) this.anchor.copy(v.driving.pos);
    else if ((g.state === 'playing' || g.state === 'paused' || g.state === 'overlay') && g.player?.active) this.anchor.copy(g.player.pos);
    else if (g.world?.menuFocus) this.anchor.copy(g.world.menuFocus);
    else if (g.world?.spawnPoint) this.anchor.copy(g.world.spawnPoint.pos);
  }

  _deactivate(p) {
    p.active = false; p.hidden = true; p.root.visible = false; p.dead = false; p.state = 'walk';
    p.vel.set(0, 0, 0); p.tumble = 0; p.airTime = 0; p.carCd = 0; p.hp = p.maxHp; p.phase = ''; p.speed = 0; p.plan = null; p.inAir = false;
  }

  // ===================================================================== spawning
  _spawnWalker(p, initial = false, rMax = 135) {
    const ax = this.anchor.x, az = this.anchor.z;
    const minR = initial ? 4 : 38, maxR = rMax;
    if (SGP) return this._spawnWalkerSg(p, initial, ax, az, minR, maxR);
    for (let tries = 0; tries < 10; tries++) {
      const zAxis = Math.random() < 0.5;
      let fixed, c;
      if (zAxis) {
        const a = nearestAve(ax + rnd(-maxR, maxR));
        fixed = PX0 + a * PXP + (Math.random() < 0.5 ? -XA : XA);
        c = clamp(az + rnd(-maxR, maxR), Z_MIN + 6, Z_MAX - 6);
        if (!inRange(fixed, false)) continue;
      } else {
        const s = clamp(Math.round((az + rnd(-maxR, maxR) - PZ0) / PZP), -14, 31);
        fixed = PZ0 + s * PZP + (Math.random() < 0.5 ? -ZA : ZA);
        c = xClamp(ax + rnd(-maxR, maxR), ax);
        if (!inRange(fixed, true)) continue;
      }
      const x = zAxis ? fixed : c, z = zAxis ? c : fixed;
      const d = Math.hypot(x - ax, z - az);
      if (d < minR || d > maxR) continue;
      if (!initial && d < 75 && this.game.vehicles?._visible?.(x, 1, z, 1.5)) continue;
      p.axisZ = zAxis; p.fixed = fixed; p.dir = Math.random() < 0.5 ? 1 : -1;
      p.corner = nextCorner(c, p.dir, zAxis);
      if (!inRange(p.corner, zAxis)) { p.dir = -p.dir; p.corner = nextCorner(c, p.dir, zAxis); if (!inRange(p.corner, zAxis)) continue; }
      p.pos.set(x, onBlock(c, zAxis) ? 0.15 : 0, z);
      p.vel.set(0, 0, 0); p.hp = p.maxHp = 40; p.dead = false; p.deadT = 0; p.active = true; p.hidden = false;
      p.state = Math.random() < 0.12 ? 'idle' : 'walk'; p.stateT = rnd(1, 4);
      p.speedWalk = rnd(1.15, 1.55) * (p.model.look?.speedK ?? 1); p.tumble = 0; p.airTime = 0; p.carCd = 0; p.yaw = Math.atan2(zAxis ? 0 : p.dir, zAxis ? p.dir : 0);
      this._initWalker(p);
      return true;
    }
    return false;
  }

  _spawnWalkerSg(p, initial, ax, az, minR, maxR) {
    const near = SGP.lines.filter((ln) => Math.abs(ln.f - (ln.z ? ax : az)) < maxR && (ln.z ? az : ax) > ln.a0 - maxR && (ln.z ? az : ax) < ln.a1 + maxR);
    if (!near.length) return false;
    for (let tries = 0; tries < 14; tries++) {
      const ln = near[(Math.random() * near.length) | 0], zAxis = ln.z;
      const c = clamp((zAxis ? az : ax) + rnd(-maxR, maxR), ln.a0 + 6, ln.a1 - 6);
      const x = zAxis ? ln.f : c, z = zAxis ? c : ln.f;
      const d = Math.hypot(x - ax, z - az);
      if (d < minR || d > maxR || sgInWater(x, z)) continue;
      if (!initial && d < 75 && this.game.vehicles?._visible?.(x, 1, z, 1.5)) continue;
      p.line = ln; p.axisZ = zAxis; p.fixed = ln.f; p.dir = Math.random() < 0.5 ? 1 : -1;
      p.corner = sgNext(ln, c, p.dir);
      if (!Number.isFinite(p.corner)) { p.dir = -p.dir; p.corner = sgNext(ln, c, p.dir); if (!Number.isFinite(p.corner)) continue; }
      p.pos.set(x, sgOnWalk(ln, c) ? 0.15 : 0, z);
      p.vel.set(0, 0, 0); p.hp = p.maxHp = 40; p.dead = false; p.deadT = 0; p.active = true; p.hidden = false;
      p.state = Math.random() < 0.12 ? 'idle' : 'walk'; p.stateT = rnd(1, 4);
      p.speedWalk = rnd(1.15, 1.55) * (p.model.look?.speedK ?? 1); p.tumble = 0; p.airTime = 0; p.carCd = 0; p.yaw = Math.atan2(zAxis ? 0 : p.dir, zAxis ? p.dir : 0);
      this._initWalker(p);
      return true;
    }
    return false;
  }

  _nc(p, c, dir) { return SGP && p.line ? sgNext(p.line, c, dir) : nextCorner(c, dir, p.axisZ); }
  _cornerOk(p, c) { return SGP ? Number.isFinite(c) : inRange(c, p.axisZ); }

  /** Pull a pooled civilian (or steal the farthest one) for scripted events. */
  _grab() {
    let best = null, bd = -1;
    for (const p of this.list) { if (!p.cop && !p.active) return p; }
    for (const p of this.list) {
      if (p.cop || !p.active) continue;
      const d = Math.hypot(p.pos.x - this.anchor.x, p.pos.z - this.anchor.z);
      if (d > bd) { bd = d; best = p; }
    }
    return best;
  }

  /** Driver pulled out of a car by a carjack: tumbles out, then runs away (or fights back). */
  ejectDriver(car, doorPos, quiet) {
    const p = this._grab();
    if (!p) return null;
    const sy = Math.sin(car.yaw), cy = Math.cos(car.yaw), rx = -cy, rz = sy;
    const side = this.game.world?.id === 'singapore' ? 1 : -1; // driver sits on the left (New York) or the right (Singapore, right-hand drive)
    p.active = true; p.hidden = false; p.dead = false; p.root.visible = true; p.hp = p.maxHp = 40; p.carCd = 1.2;
    p.pos.set(car.pos.x + rx * side * (car.spec.W / 2 + 0.2), car.pos.y + 0.2, car.pos.z + rz * side * (car.spec.W / 2 + 0.2));
    p.yaw = car.yaw; p.tumble = 0; p.snapLine = true;
    this._launch(p, rx * side * 4.5 + sy * 0.5, 3.5, rz * side * 4.5 + cy * 0.5, 0.9, Math.random() < 0.28 && !quiet ? 'fight' : 'flee');
    p.threat.copy(car.pos);
    p.model.setTint?.(0xffffff, 0);
    return p;
  }

  spawnCops(car, n = 2) {
    let made = 0;
    const sy = Math.sin(car.yaw), cy = Math.cos(car.yaw), rx = -cy, rz = sy;
    for (const c of this.cops) {
      if (made >= n) break;
      if (c.active) continue;
      const side = made % 2 ? 1 : -1;
      c.active = true; c.hidden = false; c.dead = false; c.deadT = 0; c.hp = c.maxHp = 70; c.root.visible = true;
      c.pos.set(car.pos.x + rx * side * (car.spec.W / 2 + 0.8) + sy * 0.4, car.pos.y, car.pos.z + rz * side * (car.spec.W / 2 + 0.8) + cy * 0.4);
      c.vel.set(0, 0, 0); c.speed = 0; c.phase = ''; c.state = 'cop'; c.stateT = 0; c.fireT = rnd(0.5, 1.2); c.tumble = 0; c.airTime = 0; c.carCd = 0; c.leaveT = 0;
      c.model.setTint?.(0xffffff, 0);
      made++;
    }
    return made;
  }
  dismissCops() {
    for (const c of this.cops) if (c.active && c.state !== 'leave') { c.state = 'leave'; c.leaveT = rnd(4, 9); }
  }
  copsSee(pos, r) {
    for (const c of this.cops) {
      if (!c.active || c.dead) continue;
      const d = Math.hypot(c.pos.x - pos.x, c.pos.z - pos.z);
      if (d < r) return true;
    }
    return false;
  }

  // ===================================================================== reactions
  scare(pos, r, kind = 'gun') {
    for (const p of this.list) {
      if (!p.active || p.dead || p.cop) continue;
      const dx = p.pos.x - pos.x, dz = p.pos.z - pos.z;
      if (dx * dx + dz * dz > r * r) continue;
      if (kind === 'horn' && Math.random() < 0.6) continue;
      this._flee(p, pos);
    }
  }

  _flee(p, from, t = rnd(4.5, 8)) {
    if (p.cop || p.dead || p.state === 'down' || p.state === 'fight') return;
    p.state = 'flee'; p.stateT = t; p.threat.copy(from); p.plan = null; p.waiting = false;
    // run along the line, away from the threat
    const along = p.axisZ ? p.pos.z - from.z : p.pos.x - from.x;
    const ndir = along >= 0 ? 1 : -1;
    if (ndir !== p.dir) { p.dir = ndir; p.corner = this._nc(p, p.axisZ ? p.pos.z : p.pos.x, p.dir); if (!this._cornerOk(p, p.corner)) p.corner = p.axisZ ? p.pos.z : p.pos.x; }
  }

  blast(pos, radius) {
    for (const p of this.list) {
      if (!p.active || p.dead) continue;
      const dx = p.pos.x - pos.x, dz = p.pos.z - pos.z, d = Math.hypot(dx, dz);
      if (d > radius * 1.8) continue;
      if (d < radius) {
        const f = 1 - d / radius, h = d || 1;
        p.hp -= 70 * f + 10;
        p.carCd = 0.6;
        this._launch(p, dx / h * (6 + 12 * f), 5 + 7 * f, dz / h * (6 + 12 * f), rnd(1.8, 3), 'flee');
        if (p.hp <= 0) this._die(p, false);
      } else if (!p.cop) this._flee(p, pos, rnd(6, 9));
    }
  }

  /** Called by vehicles when a moving car overlaps a ped. */
  hitByCar(p, car, speed, dirSign = 1) {
    const sy = Math.sin(car.yaw) * dirSign, cy = Math.cos(car.yaw) * dirSign;
    const rx = -Math.cos(car.yaw), rz = Math.sin(car.yaw);
    const dx = p.pos.x - car.pos.x, dz = p.pos.z - car.pos.z;
    const lat = Math.sign(dx * rx + dz * rz) || 1;
    // momentum: a 75 kg person against a 1.5 to 12 t car leaves at about the car's speed (the bumper takes the legs, the body goes over)
    const mc = car.spec?.mass ?? 1500, k = mc / (mc + 75);
    p.hp -= speed * 4.2;
    p.carCd = 1.2; p.tumble = 0;
    this._launch(p, sy * speed * 0.88 * k + rx * lat * 1.6, 3.0 + speed * 0.2, cy * speed * 0.88 * k + rz * lat * 1.6, rnd(2.2, 3.6), 'flee');
    p.threat.copy(car.pos);
    this.game.audio?.play?.('hit', { pos: p.pos });
    this.game.fx?.hitSpark?.(p.center, 0xffd0a0, speed > 10);
    this.scare(p.pos, 18, 'car');
    if (p.hp <= 0) { this._die(p, false); return { killed: true }; }
    return { killed: false };
  }

  _die(p, byPlayer) {
    if (p.dead) return;
    p.dead = true; p.deadT = 0; p.hp = 0; p.state = 'dead'; p.phase = '';
    if (!p.inAir && p.pos.y <= this._walkY(p) + 0.05 && Math.hypot(p.vel.x, p.vel.z) < 2) { p.spin = 0; p.tumble = 0; }
    p.setAnim('dead', 1);
    if (p.cop) this._copDown(p);
    if (p.cop) { /* wanted bump handled via crime event */ }
  }
  _copDown(p) {
    this.game.events.emit('crime', { severity: 2, pos: p.pos.clone(), kind: 'cop_hit' });
  }

  /** Damage dealt by the player (melee / gun) or generic takeDamage. */
  _wasHit(p, n, o) {
    const byPlayer = o?.source === this.game.player || o?.byPlayer;
    if (p.hp <= 0) {
      this._die(p, true);
      if (byPlayer && !p.cop) this.game.events.emit('crime', { severity: 1, pos: p.pos.clone(), kind: 'ped_killed' });
      return;
    }
    if (p.cop) {
      if (byPlayer) this.game.events.emit('crime', { severity: 1, pos: p.pos.clone(), kind: 'cop_hit' });
      p.state = 'cop'; return;
    }
    if (p.state !== 'down') { if (!o.knockback) this._launch(p, p.vel.x, 2.5, p.vel.z, rnd(1.2, 2.2), 'flee'); p.threat.copy(this.game.player?.pos ?? p.pos); }
    if (byPlayer) this.game.events.emit('crime', { severity: 1, pos: p.pos.clone(), kind: 'ped_hit' });
    this.scare(p.pos, 14, 'melee');
  }

  /** Impulse from a hit (kb is the attacker's knockback vector for a 1 kg-class target; a person is thrown at about 0.65 of it). */
  _knock(p, kb) {
    const vx = kb.x * 0.65, vz = kb.z * 0.65, vy = Math.max(kb.y > 0 ? kb.y * 0.8 : 2.5, 2.5);
    if (p.dead || p.state === 'down') {
      p.vel.x += vx; p.vel.z += vz; p.vel.y = Math.max(p.vel.y, vy);
      if (p.dead) { const sgn = (Math.sin(p.yaw) * vx + Math.cos(p.yaw) * vz) >= 0 ? 1 : -1; p.spin = sgn * clamp(2.5 + Math.hypot(vx, vz) * 0.55, 3, 11); p.lieAng = sgn * Math.PI / 2; }
      else { p.phase = 'air'; p.downT = Math.max(p.downT, 1.2); }
    } else this._launch(p, vx, vy, vz, rnd(1.4, 2.4), 'flee');
  }

  _onGunshot(e) {
    const g = this.game, pl = g.player;
    if (!pl || !e?.pos) return;
    // trace the shot along the camera aim and hurt whoever stands in it
    const dir = g.cam.aimDirection(_w);
    const o = _v.copy(e.pos);
    let maxT = 90;
    const wall = g.physics.raycast(o, dir, maxT);
    if (wall) maxT = wall.distance;
    let best = null, bt = maxT;
    for (const p of this.list) {
      if (!p.active || p.dead || p.hidden) continue;
      _x.set(p.pos.x - o.x, p.pos.y + H * 0.55 - o.y, p.pos.z - o.z);
      const t = _x.dot(dir);
      if (t < 0 || t > bt) continue;
      const d2 = _x.lengthSq() - t * t;
      if (d2 < 0.42 * 0.42 + 0.1) { bt = t; best = p; }
    }
    if (best) {
      const dmg = e.weapon?.damage ?? 25;
      best.takeDamage(dmg, { knockback: _x.copy(dir).setY(0).multiplyScalar(5).setY(2), source: pl, kind: 'gun' });
      g.fx?.hitSpark?.(best.center, 0xff6060, false);
    }
  }

  // ===================================================================== update
  update(dt) {
    if (!this.built || dt <= 0) return;
    const g = this.game;
    this.time += dt;
    this._setAnchor();
    const ax = this.anchor.x, az = this.anchor.z;
    const pl = g.player, playing = g.state === 'playing' && pl?.active;
    const driving = g.vehicles?.driving;
    let spawns = 3;
    let activeCount = 0;
    const list = this.list;
    // spatial hash of everybody near the anchor (people steer around each other and around the player)
    const grid = this._grid;
    grid.begin();
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      p.gi = i;
      if (p.active && !p.hidden) grid.insert(i, p.pos.x, p.pos.z);
    }
    this._plX = pl ? pl.pos.x : 1e9; this._plZ = pl ? pl.pos.z : 1e9; this._plOn = !!(playing && !driving);

    for (const p of list) {
      if (!p.active) continue;
      const dx = p.pos.x - ax, dz = p.pos.z - az, d = Math.hypot(dx, dz);
      p.dist = d;
      if (!p.cop && !p.dead) activeCount++;
      // recycle far-away walkers
      if (!p.cop && d > 150 && p.state !== 'down') { if (!this._spawnWalker(p)) { /* try later */ } continue; }
      if (p.carCd > 0) p.carCd -= dt;
      // simulation LOD: far people step at a lower rate (p.tickRate can also be raised by the frame loop); always every frame when near
      let tr = d > 90 ? 0.1 : d > 60 ? 0.05 : 0;
      if (p.tickRate > tr) tr = p.tickRate;
      p._acc += dt;
      if (p._acc >= tr || p.state === 'down') {
        const sdt = Math.min(p._acc, 0.12); p._acc = 0;
        this._updatePed(p, sdt, playing, driving);
      }
      // render culling + animation LOD
      const vis = d < this.renderR;
      p.hidden = !vis;
      if (p.root.visible !== vis) p.root.visible = vis;
      if (vis) this._syncModel(p, dt, d);
    }
    // top up
    if (activeCount < this.target) {
      for (const p of list) {
        if (spawns <= 0) break;
        if (p.cop || p.active) continue;
        if (this._spawnWalker(p)) { spawns--; }
        else break;
      }
    }
  }

  _updatePed(p, dt, playing, driving) {
    const g = this.game;
    p.stateT -= dt;
    switch (p.state) {
      case 'walk': case 'idle': case 'flee': this._walk(p, dt); break;
      case 'down': this._down(p, dt); break;
      case 'dead': this._deadUpdate(p, dt); break;
      case 'fight': this._fight(p, dt, playing, driving); break;
      case 'cop': this._cop(p, dt, playing, driving); break;
      case 'leave': this._leave(p, dt); break;
      default: p.state = 'walk';
    }
    // keep inside the world
    const b = g.world?.bounds;
    if (b) { p.pos.x = clamp(p.pos.x, b.minX + 1, b.maxX - 1); p.pos.z = clamp(p.pos.z, b.minZ + 1, b.maxZ - 1); }
    // run-over awareness: fast car heading at us
    if (p.state === 'walk' || p.state === 'idle') {
      const veh = g.vehicles?.driving;
      if (veh && Math.abs(veh.speed) > 15) {
        const dx = p.pos.x - veh.pos.x, dz = p.pos.z - veh.pos.z;
        if (dx * dx + dz * dz < 14 * 14 && (dx * veh.vel.x + dz * veh.vel.z) > 0) this._flee(p, veh.pos, rnd(3, 5));
      }
    }
  }

  // ----------------------------------------------------------------- path following
  _initWalker(p) {
    p.gen = (p.gen || 0) + 1;
    p.speed = 0; p.plan = null; p.waiting = false; p.waitT = 0; p.avoidLat = 0; p.vLimit = 99; p.phase = ''; p.spin = 0; p.riseT = 0;
    p.latPref = rnd(-0.4, 0.4); p.latOff = p.latPref; p.runSpeed = rnd(4.6, 6.0); p._acc = 0;
    if (p.axisZ) p.pos.x = p.fixed + p.latOff; else p.pos.z = p.fixed + p.latOff;
    p.vel.set(0, 0, 0); p.mv.vel.set(0, 0, 0); p.mv.hp = p.hp;
    p.model.setTint?.(0xffffff, 0);
    p.setAnim('idle', 0);
    p.root.visible = true;
  }

  /** world height of the pavement under a walker */
  _walkY(p) {
    return SGP ? (p.line && sgOnWalk(p.line, p.axisZ ? p.pos.z : p.pos.x) ? 0.15 : 0) : (onBlock(p.axisZ ? p.pos.z : p.pos.x, p.axisZ) ? 0.15 : 0);
  }

  /** Decide what to do at the next corner a little before reaching it, so the person can slow down for it (or wait at the kerb). */
  _plan(p) {
    const c = p.axisZ ? p.pos.z : p.pos.x, fleeing = p.state === 'flee';
    const pl = { t: 's', nd: 0, ln2: null, cross: false, go: false, crossW: 0, idle: false, newCorner: NaN };
    if (SGP) {
      const ln = p.line, opts = [];
      const straightC = sgNext(ln, p.corner, p.dir);
      if (Number.isFinite(straightC)) opts.push({ t: 's', w: fleeing ? 2 : 4 });
      for (const nd of [-1, 1]) {
        const ln2 = sgLineAt(SGP.lines, !ln.z, p.corner, ln.f);
        if (!ln2) continue;
        if (!Number.isFinite(sgNext(ln2, ln.f, nd))) continue;
        opts.push({ t: 'turn', nd, w: 2.2, ln2 });
      }
      this._pick(p, pl, opts, fleeing);
      if (pl.t === 's') { pl.newCorner = straightC; pl.cross = !sgOnWalk(ln, p.corner + p.dir * 0.6); if (pl.cross) for (const cut of ln.cuts) pl.crossW = Math.max(pl.crossW, cut[1] - cut[0] > 0 && p.corner + p.dir * 0.6 > cut[0] && p.corner + p.dir * 0.6 < cut[1] ? cut[1] - cut[0] : 0); }
      else if (pl.t === 'turn') pl.newCorner = sgNext(pl.ln2, ln.f, pl.nd);
      else pl.newCorner = sgNext(ln, p.corner, -p.dir);
    } else {
      const opts = [];
      const straightC = nextCorner(p.corner, p.dir, p.axisZ);
      if (inRange(straightC, p.axisZ)) opts.push({ t: 's', w: fleeing ? 2 : 4 });
      for (const nd of [-1, 1]) {
        if (!inRange(p.corner, p.axisZ)) continue;
        const nc = nextCorner(p.fixed, nd, !p.axisZ);
        if (!inRange(nc, !p.axisZ)) continue;
        opts.push({ t: 'turn', nd, w: 2.2 });
      }
      this._pick(p, pl, opts, fleeing);
      if (pl.t === 's') { pl.newCorner = straightC; pl.cross = !onBlock(p.corner + p.dir * 0.6, p.axisZ); pl.crossW = p.axisZ ? 19.2 : 25.2; }
      else if (pl.t === 'turn') pl.newCorner = nextCorner(p.fixed, pl.nd, !p.axisZ);
      else pl.newCorner = nextCorner(p.corner, -p.dir, p.axisZ);
    }
    void c;
    p.plan = pl;
  }
  _pick(p, pl, opts, fleeing) {
    if (!opts.length || Math.random() < 0.03) { pl.t = 'rev'; return; }
    let sum = 0; for (const o of opts) sum += o.w;
    let r = Math.random() * sum, ch = opts[0];
    for (const o of opts) { r -= o.w; if (r <= 0) { ch = o; break; } }
    pl.t = ch.t; pl.nd = ch.nd ?? 0; pl.ln2 = ch.ln2 ?? null;
    pl.idle = !fleeing && Math.random() < 0.17;
  }
  /** carry out the plan at the corner (no position snap: the heading controller carries the body round the bend) */
  _arrive(p) {
    const pl = p.plan; p.plan = null;
    if (!pl) { p.dir = -p.dir; return; }
    const here = p.corner;
    if (pl.t === 's') { p.corner = pl.newCorner; }
    else if (pl.t === 'turn') {
      const oldFixed = p.fixed;
      if (SGP) p.line = pl.ln2;
      p.axisZ = !p.axisZ; p.fixed = here; p.dir = pl.nd;
      p.corner = pl.newCorner;
      void oldFixed;
    } else { p.dir = -p.dir; p.corner = Number.isFinite(pl.newCorner) && this._cornerOk(p, pl.newCorner) ? pl.newCorner : here; }
    if (!Number.isFinite(p.corner)) p.corner = p.axisZ ? p.pos.z : p.pos.x;
    if (pl.idle && p.state === 'walk') { p.state = 'idle'; p.stateT = rnd(1.5, 5); }
  }

  /** May this person step off the kerb? Cars on the road being crossed must be stopped now and for most of the crossing. */
  _mayCross(p) {
    const g = this.game, pl = p.plan;
    const w = pl.crossW || 19, tAhead = 0.5 * w / Math.max(0.8, p.speedWalk);
    if (SGP) {
      const ln = p.line, c = p.corner + p.dir * 0.6;
      let it = null;
      for (const cut of ln.cuts) if (c > cut[0] && c < cut[1]) { it = cut[2]; break; }
      const tr = g.world?.traffic;
      if (!it || !tr) return true;
      const a = tr.phase(it, tr.t)[p.axisZ ? 1 : 0], b = tr.phase(it, tr.t + tAhead)[p.axisZ ? 1 : 0];
      return a === 'red' && b === 'red';
    }
    const vs = g.vehicles, t = vs?.time ?? 0;
    const c = p.corner + p.dir * 0.6;
    let A, S, dirCars;
    if (p.axisZ) {                        // walking along an avenue, crossing a street: street cars move along x
      S = clamp(Math.round((c - PZ0) / PZP), -14, 31); A = nearestAve(p.fixed); dirCars = 1;
    } else {                              // walking along a street, crossing an avenue: avenue cars move along z
      A = nearestAve(c); S = clamp(Math.round((p.fixed - PZ0) / PZP), -14, 31); dirCars = 0;
    }
    return trafficSignal(A, S, dirCars, t) === 'r' && trafficSignal(A, S, dirCars, t + tAhead) === 'r';
  }

  /** Steer round / slow behind other people and the player. Fills p.avoidLat (lateral offset change wanted) and p.vLimit. */
  _avoid(p, hx, hz) {
    const grid = this._grid, nb = this._nb, list = this.list;
    const rx = -hz, rz = hx;
    // sign of 'my right' along the line's perpendicular axis (x for lines running along z)
    const rightPerp = p.axisZ ? rx : rz;
    let lat = 0, vLim = 99;
    const n = grid.query(p.pos.x, p.pos.z, nb);
    for (let k = 0; k < n; k++) {
      const q = list[nb[k]];
      if (q === p) continue;
      const dx = q.pos.x - p.pos.x, dz = q.pos.z - p.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > 12.25) continue;
      const fwd = dx * hx + dz * hz;
      if (fwd < -0.4) continue;
      const side = dx * rx + dz * rz;                  // + = they are on my right
      const as = side < 0 ? -side : side;
      const reach = 1.1 + p.speed * 1.0;
      if (fwd < reach && as < 0.95) {
        // keep to the right (left in Singapore); otherwise step away from the obstacle
        let dirR = side > 0.12 ? -1 : side < -0.12 ? 1 : (SGP ? -1 : 1);
        if (as < 0.12 && ((p.idx + q.idx) & 1)) dirR = -dirR;
        lat += dirR * rightPerp * (0.95 - as) * 1.4;
        // closing on somebody who walks the same way slower than me: match their speed
        const same = (q.vel.x * hx + q.vel.z * hz) > 0.1;
        if (as < 0.6) {
          if (same) vLim = Math.min(vLim, Math.max(as > 0.3 ? 0.4 : 0.1, q.speed + (fwd - 0.85) * 1.2));   // queue behind a slower walker
          else if (fwd < 0.95 && as < 0.45) vLim = Math.min(vLim, 0.4);                                    // head-on squeeze: shuffle past
        }
      }
    }
    // the on-foot player (a bigger, faster obstacle)
    if (this._plOn) {
      const dx = this._plX - p.pos.x, dz = this._plZ - p.pos.z;
      const fwd = dx * hx + dz * hz, side = dx * rx + dz * rz, as = side < 0 ? -side : side;
      if (fwd > -0.3 && fwd < 2.6 + p.speed && as < 1.2) {
        lat += (side > 0 ? -1 : 1) * rightPerp * (1.2 - as) * 1.2;
        if (as < 0.7) vLim = Math.min(vLim, Math.max(0, (fwd - 0.9) * 1.1));
      }
    }
    p.avoidLat = lat; p.vLimit = vLim;
  }

  _walk(p, dt) {
    const fleeing = p.state === 'flee', idle = p.state === 'idle';
    if (idle && p.stateT <= 0) { p.state = 'walk'; p.stateT = rnd(8, 20); }
    if (fleeing && p.stateT <= 0) { p.state = 'walk'; p.stateT = rnd(8, 20); }
    const axisZ = p.axisZ, dir = p.dir;
    const c = axisZ ? p.pos.z : p.pos.x;
    const dc = (p.corner - c) * dir;                     // metres to the corner, > 0 ahead
    if (!p.plan && dc < 6 && !idle) this._plan(p);
    let vDes = idle ? 0 : fleeing ? p.runSpeed : p.speedWalk;
    // wait at the kerb for the walk phase (panicked people just go)
    p.waiting = false;
    if (p.plan && p.plan.cross && !p.plan.go && !fleeing && !idle && dc < 6) {
      if (p.waitT > 40 || this._mayCross(p)) { p.plan.go = true; p.waitT = 0; }
      else { p.waiting = true; p.waitT += dt; vDes = Math.min(vDes, Math.sqrt(2 * 1.4 * Math.max(0, dc - 0.2))); }
    }
    // heading controller: head for a point on the line ahead (lateral error pulls the body onto the line)
    const fx = axisZ ? 0 : dir, fz = axisZ ? dir : 0;
    const hx = Math.sin(p.yaw), hz = Math.cos(p.yaw);
    this._avoid(p, hx, hz);
    const want = clamp(p.latPref + (SGP ? -1 : 1) * 0.0 + p.avoidLat, -0.95, 0.95);
    p.latOff += clamp(want - p.latOff, -1.1 * dt, 1.1 * dt);
    const lat = axisZ ? p.pos.x : p.pos.z;
    const err = clamp((p.fixed + p.latOff) - lat, -4, 4);
    const look = 1.0 + 0.4 * p.speed;
    const ax = axisZ ? err : fx * look, az = axisZ ? fz * look : err;
    const dYaw = wrapPi(Math.atan2(ax, az) - p.yaw);
    const maxTurn = fleeing ? 6.0 : 4.2;                  // rad/s: a person pivots, but not instantly
    p.yaw += clamp(dYaw, -maxTurn * dt, maxTurn * dt);
    const ad = Math.abs(dYaw);
    // slow into sharp turns, then accelerate (human: about 1.5 m/s^2 from rest at a stroll, 4 m/s^2 when sprinting, brake 2.5 to 4)
    vDes *= ad > 1.2 ? 0.25 : 1 - 0.6 * ad / 1.2;
    if (p.vLimit < vDes) vDes = p.vLimit;
    if (vDes > p.speed) p.speed = Math.min(vDes, p.speed + (fleeing ? 4.2 : 1.5) * dt);
    else p.speed = Math.max(vDes, p.speed - (fleeing ? 5 : vDes < 0.1 ? 2.8 : 2.2) * dt);
    if (p.speed < 0.02) p.speed = 0;
    const sy = Math.sin(p.yaw), cy = Math.cos(p.yaw);
    p.vel.x = sy * p.speed; p.vel.z = cy * p.speed;
    p.pos.x += p.vel.x * dt; p.pos.z += p.vel.z * dt;
    // reached the corner: carry out the plan
    const c2 = axisZ ? p.pos.z : p.pos.x;
    if ((p.corner - c2) * dir <= 0.05) {
      if (p.plan && p.plan.cross && !p.plan.go && !fleeing) { /* hold at the kerb until the walk phase */ }
      else this._arrive(p);
    }
    // a hard separation so bodies never interpenetrate (the steering above makes this rare)
    this._separate(p);
    // gait follows the real ground speed (the rig reads p.mv.vel); no running-on-the-spot while waiting
    p.setAnim(p.speed > 4.3 ? 'sprint' : p.speed > 0.15 ? 'run' : 'idle', p.speed);
    const hy = this._walkY(p);
    p.pos.y += (hy - p.pos.y) * Math.min(1, 12 * dt);
  }

  _separate(p) {
    const grid = this._grid, nb = this._nb, list = this.list;
    const n = grid.query(p.pos.x, p.pos.z, nb);
    for (let k = 0; k < n; k++) {
      const q = list[nb[k]];
      if (q === p) continue;
      const dx = p.pos.x - q.pos.x, dz = p.pos.z - q.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 >= 0.2916 || d2 < 1e-6) continue;       // 0.54 m: shoulders touch
      if (Math.abs(p.pos.y - q.pos.y) > 1.2) continue;
      const d = Math.sqrt(d2), push = (0.54 - d) * 0.5, nx = dx / d, nz = dz / d;
      p.pos.x += nx * push; p.pos.z += nz * push;
      if (q.state === 'walk' || q.state === 'idle' || q.state === 'flee') { q.pos.x -= nx * push; q.pos.z -= nz * push; }
    }
    if (this._plOn) {
      const dx = p.pos.x - this._plX, dz = p.pos.z - this._plZ, d2 = dx * dx + dz * dz;
      if (d2 < 0.36 && d2 > 1e-6 && Math.abs(p.pos.y - this.game.player.pos.y) < 1.5) { const d = Math.sqrt(d2), push = 0.6 - d; p.pos.x += dx / d * push; p.pos.z += dz / d * push; }
    }
  }

  /** Smoothly move toward a velocity wish with acceleration limits and wall collision (fight, cops, leaving). */
  _drive(p, dt, wx, wz, acc = 7) {
    const a = acc * dt;
    p.vel.x += clamp(wx - p.vel.x, -a, a); p.vel.z += clamp(wz - p.vel.z, -a, a);
    p.speed = Math.hypot(p.vel.x, p.vel.z);
    p.pos.x += p.vel.x * dt; p.pos.z += p.vel.z * dt;
    const res = this.game.physics.resolveCapsule(p.pos, 0.35, 0.9, p.vel);
    void res;
    this._separate(p);
    p.pos.y += (this._walkY(p) * 0 - p.pos.y) * Math.min(1, 10 * dt);
  }

  // ----------------------------------------------------------------- knocked down: ballistic flight, slide, lie, get up
  /** Launch a person with the given velocity. spinSign: +1 pitches face down, -1 onto the back. */
  _launch(p, vx, vy, vz, lie = 2.2, next = 'flee') {
    const sp = Math.hypot(vx, vz);
    p.state = 'down'; p.phase = 'air'; p.vel.set(vx, vy, vz); p.speed = sp;
    p.downT = lie; p.next = next; p.riseT = 0; p.plan = null; p.waiting = false;
    // impact from behind throws you face down, from the front onto your back; angular rate follows the throw
    const fwd = Math.sin(p.yaw) * vx + Math.cos(p.yaw) * vz;
    const sgn = fwd >= 0 ? 1 : -1;
    p.lieAng = sgn * Math.PI / 2;
    p.spin = sgn * clamp(2.5 + sp * 0.55, 3, 11);
    p.airTime = 0.4;
  }

  _down(p, dt) {
    const g = this.game;
    const floor = this._walkY(p);
    p.mv.vel.set(0, 0, 0);
    if (p.phase === 'rise') return this._rise(p, dt);
    // vertical
    p.vel.y -= GRAVITY * dt;
    const hs = Math.hypot(p.vel.x, p.vel.z);
    const dragK = 1 - 0.05 * dt;
    p.vel.x *= dragK; p.vel.z *= dragK;
    p.pos.addScaledVector(p.vel, dt);
    const res = g.physics.resolveCapsule(p.pos, 0.35, 0.9, p.vel);
    let grounded = res.onGround;
    if (p.pos.y <= floor && p.vel.y <= 0) {
      p.pos.y = floor; grounded = true;
      if (p.vel.y < -5) { p.vel.y = -p.vel.y * REST_BODY; grounded = false; g.audio?.play?.('hit', { pos: p.pos, volume: 0.35 }); } else p.vel.y = 0;
    }
    void hs;
    p.inAir = !grounded;
    if (grounded) {
      p.phase = 'slide';
      const s = slide(p.vel, dt, SLIDE_DECEL);
      p.speed = s;
      // tumble comes to rest lying: ease the pitch to the nearest lying angle
      const tgt = p.lieAng + TAU * Math.round((p.tumble - p.lieAng) / TAU);
      p.tumble += (tgt - p.tumble) * Math.min(1, 14 * dt);
      p.spin *= Math.exp(-10 * dt);
      if (s < 0.4) p.downT -= dt;
    } else {
      p.tumble += p.spin * dt;
      // a thrown body flails: stays in 'fall'-like stunned pose
    }
    p.setAnim('stunned', 1);
    if (grounded && p.downT <= 0 && p.vel.y === 0) { p.phase = 'rise'; p.riseT = 0; p.vel.set(0, 0, 0); p.inAir = false; }
  }
  _rise(p, dt) {
    // get up: push up from the ground over about one second (lying -> sitting -> crouch -> standing)
    p.riseT += dt;
    const u = clamp(p.riseT / 1.1, 0, 1), e = u * u * (3 - 2 * u);
    const base = p.lieAng + TAU * Math.round((p.tumble - p.lieAng) / TAU);
    p.tumble = base * (1 - e);
    p.inAir = false;
    p.setAnim(u < 0.55 ? 'stunned' : 'land', 1);
    if (u >= 1) {
      p.tumble = 0; p.phase = ''; p.snapLine = false;
      this._snapToLine(p);
      if (p.next === 'fight') { p.state = 'fight'; p.fightT = rnd(5, 8); } else { p.state = 'flee'; p.stateT = rnd(5, 8); }
      p.speed = 0; p.vel.set(0, 0, 0); p.plan = null;
    }
  }

  _snapToLine(p) {
    // choose the closest of the two line families
    const x = p.pos.x, z = p.pos.z;
    if (SGP) {
      let best = null, bd = 1e9;
      for (const ln of SGP.lines) {
        const c = ln.z ? z : x;
        if (c < ln.a0 - 4 || c > ln.a1 + 4) continue;
        const d = Math.abs((ln.z ? x : z) - ln.f);
        if (d < bd) { bd = d; best = ln; }
      }
      if (!best) { this._deactivate(p); return; }
      const c = best.z ? z : x;
      p.line = best; p.axisZ = best.z; p.fixed = best.f;
      const away = c - (best.z ? p.threat.z : p.threat.x);
      p.dir = away >= 0 ? 1 : -1;
      p.corner = sgNext(best, c, p.dir);
      if (!Number.isFinite(p.corner)) { p.dir = -p.dir; p.corner = sgNext(best, c, p.dir); if (!Number.isFinite(p.corner)) p.corner = c; }
      return;
    }
    const a = nearestAve(x);
    const lx = [PX0 + a * PXP - XA, PX0 + a * PXP + XA];
    const s = clamp(Math.round((z - PZ0) / PZP), -14, 31);
    const lz = [PZ0 + s * PZP - ZA, PZ0 + s * PZP + ZA];
    let bestD = 1e9, bz = true, bf = 0;
    for (const f of lx) { const d = Math.abs(x - f); if (d < bestD && inRange(f, false)) { bestD = d; bz = true; bf = f; } }
    for (const f of lz) { const d = Math.abs(z - f); if (d < bestD && inRange(f, true)) { bestD = d; bz = false; bf = f; } }
    p.axisZ = bz; p.fixed = bf;
    const c = bz ? z : x;
    const away = bz ? z - p.threat.z : x - p.threat.x;
    p.dir = away >= 0 ? 1 : -1;
    p.corner = nextCorner(c, p.dir, bz);
    if (!inRange(p.corner, bz)) { p.dir = -p.dir; p.corner = nextCorner(c, p.dir, bz); }
  }

  _deadUpdate(p, dt) {
    p.deadT += dt;
    const g = this.game;
    const floor = this._walkY(p);
    p.vel.y -= GRAVITY * dt;
    p.pos.addScaledVector(p.vel, dt);
    g.physics.resolveCapsule(p.pos, 0.35, 0.9, p.vel);
    let grounded = false;
    if (p.pos.y <= floor && p.vel.y <= 0) { p.pos.y = floor; grounded = true; if (p.vel.y < -5) { p.vel.y = -p.vel.y * REST_BODY; grounded = false; } else p.vel.y = 0; }
    if (grounded) { slide(p.vel, dt, SLIDE_DECEL); p.speed = Math.hypot(p.vel.x, p.vel.z); } else p.vel.x *= 1 - 0.05 * dt, p.vel.z *= 1 - 0.05 * dt;
    p.setAnim('dead', 1);
    p.inAir = !grounded && p.pos.y > floor + 0.05;
    p.mv.vel.set(0, 0, 0);
    if (p.inAir) p.tumble += p.spin * dt;
    else { p.spin = 0; const tgt = TAU * Math.round(p.tumble / TAU); p.tumble += (tgt - p.tumble) * Math.min(1, 14 * dt); }
    if (p.deadT > 14 || (p.dist > 90 && p.deadT > 3)) { if (p.cop) { this._deactivate(p); } else if (!this._spawnWalker(p)) this._deactivate(p); }
  }

  _fight(p, dt, playing, driving) {
    const g = this.game, pl = g.player;
    p.fightT -= dt;
    if (!playing || !pl || pl.dead || driving || p.fightT <= 0) { p.state = 'flee'; p.stateT = rnd(5, 8); this._snapToLine(p); return; }
    const dx = pl.pos.x - p.pos.x, dz = pl.pos.z - p.pos.z, d = Math.hypot(dx, dz) || 1;
    const dYaw = wrapPi(Math.atan2(dx, dz) - p.yaw);
    p.yaw += clamp(dYaw, -6 * dt, 6 * dt);
    p.atkT -= dt;
    if (d > 1.5) {
      const sp = Math.abs(dYaw) > 1.0 ? 1.5 : 4.6;
      this._drive(p, dt, Math.sin(p.yaw) * sp, Math.cos(p.yaw) * sp, 6);
      p.setAnim(p.speed > 4.3 ? 'sprint' : 'run', p.speed);
    } else {
      this._drive(p, dt, 0, 0, 9);
      p.setAnim('punch1', 1);
      if (p.atkT <= 0) { p.atkT = 1.1; pl.takeDamage?.(5, p.pos); }
    }
  }

  _leave(p, dt) {
    p.leaveT -= dt;
    const dx = p.pos.x - this.anchor.x, dz = p.pos.z - this.anchor.z, d = Math.hypot(dx, dz) || 1;
    const dYaw = wrapPi(Math.atan2(dx, dz) - p.yaw);
    p.yaw += clamp(dYaw, -3 * dt, 3 * dt);
    this._drive(p, dt, Math.sin(p.yaw) * 1.6, Math.cos(p.yaw) * 1.6, 3);
    p.setAnim('run', p.speed);
    if (p.leaveT <= 0 && (p.dist > 45 || p.leaveT < -6)) this._deactivate(p);
  }

  _cop(p, dt, playing, driving) {
    const g = this.game, pl = g.player;
    if (!playing || !pl || pl.dead) { this._drive(p, dt, 0, 0, 8); p.setAnim('idle', 0); return; }
    const wanted = g.vehicles?.wanted ?? 0;
    if (wanted <= 0 && p.state === 'cop') { p.state = 'leave'; p.leaveT = rnd(3, 6); return; }
    const tgt = driving ?? pl;
    const dx = tgt.pos.x - p.pos.x, dz = tgt.pos.z - p.pos.z, d = Math.hypot(dx, dz) || 1;
    const los = d < 45 && g.physics.lineOfSight(_v.set(p.pos.x, p.pos.y + 1.4, p.pos.z), _w.set(tgt.pos.x, tgt.pos.y + 1.2, tgt.pos.z));
    // face the target (cops shoot while moving, so the torso turns at a human rate)
    p.yaw += clamp(wrapPi(Math.atan2(dx, dz) - p.yaw), -5 * dt, 5 * dt);
    p.strafeT -= dt;
    if (p.strafeT <= 0) { p.strafeT = rnd(1.2, 2.6); p.strafe = Math.random() < 0.5 ? -1 : 1; }
    let mv = 0, st = 0;
    if (!los || d > 16) mv = 4.4; else if (d < 8) mv = -2.2; else st = p.strafe * 1.7;
    const rx = dz / d, rz = -dx / d;
    this._drive(p, dt, dx / d * mv + rx * st, dz / d * mv + rz * st, 6);
    p.fireT -= dt;
    p.shootT = (p.shootT || 0) - dt;
    p.setAnim(p.shootT > 0 ? 'shoot' : p.speed > 0.2 ? (p.speed > 4.3 ? 'sprint' : 'run') : 'idle', p.speed);
    if (los && p.fireT <= 0 && d < 40 && (!driving || true)) {
      p.fireT = rnd(0.85, 1.6);
      const o = _v.set(p.pos.x, p.pos.y + 1.4, p.pos.z);
      p.model.handR?.getWorldPosition?.(o);
      const aim = _w.set(tgt.pos.x - o.x + rnd(-0.9, 0.9), tgt.pos.y + 1.1 - o.y + rnd(-0.5, 0.5), tgt.pos.z - o.z + rnd(-0.9, 0.9)).normalize();
      g.combat.projectile({ pos: o.clone(), vel: aim.clone().multiplyScalar(52), damage: driving ? 1.5 : 4, kind: 'bullet', team: 'enemy', life: 1.2, source: null, world: true });
      g.audio?.play?.('hunter_shot', { pos: p.pos, volume: 0.5 });
      g.fx?.flash?.(o, 0xffd070, 2, 0.06);
      p.shootT = 0.3; p.setAnim('shoot', 1);
    }
  }

  // ===================================================================== melee by the player
  _playerMelee() {
    const g = this.game, pl = g.player;
    const st = pl.anim?.state;
    const isAtk = st === 'punch1' || st === 'punch2' || st === 'punch3' || st === 'kick' || st === 'uppercut' || st === 'smash';
    const key = isAtk ? st + ':' + Math.floor((pl.anim.t ?? 0) < 0.12 ? 1 : 0) : '';
    const fresh = isAtk && this._prevAtk !== st && (pl.anim.t ?? 0) < 0.2;
    this._prevAtk = isAtk ? st : '';
    void key;
    if (!fresh) return;
    const f = pl.forward;
    const range = pl.id === 'hulk' ? 3.6 : 2.5;
    for (const p of this.list) {
      if (!p.active || p.dead || p.hidden) continue;
      const dx = p.pos.x - pl.pos.x, dz = p.pos.z - pl.pos.z, d = Math.hypot(dx, dz);
      if (d > range || Math.abs(p.pos.y - pl.pos.y) > 2) continue;
      if ((dx * f.x + dz * f.z) / (d || 1) < 0.15 && d > 1.0) continue;
      const dmg = st === 'smash' ? 60 : st === 'uppercut' ? 28 : 16;
      p.takeDamage(dmg, { knockback: _x.set(dx / (d || 1) * 6, 3, dz / (d || 1) * 6), source: pl, kind: 'melee' });
    }
  }

  // ===================================================================== visuals
  _syncModel(p, dt, d) {
    const r = p.root;
    // far people stop casting shadows (one draw call fewer each in the shadow pass)
    const cs = d < 42;
    if (p._cs !== cs) { p._cs = cs; const mm = p.model.mesh; if (mm && p.model.lod !== 'low') mm.castShadow = cs; }
    // animation LOD: far peds update at half rate
    p._lodT = (p._lodT || 0) + dt;
    const lodStep = d > 55 ? 0.12 : d > 28 ? 0.05 : 0;
    // while the pose is held between rig updates, the body is held with it (walkers only): a pinned foot would otherwise slide with the
    // root's per-frame motion. The step is v * lodStep, 2 to 15 cm at 28 m and beyond, which is not visible there.
    if (p._lodT < lodStep) { if (p.state !== 'walk' && p.state !== 'idle' || p._lodHeld > 8) this._place(p); else p._lodHeld = (p._lodHeld || 0) + 1; return; }
    p._lodHeld = 0;
    const mdt = p._lodT; p._lodT = 0;
    p.anim.t += mdt;
    this._place(p);
    // the rig reads ground speed from mv.vel in model units (the body is scaled by k), so planted feet match the ground exactly
    const mv = p.mv, walking = p.state === 'walk' || p.state === 'flee' || p.state === 'idle' || p.state === 'fight' || p.state === 'cop' || p.state === 'leave';
    const ik = walking ? 1 / p.k : 0;
    mv.wp.set(p.pos.x / p.k, 0, p.pos.z / p.k); mv.vel.set(p.vel.x * ik, 0, p.vel.z * ik); mv.yaw = p.yaw; mv.hp = p.hp;
    const nsub = mdt > 0.05 ? Math.ceil(mdt / 0.05) : 1;   // the rig clamps dt to 0.05 s; far walkers step slower, so split it (the gait phase follows distance)
    for (let i = 0; i < nsub; i++) p.model.update?.(mdt / nsub, p.anim, mv);
    void r;
  }
  _place(p) {
    const r = p.root;
    const lie = Math.abs(Math.sin(p.tumble));
    r.position.set(p.pos.x, p.pos.y + H * 0.5 - lie * 0.14 * H, p.pos.z);
    r.rotation.set(p.tumble, p.yaw, 0);
  }
}
