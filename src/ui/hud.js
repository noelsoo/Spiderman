// HUD, menus, character wheel and prompts. Contract: see docs/ARCHITECTURE.md (v2 additions).
// All DOM lives inside #hud. Menus are driven by keyboard, mouse and gamepad. Gamepad reads go ONLY through the
// input abstraction (input.padButton / input.move / input.rightStick / input.padInfo / input.lastRawButton), never
// through raw navigator.getGamepads() buttons, so they work for every controller profile.
import * as THREE from 'three';
import './hud.css';
import { installCampaignUI } from './campaign-ui.js';
import { installSettingsUI } from './settings.js';
import { installBaseUI } from './base.js';
import './menu.css';
import './ingame.css';

const PAD_SVG = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 7h10c2.5 0 4 1.8 4.6 5l.7 4.4c.3 2-1.100 3.200-2.800 2.200L16 16.500H8l-3.500 2.100c-1.700 1-3.100-.2-2.800-2.200l.7-4.400C3 8.800 4.500 7 7 7z" opacity=".35"/><path d="M7.500 9.500h1.200v1.300h1.300V12H8.700v1.300H7.500V12H6.200v-1.200h1.300z"/><circle cx="15.500" cy="10.500" r=".9"/><circle cx="17.600" cy="12.600" r=".9"/></svg>';
const LOGO_SVG = `<svg viewBox="0 0 760 300" xmlns="http://www.w3.org/2000/svg" role="img">
  <defs>
    <linearGradient id="lgR" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff5a6c"/><stop offset="0.55" stop-color="#e8213a"/><stop offset="1" stop-color="#7a0716"/></linearGradient>
    <linearGradient id="lgS" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#f4f6ff"/><stop offset="1" stop-color="#8d96c2"/></linearGradient>
    <filter id="lgG" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="6" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  </defs>
  <g class="lg-web" stroke="rgba(255,255,255,0.22)" stroke-width="1" fill="none">
    <path d="M0 150 L760 150 M380 0 L380 300 M120 20 L640 280 M640 20 L120 280"/>
    <path d="M380 150 m-70 0 a70 70 0 0 1 140 0 a70 70 0 0 1 -140 0 M380 150 m-140 0 a140 140 0 0 1 280 0 a140 140 0 0 1 -280 0"/>
  </g>
  <g transform="translate(380 36) scale(0.9)" filter="url(#lgG)" class="lg-spider">
    <path d="M0 -4 L7 10 L22 -12 L12 16 L34 12 L14 26 L0 46 L-14 26 L-34 12 L-12 16 L-22 -12 L-7 10 Z" fill="#e8213a" stroke="#fff" stroke-width="2" stroke-linejoin="round"/>
  </g>
  <g transform="skewX(-10) translate(36 0)">
    <text x="70" y="176" textLength="620" lengthAdjust="spacingAndGlyphs" font-family="Impact, 'Arial Black', 'Helvetica Neue', sans-serif" font-weight="900" font-size="124" fill="#05060c" stroke="#05060c" stroke-width="14" stroke-linejoin="round">SPIDER-MAN</text>
    <text x="70" y="176" textLength="620" lengthAdjust="spacingAndGlyphs" font-family="Impact, 'Arial Black', 'Helvetica Neue', sans-serif" font-weight="900" font-size="124" fill="url(#lgR)" stroke="#fff" stroke-width="2.5" stroke-linejoin="round" filter="url(#lgG)" class="lg-main">SPIDER-MAN</text>
    <path class="lg-drip" d="M170 186 q0 30 6 42 q6 -12 6 -42 z M390 186 q0 22 5 32 q5 -10 5 -32 z M560 186 q0 36 7 50 q7 -14 7 -50 z" fill="#0a0b14" stroke="#e8213a" stroke-width="1.5"/>
    <rect x="72" y="196" width="150" height="3" fill="#e8213a"/><rect x="540" y="196" width="150" height="3" fill="#e8213a"/>
    <text x="380" y="262" text-anchor="middle" font-family="Impact, 'Arial Black', 'Helvetica Neue', sans-serif" font-weight="900" font-size="54" letter-spacing="22" fill="url(#lgS)" stroke="#05060c" stroke-width="6" paint-order="stroke">SYMBIOTE CITY</text>
  </g>
</svg>`;
const ORDER = ['spiderman', 'ironman', 'hulk', 'thor', 'wolverine', 'captain', 'hawkeye', 'scarlet', 'venom', 'carnage', 'antivenom', 'sentry'];

const S = (body, fill = 'none') => `<svg viewBox="0 0 24 24" fill="${fill}" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
// symbiote spider emblems: venom / anti-venom = the big classic spider, carnage = a spindly one with a tendril curl
const SP = (c, big) => big
  ? `<svg viewBox="0 0 24 24" fill="${c}" stroke="${c}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5l2.2 5.2L12 20.5 9.8 8.7z"/><path d="M9.6 9 3 4.5M9.4 11.8 2.5 12M9.8 14.5 4 20M14.4 9 21 4.5M14.6 11.8l6.9.2M14.2 14.5 20 20" fill="none"/></svg>`
  : `<svg viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="12.5" rx="2.4" ry="4.2" fill="${c}"/><path d="M10 10 4 3.5M10 13 3 15M10.4 15 6 21M14 10l6-6.5M14 13l7 2M13.6 15l4.4 6"/><path d="M12 8.3c0-3 4-3.5 4-1.2M12 16.8c0 3-4 3.5-4 1.2" stroke-width="1.2"/></svg>`;
const EMBLEM = {
  spiderman: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round"><ellipse cx="12" cy="13" rx="3" ry="4.5" fill="#fff"/><circle cx="12" cy="7.5" r="2" fill="#fff"/><path d="M9.2 10 3 5M9 13l-6 1M9.4 15.5 4 21M14.8 10 21 5M15 13l6 1M14.6 15.5 20 21"/></svg>',
  ironman: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.6"><circle cx="12" cy="12" r="9.5"/><circle cx="12" cy="12" r="5.5"/><circle cx="12" cy="12" r="2" fill="#fff"/><path d="M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4"/></svg>',
  hulk: '<svg viewBox="0 0 24 24" fill="#fff"><circle cx="6" cy="9" r="2.4"/><circle cx="10.5" cy="7.2" r="2.4"/><circle cx="15" cy="7.2" r="2.4"/><circle cx="19" cy="9.6" r="2.2"/><path d="M4.5 10h16.5l-1 7a3 3 0 0 1-3 2.6H9a4 4 0 0 1-3.8-2.8z"/></svg>',
  thor: '<svg viewBox="0 0 24 24" fill="#fff"><path d="M14 1 4.5 13.5H11L9 23l10.5-13.5H13z"/></svg>',
  wolverine: S('<path d="M5 3l3.5 18M11.5 2.5l2.5 19M18 3l1 18" stroke-width="2.6"/>'),
  captain: S('<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6.2"/><polygon points="12,7.4 13.4,10.7 17,11 14.3,13.4 15.1,17 12,15.1 8.9,17 9.7,13.4 7,11 10.6,10.7" fill="#fff" stroke="none"/>'),
  hawkeye: S('<path d="M7 3.5c9 5 9 12 0 17"/><path d="M7 3.5v17M3.5 12H21M17.5 8.5 21 12l-3.5 3.5"/>'),
  venom: SP('#fff', true),
  carnage: SP('#fff', false),
  antivenom: SP('#111', true),
  sentry: '<svg viewBox="0 0 24 24" fill="#fff" stroke="#fff" stroke-width="1.4" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 1.5v3.5M12 19v3.5M1.5 12H5M19 12h3.5M4.6 4.6 7 7M17 17l2.4 2.4M19.4 4.6 17 7M7 17l-2.4 2.4" fill="none"/><path d="M9.4 10.4 12 13l2.6-2.6" fill="none" stroke="#000" stroke-width="1.6"/></svg>',
  scarlet: S('<path d="M12 2.5 20 7.2v9.6L12 21.5 4 16.8V7.2z"/><path d="M12 7c3 0 4.5 3 2.5 5s-5 1-4.2-1.8" stroke-width="1.5"/><circle cx="12" cy="12" r="1.6" fill="#fff" stroke="none"/>'),
};

const HERO_INFO = {
  spiderman: { name: 'Spider-Man', color: '#e8213a', powers: ['Web-swing, zip, wall-run', 'Web Wings glide', 'Symbiote suit & Surge'] },
  ironman: { name: 'Iron Man', color: '#f0b429', powers: ['Repulsors & missiles', 'Thruster flight', 'Unibeam'] },
  hulk: { name: 'Hulk', color: '#4cc24b', powers: ['Super-jump & slam', 'Thunderclap, rock throw', 'Rage & Worldbreaker'] },
  thor: { name: 'Thor', color: '#5aa9ff', powers: ['Mjolnir throw & recall', 'Lightning & storm', 'Hammer flight, Bifrost'] },
  wolverine: { name: 'Wolverine', color: '#f2c230', powers: ['Adamantium claws', 'Lunge', 'Healing factor', 'Berserker rage'] },
  captain: { name: 'Captain America', short: 'Captain', color: '#2f6bd8', powers: ['Shield throw (ricochet)', 'M1911 pistol (aim)', 'Block & parry, Charge'] },
  hawkeye: { name: 'Hawkeye', color: '#8a4fd1', powers: ['Trick arrows', 'Bow aim', 'Grapple arrow'] },
  scarlet: { name: 'Scarlet Witch', short: 'Scarlet', color: '#e0254f', powers: ['Hex bolts', 'Telekinesis', 'Levitation', 'Reality warp'] },
  venom: { name: 'Venom', color: '#dfe3ee', short: 'Venom', powers: ['Symbiote tendrils', 'Wall-crawl & leaps', 'Brutal melee, Rampage'] },
  carnage: { name: 'Carnage', color: '#ff2a3c', short: 'Carnage', powers: ['Blade & tendril strikes', 'Frenzied combos', 'Chaos burst'] },
  antivenom: { name: 'Anti-Venom', color: '#f2f6ff', short: 'Anti-Venom', powers: ['Purging touch', 'Healing aura', 'Cleansing blast'] },
  sentry: { name: 'The Sentry', short: 'Sentry', color: '#f2c14e', powers: ['Supersonic flight, light blast', 'Sun Burst, healing, Million Suns', 'The Void: shadow powers (corruption)'] },
};

const HERO_CONTROLS = {
  spiderman: 'Swing, web-shot, web-zip, symbiote suit, Surge',
  ironman: 'Fly, repulsor, missiles, Unibeam',
  hulk: 'Charge-jump, slam, clap, Rage, Worldbreaker',
  thor: 'Hammer, lightning, storm, Bifrost',
  wolverine: 'Claw combo, lunge, healing factor, Berserker',
  captain: 'Shield throw + ricochet, hold aim + fire = pistol, hold dodge = block / parry, charge',
  hawkeye: 'Trick arrows, bow aim, grapple',
  scarlet: 'Hex bolts, telekinesis, levitation, Reality Warp',
  venom: 'Symbiote tendrils, wall-crawl, melee, Rampage',
  carnage: 'Blades and tendrils, frenzied combos, chaos burst',
  antivenom: 'Purging touch, healing aura, cleansing blast',
  sentry: 'Supersonic flight, light blast, Sun Burst, lift and crush, healing, Million Suns; R swaps to the Void (corruption)',
};

// action -> [keyboard label, PlayStation glyph, Xbox glyph]   (Controls v2)
const GLYPHS = {
  jump: ['SPACE', '✕', 'A'], dodge: ['C', '○', 'B'], attack: ['J / LMB', '□', 'X'], interact: ['F', '△', 'Y'],
  ability: ['E', 'L1', 'LB'], special: ['K / RMB', 'R1', 'RB'], ability2: ['R', 'L2', 'LT'], swing: ['SHIFT', 'R2', 'RT'],
  ultimate: ['Q', 'R3', 'RS'], sprint: ['ALT', 'L3', 'LS'], recenter: ['V', 'V', 'V'], heroNext: [']', 'D-pad →', 'D-pad →'], heroPrev: ['[', 'D-pad ←', 'D-pad ←'],
  pause: ['ESC', 'OPTIONS', 'MENU'], map: ['M', 'TOUCHPAD', 'VIEW'], wheel: ['TAB', 'D-pad ↑', 'D-pad ↑'], weaponNext: ['X', 'D-pad ↓', 'D-pad ↓'],
  weaponPrev: ['Z', 'Z', 'Z'], aim: ['RMB', 'L2', 'LT'], fire: ['LMB', 'R2', 'RT'], reload: ['R', 'auto', 'auto'],
  throttle: ['W', 'R2', 'RT'], brake: ['S', 'L2', 'LT'], handbrake: ['SPACE', '✕', 'A'], horn: ['H', 'L3', 'LS'], steer: ['A D', 'L STICK', 'L STICK'],
};
const PS_CLASS = { jump: 'x', dodge: 'o', attack: 'sq', interact: 'tr', handbrake: 'x' };

const ON_FOOT = [
  ['Move / Look', 'W A S D / Mouse', 'L stick / R stick'], ['Jump / Web Wings', 'Space', '✕'],
  ['Swing / Fly (hold)', 'Shift', 'R2'], ['Attack', 'LMB / J', '□'], ['Special', 'RMB / K', 'R1'],
  ['Ability', 'E', 'L1'], ['Ability 2', 'R', 'L2'], ['Ultimate (full Focus)', 'Q', 'R3 (click R stick)'],
  ['Dodge (Cap: hold = block)', 'C / Ctrl', '○'], ['Sprint', 'Alt', 'L3'], ['Interact: car, shop', 'F', '△'],
  ['Hero wheel (hold)', 'Tab', 'D-pad ↑'], ['Quick switch', '[ ]  /  1 - 8', 'D-pad ◀ ▶'],
  ['Recenter camera', 'V / MMB', '-'], ['Map', 'M', 'Touchpad / Share'], ['Pause', 'Esc / P', 'Options'],
];
const DRIVING = [
  ['Accelerate', 'W / ↑', 'R2 (analog)'], ['Brake / reverse', 'S / ↓', 'L2 (analog)'], ['Steer', 'A D / ← →', 'L stick'],
  ['Handbrake', 'Space', '✕'], ['Horn', 'H', 'L3'], ['Exit car', 'F', '△'], ['Camera', 'Mouse', 'R stick'],
  ['Take the wheel (hero wheel)', 'Tab', 'D-pad ↑'],
];
const WEAPONS = [
  ['Aim', 'RMB', 'L2'], ['Fire', 'LMB', 'R2'], ['Reload', 'R', 'automatic'],
  ['Next weapon', 'X / wheel ↓', 'D-pad ↓'], ['Previous weapon', 'Z / wheel ↑', '-'],
  ['Shop', 'F at a shop', '△ at a shop'], ['Melee (gun out)', 'J / K', '□ / R1'],
];

// virtual-standard pad buttons shown in diagnostics and the remap flow
const STD_BTN = [
  [0, '✕'], [1, '○'], [2, '□'], [3, '△'], [4, 'L1'], [5, 'R1'], [6, 'L2'], [7, 'R2'], [8, 'Share'], [9, 'Options'],
  [10, 'L3'], [11, 'R3'], [12, 'D-pad ↑'], [13, 'D-pad ↓'], [14, 'D-pad ←'], [15, 'D-pad →'], [17, 'Touchpad'],
];
const STD_NAME = Object.fromEntries(STD_BTN);

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmtTime = (s) => { s = Math.max(0, Math.floor(s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const cssColor = (c, fb = '#e8213a') => (c === undefined || c === null ? fb : typeof c === 'number' ? `#${(c >>> 0).toString(16).padStart(6, '0').slice(-6)}` : /^#[0-9a-f]{3,8}$|^[a-z]{3,20}$|^(rgb|hsl)a?\([0-9.,%\s]+\)$/i.test(String(c)) ? String(c) : fb);
const _hv = new THREE.Vector3();
// Write-through caches: the HUD runs every frame, so DOM writes only happen when a value actually changes (string building, style
// parsing and class toggles are all skipped otherwise).
const setCls = (el, name, on) => { const k = '_c' + name, v = !!on; if (el[k] === v) return; el[k] = v; el.classList.toggle(name, v); };
const setSty = (el, prop, v) => { const k = '_s' + prop; if (el[k] === v) return; el[k] = v; el.style[prop] = v; };
const setTxt = (el, v) => { if (el._t === v) return; el._t = v; el.textContent = v; };
const isEmbedded = () => { try { return window.top !== window.self; } catch { return true; } };

