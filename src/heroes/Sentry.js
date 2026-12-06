// THE SENTRY (Robert Reynolds), the Golden Guardian, and his dark side THE VOID. One hero, two forms, swapped like Spider-Man's black suit.
//
// SENTRY form (gold)                                          VOID form (shadow)
//   attack  LMB / J / Square   super-strength combo (3rd hit = shockwave)   claw combo (shadow strikes); both: HOLD >0.45 s then release:
//                              Seismic Punch (forward shockwave)             VOID SCREAM (fear burst)
//                              in flight: Sonic Strike (dash + impact)
//   special RMB / K / R1       tap: GOLDEN LIGHT BLAST (beam)                tap: SHADOW LASH (tendril whip, pulls the target in)
//                              hold: MOLECULAR LIFT of an enemy or car       hold: TENDRIL GRAB (same lift)
//                              (release = telekinetic throw, attack = crush)
//   ability E / L1             tap: SUN BURST (radial light explosion)       tap: DARKNESS CLOUD (blinds + slows, drains light)
//                              hold: HEALING AURA (self + allies)            hold: LIFE DRAIN (heals the Void)
//   dodge   C / Ctrl / Circle  sonic dash (flight: sonic boom dash)          SHADOW TELEPORT (blink through darkness)
//   ability2 R / L2            swap form (0.55 s transformation, i-frames); locked while the Void has control
//   swing   Shift / R2 (hold)  supersonic flight with a light trail (hold Alt / L3 = full boost); both forms fly
//   ultimate Q / R3 (Focus)    MILLION SUNS: rise and unleash a solar nova    CONSUME: a huge black vortex pulls enemies in
//
// CORRUPTION meter (HUD "VOID", player.corruption 0..100): Void powers raise it, Sentry powers lower it. Staying Void creeps it up,
// staying Sentry bleeds it off. At 100 the Void TAKES OVER for 7 s: forced Void form, x1.4 damage, +10% speed, 2.5 HP/s of self-damage
// (never kills), no form swap. Afterwards corruption drops to 45 and the previous form returns.
// BOSS SAFETY: lift / fear / suns / consume cannot one-shot a boss (damage is capped to a share of max HP, bosses are never lifted).
import * as THREE from 'three';
import { Hero } from './Hero.js';
import {
  Timers, BeamMesh, GlowSprite, assistAim, enemiesNear, enemyCenter, beamDamage, rumble, applyTilt, clamp, damp, rand, objPos, aimInfo, hitStop,
} from './avengers/util.js';
import { FearList, launchCars } from './avengers/util2.js';
import { TendrilPool } from './spider/tendrils.js';
import { ShellPool, Vortex, CloudPool, RayBurst } from './sentry/fx.js';
import { Manip } from './sentry/manip.js';

const RUN = 13.5, WALK = 7.5;
const GOLD = 0xffd24a, GOLD2 = 0xfff0b0, VOIDC = 0xc01040, VIOLET = 0x7a2bd0;
export const T = {
  hold: 0.3, atkHold: 0.45, swapT: 0.55, swapCd: 1.2,
  fly: 50, boost: 92, voidFly: 42, ascend: 16, glide: 1.0,
  blastCd: 0.85, blastDmg: 38, blastLen: 52, burstCd: 7, burstR: 9.5, burstDmg: 48,
  healCd: 16, healT: 4, healSelf: 15, healAlly: 9, healR: 10,
  lashCd: 0.9, lashDmg: 26, lashRange: 20, cloudCd: 12, cloudR: 8, cloudT: 8, drainCd: 7, drainT: 3.5, drainR: 13, drainDmg: 7,
  blinkCd: 2.2, blinkDist: 15, screamCd: 10, screamR: 15, seismicCd: 6, seismicDmg: 46,
  takeoverT: 7, takeoverReset: 45, takeoverSelf: 2.5,
  sunRise: 1.3, sunCharge: 2.1, sunR: 42, sunDmg: 130, sunBoss: 0.1, consumeT: 4.6, consumeR: 34, consumeBoss: 0.08,
};
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _e = new THREE.Vector3();
const _as = { dir: new THREE.Vector3(), point: new THREE.Vector3() };
const _aim = { dir: new THREE.Vector3(), point: new THREE.Vector3() };

/** tap / hold tracker: update() returns 'tap' (released before the threshold), 'hold' (the frame the threshold passes), 'release' (released after a hold) or null */
class Hold {
  constructor(th) { this.th = th; this.t = 0; this.armed = false; this.fired = false; }
  update(dt, pressed, down) {
    if (pressed) { this.armed = true; this.t = 0; this.fired = false; }
    if (!this.armed) return null;
    if (down) { this.t += dt; if (!this.fired && this.t >= this.th) { this.fired = true; return 'hold'; } return null; }
    this.armed = false;
    return this.fired ? 'release' : 'tap';
  }
  reset() { this.armed = false; this.fired = false; this.t = 0; }
}

export class Sentry extends Hero {
  constructor(game) {
    super(game, { id: 'sentry', name: 'The Sentry', color: '#f2c14e', maxHp: 190, walkSpeed: WALK, runSpeed: RUN, jumpSpeed: 11, gravity: 26, radius: 0.5, height: 1.96, airControl: 0.55, mass: 1.5, modelId: 'sentry' });
    this.model.customRotation = true;
    this.timers = new Timers();
    this.form = 'sentry'; this.corruption = 0; this.takeover = null; this.dmgMul = 1;
    this.flying = false; this.glideT = 0; this.boosting = false; this.wasFlight = false; this._impactVy = 0;
    this.pitch = 0; this.roll = 0; this.fov = 0; this._lastYaw = 0;
    this.actionT = 0; this.actionAnim = 'idle';
    this.chain = 0; this.chainT = 0;
    this.swap = null;                                   // { t, to, done }
    this.hSpecial = new Hold(T.hold); this.hAbility = new Hold(T.hold);
    this.spMode = null; this.abMode = null;             // 'grab' | 'heal' | 'drain' while the hold ability runs
    this.atkDown = 0; this.charging = false; this._chFx = 0;
    this.healAura = null; this.drain = null; this.ult = null; this.dash = null; this.strike = null;
    this.clouds = [];                                   // gameplay side of the darkness clouds { pos, r, t, life, tick }
    this.beamT = 0;
    this.trailL = null; this.trailR = null; this._sonicT = 0;
    this.manip = new Manip(this);
    this.fear = new FearList();
    this.pulseT = 0; this.audioT = 0;
    const sc = game.scene;
    this.shells = new ShellPool(sc, 6);
    this.vortex = new Vortex(sc);
    this.cloudFx = new CloudPool(sc, 3);
    this.rays = new RayBurst(sc, 28);
    this.tendrils = new TendrilPool(sc, 12, 14, 6);
    this.beam = new BeamMesh(sc, 0xffc850);
    this.glow = new GlowSprite(sc, 0xffd24a);
    this.glow2 = new GlowSprite(sc, 0xff2040);
  }

  // ---- state exposed to the HUD ---------------------------------------------------------------------------------------
  get raging() { return !!this.takeover; }
  get isVoid() { return this.form === 'void'; }

  onActivate() {
    this.flying = false; this.glideT = 0; this.gravityScale = 1; this.actionT = 0; this.ult = null; this.swap = null;
    this._setForm(this.takeover ? 'void' : this.form, true);
  }
  onDeactivate() {
    this.timers.clear(); this.manip.cancel(); this.fear.clear();
    this.flying = false; this.glideT = 0; this.gravityScale = 1; this.ult = null; this.healAura = null; this.drain = null; this.dash = null; this.strike = null;
    this.swap = null; this.spMode = null; this.abMode = null; this.charging = false; this.atkDown = 0; this.hSpecial.reset(); this.hAbility.reset();
    this.dmgMul = 1; this.clouds.length = 0; this.beamT = 0;
    this._stopTrails();
    this.shells.clear(); this.vortex.hide(); this.cloudFx.clear(); this.rays.clear(); this.tendrils.clear(); this.beam.hide(); this.glow.set(_a, 1, 0); this.glow2.set(_a, 1, 0);
    this.game.cam.fovKick = 0; this.game.hud?.setCrosshair?.(null);
    this.model.group.rotation.set(0, this.yaw, 0);
    this.model.setTint?.(0xffffff, 0);
    this.model.fx.power = 0;
    // a new run (begin() deactivates every hero while the game is not 'playing'): back to the Sentry with a clean conscience
    if (this.game.state !== 'playing') { this.corruption = 0; this.takeover = null; this.dmgMul = 1; this.runSpeed = RUN; this.walkSpeed = WALK; this.cooldowns = {}; if (this.form !== 'sentry') this._setForm('sentry', true); }
  }

