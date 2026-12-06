// Geometry toolkit for the faceted Iron Man armour: chamfered lofts, folded extruded plates, side-profile extrusions.
// Everything returns cached (shared) geometry through G(); never dispose these.
import * as THREE from 'three';
import { G } from './common.js';

const V3 = THREE.Vector3;
const UV_M = 1 / 0.3;        // texture tiles every 0.3 m

// ---------------------------------------------------------------- rings
/** One cross-section ring in the XZ plane. sec = { y, rx, zf, zb, c, x0, z0, p }.
 *  round = false: chamfered rectangle (8 corners, flat facets). round = true: superellipse with `n` points. */
function ring(sec, round, n) {
  const { rx, zf, zb = zf, c = 0.4, x0 = 0, z0 = 0, p = 2.3 } = sec;
  const out = [];
  if (!round) {
    const cx = rx * c, cf = zf * c, cb = zb * c;
    out.push([rx - cx, zf], [rx, zf - cf], [rx, -zb + cb], [rx - cx, -zb], [-rx + cx, -zb], [-rx, -zb + cb], [-rx, zf - cf], [-rx + cx, zf]);
  } else {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, s = Math.sin(a), co = Math.cos(a);
      const x = Math.sign(s) * Math.abs(s) ** (2 / p) * rx, zz = Math.sign(co) * Math.abs(co) ** (2 / p);
      out.push([x, zz >= 0 ? zz * zf : zz * zb]);
    }
  }
  return out.map(([x, z]) => [x + x0, z + z0]);
}

function boxUV(pos, nor, uv) {
  for (let i = 0; i < pos.count; i++) {
    const ax = Math.abs(nor.getX(i)), ay = Math.abs(nor.getY(i)), az = Math.abs(nor.getZ(i));
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (ay >= ax && ay >= az) uv.setXY(i, x * UV_M, z * UV_M);
    else if (ax >= az) uv.setXY(i, z * UV_M, y * UV_M);
    else uv.setXY(i, x * UV_M, y * UV_M);
  }
}

/** Loft through sections (any order along y). opts: { round, n, sx, sz, sy, capTop, capBot }
 *  Flat (round = false): non-indexed with face normals (faceted look). Round: indexed, smooth normals, cylindrical UVs. */
export function loft(key, secs, o = {}) {
  const { round = false, n = 16, sx = 1, sz = 1, sy = 1, capTop = true, capBot = true } = o;
  return G(`iml|${key}|${round}|${n}|${sx}|${sz}|${sy}`, () => {
    const rings = secs.map((s) => ({
      y: s.y * sy,
      pts: ring({ ...s, rx: s.rx * sx, zf: s.zf * sz, zb: (s.zb ?? s.zf) * sz, x0: (s.x0 ?? 0) * sx, z0: (s.z0 ?? 0) * sz }, round, n),
      cx: (s.x0 ?? 0) * sx, cz: (s.z0 ?? 0) * sz,
    }));
    const N = rings[0].pts.length, S = rings.length;
    if (round) return loftRound(rings, N, S, capTop, capBot);
    const P = [];
    const tri = (a, b, c, out) => {
      const n1 = new V3().subVectors(b, a).cross(new V3().subVectors(c, a));
      if (n1.lengthSq() < 1e-12) return;                      // degenerate
      const cen = new V3().add(a).add(b).add(c).divideScalar(3);
      if (n1.dot(new V3(cen.x - out.x, cen.y - out.y, cen.z - out.z)) < 0) P.push(a, c, b); else P.push(a, b, c);
    };
    for (let s = 0; s < S - 1; s++) for (let i = 0; i < N; i++) {
      const j = (i + 1) % N, r0 = rings[s], r1 = rings[s + 1];
      const a = new V3(r0.pts[i][0], r0.y, r0.pts[i][1]), b = new V3(r0.pts[j][0], r0.y, r0.pts[j][1]);
      const c = new V3(r1.pts[j][0], r1.y, r1.pts[j][1]), d = new V3(r1.pts[i][0], r1.y, r1.pts[i][1]);
      const out = new V3((r0.cx + r1.cx) / 2, (r0.y + r1.y) / 2, (r0.cz + r1.cz) / 2);
      tri(a, b, c, out); tri(a, c, d, out);
    }
    const cap = (r, up) => {
      const ctr = new V3(r.cx, r.y, r.cz);
      for (let i = 0; i < N; i++) {
        const j = (i + 1) % N, a = new V3(r.pts[i][0], r.y, r.pts[i][1]), b = new V3(r.pts[j][0], r.y, r.pts[j][1]);
        const nn = new V3().subVectors(a, ctr).cross(new V3().subVectors(b, ctr));
        if (nn.lengthSq() < 1e-12) continue;
        if ((nn.y > 0) === up) P.push(ctr.clone(), a, b); else P.push(ctr.clone(), b, a);
      }
    };
    const top = rings[0].y > rings[S - 1].y ? 0 : S - 1, bot = top === 0 ? S - 1 : 0;
    if (capTop) cap(rings[top], true);
    if (capBot) cap(rings[bot], false);
    const arr = new Float32Array(P.length * 3);
    P.forEach((v, i) => { arr[i * 3] = v.x; arr[i * 3 + 1] = v.y; arr[i * 3 + 2] = v.z; });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    g.computeVertexNormals();
    const uv = new THREE.BufferAttribute(new Float32Array(P.length * 2), 2); g.setAttribute('uv', uv);
    boxUV(g.attributes.position, g.attributes.normal, uv);
    return g;
  });
}

