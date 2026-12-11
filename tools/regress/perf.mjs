// perf-budget and world-structure checks. Page-side code comes from tools/perf/*.mjs (serialised into the page).
import { installProbe, summarise, runRoute } from '../perf/probe.mjs';
import { scanWorld } from '../perf/structure.mjs';

// Known, intentional findings of the scan (Marina Bay Sands curved hull segments and the mall block overlap the tower on purpose,
// the pond prop dips below ground). A new bug raises a count above these.
const BASELINE = { nyc: { overlapBuildings: 0, floating: 0, sunken: 0, enclosed: 0 }, singapore: { overlapBuildings: 49, floating: 37, sunken: 1, enclosed: 0 } };
// CPU budget for game.frame() (render stubbed) on the scripted route: 5 s swing, 5 s fight with 10 goons, 5 s walking through traffic.
const BUDGET = { p95: 12, hitch: 150 };   // ms on a quiet machine (which measures p95 3 to 8 ms); scaled by the measured CPU contention below

export const perf = [
  {
    name: 'perf-budget',
    fresh: true,
    async run(c) {
      // CPU contention probe: the same fixed loop timed before, during and after; (median / best) says how much slower than a quiet core we ran
      const cal = () => { const t = []; for (let i = 0; i < 25; i++) { const a = performance.now(); let x = 0; for (let k = 0; k < 400000; k++) x += k % 7; t.push(performance.now() - a + x * 0); } t.sort((p, q) => p - q); return [t[0], t[22]]; };
      const [best0, med0] = await c.ev(cal);
      await c.ev(installProbe);
      const info = await c.ev(runRoute, { swing: 5, fight: 5, traffic: 5 });
      const r = await c.ev(summarise, { skip: 30 });
      const [best1, med1] = await c.ev(cal);
      const scale = Math.min(14, Math.max(1, ((med0 + med1) / 2) / Math.min(best0, best1)));
      const t = r.rows.t;
      c.log(`contention x${scale.toFixed(1)}; frame p50 ${t.p50.toFixed(1)} p95 ${t.p95.toFixed(1)} max ${t.max.toFixed(0)} ms, alloc ${r.allocKBperFrame.toFixed(0)} KB/frame, cars ${info.cars} peds ${info.peds}`);
      c.assert(t.p95 <= BUDGET.p95 * scale, `CPU frame p95 ${t.p95.toFixed(1)} ms over budget ${(BUDGET.p95 * scale).toFixed(0)} ms`);
      c.assert(t.max <= BUDGET.hitch * scale, `hitch of ${t.max.toFixed(0)} ms (budget ${(BUDGET.hitch * scale).toFixed(0)}): ${JSON.stringify(r.worst[0])}`);
      return `p95 ${t.p95.toFixed(1)} ms, max ${t.max.toFixed(0)} ms`;
    },
  },
  {
    name: 'world-structure',
    async run(c) {
      const r = await c.ev(scanWorld);
      const base = BASELINE[c.map === 'singapore' ? 'singapore' : 'nyc'];
      c.assert(!r.bad.length, `invalid boxes: ${r.bad.slice(0, 4)}`);
      c.assert(!r.spawnInside, 'spawn point is inside a collision box');
      for (const k of Object.keys(base)) c.assert(r[k] <= base[k], `${k}: ${r[k]} (baseline ${base[k]}) e.g. ${JSON.stringify(r.ex[k === 'overlapBuildings' ? 'overlap' : k]?.[0])}`);
      return `${r.boxes} boxes, overlaps ${r.overlapBuildings}, floating ${r.floating}, sunken ${r.sunken}, enclosed ${r.enclosed}/${r.samples}`;
    },
  },
];