function prettyPad(id = '') {
  if (/054c.*(05c4|09cc|0ba0)|dualshock|wireless controller/i.test(id)) return 'DUALSHOCK 4';
  if (/dualsense|0ce6|0df2/i.test(id)) return 'DUALSENSE';
  if (/xbox|045e|xinput/i.test(id)) return 'XBOX CONTROLLER';
  return (id.split('(')[0].replace(/^[0-9a-f]{4}-[0-9a-f]{4}-/i, '').trim() || 'GAMEPAD').toUpperCase();
}

export class HUD {
  constructor(game) {
    this.game = game;
    this.root = document.getElementById('hud');
    this.screen = null;       // { name, el, items, index, back }
    this.stack = [];
    this.lockUntil = 0;
    this.heroSel = 'spiderman';
    this.lastHero = 'spiderman';
    this.maxCombo = 0;
    this.objText = ''; this.objProg = null;
    this._sig = {};
    this._navT = 0; this._navDir = '';
    this._pp = {};            // previous pad button states for menu edge detection
    this._mmT = 0; this._mapBig = false;
    this._lastToast = '';
    this._promptT = 0;
    this._xk = null;          // crosshair kind
    this._wheelOn = false; this._wsel = null; this._wm = { x: 0, y: 0 }; this._mdx = 0; this._mdy = 0;
    this._cash = { shown: 0, target: 0 };
    this._ctxT = 0; this._nearPolice = false; this._policeT = 0;
    this._driveHinted = false; this._dhintT = 0;
    this._padT = 0; this._ctlT = 0;
    this._buildGame();
    this._buildCampaignLayer();
    this._applySettings();

    // audio unlock on first interaction
    const unlock = () => { this.game.audio?.unlock?.(); };
    for (const ev of ['pointerdown', 'keydown', 'touchstart']) addEventListener(ev, unlock, { capture: true });

    addEventListener('keydown', (e) => this._onKey(e), true);
    addEventListener('mousemove', (e) => { if (this._wheelOn) { this._mdx += e.movementX || 0; this._mdy += e.movementY || 0; } });
    this._registerSW();
    this._bindEvents();
    this.handlesWeapons = true;
  }

  // ------------------------------------------------------------------ setup
  _applySettings() {
    const s = this.game.settings || {}, inp = this.game.input;
    if (!inp) return;
    inp.invertY = !!s.invertY;
    inp.mouseSensitivity = 0.0022 * (s.sensitivity ?? 1);
    inp.stickSensitivity = 3.2 * (s.stickSensitivity ?? 1);
    if (typeof s.deadzone === 'number') inp.deadzone = s.deadzone;
  }

  _registerSW() {
    try {
      if (import.meta.env?.PROD && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
        addEventListener('load', () => navigator.serviceWorker.register(`${import.meta.env.BASE_URL || './'}sw.js`).catch(() => {}));
      }
    } catch { /* ignore */ }
  }

  _bindEvents() {
    const ev = this.game.events;
    if (!ev?.on) return;
    ev.on('cash', (e) => {
      const amt = e?.amount || 0;
      if (this._cash.target === undefined) return;
      this.$.cash.classList.remove('bump', 'neg'); void this.$.cash.offsetWidth;
      this.$.cash.classList.add(amt < 0 ? 'neg' : 'bump');
      if (amt) {
        const f = document.createElement('span');
        f.className = `cf${amt < 0 ? ' neg' : ''}`; f.textContent = `${amt < 0 ? '-' : '+'}$${Math.abs(amt)}`;
        this.$.cashf.appendChild(f);
        setTimeout(() => f.remove(), 1300);
        while (this.$.cashf.children.length > 4) this.$.cashf.firstChild.remove();
        if (amt > 0) this.game.audio?.play?.('cash', { volume: 0.8 });
      }
    });
    ev.on('vehicle:enter', () => {
      if (!this._driveHinted) { this._driveHinted = true; this._showDriveHint(); }
    });
    ev.on('vehicle:exit', () => { this.$.dhint.classList.remove('on'); this._dhintT = 0; });
    ev.on('hero:switch', () => { this._sig.abil = ''; });
  }

  _buildGame() {
    const r = this.root;
    r.innerHTML = `
      <div class="hud-game" data-r="game">
        <div class="vignette" data-r="vig"></div>
        <div data-r="ddc"></div>
        <div class="scope" data-r="scope">${SCOPE_SVG}<div class="zm" data-r="scopez">8x</div></div>
        <div class="hitm" data-r="hitm"><i></i><i></i><i></i><i></i></div>
        <div class="zoomi" data-r="zoomi"></div>
        <div class="xhair" data-r="xhair"></div>
        <div class="wp hidden" data-r="wp"><div class="dm"></div><div class="ds" data-r="wpd"></div></div>
        <div class="sring" data-r="sring"><svg viewBox="-34 -34 68 68"><circle r="20"/><path d="M0 -26v-6M18 -19l4 -4M-18 -19l-4 -4M26 0h6M-26 0h-6"/></svg></div>
        <div class="hz obj hidden" data-r="obj"><div class="k">OBJECTIVE</div><div class="tx" data-r="objtx"></div><div class="ds" data-r="objds"></div><div class="pg hidden" data-r="objpg"><b></b></div></div>
        <div class="boss" data-r="boss"><div class="nm" data-r="bossnm"></div><div class="bar"><b data-r="bossbar"></b></div></div>
        <div class="hz rcol" data-r="rcol">
          <div class="strip" data-r="strip"></div>
          <div class="shint" data-r="shint">Tab / D-pad &uarr; &mdash; switch hero</div>
          <div class="mm" data-r="mm"><canvas data-r="mmc" width="400" height="400"></canvas></div>
          <div class="cash glass" data-r="cash"><span class="cur">$</span><b data-r="cashn">0</b><div class="cfl" data-r="cashf"></div></div>
          <div class="wanted" data-r="wanted"><i>&#9733;</i><i>&#9733;</i><i>&#9733;</i><i>&#9733;</i><i>&#9733;</i></div>
        </div>
        <div class="toasts" data-r="toasts"></div>
        <div class="hz combo" data-r="combo"><div class="n" data-r="combon">0</div><div class="l">HIT COMBO</div><div class="t"><b data-r="combot"></b></div></div>
        <div class="hz cb">
          <div class="prompt glass" data-r="prompt"></div>
          <div class="ctxp glass" data-r="ctxp"></div>
          <div class="dhint glass" data-r="dhint"></div>
        </div>
        <div class="hz vit" data-r="vit">
          <div class="emb" data-r="emb"></div>
          <div class="col">
            <div class="hname"><span data-r="hname">-</span><small data-r="hhp"></small></div>
            <div class="hp" data-r="hp"><div class="g" data-r="hpg"></div><div class="f" data-r="hpf"></div></div>
            <div class="foc" data-r="focus"><i><b></b></i><i><b></b></i><i><b></b></i><span class="ult" data-r="ult">ULT</span></div>
            <div class="enr hidden" data-r="enr"><i><b data-r="enrb"></b></i><span>ARC</span></div>
            <div class="rage hidden" data-r="rage"><b data-r="rageb"></b><span data-r="ragel">RAGE</span></div>
          </div>
        </div>
        <div class="hz rb" data-r="rb">
          <div class="wpn glass hidden" data-r="wpn"><div class="wn" data-r="wpnn"></div><div class="wa"><b data-r="wpnc"></b><span data-r="wpnr"></span></div><div class="rl"><b data-r="wpnrl"></b></div></div>
          <div class="rbrow">
            <div class="side" data-r="side"></div>
            <div class="dia" data-r="abil"></div>
            <div class="speedo hidden" data-r="speedo">
              <svg viewBox="0 0 120 70"><path class="tr" d="M10 62A50 50 0 0 1 110 62" pathLength="100"/><path class="fl" data-r="spdarc" d="M10 62A50 50 0 0 1 110 62" pathLength="100" stroke-dasharray="0 100"/></svg>
              <div class="sv"><b data-r="spdn">0</b><small>KM/H</small></div>
              <div class="ch"><span data-r="carn">CAR</span><div class="cb"><b data-r="carhp"></b></div></div>
            </div>
          </div>
        </div>
        <div class="rally hidden" data-r="rally">RALLY</div>
        <div class="wheel" data-r="wheel">
          <div class="wh-ring" data-r="whring">
            <div class="wh-c"><div class="wh-ndl" data-r="whndl"></div><b data-r="whn"></b><small data-r="whh"></small><em data-r="whe">Aim with stick / mouse &middot; release to switch</em></div>
          </div>
        </div>
      </div>
      <div data-r="screens"></div>`;
    this.$ = {};
    r.querySelectorAll('[data-r]').forEach((el) => { this.$[el.dataset.r] = el; });
    this.mmCtx = this.$.mmc.getContext('2d');
    this.focSegs = [...this.$.focus.querySelectorAll('i b')];
    this.ddEls = [];
    for (let i = 0; i < 4; i++) {
      const d = document.createElement('div'); d.className = 'dd'; d.appendChild(document.createElement('i'));
      this.$.ddc.appendChild(d); this.ddEls.push({ el: d, a: 0, t: 0 });
    }
    this._ddI = 0; this._senseT = 0; this._hitFromT = 0;
    this._hs = 1;
    this._resize = () => this._applyScale();
    addEventListener('resize', this._resize);
    this._applyScale();
    this.starEls = [...this.$.wanted.children];
    // hero strip (compact)
    this.$.strip.innerHTML = ORDER.map((id, i) => `<div class="hs" data-id="${id}" style="--c:${HERO_INFO[id].color}" title="${esc(HERO_INFO[id].name)} (${i + 1})"><div class="pt">${EMBLEM[id]}</div><div class="mb"><b></b></div><div class="kk">${i + 1}</div></div>`).join('');
    this.stripEls = ORDER.map((id) => this.$.strip.querySelector(`[data-id="${id}"]`));
    this.stripBars = this.stripEls.map((el) => el.querySelector('.mb b'));
    this.stripEls.forEach((el, i) => el.addEventListener('click', () => this.game.state === 'playing' && this.game.switchHero?.(ORDER[i])));
    this.$.strip.style.pointerEvents = 'auto';
    // character wheel items
    this.wheelEls = ORDER.map((id, i) => {
      const a = (i / ORDER.length) * Math.PI * 2;
      const el = document.createElement('div');
      el.className = 'wh-i'; el.dataset.id = id; el.style.setProperty('--c', HERO_INFO[id].color);
      el.style.left = `${50 + Math.sin(a) * 39}%`; el.style.top = `${50 - Math.cos(a) * 39}%`;
      el.innerHTML = `<div class="wh-p">${EMBLEM[id]}</div><div class="wh-n">${esc(HERO_INFO[id].short || HERO_INFO[id].name)}</div><div class="wh-b"><b></b></div>`;
      this.$.whring.appendChild(el);
      return el;
    });
  }

  // ------------------------------------------------------------------ scale
  /** HUD scale setting (0.75 to 1.5), multiplied with the viewport based factor. */
  setScale(v) { this._hs = Math.max(0.75, Math.min(1.5, +v || 1)); this._applyScale(); }
  _applyScale() {
    const w = innerWidth || 1280, h = innerHeight || 720;
    const portrait = w < h;
    const base = Math.min(w / (portrait ? 640 : 1280), h / 720);
    const ui = Math.max(0.55, Math.min(2.5, base)) * (this._hs || 1);
    this.root.style.setProperty('--ui', ui.toFixed(3));
    this.root.style.setProperty('--hs', String(this._hs));
    this._ui = ui;
  }

