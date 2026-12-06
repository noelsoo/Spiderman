// Pooled visual effects for the Sentry / Void hero. Nothing here is allocated after construction (except the one-off textures),
// every pool has clear() and dispose(), and every lit mesh has normals.
import * as THREE from 'three';

const _v = new THREE.Vector3();
const ease = (x) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);

let SOFT = null;
/** soft radial sprite texture (white centre fading to transparent) */
export function softTexture() {
  if (SOFT) return SOFT;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d', { willReadFrequently: true });
  const g = x.createRadialGradient(32, 32, 2, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.5, 'rgba(255,255,255,0.45)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  SOFT = new THREE.CanvasTexture(c);
  return SOFT;
}

/** Expanding shells: golden sun spheres (additive) or black voids. spawn(pos, { radius, life, color, dark, peak, from, k }) */
export class ShellPool {
  constructor(scene, n = 6) {
    this.scene = scene; this.cursor = 0;
    this.geo = new THREE.SphereGeometry(1, 24, 16);
    this.list = [];
    for (let i = 0; i < n; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
      const mesh = new THREE.Mesh(this.geo, mat);
      mesh.visible = false; mesh.frustumCulled = false; mesh.renderOrder = 6;
      scene.add(mesh);
      this.list.push({ mesh, on: false, t: 0, life: 1, radius: 1, from: 0.1, peak: 0.8 });
    }
  }
  spawn(pos, o = {}) {
    const s = this.list[this.cursor]; this.cursor = (this.cursor + 1) % this.list.length;
    s.on = true; s.t = 0; s.life = o.life ?? 0.6; s.radius = o.radius ?? 8; s.from = o.from ?? 0.1; s.peak = o.peak ?? 0.8;
    s.mesh.position.copy(pos);
    s.mesh.material.color.set(o.color ?? 0xffd870).multiplyScalar(o.k ?? 1.6);
    s.mesh.material.blending = o.dark ? THREE.NormalBlending : THREE.AdditiveBlending;
    s.mesh.material.needsUpdate = true;
    s.mesh.visible = true;
    return s;
  }
  update(dt) {
    for (const s of this.list) {
      if (!s.on) continue;
      s.t += dt;
      const k = s.t / s.life;
      if (k >= 1) { s.on = false; s.mesh.visible = false; continue; }
      s.mesh.scale.setScalar(Math.max(0.01, s.radius * (s.from + (1 - s.from) * ease(k))));
      s.mesh.material.opacity = s.peak * (1 - k) * (1 - k);
    }
  }
  clear() { for (const s of this.list) { s.on = false; s.mesh.visible = false; } }
  dispose() { for (const s of this.list) { this.scene.remove(s.mesh); s.mesh.material.dispose(); } this.geo.dispose(); this.list.length = 0; }
}

/** One big black vortex: tilted rotating rings, a dark core and an additive red lip. show(pos, radius, power, dt) / hide() */
export class Vortex {
  constructor(scene) {
    this.scene = scene; this.group = new THREE.Group(); this.group.visible = false;
    this.rings = [];
    const dark = new THREE.MeshBasicMaterial({ color: 0x050208, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false });
    const lip = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff1a3a).multiplyScalar(1.4), transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
    this.mats = [dark, lip];
    this.ringGeo = new THREE.RingGeometry(0.4, 1, 48, 1);
    this.lipGeo = new THREE.RingGeometry(0.95, 1, 48, 1);
    for (let i = 0; i < 4; i++) {
      const g = new THREE.Group();
      const r = new THREE.Mesh(this.ringGeo, dark); r.frustumCulled = false;
      const l = new THREE.Mesh(this.lipGeo, lip); l.frustumCulled = false;
      g.add(r, l); g.rotation.x = -Math.PI / 2 + (i - 1.5) * 0.16;
      g.scale.setScalar(1 - i * 0.2); g.position.y = i * 0.12;
      this.group.add(g); this.rings.push(g);
    }
    this.coreGeo = new THREE.SphereGeometry(1, 20, 14);
    this.core = new THREE.Mesh(this.coreGeo, new THREE.MeshBasicMaterial({ color: 0x000000 }));
    this.mats.push(this.core.material);
    this.group.add(this.core);
    scene.add(this.group);
    this.spin = 0;
  }
  show(pos, radius, power = 1, dt = 0.016) {
    this.group.visible = true; this.group.position.copy(pos);
    this.spin += dt;
    this.group.scale.setScalar(Math.max(0.05, radius * power));
    this.rings.forEach((g, i) => { g.children[0].rotation.z = this.spin * (2.2 + i * 0.9) * (i & 1 ? -1 : 1); g.children[1].rotation.z = -this.spin * (1.6 + i * 0.5); });
    this.core.scale.setScalar(0.2 + 0.03 * Math.sin(this.spin * 9));
    this.core.position.y = 0.25;
  }
  hide() { this.group.visible = false; }
  dispose() { this.scene.remove(this.group); this.ringGeo.dispose(); this.lipGeo.dispose(); this.coreGeo.dispose(); for (const m of this.mats) m.dispose(); }
}