  get abilityHints() {
    const v = this.isVoid, cd = (n) => this.cooldownFrac(n);
    const lock = !!this.takeover;
    return [
      { action: 'attack', label: v ? 'Claws | Hold: Scream' : 'Strike | Hold: Slam', cooldown: Math.max(cd('scream'), cd('seismic')) * (this.charging ? 0 : 1), active: this.charging },
      { action: 'special', label: v ? 'Shadow Lash | Hold: Grab' : 'Light Blast | Hold: Lift', cooldown: v ? cd('lash') : cd('blast'), active: this.manip.active },
      { action: 'ability', label: v ? 'Dark Cloud | Hold: Drain' : 'Sun Burst | Hold: Heal', cooldown: v ? Math.min(cd('cloud'), cd('drain')) : Math.min(cd('burst'), cd('heal')), active: !!this.healAura || !!this.drain },
      { action: 'dodge', label: v ? 'Shadow Blink' : 'Sonic Dash', cooldown: v ? cd('blink') : cd('dash') },
      { action: 'ability2', label: lock ? 'Void Rules' : (v ? 'Become Sentry' : 'Become Void'), cooldown: lock ? 1 : cd('swap'), active: !!this.swap },
      { action: 'swing', label: 'Flight', cooldown: 0, active: this.flying },
      { action: 'ultimate', label: v ? 'Consume' : 'Million Suns', cooldown: 1 - this.focus / 100, active: !!this.ult },
    ];
  }

  registerHit() {
    this.combo++; this.comboTimer = 2.5; this.addFocus(4);
    if (!this.takeover) { if (this.isVoid) this._corrupt(0.5); else this._purify(0.4); }
  }
  _rumble(a, b, ms) { rumble(this.game, a, b, ms); }

  // ---- corruption ---------------------------------------------------------------------------------------------------
  _corrupt(n) {
    if (this.takeover || n <= 0) return;
    this.corruption = Math.min(100, this.corruption + n);
    if (this.corruption >= 100) this._startTakeover();
  }
  _purify(n) { if (!this.takeover) this.corruption = Math.max(0, this.corruption - n); }

  _startTakeover() {
    const g = this.game;
    this.takeover = { t: T.takeoverT, prev: this.swap?.to ?? this.form };
    this.corruption = 100;
    this.manip.cancel(); this.healAura = null; this.spMode = null; this.abMode = null;
    if (this.swap) this.swap.to = 'void'; else if (this.form !== 'void') this._beginSwap('void', true);
    this.dmgMul = 1.4; this.runSpeed = RUN * 1.1; this.walkSpeed = WALK * 1.1;
    g.hud?.toast?.('THE VOID TAKES OVER');
    g.audio?.play('boss_roar', { pitch: 0.7 }); g.cam.shake(0.6); this._rumble(0.9, 0.9, 400);
    g.fx?.shockwave?.(this.pos.clone(), 11, VOIDC);
  }
  _endTakeover() {
    const prev = this.takeover.prev;
    this.takeover = null; this.dmgMul = 1; this.runSpeed = RUN; this.walkSpeed = WALK; this.corruption = T.takeoverReset;
    this.game.hud?.toast?.('The Sentry regains control');
    this.game.fx?.ring?.(this.pos.clone().setY(this.pos.y + 0.1), 6, GOLD, 0.6);
    if (prev !== this.form) this._beginSwap(prev, true);
  }

  // ---- forms --------------------------------------------------------------------------------------------------------
  _setForm(f, silent) {
    this.form = f; this.model.setForm?.(f);
    this.color = f === 'void' ? '#a02cff' : '#f2c14e';
    if (this.active && this.game.player === this) this.game.hud?.setHero?.(this);
    if (!silent) this.game.hud?.toast?.(f === 'void' ? 'THE VOID' : 'THE SENTRY');
  }
  _beginSwap(to, forced = false) {
    if (this.swap) return false;
    if (!forced) { if (this.takeover || !this.useCooldown('swap', T.swapCd)) return false; }
    this.swap = { t: 0, to, done: false };
    this.invuln = Math.max(this.invuln, T.swapT);
    this.manip.cancel(); this.healAura = null; this.drain = null; this.spMode = null; this.abMode = null; this.charging = false;
    const g = this.game, c = this.center, toVoid = to === 'void';
    g.fx?.burst?.(c, toVoid ? VOIDC : GOLD, 40, 8, 0.7, 0.3);
    g.fx?.ring?.(this.pos.clone().setY(this.pos.y + 0.1), 4, toVoid ? VIOLET : GOLD, 0.5);
    g.fx?.flash?.(c, toVoid ? VIOLET : GOLD, 4, 0.25);
    g.audio?.play(toVoid ? 'symbiote' : 'switch'); g.cam.shake(0.3); this._rumble(0.6, 0.6, 200);
    return true;
  }
  _updateSwap(dt) {
    const s = this.swap; if (!s) return;
    s.t += dt;
    this.setAnim('cast', 1); this.actionAnim = 'cast'; this.actionT = Math.max(this.actionT, 0.1);
    if (!s.done && s.t >= T.swapT * 0.5) { s.done = true; if (this.takeover) s.to = 'void'; this._setForm(s.to); if (s.to === 'void') this.shells.spawn(this.center, { radius: 4, life: 0.5, dark: true, color: 0x180424, peak: 0.8 }); else this.shells.spawn(this.center, { radius: 5, life: 0.5 }); }
    if (s.t >= T.swapT) this.swap = null;
  }

  // ---- main update --------------------------------------------------------------------------------------------------
  updateAbilities(dt, input) {
    const g = this.game;
    this.timers.update(dt); this.fear.update(dt);
    this.actionT = Math.max(0, this.actionT - dt);
    this.chainT -= dt; if (this.chainT <= 0) this.chain = 0;
    this._passive(dt);
    this._updateSwap(dt);
    this.manip.update(dt);
    this._clouds(dt);
    this._voidAura(dt);

    if (this.ult) { this._ultUpdate(dt, input); this._finish(dt); return; }
    if (this.swap) { this.customMovement = this.flying; if (this.flying) this._flyMove(dt, input, true); this._finish(dt); return; }

    // flight: hold swing (Shift / R2)
    const wantFly = input.down('swing') && this.actionT <= 0.1 && !this.manip.active;
    if (wantFly && !this.flying) this._takeoff();
    if (!wantFly && this.flying) { this.flying = false; this.glideT = T.glide; this._stopTrails(); }
    if (this.flying) this._flyMove(dt, input);
    else if (this.glideT > 0 && !this.onGround) this._glide(dt, input);
    else { this.glideT = 0; this.customMovement = false; this.gravityScale = 1; this.boosting = false; }
    if (this.dash) this._updateDash(dt);
    if (this.strike) this._updateStrike(dt);

    this._inputs(dt, input);
    this._finish(dt);
    void g;
  }

  _passive(dt) {
    if (this.takeover) {
      this.takeover.t -= dt;
      this.hp = Math.max(1, this.hp - T.takeoverSelf * dt);          // the price of power: never lethal
      if (Math.random() < dt * 10) this.game.fx?.burst?.(_a.copy(this.center).add(_b.set(rand(-0.4, 0.4), rand(-0.6, 0.8), rand(-0.4, 0.4))), VOIDC, 1, 2, 0.4, 0.15);
      if (this.takeover.t <= 0) this._endTakeover();
      return;
    }
    if (this.swap) return;
    this.corruption = clamp(this.corruption + (this.isVoid ? 1.8 : -1.6) * dt, 0, 100);
    if (this.corruption >= 100) this._startTakeover();
  }

