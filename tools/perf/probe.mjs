// Page-side CPU profiler and scripted route for the performance work. Every export is self-contained (it is serialised into
// the page by Playwright). Used by tools/perf.mjs (full report) and the `perf-budget` regress check.

/** Wrap game subsystems with performance.now() timers. Returns the number of labels. State lives on window.__probe. */
export function installProbe() {
  const game = window.game;
  if (window.__probe) { window.__probe.frames.length = 0; return -1; }
  const P = window.__probe = { labels: {}, frames: [], phase: 'init', on: false };
  const label = (name) => P.labels[name] || (P.labels[name] = { name, acc: 0 });
  const wrap = (obj, method, name) => {
    if (!obj || typeof obj[method] !== 'function' || obj[method].__probe) return;
    const L = label(name), orig = obj[method];
    const w = function (...a) {
      if (!P.on) return orig.apply(this, a);
      const t = performance.now();
      try { return orig.apply(this, a); } finally { L.acc += performance.now() - t; }
    };
    w.__probe = true;
    obj[method] = w;
  };
  P.wrap = wrap;
  const g = game;
  wrap(g.input, 'update', 'input');
  wrap(g.hud, 'updateWheel', 'hud.wheel');
  wrap(g.weapons, 'update', 'weapons');
  wrap(g.vehicles, 'update', 'vehicles+traffic');
  wrap(g.peds, 'update', 'peds');
  wrap(g.cam, 'update', 'camera');
  wrap(g, '_cameraAvoidVehicles', 'camera.avoidCars');
  wrap(g.campaign, 'update', 'campaign');
  wrap(g.enemies, 'update', 'enemies');
  wrap(g.combat, 'update', 'combat');
  wrap(g.fx, 'update', 'fx');
  wrap(g.world, 'update', 'world');
  wrap(g.base, 'update', 'base');
  wrap(g.audio, 'update', 'audio');
  wrap(g.hud, 'update', 'hud');
  wrap(g, '_hideNearCameraOccluders', 'culling');
  wrap(g, '_heroCloseFade', 'culling');
  wrap(g, '_restoreOccluders', 'culling');
  for (const h of Object.values(g.heroes)) wrap(h, 'update', 'player(hero)');
  // physics (inclusive: overlaps the subsystems above)
  const ph = g.physics;
  for (const m of ['query', 'raycast', 'resolveCapsule', 'resolveSphere', 'lineOfSight', 'heightAt', 'inside', 'queryAnchors']) wrap(ph, m, 'phys.' + m);
  // whole frame (the render is stubbed by qa)
  const fr = g.frame.bind(g);
  g.frame = function () {
    if (!P.on) return fr();
    for (const k in P.labels) P.labels[k].acc = 0;
    const m0 = performance.memory ? performance.memory.usedJSHeapSize : 0;
    const t = performance.now();
    fr();
    const dt = performance.now() - t;
    const m1 = performance.memory ? performance.memory.usedJSHeapSize : 0;
    const rec = { t: dt, ts: t, phase: P.phase, alloc: m1 - m0, heap: m1 };
    for (const k in P.labels) rec[k] = P.labels[k].acc;
    P.frames.push(rec);
  };
  return Object.keys(P.labels).length;
}

