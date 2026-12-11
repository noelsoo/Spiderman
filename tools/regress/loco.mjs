// Locomotion probe + checks: hero-locomotion, swing-physics.
// The probe is frame-stepped at 60 Hz inside the real game (window.qa from tools/regress.mjs) and records, per frame:
// position, velocity, acceleration, facing vs velocity direction, ground contact, animation state + blend weight,
// ankle world positions from the rig, hips height. Scripted inputs live in `probeHero`.
//   npm run regress -- --only=hero-locomotion --map=nyc --report=/path/loco.json   (writes the full numbers)
import { writeFileSync } from 'node:fs';

const HEROES = ['spiderman', 'ironman', 'hulk', 'thor', 'wolverine', 'captain', 'hawkeye', 'scarlet', 'venom', 'carnage', 'antivenom', 'sentry'];

/** Page-side. Returns { hero, scenarios: {...}, flags: [...] }. Everything here is serialised into the page. */
export function probeHero({ hero, only, dump }) {
  const qa = window.qa, g = window.game;
  const out = { hero, s: {}, flags: [], raw: {} };
  const keep = (name) => { if (dump && dump.includes(name)) out.raw[name] = rec.filter((_, i) => i % 3 === 0).map((r) => [r.t, r.x, r.y, r.z, r.hs, r.vy, r.yaw, r.og ? 1 : 0, r.st, r.hipsOff, r.ly - r.y, r.ry - r.y].map((v) => typeof v === 'number' ? +v.toFixed(2) : v).join(' ')); };
  const want = (n) => !only || only.includes(n);
  const flag = (sc, msg) => out.flags.push(`${sc}: ${msg}`);
  const r2 = (v, d = 2) => +Number(v).toFixed(d);

  // ---------- arena: a flat open stretch, no traffic, no enemies
  qa.begin(hero);
  const p = g.player;
  p.maxHp = p.hp = 1e6; p.invuln = 1e9;
  g.enemies.update = () => {}; g.vehicles.update = () => {}; g.peds.update = () => {};
  g.enemies.running = false;
  const ph = g.physics;
  const free = (x, z, len, wid) => {
    for (const b of ph.query(x - wid, z - wid, x + wid, z + len + wid, [])) if (!b.data?.probe) return false;
    for (let dx = -wid * 2; dx <= wid * 2; dx += wid) for (let dz = -wid; dz <= len + wid; dz += 20) {
      const t = { pos: new p.pos.constructor(x + dx, 0, z + dz), vel: new p.pos.constructor() };
      const bx = t.pos.x, bz = t.pos.z; g.world.constrain(t); if (t.pos.x !== bx || t.pos.z !== bz || t.pos.y !== 0) return false;
    }
    return true;
  };
  let arena = null;
  for (let x = -600; x < 600 && !arena; x += 20) for (let z = -600; z < 600 && !arena; z += 25) if (free(x, z, 120, 14) && Math.abs(ph.heightAt(x, z, 3)) < 0.01) arena = { x, z };
  if (!arena) { out.flags.push('no free arena'); return out; }
  const start = () => { qa.release(); qa.mouse(0, false); p.vel.set(0, 0, 0); p.pos.set(arena.x, 0.05, arena.z); p.yaw = 0; p.onGround = true; game_reset(); qa.step(40); };
  const game_reset = () => { g.cam.recenter?.(0); p.hp = p.maxHp; p.invuln = 1e9; };
  const probeBoxes = [];
  const addBox = (x0, y0, z0, x1, y1, z1) => { const b = ph.addBox(new p.pos.constructor(x0, y0, z0), new p.pos.constructor(x1, y1, z1), { probe: true }); probeBoxes.push(b); return b; };

  // ---------- recorder
  const J = hero && p.model ? p.model : null;
  const wp = (o, out3) => { o.getWorldPosition(out3); return out3; };
  const V = p.pos.constructor;
  const tmpL = new V(), tmpR = new V(), tmpH = new V();
  let rec = [];
  const frame = () => {
    qa.step(1);
    const m = p.model;
    m.group.updateMatrixWorld(true);
    wp(m.footL, tmpL); wp(m.footR, tmpR);
    const hips = m.j ? wp(m.j[0], tmpH).y : p.pos.y;
    const hs = Math.hypot(p.vel.x, p.vel.z);
    const vAng = hs > 0.3 ? Math.atan2(p.vel.x, p.vel.z) : null;
    let dAng = vAng === null ? 0 : vAng - p.yaw; dAng = Math.atan2(Math.sin(dAng), Math.cos(dAng));
    const rots = m.j ? m.j.map((j) => [j.rotation.x, j.rotation.y, j.rotation.z]) : null;
    rec.push({ t: rec.length / 60, x: p.pos.x, y: p.pos.y, z: p.pos.z, vx: p.vel.x, vy: p.vel.y, vz: p.vel.z, hs, yaw: p.yaw, dAng, og: p.onGround, ow: p.onWall,
      st: p.anim.state, mst: m.state, bw: m.blendDur ? Math.min(1, m.blendT / m.blendDur) : 1, hips, hipsOff: hips - p.pos.y,
      lx: tmpL.x, ly: tmpL.y, lz: tmpL.z, rx: tmpR.x, ry: tmpR.y, rz: tmpR.z, mgy: m.group.position.y, rots, fly: !!p.flying });
  };
  const run = (s, each) => { const n = Math.round(s * 60); for (let i = 0; i < n; i++) { if (each) each(i, rec.length / 60); frame(); } };
  const begin = () => { rec = []; };
  const footH = (p.model.dims?.footH ?? 0.09);

  // ---------- analysis helpers
  const speedOf = (r) => r.hs;
  const accOf = (a, i, k = 1) => (i + k < a.length && i - k >= 0) ? Math.hypot(a[i + k].vx - a[i - k].vx, a[i + k].vz - a[i - k].vz) / ((2 * k) / 60) : 0;
  const maxFrameDv = (a) => { let m = 0, at = 0; for (let i = 1; i < a.length; i++) { const d = Math.hypot(a[i].vx - a[i - 1].vx, a[i].vz - a[i - 1].vz) * 60; if (d > m) { m = d; at = a[i].t; } } return { a: r2(m, 1), t: r2(at) }; };
  /** planted-foot slide: contiguous frames with the ankle at foot height on the ground; reports the max horizontal drift per contact */
  const slide = (a) => {
    let worst = 0, steady = 0, n5 = 0, contacts = 0, worstT = 0; const det = [];
    for (const side of ['l', 'r']) {
      let i = 0;
      while (i < a.length) {
        const pl = (r) => r.og && (r[side + 'y'] - r.y) < footH + 0.03;
        if (!pl(a[i])) { i++; continue; }
        let j = i; while (j + 1 < a.length && pl(a[j + 1])) j++;
        if (j - i >= 5) {
          contacts++; let m = 0;
          for (let k = i; k <= j; k++) m = Math.max(m, Math.hypot(a[k][side + 'x'] - a[i][side + 'x'], a[k][side + 'z'] - a[i][side + 'z']));
          if (m > worst) { worst = m; worstT = a[i].t; } if (Math.abs(a[j].hs - a[i].hs) < 0.06 * Math.max(a[i].hs, 1) && a[i].hs > 1.5 && j - i < 40) steady = Math.max(steady, m); if (m > 0.05) { n5++; det.push(`${side}@${r2(a[i].t)}s ${r2(m, 2)}m v${r2(a[i].hs, 1)}->${r2(a[j].hs, 1)} n${j - i + 1}`); }
        }
        i = j + 1;
      }
    }
    return { worst: r2(worst, 3), steady: r2(steady, 3), over5: n5, contacts, at: r2(worstT), det: det.slice(0, 8) };
  };
  const popCount = (a) => {
    let n = 0, worst = 0, at = 0;
    for (let i = 1; i < a.length; i++) {
      if (!a[i].rots || !a[i - 1].rots) continue;
      let m = 0; for (let j = 0; j < a[i].rots.length; j++) for (let k = 0; k < 3; k++) m = Math.max(m, Math.abs(a[i].rots[j][k] - a[i - 1].rots[j][k]));
      if (m > 0.35) n++; if (m > worst) { worst = m; at = a[i].t; }
    }
    return { n, worst: r2(worst), at: r2(at) };
  };
  const hipsPop = (a) => { let w = 0, at = 0; for (let i = 1; i < a.length; i++) { const d = Math.abs((a[i].hips - a[i].y) - (a[i - 1].hips - a[i - 1].y)); if (d > w) { w = d; at = a[i].t; } } return { w: r2(w, 3), t: r2(at) }; };
  const groundErr = (a) => { // feet below ground, or standing with both ankles high
    let sink = 0, float = 0;
    for (const r of a) { if (!r.og) continue; sink = Math.max(sink, r.y - Math.min(r.ly, r.ry) + footH * 0.6 * 0); const low = Math.min(r.ly, r.ry) - r.y; float = Math.max(float, low - footH); if (low < footH - 0.06) sink = Math.max(sink, footH - low); }
    return { sink: r2(sink, 3), float: r2(float, 3) };
  };
  const states = (a) => { const o = []; for (const r of a) if (!o.length || o[o.length - 1][0] !== r.st) o.push([r.st, r2(r.t)]); return o.slice(0, 14); };

  // =========================================================== scenarios
  const sprintKey = 'AltLeft';
  // 1. start / stop run
  if (want('run')) {
    start(); begin(); run(0.4); qa.hold('KeyW', sprintKey); run(2.4); const top = Math.max(...rec.slice(-30).map((r) => r.hs)); qa.release('KeyW', sprintKey); const t0 = rec.length; run(2.0);
    const a = rec;
    const upIdx = a.findIndex((r) => r.t >= 0.4 && r.hs > 0.05);
    const t10 = a.find((r) => r.t >= 0.4 && r.hs >= top * 0.1)?.t - 0.4;
    const t90 = a.find((r) => r.t >= 0.4 && r.hs >= top * 0.9)?.t - 0.4;
    const f3 = a[24 + 3]?.hs ?? 0;                 // speed 3 frames after the press
    const stopI = a.findIndex((r, i) => i >= t0 && r.hs < 0.25);
    const stopT = stopI >= 0 ? a[stopI].t - a[t0].t : 9;
    const stopD = stopI >= 0 ? Math.hypot(a[stopI].x - a[t0].x, a[stopI].z - a[t0].z) : 99;
    let peakA = 0; for (let i = 3; i < a.length - 3; i++) peakA = Math.max(peakA, accOf(a, i, 3));
    const dv = maxFrameDv(a);
    keep('run');
    out.s.run = { top: r2(top, 1), t10: r2(t10), t90: r2(t90), v3f: r2(f3, 1), stopT: r2(stopT), stopD: r2(stopD), peakAcc: r2(peakA, 1), maxFrameDv: dv, slide: slide(a), pop: popCount(a), hipsPop: hipsPop(a), ground: groundErr(a), states: states(a) };
    if (f3 > top * 0.5) flag('run', `instant start: ${r2(f3, 1)} of ${r2(top, 1)} m/s after 50 ms`);
    if (stopD < 0.6 && top > 6) flag('run', `instant stop: ${r2(stopD)} m from ${r2(top, 1)} m/s`);
    if (dv.a > 120) flag('run', `single-frame accel ${dv.a} m/s2`);
  }
  // 2. 180 degree turn at full speed
  if (want('turn')) {
    start(); begin(); qa.hold('KeyW', sprintKey); run(2.2); const top = rec[rec.length - 1].hs; const t0 = rec.length / 60;
    qa.release('KeyW'); qa.hold('KeyS'); run(1.6);
    const a = rec.slice(Math.round(t0 * 60));
    const minSp = Math.min(...a.map((r) => r.hs));
    const ref = Math.atan2(a[0].vx, a[0].vz);
    // when does the velocity heading pass 90 deg from the original (reversal), when does facing
    const velFlip = a.find((r) => r.hs > 0.5 && Math.abs(Math.atan2(Math.sin(Math.atan2(r.vx, r.vz) - ref), Math.cos(Math.atan2(r.vx, r.vz) - ref))) > Math.PI * 0.75);
    const faceFlip = a.find((r) => Math.abs(Math.atan2(Math.sin(r.yaw - ref), Math.cos(r.yaw - ref))) > Math.PI * 0.75);
    let yr = 0; for (let i = 1; i < a.length; i++) { let d = a[i].yaw - a[i - 1].yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); yr = Math.max(yr, Math.abs(d) * 60); }
    let skate = 0; for (const r of a) if (r.hs > 3 && Math.abs(r.dAng) > 0.7) skate += 1 / 60;
    let faceJump = 0; for (let i = 1; i < a.length; i++) { let d = a[i].yaw - a[i - 1].yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); faceJump = Math.max(faceJump, Math.abs(d)); }
    keep('turn');
    out.s.turn = { top: r2(top, 1), minSpeed: r2(minSp, 1), minRatio: r2(minSp / top), tVelFlip: velFlip ? r2(velFlip.t - a[0].t) : null, tFaceFlip: faceFlip ? r2(faceFlip.t - a[0].t) : null, maxYawRate: r2(yr, 1), maxYawStepDeg: r2(faceJump * 57.3, 1), skateS: r2(skate), slide: slide(a), pop: popCount(a), states: states(a) };
    if (faceFlip && faceFlip.t - a[0].t < 0.12 && top > 8) flag('turn', `facing flips 135deg in ${r2(faceFlip.t - a[0].t)} s at ${r2(top, 1)} m/s (no pivot)`);
    if (minSp > top * 0.55) flag('turn', `180 at speed keeps ${r2(minSp / top * 100, 0)}% speed (no deceleration)`);
    if (skate > 0.35) flag('turn', `ice-skating: velocity 40deg+ off facing for ${r2(skate)} s`);
  }
  // 3. strafe / circle: W then D then W; facing vs velocity
  if (want('strafe')) {
    start(); begin(); qa.hold('KeyW', sprintKey); run(1.5); qa.release('KeyW'); qa.hold('KeyD', sprintKey); run(1.5); qa.release('KeyD'); qa.hold('KeyW', 'KeyA', sprintKey); run(1.2);
    const a = rec;
    let off = 0, worst = 0; for (const r of a) if (r.hs > 3) { if (Math.abs(r.dAng) > 0.5) off += 1 / 60; worst = Math.max(worst, Math.abs(r.dAng)); }
    out.s.strafe = { offFacingS: r2(off), worstDeg: r2(worst * 57.3, 0), slide: slide(a), pop: popCount(a), dv: maxFrameDv(a) };
  }
  // 4. jumps
  const jumpTest = (name, runFirst) => {
    start(); begin();
    if (runFirst) { qa.hold('KeyW', sprintKey); run(1.6); }
    const vTake = Math.hypot(p.vel.x, p.vel.z);
    const i0 = rec.length;
    qa.hold('Space'); run(0.05); qa.release('Space');
    run(2.4);
    const a = rec.slice(i0);
    const up = a.findIndex((r) => r.vy > 1);
    const apexI = a.reduce((bi, r, i) => (r.y > a[bi].y ? i : bi), 0);
    const landI = a.findIndex((r, i) => i > apexI && r.og);
    const y0 = a[Math.max(0, up - 1)]?.y ?? a[0].y;
    const H = a[apexI].y - y0;
    const vy0 = Math.max(...a.map((r) => r.vy));
    const tUp = (apexI - up) / 60, tDown = landI > 0 ? (landI - apexI) / 60 : 9;
    // measured acceleration while rising (vy>2) and falling (vy<-2) separately
    const slope = (sel) => { const s = []; for (let i = 1; i < a.length; i++) if (!a[i].og && sel(a[i]) && sel(a[i - 1])) s.push((a[i - 1].vy - a[i].vy) * 60); return s.length ? s.reduce((x, y) => x + y, 0) / s.length : 0; };
    const gUp = slope((r) => r.vy > 2), gDn = slope((r) => r.vy < -2);
    let hang = 0; for (const r of a) if (!r.og && Math.abs(r.vy) < 1.2) hang += 1 / 60;
    const vApex = Math.hypot(a[apexI].vx, a[apexI].vz);
    const vLand = landI > 0 ? Math.hypot(a[landI].vx, a[landI].vz) : 0;
    const latency = up; // frames from press to rising
    keep(name);
    out.s[name] = { vy0: r2(vy0, 1), height: r2(H), tUp: r2(tUp), tDown: r2(tDown), gUp: r2(gUp, 1), gDown: r2(gDn, 1), hangS: r2(hang), vTake: r2(vTake, 1), vApex: r2(vApex, 1), vLand: r2(vLand, 1), latencyFr: latency, landSt: a[Math.max(0, landI)]?.st, slide: slide(a), pop: popCount(a), states: states(a) };
    if (runFirst && vTake > 5 && vApex < vTake * 0.7) flag(name, `momentum lost in jump: ${r2(vTake, 1)} -> ${r2(vApex, 1)} m/s at apex`);
    if (H < 0.4) flag(name, `jump height only ${r2(H)} m`);
    if (latency > 6) flag(name, `jump latency ${latency} frames`);
  };
  if (want('jump')) { jumpTest('jumpStand', false); jumpTest('jumpRun', true); }
  // 5. falls
  if (want('fall')) {
    for (const h of [3, 10, 40]) {
      start(); begin(); p.pos.set(arena.x, h, arena.z); p.vel.set(0, 0, 0); p.onGround = false; run(0.05);
      const i0 = 0; run(5.0);
      const a = rec; const landI = a.findIndex((r) => r.og);
      const vImp = landI > 0 ? -Math.min(...a.slice(0, landI + 1).map((r) => r.vy)) : 0;
      const tFall = landI / 60;
      const hp0 = p.maxHp, dmg = hp0 - p.hp;
      const post = a.slice(landI, landI + 60);
      const minHips = Math.min(...post.map((r) => r.hipsOff)), maxHips = Math.max(...post.map((r) => r.hipsOff));
      const stateAfter = a.slice(landI, landI + 12).map((r) => r.st);
      keep('fall' + h);
      out.s['fall' + h] = { tFall: r2(tFall), gEff: r2(2 * h / (tFall * tFall), 1), vImpact: r2(vImp, 1), vTerm: r2(Math.max(...a.map((r) => -r.vy)), 1), hipsDip: r2(maxHips - minHips, 3), stateAfter: [...new Set(stateAfter)], pop: popCount(a), slide: slide(a.slice(landI)), ground: groundErr(a.slice(landI)), states: states(a) };
    }
  }
  // 6. kerb and stairs
  if (want('step')) {
    for (const [name, rise, n] of [['kerb', 0.15, 1], ['stairs', 0.18, 6]]) {
      start(); begin();
      const z0 = arena.z + 14;
      for (let i = 0; i < n; i++) addBox(arena.x - 5, 0, z0 + i * 0.3, arena.x + 5, rise * (i + 1), z0 + (i + 1) * 0.3 + (i === n - 1 ? 60 : 0));
      qa.hold('KeyW', sprintKey); run(3.2); qa.release('KeyW'); run(0.8);
      const a = rec; let minTop = 9, vApproach = 0;
      for (const r of a) if (r.z > z0 - 4 && r.z < z0 - 1) vApproach = Math.max(vApproach, r.hs);
      const seg = a.filter((r) => r.z > z0 - 1.2 && r.z < z0 + n * 0.3 + 2);
      minTop = seg.length ? Math.min(...seg.map((r) => r.hs)) : 0;
      const reached = a[a.length - 1].z > z0 + n * 0.3 - 0.2 && a[a.length - 1].y > rise * n - 0.05;
      let yStep = 0; for (let i = 1; i < a.length; i++) yStep = Math.max(yStep, Math.abs(a[i].y - a[i - 1].y));
      let yRender = 0; for (let i = 1; i < a.length; i++) yRender = Math.max(yRender, Math.abs(a[i].mgy - a[i - 1].mgy));
      keep(name);
      out.s[name] = { vApproach: r2(vApproach, 1), minSpeedOver: r2(minTop, 1), reached, maxYStep: r2(yStep, 3), maxRenderYStep: r2(yRender, 3), slide: slide(a), ground: groundErr(a), finalY: r2(a[a.length - 1].y, 2) };
      if (!reached) flag(name, `blocked by ${rise * n} m ${name} (stopped at z ${r2(a[a.length - 1].z - z0)} y ${r2(a[a.length - 1].y)})`);
      else if (minTop < vApproach * 0.6) flag(name, `speed drops to ${r2(minTop, 1)} of ${r2(vApproach, 1)} m/s`);
      if (yRender > 0.12) flag(name, `render root pops ${r2(yRender, 3)} m in one frame`);
      for (const b of probeBoxes.splice(0)) { ph.boxes.splice(ph.boxes.indexOf(b), 1); for (const l of ph.grid.values()) { const k = l.indexOf(b); if (k >= 0) l.splice(k, 1); } }
    }
  }
  // 7. wall run-in (90 and 45 deg) + idle at wall
  if (want('wall')) {
    for (const [name, ang] of [['wall90', 0], ['wall45', 0.785]]) {
      start(); begin();
      const z0 = arena.z + 16;
      addBox(arena.x - 60, 0, z0, arena.x + 60, 20, z0 + 2);
      p.yaw = 0; g.cam.recenter?.(0);
      qa.hold('KeyW', sprintKey); if (ang) qa.hold('KeyD');
      run(3.0); qa.release('KeyW', 'KeyD', sprintKey); run(0.5);
      const a = rec; const tail = a.slice(-30);
      let flips = 0; for (let i = 2; i < a.length; i++) if (a[i].ow && Math.sign(a[i].vx) !== Math.sign(a[i - 1].vx) && Math.abs(a[i].vx) > 0.5) flips++;
      const alongSpeed = (() => { const seg = a.filter((r) => r.z > z0 - 1.0 && r.t < 2.9); return seg.length ? Math.max(...seg.map((r) => Math.abs(r.vx))) : 0; })();
      let jit = 0; for (let i = 1; i < tail.length; i++) jit = Math.max(jit, Math.hypot(tail[i].x - tail[i - 1].x, tail[i].z - tail[i - 1].z));
      keep(name);
      out.s[name] = { alongSpeed: r2(alongSpeed, 1), vFlips: flips, endJitter: r2(jit, 4), slide: slide(a), pop: popCount(a), endState: tail[tail.length - 1].st };
      if (ang && alongSpeed < 3) flag(name, `no wall sliding: along-wall speed ${r2(alongSpeed, 1)}`);
      for (const b of probeBoxes.splice(0)) { ph.boxes.splice(ph.boxes.indexOf(b), 1); for (const l of ph.grid.values()) { const k = l.indexOf(b); if (k >= 0) l.splice(k, 1); } }
    }
  }
  // 8. idle jitter
  if (want('idle')) {
    start(); begin(); run(4);
    const a = rec.slice(60);
    const sd = (f) => { const m = a.reduce((s, r) => s + f(r), 0) / a.length; return Math.sqrt(a.reduce((s, r) => s + (f(r) - m) ** 2, 0) / a.length); };
    let fm = 0; for (let i = 1; i < a.length; i++) fm = Math.max(fm, Math.hypot(a[i].lx - a[i - 1].lx, a[i].lz - a[i - 1].lz), Math.hypot(a[i].rx - a[i - 1].rx, a[i].rz - a[i - 1].rz));
    out.s.idle = { posSd: r2(Math.hypot(sd((r) => r.x), sd((r) => r.z), sd((r) => r.y)), 5), hipsSd: r2(sd((r) => r.hips), 4), maxFootStep: r2(fm, 4), maxV: r2(Math.max(...a.map((r) => r.hs)), 3), ground: groundErr(a), pop: popCount(a), states: states(a) };
    if (out.s.idle.maxV > 0.05) flag('idle', `drifts at rest, v ${out.s.idle.maxV}`);
    if (out.s.idle.maxFootStep > 0.02) flag('idle', `feet move ${r2(out.s.idle.maxFootStep, 3)} m in one frame at rest`);
  }
  // 9. attack while moving
  if (want('attack')) {
    start(); begin(); qa.hold('KeyW', sprintKey); run(1.5);
    const t0 = rec.length;
    for (let i = 0; i < 2; i++) { qa.press('KeyJ', 2); run(0.35); }
    qa.release();
    const a = rec.slice(t0);
    const hsMid = a.slice(10, 40).map((r) => r.hs);
    keep('attack');
    out.s.attack = { speedDuring: r2(Math.min(...hsMid), 1), slide: slide(a), pop: popCount(a), states: states(a) };
    if (out.s.attack.slide.worst > 0.12) flag('attack', `feet slide ${out.s.attack.slide.worst} m while attacking on the move`);
  }
  // 10. dodge on the move
  if (want('dodge')) {
    start(); begin(); qa.hold('KeyW', sprintKey); run(1.2); const t0 = rec.length; qa.press('KeyC', 2); run(1.0); qa.release();
    const a = rec.slice(t0);
    keep('dodge');
    out.s.dodge = { vBefore: r2(rec[t0 - 1].hs, 1), vPeak: r2(Math.max(...a.map((r) => r.hs)), 1), dv: maxFrameDv(a), pop: popCount(a), hipsPop: hipsPop(a), states: states(a) };
  }
  start();
  return out;
}

