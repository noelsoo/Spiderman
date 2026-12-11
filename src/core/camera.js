// Third-person orbit camera with collision, speed-based FOV and screen shake.
import * as THREE from 'three';

const _cu = new THREE.Vector3(), _cs = new THREE.Vector3(), _co = new THREE.Vector3(), _back = new THREE.Vector3(), _pivot = new THREE.Vector3(), _pos = new THREE.Vector3();
const _UP = new THREE.Vector3(0, 1, 0);
const RAYS = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]];

export class ThirdPersonCamera {
  constructor(camera, physics) {
    this.camera = camera;
    this.physics = physics;
    this.yaw = Math.PI;      // 0 looks toward -Z
    this.pitch = -0.15;
    this.distance = 6;
    this.targetDistance = 6;
    this.heightOffset = 1.6;
    this.shoulder = 0.6;     // over-the-shoulder offset
    this.baseFov = 70;
    this.fovKick = 0;        // heroes add speed-based FOV
    this.target = new THREE.Vector3();
    this._smoothTarget = new THREE.Vector3();
    this._shake = 0;
    this._first = true;
    // Aim-down-sights / scope zoom. Any system calls requestAim() every frame it wants to aim;
    // the camera blends in, and blends back out on frames with no request.
    this._aimReq = null;
    this.aimT = 0;             // 0 = hip, 1 = fully aimed (read-only for others)
    this.aimParams = { fov: 45, distance: 2.6, shoulder: 0.85, height: 1.55, sensitivity: null, blend: 12, scope: false };
    // player preferences from the settings menu; applied on top of whatever the heroes / vehicles set
    this.pref = { dist: 1, height: 0, shoulder: 1, autoRecenter: false, aimSens: 1, shakeScale: 1 };
    this._idle = 0;
    this.minDistance = 1.6;    // never closer than this to the hero's head (prevents clipping into the hero model)
    this.pivot = new THREE.Vector3();
    this.forward = new THREE.Vector3(0, 0, -1); // flattened, for movement
    this.right = new THREE.Vector3(1, 0, 0);
    this._fov = this.baseFov;  // the designed (16:9) vertical FOV; camera.fov is this adjusted for the viewport aspect
    this._lookDone = false;
  }

