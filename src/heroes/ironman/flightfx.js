// Iron Man flight effects: pooled speed lines and a sonic-boom ring. All meshes are created once, hidden when idle,
// and disposed by dispose(). Nothing allocates per frame.
import * as THREE from 'three';

const N_LINES = 30;
const _v = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion();
const FWD = new THREE.Vector3(0, 0, 1);

export class FlightFx {
  constructor(scene) {
    this.scene = scene;
    this.lineGeo = new THREE.BoxGeometry(0.03, 0.03, 1);
    this.lineMat = new THREE.MeshBasicMaterial({ color: 0xd8f4ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    this.lines = [];
    for (let i = 0; i < N_LINES; i++) {
      const m = new THREE.Mesh(this.lineGeo, this.lineMat);
      m.visible = false; m.frustumCulled = false; scene.add(m);
      this.lines.push({ m, life: 0, max: 0.4, off: new THREE.Vector3() });
    }
    this.ringGeo = new THREE.TorusGeometry(1, 0.05, 6, 40);
    this.ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
    this.ring = new THREE.Mesh(this.ringGeo, this.ringMat); this.ring.visible = false; this.ring.frustumCulled = false; scene.add(this.ring);
    this.ringT = 0; this.armed = true; this.k = 0;
  }

  /** speed in m/s, vel direction, camera, hero centre. top = speed that counts as "top speed" for the boom. */
  update(dt, speed, vel, camera, center, top, active) {
    const want = active ? Math.min(1, Math.max(0, (speed - 34) / 38)) : 0;
    this.k += (want - this.k) * Math.min(1, 6 * dt);
    this.lineMat.opacity = 0.55 * this.k;
    if (this.k > 0.02 && speed > 1) {
      _d.copy(vel).divideScalar(speed);
      _q.setFromUnitVectors(FWD, _d);
      for (const l of this.lines) {
        l.life -= dt;
        if (l.life <= 0) {
          // respawn in a tube around the camera view, ahead of the camera
          camera.getWorldDirection(_v);
          const a = Math.random() * Math.PI * 2, r = 3 + Math.random() * 7;
          l.off.set(Math.cos(a) * r, Math.sin(a) * r * 0.7, 6 + Math.random() * 22);
          l.m.position.copy(camera.position).add(_v.multiplyScalar(l.off.z));
          _v.set(1, 0, 0).applyQuaternion(camera.quaternion); l.m.position.addScaledVector(_v, l.off.x);
          _v.set(0, 1, 0).applyQuaternion(camera.quaternion); l.m.position.addScaledVector(_v, l.off.y);
          l.max = l.life = 0.25 + Math.random() * 0.25;
          l.m.quaternion.copy(_q);
          l.m.scale.set(1, 1, 4 + speed * 0.12 * (0.6 + Math.random() * 0.8));
        }
        l.m.position.addScaledVector(_d, -speed * dt * 1.15);
        l.m.visible = true;
      }
    } else for (const l of this.lines) { l.m.visible = false; l.life = 0; }
    // sonic boom
    if (active && speed >= top * 0.95 && this.armed) { this.armed = false; this._boom(center, vel, speed); }
    if (speed < top * 0.7 || !active) this.armed = true;
    if (this.ringT > 0) {
      this.ringT -= dt;
      const u = 1 - Math.max(0, this.ringT) / 0.6;
      this.ring.scale.setScalar(1 + u * 16); this.ringMat.opacity = 0.9 * (1 - u) ** 1.5;
      if (this.ringT <= 0) this.ring.visible = false;
    }
  }

  _boom(center, vel, speed) {
    _d.copy(vel).divideScalar(speed || 1);
    this.ring.position.copy(center).addScaledVector(_d, 1.5);
    this.ring.quaternion.setFromUnitVectors(FWD, _d);
    this.ring.visible = true; this.ringT = 0.6; this.ring.scale.setScalar(1);
    return true;
  }
  get booming() { return this.ringT > 0; }

  hide() { for (const l of this.lines) { l.m.visible = false; l.life = 0; } this.ring.visible = false; this.ringT = 0; this.k = 0; this.armed = true; }
  dispose() {
    this.hide();
    for (const l of this.lines) this.scene.remove(l.m);
    this.scene.remove(this.ring);
    this.lineGeo.dispose(); this.lineMat.dispose(); this.ringGeo.dispose(); this.ringMat.dispose();
  }
}
