// Iron Man suit registry. Pure data (no three.js import) so the base UI can import it cheaply:
//   import { SUITS, SUIT_ORDER, DEFAULT_SUIT } from '../models/ironman_suits.js';
//   game.heroes.ironman.setSuit(id)   game.heroes.ironman.suitId
// Each entry: { id, name, blurb, swatch, stats, loadout, look }
//   stats    gameplay numbers (read by src/heroes/IronMan.js and shown by the base UI):
//              hp        max health
//              armor     fraction of incoming damage ignored (0..0.6)
//              flight    multiplier on hover / boost speed
//              damage    multiplier on weapon damage
//              energyMax reactor pool size (the HUD bar always shows 0..100 percent)
//              regen     multiplier on reactor regeneration
//              stealth   0..1, strength of the cloak burst (centurion only)
//              slots     reactor module slots available to base upgrades (each upgrade uses slot space and drains reactor energy)
//   loadout  which weapon replaces which: missiles 'swarm' | 'heavy' | 'minigun', plus short feature tags for the UI
//   look     model recipe read by src/models/ironman_armor.js
// The player's choice persists in localStorage under SUIT_KEY and is validated against SUITS on load.

export const SUIT_KEY = 'sm-ironman-suit';
export const DEFAULT_SUIT = 'mk-starter';

export const SUITS = {
  'mk-starter': {
    id: 'mk-starter', name: 'Starter Armour', swatch: ['#a60f1a', '#e2a838'],
    blurb: 'Hot-rod red with a gold faceplate. Sharp faceted plates, a diamond arc reactor and a balanced loadout.',
    stats: { hp: 130, armor: 0.05, flight: 1.0, damage: 1.0, energyMax: 100, regen: 1.0, stealth: 0, slots: 4 },
    loadout: { missiles: 'swarm', tags: ['Repulsors', 'Micro-missile swarm', 'Wrist laser', 'Unibeam'] },
    look: { angular: true, helmet: 'hotrod', reactor: 'diamond', k: 1.0, limb: 1.0, shoulder: 1.0, chest: 1.0, leg: 1.0, fist: 1.0,
      primary: 0xa30e18, secondary: 0xe3aa3a, trim: 0x3b3d46, eye: 0xd8f4ff, glow: 0x9fe3ff },
  },
  classic: {
    id: 'classic', name: 'Classic Gold-Red', swatch: ['#e6b23c', '#b01220'],
    blurb: 'The familiar rounded gold-and-red shell. Smooth armour, forgiving and quick on the draw.',
    stats: { hp: 125, armor: 0, flight: 1.05, damage: 1.0, energyMax: 100, regen: 1.1, stealth: 0, slots: 4 },
    loadout: { missiles: 'swarm', tags: ['Repulsors', 'Micro-missile swarm', 'Wrist laser', 'Fast reactor'] },
    look: { angular: false, helmet: 'classic', reactor: 'round', k: 1.0, limb: 1.0, shoulder: 1.0, chest: 1.0, leg: 1.0, fist: 1.0,
      primary: 0xe0a936, secondary: 0xb01220, trim: 0x4a3a3e, eye: 0xe6f6ff, glow: 0x9fe3ff },
  },
  centurion: {
    id: 'centurion', name: 'Silver Centurion', swatch: ['#c9ced6', '#c01a28'],
    blurb: 'Silver and red, 1980s comic style. Fastest flyer, with a cloak burst on every air dart. Lightly armoured.',
    stats: { hp: 110, armor: 0, flight: 1.22, damage: 0.95, energyMax: 100, regen: 1.0, stealth: 0.75, slots: 5 },
    loadout: { missiles: 'swarm', tags: ['Cloak burst', 'Fast flight', 'Repulsors', 'Unibeam'] },
    look: { angular: false, helmet: 'centurion', reactor: 'hex', k: 1.02, limb: 0.96, shoulder: 1.12, chest: 1.0, leg: 0.96, fist: 0.95,
      primary: 0xc6ccd6, secondary: 0xc01a28, trim: 0x3a3d48, eye: 0xdff6ff, glow: 0xa8e8ff },
  },
  heavy: {
    id: 'heavy', name: 'Heavy Frame', swatch: ['#8e1018', '#d49b30'],
    blurb: 'Hulkbuster-lite. Slab shoulders and siege fists: far more health and armour, slower in the air, heavier pound.',
    stats: { hp: 210, armor: 0.32, flight: 0.78, damage: 1.2, energyMax: 100, regen: 0.9, stealth: 0, slots: 6 },
    loadout: { missiles: 'heavy', tags: ['Heavy swarm', 'Siege fists', 'Wide ground pound', 'Slow flight'] },
    look: { angular: true, helmet: 'heavy', reactor: 'diamond', k: 1.1, limb: 1.45, shoulder: 1.6, chest: 1.5, leg: 1.4, fist: 1.75,
      primary: 0x84101a, secondary: 0xd29a2e, trim: 0x3c3c44, eye: 0xffe9b8, glow: 0xffc070, vents: true },
  },
  warmachine: {
    id: 'warmachine', name: 'War Machine', swatch: ['#51555e', '#9aa0aa'],
    blurb: 'Gunmetal heavy armour with a shoulder minigun in place of the micro-missiles. Sustained fire, solid armour.',
    stats: { hp: 165, armor: 0.2, flight: 0.92, damage: 1.1, energyMax: 100, regen: 1.0, stealth: 0, slots: 5 },
    loadout: { missiles: 'minigun', tags: ['Shoulder minigun', 'Wrist laser', 'Repulsors', 'Armoured'] },
    look: { angular: true, helmet: 'wm', reactor: 'round', k: 1.05, limb: 1.2, shoulder: 1.3, chest: 1.25, leg: 1.2, fist: 1.25,
      primary: 0x4d515a, secondary: 0x9ba1ac, trim: 0x30323a, eye: 0xdff6ff, glow: 0xa8e8ff, cannon: true },
  },
};

export const SUIT_ORDER = ['mk-starter', 'classic', 'centurion', 'heavy', 'warmachine'];

export function isSuit(id) { return typeof id === 'string' && Object.prototype.hasOwnProperty.call(SUITS, id); }

/** Saved suit id (validated), or the default when nothing valid is stored / storage is unavailable. */
export function loadSuitId() {
  try {
    const v = globalThis.localStorage?.getItem(SUIT_KEY);
    if (isSuit(v)) return v;
  } catch { /* private window / blocked storage */ }
  return DEFAULT_SUIT;
}
export function saveSuitId(id) {
  if (!isSuit(id)) return false;
  try { globalThis.localStorage?.setItem(SUIT_KEY, id); return true; } catch { return false; }
}
