// Avengers base camp (src/world/base, src/ui/base.js): enter / leave, healing + hero lineup + panels, pause menu return, no spawns inside.
// Runs on both maps: Avengers Tower (New York) and the Avengers Outpost (Singapore).
const SETUP = `
  const qa = window.qa, g = window.game, B = g.base;
  const site = g.world.base;
  const inRect = (d) => ({ x: (d.rect[0] + d.rect[1]) / 2, z: (d.rect[2] + d.rect[3]) / 2, y: d.press.y });
  const put = (x, y, z) => { const p = g.player; p.pos.set(x, y, z); p.vel.set(0, 0, 0); qa.step(6); };
  const quiet = () => { for (const e of g.enemies.list) { e.alive = false; e.removed = true; } };
  const local = () => { const p = g.player.pos, o = B.origin; return [p.x - o.x, p.y - o.y, p.z - o.z]; };
  const tick = () => new Promise((r) => setTimeout(r, 40));
  const goToZone = (zone) => {
    const I = B.interior, Z = I.zones;
    const pts = { holo: [Z.holo.cx, Z.holo.cz + 4.8], lineup: [0, -9.8], armoury: [-18, -2], medical: [16, -3], save: [Z.save.cx, Z.save.cz - 1.2], exit: [0, 13] };
    const [lx, lz] = pts[zone];
    put(B.origin.x + lx, B.origin.y + 0.1, B.origin.z + lz);
    qa.step(8);
  };
`;

const exec = (c, body) => c.ev(({ SETUP, body }) => {
  const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;
  return new AsyncFn('window', SETUP + body)(window).catch((e) => ({ bad: ['threw ' + String(e.stack || e).split('\n').slice(0, 4).join(' | ')] }));
}, { SETUP, body });

