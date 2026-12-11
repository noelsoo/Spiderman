// Run a script inside the loaded game page (window.game, window.qa available) and print its JSON result.
//   node tools/pageeval.mjs --file=script.js [--map=nyc|singapore] [--quality=low] [--dist=dist] [--shots=outdir]
// The file is the BODY of an async function; `return` a JSON-serialisable value. `shot(name)` is available: renders once and saves a screenshot.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import { extname, join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { installQA } from './qa.mjs';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(join(process.execPath, '../../lib/node_modules/playwright'))); }
const here = dirname(fileURLToPath(import.meta.url));
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, ...v] = a.replace(/^--/, '').split('='); return [k, v.length ? v.join('=') : true]; }));
const root = resolve(args.dist || join(here, '..', 'dist'));
const quality = args.quality || 'low';
const body = await readFile(String(args.file), 'utf8');
const shots = args.shots ? resolve(String(args.shots)) : null;
if (shots) mkdirSync(shots, { recursive: true });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
const server = createServer(async (req, res) => {
  const p = join(root, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
  try { const b = await readFile(p); res.writeHead(200, { 'content-type': types[extname(p)] || 'application/octet-stream' }); res.end(b); } catch { res.writeHead(404); res.end('nf'); }
}).listen(0);
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--enable-precise-memory-info', '--js-flags=--expose-gc'] });
for (const map of String(args.map || 'nyc').split(',')) {
  const page = await browser.newPage({ viewport: { width: Number(args.w || 640), height: Number(args.h || 360) } });
  page.setDefaultTimeout(900000);
  page.on('pageerror', (e) => console.log('pageerror', String(e).slice(0, 300)));
  page.on('console', (m) => { if (m.type() === 'error' || /^\[eval\]/.test(m.text())) console.log('console:', m.text().slice(0, 300)); });
  await page.addInitScript(({ map, quality }) => { window.__FORCE_WORLD_QUALITY = quality; localStorage.clear(); localStorage.setItem('sm-settings', JSON.stringify({ quality, map })); }, { map, quality });
  await page.goto(`http://localhost:${server.address().port}/index.html`);
  await page.waitForFunction(() => window.game && window.game.state === 'menu', null, { timeout: 180000 });
  await page.evaluate(installQA);
  await page.exposeFunction('__saveShot', async (name) => { await page.screenshot({ path: join(shots || '.', name), timeout: 180000 }); return true; });
  const fn = `(async () => { const shot = async (name) => { window.qa.renderOnce(); await window.__saveShot(name); }; ${body} })()`;
  const r = await page.evaluate(fn);
  console.log(`--- ${map}`); console.log(JSON.stringify(r, null, 1));
  await page.close();
}
await browser.close(); server.close();