  // ------------------------------------------------------------------ public API
  setLoading(p, msg = '') {
    if (!this.loadEl) {
      this.loadEl = document.createElement('div');
      this.loadEl.className = 'screen loading';
      this.loadEl.innerHTML = '<h1>Spider-Man: <span style="color:#e8213a">Symbiote City</span></h1><div class="pb"><b></b></div><div class="msg"></div><div class="err"></div>';
      this.$.screens.appendChild(this.loadEl);
    }
    this.loadEl.querySelector('b').style.width = `${Math.round(Math.max(0, Math.min(1, p)) * 100)}%`;
    this.loadEl.querySelector('.msg').textContent = `${msg} ${Math.round(p * 100)}%`;
  }

  fatal(e) {
    console.error(e);
    this.setLoading(0, 'Something went wrong');
    this.loadEl.querySelector('.err').textContent = String(e?.stack || e?.message || e);
  }

  showTitle() {
    if (this.loadEl) { this.loadEl.remove(); this.loadEl = null; }
    this.stack = [];
    this.heroSel = this.lastHero || 'spiderman';
    this.$.boss.classList.remove('on');
    this._closeWheel(false);
    this._open('title');
    this.game.audio?.music?.('roam');
    // after a map-switch reload, jump straight to where the player was heading
    let flag = null;
    try { flag = sessionStorage.getItem('sm-open'); sessionStorage.removeItem('sm-open'); } catch { /* ignore */ }
    if (flag === 'freeroam') { this.stack = ['title']; this._open('heroselect', { mode: 'freeroam' }); }
    else if (flag === 'campaign') this.openCampaignMenu();
  }

  showPause() { this.stack = []; this._closeWheel(false); this._open('pause'); }

  hideMenus() {
    this.stack = [];
    this._close();
  }

  showGameOver(stats = {}) { this._end(stats, false); }
  showVictory(stats = {}) { this._end(stats, true); }

  _end(stats, win) {
    this.stack = [];
    const s = { kills: stats.kills ?? 0, time: stats.time ?? this.game.time ?? 0, wave: stats.wave ?? '-', maxCombo: stats.maxCombo ?? this.maxCombo };
    this.maxCombo = 0;
    this.$.boss.classList.remove('on');
    this.game.audio?.music?.(win ? 'victory' : null);
    this.game.audio?.engine?.(false);
    this.game.audio?.siren?.(false);
    this._open(win ? 'victory' : 'gameover', s);
  }

  setHero(hero) {
    if (!hero) return;
    this.hero = hero;
    this.lastHero = hero.id;
    const css = cssColor(hero.color ?? HERO_INFO[hero.id]?.color);
    this.root.style.setProperty('--hero', css);
    this.$.emb.innerHTML = EMBLEM[hero.id] || '';
    this._hookDamage(hero);
    this.$.hname.textContent = hero.name || HERO_INFO[hero.id]?.name || hero.id;
    this._sig.hp = -1; this._sig.abil = '';
    const c = this.game.economy?.cash ?? 0;
    if (!this._cashInit) { this._cash.shown = this._cash.target = c; this._cashInit = true; }
  }

  /** Remember where the last hit came from (hero.takeDamage passes the attacker position) for the direction indicator. */
  _hookDamage(hero) {
    if (hero._hudHooked || typeof hero.takeDamage !== 'function') return;
    hero._hudHooked = true;
    const orig = hero.takeDamage.bind(hero);
    hero.takeDamage = (amount, fromPos) => {
      const ok = orig(amount, fromPos);
      if (ok && fromPos && Number.isFinite(fromPos.x) && Number.isFinite(fromPos.z)) this._showHitDir(fromPos.x, fromPos.z);
      return ok;
    };
  }

  _showHitDir(x, z) {
    const d = this.ddEls[this._ddI++ % this.ddEls.length];
    d.wx = x; d.wz = z; d.t = 1.4;
  }

  _updateHitDirs(dt, p) {
    const cam = this.game.camera;
    let fx = 0, fz = -1;
    if (cam) { const e = cam.matrixWorld.elements; fx = -e[8]; fz = -e[10]; const l = Math.hypot(fx, fz) || 1; fx /= l; fz /= l; }
    for (const d of this.ddEls) {
      if (d.t <= 0) continue;
      d.t -= dt;
      if (d.t <= 0) { d.el.style.opacity = '0'; continue; }
      const ax = d.wx - p.pos.x, az = d.wz - p.pos.z, l = Math.hypot(ax, az) || 1;
      const ang = Math.atan2((ax * -fz + az * fx) / l, (ax * fx + az * fz) / l);
      d.el.style.transform = `rotate(${(ang * 180 / Math.PI).toFixed(1)}deg)`;
      d.el.style.opacity = String(Math.min(1, d.t / 0.7));
    }
  }

  toast(text) {
    if (!text) return;
    const now = performance.now();
    if (text === this._lastToast && now - (this._lastToastT || 0) < 600) return;
    this._lastToast = text; this._lastToastT = now;
    const el = document.createElement('div');
    el.className = 'toast'; el.textContent = text;
    this.$.toasts.appendChild(el);
    while (this.$.toasts.children.length > 4) this.$.toasts.firstChild.remove();
    setTimeout(() => el.classList.add('out'), 2300);
    setTimeout(() => el.remove(), 2800);
  }

  objective(text, progress) {
    this.objText = text || ''; this.objProg = progress ?? null;
    this.$.objtx.textContent = this.objText;
    this.$.obj.classList.toggle('hidden', !this.objText);
    this.$.objpg.classList.toggle('hidden', this.objProg == null);
    if (this.objProg != null) this.$.objpg.firstChild.style.width = `${Math.round(Math.max(0, Math.min(1, this.objProg)) * 100)}%`;
  }

  showBoss(name, hp, max) {
    this.$.bossnm.textContent = name || 'BOSS';
    this.$.bossbar.style.width = `${Math.max(0, Math.min(100, (hp / (max || 1)) * 100))}%`;
    this.$.boss.classList.add('on');
  }
  hideBoss() { this.$.boss.classList.remove('on'); }

  prompt(action, text) {
    if (action === 'sense' || action === 'spidersense' || text === '!') {
      const s = this.$.sring; s.classList.remove('on'); void s.offsetWidth; s.classList.add('on');
      this._senseT = 0.9;
      return;
    }
    const pad = this._usePad();
    this.$.prompt.innerHTML = `${action ? this._glyph(action, pad) : ''}<span>${esc(text || '')}</span>`;
    this.$.prompt.classList.add('on');
    this._promptT = 2.6;
  }

  damageFlash() {
    const v = this.$.vig; v.classList.remove('hit'); void v.offsetWidth; v.classList.add('hit');
  }

  /** Weapons system: 'pistol'|'rifle'|'shotgun'|'sniper'|'bow'|null. Sniper shows the scope overlay. */
  setCrosshair(kind, spreadPx) {
    kind = kind || null;
    if (typeof spreadPx === 'number') this.$.xhair.style.setProperty('--spread', `${Math.max(0, Math.min(60, spreadPx))}px`);
    if (kind === this._xk) return;
    this._xk = kind;
    const xh = this.$.xhair;
    xh.className = `xhair${kind ? ` k-${kind}` : ''}`;
    xh.innerHTML = kind ? (XH[kind] || XH.pistol) : '';
  }

  /** Hit confirmation flash; red/gold and bigger on headshots. */
  hitMarker(headshot = false) {
    const h = this.$.hitm; h.classList.remove('on', 'hs'); void h.offsetWidth;
    h.classList.add('on'); if (headshot) h.classList.add('hs');
  }

  // ------------------------------------------------------------------ glyphs
  _usePad() { return this.game.input?.lastDevice === 'gamepad'; }
  _xbox() { return /xbox|045e/i.test(this.game.input?.gamepadName || '') && !/054c|dualshock|dualsense/i.test(this.game.input?.gamepadName || ''); }
  _glyph(action, pad = this._usePad()) {
    const g = GLYPHS[action];
    if (!g) return `<span class="glyph k">${esc(action)}</span>`;
    if (!pad) return `<span class="glyph k${g[0].length > 4 ? ' sh' : ''}">${esc(g[0])}</span>`;
    if (this._xbox()) return `<span class="glyph k${g[2].length > 4 ? ' sh' : ''}">${esc(g[2])}</span>`;
    const c = PS_CLASS[action];
    return `<span class="glyph ${c ? `ps ${c}` : `k${g[1].length > 4 ? ' sh' : ''}`}">${esc(g[1])}</span>`;
  }

  // ------------------------------------------------------------------ screens
  _close() {
    if (this.screen) { this.screen.el.remove(); this.screen = null; }
  }

  _open(name, data) {
    this._close();
    const el = document.createElement('div');
    el.className = `screen fade ${name === 'title' ? 'title' : 'dim'}`;
    this.$.screens.appendChild(el);
    const scr = { name, el, items: [], index: 0, back: null, data };
    this.screen = scr;
    this.lockUntil = performance.now() + (name === 'gameover' || name === 'victory' || name === 'missionwin' || name === 'missionfail' ? 700 : 300);
    this['_build_' + name](scr);
    this._focus(scr.index, true);
    return scr;
  }

  _push(name, data) { // open sub-screen, remembering the parent
    this.stack.push(this.screen.name);
    this._open(name, data);
  }

  _back() {
    const g = this.game;
    if (this.screen?.onBack) { this.screen.onBack(); return; }   // base camp panels close themselves
    const prev = this.stack.pop();
    if (prev) { g.audio?.play('ui_back'); this._open(prev); return; }
    if (this.screen?.name === 'pause') { g.audio?.play('ui_back'); this._resume(); }
  }

  _resume() { this.hideMenus(); this.game.resume?.(); }

  _item(scr, el, opts) {
    const it = { el, ...opts };
    const i = scr.items.length;
    scr.items.push(it);
    el.addEventListener('mouseenter', () => { if (this.screen === scr && scr.index !== i) this._focus(i); });
    el.addEventListener('click', (e) => { if (this.screen !== scr) return; this._focus(i, true); it.click ? it.click(e) : this._activate(); });
    return it;
  }

  _focus(i, silent) {
    const scr = this.screen; if (!scr || !scr.items.length) return;
    const n = scr.items.length;
    scr.index = (i + n) % n;
    scr.items.forEach((it, k) => it.el.classList.toggle('foc', k === scr.index));
    if (scr.name !== 'title') scr.items[scr.index].el.scrollIntoView?.({ block: 'nearest' });
    scr.items[scr.index].onFocus?.();
    if (!silent) this.game.audio?.play('ui_move');
  }

  _activate() {
    const it = this.screen?.items[this.screen.index];
    if (!it || this._launching) return;
    this.game.audio?.unlock?.();
    this.game.audio?.play('ui_select');
    it.act?.();
  }

  _horiz(dir) {
    const scr = this.screen; if (!scr) return;
    const it = scr.items[scr.index];
    if (it?.adj) { it.adj(dir); this.game.audio?.play('ui_move'); return; }
  }

  _btn(scr, label, act, cls = '') {
    const b = document.createElement('div');
    b.className = `btn ${cls}`; b.innerHTML = `<span>${esc(label)}</span>`;
    this._item(scr, b, { act });
    return b;
  }

  // ---- title
  _selectHero(dir) {
    const i = ORDER.indexOf(this.heroSel);
    this.heroSel = ORDER[(i + dir + ORDER.length) % ORDER.length];
    this.game.audio?.play('ui_move');
    this._paintCards();
  }

  _paintCards() {
    const scr = this.screen; if (!scr || scr.name !== 'title') return;
    scr.el.querySelectorAll('.card').forEach((c) => c.classList.toggle('sel', c.dataset.id === this.heroSel));
  }

  _build_title(scr) {
    scr.el.innerHTML = `
      <div class="tt-sky"></div><div class="tt-vig"></div>
      <div class="tt-main">
        <div class="tt-logo" aria-label="Spider-Man: Symbiote City">${LOGO_SVG}</div>
        <div class="tt-menu menu" role="menu"></div>
        <div class="tt-desc" data-r="desc"></div>
      </div>
      <div class="tt-bar">
        <div class="padind" data-r="padind" title="Controller settings"></div>
        <div class="hint" data-r="starthint"></div>
      </div>
      <div class="foot">Fan-made tribute &middot; not affiliated with Marvel or Insomniac</div>`;
    const menu = scr.el.querySelector('.menu');
    const desc = scr.el.querySelector('[data-r="desc"]');
    const C = this.game.campaign;
    const sg = this.game.world?.id === 'singapore';
    const played = !!C && Object.keys(C.progress?.done || {}).length > 0;
    const mk = (label, act, text, cls = '') => {
      const b = this._btn(scr, label, act, `tt-item ${cls}`);
      b.setAttribute('role', 'menuitem');
      scr.items[scr.items.length - 1].onFocus = () => { desc.textContent = text; desc.classList.remove('pop'); void desc.offsetWidth; desc.classList.add('pop'); };
      menu.appendChild(b); return b;
    };
    mk(played ? 'Continue' : 'Campaign', () => this._push('campaign'),
      played ? `Pick up the ${C.meta.title} story where you left off.` : C.meta.blurb, 'big');
    mk('Free Roam', () => this._push('mapselect'), 'Swing, fly and fight across an open city. Choose New York or Singapore.');
    mk('Heroes', () => this._push('heroselect', { mode: 'browse' }), 'Browse the roster and pick your favourite hero.');
    mk('Settings', () => this._push('settings'), 'Graphics, audio, camera, controls and accessibility.');
    mk('Controls', () => this._push('controls'), 'Keyboard, mouse and controller layouts for every hero.');
    scr.padind = scr.el.querySelector('[data-r="padind"]');
    scr.padind.addEventListener('click', () => { this.game.audio?.play('ui_select'); this._push('controller'); });
    scr.starthint = scr.el.querySelector('[data-r="starthint"]');
    scr.nav = (dir) => { if (dir === 'up' || dir === 'down') this._focus(scr.index + (dir === 'up' ? -1 : 1)); return true; };
    this._titleStatus(scr, true);
  }

