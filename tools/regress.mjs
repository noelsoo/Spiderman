// Regression suite for Spider-Man: Symbiote City. Headless Chromium (software GL) driving the real game.
//   npm run build && npm run regress [-- --only=boot,vehicles --map=nyc|singapore --dist=dist]
// Frames are stepped manually (rendering stubbed) so checks are deterministic; a real render is only done
// where noted. Exit code is non-zero when any check fails. Checks live in tools/regress/checks.mjs.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, mkdirSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { extname, join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { ALL_CHECKS } from './regress/checks.mjs';
import { installQA } from './qa.mjs';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch {
  ({ chromium } = require(join(process.execPath, '../../lib/node_modules/playwright')));
}
const here = dirname(fileURLToPath(import.meta.url));
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, ...v] = a.replace(/^--/, '').split('='); return [k, v.length ? v.join('=') : true]; }));
const only = args.only ? String(args.only).split(',') : null;
const maps = args.map ? String(args.map).split(',') : ['nyc', 'singapore'];
const root = resolve(args.dist || join(here, '..', 'dist'));
if (!existsSync(join(root, 'index.html'))) { console.log('dist missing, building...'); execSync('npx vite build', { cwd: join(here, '..'), stdio: 'inherit' }); }
const shots = join(here, 'shots');
mkdirSync(shots, { recursive: true });

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.glb': 'model/gltf-binary', '.png': 'image/png' };
const server = createServer(async (req, res) => {
  const p = join(root, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
  try { const body = await readFile(p); res.writeHead(200, { 'content-type': types[extname(p)] || 'application/octet-stream' }); res.end(body); }
  catch { res.writeHead(404); res.end('nf'); }
}).listen(0);
const url = `http://localhost:${server.address().port}/index.html`;

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required', '--enable-precise-memory-info', '--js-flags=--expose-gc'] });

const results = [];
let failed = 0;
const COL = { pass: '\x1b[32m', fail: '\x1b[31m', dim: '\x1b[2m', off: '\x1b[0m' };

for (const map of maps) {
  const selected = ALL_CHECKS.filter((c) => (!only || only.includes(c.name)) && (!c.maps || c.maps.includes(map)));
  if (!selected.length) continue;
  console.log(`\n=== map: ${map} ===`);
  let page = null, errors = [];
  const consoleLog = [];
  const open = async (settings = null) => {
    if (page) await page.close().catch(() => {});
    page = await browser.newPage({ viewport: { width: 640, height: 360 } });
    page.setDefaultTimeout(600000);
    errors.length = 0;
    page.on('console', (m) => { const t = m.text(); consoleLog.push(t); if (m.type() === 'error' && !/Failed to load resource/.test(t)) errors.push(t); });
    page.on('crash', () => console.log('  !! page crashed'));
    page.on('pageerror', (e) => errors.push('pageerror: ' + String(e.stack || e).slice(0, 500)));
    page.on('response', (r) => { if (r.status() >= 400) errors.push(`HTTP ${r.status()} ${r.url()}`); });
    await page.addInitScript(({ s, map }) => {
      window.__FORCE_WORLD_QUALITY = 'low';
      window.__csp = []; document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI));
      try { if (!sessionStorage.getItem('qa-seeded')) { sessionStorage.setItem('qa-seeded', '1'); localStorage.clear(); localStorage.setItem('sm-settings', JSON.stringify({ quality: 'low', map, ...(s || {}) })); } } catch {}
    }, { s: settings, map });
    await page.goto(url);
    await page.waitForFunction(() => window.game && window.game.state === 'menu', null, { timeout: 180000 });
    await page.evaluate(installQA);
  };
  const ctx = {
    map, args,
    get page() { return page; },
    open,
    /** reload the page keeping localStorage (persistence checks) */
    reload: async () => {
      await page.reload();
      await page.waitForFunction(() => window.game && window.game.state === 'menu', null, { timeout: 180000 });
      await page.evaluate(installQA);
    },
    ev: (fn, arg) => page.evaluate(fn, arg),
    get errors() { return errors; },
    clearErrors: () => { errors.length = 0; },
    async pageErrors() { return [...errors, ...(await page.evaluate(() => window.qa?.errors ?? []).catch(() => []))]; },
    wait: (ms) => page.waitForTimeout(ms),
    shot: async (name) => { await page.evaluate(() => window.qa.renderOnce()); await page.screenshot({ path: join(shots, name), timeout: 180000 }); },
    log: (...a) => console.log(COL.dim + '    ' + a.join(' ') + COL.off),
    assert(cond, msg) { if (!cond) throw new Error(msg); },
    consoleLog,
  };
  await open();
  for (const c of selected) {
    const t0 = Date.now();
    let status = 'PASS', detail = '';
    const attempt = async (fresh) => {
      ctx.clearErrors();
      if (fresh) await open(c.settings || null);
      else await ctx.ev(() => { window.qa.errors.length = 0; });
      const r = await c.run(ctx);
      if (!c.allowErrors) {
        const errs = await ctx.pageErrors();
        if (errs.length) throw new Error('console/page errors: ' + [...new Set(errs)].slice(0, 4).map((e) => e.slice(0, 300)).join(' | '));
      }
      return r?.detail ?? (typeof r === 'string' ? r : '');
    };
    const msg = (e) => String(e.message || e).split('\n')[0].slice(0, 700);
    try { detail = await attempt(!!c.fresh); }
    catch (e1) {
      // Checks share one page, so state left by an earlier check can trip a later one. Retry once on a fresh page:
      // a real defect fails again, an order-dependent one passes and is flagged.
      try { detail = `${await attempt(true)} [passed on a fresh page; first run: ${msg(e1).slice(0, 160)}]`; }
      catch (e2) {
        status = 'FAIL'; detail = msg(e2); failed++;
        try { await open(); } catch (e3) { console.log('  reopen failed', e3.message); }   // clean page for the next check
      }
    }
    results.push({ map, name: c.name, status, detail });
    const colr = status === 'PASS' ? COL.pass : COL.fail;
    console.log(`${colr}${status}${COL.off} ${c.name} ${COL.dim}(${((Date.now() - t0) / 1000).toFixed(1)}s)${COL.off} ${detail}`);
  }
  await page.close().catch(() => {});
}
await browser.close();
server.close();
const total = results.length;
console.log(`\n${total - failed}/${total} checks passed${failed ? `, ${failed} FAILED` : ''}`);
process.exit(failed ? 1 : 0);
