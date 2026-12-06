// Avengers base camp: the state machine behind `game.base`.
//
//   game.base.inside            true while the hero is in the interior hub (built far above the map, see interior.js)
//   game.base.busy              true during a fade (gameplay input is frozen)
//   game.base.enter(doorId)     fade, then arrive in the hub          game.base.exit(dest?)  fade, then back on the landing pad (or at dest)
//   game.base.returnToBase()    pause menu entry: fade and appear on the landing pad of the current map
//   game.base.prompt()          context prompt text for the HUD (door / station in reach), or null
//   game.base.tryInteract()     the F / Triangle press: enters at a door, or uses the station you stand at
//   game.base.heal()            medical bay: every hero back to full health, wanted level cleared
//   game.base.fastTravelList()  [{ name, pos }] for the holo-table; game.base.travelTo(dest)
//
// The world pauses while you are inside: main.js skips vehicles / peds / combat / campaign updates and the enemy manager returns
// early, so nothing spawns and police lose track (vehicles.baseTick). The map's own lights are re-tuned for the interior each
// frame and restored on the way out.
import * as THREE from 'three';
import { Interior, ROOM } from './interior.js';

const _v = new THREE.Vector3(), _w = new THREE.Vector3();
const ARRIVE = { x: 0, z: 9.4 };   // local coordinates inside the hub

export class BaseCamp {
  constructor(game) {
    this.game = game;
    this.inside = false;
    this.busy = false;
    this.interior = null;
    this.armed = true;
    this._ph = 'idle'; this._t = 0; this._fn = null;
    this._exitCd = 0;
    this._saved = false;
    this._station = null;
    this._flash = 0;
    this._padT = 0; this._awayT = 0; this._padArmed = true;
  }

  get site() { return this.game.world?.base ?? null; }
  get available() { return !!this.interior && !!this.site; }

  // ------------------------------------------------------------------------------------------------------------ build
  build() {
    const g = this.game, site = this.site;
    if (!site || this.interior) return;
    const b = g.world.bounds;
    // a sealed room high above the far corner of the map: inside the world bounds (so nothing clamps the hero) but nobody goes there
    const origin = new THREE.Vector3(b.minX + 40, 1400, b.minZ + 40);
    this.interior = new Interior(g, origin, { title: this.site.short }).build();
    g.scene.add(this.interior.group);
    this._buildStudioEnv();
    // compile the interior's shaders now (behind the loading screen) instead of hitching on the first visit
    try { g.renderer.compile(g.scene, g.camera); } catch (e) { console.warn('base shader precompile failed', e); }
    this.interior.group.visible = false;
    this.origin = origin;
  }

