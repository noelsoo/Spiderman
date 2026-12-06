// Movie-style helmet HUD overlay (Iron Man only): cyan corner brackets, edge tint, altitude / speed / power / heading readouts.
// Plain DOM, pointer-events none, styles injected as a <style> element (CSP allows inline styles). hide()/dispose() remove it.
const CSS = `
.imhud{position:fixed;inset:0;pointer-events:none;z-index:6;opacity:0;transition:opacity .25s;font:600 11px/1.3 ui-monospace,Menlo,Consolas,monospace;letter-spacing:.14em;color:#9fe8ff;text-shadow:0 0 6px rgba(80,200,255,.8)}
.imhud.on{opacity:1}
.imhud .edge{position:absolute;inset:0;box-shadow:inset 0 0 90px 10px rgba(40,150,220,.22),inset 0 0 0 2px rgba(120,220,255,.12);border-radius:26px}
.imhud i{position:absolute;width:46px;height:46px;border:0 solid rgba(160,235,255,.75)}
.imhud i.a{left:3vw;top:5vh;border-left-width:2px;border-top-width:2px}.imhud i.b{right:3vw;top:5vh;border-right-width:2px;border-top-width:2px}
.imhud i.c{left:3vw;bottom:5vh;border-left-width:2px;border-bottom-width:2px}.imhud i.d{right:3vw;bottom:5vh;border-right-width:2px;border-bottom-width:2px}
.imhud .l{position:absolute;left:5.2vw;top:50%;transform:translateY(-50%);text-align:left;opacity:.85}
.imhud .r{position:absolute;right:5.2vw;top:50%;transform:translateY(-50%);text-align:right;opacity:.85}
.imhud .t{position:absolute;left:50%;top:5.5vh;transform:translateX(-50%);opacity:.8}
.imhud b{font-size:15px;font-weight:700;display:block}
.imhud.boot{animation:imboot .6s steps(1) 1}
@keyframes imboot{0%{opacity:0}12%{opacity:1}22%{opacity:.1}34%{opacity:.9}46%{opacity:0}60%{opacity:1}72%{opacity:.3}100%{opacity:1}}
`;
export class HelmetHud {
  constructor() {
    this.el = null; this.t = 0; this._on = false; this.sig = '';
  }
  _build() {
    if (this.el || typeof document === 'undefined') return;
    const st = document.createElement('style'); st.textContent = CSS; st.dataset.imhud = '1';
    const el = document.createElement('div'); el.className = 'imhud';
    el.innerHTML = '<div class="edge"></div><i class="a"></i><i class="b"></i><i class="c"></i><i class="d"></i>'
      + '<div class="l">ALT<b data-k="alt">0 M</b>PWR<b data-k="pwr">100%</b></div><div class="r">SPD<b data-k="spd">0 KPH</b>SUIT<b data-k="suit">-</b></div><div class="t" data-k="hdg">N 000</div>';
    document.body.append(st, el);
    this.el = el; this.style = st;
    this.f = {}; el.querySelectorAll('[data-k]').forEach((n) => { this.f[n.dataset.k] = n; });
  }
  show(on = true) { this._build(); if (!this.el) return; this._on = on; this.el.classList.toggle('on', on); }
  boot() {
    this._build(); if (!this.el) return;
    this.el.classList.remove('boot'); void this.el.offsetWidth; this.el.classList.add('boot');
  }
  update(dt, hero) {
    if (!this.el || !this._on) return;
    this.t -= dt; if (this.t > 0) return; this.t = 0.1;
    const g = hero.game, d = (Math.round(((Math.atan2(g.cam.forward.x, -g.cam.forward.z) * 180) / Math.PI + 360) % 360));
    const alt = Math.max(0, Math.round(hero.pos.y - g.physics.heightAt(hero.pos.x, hero.pos.z, hero.pos.y + 0.6)));
    const txt = `${alt} M|${Math.round(hero.vel.length() * 3.6)} KPH|${Math.round((hero.energy / hero.energyMax) * 100)}%|${hero.suitName ?? ''}|${'NESW'[Math.round(d / 90) % 4]} ${String(d).padStart(3, '0')}`;
    if (txt === this.sig) return; this.sig = txt;
    const [a, s, p, n, h] = txt.split('|');
    this.f.alt.textContent = a; this.f.spd.textContent = s; this.f.pwr.textContent = p; this.f.suit.textContent = n.toUpperCase(); this.f.hdg.textContent = h;
  }
  dispose() { this.el?.remove(); this.style?.remove(); this.el = null; this.style = null; }
}