  _inputs(dt, input) {
    const free = this.actionT <= 0.05 && !this.strike;
    // ---- ability2: swap form
    if (this.pressedAbility2() && !this.healAura) {
      if (this.takeover) { this.game.hud?.toast?.('The Void will not let go'); this.game.audio?.play('ui_back'); }
      else this._beginSwap(this.isVoid ? 'sentry' : 'void');
    }
    // ---- ultimate
    if (input.pressed('ultimate') && this.focus >= 100 && !this.manip.active) { if (this.isVoid) this._startConsume(); else this._startSuns(); return; }

    // ---- special: tap / hold
    const sp = this.hSpecial.update(dt, this.pressedSpecial(), input.down('special'));
    if (this.manip.active) {
      if (input.pressed('attack')) { this.manip.crush(); this.spMode = null; this._corruptBy(4, 6); }
      else if (!input.down('special') || sp === 'release') { this.manip.throw(); this.spMode = null; }
    } else if (sp === 'hold') {
      if (this.useCooldown('grab', 2)) {
        if (this.manip.begin()) { this.spMode = 'grab'; this.actionAnim = 'cast'; this.actionT = 0.25; this.game.audio?.play(this.isVoid ? 'symbiote' : 'magic'); this._corruptBy(5, 10); this.game.hud?.toast?.(this.isVoid ? 'Release to throw | Attack to crush' : 'Release to throw | Attack to crush'); }
        else { this.cooldowns.grab = 0; this.game.fx?.text?.(_a.copy(this.center).setY(this.pos.y + 2.4), 'NO TARGET', this.isVoid ? VOIDC : GOLD); }
      }
    } else if (sp === 'tap' && free) { if (this.isVoid) this._lash(); else this._blast(); }

    // ---- ability: tap / hold
    const ab = this.hAbility.update(dt, input.pressed('ability'), input.down('ability'));
    if (this.drain) { if (!input.down('ability') || ab === 'release') this._endDrain(); }
    if (ab === 'hold' && free) {
      if (this.isVoid) { if (this.cooldowns.drain > 0) this.game.audio?.play('ui_back'); else this._startDrain(); }
      else if (this.useCooldown('heal', T.healCd)) this._startHeal();
    } else if (ab === 'tap' && free) { if (this.isVoid) this._cloud(); else this._sunBurst(); }

    // ---- dodge
    if (input.pressed('dodge') && !this.manip.active) { if (this.isVoid) this._blink(input); else this._sonicDash(input); }

    // ---- attack: combo on press, charge on hold
    if (input.pressed('attack') && free && !this.manip.active) { this.atkDown = 0; if (this.flying) this._sonicStrike(); else this._combo(); }
    if (input.down('attack') && !this.manip.active && !this.flying) {
      this.atkDown += dt;
      if (this.atkDown >= T.atkHold && !this.charging && (this.cooldowns[this.isVoid ? 'scream' : 'seismic'] || 0) <= 0) { this.charging = true; this.game.audio?.play('whoosh', { pitch: 0.6 }); }
      if (this.charging) this._chargeFx(dt, input);
    } else {
      if (this.charging) { this.charging = false; if (this.isVoid) this._scream(); else this._seismic(); }
      this.atkDown = 0;
    }
  }
  _corruptBy(sentryPurge, voidAdd) { if (this.isVoid) this._corrupt(voidAdd); else this._purify(sentryPurge); }

  // ---- movement: flight ----------------------------------------------------------------------------------------------
  _takeoff() {
    const g = this.game;
    this.flying = true; this.glideT = 0;
    if (this.onGround) { this.vel.y = Math.max(this.vel.y, 9); this.onGround = false; }
    g.audio?.play('whoosh'); g.cam.shake(0.1);
    g.fx?.ring?.(_a.copy(this.pos).setY(this.pos.y + 0.1), 3.5, this.isVoid ? VIOLET : GOLD, 0.4);
    this._startTrails();
  }
  _startTrails() {
    if (this.trailL?.active) return;
    const g = this.game, col = this.isVoid ? 0x8a2ad0 : GOLD;
    this.trailL = g.fx?.trail?.(this.model.handL, col, 0.55, 0.7) ?? null;
    this.trailR = g.fx?.trail?.(this.model.handR, col, 0.55, 0.7) ?? null;
    this._trailForm = this.form;
  }
  _stopTrails() { this.trailL?.stop?.(); this.trailR?.stop?.(); this.trailL = this.trailR = null; }

  _flyMove(dt, input, frozen = false) {
    const g = this.game, cam = g.cam;
    this.customMovement = true; this.gravityScale = 0;
    const aim = cam.aimDirection(_aim.dir).normalize();
    _a.set(0, 0, 0).addScaledVector(aim, input.move.y).addScaledVector(cam.right, input.move.x);
    let wl = _a.length(); if (wl > 1) { _a.divideScalar(wl); wl = 1; }
    this.boosting = input.down('sprint') && wl > 0.2 && !this.isVoid;
    if (this.isVoid && input.down('sprint') && wl > 0.2) this.boosting = true;
    const spd = (this.boosting ? T.boost : (this.isVoid ? T.voidFly : T.fly)) * (this.takeover ? 1.1 : 1);
    _c.copy(wl > 0.1 ? _a.multiplyScalar(spd) : _a.set(0, 0, 0));
    if (input.down('jump')) _c.y += T.ascend;
    if (wl < 0.05 && !input.down('jump')) _c.y += Math.sin(g.time * 2.2) * 0.5;
    if (frozen) _c.multiplyScalar(0.2);
    this.vel.lerp(_c, 1 - Math.exp(-(wl > 0.1 ? 2.0 : 3.5) * dt));
    const hs = Math.hypot(this.vel.x, this.vel.z);
    if (hs > 3) this.faceTowards(_d.set(this.vel.x, 0, this.vel.z), dt, 8); else this.faceTowards(cam.forward, dt, 5);
    this.wasFlight = true;
    // supersonic: a ring each time the boost kicks in, then a steady crack
    if (this.boosting && this.vel.length() > 60) {
      this._sonicT -= dt;
      if (this._sonicT <= 0) { this._sonicT = 0.9; g.fx?.ring?.(_a.copy(this.pos).setY(this.pos.y + 1), 5, this.isVoid ? VIOLET : GOLD2, 0.35); g.audio?.play('whoosh', { volume: 0.7, pitch: 0.6 }); g.cam.shake(0.08); }
    }
    this.audioT -= dt;
    if (this.audioT <= 0) { this.audioT = 0.5; g.audio?.play('whoosh', { volume: 0.25 + clamp(hs / T.fly, 0, 1) * 0.35 }); }
    if (!this.trailL?.active || this._trailForm !== this.form) { this._stopTrails(); this._startTrails(); }
    g.cam.shake(0.005);
  }

  _glide(dt, input) {
    const cam = this.game.cam;
    this.customMovement = true; this.glideT -= dt; this.gravityScale = 0.3;
    const wish = cam.moveVector(input.move, _a);
    this.vel.x = damp(this.vel.x, this.vel.x + wish.x * 14, 2.0, dt) * Math.exp(-0.5 * dt);
    this.vel.z = damp(this.vel.z, this.vel.z + wish.z * 14, 2.0, dt) * Math.exp(-0.5 * dt);
    if (this.vel.y < -6) this.vel.y = damp(this.vel.y, -6, 6, dt);
    if (input.pressed('jump')) this.glideT = 0;
    if (this.glideT <= 0) { this.customMovement = false; this.gravityScale = 1; }
  }

  onLand() {
    const g = this.game;
    const vy = -this._impactVy;
    if (this.ult || this.flying || this.dash || this.strike) return;
    if (this.wasFlight || vy > 22) {
      const r = 3.8 + clamp(vy * 0.1, 0, 3);
      g.combat?.aoe?.({ center: this.pos.clone(), radius: r, damage: 15 + clamp(vy, 0, 35), knockback: 9, up: 4, stun: 0.5, source: this });
      g.fx?.shockwave?.(this.pos.clone(), r, this.isVoid ? VOIDC : GOLD); g.fx?.ring?.(this.pos.clone().setY(this.pos.y + 0.1), r, this.isVoid ? VIOLET : GOLD2, 0.5);
      g.audio?.play('land'); g.cam.shake(0.3); this._rumble(0.4, 0.3, 140);
      this.actionAnim = 'land'; this.actionT = 0.3; this.setAnim('land');
    }
    this.wasFlight = false; this.flying = false; this.glideT = 0; this.gravityScale = 1; this._stopTrails();
  }

