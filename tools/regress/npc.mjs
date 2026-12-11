// NPC realism checks: pedestrian locomotion, enemy physics, vehicle dynamics. Each check measures and asserts real-world ranges.
// Set NPC_VERBOSE=1 to print every measured number.
const V = !!process.env.NPC_VERBOSE;

export const npc = [
  {
    name: 'ped-locomotion',
    async run(c) {
      const r = await c.ev(() => {
        const qa = window.qa, g = window.game, peds = g.peds;
        qa.begin('spiderman');
        g.vehicles.update = () => {};            // no traffic while measuring
        g.enemies.update = () => {};
        const tmp = g.player.pos.clone();
        const stats = (a) => { a = a.slice().sort((x, y) => x - y); const n = a.length; return n ? { n, min: a[0], med: a[n >> 1], p95: a[Math.min(n - 1, (n * 0.95) | 0)], max: a[n - 1], mean: a.reduce((x, y) => x + y, 0) / n } : { n: 0, min: 0, med: 0, p95: 0, max: 0, mean: 0 }; };
        const out = { walk: {}, flee: {}, knock: {}, car: {} };

        // ---------------- A. walking: speed, cadence, foot sliding, accel, turn rate, overlap
        const sw = peds.sidewalkPoint();
        if (sw) qa.put(sw.x, sw.z, 0);
        qa.step(5); peds.gather(30, 10);
        const rec = new Map();
        let minD = 9, overlapFrames = 0, pairFrames = 0, inside = 0, maxAcc = 0, maxYawRate = 0;
        for (let f = 0; f < 60 * 60; f++) {
          qa.step(1);
          const act = peds.list.filter((p) => p.active && !p.cop && !p.dead && !p.hidden);
          for (const p of act) {
            if (p.state !== 'walk' && p.state !== 'idle') { rec.delete(p); continue; }
            let r = rec.get(p);
            if (r && r.gen !== p.gen) { rec.delete(p); r = null; }
            if (!r) { r = { fr: [], ps: p.speed, py: p.yaw, gen: p.gen, k: p.k, st: p.model.prof.stride, cad: p.model.prof.cadence, id: p.idx }; rec.set(p, r); }
            p.root.updateMatrixWorld(true);
            const fo = [];
            for (const j of [15, 16]) { p.model.j[j].getWorldPosition(tmp); fo.push(tmp.x, tmp.y, tmp.z); }
            const gapOk = r.lf === f - 1; r.lf = f;
            const acc = gapOk ? Math.abs(p.speed - r.ps) * 60 : 0, yr = !gapOk ? 0 : Math.abs(Math.atan2(Math.sin(p.yaw - r.py), Math.cos(p.yaw - r.py))) * 60;
            if (f > 10) { maxAcc = Math.max(maxAcc, acc); maxYawRate = Math.max(maxYawRate, yr); if (yr > 20 && !out.yawEvt) out.yawEvt = { f, i: p.idx, st: p.state, ph: p.phase, sp: p.speed, wait: p.waiting, plan: p.plan && p.plan.t, prev: r.fr.length ? r.fr[r.fr.length - 1].st : null, gen: p.gen }; }
            r.ps = p.speed; r.py = p.yaw;
            r.fr.push({ f, sp: p.speed, yaw: p.yaw, st: p.state, acc, yr, fo });
            if (g.physics.inside(p.center)) inside++;
          }
          for (let i = 0; i < act.length; i++) for (let j = i + 1; j < act.length; j++) {
            const d = Math.hypot(act[i].pos.x - act[j].pos.x, act[i].pos.z - act[j].pos.z);
            pairFrames++; if (d < minD) minD = d; if (d < 0.45) overlapFrames++;
          }
        }
        const speeds = [], sps = [], lens = [], slides = [], jogSlides = [];
        for (const [, r] of rec) {
          let seg = [];
          const ok = (q) => q.st === 'walk' && q.sp > 0.5 && q.acc < 0.5 && q.yr < 0.15;
          const flush = () => {
            if (seg.length >= 120) {
              const T = (seg.length - 1) / 60, v = seg.reduce((a, q) => a + q.sp, 0) / seg.length;
              const ymin = [1e9, 1e9]; for (const q of seg) for (let k = 0; k < 2; k++) ymin[k] = Math.min(ymin[k], q.fo[k * 3 + 1]);
              let steps = 0;
              for (let k = 0; k < 2; k++) {
                let st = null, last = null;
                for (let i = 0; i <= seg.length; i++) {
                  const q = seg[i], pl = q && q.fo[k * 3 + 1] < ymin[k] + 0.006;
                  if (pl) { if (!st) { st = q; steps++; } last = q; }
                  else if (st) { if (last.f - st.f >= 4) { const sl = Math.hypot(last.fo[k * 3] - st.fo[k * 3], last.fo[k * 3 + 2] - st.fo[k * 3 + 2]); (v < 1.8 ? slides : jogSlides).push(sl); } st = null; }
                }
              }
              speeds.push(v); sps.push(steps / T); lens.push(v / (steps / T)); const sl0 = slides.length; void sl0; r.dbg = (r.dbg || []); r.dbg.push([+v.toFixed(2), +(steps / T).toFixed(2), +r.k.toFixed(3), +r.st.toFixed(2), +r.cad.toFixed(2), 0]);
            }
            seg = [];
          };
          for (const q of r.fr) {
            const prev = seg[seg.length - 1];
            if (ok(q) && (!prev || q.f === prev.f + 1)) seg.push(q); else { flush(); if (ok(q)) seg.push(q); }
          }
          flush();
        }
        out.yawEvt = out.yawEvt;
        out.dbg = [...rec.values()].flatMap((r) => r.dbg || []);
        out.walk = { speed: stats(speeds), stepsPerSec: stats(sps), stepLen: stats(lens), slide: stats(slides), jogSlide: stats(jogSlides), maxAcc, maxYawRate, minD, overlapFrames, pairFrames, inside, segs: speeds.length };

        // ---------------- B. fleeing: sprint speed and acceleration
        qa.step(5); peds.gather(30, 6);
        qa.step(60);
        const fl = peds.list.filter((p) => p.active && !p.cop && p.state === 'walk').slice(0, 4);
        peds.scare(g.player.pos, 200, 'gun');
        const pk = new Map(fl.map((p) => [p, { v: 0, acc: 0, t90: -1, ps: p.speed, yawRate: 0, py: p.yaw, gen: p.gen }]));
        for (let f = 0; f < 60 * 6; f++) {
          qa.step(1);
          for (const p of fl) {
            const r = pk.get(p); if (p.state !== 'flee' || p.gen !== r.gen) continue;
            r.acc = Math.max(r.acc, Math.abs(p.speed - r.ps) * 60); r.ps = p.speed; r.v = Math.max(r.v, p.speed);
            if (r.t90 < 0 && p.speed > 0.9 * p.runSpeed) r.t90 = f / 60;
            const yr = Math.abs(Math.atan2(Math.sin(p.yaw - r.py), Math.cos(p.yaw - r.py))) * 60; r.py = p.yaw; if (f > 5) r.yawRate = Math.max(r.yawRate, yr);
          }
        }
        const pv = [...pk.values()];
        out.flee = { peak: stats(pv.map((r) => r.v)), accMax: Math.max(...pv.map((r) => r.acc)), t90: stats(pv.filter((r) => r.t90 > 0).map((r) => r.t90)), yawMax: Math.max(...pv.map((r) => r.yawRate)) };

        // ---------------- C. knockback arc, slide, lie, get up
        const runKnock = (kb, label) => {
          qa.step(5); peds.gather(30, 3); qa.step(30);
          const p = peds.list.find((q) => q.active && !q.cop && q.state === 'walk');
          const x0 = p.pos.x, z0 = p.pos.z, y0 = p.pos.y;
          p.takeDamage(10, { knockback: { x: kb[0], y: kb[1], z: kb[2] }, source: g.player });
          const v0 = { x: p.vel.x, y: p.vel.y, z: p.vel.z };
          let y8 = 0, landed = -1, rest = -1, up = -1, rise = -1, maxY = y0, sx = 0, sz = 0, distSlide = 0, vLand = 0;
          for (let f = 0; f < 60 * 12; f++) {
            qa.step(1);
            const t = (f + 1) / 60;
            if (f === 7) y8 = p.pos.y - y0;
            if (p.pos.y > maxY) maxY = p.pos.y;
            if (landed < 0 && f > 3 && !p.inAir) { landed = t; sx = p.pos.x; sz = p.pos.z; vLand = Math.hypot(p.vel.x, p.vel.z); }
            if (landed > 0 && rest < 0 && Math.hypot(p.vel.x, p.vel.z) < 0.05) { rest = t; distSlide = Math.hypot(p.pos.x - sx, p.pos.z - sz); }
            if (p.phase === 'rise' && rise < 0) rise = t;
            if (p.state === 'flee' && up < 0) up = t;
          }
          // symplectic-Euler flight: y_n = vy n dt - g dt^2 n (n + 1) / 2, solved for g at n = 8 frames
          const g_est = (v0.y * 8 / 60 - y8) * 2 / ((1 / 3600) * 8 * 9);
          return { label, v0: [v0.x, v0.y, v0.z].map((v) => +v.toFixed(2)), g_est: +g_est.toFixed(1), tLand: +landed.toFixed(2), vLand: +vLand.toFixed(2), slide: +distSlide.toFixed(2), slideExpect: +((vLand * vLand) / (2 * 7.0)).toFixed(2), rest: +rest.toFixed(2), rise: +rise.toFixed(2), up: +up.toFixed(2), range: +Math.hypot(p.pos.x - x0, p.pos.z - z0).toFixed(1), stateEnd: p.state };
        };
        out.knock.a = runKnock([6, 3, 0], 'punch');
        out.knock.b = runKnock([12, 7, 0], 'heavy');
        // ---------------- D. a car hits a person
        qa.step(5); peds.gather(30, 3); qa.step(30);
        const car = g.vehicles.list.find((v) => v.active && !v.reserve);
        const p2 = peds.list.find((q) => q.active && !q.cop && q.state === 'walk');
        car.pos.set(p2.pos.x - 3, 0, p2.pos.z); car.yaw = Math.PI / 2;
        p2.vel.set(0, 0, 0);
        peds.hitByCar(p2, car, 15, 1);
        out.car = { v0: [p2.vel.x, p2.vel.y, p2.vel.z].map((v) => +v.toFixed(2)), ratio: +(Math.hypot(p2.vel.x, p2.vel.z) / 15).toFixed(2), state: p2.state, phase: p2.phase };
        return out;
      });
      const f2 = (o) => JSON.parse(JSON.stringify(o, (k, v) => (typeof v === 'number' ? +v.toFixed(3) : v)));
      if (V) c.log('dbg v,stepsps,k,stride,cad,slideMax ' + JSON.stringify(f2(r.dbg)));
      c.log('walk ' + JSON.stringify(f2(r.walk)));
      if (r.yawEvt) c.log('yawEvt ' + JSON.stringify(r.yawEvt));
      c.log('flee ' + JSON.stringify(f2(r.flee)));
      c.log('knock ' + JSON.stringify(f2(r.knock)));
      c.log('car ' + JSON.stringify(f2(r.car)));
      const w = r.walk, bad = [];
      if (w.segs < 4) bad.push(`only ${w.segs} steady walking stretches measured`);
      else {
        if (w.speed.med < 1.0 || w.speed.med > 1.65) bad.push(`median walking speed ${w.speed.med.toFixed(2)} m/s (real 1.2 to 1.5)`);
        if (w.stepsPerSec.med < 1.5 || w.stepsPerSec.med > 3.0) bad.push(`cadence ${w.stepsPerSec.med.toFixed(2)} steps/s (real about 1.9, rig limit about 2.8)`);
        if (w.stepLen.med < 0.45 || w.stepLen.med > 0.9) bad.push(`step length ${w.stepLen.med.toFixed(2)} m (real about 0.7)`);
        if (w.slide.p95 > 0.07) bad.push(`foot sliding p95 ${(w.slide.p95 * 100).toFixed(1)} cm (limit 7; target 5 once the rig pelvis fix lands)`);
        if (w.slide.med > 0.05) bad.push(`foot sliding median ${(w.slide.med * 100).toFixed(1)} cm (limit 5)`);
      }
      if (w.maxAcc > 4.5) bad.push(`walker acceleration ${w.maxAcc.toFixed(1)} m/s^2`);
      if (w.maxYawRate > 7) bad.push(`walker turn rate ${w.maxYawRate.toFixed(1)} rad/s`);
      if (w.minD < 0.3) bad.push(`two people overlapped to ${w.minD.toFixed(2)} m`);
      if (w.overlapFrames > w.pairFrames * 0.001) bad.push(`overlap in ${w.overlapFrames}/${w.pairFrames} pair frames`);
      if (w.inside) bad.push(`${w.inside} frames inside a building`);
      if (r.flee.peak.max < 4.4 || r.flee.peak.max > 6.6) bad.push(`flee peak ${r.flee.peak.max.toFixed(2)} m/s (real 5 to 6)`);
      if (r.flee.accMax > 6) bad.push(`flee accel ${r.flee.accMax.toFixed(1)} m/s^2`);
      for (const k of [r.knock.a, r.knock.b]) {
        if (Math.abs(k.g_est - 24) > 3) bad.push(`knock ${k.label}: gravity ${k.g_est} (game 24)`);
        if (k.slideExpect > 0.3 && Math.abs(k.slide - k.slideExpect) > 0.35 * k.slideExpect + 0.3) bad.push(`knock ${k.label}: slid ${k.slide} m, friction predicts ${k.slideExpect}`);
        if (!(k.up > 0)) bad.push(`knock ${k.label}: never got up`);
        else if (k.up - k.rest > 4) bad.push(`knock ${k.label}: lay ${(k.up - k.rest).toFixed(1)} s`);
      }
      if (r.car.ratio < 0.7 || r.car.ratio > 1.05) bad.push(`car hit: person leaves at ${r.car.ratio} of car speed`);
      c.assert(!bad.length, bad.join('; '));
      return `walk ${w.speed.med.toFixed(2)} m/s ${w.stepsPerSec.med.toFixed(2)} st/s step ${w.stepLen.med.toFixed(2)} m slide p95 ${(w.slide.p95 * 100).toFixed(1)} cm, flee ${r.flee.peak.max.toFixed(1)} m/s, minD ${w.minD.toFixed(2)}`;
    },
  },
  {
    name: 'enemy-physics',
    async run(c) {
      const r = await c.ev(() => {
        const qa = window.qa, g = window.game, E = g.enemies, out = {};
        qa.begin('spiderman');
        g.vehicles.update = () => {}; g.peds.update = () => {};
        const arena = qa.roadSpot?.(); if (arena) qa.put(arena.x, arena.z, 0);
        g.player.invuln = 1e9; g.player.hp = g.player.maxHp = 1e6;
        const clear = () => { for (const e of E.list) e.dispose(); E.list.length = 0; };
        // A. knockback arc of a goon: gravity, ground friction, getting up
        clear();
        const yw = arena ? arena.yaw : 0, fx = Math.sin(yw), fz = Math.cos(yw);
        const [e] = E.debugSpawn('goon', 1, 12);
        e.pos.set(g.player.pos.x + fx * 5, g.player.pos.y, g.player.pos.z + fz * 5);
        e.invuln = 0; e.speed = 0; e.ai = () => {}; e.hp = e.maxHp = 1e6;
        qa.step(60);
        const y0 = e.pos.y, x0 = e.pos.x, z0 = e.pos.z;
        e.takeDamage(10, { knockback: { x: fx * 24, y: 8, z: fz * 24 }, stun: 0.5 });
        const vy0 = e.vel.y, vh0 = Math.hypot(e.vel.x, e.vel.z);
        let y8 = 0, land = -1, vLand = 0, sx = 0, sz = 0, rest = -1, slideD = 0, up = -1;
        for (let f = 0; f < 60 * 8; f++) {
          qa.step(1);
          const t = (f + 1) / 60;
          if (f === 7) y8 = e.pos.y - y0;
          if (land < 0 && f > 3 && e.onGround) { land = t; vLand = Math.hypot(e.vel.x, e.vel.z); sx = e.pos.x; sz = e.pos.z; }
          if (land > 0 && rest < 0 && Math.hypot(e.vel.x, e.vel.z) < 0.05) { rest = t; slideD = Math.hypot(e.pos.x - sx, e.pos.z - sz); }
          if (land > 0 && up < 0 && !e.stunned) up = t;
        }
        out.arc = { vy0, vh0, g: (vy0 * 8 / 60 - y8) * 2 / ((1 / 3600) * 72), land, vLand, slide: slideD, expect: vLand * vLand / 24, up, mass: e.mass };
        // B. no stacking: 10 goons dropped on one spot
        clear();
        const p = g.player.pos;
        for (let i = 0; i < 10; i++) { const q = E.spawn('goon', { x: p.x + 14 + Math.random() * 0.2, y: p.y, z: p.z + Math.random() * 0.2 }, { wave: 1 }); q.ai = () => {}; }
        E.running = true;
        let minD = 9;
        for (let f = 0; f < 90; f++) {
          qa.step(1);
          if (f < 20) continue;
          const l = E.list.filter((q) => q.alive);
          for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) minD = Math.min(minD, Math.hypot(l[i].pos.x - l[j].pos.x, l[i].pos.z - l[j].pos.z));
        }
        out.stack = { minD, need: 0.85 };
        // C. chase: speed, acceleration, run animation vs ground speed
        clear();
        const gs = E.debugSpawn('goon', 3, 25);
        let maxA = 0, maxV = 0, ps = new Map(), mism = 0, n = 0;
        for (let f = 0; f < 60 * 6; f++) {
          qa.step(1);
          for (const q of gs) {
            if (!q.alive || q.stunned || q.state !== 'chase') { ps.delete(q); continue; }
            const sp = Math.hypot(q.vel.x, q.vel.z), pr = ps.get(q) ?? sp;
            if (f > 2) maxA = Math.max(maxA, Math.abs(sp - pr) * 60);
            ps.set(q, sp); maxV = Math.max(maxV, sp);
            if (q.anim.state === 'run' && sp < 0.3 && f > 30) mism++; n++;
          }
        }
        out.chase = { maxA, maxV, runInPlaceFrames: mism, n };
        return out;
      });
      c.log(JSON.stringify(r, (k, v) => (typeof v === 'number' ? +v.toFixed(2) : v)));
      const bad = [], a = r.arc;
      if (Math.abs(a.g - 24) > 2.5) bad.push(`knockback gravity ${a.g.toFixed(1)} (game 24)`);
      if (a.slide > 0.3 && Math.abs(a.slide - a.expect) > 0.4 * a.expect + 0.4) bad.push(`slid ${a.slide.toFixed(2)} m, friction predicts ${a.expect.toFixed(2)}`);
      if (!(a.up > 0)) bad.push('never got up');
      if (r.stack.minD < r.stack.need) bad.push(`goons stacked to ${r.stack.minD.toFixed(2)} m`);
      if (r.chase.maxA > 16) bad.push(`goon acceleration ${r.chase.maxA.toFixed(1)} m/s^2 (human about 8)`);
      if (r.chase.maxV > 9) bad.push(`goon top speed ${r.chase.maxV.toFixed(1)} m/s`);
      if (r.chase.runInPlaceFrames > r.chase.n * 0.05) bad.push(`running in place in ${r.chase.runInPlaceFrames}/${r.chase.n} frames`);
      c.assert(!bad.length, bad.join('; '));
      return `arc g=${a.g.toFixed(1)} slide ${a.slide.toFixed(1)}m, stack minD ${r.stack.minD.toFixed(2)}, chase a=${r.chase.maxA.toFixed(1)} v=${r.chase.maxV.toFixed(1)}`;
    },
  },
  {
    name: 'vehicle-dynamics',
    async run(c) {
      const r = await c.ev(() => {
        const g = window.game, vs = g.vehicles, V = vs.list[0].constructor, out = {};
        const dt = 1 / 60;
        const mk = (kind) => { const v = new V(vs, kind, 999); v.place(0, 0, 0, 0); v.active = true; v.airborne = false; return v; };
        const run = (v, f, n) => { for (let i = 0; i < n; i++) { f(i); v.step(dt); v.pos.x += v.vel.x * dt; v.pos.z += v.vel.z * dt; if (f.stop && f.stop()) return i; } return n; };
        for (const kind of ['sedan', 'suv', 'sports', 'police', 'bus']) {
          const o = {};
          // 0 to 100 km/h, full throttle
          let v = mk(kind), t100 = -1, wheel = 0, dist0 = 0;
          for (let i = 0; i < 60 * 40; i++) {
            v.ctrl.t = 1; v.ctrl.b = 0; v.ctrl.s = 0; v.step(dt); v.pos.x += v.vel.x * dt; v.pos.z += v.vel.z * dt; wheel += v.rolled;
            if (v.speed >= 27.78 && t100 < 0) { t100 = (i + 1) * dt; break; }
          }
          o.t100 = t100;
          o.wheelErr = Math.abs(wheel - Math.hypot(v.pos.x, v.pos.z)) / Math.max(1, wheel);
          // braking from 100 km/h (or top speed)
          const v0 = Math.min(27.78, v.spec.vmax * 0.9);
          v = mk(kind); v.vel.set(0, 0, v0); v.speed = v0;
          let d = 0, tb = 0;
          while (v.speed > 0.05 && tb < 20) { v.ctrl.t = 0; v.ctrl.b = 1; v.ctrl.s = 0; v.step(dt); d += v.speed * dt; v.pos.z += v.vel.z * dt; tb += dt; }
          o.brakeDecel = v0 * v0 / (2 * d); o.brakeDist = d; o.v0 = v0;
          // lateral grip: full lock at 20 m/s, steady-state lateral acceleration
          v = mk(kind); const vc = Math.min(20, v.spec.vmax * 0.6); v.vel.set(0, 0, vc); v.speed = vc;
          let maxLat = 0, maxSlip = 0;
          for (let i = 0; i < 60 * 4; i++) { v.ctrl.t = 0.3; v.ctrl.b = 0; v.ctrl.s = 1; v.step(dt); v.pos.x += v.vel.x * dt; v.pos.z += v.vel.z * dt; if (i > 60) { maxLat = Math.max(maxLat, Math.abs(v.yawRate * v.speed) / 9.81); maxSlip = Math.max(maxSlip, Math.abs(v.slip)); } }
          o.latG = maxLat; o.slip = maxSlip;
          // gentle corner at 10 m/s must not slide
          v = mk(kind); v.vel.set(0, 0, 10); v.speed = 10; let slip2 = 0;
          for (let i = 0; i < 60 * 3; i++) { v.ctrl.t = 0.2; v.ctrl.b = 0; v.ctrl.s = 0.3; v.step(dt); v.pos.x += v.vel.x * dt; v.pos.z += v.vel.z * dt; slip2 = Math.max(slip2, Math.abs(v.slip)); }
          o.gentleSlip = slip2;
          out[kind] = o;
        }
        // traffic: bumper gaps between cars in the same lane over 40 s
        qa.begin('spiderman'); g.peds.update = () => {};
        let minGap = 99, pairs = 0, moving = 0, still = 0;
        for (let f = 0; f < 60 * 40; f++) {
          qa.step(1);
          if (f % 6) continue;
          const l = vs.list.filter((q) => q.active && !q.reserve && q.driver === 'ai' && q.dist < 120);
          for (const a of l) {
            if (Math.abs(a.speed) > 1) moving++; else still++;
            for (const b of l) {
              if (a === b) continue;
              const fx = Math.sin(a.yaw), fz = Math.cos(a.yaw), dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
              const lon = dx * fx + dz * fz, lat = Math.abs(dx * fz - dz * fx);
              if (lon > 0 && lat < 1.2 && Math.sin(b.yaw) * fx + Math.cos(b.yaw) * fz > 0.9) { pairs++; minGap = Math.min(minGap, lon - a.spec.L / 2 - b.spec.L / 2); }
            }
          }
        }
        out.traffic = { minGap, pairs, moving, still };
        return out;
      });
      c.log(JSON.stringify(r, (k, v) => (typeof v === 'number' ? +v.toFixed(2) : v)));
      const bad = [], R = { sedan: [6, 10.5], suv: [7, 11.5], sports: [3.8, 6.2], police: [5, 9] };
      for (const k of Object.keys(R)) {
        const o = r[k];
        if (!(o.t100 >= R[k][0] && o.t100 <= R[k][1])) bad.push(`${k} 0-100 ${o.t100.toFixed(1)} s (want ${R[k]})`);
        if (o.brakeDecel < 7 || o.brakeDecel > 12) bad.push(`${k} braking ${o.brakeDecel.toFixed(1)} m/s^2 (real 8 to 10)`);
        if (o.latG > 1.25) bad.push(`${k} lateral ${o.latG.toFixed(2)} g`);
        if (o.wheelErr > 0.03) bad.push(`${k} wheel spin off by ${(o.wheelErr * 100).toFixed(1)}%`);
        if (o.gentleSlip > 1.0) bad.push(`${k} slides in a gentle corner (${o.gentleSlip.toFixed(1)} m/s)`);
      }
      if (r.sedan.latG > 1.05) bad.push(`sedan grip ${r.sedan.latG.toFixed(2)} g (real about 0.9)`);
      if (r.bus.brakeDecel > 8) bad.push(`bus brakes too hard: ${r.bus.brakeDecel.toFixed(1)}`);
      if (r.bus.t100 > 0 && r.bus.t100 < 10) bad.push('bus accelerates like a car');
      if (r.traffic.pairs > 20 && r.traffic.minGap < -0.5) bad.push(`cars in a lane overlap: min gap ${r.traffic.minGap.toFixed(2)} m`);
      c.assert(!bad.length, bad.join('; '));
      return `sedan 0-100 ${r.sedan.t100.toFixed(1)} s brake ${r.sedan.brakeDecel.toFixed(1)} m/s2 lat ${r.sedan.latG.toFixed(2)} g, traffic min gap ${r.traffic.minGap.toFixed(1)} m`;
    },
  },
  {
    name: 'npc-dump-off',
    async run(c) {
      const r = await c.ev(() => {
        const qa = window.qa, g = window.game, peds = g.peds;
        qa.begin('spiderman'); g.vehicles.update = () => {}; g.enemies.update = () => {};
        qa.step(5); peds.gather(30, 8);
        let tgt = null; const out = [];
        const tmp = g.player.pos.clone();
        for (let f = 0; f < 60 * 40; f++) {
          qa.step(1);
          if (!tgt) { tgt = peds.list.find((p) => p.active && !p.cop && p.state === 'walk' && p.dist < 25 && p.speed > 1.0); if (tgt) tgt._f0 = f; }
          if (tgt && f - tgt._f0 < 70 && f - tgt._f0 > 10) {
            tgt.root.updateMatrixWorld(true);
            const row = [f, +tgt.speed.toFixed(2), +tgt.yaw.toFixed(2), +tgt.k.toFixed(3)];
            for (const j of [15, 16]) { tgt.model.j[j].getWorldPosition(tmp); row.push(+tmp.x.toFixed(3), +tmp.y.toFixed(3), +tmp.z.toFixed(3)); }
            row.push(+tgt.pos.x.toFixed(3), +tgt.pos.z.toFixed(3), +(tgt.model._gv).toFixed(2));
            out.push(row);
          }
        }
        return out;
      });
      for (let i = 0; i < r.length; i += 3) c.log(JSON.stringify(r[i]));
    },
  },
];

