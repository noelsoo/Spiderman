// Static-world physics: axis-aligned boxes in a uniform XZ spatial grid.
// Everything in the city that you can stand on, crawl up or swing from is a box.
// Ground is the plane y = 0 (water is handled by the world as a kill/slow zone).
import * as THREE from 'three';

const _v = new THREE.Vector3(), _ld = new THREE.Vector3();
const _rb = { t: 0, nx: 0, ny: 0, nz: 0 };

export class Physics {
  constructor(cellSize = 40) {
    this.cell = cellSize;
    this.boxes = [];
    this.grid = new Map();
    this.groundY = 0;
    this._stamp = 0;
    this.anchors = [];          // swing-only anchor points: tall props with no usable box (lamps, rims, cables)
    this._anchorGrid = new Map();
    this._tmpH = [];            // scratch for heightAt / inside
    this._capRes = { onGround: false, onWall: false, wallNormal: new THREE.Vector3(), hitCeiling: false, box: null, wallBox: null, groundBox: null };
    this._hit = { t: Infinity, nx: 0, ny: 0, nz: 0, box: null, ground: false };
  }

  /** Register a swing-only anchor point. data is free-form (e.g. { id: 'lamp' }). */
  addAnchor(x, y, z, data = {}) {
    const a = { x, y, z, data };
    this.anchors.push(a);
    const k = this._key(Math.floor(x / this.cell), Math.floor(z / this.cell));
    let list = this._anchorGrid.get(k);
    if (!list) { list = []; this._anchorGrid.set(k, list); }
    list.push(a);
    return a;
  }

