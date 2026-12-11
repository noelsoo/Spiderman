// CPU frame-cost profiler.  npm run build && node tools/perf.mjs [--map=nyc,singapore] [--quality=low|high] [--secs=20] [--dist=dist] [--json=out.json]
// Steps the real game.frame() (render stubbed) through a scripted route and prints ms per frame per subsystem.
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { extname, join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { installProbe, summarise, runRoute, sceneStats } from './perf/probe.mjs';
import { installQA } from './qa.mjs';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(join(process.execPath, '../../lib/node_modules/playwright'))); }
const here = dirname(fileURLToPath(import.meta.url));
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, ...v] = a.replace(/^--/, '').split('='); return [k, v.length ? v.join('=') : true]; }));
const maps = args.map ? String(args.map).split(',') : ['nyc', 'singapore'];
const quality = args.quality || 'low';
const secs = Number(args.secs || 20);
const root = resolve(args.dist || join(here, '..', 'dist'));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
const server = createServer(async (req, res) => {
  const p = join(root, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
  try { const body = await readFile(p); res.writeHead(200, { 'content-type': types[extname(p)] || 'application/octet-stream' }); res.end(body); } catch { res.writeHead(404); res.end('nf'); }
}).listen(0);
const url = `http://localhost:${server.address().port}/index.html`;
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--enable-precise-memory-info', '--js-flags=--expose-gc'] });
const out = {};
for (const map of maps) {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  page.setDefaultTimeout(900000);
  page.on('pageerror', (e) => console.log('pageerror', String(e).slice(0, 300)));
  await page.addInitScript(({ map, quality }) => {
    window.__FORCE_WORLD_QUALITY = quality;
    localStorage.clear(); localStorage.setItem('sm-settings', JSON.stringify({ quality, map }));
  }, { map, quality });
  await page.goto(url);
  await page.waitForFunction(() => window.game && window.game.state === 'menu', null, { timeout: 180000 });
  await page.evaluate(installQA);
  await page.evaluate(installProbe);
  console.log(`\n--- ${map} menu scene stats`, JSON.stringify(await page.evaluate(sceneStats)));
  let cdp = null;
  if (args.cpuprof || args.heap) {
    cdp = await page.context().newCDPSession(page);
    if (args.cpuprof) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 }); await cdp.send('Profiler.start'); var clk0 = await page.evaluate(() => performance.now()); }
    if (args.heap) { await cdp.send('HeapProfiler.enable'); await cdp.send('HeapProfiler.startSampling', { samplingInterval: 4096, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true }); }
  }
  const info = await page.evaluate(runRoute, { swing: secs, fight: secs, traffic: secs, renderEvery: Number(args.render || 0) });
  const tops = (nodes, valueOf, n = 28) => {
    const agg = new Map();
    for (const nd of nodes) { const cf = nd.callFrame; const k = `${cf.functionName || '(anon)'} ${cf.url.split('/').pop()}:${cf.lineNumber + 1}`; agg.set(k, (agg.get(k) || 0) + valueOf(nd)); }
    return [...agg.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
  };
  if (cdp && args.cpuprof) {
    const { profile } = await cdp.send('Profiler.stop');
    if (args.hitch) {
      // aggregate the samples that fall inside frames longer than --hitch ms: what is running during the hitches
      const thr = Number(args.hitch), frames = await page.evaluate(() => window.__probe.frames.map((f) => [f.ts, f.t, f.phase]));
      const byId = new Map(profile.nodes.map((n) => [n.id, n])); const parent = new Map();
      for (const n of profile.nodes) for (const c of n.children || []) parent.set(c, n.id);
      const wins = frames.filter((f) => f[1] > thr).map((f) => [f[0], f[0] + f[1], f[1], f[2]]);
      const selfT = new Map(), incT = new Map(); let tt = profile.startTime / 1000, tot = 0;
      // map profiler clock to page clock: first sample time ~ clk0
      const off = clk0 - profile.startTime / 1000;
      profile.samples.forEach((id, i) => {
        tt += (profile.timeDeltas[i] || 0) / 1000; const pt = tt + off;
        if (!wins.some((w) => pt >= w[0] && pt <= w[1])) return;
        const d = (profile.timeDeltas[i + 1] || 200) / 1000; tot += d;
        const nm = (n) => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').pop()}:${n.callFrame.lineNumber + 1}`;
        const n0 = byId.get(id); const k0 = nm(n0); selfT.set(k0, (selfT.get(k0) || 0) + d);
        const seen = new Set(); for (let cur = id; cur; cur = parent.get(cur)) { const k = nm(byId.get(cur)); if (!seen.has(k)) { seen.add(k); incT.set(k, (incT.get(k) || 0) + d); } }
      });
      console.log(`\n-- hitch frames > ${thr} ms: ${wins.length} frames, ${tot.toFixed(0)} ms sampled`);
      for (const w of wins.slice(0, 12)) console.log(`   frame ${w[2].toFixed(0)} ms in ${w[3]}`);
      console.log('   self:'); for (const [k, v] of [...selfT.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14)) console.log(`   ${v.toFixed(0).padStart(7)} ms  ${k}`);
      console.log('   inclusive:'); for (const [k, v] of [...incT.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40)) console.log(`   ${v.toFixed(0).padStart(7)} ms  ${k}`);
    }
    const dt = new Map(); const dts = profile.timeDeltas; profile.samples.forEach((id, i) => dt.set(id, (dt.get(id) || 0) + (dts[i] || 0)));
    const total = [...dt.values()].reduce((a, b) => a + b, 0);
    console.log(`\n-- CPU self time top (${map}), total ${(total / 1000).toFixed(0)} ms`);
    for (const [k, v] of tops(profile.nodes, (nd) => dt.get(nd.id) || 0)) console.log(`   ${(v / 1000).toFixed(0).padStart(7)} ms  ${k}`);
  }
  if (cdp && args.heap) {
    const { profile } = await cdp.send('HeapProfiler.stopSampling');
    const all = []; const walk = (n) => { all.push(n); n.children.forEach(walk); }; walk(profile.head);
    console.log(`\n-- allocation sampling top (${map}) (bytes, includes long-lived)`);
    for (const [k, v] of tops(all, (nd) => nd.selfSize)) console.log(`   ${(v / 1048576).toFixed(1).padStart(7)} MB  ${k}`);
  }
  const res = {};
  for (const ph of [null, 'swing', 'fight', 'traffic']) res[ph || 'all'] = await page.evaluate(summarise, { phase: ph, skip: 0 });
  out[map] = { info, res };
  console.log(`\n=== ${map} (${quality}) ${JSON.stringify(info)} ===`);
  for (const ph of ['all', 'swing', 'fight', 'traffic']) {
    const r = res[ph];
    console.log(`-- phase ${ph}: ${r.n} frames, >33ms ${r.over33}, >50ms ${r.over50}, >100ms ${r.over100}, gc~${r.gcEvents}, total>50ms ${r.over50r ?? '-'}, total>100ms ${r.over100r ?? '-'}, alloc ${r.allocKBperFrame.toFixed(1)} KB/frame, heap ${r.heapMB.toFixed(0)} MB`);
    const rows = Object.entries(r.rows).filter(([, v]) => v.p95 > 0.02 || v.mean > 0.02).sort((a, b) => b[1].p95 - a[1].p95);
    for (const [k, v] of rows) console.log(`   ${k.padEnd(20)} mean ${v.mean.toFixed(2).padStart(6)}  p50 ${v.p50.toFixed(2).padStart(6)}  p95 ${v.p95.toFixed(2).padStart(6)}  max ${v.max.toFixed(1).padStart(6)}`);
    if (ph === 'all') console.log('   worst: ' + r.worst.map((w) => `#${w.frame} ${w.ms}ms ${w.phase}/${w.top}`).join('; '));
  }
  await page.close();
}
if (args.json) await writeFile(String(args.json), JSON.stringify(out, null, 1));
await browser.close(); server.close();