  defaultMovement(dt, input) {
    super.defaultMovement(dt, input);
    const slow = (this.charging ? 0.45 : 1) * (this.healAura ? 0.55 : 1) * (this.manip.active ? 0.7 : 1);
    if (slow !== 1 && this.onGround) {
      const lim = this.runSpeed * slow, hs = Math.hypot(this.vel.x, this.vel.z);
      if (hs > lim && slow < 1) { this.vel.x *= lim / hs; this.vel.z *= lim / hs; }
    }
    if (this.actionT > 0) this.setAnim(this.actionAnim, this.anim.speed);
  }

  _finish(dt) {
    this._impactVy = this.vel.y;
    if (this.swap || this.ult) this.setAnim(this.ult?.anim ?? 'cast', 1);
    else if (this.actionT > 0) this.setAnim(this.actionAnim, this.anim.speed);
    else if (this.charging) this.setAnim('charge');
    else if (this.manip.active) this.setAnim('cast');
    else if (this.healAura || this.drain) this.setAnim('cast');
    else if (this.flying) this.setAnim(this.vel.length() > 14 ? 'fly' : 'hover', this.vel.length());
    else if (this.glideT > 0 && !this.onGround) this.setAnim('glide', this.vel.length());
    const sp = this.vel.length();
    this.fov = damp(this.fov, this.flying ? (this.boosting ? 20 : 8) * clamp((sp - 10) / 30, 0, 1) : 0, 4, dt);
    this.game.cam.fovKick = this.fov;
  }

  // ---- helpers -------------------------------------------------------------------------------------------------------
  _hand(out) { return objPos(this.model.handR, out, this.center); }
  /** damage one enemy through the combat layer (numbers, sparks, hit-stop). Bosses never take more than `bossCap` of their max HP in one go. */
  _hurt(e, dmg, kb, stun = 0.4, kind = 'melee', bossCap = 1) {
    if (!e?.alive) return 0;
    let d = dmg * this.dmgMul;
    if (e.isBoss) d = Math.min(d, e.maxHp * bossCap);
    const cb = this.game.combat;
    if (cb?._hurtEnemy) return cb._hurtEnemy(e, d, kb ?? _e.set(0, 0, 0).clone(), stun, this, kind, e.center, d >= 30, true) ? d : 0;
    return e.takeDamage(d, { knockback: kb, stun, source: this, kind });
  }
  _foes(r, center = this.pos) {
    const out = [];
    for (const e of this.game.enemies?.list ?? []) if (e.alive && !e.removed && !e.untargetable && Math.hypot(e.pos.x - center.x, e.pos.z - center.z) <= r + (e.radius ?? 0.5) && Math.abs(e.pos.y - center.y) < r) out.push(e);
    return out;
  }
  _groundPoint(range, out) {
    const info = aimInfo(this, range, _aim);
    out.copy(info.point);
    const d = Math.hypot(out.x - this.pos.x, out.z - this.pos.z);
    if (d > range) { out.x = this.pos.x + (out.x - this.pos.x) * range / d; out.z = this.pos.z + (out.z - this.pos.z) * range / d; }
    out.y = this.game.physics.heightAt(out.x, out.z, this.pos.y + 3);
    return out;
  }

  // ---- melee ---------------------------------------------------------------------------------------------------------
  _combo() {
    const g = this.game, v = this.isVoid;
    this.chain = (this.chainT > 0 ? this.chain % 3 : 0) + 1; this.chainT = 0.75;
    const n = this.chain, last = n === 3;
    this.actionAnim = n === 1 ? 'punch1' : n === 2 ? 'punch2' : 'punch3'; this.actionT = last ? 0.42 : 0.3; this.setAnim(this.actionAnim);
    const tgt = this.findTarget(5, 70);
    if (tgt) { _a.set(tgt.pos.x - this.pos.x, 0, tgt.pos.z - this.pos.z); if (_a.lengthSq() > 0.01) this.yaw = Math.atan2(_a.x, _a.z); }
    this.timers.after(0.1, () => {
      if (!this.active || this.dead) return;
      const f = this.forward, o = _b.set(this.pos.x, this.pos.y + 1.2, this.pos.z);
      if (this.onGround) { this.vel.x += f.x * 7; this.vel.z += f.z * 7; }
      const hits = g.combat.melee({ origin: o, forward: f, range: last ? 4.2 : 3.4, arc: last ? 140 : 115, damage: (last ? 36 : 19 + n * 2) * this.dmgMul, knockback: last ? 17 : 8, up: last ? 6 : 2, stun: last ? 0.9 : 0.35, source: this, heavy: last });
      g.audio?.play(last ? 'heavyhit' : (v ? 'claw' : 'punch'));
      const col = v ? VOIDC : GOLD;
      g.fx?.sparks?.(_c.copy(o).addScaledVector(f, 1.6), f, col, 8, 9, 0.3, 0.12);
      if (last) {
        const at = _c.copy(this.pos).addScaledVector(f, 2.4);
        g.fx?.shockwave?.(at.clone(), 5, col); g.fx?.ring?.(at.clone().setY(at.y + 0.1), 5.5, v ? VIOLET : GOLD2, 0.45);
        g.combat.aoe({ center: at.clone(), radius: 4.5, damage: 16 * this.dmgMul, knockback: 9, up: 4, stun: 0.5, source: this });
        g.cam.shake(0.3); hitStop(g, 0.05, 0.1); this._rumble(0.5, 0.4, 120);
      }
      if (v) for (let i = 0; i < 2; i++) this.tendrils.spawn({ from: (out) => this._hand(out), to: _d.copy(o).addScaledVector(f, 2.2).add(_e.set(rand(-1, 1), rand(-0.6, 0.6), rand(-1, 1))).clone(), life: 0.25, grow: 0.08, width: 0.1, wiggle: 0.3 });
      void hits;
    });
  }

  /** hold attack, Sentry: Seismic Punch, a forward shockwave line */
  _seismic() {
    if (!this.useCooldown('seismic', T.seismicCd)) return;
    const g = this.game, f = this.forward;
    this.actionAnim = 'smash'; this.actionT = 0.5; this.setAnim('smash');
    const held = clamp((this.atkDown - T.atkHold) / 0.8, 0, 1);
    this.timers.after(0.15, () => {
      if (!this.active) return;
      const o = _a.set(this.pos.x, this.pos.y + 1, this.pos.z);
      const len = 16 + held * 8;
      for (const e of this._foes(len)) {
        _b.set(e.pos.x - o.x, 0, e.pos.z - o.z); const d = _b.length() || 1; _b.multiplyScalar(1 / d);
        if (_b.dot(f) < 0.72) continue;
        this._hurt(e, (T.seismicDmg + held * 22), _c.copy(_b).multiplyScalar(18).setY(7), 1.0, 'shock', 0.06);
      }
      for (let i = 1; i <= 6; i++) { _c.copy(this.pos).addScaledVector(f, i * len / 6); this.timers.after(i * 0.035, () => { g.fx?.ring?.(_d.copy(_c).setY(_c.y + 0.1), 2.6, GOLD, 0.4); g.fx?.dust?.(_c.clone(), 5, 2); }); }
      g.fx?.shockwave?.(this.pos.clone().addScaledVector(f, 2), 6, GOLD); g.audio?.play('smash'); g.cam.shake(0.5); this._rumble(0.7, 0.5, 200);
      this._purify(8);
    });
  }

