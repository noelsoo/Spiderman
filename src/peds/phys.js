// Shared NPC physics constants and tiny helpers (peds, enemies, vehicles use the same numbers so every launch
// arc, slide and landing in the game is consistent). Everything here is allocation free.
//
// GRAVITY: the game's gravity. Hero gravity is 24 to 27 m/s^2 (about 2.5 g: snappy but not floaty); NPC arcs use the same
// number so a goon launched at a hero's speed rises and falls like the hero does.
// SLIDE_DECEL: sliding or tumbling body on pavement (mu about 0.6 of real g, scaled by the game gravity ratio).
export const GRAVITY = 24;
export const SLIDE_DECEL = 7.0;          // m/s^2 along the ground for a body that is down
export const AIR_DRAG = 0.05;            // 1/s, tiny linear drag in flight (cloth, limbs)
export const REST_BODY = 0.22;           // vertical restitution of a falling body on pavement

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const wrapPi = (a) => { a %= Math.PI * 2; return a > Math.PI ? a - Math.PI * 2 : a < -Math.PI ? a + Math.PI * 2 : a; };
/** move `cur` toward `target` by at most `maxStep` */
export const approach = (cur, target, maxStep) => (cur < target ? Math.min(target, cur + maxStep) : Math.max(target, cur - maxStep));

/**
 * Ground friction for a sliding body: removes SLIDE_DECEL * dt of horizontal speed (Coulomb, not exponential), so a body
 * stops after v^2 / (2 * SLIDE_DECEL) metres whatever its speed. Returns the new horizontal speed.
 */
export function slide(vel, dt, decel = SLIDE_DECEL) {
  const sp = Math.hypot(vel.x, vel.z);
  if (sp < 1e-4) return 0;
  const ns = Math.max(0, sp - decel * dt);
  const k = ns / sp;
  vel.x *= k; vel.z *= k;
  return ns;
}

/**
 * Uniform spatial hash over the XZ plane (fixed bucket count, linked lists in typed arrays: no per-frame allocation).
 * begin(), insert(i, x, z) for items 0..n-1, then query(x, z, out) lists every item whose cell is within the 3x3 block.
 */
export class Grid {
  constructor(cell = 2.5, buckets = 2048, capacity = 512) {
    this.cell = cell; this.inv = 1 / cell; this.mask = buckets - 1;
    this.head = new Int32Array(buckets).fill(-1);
    this.next = new Int32Array(capacity);
    this.stamp = new Int32Array(buckets);
    this.frame = 1;
    this.cap = capacity;
  }
  begin() { this.frame++; }
  _h(ix, iz) { return ((ix * 73856093) ^ (iz * 19349663)) & this.mask; }
  insert(i, x, z) {
    if (i >= this.cap) return;
    const b = this._h(Math.floor(x * this.inv), Math.floor(z * this.inv));
    if (this.stamp[b] !== this.frame) { this.stamp[b] = this.frame; this.head[b] = -1; }
    this.next[i] = this.head[b]; this.head[b] = i;
  }
  /** writes the indices of the items in the 3x3 cells around (x, z) into out (Int32Array), returns the count */
  query(x, z, out) {
    const cx = Math.floor(x * this.inv), cz = Math.floor(z * this.inv);
    let n = 0;
    for (let ix = cx - 1; ix <= cx + 1; ix++) for (let iz = cz - 1; iz <= cz + 1; iz++) {
      const b = this._h(ix, iz);
      if (this.stamp[b] !== this.frame) continue;
      for (let i = this.head[b]; i >= 0 && n < out.length; i = this.next[i]) out[n++] = i;
    }
    return n;
  }
}