// ---- visual strips (NPC_SHOTS=dir): crowd walking, fleeing + falling, knockback arc, cars. Not part of the normal run.
const SHOT = process.env.NPC_SHOTS;
async function strip(c, name, n, every, setup, aim) {
  const files = [];
  for (let i = 0; i < n; i++) {
    await c.ev(({ every, aim, i }) => {
      const g = window.game;
      window.qa.step(i === 0 ? 1 : every);
      const a = aim(i);
      g.cam.update = () => {}; g.camera.position.set(...a.pos); g.camera.lookAt(...a.look); g.camera.updateMatrixWorld(true);
    }, { every, aim: null, i }).catch(() => {});
  }
  void files; void name; void setup;
}
export const npcShots = SHOT ? [
  {
    name: 'npc-shots',
    async run(c) {
      const { mkdirSync } = await import('node:fs');
      mkdirSync(SHOT, { recursive: true });
      await c.page.setViewportSize({ width: 960, height: 540 });
      await c.ev(() => window.dispatchEvent(new Event('resize')));
      const grab = async (file) => { await c.ev(() => window.qa.renderOnce()); await c.page.screenshot({ path: `${SHOT}/${file}` }); };
      const cam = (aimFn) => c.ev(aimFn);
      // 1. crowd walking
      await c.ev(() => {
        const qa = window.qa, g = window.game;
        qa.begin('spiderman'); g.vehicles.update = () => {}; g.enemies.update = () => {};
        qa.step(5); g.peds.gather(30, 14);
        g.cam.update = () => {};
        window.__shotCam = (px, py, pz, lx, ly, lz) => { g.camera.position.set(px, py, pz); g.camera.lookAt(lx, ly, lz); g.camera.updateMatrixWorld(true); };
        const p = g.player.pos; g.player.model.group.visible = false;
        // camera beside the nearest walker
        const w = g.peds.list.filter((q) => q.active && !q.cop).sort((a, b) => a.dist - b.dist)[0];
        window.__w = w;
      });
      for (let i = 0; i < 6; i++) {
        await c.ev((i) => { const g = window.game, w = window.__w; window.qa.step(i ? 20 : 30); window.__shotCam(w.pos.x + 4.5, 1.6, w.pos.z + 3.5, w.pos.x, 1.0, w.pos.z); }, i);
        await grab(`walk_${i}.png`);
      }
      return 'shots';
    },
  },
] : [];
