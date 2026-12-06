// The Sentry and his dark side the Void: flight, light blast, sun burst, healing, lift and throw, form swap, corruption and the forced
// takeover, life drain, dark cloud, shadow teleport, scream, and both ultimates (boss safe). Arena helpers come from powers.mjs (window.qaPower).
import { install } from './powers.mjs';

export const sentry = [
  {
    name: 'power-sentry',
    async run(c) {
      await c.ev(install);
      const r = await c.ev(() => {
        const { qa, g, p, foes, hp, regroup, restore } = window.qaPower('sentry');
        p.maxHp = p.hp = 5000;
        const bad = [], info = {};
        if (p.form !== 'sentry' || p.model.form !== 'sentry') bad.push('does not start as the Sentry');
        // ---- light blast (tap special)
        qa.stepSec(1);   // freshly spawned enemies are invulnerable for 0.6 s
        let h0 = hp();
        qa.press('KeyK', 3); qa.stepSec(0.5);
        info.blast = Math.round(h0 - hp());
        if (!(p.cooldowns.blast > 0)) bad.push('light blast cooldown not set');
        if (!(info.blast > 0)) bad.push('light blast dealt no damage');
        // ---- sun burst (tap ability)
        regroup(); h0 = hp(); qa.press('KeyE', 3); qa.stepSec(0.8);
        info.burst = Math.round(h0 - hp());
        if (!(p.cooldowns.burst > 0)) bad.push('sun burst not used');
        if (!(info.burst > 0)) bad.push('sun burst dealt no damage');
        // ---- healing aura (hold ability)
        qa.stepSec(1); p.hp = p.maxHp * 0.4; const hpB = p.hp;
        qa.hold('KeyE'); qa.step(30); qa.release('KeyE'); qa.stepSec(2);
        info.heal = Math.round(p.hp - hpB);
        if (!(info.heal > 10)) bad.push('healing aura healed ' + info.heal);
        qa.stepSec(3);
        // ---- molecular lift (hold special), then throw on release
        regroup(); qa.stepSec(2.2); h0 = hp();
        qa.hold('KeyK'); qa.step(36);
        if (!p.manip.active) bad.push('hold special did not lift anything');
        const lifted = p.manip.e; const ly = lifted ? lifted.pos.y - p.pos.y : -1;
        info.liftY = +ly.toFixed(1);
        if (lifted && !(ly > 1.2)) bad.push('lifted enemy is not off the ground: ' + info.liftY);
        qa.release('KeyK'); qa.stepSec(1.2);
        if (p.manip.active) bad.push('release did not throw');
        info.throwDmg = Math.round(h0 - hp());
        if (!(info.throwDmg > 0)) bad.push('telekinetic throw dealt no damage');
        qa.stepSec(1);
        // ---- flight and supersonic boost
        qa.hold('ShiftLeft'); qa.hold('KeyW'); qa.step(60);
        if (!p.flying) bad.push('could not take off');
        const normal = p.vel.length();
        qa.hold('AltLeft'); qa.step(90);
        const fast = p.vel.length(); info.fly = Math.round(normal); info.boost = Math.round(fast);
        if (!(normal > 30)) bad.push('flight too slow ' + info.fly);
        if (!(fast > 70)) bad.push('boost not supersonic ' + info.boost);
        if (!p.trailL) bad.push('no light trail');
        qa.release('AltLeft', 'KeyW', 'ShiftLeft'); qa.stepSec(3);
        if (!qa.finite(p.pos)) bad.push('NaN after flight');
        p.pos.y = g.physics.heightAt(p.pos.x, p.pos.z, 5) + 0.05; p.vel.set(0, 0, 0); p.flying = false; qa.step(30);
        // ---- swap to the Void
        regroup();
        qa.press('KeyR', 3); qa.stepSec(1);
        if (p.form !== 'void' || p.model.form !== 'void') bad.push('R did not swap to the Void: ' + p.form + '/' + p.model.form);
        // ---- shadow lash pulls and hurts; raises corruption
        regroup(); h0 = hp(); const c1 = p.corruption;
        qa.press('KeyK', 3); qa.stepSec(0.6);
        info.lash = Math.round(h0 - hp());
        if (!(info.lash > 0)) bad.push('shadow lash dealt no damage');
        if (!(p.corruption > c1)) bad.push('void power did not raise corruption');
        // ---- dark cloud blinds and slows
        qa.stepSec(1.5); regroup(); p.corruption = 10;
        qa.press('KeyE', 3); qa.stepSec(1.2);
        const blind = foes.filter((e) => (e.blindT ?? 0) > 0 && e.slowTimer > 0).length; info.blind = blind;
        if (!(p.cooldowns.cloud > 0)) bad.push('dark cloud not used');
        if (blind < 2) bad.push('dark cloud blinded ' + blind);
        // ---- shadow teleport
        const z0 = p.pos.clone(); qa.press('KeyC', 3); qa.step(8);
        info.blink = +p.pos.distanceTo(z0).toFixed(1);
        if (!(info.blink > 6)) bad.push('blink moved only ' + info.blink);
        // ---- life drain heals the Void
        qa.stepSec(2); regroup(); qa.stepSec(1); p.hp = p.maxHp * 0.3; h0 = hp(); const hpV = p.hp;
        qa.hold('KeyE'); qa.stepSec(1.6); qa.release('KeyE'); qa.stepSec(0.4);
        info.drainHeal = Math.round(p.hp - hpV); info.drainDmg = Math.round(h0 - hp());
        if (!(info.drainHeal > 5)) bad.push('life drain healed ' + info.drainHeal);
        if (!(info.drainDmg > 0)) bad.push('life drain dealt no damage');
        // ---- void scream: fear
        qa.stepSec(8); regroup(); p.corruption = 10; qa.stepSec(1);
        qa.hold('KeyJ'); qa.step(50); qa.release('KeyJ'); qa.stepSec(0.8);
        if (!(p.cooldowns.scream > 0)) bad.push('hold attack did not scream');
        // ---- corruption takes over at 100
        p.takeover = null; p.dmgMul = 1; p.corruption = 98; p.hp = p.maxHp; p.cooldowns.lash = 0; regroup();
        qa.press('KeyK', 3); qa.stepSec(0.3);
        if (!p.takeover) bad.push('corruption 100 did not trigger the takeover (corruption ' + p.corruption.toFixed(1) + ')');
        const hpT = p.hp;
        qa.press('KeyR', 3); qa.stepSec(1);
        if (p.form !== 'void') bad.push('form swap worked during the takeover');
        qa.stepSec(3);
        info.selfDmg = Math.round(hpT - p.hp);
        if (!(p.hp < hpT) || p.hp < 1) bad.push('takeover self-damage wrong: ' + info.selfDmg);
        if (!(p.dmgMul > 1.3)) bad.push('takeover did not boost damage');
        qa.stepSec(5);
        if (p.takeover) bad.push('takeover never ended');
        if (Math.abs(p.corruption - 45) > 12) bad.push('corruption after takeover ' + p.corruption.toFixed(1));
        // ---- back to the Sentry lowers corruption
        qa.stepSec(1.5);
        if (p.form === 'void') { qa.press('KeyR', 3); qa.stepSec(1); }
        if (p.form !== 'sentry') bad.push('cannot return to the Sentry');
        const cs = p.corruption; p.cooldowns.blast = 0; regroup(); qa.press('KeyK', 3); qa.stepSec(0.5);
        if (!(p.corruption < cs)) bad.push('sentry power did not lower corruption');
        // ---- Million Suns, boss safe
        const boss = foes[0]; boss.isBoss = true; boss.maxHp = boss.hp = 5000; boss.superArmor = true;
        regroup(); qa.stepSec(1); const others = foes.slice(1); const o0 = others.reduce((s, e) => s + e.hp, 0);
        p.focus = 100; qa.press('KeyQ', 3); qa.stepSec(1);
        if (!p.ult) bad.push('ultimate did not start');
        qa.stepSec(5);
        if (p.ult) bad.push('Million Suns never ended');
        info.suns = Math.round(o0 - others.reduce((s, e) => s + e.hp, 0)); info.bossLoss = Math.round(5000 - boss.hp);
        if (!(info.suns > 200)) bad.push('Million Suns dealt only ' + info.suns);
        if (!(boss.alive && boss.hp > 4000)) bad.push('Million Suns nearly one-shot the boss: ' + boss.hp);
        // ---- Consume
        p.hp = p.maxHp; qa.press('KeyR', 3); qa.stepSec(1); regroup(); qa.stepSec(1); const o1 = others.reduce((s, e) => s + e.hp, 0); const b1 = boss.hp;
        p.focus = 100; p.corruption = 0; qa.press('KeyQ', 3); qa.stepSec(1.2);
        if (!p.ult || p.ult.type !== 'consume') bad.push('Consume did not start');
        qa.stepSec(7);
        if (p.ult) bad.push('Consume never ended');
        info.consume = Math.round(o1 - others.reduce((s, e) => s + e.hp, 0)); info.bossLoss2 = Math.round(b1 - boss.hp);
        if (!(info.consume > 100)) bad.push('Consume dealt only ' + info.consume);
        if (!(boss.alive && boss.hp > 4300)) bad.push('Consume nearly one-shot the boss: ' + boss.hp);
        if (!qa.finite(p.pos)) bad.push('NaN position');
        restore();
        return { bad, info };
      });
      c.assert(!r.bad.length, r.bad.join('; ') + ' ' + JSON.stringify(r.info));
      return JSON.stringify(r.info);
    },
  },
  {
    // Molecular manipulation on vehicles: lift a parked car with hold special, throw it, lift another and crush it with attack.
    name: 'power-sentry-car',
    async run(c) {
      const r = await c.ev(() => {
        const qa = window.qa, g = window.game, bad = [], info = {};
        qa.begin('sentry');
        const spot = qa.roadSpot(); qa.put(spot.x, spot.z, spot.yaw);
        const p = g.player; p.maxHp = p.hp = 99999;
        const stage = () => {
          const v = qa.stageCar('sedan', { clear: 40 });
          if (!v) return null;
          const dx = v.pos.x - p.pos.x, dz = v.pos.z - p.pos.z; p.yaw = Math.atan2(dx, dz); g.cam.recenter?.(p.yaw); qa.step(6);
          return v;
        };
        let v = stage();
        if (!v) return { bad: ['no car to stage'], info };
        qa.hold('KeyK'); qa.step(36);
        if (!p.manip.active || p.manip.kind !== 'car') bad.push('hold special did not lift the car (kind ' + p.manip.kind + ')');
        qa.step(20);
        info.liftY = +(v.pos.y - p.pos.y).toFixed(1);
        if (!(info.liftY > 1.5)) bad.push('car not lifted: ' + info.liftY);
        qa.release('KeyK'); qa.stepSec(0.3);
        if (!v.thrown && !v.wrecked) bad.push('release did not throw the car');
        qa.stepSec(3);
        if (!v.wrecked) bad.push('thrown car was not wrecked');
        if (v.held || v.thrown) bad.push('car flags stuck after the throw');
        // crush
        p.cooldowns.grab = 0; qa.stepSec(2);
        v = stage();
        if (!v) return { bad: bad.concat('no second car'), info };
        qa.hold('KeyK'); qa.step(36);
        if (!p.manip.active) bad.push('second lift failed');
        qa.press('KeyJ', 3); qa.release('KeyK'); qa.stepSec(1.5);
        if (p.manip.active) bad.push('crush left the lift active');
        if (!(v.wrecked || v.hp <= 0 || !v.active)) bad.push('crush did not destroy the car');
        if (v.held) bad.push('crushed car still flagged held');
        if (!qa.finite(p.pos)) bad.push('NaN position');
        return { bad, info };
      });
      c.assert(!r.bad.length, r.bad.join('; ') + ' ' + JSON.stringify(r.info));
      return JSON.stringify(r.info);
    },
  },
  {
    // Visual capture (only with --shots): the effects of both forms, written to tools/regress/shots/sentry-*.png
    name: 'sentry-shots',
    async run(c) {
      if (!c.args.shots) return 'skipped (pass --shots)';
      await c.ev(install);
      await c.ev(() => {
        const { qa, g, p } = window.qaPower('sentry'); window._sh = { qa, g, p };
        p.maxHp = p.hp = 5000; qa.stepSec(1);
      });
      const go = async (name, fn) => { await c.ev(fn); await c.shot(`sentry-${name}.png`); };
      await go('idle', () => { window._sh.qa.stepSec(0.5); });
      await go('blast', () => { const { qa } = window._sh; qa.press('KeyK', 3); qa.step(4); });
      await go('burst', () => { const { qa, p } = window._sh; qa.stepSec(1); p.cooldowns.burst = 0; qa.press('KeyE', 3); qa.step(12); });
      await go('fly', () => { const { qa } = window._sh; qa.stepSec(1); qa.hold('ShiftLeft'); qa.hold('KeyW'); qa.hold('AltLeft'); qa.step(100); });
      await go('suns', () => { const { qa, p } = window._sh; qa.release('AltLeft', 'KeyW', 'ShiftLeft'); qa.stepSec(2); p.focus = 100; qa.press('KeyQ', 3); qa.stepSec(1.7); });
      await go('nova', () => { const { qa } = window._sh; qa.stepSec(0.75); });
      await go('void', () => { const { qa, p } = window._sh; qa.stepSec(3); p.cooldowns.swap = 0; qa.press('KeyR', 3); qa.stepSec(1.2); });
      await go('cloud', () => { const { qa } = window._sh; qa.press('KeyE', 3); qa.stepSec(1.2); });
      await go('lash', () => { const { qa, p } = window._sh; p.cooldowns.lash = 0; qa.press('KeyK', 3); qa.step(8); });
      await go('consume', () => { const { qa, p } = window._sh; qa.stepSec(2); p.focus = 100; qa.press('KeyQ', 3); qa.stepSec(3); });
      await go('wheel', () => { const { qa } = window._sh; qa.hold('Tab'); qa.step(14); });
      await go('select', () => { const { qa, g } = window._sh; qa.release('Tab'); qa.step(5); g.enemies.reset?.(); g.hud.hideMenus?.(); g.state = 'menu'; g.hud._open('heroselect', { mode: 'browse' }); qa.step(3); g.hud._focus?.(11); qa.step(3); });
      return 'ok';
    },
  },
];
