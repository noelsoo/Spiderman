// DOCTOR DOOM (boss) + DOOMBOT (minion).
// Doom hovers behind a mystic / tech FORCE SHIELD. Damage goes into the shield (heavy hits count x1.8) until it breaks; then Doom crashes to
// the ground and is EXPOSED for 4.2 to 5.5 s (full damage x1.25, no attacks), after which the shield re-forms. Phases at 66% and 33% of his
// health: HP cannot drop below a phase line until the phase change has played, and a phase change never starts during an exposed window.
// Kit (every big attack has a visible windup and sets enemy.windup so spider-sense and parries read it):
//   Gauntlet blast     fan of green bolts (1 / 3 / 5)               Lightning     ground marks, then bolts strike (jump / run out)
//   Mystic circles     glyphs on the floor that explode after 1.6 s  Doombots      summons iron-masked automatons (max 2 / 3 / 4)
//   Smite              close-range gauntlet punish (windup 0.75 s)   Slam (P2+)    dives onto a marker, ring wave you can jump
//   DOOM'S JUDGEMENT (P3)  arena-wide sigil, 3.6 s telegraph, glowing SAFE ZONES; anyone outside them on the ground is hit, then Doom is drained
// FAIRNESS: stays low enough for melee heroes to reach (hover 1.6 m), slams and smites bring him to arm's length, every shield break gives a
// >= 4.2 s window, ranged heroes break the shield from distance, nothing deals more than 38 damage to the player in one go.
import * as THREE from 'three';
import { registerEnemy } from '../index.js';
import { Enemy, rnd, clamp } from '../Enemy.js';
import '../../models/doom.js';
import { BossB, _o, _a, _b, _f, _d, fireBolt } from './b_base.js';

const GREEN = 0x7dffa0, DEEP = 0x35d070, LIME = 0xd8ff60, SAFE = 0xa8ecff, WARN = 0xffe040;
const HEAVY_KINDS = new Set(['hammer', 'rock', 'missile', 'aoe', 'shield', 'lightning', 'slam', 'shock', 'clap', 'charge', 'nova', 'throw', 'crush', 'void']);

// ---------------------------------------------------------------------------------------------------- ground glyph markers
let GLYPH = null;
function glyphTexture() {
  if (GLYPH) return GLYPH;
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.clearRect(0, 0, 256, 256); x.strokeStyle = '#fff'; x.fillStyle = '#fff'; x.lineCap = 'round';
  x.lineWidth = 6; x.beginPath(); x.arc(128, 128, 120, 0, 6.3); x.stroke();
  x.lineWidth = 3; x.beginPath(); x.arc(128, 128, 104, 0, 6.3); x.stroke();
  x.lineWidth = 4; x.beginPath(); x.arc(128, 128, 62, 0, 6.3); x.stroke();
  for (let i = 0; i < 24; i++) { const a = (i / 24) * 6.283; x.beginPath(); x.moveTo(128 + Math.cos(a) * 104, 128 + Math.sin(a) * 104); x.lineTo(128 + Math.cos(a) * 118, 128 + Math.sin(a) * 118); x.stroke(); }
  x.lineWidth = 4;   // hexagram
  for (const off of [0, Math.PI / 3]) { x.beginPath(); for (let i = 0; i < 3; i++) { const a = off + (i / 3) * 6.283 - Math.PI / 2; const px = 128 + Math.cos(a) * 100, py = 128 + Math.sin(a) * 100; if (i) x.lineTo(px, py); else x.moveTo(px, py); } x.closePath(); x.stroke(); }
  for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.283; x.beginPath(); x.arc(128 + Math.cos(a) * 84, 128 + Math.sin(a) * 84, 5, 0, 6.3); x.fill(); }
  const g = x.createRadialGradient(128, 128, 0, 128, 128, 120); g.addColorStop(0, 'rgba(255,255,255,0.28)'); g.addColorStop(1, 'rgba(255,255,255,0.05)');
  x.fillStyle = g; x.beginPath(); x.arc(128, 128, 118, 0, 6.3); x.fill();
  GLYPH = new THREE.CanvasTexture(c);
  return GLYPH;
}