/** Darkness clouds: ground-hugging pools of black puffs. spawn(pos, radius, life) -> cloud { pos, radius, t, life, alive } */
export class CloudPool {
  constructor(scene, n = 3, puffs = 14) {
    this.scene = scene; this.list = []; this.cursor = 0;
    this.mat = new THREE.SpriteMaterial({ map: softTexture(), color: 0x07020c, transparent: true, opacity: 0.8, depthWrite: false });
    this.mat2 = new THREE.SpriteMaterial({ map: softTexture(), color: new THREE.Color(0xc01040).multiplyScalar(1.2), transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    for (let i = 0; i < n; i++) {
      const group = new THREE.Group(); group.visible = false;
      const sprites = [];
      for (let k = 0; k < puffs; k++) {
        const s = new THREE.Sprite(k % 5 === 0 ? this.mat2 : this.mat);
        s.userData = { a: Math.random() * 6.283, r: Math.random(), h: Math.random(), sp: 0.15 + Math.random() * 0.3 };
        group.add(s); sprites.push(s);
      }
      scene.add(group);
      this.list.push({ group, sprites, alive: false, t: 0, life: 1, radius: 1, pos: new THREE.Vector3() });
    }
  }
  spawn(pos, radius = 8, life = 8) {
    const c = this.list[this.cursor]; this.cursor = (this.cursor + 1) % this.list.length;
    c.alive = true; c.t = 0; c.life = life; c.radius = radius; c.pos.copy(pos);
    c.group.position.copy(pos); c.group.visible = true;
    return c;
  }
  update(dt) {
    let fade = 1;
    for (const c of this.list) {
      if (!c.alive) continue;
      c.t += dt;
      if (c.t >= c.life) { c.alive = false; c.group.visible = false; continue; }
      const grow = ease(c.t / 0.6);
      fade = Math.min(fade, Math.min(1, (c.life - c.t) / 1.2));
      for (const s of c.sprites) {
        const u = s.userData, a = u.a + c.t * u.sp, r = (0.25 + u.r * 0.75) * c.radius * grow * 0.85;
        s.position.set(Math.cos(a) * r, 0.5 + u.h * c.radius * 0.25 + Math.sin(c.t * 1.3 + u.a) * 0.25, Math.sin(a) * r);
        s.scale.setScalar((0.5 + u.h * 0.4) * c.radius * 0.55 * grow);
      }
    }
    this.mat.opacity = 0.78 * fade;
  }
  clear() { for (const c of this.list) { c.alive = false; c.group.visible = false; } }
  dispose() { for (const c of this.list) this.scene.remove(c.group); this.mat.dispose(); this.mat2.dispose(); this.list.length = 0; }
}

/** Radiating spikes for Sun Burst / Million Suns / Consume: n thin cones shooting outward from a point. */
export class RayBurst {
  constructor(scene, n = 24) {
    this.scene = scene;
    this.geo = new THREE.ConeGeometry(0.5, 1, 6, 1, true); this.geo.translate(0, 0.5, 0); this.geo.rotateX(Math.PI / 2);   // base at the origin, tip along +Z
    this.mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffe08a).multiplyScalar(1.6), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
    this.group = new THREE.Group(); this.group.visible = false;
    this.rays = [];
    for (let i = 0; i < n; i++) { const m = new THREE.Mesh(this.geo, this.mat); m.frustumCulled = false; this.group.add(m); this.rays.push(m); }
    scene.add(this.group);
    this.t = 0; this.life = 1; this.len = 10;
  }
  spawn(pos, len = 14, life = 0.5, dark = false) {
    this.group.position.copy(pos); this.group.visible = true; this.t = 0; this.life = life; this.len = len;
    this.mat.color.set(dark ? 0x120418 : 0xffe08a).multiplyScalar(dark ? 1 : 1.6);
    this.mat.blending = dark ? THREE.NormalBlending : THREE.AdditiveBlending;
    this.mat.needsUpdate = true;
    const n = this.rays.length;
    this.rays.forEach((m, i) => {
      const a = (i / n) * 6.283 + Math.random() * 0.2, e = (Math.random() - 0.35) * 1.3;
      _v.set(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)).add(this.group.position);
      m.lookAt(_v); m.userData.s = 0.5 + Math.random() * 0.8;
    });
  }
  update(dt) {
    if (!this.group.visible) return;
    this.t += dt; const k = this.t / this.life;
    if (k >= 1) { this.group.visible = false; return; }
    this.mat.opacity = 0.55 * (1 - k);
    const g = ease(k * 1.5), w = 0.12 + 0.16 * (1 - k);
    for (const m of this.rays) m.scale.set(w, w, Math.max(0.01, this.len * m.userData.s * g));
  }
  clear() { this.group.visible = false; }
  dispose() { this.scene.remove(this.group); this.geo.dispose(); this.mat.dispose(); }
}
