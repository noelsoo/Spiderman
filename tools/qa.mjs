// Page-side helpers (window.qa). Kept in one function so it serialises into the page.
export function installQA() {
  const g = () => window.game;
  const qa = window.qa = {
    errors: [],
    /** step n frames at a fixed 60 Hz; rendering is stubbed. */
    step(n = 1, each) {
      const game = g();
      for (let i = 0; i < n; i++) { game.frame(); if (each) each(i); }
    },
    stepSec(s, each) { qa.step(Math.round(s * 60), each); },
    press(code, frames = 2) { const k = g().input.keys; k.add(code); qa.step(frames); k.delete(code); qa.step(1); },
    hold(...codes) { for (const c of codes) g().input.keys.add(c); },
    release(...codes) { if (!codes.length) g().input.keys.clear(); for (const c of codes) g().input.keys.delete(c); },
    mouse(b, on) { if (on) g().input.mouseButtons.add(b); else g().input.mouseButtons.delete(b); },
    begin(hero = 'spiderman', opts) {
      const game = g();
      game.hud.hideMenus?.(); game.state = 'menu';
      game.begin(hero, opts);
      game.input.keys.clear(); game.input.mouseButtons.clear();
      qa.step(3);
    },
    /** place the player on solid ground at x,z */
    put(x, z, yaw = 0, y) {
      const game = g(), p = game.player;
      const gy = y ?? game.physics.heightAt(x, z, 3);
      p.pos.set(x, gy + 0.05, z); p.vel.set(0, 0, 0); p.yaw = yaw;
      game.cam.recenter?.(yaw);
      qa.step(2);
    },
    /** a point on a road: position + heading of some moving AI traffic car near the anchor */
    roadSpot(minDist = 20) {
      const vs = g().vehicles;
      let best = null;
      for (const v of vs.list) {
        if (!v.active || v.reserve || v.wrecked || v.driver !== 'ai' || Math.abs(v.speed) < 2 || v.kind === 'bus') continue;
        if (!best || Math.abs(v.dist - 80) < Math.abs(best.dist - 80)) best = v;
      }
      if (!best) return null;
      return { x: best.pos.x, z: best.pos.z, yaw: best.yaw };
    },
    /** park a car of `kind` on a road with the player standing beside it (on the ground). Returns the car. */
    stageCar(kind = 'sedan', opts = {}) {
      const { ai = false, speed = 0, side = 3.2 } = opts;
      const game = g(), vs = game.vehicles;
      const spot = qa.roadSpot();
      if (!spot) return null;
      let v = vs.list.find((c) => c.active && !c.reserve && !c.wrecked && c.kind === kind && c.driver !== 'player' && Math.hypot(c.pos.x - spot.x, c.pos.z - spot.z) > 15);
      if (!v) {
        v = vs.list.find((c) => c.active && !c.reserve && !c.wrecked && c.kind !== 'bus' && c.kind !== 'police' && Math.hypot(c.pos.x - spot.x, c.pos.z - spot.z) > 15);
        vs._releaseModel(v); v.setKind(kind);
      }
      for (const o of vs.list) if (o !== v && o.active && !o.reserve && Math.hypot(o.pos.x - spot.x, o.pos.z - spot.z) < (opts.clear ?? 14)) { if (!vs._relocate(o)) vs._deactivate(o); }
      v.place(spot.x, spot.z, spot.yaw, speed);
      v.driver = ai ? 'ai' : null; v.ai = null; v.parked = !ai; v.asleep = !ai && speed === 0;
      if (ai) { vs._giveAI(v); v.driver = 'ai'; v.speed = speed; v.vel.set(Math.sin(v.yaw) * speed, 0, Math.cos(v.yaw) * speed); }
      v.hp = v.maxHp; v.invuln = 0;
      const sy = Math.sin(spot.yaw), cy = Math.cos(spot.yaw);
      const px = spot.x - cy * side, pz = spot.z + sy * side;   // to the car's left
      qa.put(px, pz, spot.yaw);
      return v;
    },
    /** Hero checks need a quiet street: put the player on a road, clear nearby cars and pause traffic. Call the returned restore() when done. */
    arena(hero) {
      const game = g(), vs = game.vehicles;
      qa.begin(hero);
      const spot = qa.roadSpot() ?? { x: game.player.pos.x, z: game.player.pos.z, yaw: 0 };
      for (const o of vs.list) if (o.active && !o.reserve && Math.hypot(o.pos.x - spot.x, o.pos.z - spot.z) < 70) { if (!vs._relocate(o)) vs._deactivate(o); }
      const vUpdate = vs.update, pUpdate = game.peds.update;
      vs.update = () => {}; game.peds.update = () => {};
      qa.put(spot.x, spot.z, spot.yaw);
      qa.step(20);
      return { spot, restore() { vs.update = vUpdate; game.peds.update = pUpdate; } };
    },
    finite(v) { return !!v && Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z); },
    snap() {
      const game = g(), p = game.player;
      return { state: game.state, hp: p?.hp, focus: p?.focus, pos: p ? [p.pos.x, p.pos.y, p.pos.z].map((v) => +v.toFixed(2)) : null, id: p?.id };
    },
  };
  // neutralise rendering + timing
  const game = g();
  game.renderer.setAnimationLoop(null);
  game.clock.getDelta = () => 1 / 60;
  qa._realRender = game.post.render.bind(game.post);
  game.post.render = () => {};
  qa.renderOnce = () => { game.post.render = qa._realRender; try { game.frame(); } finally { game.post.render = () => {}; } };
  window.addEventListener('error', (e) => qa.errors.push('window.onerror ' + e.message));
}

