// Base class for every playable hero. Subclasses (SpiderMan, IronMan, Hulk, Thor) override hooks.
//
// Coordinate conventions
//   - y is up, units are metres, ground is y = 0
//   - hero.pos is the FEET position
//   - hero.yaw is facing: forward = (sin(yaw), 0, cos(yaw)); models face +Z at yaw 0
//
// Update order each frame (driven by HeroManager in main.js):
//   hero.update(dt) -> updateAbilities(dt) -> (defaultMovement(dt) unless this.customMovement) -> physicsStep(dt) -> syncModel(dt)
import * as THREE from 'three';
import { buildCharacter } from '../models/index.js';

const _tmp = new THREE.Vector3(), _tmp2 = new THREE.Vector3();

/** One gravity for every body (m/s^2). Heroes differ by jump speed, not by how fast they fall; mass only changes how hard they stop and turn. */
export const GRAVITY = 26;
const COYOTE = 0.12, JUMP_BUFFER = 0.12;
const STEP_MAX = 0.5, SNAP_MAX = 0.4;      // kerbs / stairs the capsule walks up without jumping, and drops it stays glued to
const HANG_V = 1.5, HANG_MUL = 0.72, FALL_MUL = 1.3;   // gravity shaping: light at the apex, heavier on the way down

export class Hero {
  /**
   * @param {object} game  shared game context (see main.js `Game`)
   * @param {object} cfg   stats: id, name, maxHp, walkSpeed, runSpeed, jumpSpeed, gravity, radius, height, color
   */
  constructor(game, cfg) {
    this.game = game;
    this.id = cfg.id;
    this.name = cfg.name;
    this.color = cfg.color ?? '#ffffff';
    this.maxHp = cfg.maxHp ?? 100;
    this.hp = this.maxHp;
    this.walkSpeed = cfg.walkSpeed ?? 6;
    this.runSpeed = cfg.runSpeed ?? 12;
    this.jumpSpeed = cfg.jumpSpeed ?? 9;
    this.gravity = cfg.gravity ?? GRAVITY;
    this.radius = cfg.radius ?? 0.45;
    this.height = cfg.height ?? 1.8;
    this.airControl = cfg.airControl ?? 0.35;
    this.mass = cfg.mass ?? 1;
    // ground handling (m/s^2, rad/s). Derived from mass unless the hero passes cfg.move = { accel, brake, grip, turnSlow, turnFast, vTop }.
    const mm = Math.max(0.6, this.mass);
    this.loco = {
      accel: 30 / Math.pow(mm, 0.4),        // pulling away from rest
      brake: 32 / Math.pow(mm, 0.35),       // stopping / reversing (skid)
      grip: 22 / Math.pow(mm, 0.3),         // sideways acceleration while running (turning radius)
      turnSlow: 16 / Math.pow(mm, 0.35),    // max yaw rate standing still
      turnFast: 7 / Math.pow(mm, 0.45),     // max yaw rate at vTop
      vTop: this.runSpeed,                  // speed the accel curve tapers towards
      ...(cfg.move || {}),
    };
    this.skid = 0;                          // 0..1, read by the rig: braking hard / reversing
    this.coyote = 0; this.jumpBuf = 0; this.landStun = 0; this.landImpact = 0; this.landAnimT = 0;
    this._stepVis = 0; this._preVy = 0;

    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.onGround = false;
    this.onWall = false;
    this.wallNormal = new THREE.Vector3();
    this.lastContact = null;          // last physics box touched
    this.wallContact = null;          // box of the wall currently touched (null when not on a wall)
    this.groundContact = null;        // box currently stood on (null on the street / in the air)
    this.customMovement = false;      // subclass sets true while swinging / flying / etc.
    this.gravityScale = 1;
    this.invuln = 0;                  // seconds of i-frames
    this.focus = 0;                   // 0..100, ultimate meter (fills from combat)
    this.combo = 0; this.comboTimer = 0;
    this.anim = { state: 'idle', t: 0, speed: 0, blend: 0 }; // read by the model
    this.cooldowns = {};              // name -> seconds remaining
    this.active = false;
    this.dead = false;

    // Aim convention (heroes with usesAim = true; ignored while a gun is equipped — the weapons system owns aiming):
    //   hold aim (RMB / L2) ≥ AIM_HOLD s → this.aiming (camera zooms to this.aimPreset automatically)
    //   quick tap of RMB → special, quick tap of L2 → ability2   (read via this.pressedSpecial() / this.pressedAbility2())
    //   while aiming, fire (LMB / R2) is claimed for the hero → this.fireDown() / this.firePressed()
    this.usesAim = cfg.usesAim ?? false;
    this.aimPreset = cfg.aimPreset ?? { fov: 50, distance: 2.4, shoulder: 0.85, height: 1.6 };
    this.aiming = false; this.aimTime = 0;
    this._aimDown = false; this._aimHeld = 0; this._aimSrc = null; this._aimTap = null; this._fire = false; this._firePrev = false;

    this.model = buildCharacter(cfg.modelId ?? cfg.id, { hero: this });
    this.model.group.visible = false;
    game.scene.add(this.model.group);
  }