/** Pooled floor glyphs: telegraphs for circles, lightning marks, slam targets, the Judgement sigil and its safe zones. */
class MarkPool {
  constructor(game, n = 18) {
    this.game = game; this.list = [];
    this.geo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    for (let i = 0; i < n; i++) {
      const mat = new THREE.MeshBasicMaterial({ map: glyphTexture(), color: GREEN, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      const mesh = new THREE.Mesh(this.geo, mat); mesh.visible = false; mesh.frustumCulled = false; mesh.renderOrder = 4;
      game.scene.add(mesh);
      this.list.push({ mesh, mat, on: false });
    }
    this.cursor = 0;
  }
  /** o: { pos, r, tele (seconds to fire; <= 0 for a persistent marker), color, spin, hold (seconds the marker lingers after firing), onFire(mark) } */
  add(o) {
    let m = null;
    for (let k = 0; k < this.list.length; k++) { const c = this.list[(this.cursor + k) % this.list.length]; if (!c.on) { m = c; this.cursor = (this.cursor + k + 1) % this.list.length; break; } }
    if (!m) { m = this.list[this.cursor]; this.cursor = (this.cursor + 1) % this.list.length; }
    m.on = true; m.t = 0; m.tele = o.tele ?? 1.5; m.r = o.r ?? 3; m.fired = false; m.hold = o.hold ?? 0.35; m.onFire = o.onFire ?? null; m.spin = o.spin ?? 1; m.life = o.life ?? 0;
    m.pos = o.pos.clone(); m.mat.color.set(o.color ?? GREEN); m.kind = o.kind ?? 'rune'; m.tag = o.tag ?? null;
    m.mesh.position.set(m.pos.x, m.pos.y + 0.07, m.pos.z); m.mesh.scale.set(m.r, 1, m.r); m.mesh.visible = true;
    return m;
  }
  update(dt) {
    for (const m of this.list) {
      if (!m.on) continue;
      m.t += dt;
      m.mesh.rotation.y += dt * m.spin * (m.fired ? 3 : 0.8);
      if (m.tele > 0) {
        if (!m.fired) {
          const k = clamp(m.t / m.tele, 0, 1);
          m.mat.opacity = 0.25 + 0.55 * k * (0.8 + 0.2 * Math.sin(m.t * (8 + k * 14)));
          m.mesh.scale.set(m.r * (0.55 + 0.45 * Math.min(1, m.t / 0.3)), 1, m.r * (0.55 + 0.45 * Math.min(1, m.t / 0.3)));
          if (m.t >= m.tele) { m.fired = true; m.t = 0; m.onFire?.(m); m.mat.opacity = 1; }
        } else {
          m.mat.opacity = Math.max(0, 1 - m.t / m.hold);
          m.mesh.scale.setScalar(m.r * (1 + m.t * 1.2));
          if (m.t >= m.hold) { m.on = false; m.mesh.visible = false; }
        }
      } else {            // persistent until cleared (safe zones): gentle pulse, optional lifetime
        m.mat.opacity = 0.55 + 0.25 * Math.sin(m.t * 4);
        if (m.life > 0 && m.t >= m.life) { m.on = false; m.mesh.visible = false; }
      }
    }
  }
  clearTag(tag) { for (const m of this.list) if (m.on && m.tag === tag) { m.on = false; m.mesh.visible = false; } }
  clear() { for (const m of this.list) { m.on = false; m.mesh.visible = false; } }
  dispose() { for (const m of this.list) { this.game.scene.remove(m.mesh); m.mat.dispose(); } this.geo.dispose(); this.list.length = 0; }
}

// ---------------------------------------------------------------------------------------------------- the boss
export class Doom extends BossB {
  constructor(game, manager, opts = {}) {
    super(game, manager, { kind: 'doom', modelId: 'doom', name: 'DOCTOR DOOM', hp: 4200, radius: 0.55, height: 2.0, speed: 6.4, mass: 9, gravity: 28, poise: 9999, deathColor: GREEN });
    this.cd = { any: 2.5, blast: 1, light: 6, circ: 4, summon: 9, smite: 0, slam: 8, judge: 5 };
    this.hoverH = 1.6; this.flying = true; this.flyAccel = 16;
    this.shieldMax = 470; this.shield = this.shieldMax; this.shieldOn = true; this.exposedT = 0; this.sinceHit = 9; this.sparkT = 0;
    this.dirSign = Math.random() < 0.5 ? -1 : 1; this.dirT = 2.5; this.nearT = 0;
    this.marks = new MarkPool(game);
    this.arena = new THREE.Vector3(); this.safe = [];
    this._bolts = 0; this.waveR = 0; this.waveHit = false; this.slamAt = new THREE.Vector3();
    this.model.fx.shield = 1;
  }

  // ---------------------------------------------------------------- damage: shield first, exposed windows, phase lines
  damageMult(a, o) { return this.exposedT > 0 ? 1.25 : 1; }
  takeDamage(amount, o = {}) {
    if (!this.alive || amount <= 0 || this.invuln > 0) return 0;
    if (this.shieldOn) {
      const kind = o.kind ?? 'melee';
      const heavy = amount >= 28 || HEAVY_KINDS.has(kind);
      const dmg = amount * (heavy ? 1.8 : 1);
      this.shield = Math.max(0, this.shield - dmg); this.sinceHit = 0; this.model.fx.hit = 1; this.flash = 0.06;
      const g = this.game;
      g.fx.hitSpark(_o.set(this.pos.x + rnd(-0.6, 0.6), this.pos.y + this.height * 0.6 + rnd(-0.4, 0.4), this.pos.z + rnd(-0.6, 0.6)), GREEN, heavy);
      if (heavy || Math.random() < 0.3) g.audio?.play?.('shield', { pos: this.pos, pitch: 0.8 + Math.random() * 0.5 });
      if (this.shield <= 0) this._breakShield(heavy);
      return amount * 0.6;
    }
    const before = this.hp;
    // never more than 10% of his health in one blow
    const dealt = super.takeDamage(Math.min(amount, this.maxHp * 0.1), o);
    // phase lines: health cannot pass 66% / 33% until that phase has played out
    const floor = this.phase === 1 ? this.maxHp * 0.66 - 1 : this.phase === 2 ? this.maxHp * 0.33 - 1 : 0;
    if (this.phase < 3 && this.hp < floor) this.hp = Math.min(before, floor);
    return dealt;
  }
  canStagger() { return false; }

  _breakShield(heavy) {
    const g = this.game;
    this.shieldOn = false; this.shield = 0;
    this.exposedT = [5.5, 4.8, 4.2][this.phase - 1];
    this.cancelAttack();
    this._go('exposed');
    this.flying = false; this.vel.y = Math.min(this.vel.y, -2);
    g.fx.explosion(this.center, 3, GREEN); g.fx.shockwave(_o.set(this.pos.x, this.pos.y + 0.1, this.pos.z), 9, GREEN);
    g.fx.burst(this.center, GREEN, 40, 9, 0.8, 0.3);
    g.audio?.play?.('glass'); g.audio?.play?.('heavyhit'); g.cam.shake(0.5); g.slowmo?.(0.1, 0.2);
    this.say('SHIELD DOWN!', GREEN);
    this.model.fx.hit = 1.5;
    void heavy;
  }
  _raiseShield() {
    this.shieldOn = true; this.shield = this.shieldMax * [1, 1.15, 1.3][this.phase - 1]; this.sinceHit = 0; this.exposedT = 0;
    this.game.fx.ring(_o.set(this.pos.x, this.pos.y + 0.12, this.pos.z), 5, GREEN, 0.5);
    this.game.audio?.play?.('shield', { pos: this.pos, pitch: 0.7 });
    this.say('SHIELD', DEEP);
  }
  cancelAttack() { this.attacking = false; this.windup = 0; this.model.fx.charge = 0; this.marks.clearTag('judge'); this.marks.clearTag('safe'); this.safe.length = 0; }

  // ---------------------------------------------------------------- helpers
  muz(out, left = false) { return this.muzzle(out, left ? 'handL' : 'handR'); }
  floor(x, z) { return this.game.physics.heightAt(x, z, this.pos.y + 2.5); }
  hoverTo(tx, tz, speed, extraH = 0) {
    const gy = this.floor(tx, tz);
    this.steer(tx, gy + this.hoverH + extraH + Math.sin(this.stateT * 2.2 + this.seed()) * 0.12, tz, speed);
  }
  seed() { return (this.id0 ??= Math.random() * 6); }
  markPoint(x, z) { return _d.set(x, this.floor(x, z), z); }
  /** damage the player if inside a horizontal circle (ground-bound: heroes high above the floor are missed) */
  hitCircle(cx, cz, r, dmg, kn = 9, up = 6, yTop = 4) {
    const pl = this.game.player; if (!pl || pl.dead) return false;
    if (Math.hypot(pl.pos.x - cx, pl.pos.z - cz) > r || pl.pos.y > this.floor(cx, cz) + yTop) return false;
    if (this.game.combat.damagePlayer(dmg, _o.set(cx, pl.pos.y, cz), this)) {
      const h = Math.hypot(pl.pos.x - cx, pl.pos.z - cz) || 1;
      pl.vel.x += (pl.pos.x - cx) / h * kn; pl.vel.z += (pl.pos.z - cz) / h * kn; pl.vel.y = Math.max(pl.vel.y, up);
      return true;
    }
    return false;
  }
  get arenaR() { return 26; }

  // ---------------------------------------------------------------- ai
  introStart() { this.arena.copy(this.pos); this.say('KNEEL', GREEN, { size: 1.8 }); }
  think(dt) {
    const pl = this.target, fx = this.model.fx;
    this.marks.update(dt);
    fx.shield += ((this.shieldOn ? 1 : 0) - fx.shield) * Math.min(1, 6 * dt);
    this.sinceHit += dt;
    if (this.shieldOn && this.shield < this.shieldMax * [1, 1.15, 1.3][this.phase - 1] && this.sinceHit > 5) this.shield = Math.min(this.shieldMax * [1, 1.15, 1.3][this.phase - 1], this.shield + 70 * dt);
    if (!this.shieldOn && this.exposedT > 0) {
      this.exposedT -= dt;
      this.sparkT -= dt;
      if (this.sparkT <= 0) { this.sparkT = 0.12; this.game.fx.burst(_o.set(this.pos.x + rnd(-0.4, 0.4), this.pos.y + rnd(0.3, 1.9), this.pos.z + rnd(-0.4, 0.4)), GREEN, 2, 3, 0.4, 0.12); }
    }
    if (!pl) { this.setAnim('idle', 1); return; }
    if (this.pendingPhase !== this.phase && (this.state === 'chase' || this.state === 'rec')) { this._startPhase(); return; }
    switch (this.state) {
      case 'intro': this.setAnim('cast', 0.8); this.facePlayer(dt, 4); this.hoverTo(this.pos.x, this.pos.z, 3, 0.6); fx.charge = clamp(this.stateT / 1.6, 0, 1) * 0.6; if (this.stateT > 1.8) { fx.charge = 0; this.cd.any = 0.8; this._go('chase'); } break;
      case 'chase': this._chase(dt); break;
      case 'blast': this._blast(dt); break;
      case 'light': this._lightning(dt); break;
      case 'circ': this._circles(dt); break;
      case 'summon': this._summon(dt); break;
      case 'smite': this._smite(dt); break;
      case 'slam': this._slam(dt); break;
      case 'judge': this._judge(dt); break;
      case 'phase': this._phaseState(dt); break;
      case 'exposed': this._exposed(dt); break;
      case 'rec':
        this.attacking = false; this.windup = 0; fx.charge = 0; this.setAnim('idle', 1); this.facePlayer(dt, 3);
        this.hoverTo(this.pos.x, this.pos.z, 2);
        if (this.stateT > this._rt) this._go('chase');
        break;
      default: this._go('chase');
    }
  }
  _recover(t) { this._rt = t; this.attacking = false; this.windup = 0; this.model.fx.charge = 0; this._go('rec'); }

  _chase(dt) {
    const pl = this.target, sp = this.sp, d = this.dist;
    this.attacking = false; this.windup = 0; this.model.fx.charge = 0;
    this.facePlayer(dt, 6);
    this.flying = true;
    this.dirT -= dt; if (this.dirT <= 0) { this.dirSign = -this.dirSign; this.dirT = rnd(2, 4); }
    // keep a conversation distance: close in when far, back off when crowded, orbit otherwise
    const want = this.phase === 1 ? 11 : 9.5;
    const ang = Math.atan2(this.pos.x - pl.pos.x, this.pos.z - pl.pos.z) + this.dirSign * 0.35;
    const rr = clamp(d, want - 1.5, want + 4);
    this.hoverTo(pl.pos.x + Math.sin(ang) * rr, pl.pos.z + Math.cos(ang) * rr, this.speed * (d > want + 5 ? 1.5 : 1) * sp);
    this.setAnim(this.vel.lengthSq() > 4 ? 'fly' : 'hover', 1);
    if (d < 6) this.nearT += dt; else this.nearT = Math.max(0, this.nearT - dt);
    if (this.cd.any > 0) return;

    const opts = [];
    if (d < 6.5 && this.cd.smite <= 0) opts.push(['smite', this.nearT > 1.5 ? 10 : 5]);
    if (this.hasLOS && this.cd.blast <= 0) opts.push(['blast', 4]);
    if (this.cd.light <= 0) opts.push(['light', 3]);
    if (this.cd.circ <= 0) opts.push(['circ', 3]);
    if (this.cd.summon <= 0 && this.liveMinions('doombot') < 1 + this.phase) opts.push(['summon', 4]);
    if (this.phase >= 2 && this.cd.slam <= 0 && d > 3) opts.push(['slam', 3]);
    if (this.phase >= 3 && this.cd.judge <= 0) opts.push(['judge', 8]);
    if (!opts.length) { this.cd.any = 0.4; return; }
    let tot = 0; for (const o of opts) tot += o[1];
    let r = Math.random() * tot, pick = opts[0][0];
    for (const o of opts) { r -= o[1]; if (r <= 0) { pick = o[0]; break; } }
    this.sub = '';
    switch (pick) {
      case 'smite': this.cd.smite = rnd(4, 6) / sp; this._go('smite'); break;
      case 'blast': this.cd.blast = rnd(2.4, 3.6) / sp; this._bolts = 0; this._go('blast'); break;
      case 'light': this.cd.light = rnd(9, 12) / sp; this._go('light'); break;
      case 'circ': this.cd.circ = rnd(8, 11) / sp; this._go('circ'); break;
      case 'summon': this.cd.summon = rnd(18, 24); this._go('summon'); break;
      case 'slam': this.cd.slam = rnd(12, 16) / sp; this._go('slam'); break;
      case 'judge': this.cd.judge = rnd(26, 32); this._go('judge'); break;
    }
  }

  // ---- gauntlet blast: palms glow for 0.85 s (aim line), then a fan of bolts ----------------------------------------------
  _blast(dt) {
    const pl = this.target, sp = this.sp, fx = this.game.fx, mf = this.model.fx;
    const total = 0.9 / sp;
    this.attacking = true; this.facePlayer(dt, this.stateT < total - 0.2 ? 9 : 0);
    this.hoverTo(this.pos.x, this.pos.z, 1);
    if (this.sub === '') {
      this.windup = Math.max(0, total - this.stateT); mf.charge = clamp(this.stateT / total, 0, 1);
      this.setAnim('cast', sp);
      this.muz(_a);
      fx.glow(_a, GREEN, 0.7 + this.stateT * 1.6, 0.1);
      fx.beam(_a, pl.center, GREEN, 0.03, 0.05);
      if (this.stateT <= dt) this.game.audio?.play?.('whoosh', { pos: this.pos, pitch: 1.3 });
      if (this.stateT >= total) {
        this.sub = 'fired'; this.windup = 0;
        const n = [1, 3, 5][this.phase - 1];
        for (const left of [false, true]) {
          this.muz(_a, left);
          _b.set(pl.center.x + pl.vel.x * 0.2 - _a.x, pl.center.y - _a.y, pl.center.z + pl.vel.z * 0.2 - _a.z);
          const yaw0 = Math.atan2(_b.x, _b.z), hy = Math.hypot(_b.x, _b.z), vy = _b.y / Math.max(hy, 1);
          for (let i = 0; i < n; i++) {
            const off = (i - (n - 1) / 2) * 0.17 + (left ? 0.06 : -0.06);
            _f.set(Math.sin(yaw0 + off), vy, Math.cos(yaw0 + off));
            fireBolt(this.game, this, _a, _f, { speed: 27, damage: 8, color: GREEN, size: 0.28, radius: 0.4, life: 2.6 });
          }
          fx.flash(_a, GREEN, 3, 0.15);
          if (this.phase === 1) break;   // phase 1 fires from one hand only
        }
        this.game.audio?.play?.('repulsor', { pos: this.pos, pitch: 0.9 });
        this.stateT = 0; mf.charge = 0.3;
      }
    } else {
      this.windup = 0; this.setAnim('cast', 0.6); mf.charge = Math.max(0, mf.charge - dt * 2);
      if (this.stateT > 0.45) { this.cd.any = rnd(1.3, 2.3) / sp; this._recover(0.45 / sp); }
    }
  }

  // ---- lightning: ground marks first, bolts 1.25 s later ---------------------------------------------------------------------
  _lightning(dt) {
    const pl = this.target, sp = this.sp, fx = this.game.fx, mf = this.model.fx;
    this.attacking = true; this.facePlayer(dt, 6); this.hoverTo(this.pos.x, this.pos.z, 1, 0.5);
    this.setAnim('cast', sp);
    if (this.sub === '') {
      this.windup = Math.max(0, 0.7 / sp - this.stateT) + 0.6; mf.charge = clamp(this.stateT / 0.7, 0, 1);
      this.muz(_a); this.muz(_b, true);
      if (Math.random() < 0.5) fx.lightning(_a, _b, GREEN, 0.08, 1);
      if (this.stateT >= 0.7 / sp) {
        this.sub = 'marks'; this.stateT = 0; mf.charge = 1;
        const n = 2 + this.phase;
        for (let i = 0; i < n; i++) {
          let x = pl.pos.x, z = pl.pos.z;
          if (i === 1) { x += pl.vel.x * 0.9; z += pl.vel.z * 0.9; } else if (i > 1) { const a = Math.random() * 6.283, r = rnd(3, 8); x += Math.cos(a) * r; z += Math.sin(a) * r; }
          const p = this.markPoint(x, z);
          this.marks.add({ pos: p, r: 2.6, tele: 1.25 / sp, color: LIME, spin: 2, hold: 0.3, kind: 'bolt', onFire: (m) => {
            _a.set(m.pos.x + rnd(-1, 1), m.pos.y + 28, m.pos.z + rnd(-1, 1)); _b.set(m.pos.x, m.pos.y + 0.2, m.pos.z);
            this.game.fx.lightning(_a, _b, LIME, 0.3, 3); this.game.fx.explosion(_b, 2.4, GREEN); this.game.fx.flash(_b, LIME, 5, 0.2);
            this.game.audio?.play?.('lightning', { pos: m.pos }); this.game.cam.shake(0.2);
            this.hitCircle(m.pos.x, m.pos.z, m.r, 13, 8, 5, 5);
          } });
        }
        this.game.audio?.play?.('thunder', { pos: this.pos, volume: 0.5 });
      }
    } else {
      this.windup = Math.max(0, 1.25 / sp - this.stateT) + 0.2;
      mf.charge = 0.8;
      this.muz(_a); this.muz(_b, true); if (Math.random() < 0.6) fx.lightning(_a, _b, LIME, 0.08, 1);
      if (this.stateT > 1.25 / sp + 0.5) { mf.charge = 0; this.cd.any = rnd(1.4, 2.4) / sp; this._recover(0.6 / sp); }
    }
  }

  // ---- mystic circles ---------------------------------------------------------------------------------------------------------
  _circles(dt) {
    const pl = this.target, sp = this.sp, mf = this.model.fx;
    this.attacking = true; this.facePlayer(dt, 6); this.hoverTo(this.pos.x, this.pos.z, 1, 0.5);
    this.setAnim('cast', sp);
    if (this.sub === '') {
      this.windup = Math.max(0, 0.8 / sp - this.stateT) + 1.6; mf.charge = clamp(this.stateT / (0.8 / sp), 0, 1);
      if (this.stateT >= 0.8 / sp) {
        this.sub = 'cast'; this.stateT = 0;
        const n = [2, 4, 5][this.phase - 1];
        for (let i = 0; i < n; i++) {
          let x = pl.pos.x, z = pl.pos.z;
          if (i > 0) { const a = (i / n) * 6.283 + Math.random(), r = rnd(3.5, 8); x += Math.cos(a) * r; z += Math.sin(a) * r; }
          const p = this.markPoint(x, z);
          this.marks.add({ pos: p, r: 3.4, tele: 1.65 / sp + i * 0.12, color: GREEN, spin: 1.2, hold: 0.45, kind: 'rune', onFire: (m) => {
            _b.set(m.pos.x, m.pos.y + 0.3, m.pos.z);
            this.game.fx.explosion(_b, 3.4, GREEN); this.game.fx.shockwave(_b, 4.6, GREEN); this.game.fx.burst(_b, DEEP, 16, 7, 0.6, 0.3);
            this.game.audio?.play?.('explosion', { pos: m.pos, volume: 0.6 }); this.game.cam.shake(0.3);
            this.hitCircle(m.pos.x, m.pos.z, m.r, 17, 10, 8, 4);
          } });
        }
        this.game.audio?.play?.('magic', { pos: this.pos });
      }
    } else {
      this.windup = 0.4; mf.charge = Math.max(0, mf.charge - dt);
      if (this.stateT > 0.5) { mf.charge = 0; this.cd.any = rnd(1.5, 2.5) / sp; this._recover(0.4 / sp); }
    }
  }

  // ---- summon doombots ---------------------------------------------------------------------------------------------------------
  _summon(dt) {
    const sp = this.sp, fx = this.game.fx, mf = this.model.fx;
    this.attacking = true; this.facePlayer(dt, 4); this.hoverTo(this.pos.x, this.pos.z, 1, 0.9);
    this.setAnim('cast', 1);
    this.windup = Math.max(0, 1.1 - this.stateT);
    mf.charge = clamp(this.stateT / 1.1, 0, 1);
    if (Math.floor(this.stateT * 6) !== Math.floor((this.stateT - dt) * 6)) fx.ring(_o.set(this.pos.x, this.pos.y + 0.12, this.pos.z), 7 * Math.min(1, this.stateT), GREEN, 0.4);
    if (this.stateT <= dt) this.game.audio?.play?.('boss_roar', { pitch: 1.3, volume: 0.5 });
    if (this.stateT > 1.1 && this.sub !== 'done') {
      this.sub = 'done';
      const n = Math.min(1 + this.phase, 4 - this.liveMinions('doombot') + 0) || 1;
      for (let i = 0; i < n; i++) {
        this.manager._ringPoint(this.pos, 5, 9, _b);
        const e = this.spawnMinion('doombot', _b.clone(), { setBoss: false });
        if (e) { fx.explosion(_o.set(_b.x, _b.y + 1, _b.z), 2, GREEN); }
      }
      fx.shockwave(_o.set(this.pos.x, this.pos.y + 0.1, this.pos.z), 10, GREEN); this.game.cam.shake(0.3);
    }
    if (this.stateT > 1.7) { mf.charge = 0; this.cd.any = rnd(1.2, 2.0); this._recover(0.5); }
  }

  // ---- smite: close-range gauntlet punish ---------------------------------------------------------------------------------------
  _smite(dt) {
    const pl = this.target, sp = this.sp, mf = this.model.fx;
    this.attacking = true;
    if (this.sub === '') {
      // close the last metres, then wind up
      this.facePlayer(dt, 9);
      if (this.dist > 3.0 && this.stateT < 1.2) { this.hoverTo(pl.pos.x, pl.pos.z, this.speed * 2 * sp); this.setAnim('fly', 1.2); return; }
      this.sub = 'wind'; this.stateT = 0; this.wish.set(0, 0, 0);
    }
    if (this.sub === 'wind') {
      const total = 0.75 / sp;
      this.windup = Math.max(0, total - this.stateT); mf.charge = clamp(this.stateT / total, 0, 1);
      this.facePlayer(dt, this.windup > 0.15 ? 9 : 0); this.hoverTo(this.pos.x, this.pos.z, 1);
      this.setAnim('smash', sp);
      if (this.stateT <= dt) this.game.fx.ring(_o.set(this.pos.x, this.pos.y + 0.1, this.pos.z), 4.2, WARN, total);
      if (this.stateT >= total) {
        this.sub = 'hit'; this.stateT = 0; this.windup = 0; mf.charge = 0;
        this.forward(_f); _o.set(this.pos.x, this.pos.y + 0.9, this.pos.z);
        this.game.combat.melee({ origin: _o, forward: _f, range: 4.4, arc: 160, damage: 18, knockback: 13, up: 5, team: 'enemy', source: this });
        this.game.fx.shockwave(_a.set(this.pos.x, this.pos.y + 0.1, this.pos.z), 5.5, GREEN); this.game.fx.explosion(_o.addScaledVector(_f, 2), 2.2, GREEN);
        this.game.audio?.play?.('heavyhit', { pos: this.pos }); this.game.cam.shake(0.45);
      }
    } else {
      this.windup = 0; this.setAnim('idle', 1); this.hoverTo(this.pos.x, this.pos.z, 1);
      if (this.stateT > 0.35) { this.cd.any = rnd(1.4, 2.2) / sp; this._recover(0.9 / sp); }   // recovery within arm's reach: melee heroes can punish
    }
  }

  // ---- slam (phase 2+): marker, dive, ring wave you can jump ----------------------------------------------------------------------
  _slam(dt) {
    const pl = this.target, sp = this.sp, fx = this.game.fx, mf = this.model.fx;
    this.attacking = true;
    if (this.sub === '') {
      this.windup = Math.max(0, 1.05 / sp - this.stateT) + 0.3; mf.charge = clamp(this.stateT / (1.05 / sp), 0, 1);
      this.setAnim('cast', sp); this.facePlayer(dt, 6);
      this.hoverTo(this.pos.x, this.pos.z, 2, 3.5);
      if (this.stateT < 0.3) this.slamAt.set(pl.pos.x, this.floor(pl.pos.x, pl.pos.z), pl.pos.z);
      if (this.stateT <= dt) this.marks.add({ pos: this.slamAt, r: 3.2, tele: 1.05 / sp, color: WARN, spin: 2, hold: 0.2, kind: 'slam', onFire: () => {} });
      if (this.stateT >= 1.05 / sp) { this.sub = 'dive'; this.stateT = 0; this.flying = true; this.windup = 0; }
    } else if (this.sub === 'dive') {
      this.setAnim('smash', 1.3);
      this.steer(this.slamAt.x, this.slamAt.y + 0.3, this.slamAt.z, 36, 80);
      if (this.pos.y <= this.slamAt.y + 0.6 || this.stateT > 1.0) {
        this.pos.set(this.slamAt.x, Math.max(this.pos.y, this.slamAt.y), this.slamAt.z);
        this.sub = 'wave'; this.stateT = 0; this.waveR = 1; this.waveHit = false; this.flying = false; this.vel.set(0, 0, 0); mf.charge = 0;
        fx.explosion(_o.set(this.pos.x, this.pos.y + 0.4, this.pos.z), 3.2, GREEN); this.game.cam.shake(0.7); this.game.audio?.play?.('smash', { pos: this.pos });
        this.windup = 0.35;
        // direct hit under the dive
        this.hitCircle(this.pos.x, this.pos.z, 3.0, 20, 12, 7, 3);
      }
    } else {
      this.setAnim('smash', 0.9); this.flying = false; this.windup = 0;
      this.waveR += 15 * dt;
      _o.set(this.pos.x, this.pos.y + 0.12, this.pos.z);
      fx.ring(_o, this.waveR, GREEN, 0.2);
      if (Math.floor(this.waveR * 2) !== Math.floor((this.waveR - 15 * dt) * 2)) fx.dust(_o, 8, this.waveR * 0.9, 0.3);
      if (!this.waveHit && pl.pos.y < this.pos.y + 1.3) {
        const dpl = Math.hypot(pl.pos.x - this.pos.x, pl.pos.z - this.pos.z);
        if (Math.abs(dpl - this.waveR) < 1.5) { this.waveHit = true; this.hitCircle(pl.pos.x, pl.pos.z, 1, 16, 12, 5, 9); }
      }
      if (this.waveR > 12) { this.waveHit = true; this.cd.any = rnd(1.5, 2.4) / sp; this.flying = true; this._recover(1.6 / sp); }   // grounded a moment: melee heroes can reach him
    }
  }

  // ---- DOOM'S JUDGEMENT (phase 3): arena sigil, safe zones, then a flood of green fire ---------------------------------------------------
  _judge(dt) {
    const pl = this.target, fx = this.game.fx, mf = this.model.fx;
    const TELE = 3.6, R = this.arenaR;
    this.attacking = true; this.facePlayer(dt, 3);
    if (this.sub === '') {
      this.sub = 'cast'; this.stateT = 0;
      if (!this.shieldOn) this._raiseShield();
      // the sigil is centred between Doom and the hero so the whole fight is inside it; three safe zones, one always near the hero
      this.sigil = _a.set((this.pos.x + pl.pos.x) / 2, 0, (this.pos.z + pl.pos.z) / 2).clone();
      this.sigil.y = this.floor(this.sigil.x, this.sigil.z);
      this.safe.length = 0;
      const a0 = Math.atan2(pl.pos.x - this.sigil.x, pl.pos.z - this.sigil.z) + rnd(-0.9, 0.9);
      for (let i = 0; i < 3; i++) {
        const a = a0 + i * 2.094 + rnd(-0.25, 0.25), r = i === 0 ? rnd(5, 9) : rnd(10, 17);
        const x = this.sigil.x + Math.sin(a) * r, z = this.sigil.z + Math.cos(a) * r;
        this.safe.push({ x, z, y: this.floor(x, z), r: 4.2 });
      }
      this.marks.add({ pos: this.sigil, r: R, tele: TELE, color: DEEP, spin: 0.4, hold: 0.8, kind: 'judge', tag: 'judge', onFire: () => {} });
      for (const s of this.safe) this.marks.add({ pos: _o.set(s.x, s.y, s.z), r: s.r, tele: 0, color: SAFE, spin: 0.6, kind: 'safe', tag: 'safe', life: TELE + 1.2 });
      this.game.audio?.play?.('boss_roar', { pitch: 0.7 }); this.game.hud?.toast?.("DOOM'S JUDGEMENT: get inside a blue circle!");
      this.game.cam.shake(0.5);
    }
    this.hoverTo(this.pos.x, this.pos.z, 2, 3.2);
    this.windup = Math.max(0, TELE - this.stateT) + 0.1; mf.charge = clamp(this.stateT / TELE, 0, 1);
    this.setAnim('cast', 0.9);
    if (Math.floor(this.stateT * 3) !== Math.floor((this.stateT - dt) * 3)) {
      fx.ring(_o.set(this.sigil.x, this.sigil.y + 0.12, this.sigil.z), R * (this.stateT / TELE), GREEN, 0.4);
      fx.beam(this.muz(_a), _b.set(this.pos.x, this.pos.y + 4, this.pos.z), GREEN, 0.05, 0.2);
    }
    this.muz(_a); fx.glow(_a, GREEN, 1 + mf.charge * 2.5, 0.1);
    if (this.stateT >= TELE && this.sub === 'cast') {
      this.sub = 'fire'; this.stateT = 0; this.windup = 0;
      _o.copy(this.sigil);
      fx.shockwave(_o, R, GREEN); fx.explosion(_b.set(this.sigil.x, this.sigil.y + 1, this.sigil.z), 8, GREEN); fx.flash(_b, GREEN, 8, 0.5);
      for (let i = 0; i < 6; i++) fx.ring(_o.set(this.sigil.x, this.sigil.y + 0.2 + i * 0.1, this.sigil.z), R * (0.3 + i * 0.15), GREEN, 0.6);
      this.game.audio?.play?.('explosion'); this.game.audio?.play?.('thunder'); this.game.cam.shake(1.0); this.game.input?.rumble?.(1, 1, 400);
      const px = pl.pos.x, pz = pl.pos.z;
      const inside = Math.hypot(px - this.sigil.x, pz - this.sigil.z) <= R + 1;
      const safe = this.safe.some((s) => Math.hypot(px - s.x, pz - s.z) <= s.r);
      const grounded = pl.pos.y < this.floor(px, pz) + 6;
      if (inside && grounded && !safe) {
        if (this.game.combat.damagePlayer(38, this.pos, this)) { pl.vel.y = Math.max(pl.vel.y, 7); fx.burst(pl.center, GREEN, 30, 8, 0.7, 0.3); }
      } else if (safe) fx.text(_a.set(pl.pos.x, pl.pos.y + 2.2, pl.pos.z), 'SAFE', SAFE);
      this.marks.clearTag('safe'); this.safe.length = 0;
      // the effort drains the shield: he is exposed for the full window
      this.shield = 0; this.shieldOn = false; this.exposedT = [5.5, 4.8, 4.6][this.phase - 1] + 0.4;
      this.say('...', GREEN); this.cancelAttack();
      this.flying = false; this._go('exposed');
    }
  }

  // ---- exposed (shield broken / drained): on the ground, full damage, no attacks --------------------------------------------------------------
  _exposed(dt) {
    this.attacking = false; this.windup = 0; this.model.fx.charge = 0;
    this.setAnim('stunned', 0.8); this.facePlayer(dt, 2);
    this.flying = false;
    if (this.exposedT <= 0) { this._raiseShield(); this.flying = true; this.cd.any = rnd(0.8, 1.4); this._recover(0.7); }
  }

  // ---- phase change: shield re-forms, ring of force, new minions ------------------------------------------------------------------------------
  _startPhase() {
    this.phase = this.pendingPhase;
    this._go('phase'); this.attacking = true; this.windup = 0.9;
    this._raiseShield();
    this.flying = true;
    this.game.audio?.play?.('boss_roar'); this.game.cam.shake(0.8);
    this.game.hud?.toast?.(this.phase === 2 ? 'DOOM: "You have mistaken me for a mortal."' : 'DOOM: "Witness the full power of Latveria!"');
    this.killMinions();
    if (this.phase === 3) this.cd.judge = 3;
  }
  _phaseState(dt) {
    const fx = this.game.fx, mf = this.model.fx;
    this.setAnim('cast', 1); this.facePlayer(dt, 3); this.hoverTo(this.pos.x, this.pos.z, 2, 1.8);
    mf.charge = clamp(this.stateT / 1.0, 0, 1);
    this.windup = Math.max(0, 1.0 - this.stateT);
    if (this.sub === '' && this.stateT > 1.0) {
      this.sub = 'wave'; mf.charge = 0;
      _o.set(this.pos.x, this.pos.y + 0.5, this.pos.z);
      fx.shockwave(_o, 13, GREEN);
      this.game.combat.aoe({ center: _o, radius: 8, damage: 7, knockback: 14, up: 5, team: 'enemy', source: this });
      for (let i = 0; i < (this.phase === 2 ? 2 : 3); i++) { this.manager._ringPoint(this.pos, 6, 10, _b); this.spawnMinion('doombot', _b.clone(), { setBoss: false }); }
    }
    if (this.stateT > 1.7) { this.attacking = false; this.cd.any = 1.0; this._recover(0.4); }
  }

  onDeathExtra() { this.marks.clear(); this.model.fx.shield = 0; this.game.hud?.toast?.('DOOM: "Impossible..."'); }
  dispose() { this.marks.dispose(); super.dispose(); }
}

// ---------------------------------------------------------------------------------------------------- doombot (minion)
export class Doombot extends Enemy {
  constructor(game, manager, opts = {}) {
    super(game, manager, { kind: 'doombot', modelId: 'doombot', name: 'Doombot', hp: 85, radius: 0.46, height: 1.85, speed: 5.2, mass: 1.3 });
    this.atk = rnd(0.8, 2.4); this.sub = ''; this._t = 0; this.dirSign = Math.random() < 0.5 ? -1 : 1; this.dirT = rnd(1, 3); this.burst = 0;
  }
  onInterrupt() { this.sub = ''; this.atk = Math.max(this.atk, rnd(0.8, 1.4)); }
  ai(dt) {
    const pl = this.target;
    if (!pl) { this.setAnim('idle', 1); return; }
    const d = this.dist;
    this.atk -= dt;
    this.facePlayer(dt, 7);
    if (this.sub === '') {
      this.dirT -= dt; if (this.dirT <= 0) { this.dirSign = -this.dirSign; this.dirT = rnd(1.5, 3.5); }
      if (d > 11) { this.moveToward(pl.pos.x, pl.pos.z, this.speed); this.setAnim('run', 1); }
      else if (d < 4) { this.strafe(this.dirSign, this.speed * 0.5); this.setAnim('run', 0.8); }
      else { this.strafe(this.dirSign, this.speed * 0.45); this.setAnim('run', 0.7); }
      if (this.atk <= 0) {
        if (d < 3.4 && this.manager.requestToken(this, 'melee')) { this.sub = 'swing'; this._t = 0; this.attacking = true; }
        else if (d >= 3.4 && d < 22 && this.hasLOS && this.manager.requestToken(this, 'ranged')) { this.sub = 'aim'; this._t = 0; this.attacking = true; this.burst = 3; }
      }
    } else if (this.sub === 'swing') {
      this._t += dt; this.windup = Math.max(0, 0.7 - this._t); this.setAnim('punch1', 1);
      if (this._t >= 0.7) {
        this.windup = 0; this.forward(_f); _o.set(this.pos.x, this.pos.y + 1.2, this.pos.z);
        this.game.combat.melee({ origin: _o, forward: _f, range: 2.6, arc: 110, damage: 8, knockback: 7, up: 2, team: 'enemy', source: this });
        this.game.fx.sparks?.(_o.addScaledVector(_f, 1.5), _f, GREEN, 6, 6, 0.3, 0.1);
        this.manager.releaseToken(this); this.sub = ''; this.attacking = false; this.atk = rnd(1.6, 2.6);
      }
    } else if (this.sub === 'aim') {
      this._t += dt; this.windup = Math.max(0, 0.95 - this._t); this.setAnim('shoot', 1);
      this.model.handR.updateWorldMatrix(true, false); this.model.handR.getWorldPosition(_a);
      if (this._t < 0.95) this.game.fx.beam(_a, pl.center, GREEN, 0.02, 0.05);
      if (this.burst > 0 && this._t >= 0.95 + 0.2 * (3 - this.burst)) {
        this.windup = 0;
        _b.set(pl.center.x - _a.x, pl.center.y - _a.y, pl.center.z - _a.z);
        fireBolt(this.game, this, _a, _b, { speed: 23, damage: 5, color: GREEN, size: 0.22, radius: 0.35, life: 2.5 });
        this.game.audio?.play?.('hunter_shot', { pos: this.pos, volume: 0.5 });
        this.burst--;
      }
      if (this._t > 0.95 + 0.9) { this.manager.releaseToken(this); this.sub = ''; this.attacking = false; this.atk = rnd(2.4, 3.6); }
    }
  }
  onDeath() { this.game.fx.burst(this.center, GREEN, 18, 6, 0.6, 0.25); this.game.fx.explosion?.(this.center, 1.6, GREEN); }
}

registerEnemy('doom', Doom);
registerEnemy('doombot', Doombot);
