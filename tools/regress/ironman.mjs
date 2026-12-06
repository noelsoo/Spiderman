// Iron Man: suits (switching active/inactive, persistence, stats), reactor energy costs, wrist laser, aerial dart, dive-in ground-and-pound.
const install = () => { window.qaIM = () => {
  const qa = window.qa, g = window.game;
  const { spot, restore } = qa.arena('ironman');
  const p = g.player; p.maxHp = p.hp = 99999; g.enemies.running = false;
  const foes = [];
  for (let i = 0; i < 4; i++) {
    const a = spot.yaw + (i - 1.5) * 0.3, d = 6 + (i % 2);
    const e = g.enemies.spawn('goon', p.pos.clone().add({ x: Math.sin(a) * d, y: 0, z: Math.cos(a) * d }), {});
    e.maxHp = e.hp = 5000; e.ai = () => {};
    foes.push(e);
  }
  qa.step(20);
  const hp = () => foes.reduce((s, e) => s + Math.max(0, e.hp), 0);
  return { qa, g, p, foes, hp, restore };
}; };

export const ironman = [
  {
    name: 'power-ironman',
    async run(c) {
      await c.ev(install);
      const r = await c.ev(() => {
        const { qa, g, p, foes, hp, restore } = window.qaIM();
        const bad = [], info = {};
        // ---- suits
        const ids = ['mk-starter', 'classic', 'centurion', 'heavy', 'warmachine'];
        if (!p.suitId) bad.push('no suitId');
        for (const id of ids) {
          if (!p.setSuit(id)) bad.push('setSuit failed ' + id);
          qa.step(4);
          if (p.suitId !== id) bad.push('suitId mismatch ' + id);
          if (p.model.suitId !== id) bad.push('model not rebuilt ' + id);
          if (localStorage.getItem('sm-ironman-suit') !== id) bad.push('suit not persisted ' + id);
          if (!p.model.group.visible) bad.push('model hidden after setSuit ' + id);
        }
        if (p.setSuit('nonsense')) bad.push('invalid suit accepted');
        // control during suit-up: moving must work immediately and the suit-up must end within 1.6 s
        p.setSuit('mk-starter'); p.setSuit('heavy'); qa.step(2);
        if (!p.suitUp) bad.push('no suit-up after setSuit');
        const x0 = p.pos.x, z0 = p.pos.z; qa.hold('KeyW'); qa.step(20); qa.release('KeyW');
        if (Math.hypot(p.pos.x - x0, p.pos.z - z0) < 0.5) bad.push('input blocked during suit-up');
        qa.stepSec(1.7);
        if (p.suitUp) bad.push('suit-up did not finish');
        // inactive swap
        qa.begin('spiderman'); qa.step(10);
        const ironman = g.heroes.ironman;
        if (!ironman.setSuit('centurion')) bad.push('inactive setSuit failed');
        if (ironman.model.suitId !== 'centurion') bad.push('inactive model not swapped');
        g.switchHero('ironman'); qa.step(5);
        if (g.player.id !== 'ironman' || g.player.suitId !== 'centurion') bad.push('hero switch lost the suit');
        if (g.heroes.ironman.model.group.parent !== g.scene) bad.push('model not in scene');
        // leaks: repeated swaps must not grow the scene
        const count = () => { let n = 0; g.scene.traverse(() => n++); return n; };
        const n0 = count();
        for (let i = 0; i < 10; i++) g.heroes.ironman.setSuit(ids[i % 5]);
        g.heroes.ironman.setSuit('centurion');
        if (count() > n0 + 5) bad.push(`scene grew ${count() - n0} nodes after swaps`);
        info.suits = ids.length;
        // ---- energy
        g.heroes.ironman.setSuit('mk-starter'); qa.stepSec(1.8);
        restore();
        return { bad, info };
      });
      c.assert(!r.bad.length, r.bad.join('; '));
      const r2 = await c.ev(() => {
        const { qa, g, p, foes, hp, restore } = window.qaIM();
        const bad = [], info = {};
        p.setSuit('mk-starter'); qa.stepSec(1.8);
        if (!(p.energyMax === 100 && Number.isFinite(p.energy))) bad.push('energy fields missing');
        // missile swarm costs energy
        p.energy = 100; p.cooldowns.missile = 0; let h0 = hp();
        qa.press('KeyE', 3); qa.stepSec(0.3);
        if (!(p.energy < 95)) bad.push('swarm did not cost energy');
        info.swarmCost = Math.round(100 - p.energy);
        qa.stepSec(3);
        // low energy blocks swarm
        p.energy = 2; p.cooldowns.missile = 0; qa.press('KeyE', 3); qa.step(5);
        if (p.cooldowns.missile > 0.5) bad.push('swarm fired without energy');
        // regen over time and in flight
        p.energy = 10; qa.stepSec(2); const idle = p.energy; if (!(idle > 12)) bad.push('no passive regen');
        // unibeam is a big drain
        p.energy = 100; p.cooldowns.unibeam = 0; qa.step(30);
        qa.press('KeyR', 2); qa.step(40); qa.press('KeyR', 2); qa.step(20);
        info.unibeamCost = Math.round(100 - p.energy);
        if (!(p.energy < 100 - 35)) bad.push('unibeam cost too small: ' + p.energy);
        // unibeam refused when low
        p.energy = 20; p.cooldowns.unibeam = 0; qa.press('KeyR', 2); qa.step(10);
        if (p.charging) bad.push('unibeam started with low energy');
        qa.stepSec(3);
        // wrist laser: aim (RMB) then hold special (K)
        p.energy = 100; qa.step(10); h0 = hp();
        qa.mouse(2, true); qa.step(20);
        if (!p.aiming) bad.push('not aiming');
        qa.hold('KeyK'); qa.step(25);
        if (!p.wrist) bad.push('wrist laser did not start');
        const e1 = p.energy; qa.step(30);
        if (!(p.energy < e1 - 4)) bad.push('wrist laser did not drain energy');
        qa.release('KeyK'); qa.step(3);
        if (p.wrist) bad.push('wrist laser did not stop on release');
        qa.mouse(2, false); qa.step(20);
        info.laserDmg = Math.round(h0 - hp());
        // aerial dart
        qa.hold('ShiftLeft'); qa.step(40); qa.release('ShiftLeft'); qa.step(5);
        if (!p.flying) bad.push('no flight');
        p.energy = 100; p.cooldowns.airdash = 0; const ee = p.energy;
        qa.press('KeyC', 2);
        const sp1 = p.vel.length();
        if (!(sp1 > 40)) bad.push('dart too slow ' + sp1);
        qa.step(14); p.cooldowns.airdash = 0;
        qa.press('KeyC', 2);
        if (p.dartChain < 2) bad.push('darts did not chain');
        if (!(p.energy < ee - 8)) bad.push('darts cost no energy');
        info.dartSpeed = Math.round(sp1);
        qa.stepSec(1.5);
        // dive-in ground-and-pound: look down while flying, press attack
        p.vel.set(0, 0, 0); p.pos.y += 30; qa.step(10);
        for (const e of foes) { e.pos.set(p.pos.x + 3, g.physics.heightAt(p.pos.x + 3, p.pos.z, 3), p.pos.z + 3); }
        qa.step(5);
        if (!p.flying) { qa.hold('ShiftLeft'); qa.step(30); qa.release('ShiftLeft'); }
        p.cooldowns.pound = 0; h0 = hp();
        qa.hold('KeyJ'); qa.step(40); qa.release('KeyJ');     // held attack in flight = dive onto the nearest target
        if (!p.pound && !p.flurry) bad.push('dive-in did not start');
        let sawFlurry = false;
        for (let i = 0; i < 300; i++) { qa.step(1); if (p.flurry) sawFlurry = true; }
        if (!sawFlurry) bad.push('no ground flurry after dive');
        info.diveDmg = Math.round(h0 - hp());
        if (!(info.diveDmg > 0)) bad.push('dive dealt no damage');
        if (!qa.finite(p.pos)) bad.push('NaN');
        // war machine minigun
        p.setSuit('warmachine'); qa.stepSec(1.8); g.cam.pitch = -0.15; p.energy = 100; h0 = hp();
        qa.hold('KeyE'); qa.step(60); qa.release('KeyE');
        info.gunDmg = Math.round(h0 - hp()); if (!(p.energy < 100)) bad.push('minigun cost no energy');
        p.setSuit('mk-starter');
        restore();
        return { bad, info };
      });
      c.assert(!r2.bad.length, r2.bad.join('; ') + ' ' + JSON.stringify(r2.info));
      return JSON.stringify(r2.info);
    },
  },
];