  /** a bright neutral studio environment for reflections while inside (the sky's own would be black at night) */
  _buildStudioEnv() {
    const g = this.game;
    try {
      const sc = new THREE.Scene();
      const geo = new THREE.SphereGeometry(20, 24, 12);
      const col = [], p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) { const y = p.getY(i) / 20; const t = THREE.MathUtils.clamp(y * 0.5 + 0.5, 0, 1); col.push(0.25 + t * 1.2, 0.3 + t * 1.3, 0.38 + t * 1.5); }
      geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      sc.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
      for (const [x, z] of [[-8, -6], [8, -6], [0, 8]]) {
        const pnl = new THREE.Mesh(new THREE.PlaneGeometry(10, 3), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 3.2, 3.6), side: THREE.DoubleSide }));
        pnl.position.set(x, 12, z); pnl.rotation.x = Math.PI / 2; sc.add(pnl);
      }
      const pm = new THREE.PMREMGenerator(g.renderer);
      this._studio = pm.fromScene(sc, 0.03);
      pm.dispose();
    } catch (e) { console.warn('studio env failed', e); this._studio = null; }
  }

  // ------------------------------------------------------------------------------------------------------------ rules
  /** can the player use the base right now? */
  canUse() {
    const g = this.game;
    if (g.state !== 'playing' || !g.player || g.player.dead) return false;
    return !this.blockReason();
  }
  /** why the base is off limits right now (or '') */
  blockReason() {
    const g = this.game;
    if (g.mode === 'campaign' && g.campaign?.active) return 'Not available during a mission';
    const b = g.enemies?.boss;
    if (b && b.alive !== false && !b.removed) return 'Not available during a boss fight';
    return '';
  }

  // ------------------------------------------------------------------------------------------------------------ transitions
  _go(fn) {
    if (this.busy) return false;
    this.busy = true; this._ph = 'out'; this._t = 0; this._fn = fn;
    this.game.input.consume?.('interact');
    return true;
  }

  enter(doorId) {
    const site = this.site;
    if (!this.available || this.inside || !this.canUse()) return false;
    const door = site.doors.find((d) => d.id === doorId) ?? site.doors[0];
    return this._go(() => this._arrive(door));
  }

  exit(dest = null) {
    if (!this.inside) return false;
    return this._go(() => this._depart(dest));
  }

  /** pause menu: fade and appear on the landing pad, from anywhere on the map */
  returnToBase() {
    const g = this.game;
    if (!this.available) return false;
    if (this.inside) return this.exit();
    if (this.blockReason()) { g.hud?.toast?.(this.blockReason()); return false; }
    return this._go(() => { this._placeOnPad(); this._exitCd = 1.5; this.armed = false; this._padArmed = false; this._awayT = 0; g.hud?.toast?.('Landing pad: Avengers Tower'); });
  }

  travelTo(dest) { return this.exit(dest); }

  reset() {
    if (!this.inside && !this.busy) return;
    this._leaveInterior();
    this.busy = false; this._ph = 'idle'; this._fn = null;
    this.game.hud?.baseFade?.(0);
  }

  _arrive(door) {
    const g = this.game, p = g.player, I = this.interior;
    this._captureWindow();
    if (g.vehicles?.driving) g.vehicles.tryInteract?.();
    g.vehicles?.loseTrack?.();
    this.inside = true;
    I.group.visible = true;
    g.world.group.visible = false;
    if (g.world.atmo?.sky) g.world.atmo.sky.visible = false;
    this._place(I.toWorld(ARRIVE.x, 0.06, ARRIVE.z, _v), Math.PI);
    g.audio?.play?.('ui_select');
    g.hud?.toast?.(`${this.site.name}`);
    this._flash = 0;
    void door;
  }

  _depart(dest) {
    const g = this.game;
    this._leaveInterior();
    if (dest) this._place(dest.pos, dest.yaw ?? 0);
    else this._placeOnPad();
    this._exitCd = 1.5; this.armed = false; this._padArmed = false; this._awayT = 0;
    g.hud?.toast?.(dest ? `Arrived: ${dest.name ?? 'destination'}` : 'Landing pad');
  }

  _leaveInterior() {
    const g = this.game, w = g.world;
    this.inside = false;
    if (this.interior) this.interior.group.visible = false;
    if (w?.group) w.group.visible = true;
    if (w?.atmo?.sky) w.atmo.sky.visible = true;
    // put the map's own lighting back (setTime re-applies the whole palette; the environment map is kept)
    const a = w?.atmo;
    if (a) {
      try { a.setTime(a.t, false, true); } catch { /* ignore */ }
      if (a.envRT) { g.scene.environment = a.envRT.texture; g.scene.environmentIntensity = a.pal.env; }
    }
  }

  _placeOnPad() {
    const pad = this.site.pad;
    this._place(pad.pos, pad.yaw ?? 0);
  }

  _place(pos, yaw) {
    const g = this.game, p = g.player;
    if (!p) return;
    if (g.vehicles?.driving) g.vehicles.tryInteract?.();
    const moving = !p.onGround && p.customMovement;   // mid swing / flight / dive
    p.pos.copy(pos); p.vel.set(0, 0, 0); p.yaw = yaw;
    p.onGround = false; p.groundContact = null; p.wallContact = null;
    // heroes mid swing / flight: reset their movement state the way a hero switch does
    if (moving) { try { const v = p.pos.clone(); p.deactivate(); p.activate(v, null, yaw); } catch { /* ignore */ } }
    g.cam.recenter?.(yaw);
    g.fx?.ring?.(_w.set(pos.x, pos.y + 0.15, pos.z), 3.2, 0x5fd6ff, 0.6);
  }

  // ------------------------------------------------------------------------------------------------------------ window backdrop
  /** render the real city once, from the tower, into a texture for the hub's big window */
  _captureWindow() {
    const g = this.game, r = g.renderer, I = this.interior, site = this.site;
    if (!I || !site?.window) return;
    try {
      const W = 1600, H = Math.round(W / I.windowAspect);
      const rt = this._rt || (this._rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, depthBuffer: true }));
      const cam = this._snapCam || (this._snapCam = new THREE.PerspectiveCamera(32, W / H, 1, 4000));
      cam.position.copy(site.window.cam); cam.lookAt(site.window.look); cam.updateMatrixWorld(true);
      const hero = g.player?.model?.group, hv = hero?.visible, iv = I.group.visible;
      if (hero) hero.visible = false;
      I.group.visible = false;
      const prev = r.getRenderTarget();
      r.setRenderTarget(rt); r.clear(); r.render(g.scene, cam); r.setRenderTarget(prev);
      if (hero) hero.visible = hv;
      I.group.visible = iv;
      I.setBackdrop(rt.texture);
    } catch (e) { console.warn('base window capture failed', e); }
  }

  // ------------------------------------------------------------------------------------------------------------ per frame
  update(rawDt) {
    const g = this.game;
    if (!this.interior) return;
    if (this.inside && g.state === 'menu') this.reset();
    if (this._exitCd > 0) this._exitCd -= rawDt;
    if (this.busy) this._tickFade(rawDt);
    if (this.inside) this._tickInside(rawDt);
    else if (!this.busy) this._tickOutside(rawDt);
  }

  _tickFade(dt) {
    const hud = this.game.hud;
    this._t += dt;
    if (this._ph === 'out') {
      hud?.baseFade?.(Math.min(1, this._t / 0.3));
      if (this._t >= 0.3) { const f = this._fn; this._fn = null; try { f?.(); } catch (e) { console.error(e); } this._ph = 'hold'; this._t = 0; hud?.baseFade?.(1); }
    } else if (this._ph === 'hold') {
      if (this._t >= 0.15) { this._ph = 'in'; this._t = 0; }
    } else {
      const a = 1 - this._t / 0.4;
      hud?.baseFade?.(Math.max(0, a));
      if (this._t >= 0.4) { this.busy = false; this._ph = 'idle'; hud?.baseFade?.(0); }
    }
  }

  _tickInside(dt) {
    const g = this.game, I = this.interior, w = g.world, a = w?.atmo;
    I.update(dt);
    g.vehicles?.baseTick?.(dt);
    // the map's lights would flood or starve a sealed room: use a fixed, bright, neutral set while inside
    if (a) {
      a.hemi.color.setRGB(0.85, 0.92, 1.0); a.hemi.groundColor.setRGB(0.32, 0.3, 0.3); a.hemi.intensity = 0.95;
      a.sun.color.setRGB(1.0, 0.96, 0.9); a.sun.intensity = 0.75;
      a.moon.intensity = 0;
      const f = g.scene.fog; if (f) f.density = 0;
      if (this._studio) { g.scene.environment = this._studio.texture; g.scene.environmentIntensity = 0.5; }
    }
    if (this._flash > 0) { this._flash -= dt; I.mats.glow.color.setScalar(1 + this._flash * 0.6); } else I.mats.glow.color.setScalar(1);
    this._station = this.busy ? null : this._stationAt();
  }

  _local(out = _w) { const p = this.game.player.pos, o = this.origin; return out.set(p.x - o.x, p.y - o.y, p.z - o.z); }
  _stationAt() {
    const p = this.game.player;
    if (!p || p.dead || this.game.state !== 'playing') return null;
    const l = this._local();
    if (l.y > 4 || l.y < -1) return null;
    return this.interior.zoneAt(l.x, l.z);
  }

  /** door the player stands in front of (or null). `pad` expands the rectangle for the prompt, 0 for the auto-enter test. */
  _doorAt(pad = 0) {
    const p = this.game.player, site = this.site;
    if (!p || !site) return null;
    for (const d of site.doors) {
      const [x0, x1, z0, z1] = d.rect;
      if (p.pos.x > x0 - pad && p.pos.x < x1 + pad && p.pos.z > z0 - pad && p.pos.z < z1 + pad && p.pos.y > d.yMin && p.pos.y < d.yMax) return d;
    }
    return null;
  }

  _tickOutside(dt) {
    const g = this.game, p = g.player, site = this.site;
    if (!p || g.state !== 'playing' || !p.active) return;
    const near = this._doorAt(7);
    if (!near && this._exitCd <= 0) this.armed = true;
    // landing on the pad: standing on the deck for a moment after a real landing (airborne or elsewhere for a second first) goes in.
    // After leaving the base the hero starts out on the pad, so the pad is not armed until they have been away from it.
    const onPad = !!p.onGround && !!site?.padIds?.includes(p.groundContact?.data?.id);
    if (onPad) this._padT += dt; else { this._padT = 0; this._awayT += dt; }
    if (this._awayT > 1.0) this._padArmed = true;
    if (onPad && this._padT > 0) this._awayT = 0;
    if (!this.armed || this._exitCd > 0 || !this.canUse() || g.vehicles?.driving) return;
    if (onPad && this._padArmed && this._padT > 0.7) { this._padArmed = false; this.enter(site.doors[site.doors.length - 1].id); return; }
    const d = this._doorAt(0);
    if (d && d.auto && p.onGround) this.enter(d.id);
  }

  // ------------------------------------------------------------------------------------------------------------ prompts + interaction
  prompt() {
    const g = this.game;
    if (this.busy || g.state !== 'playing' || g.vehicles?.driving) return null;
    if (this.inside) {
      switch (this._station) {
        case 'exit': return `Leave ${this.site.short ?? 'the base'}`;
        case 'holo': return 'Mission table';
        case 'lineup': return 'Hero lineup';
        case 'armoury': return 'Armoury';
        case 'medical': return 'Medical bay';
        case 'save': return 'Save point';
        default: return null;
      }
    }
    if (this._exitCd > 0 || !this.canUse()) return null;
    const d = this._doorAt(5);
    return d ? d.label : null;
  }

  tryInteract() {
    const g = this.game;
    if (this.busy || g.state !== 'playing' || !g.player || g.player.dead) return false;
    if (!this.inside) {
      if (this._exitCd > 0 || !this.canUse()) return false;
      const d = this._doorAt(5);
      if (!d) return false;
      return this.enter(d.id);
    }
    switch (this._station) {
      case 'exit': return this.exit();
      case 'medical': this.heal(); return true;
      case 'save': this.save(); return true;
      case 'holo': case 'lineup': case 'armoury': return !!g.hud?.openBasePanel?.(this._station);
      default: return false;
    }
  }

  // ------------------------------------------------------------------------------------------------------------ station functions
  heal() {
    const g = this.game;
    for (const h of Object.values(g.heroes || {})) {
      h.hp = h.maxHp; h.dead = false;
      if (h.invuln !== undefined) h.invuln = Math.max(h.invuln, 0.5);
    }
    const v = g.vehicles;
    if (v) { v.wanted = 0; v.heat = 0; v._unseenT = 0; v.loseTrack?.(); }
    g.peds?.dismissCops?.();
    const p = g.player;
    if (p) {
      g.fx?.burst?.(p.center ?? _w.set(p.pos.x, p.pos.y + 1, p.pos.z), 0x55ff99, 36, 6, 0.8, 0.3);
      g.fx?.ring?.(_v.set(p.pos.x, p.pos.y + 0.12, p.pos.z), 3.6, 0x55ff99, 0.7);
    }
    g.hud?.setHero?.(g.player);
    g.hud?.toast?.('All heroes restored. Wanted level cleared');
    g.audio?.play?.('pickup');
    this._flash = 0.8;
    g.events?.emit?.('base:heal');
  }

  save() {
    const g = this.game;
    try { g.saveSettings?.(); g.campaign?.save?.(); } catch { /* storage may be unavailable */ }
    g.hud?.toast?.('Progress saved');
    g.audio?.play?.('ui_select');
    this._flash = 0.6;
    g.events?.emit?.('base:save');
  }

  // ------------------------------------------------------------------------------------------------------------ fast travel
  /** a standable point near (x, z): open ground, not inside a box, not in water */
  safeSpot(x, z, startY = 3) {
    const g = this.game, ph = g.physics, w = g.world;
    const ok = (px, pz) => {
      const gy = ph.heightAt(px, pz, startY);
      if (gy > 1.5 && startY < 10) return null;
      // clear all round the feet, knees and head
      for (const dy of [0.3, 1.0, 1.8]) for (const [ox, oz] of [[0, 0], [0.9, 0], [-0.9, 0], [0, 0.9], [0, -0.9]]) {
        if (ph.inside(_v.set(px + ox, gy + dy, pz + oz))) return null;
      }
      _w.set(px, gy + 0.05, pz);
      const tmp = { pos: _w.clone(), vel: null };
      if (w.constrain?.(tmp) && (Math.abs(tmp.pos.x - px) > 0.1 || Math.abs(tmp.pos.z - pz) > 0.1)) return null;
      // the real test: a tall capsule dropped here must not be pushed anywhere by the physics
      const f0 = new THREE.Vector3(px, gy + 0.08, pz), f = f0.clone();
      ph.resolveCapsule(f, 0.6, 2.4, null);
      if (f.distanceTo(f0) > 0.06) return null;
      return f0;
    };
    for (let r = 0; r <= 160; r += r < 24 ? 4 : 10) {
      const n = r === 0 ? 1 : Math.max(8, Math.round(r / 3));
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2;
        const s = ok(x + Math.cos(a) * r, z + Math.sin(a) * r);
        if (s) return s;
      }
    }
    return new THREE.Vector3(x, 0.1, z);
  }

  fastTravelList() {
    const g = this.game, out = [];
    const lm = g.world?.landmarks ?? {};
    const skip = /^Avengers/;
    for (const [name, v] of Object.entries(lm)) {
      if (skip.test(name) || !v) continue;
      // elevated landmarks (roofs, deck tops) travel to the surface beneath them; flat ones keep their own height
      let pos;
      if (name === 'Bridge Deck' || name === 'South Bridge' || name === 'Helix Bridge' || name === 'SkyPark') pos = new THREE.Vector3(v.x, v.y + 0.1, v.z);
      else pos = this.safeSpot(v.x, v.z);
      out.push({ name, pos, yaw: 0 });
    }
    return out;
  }

  /** quick numbers for tests / HUD */
  describe() { return { inside: this.inside, busy: this.busy, station: this._station, origin: this.origin?.toArray?.(), room: ROOM }; }
}