  /** Controller status line on the title screen (also the help text when nothing is detected). */
  _titleStatus(scr, force) {
    const inp = this.game.input;
    const api = typeof navigator.getGamepads === 'function';
    let list = [];
    try { list = api ? [...navigator.getGamepads()].filter(Boolean) : []; } catch { list = []; }
    const connected = !!inp.pad && inp.padIndex >= 0;
    const name = connected ? prettyPad(inp.gamepadName) : '';
    const sig = `${connected}|${name}|${list.length}|${api}|${inp.isPlayStation}|${this._xbox()}`;
    if (!force && scr.padSig === sig) return;
    scr.padSig = sig;
    let html, cls;
    if (connected) {
      html = `<i class="pd-ic">${PAD_SVG}</i><span><b>Controller connected</b><small>${esc(name)}</small></span>`;
      cls = 'ok';
    } else {
      cls = 'warn';
      if (!api) html = `<i class="pd-ic">${PAD_SVG}</i><span><b>No Gamepad API</b><small>Use Chrome or Edge in its own tab for controller support</small></span>`;
      else {
        let sm = 'Press any button on it. Still missing? Open the game in its own tab, or use USB.';
        if (isEmbedded()) sm += ' This page is embedded (iframe): browsers often block controllers there.';
        if (list.length) sm += ` Ignored: ${list.map((p) => esc((p.id || '?').slice(0, 40))).join(' / ')}`;
        html = `<i class="pd-ic">${PAD_SVG}</i><span><b>No controller detected</b><small>${sm}</small></span>`;
      }
    }
    scr.padind.className = `padind ${cls}`;
    scr.padind.innerHTML = html;
    const ok = connected ? (this._xbox() ? 'A' : inp.isPlayStation ? '✕' : '✕') : 'Enter';
    const bk = connected ? (this._xbox() ? 'B' : '○') : 'Esc';
    const nv = connected ? 'D-pad' : '↑ ↓';
    scr.starthint.innerHTML = `<span><kbd>${ok}</kbd> Select</span><span><kbd>${bk}</kbd> Back</span><span><kbd>${nv}</kbd> Navigate</span>`;
  }

  /** Fade to black, run the start function, then fade the new scene in. */
  _launch(fn) {
    if (this._launching) return;
    this._launching = true;
    const f = document.createElement('div');
    f.className = 'launchfade';
    this.root.appendChild(f);
    requestAnimationFrame(() => f.classList.add('on'));
    setTimeout(() => {
      try { this.hideMenus(); fn(); } finally {
        f.classList.remove('on');
        setTimeout(() => { f.remove(); this._launching = false; }, 650);
      }
    }, 450);
  }

  _start() {
    const g = this.game, id = this.heroSel;
    g.audio?.unlock?.();
    this.lastHero = id;
    this._launch(() => g.begin(id));
  }

  // ---- pause
  _build_pause(scr) {
    scr.el.innerHTML = '<div class="panel"><h2>Paused</h2><div class="menu"></div></div>';
    const menu = scr.el.querySelector('.menu');
    const add = (l, a) => menu.appendChild(this._btn(scr, l, a));
    add('Resume', () => this._resume());
    add('Controls', () => this._push('controls'));
    add('Settings', () => this._push('settings'));
    const camp = this.game.mode === 'campaign' && !!this.game.campaign?.active;
    add(camp ? 'Restart Mission' : 'Restart', () => {
      const g = this.game; this.hideMenus(); g.audio?.duck?.(false);
      if (camp) g.campaign.restart();
      else g.begin(g.player?.id || this.lastHero);
    });
    if (camp) add('Abandon Mission', () => this.abandonMission());
    const bb = this.baseButton?.();
    if (bb) {
      const b = this._btn(scr, bb.label, () => {
        if (!bb.enabled) { this.toast(bb.reason); return; }
        const g = this.game, inside = g.base.inside;
        this._resume();
        if (inside) g.base.exit(); else g.base.returnToBase();
      });
      if (!bb.enabled) b.classList.add('dis');
      menu.insertBefore(b, menu.querySelector('.btn:last-child'));
    }
    add('Quit to Title', () => this._quit());
  }

  _quit() {
    const g = this.game;
    this.hideMenus();
    g.audio?.duck?.(false);
    g.audio?.engine?.(false); g.audio?.siren?.(false);
    for (const h of Object.values(g.heroes || {})) h.deactivate?.();
    g.campaign?.stop?.();
    g.enemies?.reset?.();
    g.state = 'menu';
    this.maxCombo = 0;
    this.showTitle();
  }

  // ---- game over / victory
  _build_gameover(scr) { this._buildEnd(scr, false); }
  _build_victory(scr) { this._buildEnd(scr, true); }
  _buildEnd(scr, win) {
    const s = scr.data;
    scr.el.innerHTML = `<div class="panel" style="text-align:center"><h2 class="${win ? 'win' : 'dead'}">${win ? 'Victory' : 'Game Over'}</h2>
      <div class="note" style="font-size:14px">${win ? 'Venom is down. The city is safe... for now.' : 'The symbiote tide swallowed the city.'}</div>
      <div class="stats"><div><b>${esc(s.kills)}</b><span>Takedowns</span></div><div><b>${fmtTime(s.time)}</b><span>Time</span></div><div><b>${esc(s.wave)}</b><span>Wave</span></div><div><b>${esc(s.maxCombo)}</b><span>Max Combo</span></div></div>
      <div class="menu" style="margin:0 auto"></div></div>`;
    const menu = scr.el.querySelector('.menu');
    const add = (l, a) => menu.appendChild(this._btn(scr, l, a));
    add(win ? 'Play Again' : 'Retry', () => { const g = this.game; this.hideMenus(); g.begin(this.lastHero || 'spiderman'); });
    add('Quit to Title', () => this._quit());
  }

  // ---- generic settings rows
  _mkRow(rows, label) {
    const r = document.createElement('div'); r.className = 'row';
    r.innerHTML = `<span class="lbl">${esc(label)}</span><span class="ctl-r"></span>`;
    rows.appendChild(r); return r;
  }
  _rowCycle(scr, rows, label, get, set, opts, fmt = (v) => String(v).toUpperCase()) {
    const r = this._mkRow(rows, label), c = r.querySelector('.ctl-r');
    const val = document.createElement('span'); val.className = 'val'; c.appendChild(val);
    const paint = () => { val.textContent = `◀  ${fmt(get())}  ▶`; };
    const adj = (d) => { const i = opts.indexOf(get()); set(opts[(i + d + opts.length) % opts.length]); paint(); };
    const it = this._item(scr, r, { adj, act: () => adj(1) });
    paint(); it.paint = paint;
    return it;
  }
  _rowToggle(scr, rows, label, get, set) {
    const r = this._mkRow(rows, label), val = document.createElement('span'); val.className = 'val'; r.querySelector('.ctl-r').appendChild(val);
    const paint = () => { val.textContent = get() ? 'ON' : 'OFF'; };
    const adj = () => { set(!get()); paint(); };
    const it = this._item(scr, r, { adj, act: adj }); paint();
    return it;
  }
  _rowSlider(scr, rows, label, get, set, min, max, fmt = (v) => `${Math.round(v * 100)}%`) {
    const r = this._mkRow(rows, label), c = r.querySelector('.ctl-r');
    const bar = document.createElement('div'); bar.className = 'sl'; bar.innerHTML = '<b></b>';
    const val = document.createElement('span'); val.className = 'val'; val.style.minWidth = '56px';
    c.append(bar, val);
    const paint = () => { const v = get(); bar.firstChild.style.width = `${((v - min) / (max - min)) * 100}%`; val.textContent = fmt(v); };
    const put = (v) => { set(Math.max(min, Math.min(max, +v.toFixed(3)))); paint(); };
    const adj = (d) => put(get() + d * (max - min) / 20);
    bar.addEventListener('click', (e) => { e.stopPropagation(); const b = bar.getBoundingClientRect(); this._focus(scr.items.indexOf(it), true); put(min + ((e.clientX - b.left) / b.width) * (max - min)); });
    const it = this._item(scr, r, { adj, act: () => {}, click: () => {} });
    paint();
    return it;
  }

  // ---- controller settings: diagnostics + tuning + remap
  _build_controller(scr) {
    const g = this.game, s = g.settings, inp = g.input;
    scr.el.innerHTML = `<div class="panel wide"><h2>Controller</h2>
      <div class="cgrid">
        <div class="cdiag"><h3>Detected devices</h3><div data-r="cdev"></div><h3>What the game sees (standard layout)</h3><div data-r="cvirt"></div></div>
        <div class="cset"><div class="rows" data-r="crows"></div><h3>Remap a button</h3>
          <div class="chips" data-r="cchips"></div></div>
      </div>
      <div class="note remapnote" data-r="cnote"></div>
      <div class="btnrow" data-r="cbtns"></div></div>`;
    const q = (n) => scr.el.querySelector(`[data-r="${n}"]`);
    scr.cdev = q('cdev'); scr.cvirt = q('cvirt'); scr.cnote = q('cnote');
    const save = () => { g.saveSettings?.(); };
    const rows = q('crows');
    this._rowSlider(scr, rows, 'Stick deadzone', () => inp.deadzone, (v) => { inp.deadzone = v; s.deadzone = v; save(); }, 0.02, 0.5, (v) => `${Math.round(v * 100)}%`);
    this._rowSlider(scr, rows, 'Stick sensitivity', () => s.stickSensitivity ?? 1, (v) => { s.stickSensitivity = v; inp.stickSensitivity = 3.2 * v; save(); }, 0.3, 2.5, (v) => `${v.toFixed(2)}x`);
    this._rowToggle(scr, rows, 'Invert Y (camera)', () => !!s.invertY, (v) => { s.invertY = v; inp.invertY = v; save(); });
    const rum = this._mkRow(rows, 'Vibration test');
    rum.querySelector('.ctl-r').innerHTML = '<span class="val">▶ TEST</span>';
    this._item(scr, rum, { act: () => {
      const hasAct = !!(inp.pad?.vibrationActuator || inp.pad?.hapticActuators?.length);
      inp.rumble(0.9, 0.9, 400);
      scr.cnote.textContent = !inp.pad ? 'No controller active: press a button on it first.' : hasAct ? 'Rumble sent. If you felt nothing, your browser/OS may not support vibration for this pad (Chrome/Edge over USB works best).' : 'This browser does not expose vibration for this controller.';
    } });
    scr.remapIdx = 0;
    const remapRow = this._rowCycle(scr, rows, 'Remap button', () => scr.remapIdx, (v) => { scr.remapIdx = v; }, STD_BTN.map((_, i) => i), (i) => STD_BTN[i][1]);
    remapRow.act = () => this._remapStart(scr, STD_BTN[scr.remapIdx][0]);
    remapRow.click = () => this._remapStart(scr, STD_BTN[scr.remapIdx][0]);
    this._item(scr, this._mkRow(rows, 'Reset remap to default'), { act: () => this._remapReset(scr) });
    // clickable chips (mouse / touch friendly)
    const chips = q('cchips');
    for (const [std, label] of STD_BTN) {
      const c = document.createElement('button');
      c.type = 'button'; c.className = 'chip'; c.dataset.std = std; c.innerHTML = `<b>${esc(label)}</b><i></i>`;
      c.addEventListener('click', (e) => { e.stopPropagation(); scr.remapIdx = STD_BTN.findIndex((x) => x[0] === std); scr.items.forEach((it) => it.paint?.()); this._remapStart(scr, std); });
      chips.appendChild(c);
    }
    scr.chips = chips;
    const br = q('cbtns');
    br.appendChild(this._btn(scr, 'Back', () => { this._remapCancel(scr, true); this._back(); }));
    this._paintRemap(scr);
    this._tickController(scr, 0, true);
  }

  _remapStart(scr, std) {
    const inp = this.game.input;
    if (!inp.pad) { scr.cnote.textContent = 'No controller active yet: press any button on it, then try again.'; return; }
    scr.listen = { std, t: 10 };
    inp.lastRawButton = -1;
    scr.cnote.innerHTML = `Press the button on your controller you want to use as <b>${esc(STD_NAME[std])}</b>&hellip; (Esc or click here to cancel)`;
    scr.cnote.classList.add('listening');
    this._paintRemap(scr);
  }
  _remapCancel(scr, silent) {
    if (!scr.listen) return;
    scr.listen = null; scr.cnote?.classList.remove('listening');
    if (!silent && scr.cnote) scr.cnote.textContent = 'Remap cancelled.';
    this._paintRemap(scr);
  }
  _remapApply(scr, raw) {
    const g = this.game, inp = g.input, std = scr.listen.std;
    scr.listen = null; scr.cnote.classList.remove('listening');
    inp.padRemap = { ...inp.padRemap, [std]: raw };
    g.settings.padRemap = { ...inp.padRemap };
    g.saveSettings?.();
    g.audio?.play('ui_select');
    scr.cnote.innerHTML = `Mapped <b>${esc(STD_NAME[std])}</b> to physical button #${raw}. Test it in &ldquo;What the game sees&rdquo;.`;
    this._paintRemap(scr);
  }
  _remapReset(scr) {
    const g = this.game;
    g.input.padRemap = {}; g.settings.padRemap = null; g.saveSettings?.();
    this._remapCancel(scr, true);
    scr.cnote.textContent = 'Button remap reset to default.';
    this._paintRemap(scr);
  }
  _paintRemap(scr) {
    const rm = this.game.input.padRemap || {};
    scr.chips?.querySelectorAll('.chip').forEach((c) => {
      const std = +c.dataset.std;
      c.classList.toggle('mapped', rm[std] !== undefined);
      c.classList.toggle('listen', scr.listen?.std === std);
      c.lastChild.textContent = rm[std] !== undefined ? `#${rm[std]}` : '';
    });
  }