  /** hold attack, Void: Void Scream, a fear burst */
  _scream() {
    if (!this.useCooldown('scream', T.screamCd)) return;
    const g = this.game;
    this.actionAnim = 'cast'; this.actionT = 0.6; this.setAnim('cast');
    this.timers.after(0.2, () => {
      if (!this.active) return;
      const c = this.center;
      g.fx?.shockwave?.(this.pos.clone(), T.screamR, VOIDC); g.fx?.ring?.(_a.copy(this.pos).setY(this.pos.y + 0.1), T.screamR, VIOLET, 0.6);
      this.shells.spawn(c, { radius: T.screamR * 0.9, life: 0.55, dark: true, color: 0x1a0626, peak: 0.55 });
      g.audio?.play('boss_roar', { pitch: 1.4 }); g.cam.shake(0.8); this._rumble(0.9, 0.9, 350); hitStop(g, 0.08, 0.08);
      let feared = 0;
      for (const e of this._foes(T.screamR)) {
        _b.set(e.pos.x - this.pos.x, 0, e.pos.z - this.pos.z).normalize();
        this._hurt(e, e.isBoss ? 30 : 18, _c.copy(_b).multiplyScalar(e.isBoss ? 3 : 8).setY(2), e.isBoss ? 0.6 : 0.2, 'scream', 0.03);
        if (!e.isBoss && this.fear.add(e, 5, this.pos)) feared++;
        g.fx?.burst?.(e.center, VOIDC, 10, 4, 0.5, 0.2);
      }
      if (feared) g.fx?.text?.(_a.copy(this.center).setY(this.pos.y + 2.5), 'FEAR', VOIDC);
      this._corrupt(16);
    });
  }

  _chargeFx(dt, input) {
    const g = this.game, f = clamp((this.atkDown - T.atkHold) / 0.8, 0, 1), v = this.isVoid;
    this.glow.set(_a.copy(this._hand(_a)), 0.9 + f * 1.8, 0.4 + f * 0.4);
    this._chFx -= dt;
    if (this._chFx <= 0) { this._chFx = 0.06; g.fx?.burst?.(_b.copy(this.center).add(_c.set(rand(-1.2, 1.2), rand(-0.8, 1), rand(-1.2, 1))), v ? VOIDC : GOLD, 1, 2, 0.3, 0.14); }
    g.cam.shake(0.01 + f * 0.03);
    if (this.atkDown > T.atkHold + 0.9) { /* auto-release at full charge */ input.consume?.('attack'); this.charging = false; if (v) this._scream(); else this._seismic(); this.atkDown = 0; }
  }

  // ---- flight combat ------------------------------------------------------------------------------------------------
  _sonicStrike() {
    if (!this.useCooldown('sstrike', 1.4)) return;
    const g = this.game, aim = g.cam.aimDirection(_aim.dir).normalize();
    this.strike = { t: 0, dir: aim.clone(), hit: new Set() };
    this.actionAnim = 'punch3'; this.actionT = 0.4; this.invuln = Math.max(this.invuln, 0.4);
    g.audio?.play('whoosh', { pitch: 0.7 }); g.cam.shake(0.25);
    this._corruptBy(4, 5);
  }
  _updateStrike(dt) {
    const s = this.strike, g = this.game;
    s.t += dt;
    this.customMovement = true; this.gravityScale = 0;
    this.vel.copy(s.dir).multiplyScalar(this.isVoid ? 52 : 66);
    this.faceTowards(_a.set(s.dir.x, 0, s.dir.z), dt, 20);
    for (const e of this._foes(4.2, this.pos)) {
      if (s.hit.has(e)) continue;
      if (e.center.distanceTo(this.center) > 3.4) continue;
      s.hit.add(e);
      this._hurt(e, 42, _b.copy(s.dir).multiplyScalar(14).setY(4), 0.8, 'dash', 0.05);
    }
    if (s.t > 0.35 || this.onWall) {
      g.fx?.shockwave?.(this.pos.clone(), 5, this.isVoid ? VOIDC : GOLD);
      g.combat.aoe({ center: this.center, radius: 4.5, damage: 24 * this.dmgMul, knockback: 10, up: 4, stun: 0.6, source: this });
      g.audio?.play('heavyhit'); g.cam.shake(0.35);
      this.vel.multiplyScalar(0.3); this.strike = null;
    }
  }

  // ---- dash / blink -------------------------------------------------------------------------------------------------
  _sonicDash(input) {
    const g = this.game;
    const key = this.flying ? 'flydash' : 'dash';
    if (!this.useCooldown(key, this.flying ? 1.6 : 0.9)) return;
    const w = g.cam.moveVector(input.move, _a); if (w.lengthSq() < 0.01) w.copy(this.flying ? g.cam.aimDirection(_aim.dir) : this.forward);
    if (this.flying) w.copy(g.cam.aimDirection(_aim.dir));
    w.normalize();
    this.dash = { t: 0, dir: w.clone(), fly: this.flying };
    this.invuln = Math.max(this.invuln, 0.3);
    if (!this.flying) { this.yaw = Math.atan2(w.x, w.z); this.actionAnim = 'dash'; this.actionT = 0.3; }
    g.audio?.play('whoosh', { pitch: 0.8 }); g.fx?.ring?.(_b.copy(this.pos).setY(this.pos.y + 1), 3.5, GOLD2, 0.3);
    if (this.flying) {
      g.fx?.shockwave?.(this.pos.clone(), 5, GOLD);
      g.combat.aoe({ center: this.center, radius: 5, damage: 26 * this.dmgMul, knockback: 12, up: 4, stun: 0.6, source: this });
      g.cam.shake(0.3);
    }
    this._purify(3);
  }
  _updateDash(dt) {
    const d = this.dash; d.t += dt;
    const sp = d.fly ? 75 : 30;
    this.customMovement = true;
    this.vel.x = d.dir.x * sp; this.vel.z = d.dir.z * sp; this.vel.y = d.fly ? d.dir.y * sp : Math.max(this.vel.y, d.dir.y * sp);
    if (!d.fly) this.gravityScale = 0.3;
    if (d.t > (d.fly ? 0.22 : 0.26)) { this.dash = null; if (!this.flying && this.glideT <= 0) { this.customMovement = false; this.gravityScale = 1; } else if (!d.fly) this.gravityScale = 1; this.vel.multiplyScalar(d.fly ? 0.5 : 0.35); }
  }

  /** Void: shadow teleport. A short blink through the dark; walls trim it (never ends inside a building). */
  _blink(input) {
    const g = this.game;
    if (!this.useCooldown('blink', T.blinkCd)) return;
    const w = this.flying ? g.cam.aimDirection(_aim.dir).clone() : g.cam.moveVector(input.move, _a).clone();
    if (w.lengthSq() < 0.01) w.copy(this.flying ? g.cam.aimDirection(_aim.dir) : this.forward);
    if (!this.flying) w.y = 0;
    w.normalize();
    const from = this.pos.clone(), o = this.center;
    let dist = T.blinkDist;
    const hit = g.physics.raycast(o, w, dist + 0.5);
    if (hit) dist = Math.max(0, hit.distance - 1.1);
    // never end up inside geometry: walk the landing point back
    const dest = new THREE.Vector3();
    for (let k = 0; k < 8; k++) {
      dest.copy(this.pos).addScaledVector(w, dist);
      if (!g.physics.inside(_b.set(dest.x, dest.y + 1, dest.z)) && !g.physics.inside(_b.set(dest.x, dest.y + 1.8, dest.z))) break;
      dist = Math.max(0, dist - 1.5);
    }
    dest.copy(this.pos).addScaledVector(w, dist);
    if (!this.flying) { const gy = g.physics.heightAt(dest.x, dest.z, this.pos.y + 2.2); dest.y = Math.max(gy, Math.min(dest.y, gy + 0.2)); }
    // dark smoke trail along the line + both ends
    for (let i = 0; i <= 6; i++) g.fx?.smoke?.(_c.copy(from).lerp(dest, i / 6).setY(from.y + 1 + (dest.y - from.y) * i / 6), 1.1, 0.7, null, 0.02);
    g.fx?.burst?.(o, VOIDC, 22, 6, 0.5, 0.25); g.fx?.ring?.(_b.copy(from).setY(from.y + 0.1), 3, VIOLET, 0.4);
    this.pos.copy(dest); this.vel.multiplyScalar(0.2);
    this.invuln = Math.max(this.invuln, 0.35);
    g.fx?.burst?.(this.center, VOIDC, 22, 6, 0.5, 0.25); g.fx?.ring?.(_b.copy(dest).setY(dest.y + 0.1), 5, VIOLET, 0.5);
    g.fx?.flash?.(this.center, VIOLET, 3, 0.2);
    g.combat.aoe({ center: this.center, radius: 5.5, damage: 22 * this.dmgMul, knockback: 8, up: 3, stun: 0.5, source: this });
    for (const e of this._foes(6)) if (!e.isBoss) this._blind(e, 3);
    g.audio?.play('symbiote', { pitch: 1.4 }); g.cam.shake(0.2);
    this._corrupt(7);
  }