/** Page-side swing probe: Spider-Man swings off a probe tower; records speed, rope length error, energy and per-frame speed jumps. */
export function probeSwing() {
  const qa = window.qa, g = window.game;
  qa.begin('spiderman');
  const p = g.player, ph = g.physics, V = p.pos.constructor;
  p.maxHp = p.hp = 1e6; p.invuln = 1e9;
  g.enemies.update = () => {}; g.vehicles.update = () => {}; g.peds.update = () => {}; g.enemies.running = false;
  const free = (x, z) => { for (const b of ph.query(x - 14, z - 14, x + 14, z + 134, [])) return false; const t = { pos: new V(x, 0, z), vel: new V() }; g.world.constrain(t); return t.pos.x === x && t.pos.z === z; };
  let a = null;
  for (let x = -600; x < 600 && !a; x += 20) for (let z = -600; z < 600 && !a; z += 25) if (free(x, z)) a = { x, z };
  if (!a) return { skip: 'no arena' };
  const boxes = [];
  for (let i = 0; i < 4; i++) boxes.push(ph.addBox(new V(a.x - 6, 0, a.z + 30 + i * 25), new V(a.x + 6, 70, a.z + 42 + i * 25), { probe: true, type: 'building' }));
  p.pos.set(a.x, 50.05, a.z + 20); p.vel.set(0, 0, 6); p.yaw = 0; p.onGround = false; g.cam.recenter?.(0);
  qa.step(5);
  const rec = [];
  qa.hold('ShiftLeft', 'KeyW');
  let prev = null, anchorChanges = 0, lastAnchor = null;
  for (let i = 0; i < 480; i++) {
    qa.step(1);
    const c = p.center, an = p.anchor, sw = p.state === 'swing';
    if (sw && lastAnchor && an.distanceTo(lastAnchor) > 0.5) anchorChanges++;
    lastAnchor = sw ? an.clone() : null;
    const sp = p.vel.length();
    rec.push({ ow: p.onWall || p.onGround || (prev && prev.ow2), ow2: p.onWall || p.onGround, sw, sp, y: p.pos.y, d: sw ? c.distanceTo(an) : 0, L: p.ropeLen, jump: prev ? Math.abs(sp - prev.sp) * 60 : 0, ch: prev && sw && prev.sw && anchorChanges !== prev.ac, ac: anchorChanges, st: p.state });
    prev = rec[rec.length - 1];
  }
  qa.release();
  for (const b of boxes) { ph.boxes.splice(ph.boxes.indexOf(b), 1); for (const l of ph.grid.values()) { const k = l.indexOf(b); if (k >= 0) l.splice(k, 1); } }
  const sw = rec.filter((r) => r.sw);
  const maxSp = Math.max(...rec.map((r) => r.sp));
  const ropeErr = Math.max(0, ...sw.map((r) => r.d - r.L));
  let spike = 0, spikeAnchor = 0; let worst = null; rec.forEach((r, i) => { if (r.sw && !r.ow && r.jump > spike) { spike = r.jump; worst = `f${i} ${rec[i - 1]?.sp.toFixed(1)}->${r.sp.toFixed(1)} sw${rec[i - 1]?.sw} L${r.L.toFixed(1)} d${r.d.toFixed(1)}`; } });
  for (const r of rec) {  if (r.ch) spikeAnchor = Math.max(spikeAnchor, r.jump); }
  // energy per unit mass: 0.5 v^2 + g y while attached
  const E = sw.map((r) => 0.5 * r.sp * r.sp + 26 * r.y);
  return { swingFrames: sw.length, maxSp: +maxSp.toFixed(1), ropeErr: +ropeErr.toFixed(2), maxSpeedJump: +spike.toFixed(0), worst, anchorChanges, spikeAtAnchorChange: +spikeAnchor.toFixed(0), E0: +(E[0] || 0).toFixed(0), Emax: +Math.max(...E, 0).toFixed(0), states: [...new Set(rec.map((r) => r.st))] };
}