  /** Live device list + virtual pad, refreshed ~10x/s while the controller screen is open. */
  _tickController(scr, dt, force) {
    const inp = this.game.input;
    if (scr.listen) {
      scr.listen.t -= dt;
      if (inp.lastRawButton >= 0) this._remapApply(scr, inp.lastRawButton);
      else if (scr.listen.t <= 0) { this._remapCancel(scr, true); scr.cnote.textContent = 'Timed out waiting for a button.'; }
    }
    this._ctlT -= dt;
    if (!force && this._ctlT > 0) return;
    this._ctlT = 0.09;
    const info = inp.padInfo?.() || [];
    const api = typeof navigator.getGamepads === 'function';
    let h = '';
    if (!api) h = '<div class="dev bad">navigator.getGamepads is not available in this browser. Use Chrome or Edge.</div>';
    else if (!info.length) {
      h = `<div class="dev bad">No device reported. Press a button on the controller (browsers hide pads until the first press).${isEmbedded() ? '<br><b>Embedded page: open the game in its own tab or window, embedded frames may block controllers.</b>' : ''}</div>`;
    }
    for (const d of info) {
      const btn = d.buttons.map((v, i) => `<i class="${v > 0.5 ? 'on' : ''}" style="--v:${v}">${i}</i>`).join('');
      const ax = d.axes.map((v, i) => `<span class="ax"><em>${i}</em><u><b style="left:${v < 0 ? 50 + v * 50 : 50}%;width:${Math.abs(v) * 50}%"></b></u></span>`).join('');
      h += `<div class="dev${d.active ? ' active' : ''}${d.usable ? '' : ' ign'}">
        <div class="dh"><span class="di">#${d.index}</span><span class="dn" title="${esc(d.id)}">${esc(d.id)}</span>${d.active ? '<span class="tag">ACTIVE</span>' : ''}${d.usable ? '' : '<span class="tag no">IGNORED</span>'}</div>
        <div class="dm">mapping: <b>${esc(d.mapping)}</b> &middot; profile: <b>${esc(d.profile)}</b> &middot; ${d.buttons.length} buttons, ${d.axes.length} axes &middot; rumble: <b>${d.rumble ? 'yes' : 'no'}</b></div>
        <div class="bt">${btn}</div><div class="axs">${ax}</div></div>`;
    }
    if (scr.devHtml !== h) { scr.devHtml = h; scr.cdev.innerHTML = h; }
    // virtual standard pad as the game interprets it (after profile translation + remap)
    let v = '<div class="vpad">' + STD_BTN.map(([i, l]) => `<span class="${inp.vb?.[i] > 0.5 ? 'on' : ''}">${esc(l)}</span>`).join('') + '</div>';
    const va = inp.va || [];
    v += '<div class="vax">' + ['LX', 'LY', 'RX', 'RY'].map((n, i) => { const a = va[i] || 0; return `<span class="ax"><em>${n}</em><u><b style="left:${a < 0 ? 50 + a * 50 : 50}%;width:${Math.abs(a) * 50}%"></b></u></span>`; }).join('') + '</div>';
    if (scr.virtHtml !== v) { scr.virtHtml = v; scr.cvirt.innerHTML = v; }
  }

  // ---- controls
  _build_controls(scr) {
    const tbl = (rows) => `<table class="kt">${rows.map((r) => `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td><td>${esc(r[2])}</td></tr>`).join('')}</table>`;
    scr.el.innerHTML = `<div class="panel wide"><h2>Controls</h2>
      <div class="ctl"><div><h3>On foot &middot; keyboard &amp; mouse / controller</h3>${tbl(ON_FOOT)}</div>
      <div><h3>DualShock 4 / DualSense</h3>${ds4Svg()}</div></div>
      <div class="ctl2"><div><h3>Driving</h3>${tbl(DRIVING)}</div><div><h3>Weapons</h3>${tbl(WEAPONS)}</div></div>
      <div class="heroctl">${ORDER.map((id) => `<div style="--c:${HERO_INFO[id].color}"><b>${HERO_INFO[id].name}</b>${esc(HERO_CONTROLS[id])}</div>`).join('')}</div>
      <div class="menu" style="margin:16px auto 0;min-width:0"></div></div>`;
    scr.el.querySelector('.menu').appendChild(this._btn(scr, 'Back', () => this._back()));
  }

  // ------------------------------------------------------------------ input handling for menus
  _onKey(e) {
    const scr = this.screen;
    if (!scr || scr.name === 'loading') return;
    if (e.repeat && ['Enter', 'Escape', 'Space', 'KeyP'].includes(e.code)) return;
    const k = e.code;
    let handled = true;
    if (scr.onKey && scr.onKey(e)) { e.preventDefault(); e.stopPropagation(); return; }   // screen-specific keys (settings tabs, rebinding)
    if (performance.now() < this.lockUntil && (k === 'Escape' || k === 'KeyP')) return;
    if (scr.listen) { // remapping: Esc cancels, everything else belongs to the pad
      if (k === 'Escape') { this._remapCancel(scr); e.preventDefault(); e.stopPropagation(); }
      return;
    }
    switch (k) {
      case 'ArrowUp': case 'KeyW': this._nav('up'); break;
      case 'ArrowDown': case 'KeyS': this._nav('down'); break;
      case 'ArrowLeft': case 'KeyA': this._nav('left'); break;
      case 'ArrowRight': case 'KeyD': this._nav('right'); break;
      case 'Enter': case 'NumpadEnter': case 'Space': this._activate(); break;
      case 'Escape': case 'Backspace': this._back(); break;
      case 'KeyP': if (scr.name === 'pause') this._resume(); else handled = false; break;
      default: handled = false;
    }
    if (handled) { e.preventDefault(); e.stopPropagation(); }
  }

  _pollPadMenu(dt) {
    const inp = this.game.input, scr = this.screen;
    // edge detection on the virtual standard pad (works for every controller profile)
    const cur = {
      up: inp.padButton(12), down: inp.padButton(13), left: inp.padButton(14), right: inp.padButton(15),
      ok: inp.padButton(0), back: inp.padButton(1), opt: inp.padButton(9), l1: inp.padButton(4), r1: inp.padButton(5), tri: inp.padButton(3),
    };
    const pr = this._pp; this._pp = cur;
    const any = inp.padButton(0) || inp.padButton(1) || inp.padButton(2) || inp.padButton(3) || cur.opt;
    if (any && !this._padAny) this.game.audio?.unlock?.();
    this._padAny = any;
    if (!scr || scr.name === 'loading') { this._navDir = ''; return; }
    if (performance.now() < this.lockUntil) return;
    if (scr.listen) return;                       // remap flow owns the pad
    if (scr.capture) { if (cur.back && !pr.back) scr.capture.cancel(); return; }   // settings: waiting for a key press
    const padActive = inp.lastDevice === 'gamepad' && !!inp.pad;
    let dir = '';
    const mx = padActive ? inp.move.x : 0, my = padActive ? inp.move.y : 0;
    if (cur.up || my > 0.6) dir = 'up';
    else if (cur.down || my < -0.6) dir = 'down';
    else if (cur.left || mx < -0.6) dir = 'left';
    else if (cur.right || mx > 0.6) dir = 'right';
    if (!dir) { this._navDir = ''; this._navT = 0; }
    else if (dir !== this._navDir) { this._navDir = dir; this._navT = 0.38; this._nav(dir); }
    else { this._navT -= dt; if (this._navT <= 0) { this._navT = 0.11; this._nav(dir); } }

    if (scr.padBtn) for (const b of ['l1', 'r1', 'tri']) if (cur[b] && !pr[b]) scr.padBtn(b);
    if (cur.ok && !pr.ok) this._activate();
    else if (cur.back && !pr.back) this._back();
    else if (cur.opt && !pr.opt) {
      if (scr.name === 'pause') this._resume();
      else if (scr.name === 'settings' || scr.name === 'controls' || scr.name === 'controller') this._back();
    }
  }

  _nav(dir) {
    const scr = this.screen; if (!scr) return;
    if (scr.nav && scr.nav(dir)) return;
    if (dir === 'up') this._focus(scr.index - 1);
    else if (dir === 'down') this._focus(scr.index + 1);
    else this._horiz(dir === 'left' ? -1 : 1);
  }

  // ------------------------------------------------------------------ character wheel
  /** Called every playing frame BEFORE gameplay. Returns true while the wheel is open (main slows time + eats sticks). */
  updateWheel(rawDt) {
    const g = this.game, inp = g.input;
    const want = g.state === 'playing' && !!g.player && !!inp?.down('wheel');
    if (want && !this._wheelOn) this._openWheel();
    if (!this._wheelOn) return false;
    if (!want) { this._closeWheel(true); return false; }

    // pick a direction: right stick > left stick > mouse movement
    let dx = 0, dy = 0, has = false;
    const rs = inp.rightStick;
    if (Math.hypot(rs.x, rs.y) > 0.45) { dx = rs.x; dy = rs.y; has = true; }
    else if (Math.hypot(inp.move.x, inp.move.y) > 0.5) { dx = inp.move.x; dy = -inp.move.y; has = true; }
    else {
      let mdx, mdy;
      if (inp.pointerLocked || inp.lockFailed) {
        mdx = -inp.look.x / (inp.mouseSensitivity || 0.0022);
        mdy = -inp.look.y / (inp.mouseSensitivity || 0.0022) * (inp.invertY ? -1 : 1);
      } else { mdx = this._mdx; mdy = this._mdy; }
      this._mdx = this._mdy = 0;
      const m = this._wm; m.x += mdx; m.y += mdy;
      const l = Math.hypot(m.x, m.y);
      if (l > 110) { m.x *= 110 / l; m.y *= 110 / l; }
      if (l > 36) { dx = m.x; dy = m.y; has = true; }
    }
    if (has) {
      const n = ORDER.length;
      let idx = Math.round(Math.atan2(dx, -dy) / (Math.PI * 2 / n));
      idx = ((idx % n) + n) % n;
      if (idx !== this._wsel) { this._wsel = idx; g.audio?.play('ui_move'); }
    }
    this._paintWheel();
    return true;
  }

  _openWheel() {
    this._wheelOn = true; this._wsel = null; this._wm.x = this._wm.y = 0; this._mdx = this._mdy = 0;
    this.$.wheel.classList.add('on');
    this.game.audio?.play('ui_select');
  }

  _closeWheel(apply) {
    if (!this._wheelOn) return;
    this._wheelOn = false;
    this.$.wheel.classList.remove('on');
    const g = this.game;
    if (apply && this._wsel !== null && g.state === 'playing') {
      const id = ORDER[this._wsel], h = g.heroes?.[id];
      if (id && g.player && id !== g.player.id) {
        if (h && h.hp > 0) g.switchHero?.(id);
        else { this.toast(`${HERO_INFO[id].name} is down`); g.audio?.play('ui_back'); }
      }
    }
    this._wsel = null;
  }

  _paintWheel() {
    const g = this.game, cur = g.player?.id;
    const focusId = this._wsel !== null ? ORDER[this._wsel] : cur;
    for (let i = 0; i < ORDER.length; i++) {
      const id = ORDER[i], el = this.wheelEls[i], h = g.heroes?.[id];
      const down = !h || h.hp <= 0;
      el.classList.toggle('cur', id === cur);
      el.classList.toggle('sel', id === focusId);
      el.classList.toggle('down', down);
      el.lastChild.firstChild.style.width = `${h ? Math.max(0, h.hp / h.maxHp) * 100 : 0}%`;
    }
    const fh = g.heroes?.[focusId];
    const nm = fh?.name || HERO_INFO[focusId]?.name || '';
    if (this._sig.wn !== nm) { this._sig.wn = nm; this.$.whn.textContent = nm; this.$.wheel.style.setProperty('--wc', HERO_INFO[focusId]?.color || '#fff'); }
    const ht = fh ? (fh.hp <= 0 ? 'DOWN' : `${Math.ceil(fh.hp)} / ${fh.maxHp}`) : '';
    if (this._sig.wh !== ht) { this._sig.wh = ht; this.$.whh.textContent = ht; }
    this.$.whndl.style.opacity = this._wsel === null ? '0' : '1';
    if (this._wsel !== null) this.$.whndl.style.transform = `rotate(${this._wsel * (360 / ORDER.length)}deg)`;
    const e = this._wsel === null ? 'Aim with stick / mouse &middot; release to switch' : (focusId === cur ? 'Already playing this hero' : 'Release to switch');
    if (this._sig.we !== e) { this._sig.we = e; this.$.whe.innerHTML = e; }
  }