  // ---- lifecycle -------------------------------------------------------
  activate(pos, vel, yaw) {
    this.active = true; this.dead = false;
    this.pos.copy(pos); if (vel) this.vel.copy(vel); else this.vel.set(0, 0, 0);
    if (yaw !== undefined) this.yaw = yaw;
    this.model.group.visible = true;
    this.onActivate();
  }
  deactivate() { this.active = false; this.model.group.visible = false; this.customMovement = false; this.onDeactivate(); }

  // ---- hooks for subclasses ------------------------------------------
  onActivate() {}
  onDeactivate() {}
  /** Read input, fire abilities, set customMovement. */
  updateAbilities(dt) {}
  /** Extra per-frame visuals (weblines, thrusters, lightning). Called after physics. */
  updateVisuals(dt) {}
  /** HUD ability list: [{ action: 'special', label: 'Web Shot', cooldown: 0..1 }] */
  get abilityHints() { return []; }

  // ---- main update ---------------------------------------------------
  update(dt) {
    const input = this.game.input;
    for (const k in this.cooldowns) if (this.cooldowns[k] > 0) this.cooldowns[k] = Math.max(0, this.cooldowns[k] - dt);
    if (this.invuln > 0) this.invuln -= dt;
    if (this.comboTimer > 0) { this.comboTimer -= dt; if (this.comboTimer <= 0) this.combo = 0; }
    this.anim.t += dt;
    // time since last ground contact; abilities with an airborne variant test this, not onGround, which can flicker for a frame
    this.offGroundT = this.onGround ? 0 : (this.offGroundT || 0) + dt;
    this.coyote = this.onGround ? COYOTE : Math.max(0, this.coyote - dt);
    this.jumpBuf = input.pressed('jump') ? JUMP_BUFFER : Math.max(0, this.jumpBuf - dt);
    if (this.landStun > 0) this.landStun = Math.max(0, this.landStun - dt);
    if (this.landAnimT > 0) this.landAnimT = Math.max(0, this.landAnimT - dt);

    this._updateAim(dt, input);
    if (!this.dead) this.updateAbilities(dt, input);
    if (!this.customMovement && !this.dead) this.defaultMovement(dt, input);
    this.physicsStep(dt);
    this.syncModel(dt);
    this.updateVisuals(dt);
  }

