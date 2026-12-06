// Molecular manipulation (Sentry, golden) / Tendril Grab (Void, shadow): lift an enemy or a vehicle, hold it in front of the hero,
// then hurl it along the camera aim (release) or crush it (attack). Bosses cannot be lifted.
//   const m = new Manip(hero); m.begin() -> bool; m.update(dt); m.throw(); m.crush(); m.cancel()
import * as THREE from 'three';

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const HOLD_H = 3.4, HOLD_D = 3.4, REACH = 26, THROW_SPEED = 36, THROW_DMG = 60, CRUSH_DMG = 120;

export class Manip {
  constructor(hero) {
    this.h = hero; this.game = hero.game;
    this.kind = null;        // 'enemy' | 'car'
    this.e = null; this.v = null; this.t = 0; this.g0 = 28;
    this.flying = [];        // enemies in flight: { e, dir, t, hit:Set }
  }
  get active() { return !!this.kind; }
  get target() { return this.e ?? this.v; }

  /** pick the best target in front of the camera and take hold of it. Returns false when there is nothing to lift. */
  begin() {
    const g = this.game, h = this.h;
    const fwd = g.cam.aimDirection(_a).normalize();
    const origin = h.center;
    let best = null, score = -1e9;
    for (const e of g.enemies?.list ?? []) {
      if (!e.alive || e.isBoss || e.untargetable || e.removed || e.captured) continue;
      _b.set(e.pos.x - origin.x, e.center.y - origin.y, e.pos.z - origin.z);
      const d = _b.length(); if (d > REACH || d < 0.5) continue;
      const dot = _b.multiplyScalar(1 / d).dot(fwd);
      if (dot < 0.45) continue;
      const s = dot * 10 - d * 0.12 + 4;     // prefer enemies over cars
      if (s > score) { score = s; best = { kind: 'enemy', e }; }
    }
    if (!best) {
      for (const v of g.vehicles?.list ?? []) {
        if (!v.active || v.reserve || v.wrecked || v.held || v.thrown || v.sinking || v === g.vehicles.driving) continue;
        _b.set(v.pos.x - origin.x, v.pos.y + 0.8 - origin.y, v.pos.z - origin.z);
        const d = _b.length(); if (d > REACH || d < 1) continue;
        const dot = _b.multiplyScalar(1 / d).dot(fwd);
        if (dot < 0.5) continue;
        const s = dot * 10 - d * 0.12;
        if (s > score) { score = s; best = { kind: 'car', v }; }
      }
    }
    if (!best) return false;
    this.kind = best.kind; this.t = 0;
    if (best.kind === 'enemy') {
      const e = this.e = best.e;
      this.g0 = e.gravity; e.gravity = 0; e.vel.set(0, 2, 0); e.launched = false; e.interrupt?.();
      e.captured = true;
    } else {
      const v = this.v = best.v;
      if (v.driver === 'ai') { g.peds?.ejectDriver?.(v, v.pos, true); g.events?.emit('crime', { severity: 1, pos: v.pos.clone(), kind: 'carjack' }); }
      v.driver = null; v.ai = null; v.held = true; v.asleep = false; v.chasing = false; v.parked = false;
    }
    return true;
  }

  holdPoint(out) {
    const h = this.h, sy = Math.sin(h.yaw), cy = Math.cos(h.yaw);
    return out.set(h.pos.x + sy * HOLD_D, h.pos.y + HOLD_H + 0.18 * Math.sin(this.t * 4), h.pos.z + cy * HOLD_D);
  }

  update(dt) {
    this._flights(dt);
    if (!this.kind) return;
    this.t += dt;
    const g = this.game, p = this.holdPoint(_c);
    if (this.kind === 'enemy') {
      const e = this.e;
      if (!e.alive || e.removed) { this._drop(); return; }
      // ease the victim to the hold point
      e.pos.lerp(p.sub(_b.set(0, e.height * 0.5, 0)), 1 - Math.exp(-9 * dt));
      e.vel.set(0, 0, 0); e.stunTimer = Math.max(e.stunTimer, 0.25); e.onGround = false; e.invuln = Math.max(e.invuln, 0);
      e.yaw += 6 * dt;
    } else {
      const v = this.v;
      if (v.wrecked || !v.active) { this._drop(); return; }
      v.pos.lerp(p, 1 - Math.exp(-8 * dt));
      v.yaw = this.h.yaw; v.pitch = 0.2 + 0.08 * Math.sin(this.t * 3); v.roll = 0.12 * Math.sin(this.t * 2.4); v.dist = 0; v.speed = 0; v.vel.set(0, 0, 0);
      g.vehicles._attachModel?.(v); v.syncGroup(); v.group.visible = true;
    }
  }