export const loco = [
  {
    name: 'swing-physics',
    fresh: true,
    async run(c) {
      const r = await c.ev(probeSwing);
      if (r.skip) return r.skip;
      c.log(JSON.stringify(r));
      c.assert(r.swingFrames > 60, `barely swung (${r.swingFrames} frames)`);
      c.assert(r.ropeErr < 1.5, `rope stretches ${r.ropeErr} m`);
      c.assert(r.maxSp <= 62, `speed ${r.maxSp} above the swing cap`);
      c.assert(r.maxSpeedJump <= 400, `speed spike ${r.maxSpeedJump} m/s2 in one frame`);
      c.assert(r.spikeAtAnchorChange <= 600, `speed spike ${r.spikeAtAnchorChange} m/s2 at an anchor change`);
      c.assert(r.Emax - r.E0 < 2200, `energy grows ${r.Emax - r.E0} (unbounded pump)`);
      return `max ${r.maxSp} m/s, spike ${r.maxSpeedJump}, rope err ${r.ropeErr}`;
    },
  },
  {
    name: 'hero-locomotion',
    fresh: true,
    async run(c) {
      const rep = {};
      const problems = [];
      for (const hero of (c.args.heroes ? String(c.args.heroes).split('+') : HEROES)) {
        const r = await c.ev(probeHero, { hero, only: c.args.scenario ? String(c.args.scenario).split('+') : null, dump: c.args.dump ? String(c.args.dump).split('+') : null });
        if (r.raw && Object.keys(r.raw).length) for (const k in r.raw) { console.log(`--- ${hero} ${k}`); console.log(r.raw[k].join('\n')); }
        rep[hero] = r;
        const s = r.s;
        // hard requirements (the regress gate). Everything else is in the report as flags.
        const need = (cond, msg) => { if (!cond) problems.push(`${hero}: ${msg}`); };
        if (s.run) {
          need(s.run.t90 >= 0.12 && s.run.t90 <= 1.4, `accel time to 90% ${s.run.t90}s`);
          need(s.run.stopT >= 0.1 && s.run.stopT <= 1.6, `stop time ${s.run.stopT}s`);
          need(s.run.stopD >= 0.5, `stop distance ${s.run.stopD} m`);
          need(s.run.maxFrameDv.a <= 150, `single-frame accel ${s.run.maxFrameDv.a}`);
          need(s.run.slide.steady <= 0.05, `foot slide ${s.run.slide.steady} m at steady speed`);
        }
        if (s.turn) {
          need(s.turn.minRatio <= 0.6, `180 turn keeps ${s.turn.minRatio} of top speed`);
          need(s.turn.tFaceFlip === null || s.turn.tFaceFlip >= 0.12, `instant facing flip ${s.turn.tFaceFlip}s`);
        }
        if (s.jumpStand && s.jumpRun) {
          need(s.jumpRun.vApex >= s.jumpRun.vTake * 0.7, `jump loses momentum ${s.jumpRun.vTake}->${s.jumpRun.vApex}`);
          need(s.jumpStand.gDown >= s.jumpStand.gUp * 0.95, `fall gravity ${s.jumpStand.gDown} below rise gravity ${s.jumpStand.gUp}`);
        }
        if (s.fall3 && s.fall40) {
          need(s.fall40.vImpact >= s.fall3.vImpact, 'impact speed not monotonic');
          need(s.fall40.stateAfter.includes('land') || s.fall40.stateAfter.length > 1, `no landing reaction after 40 m (${s.fall40.stateAfter})`);
        }
        if (s.kerb) need(s.kerb.reached, 'cannot climb a 15 cm kerb');
        if (s.idle) need(s.idle.maxV <= 0.05 && s.idle.maxFootStep <= 0.02, `idle jitter v ${s.idle.maxV} foot ${s.idle.maxFootStep}`);
        if (s.attack) need(s.attack.slide.steady <= 0.12, `foot slide ${s.attack.slide.steady} while attacking on the move`);
      }
      if (c.args.report) writeFileSync(String(c.args.report), JSON.stringify(rep, null, 1));
      const nflags = Object.values(rep).reduce((n, r) => n + r.flags.length, 0);
      for (const h of Object.keys(rep)) for (const f of rep[h].flags) c.log(`${h} ${f}`);
      c.assert(!problems.length, `${problems.length} problems: ` + problems.slice(0, 12).join(' | '));
      return `${nflags} soft flags`;
    },
  },
];