/** Scene-graph and renderer statistics plus the CPU cost of a real render and of the matrix update. */
export function sceneStats() {
  const game = window.game, scene = game.scene, r = game.renderer;
  let objs = 0, meshes = 0, visMeshes = 0, inst = 0, skinned = 0, staticM = 0, casters = 0, lights = 0, points = 0, lines = 0, transparent = 0, tris = 0;
  scene.traverse((o) => {
    objs++;
    if (!o.matrixAutoUpdate) staticM++;
    if (o.isLight) lights++;
    if (o.isPoints) points++;
    if (o.isLine) lines++;
    if (o.isMesh) {
      meshes++; if (o.visible) visMeshes++;
      if (o.isInstancedMesh) inst++;
      if (o.isSkinnedMesh) skinned++;
      if (o.castShadow) casters++;
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      if (m && m.transparent) transparent++;
      const g = o.geometry; if (g) tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
    }
  });
  const t0 = performance.now(); scene.updateMatrixWorld(true); const mw = performance.now() - t0;
  const t1 = performance.now(); scene.updateMatrixWorld(); const mw2 = performance.now() - t1;
  const real = window.qa._realRender;
  const times = [];
  for (let i = 0; i < 3; i++) { const a = performance.now(); real(0.016); times.push(performance.now() - a); }
  return { objs, meshes, visMeshes, inst, skinned, staticM, casters, lights, points, lines, transparent, sceneTris: Math.round(tris), matrixFullMs: +mw.toFixed(2), matrixFlagMs: +mw2.toFixed(2), renderMs: times.map((x) => +x.toFixed(1)), calls: r.info.render.calls, drawTris: r.info.render.triangles, geometries: r.info.memory.geometries, textures: r.info.memory.textures, programs: r.info.programs?.length };
}