  // ------------------------------------------------------------------ per-frame
  update(dt) {
    const g = this.game, inp = g.input;
    this._pollPadMenu(dt);

    const playing = g.state === 'playing' || g.state === 'paused';
    setCls(this.$.game, 'on', playing && !!g.player);
    if (this._wheelOn && g.state !== 'playing') this._closeWheel(false);

    const scr = this.screen;
    if (scr && scr.name === 'title') {
      this._padT -= dt;
      if (this._padT <= 0) { this._padT = 0.25; this._titleStatus(scr); }
    } else if (scr && scr.name === 'controller') this._tickController(scr, dt);

    if (!playing || !g.player) return;
    const p = g.player;
    const driving = g.vehicles?.driving || null;
    setCls(this.$.game, 'drv', !!driving);

    // hp / name
    const frac = Math.max(0, p.hp / p.maxHp);
    const hq = Math.round(frac * 200);
    if (this._sig.hp !== hq) {
      this._sig.hp = hq;
      this.$.hpf.style.width = `${(hq / 2).toFixed(1)}%`;
      this.$.hpg.style.width = `${(hq / 2).toFixed(1)}%`;
    }
    setCls(this.$.hp, 'low', frac < 0.3 && frac > 0);
    const hpTxt = `${Math.ceil(p.hp)} / ${p.maxHp}`;
    if (this._sig.hpTxt !== hpTxt) { this._sig.hpTxt = hpTxt; this.$.hhp.textContent = hpTxt; }
    if (this._lastHp !== undefined && p === this._lastHero && p.hp < this._lastHp - 0.01) this.damageFlash();
    this._lastHp = p.hp; this._lastHero = p;
    const low = frac < 0.28 && frac > 0 && g.state === 'playing';
    if (low !== this._sig.low) { this._sig.low = low; this.$.vig.classList.toggle('low', low); }
    this._updateHitDirs(dt, p);

    // focus: three segments under the health bar, ring round the emblem
    const f = Math.max(0, Math.min(100, p.focus || 0));
    const fq = Math.round(f);
    if (fq !== this._sig.fq) {
      this._sig.fq = fq;
      for (let i = 0; i < 3; i++) this.focSegs[i].style.width = `${Math.max(0, Math.min(1, (f - i * 33.34) / 33.33)) * 100}%`;
      this.$.emb.style.setProperty('--f', (f / 100).toFixed(3));
    }
    const full = f >= 99.5;
    if (full !== this._sig.full || this._sig.ultPad !== this._usePad()) {
      this._sig.full = full; this._sig.ultPad = this._usePad(); this.$.focus.classList.toggle('full', full); this.$.emb.classList.toggle('full', full);
      this.$.ult.innerHTML = `ULT ${this._glyph('ultimate')}`;
    }

    // Iron Man arc reactor energy bar (styled like the focus bar)
    const showEn = p.id === 'ironman' && Number.isFinite(p.energy);
    if (showEn !== this._sig.enOn) { this._sig.enOn = showEn; this.$.enr.classList.toggle('hidden', !showEn); }
    if (showEn) {
      const ef = Math.max(0, Math.min(1, p.energy / (p.energyMax || 100))), eq = Math.round(ef * 200);
      if (eq !== this._sig.enq) { this._sig.enq = eq; this.$.enrb.style.width = `${(ef * 100).toFixed(1)}%`; this.$.enr.classList.toggle('low', ef < 0.25); }
    }

    // black-suit rage bar (Spider-Man symbiote suit only)
    const showRage = (p.id === 'spiderman' && !!p.symbiote) || p.id === 'sentry';
    if (showRage !== this._sig.rageOn) { this._sig.rageOn = showRage; this.$.rage.classList.toggle('hidden', !showRage); }
    if (showRage) {
      const lbl = p.id === 'sentry' ? 'VOID' : 'RAGE';
      if (lbl !== this._sig.ragel) { this._sig.ragel = lbl; this.$.ragel.textContent = lbl; }
      setSty(this.$.rageb, 'width', `${Math.round(Math.max(0, Math.min(100, (p.id === 'sentry' ? p.corruption : p.rage) || 0)) * 2) / 2}%`);
      const rg = !!p.raging;
      if (rg !== this._sig.raging) { this._sig.raging = rg; this.$.rage.classList.toggle('raging', rg); }
    }

    // spider-sense ring follows the hero's head while it plays
    if (this._senseT > 0) {
      this._senseT -= dt;
      const cam = g.camera, sr = this.$.sring;
      if (cam && this._senseT > 0) {
        _hv.set(p.pos.x, p.pos.y + (p.height || 1.8) + 0.15, p.pos.z).project(cam);
        if (_hv.z < 1) sr.style.transform = `translate(${((_hv.x * 0.5 + 0.5) * innerWidth).toFixed(1)}px, ${((-_hv.y * 0.5 + 0.5) * innerHeight).toFixed(1)}px)`;
      } else sr.classList.remove('on');
    }

    // abilities: diamond of four, gadget / extra pills beside it. Hidden while driving.
    const pad = this._usePad();
    setCls(this.$.abil, 'hidden', driving);
    setCls(this.$.side, 'hidden', driving);
    setCls(this.$.abil, 'pad', pad);
    const hints = p.abilityHints || [];
    const extra = p.id === 'hawkeye' && Number.isInteger(p.trick) ? p.trick : -1;
    const sig = pad + (this._xbox() ? 'x' : '') + p.id + hints.map((h) => `${h.action}:${h.label}`).join('|') + (extra >= 0 ? `#${extra}` : '');
    if (sig !== this._sig.abil) { this._sig.abil = sig; this._buildAbilities(hints, pad, extra); }
    this._paintAbilities(hints);

    // combo
    const combo = p.combo || 0;
    if (combo > this.maxCombo) this.maxCombo = combo;
    const showC = combo >= 2;
    setCls(this.$.combo, 'on', showC);
    if (showC) {
      const ck = Math.min(1, combo / 30).toFixed(2);
      if (ck !== this._sig.ck) { this._sig.ck = ck; this.$.combo.style.setProperty('--k', ck); this.$.combo.classList.toggle('hot', combo >= 15); }
      if (this._sig.combo !== combo) {
        this._sig.combo = combo; this.$.combon.textContent = combo;
        this.$.combon.classList.remove('bump'); void this.$.combon.offsetWidth; this.$.combon.classList.add('bump');
      }
      setSty(this.$.combot, 'width', `${Math.round(Math.max(0, Math.min(1, (p.comboTimer || 0) / 2.5)) * 200) / 2}%`);
    }

    // hero strip
    for (let i = 0; i < ORDER.length; i++) {
      const h = g.heroes?.[ORDER[i]], el = this.stripEls[i]; if (!h) continue;
      setCls(el, 'act', h === p);
      setCls(el, 'down', h.hp <= 0);
      setSty(this.stripBars[i], 'width', `${Math.round(Math.max(0, h.hp / h.maxHp) * 200) / 2}%`);
    }

    this._updateV2(g, p, dt, driving);

    // prompt timeout
    if (this._promptT > 0) { this._promptT -= dt; if (this._promptT <= 0) this.$.prompt.classList.remove('on'); }
    if (this._dhintT > 0) { this._dhintT -= dt; if (this._dhintT <= 0) this.$.dhint.classList.remove('on'); }

    // map toggle
    if (g.state === 'playing' && inp.pressed('map')) {
      this._mapBig = !this._mapBig; this.$.mm.classList.toggle('big', this._mapBig);
      this.$.mmc.width = this.$.mmc.height = this._mapBig ? 640 : 336; this._mmT = 0;
    }

    // objective distance + waypoint
    const op = g.enemies?.objectiveActive ? g.enemies.objectivePos : null;
    if (op && this.objText) {
      const d = Math.hypot(op.x - p.pos.x, op.z - p.pos.z);
      const ds = `${Math.round(d)} m`;
      if (this._sig.ds !== ds) { this._sig.ds = ds; this.$.objds.textContent = ds; this.$.wpd.textContent = ds; }
      this._waypoint(op);
    } else { this.$.wp.classList.add('hidden'); this.$.objds.textContent = ''; }

    // minimap (throttled)
    this._mmT -= dt;
    if (this._mmT <= 0) { this._mmT = this._mapBig ? 0.12 : 0.06; this._drawMap(p, op, driving); }
  }

  /** v2 HUD pieces: cash, wanted, speedometer, weapon panel, crosshair, context prompts. All guarded against stub subsystems. */
  _updateV2(g, p, dt, driving) {
    // cash counter eases towards economy.cash
    const c = this._cash;
    const target = g.economy?.cash;
    if (typeof target === 'number') c.target = target;
    if (c.shown !== c.target) {
      const d = c.target - c.shown;
      c.shown = Math.abs(d) < 1 ? c.target : c.shown + d * Math.min(1, dt * 7);
      const n = Math.round(c.shown);
      if (n !== this._sig.cash) { this._sig.cash = n; this.$.cashn.textContent = n.toLocaleString('en-US'); }
    } else if (this._sig.cash === undefined) { this._sig.cash = c.shown; this.$.cashn.textContent = Math.round(c.shown).toLocaleString('en-US'); }

    // wanted stars (flash while police are near)
    const wanted = Math.max(0, Math.min(5, g.vehicles?.wanted | 0));
    this._policeT -= dt;
    if (this._policeT <= 0) {
      this._policeT = 0.3; let near = false;
      if (wanted > 0) {
        const list = g.vehicles?.list || [];
        for (let i = 0; i < list.length; i++) {
          const v = list[i];
          if (v?.kind === 'police' && v.pos && Math.hypot(v.pos.x - p.pos.x, v.pos.z - p.pos.z) < 70) { near = true; break; }
        }
        if (g.vehicles?.policeNear !== undefined) near = !!g.vehicles.policeNear;
      }
      this._nearPolice = near;
    }
    if (wanted !== this._sig.wanted) {
      if (wanted > (this._sig.wanted || 0)) g.audio?.play?.('wanted');
      this._sig.wanted = wanted;
      this.starEls.forEach((s, i) => s.classList.toggle('on', i < wanted));
    }
    setCls(this.$.wanted, 'flash', wanted > 0 && this._nearPolice);
    setCls(this.$.wanted, 'has', wanted > 0);

    // speedometer + car health
    setCls(this.$.speedo, 'hidden', !driving);
    if (driving) {
      const kmh = Math.round(Math.abs(driving.speed || 0) * 3.6);
      if (kmh !== this._sig.kmh) { this._sig.kmh = kmh; this.$.spdn.textContent = kmh; this.$.spdarc.setAttribute('stroke-dasharray', `${Math.min(100, kmh / 2)} 100`); }
      const mh = driving.maxHp || driving.maxHP || 100;
      const hf = Math.max(0, Math.min(1, (driving.hp ?? mh) / mh));
      setSty(this.$.carhp, 'width', `${Math.round(hf * 200) / 2}%`);
      setCls(this.$.carhp, 'low', hf < 0.3);
      const nm = String(driving.kind || 'car').toUpperCase();
      if (nm !== this._sig.carn) { this._sig.carn = nm; this.$.carn.textContent = nm; }
    }

    // weapon panel
    const w = g.weapons?.equipped;
    setCls(this.$.wpn, 'hidden', !w);
    if (w) {
      const wid = w.id ?? w.name;
      const st = g.weapons.owned?.get ? g.weapons.owned.get(wid) : null;
      const nm = String(w.name || w.id || '').toUpperCase();
      const clip = st?.clip, res = st?.reserve ?? st?.ammo;
      const a = clip !== undefined ? `${clip}` : (res !== undefined ? (Number.isFinite(res) ? `${res}` : '∞') : '');
      const b = clip !== undefined && res !== undefined ? (Number.isFinite(res) ? ` / ${res}` : ' / ∞') : '';
      const key = `${nm}|${a}|${b}`;
      if (key !== this._sig.wpn) {
        this._sig.wpn = key; this.$.wpnn.textContent = nm; this.$.wpnc.textContent = a; this.$.wpnr.textContent = b;
        this.$.wpn.classList.toggle('empty', clip === 0 || (clip === undefined && res === 0));
      }
    }

    const rp = g.weapons?.reloadProgress; setSty(this.$.wpnrl, 'width', rp > 0 && rp < 1 ? `${Math.round(rp * 200) / 2}%` : '0');
    setCls(this.$.rally, 'hidden', !(g.rallyUntil && g.time < g.rallyUntil));
    // crosshair: weapon-specific via setCrosshair(), otherwise the small default ring
    const cam = g.cam, aimT = cam?.aimT ?? (g.weapons?.aiming ? 1 : 0);
    const scoped = !!cam?.scoped && aimT > 0.35;
    const showX = g.state === 'playing' && !driving && p.id !== 'hulk' && !this._wheelOn && !scoped;
    const xh = this.$.xhair;
    setCls(xh, 'on', showX);
    setSty(xh, 'transform', `scale(${(1 - 0.32 * aimT).toFixed(2)})`);
    setCls(this.$.scope, 'on', scoped);
    setSty(this.$.scope, 'opacity', scoped ? Math.min(1, (aimT - 0.35) / 0.4).toFixed(2) : '');
    setCls(this.$.game, 'scoped', scoped);
    if (scoped) {
      const z = `${(70 / Math.max(1, cam.aimParams?.fov || 70)).toFixed(1).replace(/\.0$/, '')}x`;
      if (z !== this._sig.zoom) { this._sig.zoom = z; this.$.scopez.textContent = z; }
    }
    const adsZoom = !scoped && aimT > 0.5 ? `${(70 / Math.max(1, cam.aimParams?.fov || 70)).toFixed(1)}x` : '';
    if (adsZoom !== this._sig.ads) { this._sig.ads = adsZoom; this.$.zoomi.textContent = adsZoom; this.$.zoomi.classList.toggle('on', !!adsZoom && adsZoom !== '1.0x'); }

    // context prompt (enter / steal / exit car, shop)
    this._ctxT -= dt;
    if (this._ctxT <= 0) { this._ctxT = 0.1; this._context(g, p, driving); }
  }

  _context(g, p, driving) {
    let txt = '';
    if (g.state !== 'playing' || this._wheelOn) txt = '';
    else if (driving) txt = 'Exit';
    else if ((txt = g.base?.prompt?.() || '')) { /* Avengers base: a door or a station is in reach */ }
    else {
      let car = null;
      try { car = g.vehicles?.nearestEnterable?.(p.pos, 4); } catch { car = null; }
      if (car) txt = (car.driver && car.driver !== 'player' && !car.owned) ? 'Steal car' : 'Enter car';
      else {
        const shops = g.weapons?.shops;
        if (shops?.length) {
          for (const s of shops) {
            const sp = s?.pos ?? s; if (!sp) continue;
            const sx = sp.x ?? sp[0], sz = sp.z ?? sp[2] ?? sp[1];
            if (Math.hypot(sx - p.pos.x, sz - p.pos.z) < 3) { txt = 'Shop'; break; }
          }
        }
      }
    }
    const pad = this._usePad();
    const sig = txt + pad + (this._xbox() ? 'x' : '');
    if (sig === this._sig.ctx) return;
    this._sig.ctx = sig;
    this.$.ctxp.classList.toggle('on', !!txt);
    if (txt) this.$.ctxp.innerHTML = `${this._glyph('interact', pad)}<span>${txt}</span>`;
  }

