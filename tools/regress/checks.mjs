// Check registry. Each check: { name, maps?, fresh?, settings?, allowErrors?, run(ctx) }.
// Page-side code runs through ctx.ev(fn, arg) with window.qa helpers (see tools/regress.mjs).
import { core } from './core.mjs';
import { vehicles } from './vehicles.mjs';
import { vehicles2 } from './vehicles2.mjs';
import { weapons } from './weapons.mjs';
import { campaign, settings } from './campaign.mjs';
import { soak } from './soak.mjs';
import { enemies } from './enemies.mjs';
import { heroes } from './heroes.mjs';
import { powers } from './powers.mjs';
import { ironman } from './ironman.mjs';
import { sentry } from './sentry.mjs';
import { doom } from './doom.mjs';
import { base } from './base.mjs';
import { loco } from './loco.mjs';
import { npc, npcShots } from './npc.mjs';
import { perf } from './perf.mjs';

export const ALL_CHECKS = [...core, ...vehicles, ...vehicles2, ...weapons, ...campaign, ...settings, ...enemies, ...heroes, ...powers, ...ironman, ...sentry, ...doom, ...base, ...loco, ...npc, ...npcShots, ...perf, ...soak];