  _updateAim(dt, input) {
    this._aimTap = null; this._firePrev = this._fire; this._fire = false;
    if (!this.usesAim || this.game.weapons?.equipped || this.dead) {
      this.aiming = false; this.aimTime = 0; this._aimDown = false; return;
    }
    const src = input.sources?.aim ?? [];
    const down = input.down('aim');
    if (down && !this._aimDown) { this._aimDown = true; this._aimHeld = 0; this._aimSrc = src.some((s) => s[0] === 'm:2') ? 'mouse' : 'pad'; }
    if (down) this._aimHeld += dt;
    if (!down && this._aimDown) {
      this._aimDown = false;
      if (this._aimHeld < AIM_HOLD) this._aimTap = this._aimSrc === 'mouse' ? 'special' : 'ability2';
    }
    // the shared physical button is ours now: stop it also triggering special / ability2 immediately
    if (down) input.consume('aim');
    this.aiming = down && this._aimHeld >= AIM_HOLD;
    this.aimTime = this.aiming ? this.aimTime + dt : 0;
    if (this.aiming) {
      this._fire = input.down('fire');
      input.consume('fire');                   // R2 / LMB fire instead of swing / punch while aiming
      this.game.cam.requestAim(this.aimPreset);
      const f = this.game.cam.forward; this.faceTowards(f, dt, 20);
    }
  }
  pressedSpecial() { return this.game.input.pressed('special') || this._aimTap === 'special'; }
  pressedAbility2() { return this.game.input.pressed('ability2') || this._aimTap === 'ability2'; }
  fireDown() { return this._fire; }
  firePressed() { return this._fire && !this._firePrev; }

  /** Walk/run/jump with camera-relative controls. */
  defaultMovement(dt, input) {
    const cam = this.game.cam;
    const wish = cam.moveVector(input.move, _tmp);
    const mag = Math.min(1, wish.length());
    const sprint = input.down('sprint') || input.move.length() > 0.95 && this.game.settings?.autoSprint;
    const speed = Math.min((sprint ? this.runSpeed : this.walkSpeed) * mag, this.moveCap());
    if (mag > 0.01) wish.normalize();

    this.steer(dt, wish, speed, { face: !this.aiming && this.moveCap() === Infinity });
    if (this.canJump()) this.launch(this.jumpSpeed, 'jump');
    const hs = Math.hypot(this.vel.x, this.vel.z);
    this.locoAnim(hs, this.walkSpeed + 0.5);
  }

  // ---- shared locomotion ---------------------------------------------------
  /** Ground speed ceiling while aiming / channelling (subclasses override). The hero brakes to it, no instant clamp. */
  moveCap() { return Infinity; }
  /**
   * Horizontal motion step shared by every hero. `wish` is the unit direction the player asks for (zero for none) and `speed` the
   * speed they ask for along it. Models a force-limited body:
   *   - accel tapers off towards vTop (strong launch, soft top end); braking and cornering have their own limits (a friction circle),
   *     so a 180 at speed is a skid to a stop and then a pull-away, not a reflection of the velocity vector
   *   - facing follows the velocity: yaw rate is capped (and falls with speed), the body keeps facing forward while it skids
   *   - in the air nothing brakes you (a little drag only); steering rotates the velocity without adding speed above max(current, speed)
   * o: { accel, brake, grip, airAccel, face (default true: turn the body), faceDir, faceRate, vTop }
   */
  steer(dt, wish, speed, o = {}) {
    const L = this.loco;
    const hx = this.vel.x, hz = this.vel.z, hs = Math.hypot(hx, hz);
    const want = wish.x * wish.x + wish.z * wish.z > 1e-6 && speed > 0.01;
    if (this.landStun > 0) speed *= 1 - 0.55 * Math.min(1, this.landStun / 0.25);
    const vdx = want ? wish.x * speed : 0, vdz = want ? wish.z * speed : 0;
    this.skid = Math.max(0, this.skid - 4 * dt);

    if (this.onGround) {
      const vTop = o.vTop ?? L.vTop;
      const accel = (o.accel ?? L.accel) * (1 - 0.55 * Math.min(1, hs / vTop));
      const brake = o.brake ?? L.brake, grip = (o.grip ?? L.grip) * (1 + 0.6 * Math.min(1, hs / vTop));
      let dx = vdx - hx, dz = vdz - hz;
      if (hs > 0.6) {
        const ux = hx / hs, uz = hz / hs;
        const par = dx * ux + dz * uz;
        let px = dx - par * ux, pz = dz - par * uz;
        const pm = Math.hypot(px, pz);
        const parLim = (par >= 0 ? accel : brake) * dt, perLim = grip * dt;
        const pa = Math.max(-parLim, Math.min(parLim, par));
        if (pm > perLim) { px *= perLim / pm; pz *= perLim / pm; }
        this.vel.x += ux * pa + px; this.vel.z += uz * pa + pz;
        if (-par > parLim * 0.5 && hs > 4) this.skid = Math.max(this.skid, Math.min(1, hs / 12));
      } else {
        const dm = Math.hypot(dx, dz), lim = (want ? accel * 1.2 : brake) * dt;
        if (dm > lim) { dx *= lim / dm; dz *= lim / dm; }
        this.vel.x += dx; this.vel.z += dz;
      }
    } else {
      const airAcc = o.airAccel ?? L.accel * this.airControl * 0.9;
      if (want) {
        const cap = Math.max(hs, speed);
        this.vel.x += wish.x * airAcc * dt; this.vel.z += wish.z * airAcc * dt;
        const nh = Math.hypot(this.vel.x, this.vel.z);
        if (nh > cap) { this.vel.x *= cap / nh; this.vel.z *= cap / nh; }
      } else if (hs > 0.01) {
        const k = Math.exp(-0.06 * dt); this.vel.x *= k; this.vel.z *= k;       // air drag only: momentum survives the jump
      }
    }

    // facing
    if (o.face !== false) {
      const nx = this.vel.x, nz = this.vel.z, ns = Math.hypot(nx, nz);
      if (o.faceDir) this.turnToward(o.faceDir, dt, o.faceRate ?? 14, this._turnCap(ns));
      else if (want) {
        const along = ns > 0.5 ? (nx * wish.x + nz * wish.z) / ns : 1;
        if (this.onGround && ns > 3 && along < -0.15) _tmp2.set(nx, 0, nz);      // skidding against the new heading: keep facing the slide
        else _tmp2.copy(wish);
        this.turnToward(_tmp2, dt, o.faceRate ?? (this.onGround ? 14 : 6), this._turnCap(ns));
      }
    }
  }
  _turnCap(hs) { const L = this.loco; return L.turnSlow + (L.turnFast - L.turnSlow) * Math.min(1, hs / L.vTop); }