  /** Anchor points whose grid cells overlap the square of half-size r around (x, z). */
  queryAnchors(x, z, r, out = []) {
    out.length = 0;
    if (!this.anchors.length) return out;
    const x0 = Math.floor((x - r) / this.cell), x1 = Math.floor((x + r) / this.cell);
    const z0 = Math.floor((z - r) / this.cell), z1 = Math.floor((z + r) / this.cell);
    for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) {
      const list = this._anchorGrid.get(this._key(ix, iz));
      if (list) for (const a of list) out.push(a);
    }
    return out;
  }

  _key(ix, iz) { return ix * 73856093 ^ iz * 19349663; }

  /** Register a solid box. data is free-form (e.g. { type: 'building', id }) */
  addBox(min, max, data = {}) {
    const box = { min: min.clone(), max: max.clone(), data, _seen: 0 };
    this.boxes.push(box);
    const x0 = Math.floor(box.min.x / this.cell), x1 = Math.floor(box.max.x / this.cell);
    const z0 = Math.floor(box.min.z / this.cell), z1 = Math.floor(box.max.z / this.cell);
    for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) {
      const k = this._key(ix, iz);
      let list = this.grid.get(k);
      if (!list) { list = []; this.grid.set(k, list); }
      list.push(box);
    }
    return box;
  }

  /** Boxes whose cells overlap the XZ rectangle. */
  query(minX, minZ, maxX, maxZ, out = []) {
    out.length = 0;
    const stamp = ++this._stamp;
    const x0 = Math.floor(minX / this.cell), x1 = Math.floor(maxX / this.cell);
    const z0 = Math.floor(minZ / this.cell), z1 = Math.floor(maxZ / this.cell);
    for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) {
      const list = this.grid.get(this._key(ix, iz));
      if (!list) continue;
      for (const b of list) if (b._seen !== stamp) { b._seen = stamp; out.push(b); }
    }
    return out;
  }

  /**
   * Push a sphere out of all boxes and the ground. Mutates pos and vel.
   * Returns { onGround, onWall, wallNormal, hitCeiling, box }.
   */
  resolveSphere(pos, r, vel) {
    return this._sphere(pos, r, vel, { onGround: false, onWall: false, wallNormal: new THREE.Vector3(), hitCeiling: false, box: null, wallBox: null, groundBox: null });
  }

  /** resolveSphere into a caller-supplied (reset) result object, so the capsule can reuse one scratch result for its three spheres. */
  _sphere(pos, r, vel, res) {
    if (pos.y - r < this.groundY) {
      pos.y = this.groundY + r;
      if (vel && vel.y < 0) vel.y = 0;
      res.onGround = true;
    }
    const boxes = this.query(pos.x - r, pos.z - r, pos.x + r, pos.z + r, this._tmp || (this._tmp = []));
    for (let iter = 0; iter < 2; iter++) {
      for (let bi = 0; bi < boxes.length; bi++) {
        const b = boxes[bi];
        const cx = Math.max(b.min.x, Math.min(pos.x, b.max.x));
        const cy = Math.max(b.min.y, Math.min(pos.y, b.max.y));
        const cz = Math.max(b.min.z, Math.min(pos.z, b.max.z));
        const dx = pos.x - cx, dy = pos.y - cy, dz = pos.z - cz;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= r * r) continue;
        let nx, ny, nz, push;
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2);
          nx = dx / d; ny = dy / d; nz = dz / d; push = r - d;
        } else {
          // centre inside the box: exit via the closest face (same choice as sorting the six faces by distance, first wins on ties)
          const f0 = pos.x - b.min.x, f1 = b.max.x - pos.x, f2 = pos.y - b.min.y, f3 = b.max.y - pos.y, f4 = pos.z - b.min.z, f5 = b.max.z - pos.z;
          let m = f0; nx = -1; ny = 0; nz = 0;
          if (f1 < m) { m = f1; nx = 1; ny = 0; nz = 0; }
          if (f2 < m) { m = f2; nx = 0; ny = -1; nz = 0; }
          if (f3 < m) { m = f3; nx = 0; ny = 1; nz = 0; }
          if (f4 < m) { m = f4; nx = 0; ny = 0; nz = -1; }
          if (f5 < m) { m = f5; nx = 0; ny = 0; nz = 1; }
          push = m + r;
        }
        pos.x += nx * push; pos.y += ny * push; pos.z += nz * push;
        if (vel) {
          const vn = vel.x * nx + vel.y * ny + vel.z * nz;
          if (vn < 0) { vel.x -= vn * nx; vel.y -= vn * ny; vel.z -= vn * nz; }
        }
        res.box = b;
        if (ny > 0.7) { res.onGround = true; res.groundBox = b; }
        else if (ny < -0.7) res.hitCeiling = true;
        else { res.onWall = true; res.wallBox = b; res.wallNormal.set(nx, 0, nz).normalize(); }
      }
    }
    return res;
  }

  /**
   * Resolve a vertical capsule standing at feet position `feet` (height h, radius r).
   * Uses three spheres; returns merged result.
   */
  resolveCapsule(feet, r, h, vel) {
    const out = { onGround: false, onWall: false, wallNormal: new THREE.Vector3(), hitCeiling: false, box: null, wallBox: null, groundBox: null };
    const o0 = r, o1 = Math.max(r, h * 0.5), o2 = Math.max(r, h - r);
    const res = this._capRes;
    for (let k = 0; k < 3; k++) {
      const o = k === 0 ? o0 : k === 1 ? o1 : o2;
      res.onGround = false; res.onWall = false; res.hitCeiling = false; res.box = null; res.wallBox = null; res.groundBox = null; res.wallNormal.set(0, 0, 0);
      _v.set(feet.x, feet.y + o, feet.z);
      this._sphere(_v, r, vel, res);
      feet.set(_v.x, _v.y - o, _v.z);
      if (res.onGround && k === 0) { out.onGround = true; out.groundBox = res.groundBox; }
      if (res.hitCeiling && k === 2) out.hitCeiling = true;
      if (res.onWall) { out.onWall = true; out.wallNormal.copy(res.wallNormal); out.wallBox = res.wallBox; }
      if (res.box) out.box = res.box;
    }
    return out;
  }

  /**
   * Closest hit along a ray (origin + dir * t, dir normalised) against the boxes and the ground, written to this._hit
   * without allocating: { t, nx, ny, nz, box, ground }. Walks the XZ grid cell by cell (exact 2D DDA), so only cells the ray crosses are tested.
   */
  _cast(origin, dir, maxDist, ignoreGround) {
    const H = this._hit;
    H.box = null; H.ground = false; H.t = Infinity;
    let bestT = maxDist;
    if (!ignoreGround && dir.y < -1e-6) {
      const t = (this.groundY - origin.y) / dir.y;
      if (t >= 0 && t < bestT) { bestT = t; H.t = t; H.ground = true; H.nx = 0; H.ny = 1; H.nz = 0; }
    }
    const cell = this.cell, stamp = ++this._stamp, dx = dir.x, dz = dir.z;
    let ix = Math.floor(origin.x / cell), iz = Math.floor(origin.z / cell);
    const adx = Math.abs(dx), adz = Math.abs(dz);
    const stepX = dx > 0 ? 1 : -1, stepZ = dz > 0 ? 1 : -1;
    const tDx = adx > 1e-12 ? cell / adx : Infinity, tDz = adz > 1e-12 ? cell / adz : Infinity;
    let tMx = adx > 1e-12 ? (dx > 0 ? (ix + 1) * cell - origin.x : origin.x - ix * cell) / adx : Infinity;
    let tMz = adz > 1e-12 ? (dz > 0 ? (iz + 1) * cell - origin.z : origin.z - iz * cell) / adz : Infinity;
    for (let guard = 0; guard < 8192; guard++) {
      const list = this.grid.get(this._key(ix, iz));
      if (list) {
        for (let i = 0; i < list.length; i++) {
          const b = list[i];
          if (b._seen === stamp) continue;
          b._seen = stamp;
          if (rayBox(origin, dir, b, bestT) && _rb.t < bestT) {
            bestT = _rb.t; H.t = bestT; H.ground = false; H.box = b; H.nx = _rb.nx; H.ny = _rb.ny; H.nz = _rb.nz;
          }
        }
      }
      const tNext = tMx < tMz ? tMx : tMz;
      if (tNext > bestT) break;
      if (tMx < tMz) { ix += stepX; tMx += tDx; } else { iz += stepZ; tMz += tDz; }
    }
    return H.t < Infinity;
  }

  /** Ray vs boxes + ground. dir must be normalised. Returns { point, normal, distance, box } or null. */
  raycast(origin, dir, maxDist = 500, { ignoreGround = false } = {}) {
    if (!this._cast(origin, dir, maxDist, ignoreGround)) return null;
    const H = this._hit;
    return { point: origin.clone().addScaledVector(dir, H.t), normal: new THREE.Vector3(H.nx, H.ny, H.nz), distance: H.t, box: H.box };
  }

  /** Distance to the first box along the ray, or -1 for no hit within maxDist. No allocation (hot paths that only need a distance). */
  rayDistance(origin, dir, maxDist = 500, ignoreGround = false) {
    return this._cast(origin, dir, maxDist, ignoreGround) ? this._hit.t : -1;
  }

  /** Line of sight test between two points. */
  lineOfSight(a, b) {
    const d = _v.subVectors(b, a);
    const len = d.length();
    if (len < 1e-4) return true;
    const dir = _ld.copy(d).divideScalar(len);
    const t = this.rayDistance(a, dir, len, true);
    return t < 0 || t >= len - 0.05;
  }

  /** Height of the highest walkable surface under (x, z) at or below maxY. */
  heightAt(x, z, maxY = Infinity) {
    let h = this.groundY;
    for (const b of this.query(x, z, x, z, this._tmpH)) {
      if (x >= b.min.x && x <= b.max.x && z >= b.min.z && z <= b.max.z && b.max.y <= maxY && b.max.y > h) h = b.max.y;
    }
    return h;
  }

  /** Is the point inside any box? */
  inside(p) {
    for (const b of this.query(p.x, p.z, p.x, p.z, this._tmpH)) {
      if (p.x > b.min.x && p.x < b.max.x && p.y > b.min.y && p.y < b.max.y && p.z > b.min.z && p.z < b.max.z) return b;
    }
    return null;
  }
}

