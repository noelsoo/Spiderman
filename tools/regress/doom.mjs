// Doctor Doom boss: the force shield blocks and then breaks, phases fire at 66% and 33%, every exposed window lasts at least 3 s,
// no single hit takes more than 10% of his health, the kit is actually used (and hurts a little), and he can be defeated.
export const doom = [
  {
    name: 'doom-boss',
    async run(c) {
      const r = await c.ev(() => {
        const qa = window.qa, g = window.game, bad = [], info = {};
        const { spot, restore } = qa.arena('hulk');          // a melee-only hero
        const p = g.player; p.maxHp = p.hp = 99999; g.enemies.running = false;
        const pos = p.pos.clone().add({ x: Math.sin(spot.yaw) * 16, y: 0, z: Math.cos(spot.yaw) * 16 });
        const d = g.enemies.spawn('doom', pos, { setBoss: true });
        if (!d || d.kind !== 'doom') return { bad: ['doom did not spawn'], info };
        qa.stepSec(3);
        const M = d.maxHp;
        // ---- the shield blocks
        d.invuln = 0;
        const hp0 = d.hp, sh0 = d.shield;
        d.takeDamage(40, { kind: 'melee' }); d.takeDamage(60, { kind: 'melee' });
        if (d.hp !== hp0) bad.push('shield let damage through to health');
        if (!(d.shield < sh0 - 90)) bad.push('shield did not absorb the hits: ' + d.shield);
        // ---- heavy hits count more; the shield breaks, he drops and is exposed
        const heavyBefore = d.shield; d.takeDamage(100, { kind: 'slam' });
        if (!(heavyBefore - d.shield > 150)) bad.push('heavy hit not amplified: ' + (heavyBefore - d.shield));
        d.takeDamage(99999, { kind: 'melee' });
        if (d.shieldOn || d.state !== 'exposed') bad.push('shield did not break (state ' + d.state + ')');
        if (!(d.exposedT >= 4.2)) bad.push('exposed window too short: ' + d.exposedT);
        // ---- no one-shot: the biggest blow takes at most 10% (x1.25 while exposed)
        const hb = d.hp; d.takeDamage(1e7, { kind: 'melee' });
        info.maxBlow = Math.round(hb - d.hp);
        if (!(hb - d.hp <= M * 0.1 * 1.25 + 2)) bad.push('one blow took ' + (hb - d.hp));
        if (!d.alive) bad.push('one-shot kill');
        // ---- scripted fight: a steady attacker, tracking states, windows and phase lines
        const seen = new Set(), windows = [], phases = [];
        let winStart = d.state === 'exposed' ? -(5.5 - d.exposedT) : -1, t = 0, maxDrop = 0, lost = 0, lastHp = p.hp, lastPhase = d.phase, finished = false, winOrder = [];
        for (let f = 0; f < 60 * 420 && d.alive; f++) {
          qa.step(1); t += 1 / 60;
          seen.add(d.state);
          if (d.state === 'exposed') { if (winStart === -1) winStart = t; } else if (winStart !== -1) { windows.push(+(t - winStart).toFixed(2)); winStart = -1; }
          if (d.phase !== lastPhase) { phases.push({ phase: d.phase, frac: +(d.hp / M).toFixed(3), exposed: d.state === 'exposed' }); lastPhase = d.phase; }
          const drop = lastHp - p.hp; if (drop > maxDrop) maxDrop = drop; if (drop > 0) lost += drop; lastHp = p.hp;
          // keep the hero near the boss so melee-range attacks can happen, and keep him healthy
          if (f % 6 === 0 && d.alive) { const dx = d.pos.x - p.pos.x, dz = d.pos.z - p.pos.z, dist = Math.hypot(dx, dz); if (dist > 9) { p.pos.x += dx / dist * 0.9; p.pos.z += dz / dist * 0.9; } }
          // the attacker: 40 damage every half second, a heavy 70 every four seconds, from the boss's side
          if (f % 30 === 0) d.takeDamage(16, { kind: 'melee', source: p });
          if (f % 240 === 120) d.takeDamage(45, { kind: 'slam', source: p });
        }
        if (winStart !== -1) windows.push(+(t - winStart).toFixed(2));
        info.sim = Math.round(t); info.windows = windows.length; info.minWindow = windows.length ? Math.min(...windows) : 0; info.states = [...seen].join(',');
        info.phases = phases; info.hpLost = Math.round(lost); info.maxHit = Math.round(maxDrop);
        if (d.alive) bad.push('doom was never defeated in ' + info.sim + ' s (hp ' + Math.round(d.hp) + ', phase ' + d.phase + ', state ' + d.state + ')');
        if (!(info.minWindow >= 3)) bad.push('an exposed window was only ' + info.minWindow + ' s');
        if (phases.length < 2) bad.push('phases seen: ' + JSON.stringify(phases));
        else {
          const p2 = phases.find((x) => x.phase === 2), p3 = phases.find((x) => x.phase === 3);
          if (!p2 || Math.abs(p2.frac - 0.66) > 0.02) bad.push('phase 2 at ' + (p2 && p2.frac));
          if (!p3 || Math.abs(p3.frac - 0.33) > 0.02) bad.push('phase 3 at ' + (p3 && p3.frac));
          if (phases.some((x) => x.exposed)) bad.push('a phase change started during an exposed window');
        }
        for (const s of ['blast', 'circ', 'light', 'summon', 'exposed']) if (!seen.has(s)) bad.push('never used ' + s);
        if (!seen.has('judge')) bad.push('never cast the Judgement');
        if (!seen.has('slam')) bad.push('never slammed');
        if (!(info.hpLost > 0)) bad.push('the boss never hurt the player');
        if (!(info.maxHit <= 45)) bad.push('a single hit on the player took ' + info.maxHit);
        for (const e of g.enemies.list) if (!qa.finite(e.pos)) { bad.push('NaN enemy'); break; }
        restore();
        return { bad, info };
      });
      c.assert(!r.bad.length, r.bad.join('; ') + ' ' + JSON.stringify(r.info));
      return JSON.stringify(r.info);
    },
  },
  {
    // Visual capture (only with --shots): tools/shots/doom-*.png
    name: 'doom-shots',
    async run(c) {
      if (!c.args.shots) return 'skipped (pass --shots)';
      await c.ev(() => {
        const qa = window.qa, g = window.game;
        const { spot } = qa.arena('sentry'); const p = g.player; p.maxHp = p.hp = 99999; g.enemies.running = false;
        const pos = p.pos.clone().add({ x: Math.sin(spot.yaw) * 14, y: 0, z: Math.cos(spot.yaw) * 14 });
        const d = g.enemies.spawn('doom', pos, { setBoss: true }); window._d = d; window._qa = qa;
        qa.stepSec(2.5);
      });
      const go = async (name, fn) => { await c.ev(fn); await c.shot(`doom-${name}.png`); };
      await go('idle', () => { window._qa.step(4); });
      await go('shield', () => { const d = window._d; d.takeDamage(30, { kind: 'melee' }); window._qa.step(2); });
      await go('circles', () => { const d = window._d, qa = window._qa; d.cd.circ = 0; d.cd.any = 0; d._go('circ'); qa.stepSec(1.6); });
      await go('exposed', () => { const d = window._d, qa = window._qa; d.marks.clear(); d.takeDamage(99999, { kind: 'slam' }); qa.stepSec(1.2); });
      await go('judge', () => { const d = window._d, qa = window._qa; qa.stepSec(5); d.hp = d.maxHp * 0.3; d.pendingPhase = 3; d.phase = 3; d._go('judge'); d.shieldOn = true; d.shield = d.shieldMax; qa.stepSec(2.6); });
      return 'ok';
    },
  },
];