  /** Rotate the facing towards dir with a smoothing rate and an angular speed cap (rad/s). */
  turnToward(dir, dt, rate = 12, maxRate = Infinity) {
    if (dir.x * dir.x + dir.z * dir.z < 1e-6) return;
    let d = Math.atan2(dir.x, dir.z) - this.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    const step = d * Math.min(1, rate * dt), cap = maxRate * dt;
    this.yaw += Math.max(-cap, Math.min(cap, step));
  }

  /** A jump was asked for (pressed now or just before landing) and the hero is on the ground or within coyote time. */
  canJump() { return this.jumpBuf > 0 && (this.onGround || this.coyote > 0); }
  /** Leave the ground with vertical speed vy. Horizontal momentum is untouched (run-ups carry into the jump). */
  launch(vy, sound = 'jump') {
    this.vel.y = vy; this.onGround = false; this.coyote = 0; this.jumpBuf = 0; this.offGroundT = 0;
    if (sound) this.game.audio?.play(sound);
  }
  /** Ground animation choice with the landing absorb: walk / run / sprint by speed, a brief 'land' after a hard drop at low speed. */
  locoAnim(hs, sprintAt) {
    if (this.onGround) {
      if (this.landAnimT > 0 && hs < 4) this.setAnim('land', hs);
      else this.setAnim(hs > 0.5 ? (hs > sprintAt ? 'sprint' : 'run') : 'idle', hs);
    } else this.setAnim(this.vel.y > 0 ? 'jump' : 'fall', hs);
  }