function loftRound(rings, N, S, capTop, capBot) {
  const pos = [], uv = [], idx = [];
  const top = rings[0].y > rings[S - 1].y ? 0 : S - 1, bot = top === 0 ? S - 1 : 0;
  for (let s = 0; s < S; s++) {
    const r = rings[s]; let per = 0;
    for (let i = 0; i <= N; i++) {
      const p = r.pts[i % N], q = r.pts[(i + 1) % N]; pos.push(p[0], r.y, p[1]);
      uv.push(per * UV_M, r.y * UV_M);
      per += Math.hypot(q[0] - p[0], q[1] - p[1]);
    }
  }
  const W = N + 1;
  for (let s = 0; s < S - 1; s++) for (let i = 0; i < N; i++) {
    const a = s * W + i, b = a + 1, c = (s + 1) * W + i + 1, d = (s + 1) * W + i;
    idx.push(a, b, c, a, c, d);
  }
  const addCap = (r, up) => {
    const base = pos.length / 3; pos.push(r.cx, r.y, r.cz); uv.push(0, 0);
    const row = (r === rings[top] ? top : bot) * W;
    for (let i = 0; i < N; i++) { const a = row + i, b = row + i + 1; if (up) idx.push(base, a, b); else idx.push(base, b, a); }
  };
  if (capTop) addCap(rings[top], true);
  if (capBot) addCap(rings[bot], false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  // winding: make the first lateral quad face outward, flip everything otherwise
  const pa = new V3(pos[idx[0] * 3], pos[idx[0] * 3 + 1], pos[idx[0] * 3 + 2]), pb = new V3(pos[idx[1] * 3], pos[idx[1] * 3 + 1], pos[idx[1] * 3 + 2]), pc = new V3(pos[idx[2] * 3], pos[idx[2] * 3 + 1], pos[idx[2] * 3 + 2]);
  const nn = pb.clone().sub(pa).cross(pc.clone().sub(pa));
  const outv = new V3(pa.x - rings[0].cx, 0, pa.z - rings[0].cz);
  if (nn.dot(outv) < 0) { const a = g.index.array; for (let i = 0; i < a.length; i += 3) { const t = a[i + 1]; a[i + 1] = a[i + 2]; a[i + 2] = t; } }
  g.computeVertexNormals();
  // weld the seam normals
  const nr = g.attributes.normal;
  for (let s = 0; s < S; s++) {
    const a = s * W, b = a + N, x = nr.getX(a) + nr.getX(b), y = nr.getY(a) + nr.getY(b), z = nr.getZ(a) + nr.getZ(b), l = Math.hypot(x, y, z) || 1;
    nr.setXYZ(a, x / l, y / l, z / l); nr.setXYZ(b, x / l, y / l, z / l);
  }
  return g;
}

// ---------------------------------------------------------------- extruded plates
function shapeOf(pts) { const s = new THREE.Shape(); pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y))); s.closePath(); return s; }

function fixWinding(g) {
  const p = g.attributes.position;
  const sw = (att) => { if (!att) return; const sz = att.itemSize; for (let i = 0; i < att.count; i += 3) for (let k = 0; k < sz; k++) { const t = att.array[(i + 1) * sz + k]; att.array[(i + 1) * sz + k] = att.array[(i + 2) * sz + k]; att.array[(i + 2) * sz + k] = t; } att.needsUpdate = true; };
  sw(p); sw(g.attributes.uv); sw(g.attributes.normal);
}

/** Outline in XY, extruded `depth` along +Z with a chamfered bevel. opts: { fold, flare, zOf(x, y), mapUV }
 *  fold: z -= fold * max(0, |x| - foldX) (V-fold along the centre line, makes the facet planes).
 *  zOf: absolute z per vertex (so the plate hugs a curved body); applied after the extrusion. */