  /** Assign hints to the diamond (top, right, bottom, left) by action; leftovers become pills beside it. */
  _buildAbilities(hints, pad, trickIdx) {
    const PREF = [['special', 'attack'], ['ability', 'swing'], ['dodge', 'jump'], ['ability2']];
    const used = new Set(), slots = [null, null, null, null];
    PREF.forEach((acts, i) => { for (const a of acts) { const k = hints.findIndex((h, j) => !used.has(j) && h.action === a); if (k >= 0) { slots[i] = k; used.add(k); break; } } });
    for (let i = 0; i < 4; i++) {
      if (slots[i] !== null) continue;
      const k = hints.findIndex((h, j) => !used.has(j) && h.action !== 'ultimate' && h.action !== 'aim');
      if (k >= 0) { slots[i] = k; used.add(k); }
    }
    const rest = hints.map((h, j) => j).filter((j) => !used.has(j));
    rest.sort((a, b) => (hints[a].action === 'aim' ? -1 : 0) - (hints[b].action === 'aim' ? -1 : 0) || (hints[a].action === 'ultimate' ? 1 : 0) - (hints[b].action === 'ultimate' ? 1 : 0));
    const mk = (tag, cls, html) => { const e = document.createElement(tag); e.className = cls; e.innerHTML = html; return e; };
    const dia = this.$.abil, side = this.$.side;
    dia.textContent = ''; side.textContent = '';
    this._abEls = [];
    slots.forEach((k, i) => {
      if (k === null) return;
      const h = hints[k], full = String(h.label || '');
      const el = mk('div', `ab s${i}`, `<div class="ic">${abilityIcon(h)}<i class="cdr"></i><span class="bk">${this._glyph(h.action, pad)}</span></div><div class="lb"></div>`);
      el.querySelector('.lb').textContent = shortLabel(full);
      el.title = full;
      dia.appendChild(el); this._abEls.push({ el, idx: k, cd: -1, pill: false });
    });
    if (trickIdx >= 0) {
      const pips = mk('div', 'pips', '<i></i>'.repeat(11));
      pips.children[Math.max(0, Math.min(10, trickIdx))].classList.add('on');
      pips.title = 'Trick arrow'; side.appendChild(pips);
    }
    rest.slice(0, 4).forEach((k) => {
      const h = hints[k], full = String(h.label || '');
      const el = mk('div', `pill glass${h.action === 'aim' ? ' gad' : ''}`, `${this._glyph(h.action, pad)}<span class="t"></span>`);
      el.querySelector('.t').textContent = shortLabel(full);
      el.title = full;
      side.appendChild(el); this._abEls.push({ el, idx: k, cd: -1, pill: true });
    });
  }

  _paintAbilities(hints) {
    for (const a of this._abEls || []) {
      const h = hints[a.idx]; if (!h) continue;
      const cd = Math.round(Math.max(0, Math.min(1, h.cooldown || 0)) * 100) / 100;
      const ready = cd <= 0.01, act = !!h.active;
      if (cd !== a.cd) {
        if (a.cd > 0.01 && ready && !a.pill) { a.el.classList.remove('pop'); void a.el.offsetWidth; a.el.classList.add('pop'); }
        a.cd = cd; a.el.style.setProperty('--cd', cd);
        setCls(a.el, 'ready', ready); setCls(a.el, 'cool', !ready);
      }
      if (act !== a.act) { a.act = act; setCls(a.el, 'act', act); }
    }
  }

  _showDriveHint() {
    const pad = this._usePad();
    const items = [['throttle', 'Gas'], ['brake', 'Brake / reverse'], ['steer', 'Steer'], ['handbrake', 'Handbrake'], ['horn', 'Horn'], ['interact', 'Exit car']];
    this.$.dhint.innerHTML = `<b>DRIVING</b>` + items.map(([a, l]) => `<span>${this._glyph(a, pad)} ${l}</span>`).join('');
    this.$.dhint.classList.add('on');
    this._dhintT = 7;
  }

  _waypoint(op) {
    const g = this.game, cam = g.camera, wp = this.$.wp;
    if (!cam) return;
    const v = op.clone ? op.clone() : op;
    v.project(cam);
    const w = innerWidth, h = innerHeight;
    let x = (v.x * 0.5 + 0.5) * w, y = (-v.y * 0.5 + 0.5) * h;
    if (v.z > 1) { x = w - x; y = h - y; if (Math.abs(x - w / 2) < 1) x = w / 2; y = h - 60; }
    x = Math.max(50, Math.min(w - 50, x)); y = Math.max(60, Math.min(h - 120, y));
    wp.style.transform = `translate(${x}px, ${y}px)`;
    wp.classList.remove('hidden');
  }