  _blind(e, secs) { e.blindT = Math.max(e.blindT ?? 0, secs); e.slowTimer = Math.max(e.slowTimer, Math.min(secs, e.isBoss ? 1.0 : secs)); }

  // ---- special: Light Blast / Shadow Lash --------------------------------------------------------------------------
  _blast() {
    if (!this.useCooldown('blast', T.blastCd)) return;
    const g = this.game;
    const from = this._hand(_a).clone();
    const as = assistAim(this, from, 60, 5, _as);
    const dir = _b.copy(as.dir);
    const hit = g.physics.raycast(from, dir, T.blastLen);
    const len = hit ? hit.distance : T.blastLen;
    this.actionAnim = 'shoot'; this.actionT = 0.3; this.setAnim('shoot');
    this.faceTowards(_d.set(dir.x, 0, dir.z), 1, 20);
    const n = beamDamage(this, from, dir, len, 1.0, T.blastDmg, 9, 0.35, 'beam', true);
    this.beam.show(from, _c.copy(from).addScaledVector(dir, len), 0.9); this.beamT = 0.22;
    g.fx?.flash?.(from, GOLD, 3, 0.12); g.fx?.burst?.(_c.copy(from).addScaledVector(dir, len), GOLD, 14, 6, 0.4, 0.2);
    if (hit) g.fx?.sparks?.(hit.point, hit.normal ?? dir, GOLD2, 8, 8, 0.3, 0.12);
    g.audio?.play('repulsor', { pitch: 0.8 }); g.cam.shake(0.1); this._rumble(0.3, 0.3, 80);
    if (n) this.registerHit();
    this._purify(6);
  }
  _lash() {
    if (!this.useCooldown('lash', T.lashCd)) return;
    const g = this.game;
    const tgt = this.findTarget(T.lashRange, 60);
    this.actionAnim = 'throw'; this.actionT = 0.35; this.setAnim('throw');
    if (tgt) {
      this.tendrils.spawn({ from: (out) => this._hand(out), to: (out) => out.copy(tgt.center), life: 0.45, grow: 0.1, width: 0.16, wiggle: 0.7 });
      _a.set(this.pos.x - tgt.pos.x, 0, this.pos.z - tgt.pos.z); const d = _a.length() || 1; _a.multiplyScalar(1 / d);
      const pull = Math.min(d - 2, 14);
      this._hurt(tgt, T.lashDmg, _b.copy(_a).multiplyScalar(Math.max(0, pull) * (tgt.isBoss ? 0.2 : 1.1)).setY(2), 0.9, 'tendril', 0.05);
      g.fx?.burst?.(tgt.center, VOIDC, 14, 5, 0.4, 0.2);
      _a.set(tgt.pos.x - this.pos.x, 0, tgt.pos.z - this.pos.z); if (_a.lengthSq() > 0.01) this.yaw = Math.atan2(_a.x, _a.z);
    } else {
      const as = aimInfo(this, T.lashRange, _aim);
      this.tendrils.spawn({ from: (out) => this._hand(out), to: _c.copy(this._hand(_d)).addScaledVector(as.dir, 10).clone(), life: 0.3, grow: 0.1, width: 0.12, wiggle: 0.6 });
    }
    g.audio?.play('claw', { pitch: 0.7 }); g.cam.shake(0.1);
    this._corrupt(8);
  }

  // ---- ability: Sun Burst / Dark Cloud / Heal / Drain ---------------------------------------------------------------
  _sunBurst() {
    if (!this.useCooldown('burst', T.burstCd)) return;
    const g = this.game, c = this.center;
    this.actionAnim = 'cast'; this.actionT = 0.4; this.setAnim('cast');
    this.shells.spawn(c, { radius: T.burstR, life: 0.5, peak: 0.85 });
    this.rays.spawn(c, T.burstR * 1.3, 0.5);
    g.fx?.shockwave?.(this.pos.clone(), T.burstR, GOLD); g.fx?.ring?.(_a.copy(this.pos).setY(this.pos.y + 0.1), T.burstR, GOLD2, 0.5);
    g.fx?.flash?.(c, GOLD2, 6, 0.3); g.fx?.explosion?.(c, 3.5, GOLD);
    for (const e of this._foes(T.burstR)) {
      _b.set(e.pos.x - this.pos.x, 0, e.pos.z - this.pos.z); const d = _b.length() || 1; _b.multiplyScalar(1 / d);
      this._hurt(e, T.burstDmg * (1 - 0.35 * d / T.burstR), _c.copy(_b).multiplyScalar(14).setY(6), 0.9, 'burst', 0.05);
    }
    launchCars(g, this.pos, T.burstR, 9, 25);
    g.audio?.play('explosion', { volume: 0.7 }); g.cam.shake(0.5); this._rumble(0.7, 0.6, 220); hitStop(g, 0.06, 0.1);
    this._purify(10);
  }

  _cloud() {
    if (!this.useCooldown('cloud', T.cloudCd)) return;
    const g = this.game;
    const at = this._groundPoint(22, new THREE.Vector3());
    if (Math.hypot(at.x - this.pos.x, at.z - this.pos.z) < 3) at.addScaledVector(this.forward, 8);
    this.actionAnim = 'throw'; this.actionT = 0.35; this.setAnim('throw');
    const fx = this.cloudFx.spawn(at, T.cloudR, T.cloudT);
    this.clouds.push({ pos: at.clone(), r: T.cloudR, t: 0, life: T.cloudT, tick: 0, fx });
    this.shells.spawn(_a.copy(at).setY(at.y + 1.5), { radius: T.cloudR * 0.8, life: 0.6, dark: true, color: 0x14041c, peak: 0.55 });
    g.fx?.ring?.(_a.copy(at).setY(at.y + 0.1), T.cloudR, VIOLET, 0.6);
    g.audio?.play('symbiote', { pitch: 0.6 }); g.cam.shake(0.2);
    this._corrupt(12);
  }
  _clouds(dt) {
    for (let i = this.clouds.length - 1; i >= 0; i--) {
      const c = this.clouds[i]; c.t += dt; c.tick -= dt;
      if (c.t >= c.life) { this.clouds.splice(i, 1); continue; }
      const dmg = c.tick <= 0; if (dmg) c.tick = 0.5;
      for (const e of this._foes(c.r, c.pos)) {
        if (Math.hypot(e.pos.x - c.pos.x, e.pos.z - c.pos.z) > c.r) continue;
        e.blindT = Math.max(e.blindT ?? 0, 0.5);
        e.slowTimer = Math.max(e.slowTimer, 0.5);
        if (dmg) { const d = e.takeDamage((e.isBoss ? 3 : 6) * this.dmgMul, { stun: 0, source: this, kind: 'dark' }); if (d > 0) this.game.fx?.burst?.(e.center, VIOLET, 3, 2, 0.4, 0.12); }
      }
    }
    // blinded enemies lose sight of the hero (ranged attackers stop shooting, melee ones wander)
    for (const e of this.game.enemies?.list ?? []) {
      if ((e.blindT ?? 0) > 0) { e.blindT -= dt; e.hasLOS = false; e._losT = 0.3; if (!e.isBoss && !e.stunned) { e.wish.set(0, 0, 0); e.vel.x *= 0.6; e.vel.z *= 0.6; } }
    }
  }
  /** passive Void: the darkness around him eats the light (and the speed) of nearby enemies */
  _voidAura(dt) {
    if (!this.isVoid || this.swap) return;
    this.pulseT -= dt; if (this.pulseT > 0) return;
    this.pulseT = 0.25;
    for (const e of this._foes(6)) if (!e.isBoss) e.slowTimer = Math.max(e.slowTimer, 0.3);
  }