  /** Integrate velocity + gravity and collide with the city. */
  physicsStep(dt) {
    const wasGround = this.onGround, preVy = this.vel.y;
    if (this.gravityScale) {
      let gm = 1;
      if (Math.abs(this.gravityScale - 1) < 0.01) {     // plain free fall: light at the apex, heavier on the way down
        const vy = this.vel.y;
        gm = vy > HANG_V ? 1 : vy > -HANG_V ? HANG_MUL : HANG_MUL + (FALL_MUL - HANG_MUL) * Math.min(1, (-vy - HANG_V) / 6);
      }
      this.vel.y -= this.gravity * this.gravityScale * gm * dt;
    }
    const maxFall = -80;
    if (this.vel.y < maxFall) this.vel.y = maxFall;
    if (wasGround) this._stepUp(dt);
    // sub-step fast movement so we don't tunnel through thin buildings
    const dist = this.vel.length() * dt;
    const steps = Math.min(8, Math.max(1, Math.ceil(dist / (this.radius * 0.9))));
    const sdt = dt / steps;
    let onGround = false, onWall = false, wallBox = null, groundBox = null;
    for (let i = 0; i < steps; i++) {
      this.pos.addScaledVector(this.vel, sdt);
      const res = this.game.physics.resolveCapsule(this.pos, this.radius, this.height, this.vel);
      if (res.onGround) onGround = true;
      if (res.onWall) { onWall = true; wallBox = res.wallBox; this.wallNormal.copy(res.wallNormal); }
      if (res.onGround) groundBox = res.groundBox;
      if (res.box) this.lastContact = res.box;
    }
    this.onGround = onGround; this.onWall = onWall;
    this.wallContact = wallBox; this.groundContact = groundBox;
    // stay glued to the ground over small drops (stairs down, kerbs) instead of flickering through 'fall'
    if (wasGround && !onGround && this.vel.y <= 0.5 && preVy <= 0.5 && this.gravityScale > 0.5 && !this.flying) this._snapDown();
    if (!wasGround && this.onGround) {
      this._landAbsorb(-preVy);
      this.onLand?.(dt);
    }
    this.game.world?.constrain?.(this);
  }

  /** Walk up kerbs and stairs: if the ground ahead is a little higher than the feet and there is headroom, lift the capsule onto it. */
  _stepUp(dt) {
    const hs = Math.hypot(this.vel.x, this.vel.z);
    if (hs < 0.3 || this.vel.y > 1 || this.gravityScale < 0.5) return;
    const ph = this.game.physics, y0 = this.pos.y;
    const dx = this.vel.x / hs, dz = this.vel.z / hs;
    const ahead = this.radius + 0.12 + hs * dt;
    let top = y0;
    for (let k = -1; k <= 1; k++) {
      const sx = this.pos.x + dx * ahead - dz * k * this.radius * 0.6, sz = this.pos.z + dz * ahead + dx * k * this.radius * 0.6;
      const h = ph.heightAt(sx, sz, y0 + STEP_MAX);
      if (h > top) top = h;
    }
    if (top <= y0 + 0.02 || top > y0 + STEP_MAX) return;
    // headroom at the destination: no box overlapping the footprint between the step top and the head
    const tx = this.pos.x + dx * ahead * 0.7, tz = this.pos.z + dz * ahead * 0.7, r = this.radius * 0.8;
    for (const b of ph.query(tx - r, tz - r, tx + r, tz + r, this._stepQ || (this._stepQ = []))) {
      if (b.max.y > top + 0.05 && b.min.y < top + this.height * 0.9 && tx + r > b.min.x && tx - r < b.max.x && tz + r > b.min.z && tz - r < b.max.z) return;
    }
    this._stepVis -= top - y0; this.pos.y = top + 0.001;
  }
  _snapDown() {
    const ph = this.game.physics, y0 = this.pos.y, r = this.radius * 0.7;
    let h = ph.heightAt(this.pos.x, this.pos.z, y0 + 0.05);
    h = Math.max(h, ph.heightAt(this.pos.x + r, this.pos.z, y0 + 0.05), ph.heightAt(this.pos.x - r, this.pos.z, y0 + 0.05), ph.heightAt(this.pos.x, this.pos.z + r, y0 + 0.05), ph.heightAt(this.pos.x, this.pos.z - r, y0 + 0.05));
    const drop = y0 - h;
    if (drop > 0.001 && drop <= SNAP_MAX) { this.pos.y = h; this._stepVis += drop; this.onGround = true; this.vel.y = 0; }
  }