  /**
   * Hor+ aspect handling. The design FOV is a vertical angle at 16:9. Portrait and square windows widen it so the horizontal view
   * never drops below that of a 1.2:1 window, ultrawide windows narrow it so the horizontal view stays under that of 2.2:1
   * (21:9 at a 70 degree vertical FOV would otherwise be a 118 degree fisheye).
   */
  aspectFov(v) {
    const a = this.camera.aspect || 16 / 9;
    if (a >= 1.2 && a <= 2.2) return v;
    const k = a < 1.2 ? 1.2 / a : 2.2 / a;
    return Math.min(125, THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(v) * 0.5) * k)));
  }

  /**
   * Ask for an aimed view this frame. fov in degrees (smaller = more zoom; a 4x scope is ~ 70/4),
   * distance/shoulder/height override the follow offsets, sensitivity scales look speed (defaults to fov/baseFov),
   * scope=true tells the HUD to draw a scope overlay. Call every frame while aiming.
   */
  requestAim(params = {}) { this._aimReq = params; }
  get aiming() { return this.aimT > 0.5; }
  get scoped() { return this.aimT > 0.8 && !!this.aimParams.scope; }

  shake(amount) { this._shake = Math.min(1.5, this._shake + amount * this.pref.shakeScale); }

  recenter(facingYaw) { this.yaw = facingYaw + Math.PI; this.pitch = -0.15; }

  /** Camera-relative move vector in world space from a 2D input. */
  moveVector(input2, out = new THREE.Vector3()) {
    return out.set(0, 0, 0).addScaledVector(this.forward, input2.y).addScaledVector(this.right, input2.x);
  }

  /** Direction the camera looks (full 3D), useful for aiming. */
  aimDirection(out = new THREE.Vector3()) { return this.camera.getWorldDirection(out); }

  /**
   * Apply this frame's look input to yaw / pitch and refresh forward / right and the camera orientation. main.js calls this BEFORE
   * the hero and weapons update, so movement directions and aim rays use this frame's look instead of the previous frame's.
   * update() skips the look step when it already ran this frame.
   */
  applyLook(dt, look, { speed = 0, yaw } = {}) {
    const req = this._aimReq;
    const ap = req ? Object.assign({}, this.aimParams, req) : this.aimParams;   // the aim blend is stepped in update(); here only its target matters
    const a = this.aimT;
    const sens = (1 + ((ap.sensitivity ?? ap.fov / this.baseFov) - 1) * a) * (1 + (this.pref.aimSens - 1) * a);
    this._idle = (Math.abs(look.x) + Math.abs(look.y) > 1e-4) ? 0 : this._idle + dt;
    if (this.pref.autoRecenter && yaw !== undefined && speed > 5 && this._idle > 1.4 && a < 0.05) {
      let diff = (yaw + Math.PI - this.yaw) % (Math.PI * 2);
      if (diff > Math.PI) diff -= Math.PI * 2; else if (diff < -Math.PI) diff += Math.PI * 2;
      this.yaw += diff * (1 - Math.exp(-1.6 * dt));
    }
    this.yaw += look.x * sens;
    this.pitch = THREE.MathUtils.clamp(this.pitch + look.y * sens, -1.35, 1.1);
    this.forward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this.right.set(-this.forward.z, 0, this.forward.x);
    // orientation only (position follows in update()): aim rays read getWorldDirection()
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    _back.set(Math.sin(this.yaw) * cp, -sp, Math.cos(this.yaw) * cp);
    this.camera.lookAt(_co.copy(this.camera.position).sub(_back));
    this.camera.updateMatrixWorld();
    this._lookDone = true;
  }

  update(dt, targetPos, look, { speed = 0, yaw } = {}) {
    if (!this._lookDone) this.applyLook(dt, look, { speed, yaw });
    this._lookDone = false;
    const req = this._aimReq; this._aimReq = null;
    if (req) Object.assign(this.aimParams, { fov: 45, distance: 2.6, shoulder: 0.85, height: 1.55, sensitivity: null, blend: 12, scope: false }, req);
    const ap = this.aimParams;
    this.aimT = THREE.MathUtils.damp(this.aimT, req ? 1 : 0, ap.blend, dt);
    if (this.aimT < 0.001) this.aimT = 0;
    const a = this.aimT;
    const followDist = this.targetDistance * this.pref.dist + Math.min(speed * 0.05, 3) * (1 - a);
    this.distance = THREE.MathUtils.damp(this.distance, followDist + (ap.distance - followDist) * a, a > 0 ? 18 : 4, dt);

    this.target.copy(targetPos); const ho = this.heightOffset + this.pref.height;
    this.target.y += ho + (ap.height - ho) * a;
    if (this._first) { this._smoothTarget.copy(this.target); this._first = false; }
    // stiff follow so fast swinging doesn't lag the hero off-screen
    const k = 1 - Math.exp(-18 * dt);
    this._smoothTarget.lerp(this.target, k);

    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const back = _back.set(Math.sin(this.yaw) * cp, -sp, Math.cos(this.yaw) * cp);
    const sh = this.shoulder * this.pref.shoulder;
    const pivot = _pivot.copy(this._smoothTarget).addScaledVector(this.right, sh + (ap.shoulder * this.pref.shoulder - sh) * a);

    // collision: a small "sphere cast" (centre ray + 4 offset rays) so the camera never clips into walls or corners.
    let dist = this.distance;
    const r = 0.35;
    const up = _cu.copy(_UP), side = _cs.crossVectors(back, up).normalize();
    for (let i = 0; i < RAYS.length; i++) {
      const o = _co.copy(pivot).addScaledVector(side, RAYS[i][0] * r).addScaledVector(up, RAYS[i][1] * r);
      const hd = this.physics.rayDistance(o, back, dist + r);
      if (hd >= 0 && hd - r < dist) dist = Math.max(Math.min(0.8, this.distance), hd - r);
    }
    // smooth the pull-in/out so the view doesn't pop when brushing past corners
    this._colDist = this._colDist === undefined ? dist : (dist < this._colDist ? dist : THREE.MathUtils.damp(this._colDist, dist, 6, dt));
    const pos = _pos.copy(pivot).addScaledVector(back, this._colDist);
    if (pos.y < 0.3) pos.y = 0.3;
    this.pivot.copy(pivot);

    if (this._shake > 0) {
      const s = this._shake * 0.35 * (1 - a * 0.8);
      pos.x += (Math.random() - 0.5) * s; pos.y += (Math.random() - 0.5) * s; pos.z += (Math.random() - 0.5) * s;
      this._shake = Math.max(0, this._shake - dt * 2.5);
    }
    this.camera.position.copy(pos);
    this.camera.lookAt(pivot);
    const hipFov = this.baseFov + Math.min(speed * 0.35, 22) + this.fovKick;
    const fov = hipFov + (ap.fov - hipFov) * a;
    if (Math.abs(this._fov - fov) > 0.05) this._fov = a > 0 ? fov : THREE.MathUtils.damp(this._fov, fov, 5, dt);
    // depth precision: a 0.1 m near plane over 4 km leaves only ~0.6 m of depth resolution at 1 km (far facades and road markings
    // shimmer). Keep 0.25 m normally and drop to 0.08 m only while the collision pulled the camera in close to a wall.
    const wantNear = this._colDist < 2.2 ? 0.08 : 0.25;
    if (wantNear !== this.camera.near) { this.camera.near = wantNear; this.camera.updateProjectionMatrix(); }
    const eff = this.aspectFov(this._fov);
    if (Math.abs(this.camera.fov - eff) > 0.001) {
      this.camera.fov = eff;
      this.camera.updateProjectionMatrix();
    }
  }
}