  _startHeal() {
    const g = this.game;
    this.healAura = { t: 0, tick: 0 };
    this.actionAnim = 'cast'; this.actionT = 0.2;
    g.audio?.play('magic'); g.fx?.flash?.(this.center, GOLD2, 4, 0.3);
    this._purify(18);
  }
  _updateHeal(dt) {
    const h = this.healAura; if (!h) return;
    const g = this.game;
    h.t += dt; h.tick -= dt;
    this.hp = Math.min(this.maxHp, this.hp + T.healSelf * dt);
    for (const o of Object.values(g.heroes ?? {})) if (o !== this && o.hp > 0) o.hp = Math.min(o.maxHp, o.hp + T.healAlly * dt);
    if (h.tick <= 0) {
      h.tick = 0.2;
      g.fx?.ring?.(_a.copy(this.pos).setY(this.pos.y + 0.1), T.healR * (0.4 + 0.6 * ((h.t * 2) % 1)), GOLD2, 0.35);
      g.fx?.burst?.(_b.copy(this.pos).add(_c.set(rand(-T.healR, T.healR) * 0.5, 0.1, rand(-T.healR, T.healR) * 0.5)), 0xfff0b0, 2, 3, 0.8, 0.18);
      // the light also sears the corrupted: non-boss enemies inside are pushed back and singed a little
      for (const e of this._foes(T.healR * 0.6)) { if (!e.isBoss) { this._hurt(e, 4, _d.set(e.pos.x - this.pos.x, 0, e.pos.z - this.pos.z).normalize().multiplyScalar(5).setY(1), 0.2, 'light'); } }
    }
    this.glow.set(this.center, 7 + Math.sin(h.t * 6) * 0.5, 0.35);
    if (h.t >= T.healT) { this.healAura = null; this.glow.set(_a, 1, 0); }
  }

  _startDrain() {
    if (!this.useCooldown('drain', T.drainCd)) return;
    this.drain = { t: 0, tick: 0, ends: [] };
    this.actionAnim = 'cast'; this.actionT = 0.2;
    this.game.audio?.play('symbiote', { pitch: 0.8 });
    this._corrupt(10);
  }
  _updateDrain(dt) {
    const d = this.drain; if (!d) return;
    const g = this.game;
    d.t += dt; d.tick -= dt;
    this._corrupt(3.5 * dt);
    if (d.tick <= 0) {
      d.tick = 0.2;
      const c = this.center;
      const list = enemiesNear(g, this.pos, T.drainR).slice(0, 4);
      let healed = 0;
      for (const e of list) {
        const dealt = e.takeDamage(T.drainDmg * this.dmgMul * (e.isBoss ? 0.5 : 1), { stun: 0, source: this, kind: 'drain' });
        if (dealt > 0) { healed += dealt * 0.7; g.fx?.hitSpark?.(e.center, VOIDC, false); this.registerHit(); }
        g.fx?.beam?.(enemyCenter(e, _a), c, VOIDC, 0.14, 0.2);
        this.tendrils.spawn({ from: enemyCenter(e, new THREE.Vector3()), to: (out) => out.copy(this.center), life: 0.28, grow: 0.12, width: 0.1, wiggle: 0.5 });
      }
      if (healed > 0) { this.hp = Math.min(this.maxHp, this.hp + healed); g.fx?.text?.(_a.copy(this.pos).setY(this.pos.y + 2.4), '+' + Math.round(healed), 0xff6a8a); }
      if (!list.length && d.t > 0.6) { this._endDrain(); return; }
    }
    this.glow2.set(this.center, 3 + Math.sin(d.t * 12) * 0.4, 0.4);
    if (d.t >= T.drainT) this._endDrain();
  }
  _endDrain() { this.drain = null; this.glow2.set(_a, 1, 0); }

  // ---- ultimates ------------------------------------------------------------------------------------------------------
  _startSuns() {
    const g = this.game;
    this.focus = 0; this.flying = false; this.glideT = 0; this._stopTrails(); this.manip.cancel(); this.healAura = null; this.charging = false;
    this.ult = { type: 'suns', t: 0, phase: 'rise', y0: this.pos.y, anim: 'hover', waves: null, fired: false };
    this.invuln = 6; this.customMovement = true; this.gravityScale = 0;
    g.audio?.play('unibeam', { volume: 0.8 }); g.hud?.toast?.('MILLION SUNS');
  }
  _startConsume() {
    const g = this.game;
    this.focus = 0; this.flying = false; this.glideT = 0; this._stopTrails(); this.manip.cancel(); this.drain = null; this.charging = false;
    const f = this.forward;
    const at = _a.copy(this.pos).addScaledVector(f, 9); at.y = this.pos.y + 3.2;
    this.ult = { type: 'consume', t: 0, phase: 'cast', anim: 'cast', center: at.clone(), tick: 0, healed: 0 };
    this.invuln = 5; this.customMovement = true; this.gravityScale = 0;
    g.audio?.play('boss_roar', { pitch: 0.6 }); g.hud?.toast?.('CONSUME');
  }

  _ultUpdate(dt, input) {
    const u = this.ult;
    u.t += dt;
    if (u.type === 'suns') this._sunsUpdate(dt, u); else this._consumeUpdate(dt, u);
  }

  _sunsUpdate(dt, u) {
    const g = this.game, c = this.center;
    const rising = u.t < T.sunRise;
    const targetY = u.y0 + 9;
    if (u.phase === 'rise' || u.phase === 'charge') {
      this.vel.set(0, clamp((targetY - this.pos.y) * 3, -2, 9), 0);
      this.faceTowards(g.cam.forward, dt, 4);
      const k = clamp(u.t / T.sunCharge, 0, 1);
      u.anim = rising ? 'hover' : 'cast';
      this.glow.set(c.clone().setY(c.y + 0.4), 3 + k * 16, 0.5 + k * 0.45);
      this.model.fx.power = 1;
      if (Math.random() < dt * 40) g.fx?.burst?.(_b.copy(c).add(_d.set(rand(-6, 6), rand(-4, 4), rand(-6, 6)).multiplyScalar(1 - k * 0.4)), GOLD2, 1, 8 * (1 - k) + 2, 0.5, 0.2);
      g.cam.shake(0.03 + k * 0.12);
      if (u.t > T.sunRise) u.phase = 'charge';
      if (Math.floor(u.t * 6) !== Math.floor((u.t - dt) * 6)) g.fx?.ring?.(_a.copy(this.pos).setY(this.pos.y - 2), 4 + k * 12, GOLD2, 0.3);
      this.fov = damp(this.fov, 6 + k * 14, 3, dt); g.cam.fovKick = this.fov;
      if (u.t >= T.sunCharge) this._fireNova(u);
    } else if (u.phase === 'nova') {
      this.vel.set(0, 0, 0);
      u.anim = 'cast';
      u.wave += 70 * dt;
      // damage each enemy as the wave front reaches it
      for (const w of u.victims) {
        if (w.done) continue;
        if (w.d <= u.wave) {
          w.done = true; const e = w.e; if (!e.alive || e.removed) continue;
          _b.set(e.pos.x - u.c.x, 0, e.pos.z - u.c.z).normalize();
          this._hurt(e, T.sunDmg * (1 - 0.4 * (w.d / T.sunR)), _d.copy(_b).multiplyScalar(e.isBoss ? 4 : 20).setY(e.isBoss ? 1 : 9), e.isBoss ? 1.6 : 1.6, 'nova', T.sunBoss);
        }
      }
      if (u.wave >= T.sunR + 4) { u.phase = 'end'; u.t = 0; }
    } else { // end: drift down
      this.gravityScale = 0.4; this.vel.y = Math.min(this.vel.y, 0) - 2; u.anim = 'hover';
      this.glow.set(_a, 1, 0);
      if (this.onGround || u.t > 1.4) { this.ult = null; this.customMovement = false; this.gravityScale = 1; this.invuln = Math.max(this.invuln, 0.6); this.model.fx.power = 0; g.cam.fovKick = 0; this.fov = 0; }
    }
  }
  _fireNova(u) {
    const g = this.game, c = this.center.clone();
    u.phase = 'nova'; u.t = 0; u.wave = 0; u.c = c;
    u.victims = [];
    for (const e of g.enemies?.list ?? []) {
      if (!e.alive || e.removed || e.untargetable) continue;
      const d = Math.hypot(e.pos.x - c.x, e.pos.z - c.z);
      if (d <= T.sunR && Math.abs(e.pos.y - c.y) < 60) u.victims.push({ e, d, done: false });
    }
    this.shells.spawn(c, { radius: T.sunR, life: 0.9, peak: 0.6, color: 0xffe9a0, k: 1.5 });
    this.shells.spawn(c, { radius: T.sunR * 0.5, life: 0.5, peak: 0.55, color: 0xffffff, k: 1.6 });
    this.rays.spawn(c, T.sunR * 0.9, 0.9);
    const gp = _a.set(c.x, g.physics.heightAt(c.x, c.z, c.y) + 0.1, c.z);
    g.fx?.shockwave?.(gp.clone(), T.sunR, GOLD); g.fx?.ring?.(gp.clone(), T.sunR, GOLD2, 1.0); g.fx?.explosion?.(c, 8, GOLD); g.fx?.flash?.(c, 0xffffff, 8, 0.6);
    launchCars(g, c, T.sunR * 0.8, 14, 60);
    g.audio?.play('explosion'); g.audio?.play('thunder'); g.cam.shake(1.2); this._rumble(1, 1, 600); g.slowmo?.(0.35, 0.3);
    this.glow.set(c, 24, 0.9);
    for (const o of Object.values(g.heroes ?? {})) if (o.hp > 0) o.hp = Math.min(o.maxHp, o.hp + (o === this ? 25 : 15));
    this._purify(45);
  }