/** Slab test of a ray against a box. On a hit returns true and fills _rb { t, nx, ny, nz } (no allocation). Origin inside the box counts as a miss. */
function rayBox(o, d, b, maxT) {
  let tmin = 0, tmax = maxT, nAxis = -1, nSign = 0;
  for (let a = 0; a < 3; a++) {
    const oa = a === 0 ? o.x : a === 1 ? o.y : o.z, da = a === 0 ? d.x : a === 1 ? d.y : d.z;
    const mn = a === 0 ? b.min.x : a === 1 ? b.min.y : b.min.z, mx = a === 0 ? b.max.x : a === 1 ? b.max.y : b.max.z;
    if (Math.abs(da) < 1e-9) {
      if (oa < mn || oa > mx) return false;
      continue;
    }
    const inv = 1 / da;
    let t1 = (mn - oa) * inv, t2 = (mx - oa) * inv;
    let sg = -1;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; sg = 1; }
    if (t1 > tmin) { tmin = t1; nAxis = a; nSign = sg; }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return false;
  }
  if (nAxis < 0) return false; // origin inside the box
  _rb.t = tmin; _rb.nx = nAxis === 0 ? nSign : 0; _rb.ny = nAxis === 1 ? nSign : 0; _rb.nz = nAxis === 2 ? nSign : 0;
  return true;
}
