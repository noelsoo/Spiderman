// Page-side world geometry scan (self-contained). Returns counts and a few example ids for each class of problem.
export function scanWorld() {
  const g = window.game, ph = g.physics, boxes = ph.boxes, out = { boxes: boxes.length, bad: [], overlapBuildings: 0, floating: 0, sunken: 0, spawnInside: false, ex: {} };
  const ex = (k, v) => { (out.ex[k] ||= []).length < 4 && out.ex[k].push(v); };
  for (const b of boxes) {
    const f = [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z];
    if (f.some((v) => !Number.isFinite(v)) || b.min.x > b.max.x || b.min.y > b.max.y || b.min.z > b.max.z) { out.bad.push(b.data?.id ?? '?'); continue; }
    const t = b.data?.type;
    if (b.min.y < -0.5 && t !== 'water' && t !== 'bridge' && t !== 'building') { out.sunken++; ex('sunken', [t, f.map((v) => +v.toFixed(1))]); }
    // a building or roof must start at the ground or sit on another box that reaches its underside
    if ((t === 'building') && b.min.y > 0.5) {
      const under = ph.query(b.min.x, b.min.z, b.max.x, b.max.z).some((o) => o !== b && o.min.y <= b.min.y + 0.3 && o.max.y >= b.min.y - 0.3 && o.min.x < b.max.x && o.max.x > b.min.x && o.min.z < b.max.z && o.max.z > b.min.z);
      if (!under) { out.floating++; ex('floating', [b.data?.id, f.map((v) => +v.toFixed(1))]); }
    }
  }
  // building footprints overlapping by more than 2 m x 2 m and 3 m of height
  const bl = boxes.filter((b) => b.data?.type === 'building' && b.min.y <= 0.5 && b.max.y - b.min.y > 6);
  const seen = new Set();
  for (const a of bl) for (const b of ph.query(a.min.x, a.min.z, a.max.x, a.max.z)) {
    if (b === a || b.data?.type !== 'building' || b.min.y > 0.5 || b.max.y - b.min.y <= 6 || seen.has(b)) continue;
    const ox = Math.min(a.max.x, b.max.x) - Math.max(a.min.x, b.min.x), oz = Math.min(a.max.z, b.max.z) - Math.max(a.min.z, b.min.z);
    if (ox > 2 && oz > 2) { out.overlapBuildings++; ex('overlap', [a.data?.id, b.data?.id, +ox.toFixed(1), +oz.toFixed(1)]); }
    seen.add(a);
  }
  const sp = g.world.spawnPoint?.pos;
  if (sp) out.spawnInside = !!ph.inside({ x: sp.x, y: sp.y + 0.2, z: sp.z });
  // ground-level traps: sample a grid at 1 m height, count solid cells and cells fully enclosed (4 neighbours at 6 m solid)
  const bd = g.world.bounds ?? { minX: -600, maxX: 600, minZ: -600, maxZ: 600 };
  const step = 12, solid = (x, z) => !!ph.inside({ x, y: 1, z });
  let enclosed = 0, samples = 0;
  for (let x = bd.minX; x < bd.maxX; x += step) for (let z = bd.minZ; z < bd.maxZ; z += step) {
    if (solid(x, z)) continue;
    samples++;
    if (solid(x + 6, z) && solid(x - 6, z) && solid(x, z + 6) && solid(x, z - 6)) { enclosed++; ex('enclosed', [+x.toFixed(0), +z.toFixed(0)]); }
  }
  out.enclosed = enclosed; out.samples = samples;
  return out;
}