  _consumeUpdate(dt, u) {
    const g = this.game, ctr = u.center;
    this.faceTowards(_a.set(ctr.x - this.pos.x, 0, ctr.z - this.pos.z), dt, 8);
    this.vel.set(0, 0, 0);
    this.model.fx.power = 1;
    if (u.phase === 'cast') {
      u.anim = 'cast';
      const k = clamp(u.t / 0.9, 0, 1);
      this.vortex.show(ctr, 3 + k * 7, 1, dt);
      g.cam.shake(0.05 + k * 0.1);
      if (u.t >= 0.9) { u.phase = 'pull'; u.t = 0; g.audio?.play('symbiote', { pitch: 0.5 }); g.fx?.shockwave?.(ctr.clone().setY(ctr.y - 3), 12, VOIDC); }
    } else if (u.phase === 'pull') {
      u.anim = 'cast';
      const k = clamp(u.t / T.consumeT, 0, 1);
      this.vortex.show(ctr, 10 + Math.sin(u.t * 5) * 0.4, 1, dt);
      if (Math.random() < dt * 50) { const a = Math.random() * 6.283, r = rand(8, T.consumeR * 0.6); g.fx?.burst?.(_b.set(ctr.x + Math.cos(a) * r, ctr.y + rand(-2, 3), ctr.z + Math.sin(a) * r), VIOLET, 1, -r * 0.6, 0.5, 0.2); }
      u.tick -= dt;
      const tick = u.tick <= 0; if (tick) u.tick = 0.3;
      let healed = 0;
      for (const e of g.enemies?.list ?? []) {
        if (!e.alive || e.removed || e.untargetable) continue;
        _b.set(ctr.x - e.pos.x, ctr.y - 1.5 - e.pos.y, ctr.z - e.pos.z);
        const dist = _b.length();
        if (dist > T.consumeR) continue;
        _b.multiplyScalar(1 / (dist || 1));
        const pull = (e.isBoss ? 3.5 : 20) * (1 - dist / T.consumeR * 0.5);
        e.stunTimer = Math.max(e.stunTimer, 0.3); e.kbTimer = Math.max(e.kbTimer, 0.2); e.interrupt?.();
        e.vel.x += _b.x * pull * dt * 6; e.vel.z += _b.z * pull * dt * 6;
        if (!e.isBoss) e.vel.y = Math.max(e.vel.y, Math.min(e.vel.y + _b.y * pull * dt * 5, 8));
        e.onGround = e.onGround && dist > 4;
        if (tick && dist < 9) {
          const dealt = this._hurt(e, dist < 3 ? 26 : 14, _d.set(0, 0, 0), 0, 'void', T.consumeBoss * 0.5);
          if (dealt > 0) healed += dealt * 0.3;
        }
      }
      if (healed > 0) this.hp = Math.min(this.maxHp, this.hp + healed);
      g.cam.shake(0.1 + k * 0.1);
      if (u.t >= T.consumeT) { u.phase = 'implode'; u.t = 0; this._implode(u); }
    } else {
      u.anim = 'cast';
      const k = clamp(u.t / 0.5, 0, 1);
      this.vortex.show(ctr, 10 * (1 - k), 1, dt);
      if (u.t >= 0.6) { this.vortex.hide(); this.ult = null; this.customMovement = false; this.gravityScale = 1; this.invuln = Math.max(this.invuln, 0.6); this.model.fx.power = 0; }
    }
  }
  _implode(u) {
    const g = this.game, ctr = u.center;
    this.shells.spawn(ctr, { radius: 24, life: 0.7, dark: true, color: 0x180624, peak: 0.8, from: 0.9 });
    this.rays.spawn(ctr, 18, 0.7, true);
    g.fx?.shockwave?.(ctr.clone().setY(ctr.y - 3), 18, VOIDC); g.fx?.explosion?.(ctr, 6, VOIDC);
    for (const e of this._foes(15, ctr)) {
      _b.set(e.pos.x - ctr.x, 0, e.pos.z - ctr.z).normalize();
      this._hurt(e, 85, _d.copy(_b).multiplyScalar(e.isBoss ? 5 : 16).setY(e.isBoss ? 1 : 8), 1.4, 'void', T.consumeBoss);
    }
    g.audio?.play('explosion'); g.cam.shake(1.0); this._rumble(1, 1, 500); g.slowmo?.(0.3, 0.3);
    this._corrupt(30);
  }

  // ---- visuals --------------------------------------------------------------------------------------------------------
  updateVisuals(dt) {
    const g = this.game, sp = this.vel.length();
    this._updateHeal(dt); this._updateDrain(dt);
    let pitchT = 0;
    if (this.flying && !this.ult) { _a.copy(this.vel).normalize(); pitchT = Math.acos(clamp(sp > 0.5 ? _a.y : 1, -1, 1)) * clamp((sp - 6) / 24, 0, 1) * 0.95; }
    else if (this.strike) pitchT = 1.35;
    else if (this.glideT > 0 && !this.onGround) pitchT = 0.5;
    this.pitch = damp(this.pitch, pitchT, 7, dt);
    const yawRate = dt > 0 ? Math.atan2(Math.sin(this.yaw - this._lastYaw), Math.cos(this.yaw - this._lastYaw)) / dt : 0;
    this._lastYaw = this.yaw;
    this.roll = damp(this.roll, this.flying && !this.ult ? clamp(-yawRate * 0.15, -0.6, 0.6) * clamp(sp / 25, 0, 1) : 0, 5, dt);
    applyTilt(this, this.pitch, this.roll);
    // aura strength
    const pw = Math.max(this.flying ? 0.45 + (this.boosting ? 0.4 : 0) : 0.1, this.ult ? 1 : 0, this.takeover ? 0.8 : 0, this.healAura ? 0.9 : 0, this.charging ? 0.7 : 0, this.manip.active ? 0.6 : 0, this.drain ? 0.8 : 0, this.swap ? 1 : 0);
    this.model.fx.power = damp(this.model.fx.power, pw, 6, dt);
    // pools
    this.shells.update(dt); this.rays.update(dt); this.cloudFx.update(dt); this.tendrils.update(dt);
    if (this.ult?.type !== 'consume' && this.vortex.group.visible) this.vortex.hide();
    if (this.beamT > 0) { this.beamT -= dt; if (this.beamT <= 0) this.beam.hide(); else { this.beam.glow.material.opacity = 0.45 * (this.beamT / 0.22); } }
    if (!this.ult && !this.healAura && !this.charging) { if (!this.drain) this.glow.set(_a, 1, 0); }
    if (!this.drain && this.glow2.sprite.visible) this.glow2.set(_a, 1, 0);
    if (this.manip.active) {
      const t = this.manip.target, col = this.isVoid ? VOIDC : GOLD;
      if (t) { _a.copy(t.center ?? t.pos); if (Math.random() < dt * 25) g.fx?.burst?.(_a, col, 1, 2, 0.4, 0.14); this.glow.set(_a, 2.6, 0.35); }
    }
    void g;
  }
}
