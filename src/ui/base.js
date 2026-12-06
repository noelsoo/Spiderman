// Base camp UI: the panels behind the Avengers base stations (hero lineup, armoury, mission table), the fade used for entering and
// leaving, and the pause menu's "Return to Base" entry. Installed into the HUD class the same way as campaign-ui.js, so the panels
// are ordinary HUD screens: keyboard (arrows / WASD, Enter, Esc), mouse and gamepad (D-pad / left stick, A / B) all work through the
// HUD's own menu input. The world is frozen while a panel is open (game.openOverlay).
import './base.css';
import { WEAPON_BY_ID } from '../weapons/defs.js';

// Optional Iron Man suit catalogue (another module, may not exist yet): found at build time with a glob so a missing file is not an error.
const SUIT_MODULES = import.meta.glob('../models/ironman_suits.js');

export function installBaseUI(HUD, { ORDER, HERO_INFO, EMBLEM, esc }) {
  const P = HUD.prototype;
  const cssCol = (c, fb = '#e8213a') => (typeof c === 'number' ? `#${c.toString(16).padStart(6, '0')}` : (typeof c === 'string' && c ? c : fb));

  // ------------------------------------------------------------------ fade + pause menu entry
  P.baseFade = function (a) {
    let el = this._bfade;
    if (!el) { el = document.createElement('div'); el.className = 'bfade'; this.root.appendChild(el); this._bfade = el; }
    el.style.opacity = String(Math.max(0, Math.min(1, a)));
  };

  /** Pause menu entry: { label, enabled, reason } or null when the map has no base. */
  P.baseButton = function () {
    const b = this.game.base;
    if (!b?.available) return null;
    const why = b.blockReason();
    return { label: b.inside ? 'Leave Base' : 'Return to Base', enabled: !why, reason: why };
  };

  // ------------------------------------------------------------------ opening a panel (modal: the world is frozen behind it)
  P.openBasePanel = function (kind) {
    const g = this.game;
    const h = {
      update: () => !!this.screen && this.screen.name.startsWith('base'),
      onClose: () => { if (this.screen && this.screen.name.startsWith('base')) this.hideMenus(); },
    };
    if (!g.openOverlay(h)) return false;
    this.stack = [];
    g.input.consume?.('interact');
    this._open(`base${kind}`);
    g.audio?.play?.('ui_select');
    return true;
  };
  P._baseClose = function () { this.game.audio?.play?.('ui_back'); this.hideMenus(); };

  const closeBtn = (self, scr, row) => { const b = self._btn(scr, 'Close', () => self._baseClose()); row.appendChild(b); return b; };
  const hdr = (title, sub) => `<h2>${esc(title)}</h2><div class="hsub">${sub}</div>`;
  /** 2D grid navigation over `n` cards in `.hgrid`, then the button row below */
  const gridNav = (self, scr, grid, n) => {
    scr.nav = (dir) => {
      const COLS = Math.max(1, getComputedStyle(grid).gridTemplateColumns.split(' ').length), ROWS = Math.ceil(n / COLS), i = scr.index;
      if (i >= n) { if (dir === 'up') self._focus(Math.min(n - 1, (ROWS - 1) * COLS + (self._bcol ?? 0))); else if (dir === 'left' || dir === 'right') { const k = scr.items.length - n; self._focus(n + (i - n + (dir === 'left' ? -1 : 1) + k) % k); } return true; }
      const col = i % COLS, row = (i / COLS) | 0, rowLen = (r) => Math.min(COLS, n - r * COLS);
      self._bcol = col;
      if (dir === 'left') self._focus(row * COLS + (col + rowLen(row) - 1) % rowLen(row));
      else if (dir === 'right') self._focus(row * COLS + (col + 1) % rowLen(row));
      else if (dir === 'up') { if (row > 0) self._focus(i - COLS); else self._focus(scr.items.length - 1); }
      else if (dir === 'down') { if (row < ROWS - 1) self._focus(Math.min(n - 1, i + COLS)); else self._focus(n); }
      return true;
    };
  };

  // ------------------------------------------------------------------ hero lineup: switch to any hero
  P._build_baselineup = function (scr) {
    const g = this.game;
    scr.el.innerHTML = `<div class="hsel bpanel">${hdr('Hero Lineup', 'Pick who goes back out. Heroes at 0 health need the medical bay first.')}
      <div class="hbody"><div class="hgrid"></div><div class="hdet" data-r="hdet"></div></div><div class="note" data-r="note"></div><div class="btnrow"></div></div>`;
    const grid = scr.el.querySelector('.hgrid'), det = scr.el.querySelector('[data-r="hdet"]'), note = scr.el.querySelector('[data-r="note"]');
    scr.onBack = () => this._baseClose();
    const paint = (id) => {
      const info = HERO_INFO[id], h = g.heroes?.[id];
      const hp = h ? Math.max(0, Math.round((h.hp / h.maxHp) * 100)) : 0;
      det.style.setProperty('--c', info.color);
      det.innerHTML = `<div class="hd-top"><i class="pt">${EMBLEM[id]}</i><div><small>${g.player?.id === id ? 'ON DUTY' : hp <= 0 ? 'DOWN' : 'READY'}</small><h3>${esc(h?.name || info.name)}</h3></div></div>
        <div class="bhp"><span>HEALTH</span><b><i style="width:${hp}%"></i></b><em>${hp}%</em></div>
        <ul>${info.powers.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>`;
    };
    ORDER.forEach((id) => {
      const info = HERO_INFO[id], h = g.heroes?.[id];
      const hp = h ? Math.max(0, h.hp / h.maxHp) : 0;
      const c = document.createElement('div');
      c.className = `card${g.player?.id === id ? ' cur' : ''}${hp <= 0 ? ' down' : ''}`; c.dataset.id = id;
      c.style.setProperty('--c', info.color || cssCol(h?.color));
      c.innerHTML = `${g.player?.id === id ? '<em class="recb">ON DUTY</em>' : hp <= 0 ? '<em class="recb dn">DOWN</em>' : ''}<div class="pt">${EMBLEM[id]}</div><div class="ct"><h3>${esc(h?.name || info.name)}</h3><div class="bhp mini"><b><i style="width:${Math.round(hp * 100)}%"></i></b></div></div>`;
      grid.appendChild(c);
      this._item(scr, c, {
        onFocus: () => paint(id),
        act: () => {
          if (g.player?.id === id) { note.textContent = `${info.name} is already on duty.`; return; }
          if (hp <= 0) { note.textContent = `${info.name} is down. Use the medical bay first.`; g.audio?.play?.('ui_back'); return; }
          g._switchCd = 0;
          if (g.switchHero(id)) this._baseClose(); else note.textContent = 'Cannot switch right now.';
        },
      });
    });
    closeBtn(this, scr, scr.el.querySelector('.btnrow'));
    gridNav(this, scr, grid, ORDER.length);
    const i = ORDER.indexOf(g.player?.id);
    scr.index = i >= 0 ? i : 0;
  };

  // ------------------------------------------------------------------ armoury: Iron Man suits + the guns you carry (read-only)
  P._baseLoadSuits = function () {
    if (this._suitsP) return this._suitsP;
    this._suitsP = (async () => {
      try {
        const load = Object.values(SUIT_MODULES)[0];
        if (!load) return null;
        const m = await load();
        return Array.isArray(m?.SUITS) && m.SUITS.length ? m.SUITS : null;
      } catch { return null; }
    })();
    return this._suitsP;
  };

  const statBars = (stats, c) => {
    if (!stats) return '';
    let rows = [];
    if (Array.isArray(stats)) rows = stats.map((v, i) => [typeof v === 'object' ? (v.label ?? v.name ?? `Stat ${i + 1}`) : `Stat ${i + 1}`, typeof v === 'object' ? (v.value ?? v.v) : v]);
    else if (typeof stats === 'object') rows = Object.entries(stats);
    rows = rows.filter(([, v]) => typeof v === 'number' || typeof v === 'string');
    if (!rows.length) return '';
    const nums = rows.filter(([, v]) => typeof v === 'number').map(([, v]) => v);
    const mx = Math.max(0, ...nums), div = mx <= 1 ? 1 : mx <= 5 ? 5 : mx <= 10 ? 10 : 100;
    return `<div class="hd-stats" style="--c:${c}">${rows.map(([k, v]) => (typeof v === 'number'
      ? `<div><span>${esc(String(k))}</span><b>${[0, 1, 2, 3, 4].map((n) => `<i class="${n < Math.round((v / div) * 5) ? 'on' : ''}"></i>`).join('')}</b></div>`
      : `<div><span>${esc(String(k))}</span><em class="bval">${esc(String(v))}</em></div>`)).join('')}</div>`;
  };

  P._build_basearmoury = function (scr) {
    const g = this.game, tab = scr.data?.tab || 'suits';
    scr.onBack = () => this._baseClose();
    scr.el.innerHTML = `<div class="hsel bpanel">${hdr('Armoury', tab === 'suits' ? 'Choose the Iron Man suit you fly out in.' : 'The guns and gadgets you are carrying. Buy more at a Stark Armory shop.')}
      <div class="hbody"><div class="hgrid bl" data-r="list"></div><div class="hdet" data-r="hdet"></div></div><div class="note" data-r="note"></div><div class="btnrow"></div></div>`;
    const list = scr.el.querySelector('[data-r="list"]'), det = scr.el.querySelector('[data-r="hdet"]'), note = scr.el.querySelector('[data-r="note"]'), row = scr.el.querySelector('.btnrow');
    const tabs = [['suits', 'Iron Man Suits'], ['arsenal', 'Arsenal']];
    const nCards = { n: 0 };
    const finish = () => {
      for (const [k, label] of tabs) {
        const b = this._btn(scr, label, () => { if (k !== tab) this._open('basearmoury', { tab: k }); });
        if (k === tab) b.classList.add('cur');
        row.appendChild(b);
      }
      closeBtn(this, scr, row);
      gridNav(this, scr, list, nCards.n);
      const first = Math.max(0, scr.index);
      scr.index = nCards.n ? Math.min(first, nCards.n - 1) : 0;
      this._focus(scr.index, true);
    };
    if (tab === 'arsenal') {
      const w = g.weapons, owned = w?.owned ? [...w.owned.entries()] : [];
      const defs = owned.map(([id]) => WEAPON_BY_ID[id] ?? { id, name: String(id).toUpperCase(), desc: '' });
      const stOf = (id) => w?.owned?.get?.(id);
      if (!owned.length) {
        det.innerHTML = '<div class="hd-top"><div><small>EMPTY</small><h3>Nothing carried</h3></div></div><p class="bdesc">You are not carrying any guns yet. Visit a Stark Armory shop in the city to buy some.</p>';
        list.innerHTML = '<div class="bempty">No guns or gadgets yet</div>';
      } else {
        defs.forEach((d) => {
          const st = stOf(d.id), eq = w?.equipped?.id === d.id;
          const c = document.createElement('div');
          c.className = 'card'; c.style.setProperty('--c', '#ffb04a');
          c.innerHTML = `${eq ? '<em class="recb">EQUIPPED</em>' : ''}<div class="pt"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10h13l3 2v2h-5l-1 4h-3l1-4H3z"/></svg></div><div class="ct"><h3>${esc(d.name)}</h3><ul><li>${st ? (d.noClip ? `x${st.reserve}` : `Ammo ${st.clip ?? 0} / ${st.reserve ?? 0}`) : ''}</li></ul></div>`;
          list.appendChild(c); nCards.n++;
          this._item(scr, c, {
            onFocus: () => {
              det.style.setProperty('--c', '#ffb04a');
              det.innerHTML = `<div class="hd-top"><div><small>${eq ? 'EQUIPPED' : 'CARRIED'}</small><h3>${esc(d.name)}</h3></div></div><p class="bdesc">${esc(d.desc || '')}</p>
                <ul>${d.damage ? `<li>${d.damage}${d.pellets > 1 ? ` x ${d.pellets}` : ''} damage</li>` : ''}${d.clip ? `<li>Magazine ${d.clip}</li>` : ''}${d.range ? `<li>Range ${d.range} m</li>` : ''}${d.auto ? '<li>Full-auto</li>' : ''}</ul>`;
            },
            act: () => { note.textContent = 'Equip guns with the weapon keys while you play (read-only here).'; },
          });
        });
      }
      finish();
      return;
    }
    // suits tab: the catalogue arrives asynchronously (and may not exist yet)
    det.innerHTML = '<p class="bdesc">Loading suits...</p>';
    const ironman = g.heroes?.ironman;
    const apply = (suits) => {
      if (this.screen !== scr) return;
      list.innerHTML = ''; scr.items.length = 0; row.innerHTML = '';
      if (!suits || typeof ironman?.setSuit !== 'function') {
        list.innerHTML = '<div class="bempty">Suits coming soon</div>';
        det.style.setProperty('--c', '#f0b429');
        det.innerHTML = '<div class="hd-top"><div><small>IRON MAN</small><h3>Suits coming soon</h3></div></div><p class="bdesc">Tony is still working on the next generation of armour. Check back after the next update.</p>';
        nCards.n = 0; finish(); return;
      }
      suits.forEach((s) => {
        const eq = ironman.suitId === s.id;
        const c = document.createElement('div');
        c.className = `card${eq ? ' cur' : ''}`; c.dataset.id = s.id; c.style.setProperty('--c', cssCol(s.color, '#f0b429'));
        c.innerHTML = `${eq ? '<em class="recb">EQUIPPED</em>' : ''}<div class="pt">${EMBLEM.ironman}</div><div class="ct"><h3>${esc(s.name ?? s.id)}</h3><ul><li>${esc(s.blurb ?? '')}</li></ul></div>`;
        list.appendChild(c); nCards.n++;
        this._item(scr, c, {
          onFocus: () => {
            det.style.setProperty('--c', cssCol(s.color, '#f0b429'));
            det.innerHTML = `<div class="hd-top"><i class="pt">${EMBLEM.ironman}</i><div><small>${ironman.suitId === s.id ? 'EQUIPPED' : 'IRON MAN SUIT'}</small><h3>${esc(s.name ?? s.id)}</h3></div></div><p class="bdesc">${esc(s.blurb ?? '')}</p>${statBars(s.stats, cssCol(s.color, '#f0b429'))}`;
          },
          act: () => {
            try { ironman.setSuit(s.id); } catch (e) { console.warn('setSuit failed', e); note.textContent = 'That suit is not ready yet.'; return; }
            g.hud?.toast?.(`Suit: ${s.name ?? s.id}`);
            g.audio?.play?.('pickup');
            this._open('basearmoury', { tab: 'suits' });
          },
        });
      });
      finish();
    };
    this._baseLoadSuits().then(apply, () => apply(null));
  };

  // ------------------------------------------------------------------ holo-table: mission board + fast travel
  P._build_baseholo = function (scr) {
    const g = this.game, base = g.base, C = g.campaign;
    scr.onBack = () => this._baseClose();
    scr.el.innerHTML = `<div class="hsel bpanel">${hdr('Mission Table', 'Plan your next move: start a mission or jump to a landmark.')}
      <div class="hbody"><div class="camp-list" data-r="list"></div><div class="hdet camp-det" data-r="hdet"></div></div><div class="note" data-r="note"></div><div class="btnrow"></div></div>`;
    const list = scr.el.querySelector('[data-r="list"]'), det = scr.el.querySelector('[data-r="hdet"]'), note = scr.el.querySelector('[data-r="note"]');
    const mk = (n, title, sub, tag, vc, paint, act) => {
      const r = document.createElement('div');
      r.className = 'mrow'; r.style.setProperty('--vc', vc);
      r.innerHTML = `<i class="n">${n}</i><div class="mt"><b>${esc(title)}</b><small>${esc(sub)}</small></div><span class="ms">${esc(tag)}</span>`;
      list.appendChild(r);
      this._item(scr, r, { onFocus: () => { det.style.setProperty('--vc', vc); det.innerHTML = paint(); }, act });
    };
    // 1: the campaign chapter list for this map
    const total = C?.missions?.length ?? 0, stars = C?.totalStars ?? 0;
    const next = C?.missions?.[Math.min(C?.progress?.unlocked ?? 0, Math.max(0, total - 1))];
    mk('M', 'Mission Board', C?.meta?.title ?? 'Campaign', `${stars}/${total * 3}`, '#5fd6ff',
      () => `<div class="kick">CAMPAIGN</div><h3>${esc(C?.meta?.title ?? 'Missions')}</h3><p class="brief">${esc(C?.meta?.blurb ?? 'Open the chapter list for this map.')}</p>
        <div class="facts"><div><b>${stars}</b><span>Stars</span></div><div><b>${(C?.progress?.unlocked ?? 0) + 1}/${total}</b><span>Unlocked</span></div><div><b>${esc(next?.title ?? '--')}</b><span>Next</span></div></div>`,
      () => {
        if (!C) return;
        g.closeOverlay();                 // back to 'playing', then pause so the chapter list sits on top of the pause menu
        g.pause();
        this.stack = ['pause'];
        this._open('campaign');
      });
    // 2+: fast travel
    let dests = [];
    try { dests = base?.fastTravelList?.() ?? []; } catch (e) { console.warn('fast travel list failed', e); }
    const here = g.player?.pos;
    dests.forEach((d, i) => {
      const dist = here ? Math.round(Math.hypot(d.pos.x - (base?.site?.iconPos?.x ?? 0), d.pos.z - (base?.site?.iconPos?.z ?? 0))) : 0;
      mk(i + 1, d.name, 'Fast travel', `${dist} m`, '#ffb04a',
        () => `<div class="kick">FAST TRAVEL</div><h3>${esc(d.name)}</h3><p class="brief">Take the lift down and head straight to ${esc(d.name)}. You will arrive at street level.</p>
          <div class="facts"><div><b>${dist} m</b><span>From the tower</span></div></div>`,
        () => { g.closeOverlay(); base.travelTo(d); });
    });
    if (!dests.length) { const e = document.createElement('div'); e.className = 'bempty'; e.textContent = 'No destinations marked on this map'; list.appendChild(e); }
    closeBtn(this, scr, scr.el.querySelector('.btnrow'));
    scr.index = 0;
    scr.nav = (dir) => {
      const n = scr.items.length - 1, i = scr.index;       // last item is the Close button
      if (dir === 'left' || dir === 'right') return true;
      if (dir === 'down' && i === n) { this._focus(0); return true; }
      if (dir === 'up' && i === 0) { this._focus(n); return true; }
      return false;
    };
    void note;
  };
}