  _drawMapBase(ctx, mm, a, b, cc, d, ox, oy, cx, cz, big) {
    const wt = mm?.water;
    const X = (x, z) => ox + a * (x - cx) + b * (z - cz), Y = (x, z) => oy + cc * (x - cx) + d * (z - cz);
    if (wt && Array.isArray(wt.polygon)) { // Singapore: bay polygon + open sea to the east
      ctx.fillStyle = 'rgba(40,110,170,0.55)';
      ctx.beginPath();
      wt.polygon.forEach(([wx, wz], i) => { if (i) ctx.lineTo(X(wx, wz), Y(wx, wz)); else ctx.moveTo(X(wx, wz), Y(wx, wz)); });
      ctx.closePath(); ctx.fill();
      if (wt.seaMinX !== undefined && mm.maxX !== undefined) {
        const e = mm.maxX + 800, zs = [mm.minZ - 800, mm.maxZ + 800];
        ctx.beginPath();
        ctx.moveTo(X(wt.seaMinX, zs[0]), Y(wt.seaMinX, zs[0])); ctx.lineTo(X(e, zs[0]), Y(e, zs[0]));
        ctx.lineTo(X(e, zs[1]), Y(e, zs[1])); ctx.lineTo(X(wt.seaMinX, zs[1]), Y(wt.seaMinX, zs[1]));
        ctx.closePath(); ctx.fill();
      }
    }
    const bl = mm?.buildings;
    if (!bl || !bl.length) return;
    ctx.fillStyle = 'rgba(70,90,150,0.55)';
    ctx.beginPath();
    const quad = (q) => {
      const hw = q.w / 2, hd = q.d / 2, x0 = q.x - hw, x1 = q.x + hw, z0 = q.z - hd, z1 = q.z + hd;
      ctx.moveTo(X(x0, z0), Y(x0, z0)); ctx.lineTo(X(x1, z0), Y(x1, z0)); ctx.lineTo(X(x1, z1), Y(x1, z1)); ctx.lineTo(X(x0, z1), Y(x0, z1)); ctx.closePath();
    };
    if (big) { for (let i = 0; i < bl.length; i++) quad(bl[i]); }
    else {
      // grid of 100 m cells over the building list, built once per world (the list is static after the city is built)
      let grid = this._mmGrid;
      if (!grid || grid.src !== bl || grid.n !== bl.length) {
        grid = this._mmGrid = { src: bl, n: bl.length, cells: new Map() };
        for (let i = 0; i < bl.length; i++) { const k = Math.floor(bl[i].x / 100) * 4096 + Math.floor(bl[i].z / 100); let c = grid.cells.get(k); if (!c) grid.cells.set(k, c = []); c.push(bl[i]); }
      }
      const R = 140 + 40, i0 = Math.floor((cx - R) / 100), i1 = Math.floor((cx + R) / 100), j0 = Math.floor((cz - R) / 100), j1 = Math.floor((cz + R) / 100);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        const c = grid.cells.get(i * 4096 + j); if (!c) continue;
        for (let k = 0; k < c.length; k++) { const q = c[k]; if (Math.abs(q.x - cx) <= 140 && Math.abs(q.z - cz) <= 140) quad(q); }
      }
    }
    ctx.fill();
  }

  _bakeBigMap(mm, W, a, d, cx, cz, ox, oy) {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = W;
    const c2 = canvas.getContext('2d', { willReadFrequently: true });
    this._drawMapBase(c2, mm, a, 0, 0, d, ox, oy, cx, cz, true);
    return { W, canvas };
  }

  _drawMap(p, op, driving) {
    const g = this.game, ctx = this.mmCtx, c = this.$.mmc, W = c.width, big = this._mapBig, sc = W / 336;
    ctx.clearRect(0, 0, W, W);
    const mm = g.world?.minimap;
    const pos = (g.base?.inside && g.world?.base?.iconPos) || p.pos;   // inside the base the arrow sits on the tower
    let a, b, cc, d, ox = W / 2, oy = W / 2, cx = 0, cz = 0;
    if (big) {
      const bd = g.world?.bounds;
      const size = mm?.size || (bd ? Math.max(bd.maxX - bd.minX, bd.maxZ - bd.minZ) : 800);
      cx = bd ? (bd.minX + bd.maxX) / 2 : 0; cz = bd ? (bd.minZ + bd.maxZ) / 2 : 0;
      const s = W / size * 0.96; a = s; b = 0; cc = 0; d = s;
    } else {
      const cam = g.camera;
      let fx = 0, fz = 1;
      if (cam) { const e = cam.matrixWorld.elements; fx = -e[8]; fz = -e[10]; const l = Math.hypot(fx, fz) || 1; fx /= l; fz /= l; }
      const s = (W / 2) / 120;
      a = -fz * s; b = fx * s; cc = -fx * s; d = -fz * s;
      cx = pos.x; cz = pos.z;
    }
    const X = (x, z) => ox + a * (x - cx) + b * (z - cz);
    const Y = (x, z) => oy + cc * (x - cx) + d * (z - cz);
    const inside = (x, y, m = 4) => big || Math.hypot(x - W / 2, y - W / 2) < W / 2 - m;
    // static layer (bay polygon + building blocks). The big map is baked once into an offscreen canvas and blitted; the small rotating
    // map draws only the buildings from the grid cells near the player, as ONE path (hundreds of fill() calls used to cost 3 to 5 ms a redraw).
    if (big) {
      const bk = this._mmBake?.W === W ? this._mmBake : (this._mmBake = this._bakeBigMap(mm, W, a, d, cx, cz, ox, oy));
      ctx.drawImage(bk.canvas, 0, 0);
    } else this._drawMapBase(ctx, mm, a, b, cc, d, ox, oy, cx, cz, false);
    // Avengers base: a tower badge (pinned to the edge of the minimap when it is out of range, so it always points the way home)
    const bs = mm?.base;
    if (bs) {
      let x = X(bs.x, bs.z), y = Y(bs.x, bs.z);
      if (!big) { const dx = x - W / 2, dy = y - W / 2, l = Math.hypot(dx, dy), m = W / 2 - 14 * sc; if (l > m) { x = W / 2 + dx / l * m; y = W / 2 + dy / l * m; } }
      const r = (big ? 11 : 9) * sc;
      ctx.save(); ctx.translate(x, y);
      ctx.fillStyle = '#0d2a55'; ctx.strokeStyle = '#7fe0ff'; ctx.lineWidth = 2 * sc;
      ctx.beginPath(); ctx.arc(0, 0, r, 0, 6.283); ctx.fill(); ctx.stroke();
      // a tapering tower with the A on it
      ctx.fillStyle = '#eaf8ff';
      ctx.beginPath(); ctx.moveTo(-r * 0.34, r * 0.62); ctx.lineTo(-r * 0.2, -r * 0.1); ctx.lineTo(-r * 0.1, -r * 0.5); ctx.lineTo(-r * 0.04, -r * 0.5); ctx.lineTo(-r * 0.04, -r * 0.8); ctx.lineTo(r * 0.04, -r * 0.8); ctx.lineTo(r * 0.04, -r * 0.2); ctx.lineTo(r * 0.2, -r * 0.1); ctx.lineTo(r * 0.34, r * 0.62); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#0d2a55'; ctx.lineWidth = 1.4 * sc;
      ctx.beginPath(); ctx.moveTo(-r * 0.2, r * 0.42); ctx.lineTo(0, -r * 0.05); ctx.lineTo(r * 0.2, r * 0.42); ctx.moveTo(-r * 0.1, r * 0.22); ctx.lineTo(r * 0.1, r * 0.22); ctx.stroke();
      ctx.restore();
      if (big) {
        ctx.font = `800 ${Math.round(12 * sc)}px sans-serif`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.lineWidth = 3 * sc; ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.strokeText(bs.name.toUpperCase(), x + r + 5 * sc, y);
        ctx.fillStyle = '#bff0ff'; ctx.fillText(bs.name.toUpperCase(), x + r + 5 * sc, y);
        ctx.textAlign = 'center';
      }
    }
    // shops
    const shops = g.weapons?.shops;
    if (shops?.length) {
      ctx.font = `800 ${Math.round(11 * sc)}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (const s of shops) {
        const sp = s?.pos ?? s; if (!sp) continue;
        const sx = sp.x ?? sp[0], sz = sp.z ?? sp[2] ?? sp[1];
        const x = X(sx, sz), y = Y(sx, sz);
        if (!inside(x, y, 8)) continue;
        const r = 7 * sc;
        ctx.fillStyle = '#1d8f63'; ctx.strokeStyle = '#d6ffe9'; ctx.lineWidth = 1.5 * sc;
        ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#fff'; ctx.fillText('$', x, y + 0.5);
      }
    }
    // police and other vehicle dots
    let dots = null;
    try { dots = g.vehicles?.mapDots?.(); } catch { dots = null; }
    if (dots?.length) {
      const flash = (performance.now() / 260 | 0) % 2;
      for (const q of dots) {
        const dp = q?.pos ?? q; if (!dp) continue;
        const dx = dp.x ?? dp[0], dz = dp.z ?? dp[2] ?? dp[1];
        const x = X(dx, dz), y = Y(dx, dz);
        if (!inside(x, y)) continue;
        const kind = q.kind ?? q.type ?? 'police';
        if (kind === 'police') ctx.fillStyle = flash ? '#3d7dff' : '#ff3b4e'; else ctx.fillStyle = q.color ?? '#c9d0e6';
        ctx.strokeStyle = '#000'; ctx.lineWidth = sc;
        ctx.beginPath(); ctx.arc(x, y, 4.5 * sc, 0, 6.283); ctx.fill(); ctx.stroke();
      }
    }
    // enemies
    const list = g.enemies?.list || [];
    for (let i = 0; i < list.length; i++) {
      const e = list[i]; if (e.alive === false || !e.pos) continue;
      const x = X(e.pos.x, e.pos.z), y = Y(e.pos.x, e.pos.z);
      if (!big && Math.hypot(x - W / 2, y - W / 2) > W / 2 - 4) continue;
      ctx.fillStyle = e.isBoss ? '#b04bff' : '#ff3b4e';
      ctx.beginPath(); ctx.arc(x, y, (e.isBoss ? 7 : 4) * sc, 0, 6.283); ctx.fill();
    }
    // a parked car that belongs to the player
    const own = g.vehicles?.ownCar;
    if (own?.pos && !driving) {
      const x = X(own.pos.x, own.pos.z), y = Y(own.pos.x, own.pos.z);
      if (inside(x, y, 6)) { ctx.fillStyle = '#ffd23a'; ctx.fillRect(x - 5 * sc, y - 3.5 * sc, 10 * sc, 7 * sc); }
    }
    // objective
    if (op) {
      let x = X(op.x, op.z), y = Y(op.x, op.z);
      if (!big) { const dx = x - W / 2, dy = y - W / 2, l = Math.hypot(dx, dy), m = W / 2 - 12; if (l > m) { x = W / 2 + dx / l * m; y = W / 2 + dy / l * m; } }
      ctx.fillStyle = '#ffe58a'; ctx.save(); ctx.translate(x, y); ctx.rotate(Math.PI / 4);
      const r = 6 * sc; ctx.fillRect(-r, -r, r * 2, r * 2); ctx.restore();
    }
    // player arrow (or the car you are driving)
    const yaw = driving ? (driving.yaw ?? p.yaw) : p.yaw;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const ang = Math.atan2(cc * fx + d * fz, a * fx + b * fz);
    const px = X(pos.x, pos.z), py = Y(pos.x, pos.z);
    ctx.save(); ctx.translate(px, py); ctx.rotate(ang);
    ctx.strokeStyle = '#000'; ctx.lineWidth = 2;
    if (driving) {
      ctx.fillStyle = '#ffd23a';
      ctx.beginPath(); ctx.roundRect?.(-10 * sc, -6 * sc, 20 * sc, 12 * sc, 3 * sc); if (!ctx.roundRect) ctx.rect(-10 * sc, -6 * sc, 20 * sc, 12 * sc); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(14 * sc, 0); ctx.lineTo(7 * sc, 5 * sc); ctx.lineTo(7 * sc, -5 * sc); ctx.closePath(); ctx.fill();
    } else {
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.moveTo(11 * sc, 0); ctx.lineTo(-8 * sc, 7 * sc); ctx.lineTo(-4 * sc, 0); ctx.lineTo(-8 * sc, -7 * sc); ctx.closePath(); ctx.stroke(); ctx.fill();
    }
    ctx.restore();
  }
}

// ---- ability icons: picked from the hint label / action so each hero reads sensibly -------------------
const ICON_PATHS = {
  web: '<path d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6 5.6 18.4"/><circle cx="12" cy="12" r="5"/>',
  arrow: '<path d="M4 20 20 4M20 4h-7M20 4v7M4 20l1-4M4 20l4-1"/>',
  zip: '<path d="M4 20c0-8 6-14 15-15M19 5h-5M19 5v5"/>',
  suit: '<path d="M12 3c3 3 7 4 7 9a7 7 0 0 1-14 0c0-5 4-6 7-9z"/>',
  dash: '<path d="M5 6l6 6-6 6M12 6l6 6-6 6"/>',
  missile: '<path d="M12 2c3 3 4 7 3 12H9c-1-5 0-9 3-12zM9 14l-3 4M15 14l3 4M12 17v4"/>',
  beam: '<circle cx="6" cy="12" r="3"/><path d="M11 12h11M11 8l10-3M11 16l10 3"/>',
  bolt: '<path d="M13 2 5 14h6l-1 8 8-12h-6z"/>',
  claw: '<path d="M6 4l2 16M12 3l1 18M18 4l-1 16"/>',
  shield: '<path d="M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z"/>',
  hammer: '<path d="M5 4h10v6H5zM10 10v11"/>',
  hex: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><circle cx="12" cy="12" r="2"/>',
  bomb: '<circle cx="11" cy="14" r="6"/><path d="M15 9l4-4M17 3l4 4"/>',
  heal: '<path d="M12 5v14M5 12h14"/>',
  fist: '<path d="M6 10h10a3 3 0 0 1 0 6H8a3 3 0 0 1-2-6zM8 10V7M11 10V6M14 10V7"/>',
  hook: '<path d="M12 3v12a4 4 0 0 1-8 0M12 3l-3 3M12 3l3 3"/>',
  gadget: '<circle cx="12" cy="12" r="8"/><path d="M12 8v8M8 12h8"/>',
  ult: '<path d="M12 2l2.6 6.4L21 9l-5 4.4L17.6 20 12 16.6 6.4 20 8 13.4 3 9l6.4-.6z"/>',
};
const ICON_RULES = [
  [/missile|rocket|legion|lock/, 'missile'], [/laser|beam|repulsor|proton|cannon|blast|unibeam/, 'beam'], [/lightning|thunder|storm|bifrost/, 'bolt'],
  [/claw|feral|pounce|berserk|slash|blade/, 'claw'], [/shield|block|nano/, 'shield'], [/hammer|mjolnir/, 'hammer'], [/grapple|hook/, 'hook'],
  [/zip|pull|leap/, 'zip'], [/suit|symbiote|rampage|rage|venom|carnage/, 'suit'], [/bomb|grenade|burst/, 'bomb'],
  [/heal|cleanse|purg|regen|aura/, 'heal'], [/hex|chaos|reality|telekin|mind|lift|warp|levit/, 'hex'],
  [/dodge|dash|roll|vault|parry|flip|evade/, 'dash'], [/swing|web wing|glide|fly/, 'web'], [/shot|shoot|bow|arrow|nock|volley|trick|shooter|gadget/, 'arrow'],
  [/palm|thruster|strike|smash|slam|pound|punch|attack|clap|throw/, 'fist'],
];
const ACTION_ICON = { swing: 'web', dodge: 'dash', ultimate: 'ult', aim: 'gadget', attack: 'fist', special: 'arrow', ability: 'zip', ability2: 'hex' };
function abilityIcon(h) {
  const t = `${h.label || ''} ${h.key || ''}`.toLowerCase();
  let k = null;
  for (const [re, name] of ICON_RULES) if (re.test(t)) { k = name; break; }
  k = k || ACTION_ICON[h.action] || 'gadget';
  return `<svg viewBox="0 0 24 24">${ICON_PATHS[k]}</svg>`;
}
/** "Repulsor | Hold: Laser" -> "Repulsor", "Triple Shot (K / R1)" -> "Triple Shot". Full text stays in the tooltip. */
const shortLabel = (l) => String(l).split(/\s*(?:\||\()/)[0].trim() || String(l);

const SCOPE_SVG = `<svg viewBox="-100 -100 200 200" preserveAspectRatio="xMidYMid meet" fill="none" stroke="#000" stroke-width="0.5">
  <circle r="62" stroke="rgba(255,255,255,0.12)" stroke-width="0.8"/><circle r="61" stroke="rgba(0,0,0,0.9)" stroke-width="2"/>
  <path d="M-62 0H-6M6 0H62M0 -62V-6M0 6V62" stroke="#000" stroke-width="0.6"/>
  <path d="M-62 0H-20M20 0H62M0 -62V-20M0 20V62" stroke="#000" stroke-width="1.6"/>
  ${[-40, -30, -20, -10, 10, 20, 30, 40].map((x) => `<circle cx="${x}" cy="0" r="0.9" fill="#000" stroke="none"/><circle cx="0" cy="${x}" r="0.9" fill="#000" stroke="none"/>`).join('')}
  <circle r="0.7" fill="#d22" stroke="none"/></svg>`;

// ---- crosshairs ------------------------------------------------------------------------------
const XS = (inner) => `<svg viewBox="-24 -24 48 48" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round">${inner}</svg>`;
const XH = {
  pistol: XS('<circle r="1.4" fill="#fff" stroke="none"/><path d="M-13 0h-6M13 0h6M0 -13v-6M0 13v6"/>'),
  rifle: XS('<circle r="1.2" fill="#fff" stroke="none"/><path d="M-8 0h-12M8 0h12M0 8v12"/>'),
  shotgun: XS('<circle r="15"/><circle r="1.4" fill="#fff" stroke="none"/><path d="M0 -15v-4M0 15v4M-15 0h-4M15 0h4"/>'),
  sniper: XS('<circle r="1.2" fill="#f33" stroke="none"/>'),
  gun: XS('<circle r="1.4" fill="#fff" stroke="none"/><path d="M-13 0h-6M13 0h6M0 -13v-6M0 13v6"/>'),
  launcher: XS('<circle r="13"/><circle r="1.4" fill="#fff" stroke="none"/><path d="M-13 0h-6M13 0h6M0 13v6"/>'),
  hammer: XS('<path d="M-9 -9h18v8h-18zM0 -1v12"/>'),
  shield: XS('<circle r="11"/><circle r="5"/><circle r="1.2" fill="#fff" stroke="none"/>'),
  web: XS('<circle r="11"/><circle r="1.4" fill="#fff" stroke="none"/><path d="M0 -11v-8M0 11v8M-11 0h-8M11 0h8M8 -8l4 -4M-8 -8l-4 -4M8 8l4 4M-8 8l-4 4" stroke-width="1.2"/>'),
  repulsor: XS('<circle r="10"/><circle r="5"/><circle r="1.2" fill="#fff" stroke="none"/>'),
  hex: XS('<path d="M0 -12 10.4 -6V6L0 12-10.4 6V-6z"/><circle r="1.4" fill="#fff" stroke="none"/>'),
  bow: XS('<circle r="12" stroke-dasharray="3 5"/><circle r="1.4" fill="#fff" stroke="none"/><path d="M0 -12v-7M0 12v7M-12 0h-7M12 0h7"/>'),
};

// ---- DualShock 4 diagram (Controls v2) --------------------------------------------------------
function ds4Svg() {
  const L = (x1, y1, x2, y2) => `<line class="ln" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
  const labelsL = [
    ['L2 · Ability 2 / Aim / Brake', 58, 222, 76], ['L1 · Ability', 86, 220, 96], ['D-pad ↑ · Hero wheel (hold)', 114, 240, 144],
    ['D-pad ◀ ▶ · Quick switch', 142, 224, 160], ['D-pad ↓ · Next weapon', 170, 240, 176],
    ['Left stick · Move / Steer', 214, 285, 210], ['L3 (click) · Sprint / Horn', 244, 292, 214],
  ];
  const labelsR = [
    ['R2 · Swing / Fly / Fire / Gas', 58, 478, 76], ['R1 · Special', 86, 480, 96], ['△ · Interact (car, shop)', 114, 460, 130],
    ['○ · Dodge', 142, 490, 160], ['✕ · Jump / Handbrake', 170, 462, 190], ['□ · Attack', 198, 434, 162],
    ['Right stick · Camera', 226, 410, 210], ['R3 (click) · ULTIMATE', 254, 402, 214],
  ];
  let t = '';
  for (const [s, y, tx, ty] of labelsL) t += `<text x="6" y="${y}">${s}</text>${L(214, y - 4, tx, ty)}`;
  for (const [s, y, tx, ty] of labelsR) t += `<text x="694" y="${y}" text-anchor="end">${s}</text>${L(486, y - 4, tx, ty)}`;
  t += `<text x="260" y="22" text-anchor="end">Touchpad / Share · Map</text>${L(266, 20, 330, 110)}<text x="440" y="22">Options · Pause</text>${L(436, 20, 438, 116)}`;
  return `<svg viewBox="0 0 700 330" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="DualShock 4 controls">
    <path d="M210 100C190 100 160 120 145 180C130 240 125 300 155 310C190 320 210 260 240 225L460 225C490 260 510 320 545 310C575 300 570 240 555 180C540 120 510 100 490 100Z" fill="#161a33" stroke="#7d8ac9" stroke-width="2"/>
    <rect x="190" y="62" width="60" height="24" rx="8" fill="#2a3160" stroke="#9aa6e6"/><rect x="450" y="62" width="60" height="24" rx="8" fill="#2a3160" stroke="#9aa6e6"/>
    <rect x="185" y="88" width="72" height="14" rx="6" fill="#39427a" stroke="#9aa6e6"/><rect x="443" y="88" width="72" height="14" rx="6" fill="#39427a" stroke="#9aa6e6"/>
    <rect x="295" y="108" width="110" height="52" rx="8" fill="#10132a" stroke="#9aa6e6"/>
    <rect x="262" y="114" width="14" height="8" rx="3" fill="#39427a"/><rect x="430" y="114" width="14" height="8" rx="3" fill="#39427a"/>
    <path d="M232 144h16v12h12v16h-12v12h-16v-12h-12v-16h12z" fill="#39427a" stroke="#9aa6e6"/>
    <circle cx="460" cy="132" r="11" fill="#162a22" stroke="#62e0b4"/><text x="460" y="137" text-anchor="middle" style="fill:#62e0b4;font-size:14px">△</text>
    <circle cx="488" cy="160" r="11" fill="#2a1620" stroke="#ff6b7e"/><text x="488" y="165" text-anchor="middle" style="fill:#ff6b7e;font-size:14px">○</text>
    <circle cx="460" cy="188" r="11" fill="#16203a" stroke="#7aa8ff"/><text x="460" y="193" text-anchor="middle" style="fill:#7aa8ff;font-size:14px">✕</text>
    <circle cx="432" cy="160" r="11" fill="#2a1630" stroke="#ff9ad8"/><text x="432" y="165" text-anchor="middle" style="fill:#ff9ad8;font-size:14px">□</text>
    <circle cx="305" cy="208" r="25" fill="#10132a" stroke="#9aa6e6" stroke-width="2"/><circle cx="305" cy="208" r="13" fill="#39427a"/>
    <circle cx="395" cy="208" r="25" fill="#10132a" stroke="#ffe58a" stroke-width="2"/><circle cx="395" cy="208" r="13" fill="#39427a"/>
    <circle cx="350" cy="186" r="7" fill="#39427a" stroke="#9aa6e6"/>
    ${t}</svg>`;
}

installCampaignUI(HUD, { ORDER, HERO_INFO, EMBLEM, esc, fmtTime, cssColor });
installSettingsUI(HUD, { esc });
installBaseUI(HUD, { ORDER, HERO_INFO, EMBLEM, esc });