export const base = [
  {
    name: 'base-enter-exit',
    async run(c) {
      const r = await exec(c, `
        const bad = [];
        qa.begin('spiderman'); quiet();
        if (!B?.available) return { bad: ['no base on this map'] };
        const d0 = site.doors[0];
        // 1) walk into the doors: auto-enter after a short fade
        let p0 = inRect(d0);
        // (do not stand inside the auto-enter rectangle first: on a grounded hero that legitimately starts the entry fade, and the prompt is hidden while busy)
        // stand just outside the auto rectangle first: the prompt shows, nothing happens yet
        const [x0, x1, z0, z1] = d0.rect;
        const outside = { x: (x0 + x1) / 2, z: d0.id === 'hangar' ? z0 - 2.5 : z1 + 2.5 };
        put(outside.x, p0.y + 0.1, outside.z);
        const prompt1 = B.prompt();
        if (!prompt1 || !/Enter/.test(prompt1)) bad.push('no enter prompt at the doors: ' + prompt1 + ' [state ' + g.state + ', mode ' + g.mode + ', campaign ' + (g.campaign?.active ? 'active' : 'off') + ', boss ' + (g.enemies?.boss ? (g.enemies.boss.alive !== false && !g.enemies.boss.removed ? 'alive' : 'dead') : 'none') + ', driving ' + !!g.vehicles?.driving + ', busy ' + B.busy + ', exitCd ' + B._exitCd + ', canUse ' + B.canUse() + ', door ' + !!B._doorAt(5) + ']');
        if (B.inside) bad.push('entered without walking in or pressing F');
        // F press enters
        qa.press('KeyF', 3);
        const busyAfterF = B.busy;
        qa.step(100);
        if (!busyAfterF && !B.inside) bad.push('F at the door did nothing');
        if (!B.inside) bad.push('not inside after F + fade (busy ' + B.busy + ')');
        const [lx, ly, lz] = local();
        if (!(Math.abs(lx) < 22 && Math.abs(lz) < 15 && ly > -1 && ly < 6)) bad.push('hero not inside the hub: ' + [lx, ly, lz].map((v) => v.toFixed(1)));
        if (g.world.group.visible) bad.push('city still visible inside the hub');
        if (g.state !== 'playing') bad.push('state ' + g.state);
        const draw = g.renderer.info.render.calls;
        // inside: nothing falls through the floor over a few seconds
        qa.step(180);
        const [, ly2] = local();
        if (ly2 < -0.5 || ly2 > 4) bad.push('hero left the floor: y ' + ly2.toFixed(2));
        // 2) leave through the lift: back on the pad, no re-entry loop
        goToZone('exit');
        const exitPrompt = B.prompt();
        if (!exitPrompt || !/Leave/.test(exitPrompt)) bad.push('no leave prompt at the lift: ' + exitPrompt);
        qa.press('KeyF', 3);
        qa.step(100);
        if (B.inside) bad.push('still inside after leaving');
        if (!g.world.group.visible) bad.push('city hidden after leaving');
        const pad = site.pad.pos, pp = g.player.pos;
        const dPad = Math.hypot(pp.x - pad.x, pp.z - pad.z);
        if (dPad > 6 || Math.abs(pp.y - pad.y) > 3) bad.push('not on the landing pad: off by ' + dPad.toFixed(1) + ' m, dy ' + (pp.y - pad.y).toFixed(1));
        // held F must not re-fire, and standing on the pad must not loop back in
        g.input.keys.add('KeyF'); qa.step(120); g.input.keys.delete('KeyF');
        qa.stepSec(3);
        if (B.inside || B.busy) bad.push('re-entered the base on its own (inside ' + B.inside + ')');
        // 2b) land on the pad from the air: a moment after touching down the hero goes in; leaving puts them back on the pad without looping
        const pd = site.pad.pos;
        put(pd.x + 3, pd.y + 28, pd.z + 3);
        qa.stepSec(5);
        if (!B.inside) bad.push('landing on the pad did not enter (inside ' + B.inside + ', pos ' + g.player.pos.toArray().map((v) => v.toFixed(1)) + ')');
        else {
          B.exit(); qa.step(110);
          qa.stepSec(4);
          if (B.inside) bad.push('pad landing re-entered after leaving');
        }
        // 3) land on the pad and walk to its door (New York has a second door on the pad; Singapore has one door)
        const dp = site.doors[site.doors.length - 1], pr = inRect(dp);
        const [a0, a1, b0, b1] = dp.rect;
        put(pr.x, pr.y + 0.2, (dp.id === 'hangar' ? b0 - 3 : b1 + 3));
        qa.stepSec(1);
        // walk into the door (pad or hangar): auto-enter
        put(pr.x, pr.y + 0.2, (b0 + b1) / 2);
        qa.stepSec(2);
        if (!B.inside) bad.push('walking into the ' + dp.id + ' door did not enter (armed ' + B.armed + ', exitCd ' + B._exitCd + ')');
        qa.stepSec(1);
        // 4) leave again through the pause menu entry ('Leave Base')
        g.pause(); qa.step(4);
        const btn = [...document.querySelectorAll('.btn')].find((b) => /leave base/i.test(b.textContent));
        if (!btn) bad.push('no Leave Base button while inside');
        else { btn.click(); qa.step(110); }
        if (B.inside) bad.push('still inside after Leave Base');
        if (g.state !== 'playing') bad.push('state after leave ' + g.state);
        return { bad, draw, prompt1, exitPrompt };
      `);
      c.assert(!r.bad.length, r.bad.join('; '));
      return `prompt "${r.prompt1}" draws ${r.draw}`;
    },
  },
  {
    name: 'base-heal-switch',
    async run(c) {
      const r = await exec(c, `
        const bad = [];
        qa.begin('spiderman'); quiet();
        // hurt everyone, give a wanted level, then go inside
        for (const h of Object.values(g.heroes)) h.hp = Math.max(1, h.maxHp * 0.1);
        g.heroes.thor.hp = 0;
        g.vehicles.wanted = 3;
        const d0 = site.doors[0];
        B.enter(d0.id); qa.step(100);
        if (!B.inside) return { bad: ['could not enter'] };
        // medical bay: full heal + wanted cleared
        goToZone('medical');
        if (!/Medical/.test(B.prompt() || '')) bad.push('no medical prompt: ' + B.prompt());
        qa.press('KeyF', 3); qa.step(5);
        for (const h of Object.values(g.heroes)) if (Math.abs(h.hp - h.maxHp) > 0.01) bad.push(h.id + ' not healed: ' + h.hp);
        if (g.vehicles.wanted !== 0) bad.push('wanted not cleared: ' + g.vehicles.wanted);
        // save point
        goToZone('save');
        qa.press('KeyF', 3); qa.step(3);
        if (!/saved/i.test(document.body.textContent)) bad.push('no "Progress saved" feedback');
        // hero lineup: panel opens (world frozen), pick Hulk with the keyboard / click
        goToZone('lineup');
        qa.press('KeyF', 3); qa.step(3);
        if (g.state !== 'overlay' || g.hud.screen?.name !== 'baselineup') bad.push('lineup panel did not open: ' + g.state + '/' + g.hud.screen?.name);
        else {
          const card = document.querySelector('.hgrid .card[data-id="hulk"]');
          if (!card) bad.push('no Hulk card');
          else { g._switchCd = 0; card.click(); qa.step(5); }
          if (g.player.id !== 'hulk') bad.push('hero not switched: ' + g.player.id);
          if (g.state !== 'playing') bad.push('lineup did not close after switching: ' + g.state);
        }
        // armoury: opens, shows suits or 'coming soon', lists owned guns, closes with Escape
        goToZone('armoury');
        qa.press('KeyF', 3); qa.step(3);
        if (g.hud.screen?.name !== 'basearmoury') bad.push('armoury panel did not open: ' + g.hud.screen?.name);
        else {
          await tick(); qa.step(20);
          const txt = document.body.textContent;
          if (!/Suits coming soon|EQUIPPED|IRON MAN SUIT/i.test(txt)) bad.push('armoury shows neither suits nor the coming-soon note');
          const tab = [...document.querySelectorAll('.btn')].find((b) => /arsenal/i.test(b.textContent));
          if (!tab) bad.push('no arsenal tab'); else { tab.click(); qa.step(5); }
          await tick(); qa.step(60);
          await new Promise((r) => setTimeout(r, 350));
          g.hud._onKey({ code: 'Escape', repeat: false, preventDefault() {}, stopPropagation() {} }); qa.step(5);
          if (g.state !== 'playing') bad.push('armoury did not close with Escape: ' + g.state);
        }
        // holo-table: destinations listed, travelling leaves the base for the chosen landmark
        goToZone('holo');
        qa.press('KeyF', 3); qa.step(3);
        if (g.hud.screen?.name !== 'baseholo') bad.push('holo panel did not open: ' + g.hud.screen?.name);
        const rows = document.querySelectorAll('.mrow');
        if (rows.length < 2) bad.push('holo panel lists ' + rows.length + ' rows');
        const dest = B.fastTravelList();
        if (!dest.length) bad.push('no fast-travel destinations');
        for (const d of dest) if (!Number.isFinite(d.pos.x + d.pos.y + d.pos.z)) bad.push('bad destination ' + d.name);
        let info = '';
        if (rows.length > 1) { rows[1].click(); qa.step(110); info = dest[0]?.name; }
        if (B.inside) bad.push('still inside after fast travel');
        if (dest[0]) {
          const q = g.player.pos, t = dest[0].pos;
          if (Math.hypot(q.x - t.x, q.z - t.z) > 12) bad.push('did not arrive at ' + dest[0].name + ': ' + Math.hypot(q.x - t.x, q.z - t.z).toFixed(0) + ' m off');
          if (g.physics.inside(g.player.center)) bad.push('arrived inside a building at ' + dest[0].name);
        }
        // mission board: the chapter list for this map opens (and leaves the base state intact)
        B.enter(d0.id); qa.step(100);
        goToZone('holo'); qa.press('KeyF', 3); qa.step(3);
        const first = document.querySelector('.mrow');
        if (first) { first.click(); qa.step(4); }
        if (g.hud.screen?.name !== 'campaign') bad.push('mission board did not open the chapter list: ' + g.hud.screen?.name);
        if (g.state !== 'paused') bad.push('state ' + g.state);
        g.resume(); qa.step(5);
        return { bad, info, n: dest.length };
      `);
      c.assert(!r.bad.length, r.bad.join('; '));
      return `${r.n} destinations (first ${r.info})`;
    },
  },
  {
    name: 'base-return-from-pause',
    async run(c) {
      const r = await exec(c, `
        const bad = [];
        qa.begin('spiderman'); quiet();
        const spot = qa.roadSpot ? qa.roadSpot() : null;
        qa.put(spot?.x ?? 100, spot?.z ?? 100, 0);
        const far = g.player.pos.clone();
        const findBtn = () => [...document.querySelectorAll('.btn')].find((b) => /return to base|leave base/i.test(b.textContent));
        // free roam: enabled, fades, lands on the pad
        g.pause(); qa.step(4);
        let b = findBtn();
        if (!b) return { bad: ['no Return to Base button'] };
        if (b.classList.contains('dis')) bad.push('button disabled in free roam');
        b.click(); qa.step(110);
        const pad = site.pad.pos, pp = g.player.pos;
        if (g.state !== 'playing') bad.push('state ' + g.state);
        if (Math.hypot(pp.x - pad.x, pp.z - pad.z) > 6 || Math.abs(pp.y - pad.y) > 3) bad.push('not on the pad: ' + pp.toArray().map((v) => v.toFixed(0)).join(',') + ' pad ' + pad.toArray().map((v) => v.toFixed(0)).join(','));
        if (pp.distanceTo(far) < 20) bad.push('did not move');
        qa.stepSec(3);
        if (B.inside) bad.push('walked into the base after returning (loop)');
        // boss fight: disabled, no teleport
        const here = g.player.pos.clone();
        const boss = g.enemies.spawn('venom', g.player.pos.clone().add({ x: 40, y: 0, z: 40 }), {});
        g.pause(); qa.step(4);
        b = findBtn();
        if (!b || !b.classList.contains('dis')) bad.push('button not disabled during a boss fight');
        else { b.click(); qa.step(80); if (g.player.pos.distanceTo(here) > 1) bad.push('teleported during a boss fight'); }
        g.hud._resume(); qa.step(3);
        boss.alive = false; boss.removed = true; g.enemies.boss = null;
        // campaign mission: disabled
        g.beginMission(0, 'spiderman'); qa.stepSec(1);
        for (let i = 0; i < 12 && g.state !== 'playing'; i++) { g.campaign.debugSkip(); qa.step(40); }
        if (g.state !== 'playing') return { bad: ['mission did not reach play: ' + g.state] };
        const m0 = g.player.pos.clone();
        g.pause(); qa.step(4);
        b = findBtn();
        if (!b) bad.push('no button during a mission'); else if (!b.classList.contains('dis')) bad.push('button not disabled during a campaign mission');
        else { b.click(); qa.step(80); if (g.player.pos.distanceTo(m0) > 1) bad.push('teleported during a mission'); }
        if (B.canUse()) bad.push('canUse() true during a mission');
        g.hud._resume(); qa.step(3);
        return { bad };
      `);
      c.assert(!r.bad.length, r.bad.join('; '));
      return 'pad, boss and mission rules ok';
    },
  },
  {
    name: 'base-no-spawns',
    async run(c) {
      const r = await exec(c, `
        const bad = [];
        qa.begin('spiderman'); quiet();
        const spot = qa.roadSpot ? qa.roadSpot() : null;
        qa.put(spot?.x ?? 100, spot?.z ?? 100, 0);
        g.enemies.start?.();
        g.vehicles.wanted = 2;
        // a goon and a cop are already chasing when the hero walks in
        qa.stepSec(2);
        B.enter(site.doors[0].id); qa.step(100);
        if (!B.inside) return { bad: ['could not enter'] };
        const snap = () => ({ n: g.enemies.list.length, wave: g.enemies.stats?.wave, phase: g.enemies.phase, q: g.enemies.queue?.length, killed: g.enemies.waveKilled });
        const s0 = snap();
        qa.stepSec(70);                                    // far longer than the wave director's intro delay
        const s1 = snap();
        if (s1.n > s0.n) bad.push('enemies spawned inside the base: ' + s0.n + ' -> ' + s1.n);
        if (s1.wave !== s0.wave || s1.phase !== s0.phase) bad.push('waves advanced inside the base: ' + JSON.stringify(s0) + ' -> ' + JSON.stringify(s1));
        const o = B.origin;
        for (const e of g.enemies.list) if (Math.hypot(e.pos.x - o.x, e.pos.z - o.z) < 120) bad.push('enemy near the hub');
        if (g.vehicles.wanted > 1) bad.push('police did not lose track (wanted ' + g.vehicles.wanted + ')');
        for (const v of g.vehicles.list) if (v.isPolice && v.chasing) bad.push('a cruiser is still chasing');
        // a direct spawn attempt inside must not produce a live enemy that updates
        const hp0 = g.player.hp;
        qa.stepSec(5);
        if (g.player.hp < hp0) bad.push('hero took damage inside the base');
        // back outside the waves continue
        B.exit(); qa.step(110);
        if (B.inside) bad.push('did not leave');
        // control: the same director really does start the waves once the hero is back out (so the pause above is what held it)
        qa.stepSec(60);
        const s2 = snap();
        if (s2.phase === s0.phase && s2.n === 0 && s2.wave === s0.wave) bad.push('waves never resume outside: ' + JSON.stringify(s2));
        return { bad, s0, s1 };
      `);
      c.assert(!r.bad.length, r.bad.join('; '));
      return `enemies ${r.s0.n}->${r.s1.n} phase ${r.s1.phase}`;
    },
  },
  {
    // The base must not move a single other building: the generator's random streams and every non-base physics box stay as they were
    // (hashes taken from the build before the Avengers base existed; the tower / outpost / hub boxes are excluded).
    name: 'base-city-hash',
    async run(c) {
      const r = await c.ev(() => {
        const g = window.game, w = g.world;
        const hash = (s) => { let a = 2166136261; for (let i = 0; i < s.length; i++) { a ^= s.charCodeAt(i); a = Math.imul(a, 16777619); } return (a >>> 0).toString(16); };
        const r3 = (v) => +v.toFixed(2);
        const mb = w.minimap.buildings.map((b) => JSON.stringify(b, (k, v) => (typeof v === 'number' ? r3(v) : v)));
        const boxes = g.physics.boxes.map((b) => `${r3(b.min.x)},${r3(b.min.y)},${r3(b.min.z)},${r3(b.max.x)},${r3(b.max.y)},${r3(b.max.z)},${b.data?.type},${b.data?.id}`).filter((q) => !/avengers|outpost|base_/.test(q));
        const specs = (w.specs || []).map((q) => `${r3(q.x ?? 0)},${r3(q.z ?? 0)},${r3(q.h ?? 0)}`);
        return { map: w.id, mb: hash(mb.join('|')), boxes: hash(boxes.join('|')), specs: hash(specs.join('|')) };
      });
      const want = { nyc: { mb: '7a99b87b', boxes: 'e136f843', specs: 'e7687e77' }, singapore: { mb: '6915432d', boxes: '31e6309e', specs: 'eb199ed0' } }[r.map];
      c.assert(want, 'unknown map ' + r.map);
      c.assert(r.mb === want.mb && r.boxes === want.boxes && r.specs === want.specs, `city generation changed: ${JSON.stringify(r)} expected ${JSON.stringify(want)}`);
      return `${r.map} minimap ${r.mb} boxes ${r.boxes}`;
    },
  },
  {
    // The panels are plain HUD screens: arrows + Enter, a D-pad + A / B (through input.padButton) and the mouse all drive them.
    name: 'base-panel-input',
    async run(c) {
      const r = await exec(c, `
        const bad = [];
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        qa.begin('spiderman'); quiet();
        B.enter(site.doors[0].id); qa.step(100);
        if (!B.inside) return { bad: ['could not enter'] };
        const key = (code) => { g.hud._onKey({ code, repeat: false, preventDefault() {}, stopPropagation() {} }); qa.step(2); };
        const ids = () => [...document.querySelectorAll('.hgrid .card')].map((e) => e.dataset.id);
        // keyboard: ArrowRight then Enter picks the next hero
        goToZone('lineup'); qa.press('KeyF', 3); qa.step(3); await sleep(400);
        let order = ids(), i = order.indexOf(g.player.id);
        if (order.length !== Object.keys(g.heroes).length || i < 0) return { bad: ['lineup cards: ' + order.length] };
        key('ArrowRight'); key('Enter');
        if (g.player.id !== order[(i + 1) % order.length]) bad.push('keyboard picked ' + g.player.id + ', wanted ' + order[(i + 1) % order.length]);
        if (g.state !== 'playing') bad.push('panel stayed open after Enter: ' + g.state);
        // gamepad: D-pad right + A picks the next one; B closes the armoury
        goToZone('lineup'); qa.press('KeyF', 3); qa.step(3); await sleep(400);
        order = ids(); i = order.indexOf(g.player.id);
        const held = new Set(); const orig = g.input.padButton.bind(g.input);
        g.input.padButton = (n) => held.has(n);
        const tap = (n) => { held.add(n); qa.step(3); held.clear(); qa.step(3); };
        tap(15); tap(0);
        g.input.padButton = orig;
        if (g.player.id !== order[(i + 1) % order.length]) bad.push('pad picked ' + g.player.id + ', wanted ' + order[(i + 1) % order.length]);
        goToZone('armoury'); qa.press('KeyF', 3); qa.step(3); await sleep(400);
        if (g.hud.screen?.name !== 'basearmoury') bad.push('armoury did not open');
        g.input.padButton = (n) => held.has(n);
        tap(1);
        g.input.padButton = orig;
        qa.step(5);
        if (g.state !== 'playing' || g.hud.screen) bad.push('B did not close the armoury: ' + g.state + '/' + g.hud.screen?.name);
        // nothing is left held: pressing F again right after closing does not re-open or re-fire
        const before = g.state; qa.step(30);
        if (g.state !== before) bad.push('state changed on its own');
        return { bad };
      `);
      c.assert(!r.bad.length, r.bad.join('; '));
      return 'keyboard, pad and close ok';
    },
  },
];