/** Percentile/summary table from the recorded frames. */
export function summarise(opts = {}) {
  const P = window.__probe, skip = opts.skip ?? 0, phase = opts.phase;
  const fs = P.frames.slice(skip).filter((f) => !phase || f.phase === phase);
  const q = (arr, p) => { if (!arr.length) return 0; const s = arr.slice().sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
  const out = { n: fs.length, rows: {} };
  const keys = Object.keys(P.labels);
  for (const k of ['t', ...keys]) {
    const a = fs.map((f) => f[k] || 0);
    out.rows[k] = { mean: a.reduce((x, y) => x + y, 0) / Math.max(1, a.length), p50: q(a, 0.5), p95: q(a, 0.95), p99: q(a, 0.99), max: a.length ? a.reduce((x, y) => Math.max(x, y), 0) : 0 };
  }
  const rs = fs.filter((f) => f.render !== undefined);
  if (rs.length) {
    for (const k of ['render', 'calls', 'tris']) { const a = rs.map((f) => f[k] || 0); out.rows[k] = { mean: a.reduce((x, y) => x + y, 0) / a.length, p50: q(a, 0.5), p95: q(a, 0.95), p99: q(a, 0.99), max: a.reduce((x, y) => Math.max(x, y), 0) }; }
    const a = rs.map((f) => f.t + f.render); out.rows.total = { mean: a.reduce((x, y) => x + y, 0) / a.length, p50: q(a, 0.5), p95: q(a, 0.95), p99: q(a, 0.99), max: a.reduce((x, y) => Math.max(x, y), 0) };
    out.over50r = a.filter((x) => x > 50).length; out.over100r = a.filter((x) => x > 100).length;
  }
  const t = fs.map((f) => f.t);
  out.over33 = t.filter((x) => x > 33).length; out.over50 = t.filter((x) => x > 50).length; out.over100 = t.filter((x) => x > 100).length;
  const alloc = fs.map((f) => Math.max(0, f.alloc));
  out.allocKBperFrame = alloc.reduce((x, y) => x + y, 0) / Math.max(1, alloc.length) / 1024;
  let gc = 0; for (const f of fs) if (f.alloc < -200 * 1024) gc++;   // the heap shrank during the frame: a GC ran
  out.gcEvents = gc;
  out.heapMB = fs.length ? fs[fs.length - 1].heap / 1048576 : 0;
  out.worst = fs.map((f, i) => ({ i, f })).sort((a, b) => b.f.t - a.f.t).slice(0, 8).map(({ i, f }) => {
    const top = keys.filter((k) => !k.startsWith('phys.')).sort((a, b) => f[b] - f[a])[0];
    return { frame: i + skip, ms: +f.t.toFixed(1), phase: f.phase, top, topMs: +(f[top] || 0).toFixed(1) };
  });
  return out;
}

/** Scripted play: swing through the city, fight 10 goons, then walk through traffic. cfg = seconds (sim time) per phase. */
export function runRoute(cfg = {}) {
  const game = window.game, qa = window.qa, P = window.__probe;
  const swingS = cfg.swing ?? 20, fightS = cfg.fight ?? 20, trafficS = cfg.traffic ?? 20;
  qa.begin(cfg.hero || 'spiderman');
  const p = game.player;
  p.hp = p.maxHp = 1e9; p.focus = 100;
  const sg = game.world.id === 'singapore';
  qa.step(10);
  P.frames.length = 0; P.on = true;
  const frames = (s) => Math.round(s * 60);
  const every = cfg.renderEvery ?? 0;
  // real render sampled every `every` frames (0 = stubbed): its CPU time and draw calls are attached to the frame record
  const rend = (i) => {
    if (!every || i % every) return;
    const rec = P.frames[P.frames.length - 1]; if (!rec) return;
    const a = performance.now(); window.qa._realRender(1 / 60); rec.render = performance.now() - a;
    rec.calls = game.renderer.info.render.calls; rec.tris = game.renderer.info.render.triangles;
  };
  const start = p.pos.clone();
  // ---- phase 1: swing. Steer the camera along a loop of headings.
  P.phase = 'swing';
  qa.hold('KeyW'); qa.hold('ShiftLeft');
  const heads = sg ? [-Math.PI * 0.75, -Math.PI * 0.25, Math.PI * 0.25, Math.PI * 0.75] : [0, Math.PI / 2, Math.PI, -Math.PI / 2];
  let maxD = 0;
  qa.step(frames(swingS), (i) => {
    rend(i);
    game.cam.yaw = heads[Math.floor(i / 300) % heads.length] + Math.PI;
    if (i % 40 === 5) game.input.keys.add('Space'); else if (i % 40 === 9) game.input.keys.delete('Space');
    if (p.pos.y < -5) p.pos.y = 60;
    maxD = Math.max(maxD, Math.hypot(p.pos.x - start.x, p.pos.z - start.z));
  });
  qa.release();
  // ---- phase 2: fight with 10 goons on the ground
  P.phase = 'fight';
  p.vel.set(0, 0, 0);
  const gy = game.physics.heightAt(p.pos.x, p.pos.z, p.pos.y + 1);
  if (p.pos.y - gy > 1) p.pos.y = gy + 0.05;
  qa.step(30);
  game.enemies.running = true;
  game.enemies.debugSpawn('goon', 10, 7);
  qa.step(frames(fightS), (i) => {
    rend(i);
    p.hp = p.maxHp;
    if (i % 12 === 0) game.input.keys.add('KeyJ'); else if (i % 12 === 6) game.input.keys.delete('KeyJ');
    if (i % 30 === 0) { const e = game.enemies.nearest?.(p.pos, 30); if (e) p.yaw = Math.atan2(e.pos.x - p.pos.x, e.pos.z - p.pos.z); }
    if (i % 300 === 299 && game.enemies.aliveCount() < 6) game.enemies.debugSpawn('goon', 10 - game.enemies.aliveCount(), 7);
  });
  qa.release();
  // ---- phase 3: traffic. Stand on a road with cars all round and walk along it.
  P.phase = 'traffic';
  const spot = qa.roadSpot?.();
  if (spot) { p.pos.set(spot.x, game.physics.heightAt(spot.x, spot.z, 3) + 0.05, spot.z); p.vel.set(0, 0, 0); p.yaw = spot.yaw; game.cam.recenter(spot.yaw); }
  qa.step(10);
  qa.hold('KeyW'); qa.hold('AltLeft');
  qa.step(frames(trafficS), (i) => { rend(i); p.hp = p.maxHp; if (i % 240 === 0) game.cam.yaw += 0.8; });
  qa.release();
  P.on = false; P.phase = 'done';
  return { swingMaxDist: Math.round(maxD), aliveEnemies: game.enemies.aliveCount(), cars: game.vehicles.list.filter((v) => v.active).length, peds: game.peds.list.filter((v) => v.active).length };
}