  /** hurl the held thing along the camera aim */
  throw() {
    if (!this.kind) return false;
    const g = this.game, h = this.h;
    const dir = g.cam.aimDirection(new THREE.Vector3()).normalize();
    if (this.kind === 'enemy') {
      const e = this.e; e.gravity = this.g0; e.captured = false;
      e.launch?.(); e.vel.copy(dir).multiplyScalar(THROW_SPEED);
      this.flying.push({ e, dir: dir.clone(), t: 0, hit: new Set([e]) });
      this.e = null;
    } else {
      const v = this.v, vs = g.vehicles;
      v.held = false; v.thrown = true; vs._attachModel?.(v);
      const d2 = dir.clone(); d2.y = Math.max(d2.y, -0.2) * 0.8 + 0.06; d2.normalize();
      g.combat.projectile({
        pos: v.pos.clone(), vel: d2.multiplyScalar(THROW_SPEED + 6), damage: 85, kind: 'rock', mesh: v.group, radius: 2.3, life: 3.2, gravity: 10,
        blast: 7, knockback: 20, up: 9, stun: 1.4, heavy: true, source: h,
        onExpire: (pr) => {
          v.thrown = false; v.pos.copy(pr.pos); v.pos.y = Math.max(0, v.pos.y - 0.2);
          v.hp = 0; v.wrecked = true; v.wreckT = 0; v.roll = (Math.random() < 0.5 ? 1 : -1) * 2.6; v.pitch = 0; v.vel.set(0, 0, 0); v.speed = 0; v.asleep = true; v.vy = 0;
          v.model?.setCharred?.(true); v.group.visible = true;
        },
      });
      this.v = null;
    }
    this.kind = null;
    g.audio?.play('throw'); g.cam.shake(0.25);
    return true;
  }

  /** crush the held thing (enemy takes heavy damage, vehicle is destroyed) */
  crush() {
    if (!this.kind) return false;
    const g = this.game, h = this.h;
    if (this.kind === 'enemy') {
      const e = this.e; e.gravity = this.g0; e.captured = false;
      const c = e.center.clone();
      g.fx?.burst(c, h.form === 'void' ? 0xc01040 : 0xffd870, 30, 7, 0.6, 0.3);
      g.fx?.ring(c, 3, h.form === 'void' ? 0xc01040 : 0xffd870, 0.4);
      e.takeDamage(CRUSH_DMG * (h.dmgMul ?? 1), { knockback: _a.set(0, -6, 0), stun: 1.2, source: h, kind: 'crush' });
      this.e = null;
    } else {
      const v = this.v; v.held = false; v.vel.set(0, 0, 0);
      g.fx?.burst(v.pos, 0xffd870, 24, 8, 0.6, 0.3);
      v.pos.y = Math.max(0, v.pos.y - 2);
      v.explode?.();
      g.combat?.aoe?.({ center: v.pos.clone(), radius: 6, damage: 55, knockback: 12, up: 6, stun: 0.8, source: h });
      this.v = null;
    }
    this.kind = null;
    g.audio?.play('smash'); g.cam.shake(0.45); h._rumble?.(0.6, 0.5, 160);
    return true;
  }

  _drop() {
    const g = this.game;
    if (this.kind === 'enemy' && this.e) { this.e.gravity = this.g0; this.e.captured = false; this.e.launch?.(); }
    if (this.kind === 'car' && this.v) { const v = this.v; v.held = false; v.vel.set(0, 0, 0); v.vy = 0; v.pitch = 0; v.roll = 0; v.speed = 0; v.pos.y = Math.max(0, g.physics.heightAt(v.pos.x, v.pos.z, v.pos.y + 1)); v.asleep = false; v.invuln = 0.5; }
    this.kind = null; this.e = null; this.v = null;
  }
  cancel() { this._drop(); for (const f of this.flying) { f.e.gravity = this.g0; } this.flying.length = 0; }

  _flights(dt) {
    const g = this.game;
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const f = this.flying[i], e = f.e;
      f.t += dt;
      let done = !e.alive || e.removed || f.t > 1.4;
      if (!done) {
        e.pos.addScaledVector(f.dir, THROW_SPEED * dt); e.vel.copy(f.dir).multiplyScalar(THROW_SPEED);
        _a.set(e.pos.x, e.pos.y + e.height * 0.5, e.pos.z);
        for (const o of g.enemies?.list ?? []) {
          if (f.hit.has(o) || !o.alive) continue;
          if (o.center.distanceTo(_a) < 1.7) { f.hit.add(o); o.takeDamage(35 * (this.h.dmgMul ?? 1), { knockback: _b.copy(f.dir).multiplyScalar(10).setY(4), stun: 0.8, source: this.h, kind: 'throw' }); }
        }
        if (g.physics.inside(_a) || e.pos.y < 0.05) done = true;
      }
      if (done) {
        this.flying.splice(i, 1);
        if (!e.alive || e.removed) continue;
        e.vel.set(0, 0, 0);
        g.combat.aoe({ center: e.center.clone(), radius: 4.5, damage: 30, knockback: 10, up: 5, stun: 0.8, source: this.h });
        e.takeDamage(THROW_DMG * (this.h.dmgMul ?? 1), { knockback: _b.set(0, 3, 0), stun: 1.4, source: this.h, kind: 'throw' });
        g.fx?.shockwave(e.pos.clone(), 5, this.h.form === 'void' ? 0xc01040 : 0xffd870);
        g.audio?.play('heavyhit', { pos: e.pos });
      }
    }
  }
}