  /**
   * Landing absorb. impact = downward speed at touchdown. Small hops pass untouched; harder ones bleed horizontal speed (a runner
   * keeps most of it by rolling the impact out, a stander just takes it) and leave a short recovery, and the rig squashes the pose.
   */
  _landAbsorb(impact) {
    this.landImpact = impact;
    if (impact < 5) return;
    const hs = Math.hypot(this.vel.x, this.vel.z);
    const k = Math.max(0, Math.min(1, (impact - 8) / 24));
    if (k > 0) {
      const keep = hs > 6 ? 1 - 0.3 * k : 1 - 0.85 * k;
      this.vel.x *= keep; this.vel.z *= keep;
      if (impact > 14) { this.landStun = Math.min(0.5, 0.12 + (impact - 14) * 0.012); this.landAnimT = this.landStun; }
    }
    this.model.onLand?.(impact, hs);
  }

  syncModel(dt) {
    const g = this.model.group;
    g.position.copy(this.pos);
    if (this._stepVis !== 0) { this._stepVis *= Math.exp(-14 * dt); if (Math.abs(this._stepVis) < 0.002) this._stepVis = 0; g.position.y += this._stepVis; }
    if (!this.model.customRotation) g.rotation.set(0, this.yaw, 0);
    this.model.update?.(dt, this.anim, this);
  }

  // ---- helpers -------------------------------------------------------
  get forward() { return new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)); }
  get center() { return new THREE.Vector3(this.pos.x, this.pos.y + this.height * 0.55, this.pos.z); }

  faceTowards(dir, dt, rate = 12) {
    if (dir.x * dir.x + dir.z * dir.z < 1e-6) return;
    const target = Math.atan2(dir.x, dir.z);
    let d = target - this.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.yaw += d * Math.min(1, rate * dt);
  }

  setAnim(state, speed = 0) {
    if (this.anim.state !== state) { this.anim.state = state; this.anim.t = 0; }
    this.anim.speed = speed;
  }

  /** Is a cooldown ready? If so start it and return true. */
  useCooldown(name, seconds) {
    if ((this.cooldowns[name] || 0) > 0) return false;
    this.cooldowns[name] = seconds; this._cdMax = this._cdMax || {}; this._cdMax[name] = seconds;
    return true;
  }
  cooldownFrac(name) { const m = this._cdMax?.[name]; return m ? (this.cooldowns[name] || 0) / m : 0; }

  addFocus(n) { this.focus = Math.min(100, this.focus + n); }
  registerHit() { this.combo++; this.comboTimer = 2.5; this.addFocus(4); }

  /** Aim assist: nearest living enemy in front of the hero/camera within range. */
  findTarget(range = 25, coneDeg = 60) {
    return this.game.enemies?.findTarget?.(this.center, this.game.cam.forward, range, coneDeg) ?? null;
  }

  takeDamage(amount, fromPos) {
    if (this.dead || this.invuln > 0) return false;
    this.hp -= amount;
    this.invuln = 0.35;
    this.combo = 0;
    if (fromPos) {
      _tmp.subVectors(this.pos, fromPos).setY(0).normalize();
      this.vel.addScaledVector(_tmp, 6 / this.mass); this.vel.y += 3 / this.mass;
      this.model.hitReact?.(_tmp, Math.min(1.3, 0.5 + amount / 40));
    }
    this.game.hud?.damageFlash?.();
    this.game.input.rumble(0.7, 0.4, 180);
    this.game.cam.shake(0.25);
    this.game.audio?.play('hurt');
    if (this.hp <= 0) { this.hp = 0; this.dead = true; this.setAnim('dead'); this.game.onPlayerDown?.(this); }
    return true;
  }

  heal(n) { this.hp = Math.min(this.maxHp, this.hp + n); }
}

const AIM_HOLD = 0.18;

export function approach(v, target, delta) {
  return v < target ? Math.min(v + delta, target) : Math.max(v - delta, target);
}