export function plate(key, pts, depth = 0.012, bevel = 0.006, o = {}) {
  const { fold = 0, foldX = 0, zOf = null, lift = 0, sx = 1, sy = 1 } = o;
  return G(`imp|${key}|${depth}|${bevel}|${fold}|${foldX}|${lift}|${sx}|${sy}`, () => {
    const g = new THREE.ExtrudeGeometry(shapeOf(pts.map(([x, y]) => [x * sx, y * sy])), { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 1, steps: 1 });
    g.translate(0, 0, -depth / 2);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i);
      let z = pos.getZ(i) + lift;
      if (fold) z -= fold * Math.max(0, Math.abs(x) - foldX);
      if (zOf) z += zOf(x, y);
      pos.setZ(i, z);
    }
    g.computeVertexNormals();
    const uv = g.attributes.uv, nor = g.attributes.normal;
    boxUV(pos, nor, uv);
    return g;
  });
}

/** Side profile (z, y) extruded across +-width/2 in X. Used for boots and wedge-shaped parts. */
export function sideProfile(key, ptsZY, width, bevel = 0.004, o = {}) {
  const { sx = 1, sy = 1, sz = 1 } = o;
  return G(`imsp|${key}|${width}|${bevel}|${sx}|${sy}|${sz}`, () => {
    const g = new THREE.ExtrudeGeometry(shapeOf(ptsZY.map(([z, y]) => [z * sz, y * sy])), { depth: width * sx, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 1 });
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) { const sxp = pos.getX(i), syp = pos.getY(i), szp = pos.getZ(i); pos.setXYZ(i, szp - (width * sx) / 2, syp, sxp); }
    fixWinding(g);
    g.computeVertexNormals();
    boxUV(pos, g.attributes.normal, g.attributes.uv);
    return g;
  });
}

/** Chamfered box (flat faceted), centred. */
export function chamferBox(w, h, d, c = 0.3, o = {}) {
  const hw = w / 2, hd = d / 2, hh = h / 2;
  return loft(`cb${w}_${h}_${d}_${c}`, [{ y: -hh, rx: hw, zf: hd, c }, { y: hh, rx: hw * (o.top ?? 1), zf: hd * (o.topD ?? o.top ?? 1), c }], { round: !!o.round, n: 14 });
}

/** Merge several geometries (same attribute set), after applying matrices. parts: [{ geo, pos, rot, scale }] */
export function merge(key, parts) {
  return G(`imm|${key}`, () => {
    const pos = [], uv = [], nor = [];
    for (const p of parts) {
      let g = p.geo; if (g.index) g = g.toNonIndexed();
      const m = new THREE.Matrix4().compose(new V3(...(p.pos ?? [0, 0, 0])), new THREE.Quaternion().setFromEuler(new THREE.Euler(...(p.rot ?? [0, 0, 0]))), new V3(...(p.scale ?? [1, 1, 1])));
      const nm = new THREE.Matrix3().getNormalMatrix(m), v = new V3();
      const gp = g.attributes.position, gn = g.attributes.normal, gu = g.attributes.uv;
      for (let i = 0; i < gp.count; i++) {
        v.set(gp.getX(i), gp.getY(i), gp.getZ(i)).applyMatrix4(m); pos.push(v.x, v.y, v.z);
        v.set(gn.getX(i), gn.getY(i), gn.getZ(i)).applyMatrix3(nm).normalize(); nor.push(v.x, v.y, v.z);
        uv.push(gu.getX(i), gu.getY(i));
      }
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    return out;
  });
}

/** z of the front surface of a loft at (x, y): interpolates the sections and walks the chamfer. */
export function frontZ(secs, x, y, round = false, p = 2.3) {
  let a = secs[0], b = secs[secs.length - 1];
  for (let i = 0; i < secs.length - 1; i++) {
    const s0 = secs[i], s1 = secs[i + 1];
    if ((y >= s0.y && y <= s1.y) || (y <= s0.y && y >= s1.y)) { a = s0; b = s1; break; }
  }
  const t = a.y === b.y ? 0 : Math.max(0, Math.min(1, (y - a.y) / (b.y - a.y)));
  const L = (u, v) => u + (v - u) * t;
  const rx = L(a.rx, b.rx), zf = L(a.zf, b.zf), c = L(a.c ?? 0.4, b.c ?? 0.4), ax = Math.abs(x);
  if (round) { const q = Math.min(1, ax / rx); return zf * Math.max(0, 1 - q ** p) ** (1 / p); }
  const flat = rx * (1 - c);
  if (ax <= flat) return zf;
  return zf - (zf * c) * Math.min(1, (ax - flat) / (rx * c));
}
