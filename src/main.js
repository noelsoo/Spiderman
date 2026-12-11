// Entry point and orchestrator. Owns the renderer, the loop and the shared `game` context
// that every subsystem receives. Subsystems never import each other's instances; they go through `game`.
//
//   game.scene / game.camera / game.renderer   three.js objects
//   game.post      post-processing pipeline   (src/render/post.js)
//   game.events    Events        pub/sub bus                                (src/core/events.js)
//   game.physics   Physics       static city collision + raycasts           (src/core/physics.js)
//   game.input     Input         keyboard/mouse/gamepad actions             (src/core/input.js)
//   game.cam       ThirdPersonCamera                                         (src/core/camera.js)
//   game.world     World         city, sky, lighting, water                 (src/world/)
//   game.fx        FX            particles, beams, shockwaves, damage text  (src/combat/fx.js)
//   game.combat    Combat        melee, AoE, projectiles, hitscan           (src/combat/combat.js)
//   game.enemies   EnemyManager  goons, hunters, Venom boss, waves          (src/enemies/)
//   game.vehicles  Vehicles      traffic, drivable/stealable cars, police   (src/vehicles/)
//   game.peds      Peds          pedestrians                                (src/peds/)
//   game.economy   Economy       cash                                       (src/weapons/economy.js)
//   game.weapons   Weapons       guns, ammo, aiming, shops                  (src/weapons/)
//   game.audio     AudioEngine   synthesised SFX + music                    (src/audio/audio.js)
//   game.hud       HUD           health, focus, menus, wheel, prompts       (src/ui/hud.js)
//   game.player    Hero          the active hero                            (src/heroes/)
import * as THREE from 'three';

import { Events } from './core/events.js';
import { Physics } from './core/physics.js';
import { Input } from './core/input.js';
import { ThirdPersonCamera } from './core/camera.js';
import { createPost } from './render/post.js';
import { DynamicResolution } from './render/dynres.js';
import { World } from './world/index.js';
import { SingaporeWorld } from './world/sg/index.js';
import { FX } from './combat/fx.js';
import { Combat } from './combat/combat.js';
import { EnemyManager } from './enemies/index.js';
import './enemies/villains/index.js';
import { Vehicles } from './vehicles/index.js';
import { Peds } from './peds/index.js';
import { Economy } from './weapons/economy.js';
import { Weapons } from './weapons/index.js';
import { Campaign } from './campaign/index.js';
import { BaseCamp } from './world/base/camp.js';
import { AudioEngine } from './audio/audio.js';
import { HUD } from './ui/hud.js';
import { DEFAULTS, installSettings, skipFrame } from './ui/settings-core.js';
import { preloadModels } from './models/index.js';
import { SpiderMan } from './heroes/SpiderMan.js';
import { IronMan } from './heroes/IronMan.js';
import { Hulk } from './heroes/Hulk.js';
import { Thor } from './heroes/Thor.js';
import { Wolverine } from './heroes/Wolverine.js';
import { CaptainAmerica } from './heroes/CaptainAmerica.js';
import { Hawkeye } from './heroes/Hawkeye.js';
import { ScarletWitch } from './heroes/ScarletWitch.js';
import { VenomHero } from './heroes/VenomHero.js';
import { CarnageHero } from './heroes/CarnageHero.js';
import { AntiVenomHero } from './heroes/AntiVenomHero.js';
import { Sentry } from './heroes/Sentry.js';

const _camA = new THREE.Vector3(), _camB = new THREE.Vector3();

export const HERO_ORDER = ['spiderman', 'ironman', 'hulk', 'thor', 'wolverine', 'captain', 'hawkeye', 'scarlet', 'venom', 'carnage', 'antivenom', 'sentry'];
const HERO_CLASSES = {
  spiderman: SpiderMan, ironman: IronMan, hulk: Hulk, thor: Thor,
  wolverine: Wolverine, captain: CaptainAmerica, hawkeye: Hawkeye, scarlet: ScarletWitch,
  venom: VenomHero, carnage: CarnageHero, antivenom: AntiVenomHero, sentry: Sentry,
};

class Game {
  constructor() {
    const app = document.getElementById('app');
    this.settings = loadSettings();

    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, this.settings.quality === 'ultra' ? 2 : this.settings.quality === 'high' ? 1.5 : 1));
    this.renderer.setSize(innerWidth, innerHeight);
    this.renderer.shadowMap.enabled = this.settings.quality !== 'low';
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    app.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 4000);
    this.post = createPost(this);

    this.events = new Events();
    this.physics = new Physics(40);
    this.input = new Input(this.renderer.domElement);
    this.input.invertY = this.settings.invertY;
    if (this.settings.padRemap) this.input.padRemap = { ...this.settings.padRemap };
    this.cam = new ThirdPersonCamera(this.camera, this.physics);

    if (this.settings.map !== 'singapore') this.settings.map = 'nyc';
    this.world = this.settings.map === 'singapore' ? new SingaporeWorld(this) : new World(this);
    this.fx = new FX(this);
    this.combat = new Combat(this);
    this.enemies = new EnemyManager(this);
    this.economy = new Economy(this);
    this.campaign = new Campaign(this);
    this.mode = 'freeroam';   // 'freeroam' | 'campaign'
    this.weapons = new Weapons(this);
    this.vehicles = new Vehicles(this);
    this.peds = new Peds(this);
    this.audio = new AudioEngine(this);
    this.hud = new HUD(this);
    this.base = new BaseCamp(this);   // Avengers base camp (src/world/base): interior hub, doors, stations
    installSettings(this);   // applies game.settings to every subsystem (src/ui/settings-core.js)
    this.dynres = new DynamicResolution(this);   // pixel budget per tier + dynamic render scale (src/render/dynres.js)
    this.dynres.apply();

    this.heroes = {};
    this.player = null;
    this.state = 'loading'; // loading | menu | playing | paused | overlay | gameover
    this.overlay = null;    // { update(rawDt) → false to close, onClose?() } while state === 'overlay'
    this.time = 0;
    this.timeScale = 1;
    this._slowmo = 0;
    this._switchCd = 0;
    this.clock = new THREE.Clock();

    addEventListener('resize', () => this.onResize());
    this.input.on('gamepadconnected', (p) => this.hud.toast(`Controller connected: ${prettyPad(p.id)}`));
    this.input.on('gamepaddisconnected', () => this.hud.toast('Controller disconnected'));
    this.input.on('pointerlock', (locked) => { if (!locked && this.state === 'playing' && this.input.lastDevice === 'keyboard' && !this.input.lockFailed) this.pause(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.state === 'playing') this.pause(); });
  }

  async init() {
    this.hud.setLoading(0.05, 'Loading assets');
    await preloadModels((p) => this.hud.setLoading(0.05 + p * 0.3, 'Loading models'));
    const mapName = this.world.id === 'singapore' ? 'Building Singapore' : 'Building New York';
    this.hud.setLoading(0.4, mapName);
    await this.world.build((p) => this.hud.setLoading(0.4 + p * 0.4, mapName));
    this.base.build();
    this.hud.setLoading(0.82, 'Filling the streets');
    await this.vehicles.build?.();
    await this.peds.build?.();
    await this.weapons.build?.();
    this.hud.setLoading(0.9, 'Suiting up');
    for (const id of HERO_ORDER) this.heroes[id] = new HERO_CLASSES[id](this);
    this.hud.setLoading(0.96, 'Warming up');
    this._prewarm();
    this.hud.setLoading(1, 'Ready');
    this.state = 'menu';
    this.hud.showTitle();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  /** Compile every shader program and run the first-use code paths before the player sees the menu, so the first hero switch, goon wave
   *  or ability does not hitch (a first render of a new material costs 30 to 1000 ms). Hidden objects are skipped by renderer.compile, so
   *  they are made visible for the call. Failures are ignored: this is only an optimisation. */
  _prewarm() {
    const shown = [];
    const show = (o) => { if (o && !o.visible) { o.visible = true; shown.push(o); } };
    try {
      for (const h of Object.values(this.heroes)) show(h.model?.group);
      // one of each common enemy, parked far from everything, then removed again
      const far = new THREE.Vector3(0, -200, 0), made = [];
      for (const kind of ['goon', 'hunter']) { try { const e = this.enemies.spawn(kind, far, {}); made.push(e); show(e.root); } catch { /* optional */ } }
      this.fx?.burst?.(far, 0xffffff, 4, 1, 0.1, 0.1);
      this.renderer.compile(this.scene, this.camera);
      for (const e of made) { e.alive = false; e.removed = true; e.hp = 0; }
      this.enemies.list = this.enemies.list.filter((e) => !made.includes(e));
      for (const e of made) { try { e.dispose?.(); } catch { /* ignore */ } }
    } catch (err) { console.warn('[prewarm]', err); }
    for (const o of shown) o.visible = false;
  }

  /** Called by the title menu. */
  /** Start a campaign mission (called by the campaign menu). */
  beginMission(missionId, heroId = 'spiderman') {
    this.begin(heroId, { mode: 'campaign', missionId });
  }

  begin(heroId = 'spiderman', { mode = 'freeroam', missionId = null } = {}) {
    this.mode = mode;
    this.base?.reset();   // leaving the base interior (restart / mission start from the Mission Table) puts the map back first
    const sp = this.world.spawnPoint ?? { pos: new THREE.Vector3(0, 0, 0), yaw: 0 };
    this.vehicles.reset?.();
    this.peds.reset?.();
    this.weapons.reset?.();
    this.economy.reset?.();
    for (const h of Object.values(this.heroes)) { h.hp = h.maxHp; h.focus = 0; h.deactivate(); }
    this.player = this.heroes[heroId] ?? this.heroes.spiderman;
    this.player.activate(sp.pos, null, sp.yaw);
    this.cam.recenter(sp.yaw);
    this.enemies.reset?.();
    this.enemies.mode = mode;
    this.campaign.stop?.();
    if (mode === 'campaign') this.campaign.start(missionId);
    else this.enemies.start?.();
    this.hud.setHero(this.player);
    this.audio.unlock?.();
    this.audio.music?.('roam');
    this.overlay = null;
    this.state = 'playing';
    this.input.requestPointerLock();
  }

  switchHero(id) {
    if (!this.player || id === this.player.id || this._switchCd > 0) return false;
    const old = this.player, next = this.heroes[id];
    if (!next || next.hp <= 0) return false;
    this._switchCd = 0.6;
    const pos = old.pos.clone(), vel = old.vel.clone(), yaw = old.yaw;
    old.deactivate();
    next.activate(pos, vel, yaw);
    next.focus = Math.max(next.focus, old.focus * 0.5);
    this.player = next;
    this.vehicles.onHeroSwitch?.(old, next);
    this.weapons.onHeroSwitch?.(old, next);
    this.events.emit('hero:switch', { from: old, to: next });
    if (!this.vehicles.driving) {
      this.fx.burst?.(next.center, next.color, 40, 8);
      this.fx.ring?.(pos.clone().setY(pos.y + 0.1), 4, next.color);
    }
    this.audio.play('switch');
    this.hud.setHero(next);
    this.hud.toast(next.name);
    return true;
  }

  pause() {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.input.exitPointerLock();
    this.hud.showPause();
    this.audio.duck?.(true);
  }
  resume() {
    if (this.state !== 'paused' && this.state !== 'overlay') return;
    this.state = 'playing';
    this.overlay = null;
    this.hud.hideMenus();
    this.input.requestPointerLock();
    this.audio.duck?.(false);
  }

  /** Modal in-game UI (weapon shop etc.). The handler gets update(rawDt) each frame and returns false to close. */
  openOverlay(handler) {
    if (this.state !== 'playing') return false;
    this.overlay = handler; this.state = 'overlay';
    this.input.exitPointerLock();
    this.audio.duck?.(true);
    return true;
  }
  closeOverlay() {
    if (this.state !== 'overlay') return;
    const h = this.overlay; this.overlay = null;
    h?.onClose?.();
    this.state = 'playing';
    this.input.requestPointerLock();
    this.audio.duck?.(false);
  }

  onPlayerDown(hero) {
    // Another hero tags in if any are still standing, otherwise game over.
    const alive = HERO_ORDER.filter((id) => this.heroes[id].hp > 0 && id !== hero.id);
    if (alive.length) {
      setTimeout(() => {
        if (this.player !== hero) return;
        this._switchCd = 0; this.switchHero(alive[0]);
        this.hud.toast(`${hero.name} is down! ${this.heroes[alive[0]].name} tags in`);
      }, 900);
    } else {
      setTimeout(() => {
        this.state = 'gameover'; this.input.exitPointerLock();
        if (this.mode === 'campaign' && this.campaign.onFail) this.campaign.onFail('All heroes are down');
        else this.hud.showGameOver(this.enemies.stats ?? {});
      }, 1200);
    }
  }

  onVictory(stats) { this.state = 'gameover'; this.input.exitPointerLock(); this.hud.showVictory?.(stats ?? this.enemies.stats ?? {}); }

  /** Brief slow motion for finishers. */
  slowmo(seconds = 0.4, scale = 0.25) { this._slowmo = seconds; this.timeScale = scale; }

  frame() {
    const now = performance.now();
    if (skipFrame(this, now)) return;   // frame-rate cap (settings)
    this.dynres.update(now);
    const rawDt = Math.min(this.clock.getDelta(), 1 / 20);
    if (this._slowmo > 0) { this._slowmo -= rawDt; if (this._slowmo <= 0) this.timeScale = 1; }
    this.input.update(rawDt);
    let dt = rawDt * this.timeScale;

    if (this.state === 'playing') {
      this._switchCd -= rawDt;
      // Character wheel (hold Tab / D-pad up): HUD reads the sticks, then we freeze the hero's controls.
      const wheelOpen = this.hud.updateWheel?.(rawDt) ?? false;
      if (wheelOpen) { dt = rawDt * 0.12; this.input.consumeSticks(); }
      this.time += dt;
      const bBusy = !!this.base?.busy, inBase = !!this.base?.inside;   // base camp: frozen during its fades; the map's sim pauses while inside

      if (this.input.pressed('pause')) { this.pause(); }
      else {
        if (!wheelOpen && !bBusy) {
          if (this.input.pressed('heroNext')) this.cycleHero(1);
          if (this.input.pressed('heroPrev')) this.cycleHero(-1);
          for (let i = 0; i < HERO_ORDER.length; i++) if (this.input.pressed('hero' + (i + 1))) this.switchHero(HERO_ORDER[i]);
          if (this.input.pressed('recenter')) this.cam.recenter(this.vehicles.driving?.yaw ?? this.player.yaw);
          if (this.input.pressed('interact')) {
            if (this.base?.tryInteract?.()) this.input.consume('interact');
            else if (this.vehicles.tryInteract?.()) this.input.consume('interact');
            else if (this.weapons.tryInteract?.()) this.input.consume('interact');
          }
        }

        // this frame's look input first, so movement directions and aim rays use it (the camera used to apply it after the hero had moved)
        const lookFocus = this.vehicles.driving ?? this.player;
        this.cam.applyLook(rawDt, this.input.look, { speed: lookFocus.vel?.length?.() ?? 0, yaw: lookFocus.yaw });
        const driving = this.vehicles.driving;
        if (!driving) {
          if (!wheelOpen && !bBusy) this.weapons.update(dt);      // consumes aim/fire inputs while a gun is out
          if (!wheelOpen && !bBusy) this.player.update(dt);
          else { this.player.syncModel?.(dt); }
        }
        else if (!wheelOpen) this.weapons.updateDriving?.(dt, driving);   // drive-by: hold aim (RMB / L1), fire (LMB / R1)
        if (!inBase) { this.vehicles.update(dt); this.peds.update(dt); }   // traffic + the car being driven (reads input itself) + pedestrians
        const focus = this.vehicles.driving ?? this.player;
        this.cam.update(rawDt, focus.pos, this.input.look, { speed: focus.vel?.length?.() ?? 0, yaw: focus.yaw });
        this._cameraAvoidVehicles(focus);
        this.camera.updateMatrixWorld();                 // HUD projection, culling and fx read the camera matrices later this frame: use this frame's pose
        if (!inBase) this.campaign.update?.(dt);
        this.enemies.update(dt);                         // returns early while the hero is in the base (no spawns, waves paused)
        this.combat.update(dt);
      }
    } else if (this.state === 'overlay') {
      if (this.overlay && this.overlay.update?.(rawDt) === false) this.closeOverlay();
      dt = 0;
    } else if (this.state === 'paused' && this.player && this.hud.screen?.name === 'settings') {
      // live camera preview while tweaking camera options from the pause menu
      this.cam.update(rawDt, this.player.pos, { x: 0, y: 0 }, { speed: 0 });
    } else if (this.state === 'menu') {
      // slow orbit over the city behind the title screen
      this.cam.update(rawDt, this.world.menuFocus ?? new THREE.Vector3(0, 60, 0), { x: rawDt * 0.045, y: Math.cos(performance.now() * 0.00017) * rawDt * 0.006 });   // slow cinematic drift
      this.vehicles.update?.(rawDt);
      this.peds.update?.(rawDt);
    }
    this.fx.update(dt);
    this.world.update(dt);
    this.base?.update(rawDt);                        // fades, door / station detection, interior lighting (after the world has set its own)
    this.audio.update?.(rawDt);
    this.hud.update(rawDt);
    this._hideNearCameraOccluders();
    if (this.state === 'playing' && this.player) this._heroCloseFade(this.player);
    this.post.render(rawDt);
    this._restoreOccluders();
  }

  /** Pull the camera in front of any car that sits between it and the hero (cars are not physics boxes). */
  _cameraAvoidVehicles(focus) {
    const cam = this.camera;
    if (!this.combat?._rayVehicle) return;
    const head = _camA.set(focus.pos.x, focus.pos.y + 1.5, focus.pos.z);
    const dir = _camB.subVectors(cam.position, head);
    const len = dir.length();
    if (len < 0.5) return;
    dir.divideScalar(len);
    const hit = this.combat._rayVehicle(head, dir, len + 0.4);
    if (!hit || hit.v === this.vehicles.driving) { this._carLift = Math.max(0, (this._carLift || 0) - 0.08); }
    else {
      // cars are short: rise over the roof instead of zooming into the hero's back
      const roof = hit.v.pos.y + 1.9;
      this._carLift = Math.min(3.5, Math.max(this._carLift || 0, roof + 0.9 - cam.position.y));
    }
    if (this._carLift > 0.01) { cam.position.y += this._carLift; cam.lookAt(this.cam.pivot); }
  }

  /** Fade the active hero out when the camera is very close (tight corners), so the view never clips inside the model. */
  _heroCloseFade(focus) {
    const g = focus?.model?.group;
    if (!g || this.vehicles.driving) return;
    const head = _camA.set(focus.pos.x, focus.pos.y + (focus.height ?? 1.8) * 0.75, focus.pos.z);
    const d = this.camera.position.distanceTo(head);
    if (d < 0.9 && g.visible) { g.visible = false; (this._occluded || (this._occluded = [])).push(g); }
  }

  /** Anything the camera is inside of or nearly touching (cars, people, the hero up close) is hidden for this frame,
   *  so a passing car or a crowd can never fill the screen with the inside of a mesh (the black-screen bug). */
  _hideNearCameraOccluders() {
    const hidden = this._occluded || (this._occluded = []);
    hidden.length = 0;
    const cam = this.camera, cp = cam.position;
    const vehicles = this.vehicles.list ?? [], peds = this.peds.list ?? [], enemies = this.enemies.list ?? [], driving = this.vehicles.driving;
    // view-frustum + distance culling for people and cars (each is many meshes; off-screen ones still cost draw calls + shadow passes)
    const fr = this._frustum || (this._frustum = new THREE.Frustum()), sph = this._sph || (this._sph = new THREE.Sphere());
    const pm = this._pm || (this._pm = new THREE.Matrix4());
    cam.updateMatrixWorld(); pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); fr.setFromProjectionMatrix(pm);
    // objects the camera is inside of or nearly touching are hidden too, so a passing car or a crowd can never fill the screen
    // with the inside of a mesh (the black-screen bug)
    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i];
      if (!v.active || v === driving || !v.group?.visible) continue;
      const dx = cp.x - v.pos.x, dz = cp.z - v.pos.z, d2 = dx * dx + dz * dz;
      const hl = (v.spec?.L ?? 4.6) / 2 + 0.6, hw = (v.spec?.W ?? 2) / 2 + 0.6;
      if (d2 <= (hl + 1) * (hl + 1)) {
        const sy = Math.sin(v.yaw), cy = Math.cos(v.yaw);
        const lon = dx * sy + dz * cy, lat = dx * cy - dz * sy;
        if (Math.abs(lon) < hl && Math.abs(lat) < hw && cp.y < v.pos.y + 2.4) { v.group.visible = false; hidden.push(v.group); continue; }
      }
      const r = v.spec?.L > 8 ? 8 : 4;
      sph.center.set(v.pos.x, v.pos.y + r * 0.5, v.pos.z); sph.radius = r;
      if (d2 > 160000 || !fr.intersectsSphere(sph)) { v.group.visible = false; hidden.push(v.group); }
    }
    this.weapons?.cull?.(cam);   // storefront distance LOD lives in src/weapons
    for (let i = 0; i < peds.length; i++) {
      const p = peds[i], o = p.root;
      if (!p.active || !o || !o.visible) continue;
      const dx = p.pos.x - cp.x, dz = p.pos.z - cp.z, d2 = dx * dx + dz * dz;
      sph.center.set(p.pos.x, p.pos.y + 0.8, p.pos.z); sph.radius = 1.6;
      if (d2 > 25600 || !fr.intersectsSphere(sph) || (!p.dead && d2 < 0.5625 && Math.abs(cp.y - (p.pos.y + 1)) < 1.6)) { o.visible = false; hidden.push(o); }
    }
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i], o = e.root;
      if (!o || !o.visible) continue;
      const dx = e.pos.x - cp.x, dz = e.pos.z - cp.z, d2 = dx * dx + dz * dz, r = (e.height ?? 2) + 1;
      sph.center.set(e.pos.x, e.pos.y + r * 0.5, e.pos.z); sph.radius = r;
      const nr = (e.radius ?? 0.5) + 0.5;
      if (d2 > 360000 || !fr.intersectsSphere(sph) || (e.alive && d2 < nr * nr && Math.abs(cp.y - (e.pos.y + 1)) < 1.6)) { o.visible = false; hidden.push(o); }
    }
  }
  _restoreOccluders() { for (const o of this._occluded ?? []) o.visible = true; if (this._occluded) this._occluded.length = 0; }

  cycleHero(dir) {
    const i = HERO_ORDER.indexOf(this.player.id);
    for (let k = 1; k <= HERO_ORDER.length; k++) {
      const id = HERO_ORDER[(i + dir * k + HERO_ORDER.length * 4) % HERO_ORDER.length];
      if (this.heroes[id].hp > 0) { this.switchHero(id); return; }
    }
  }

  onResize() {
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(innerWidth, innerHeight);
    if (!this.dynres.apply()) this.post.setSize(innerWidth, innerHeight);   // apply() also re-derives the pixel ratio (DPR changes with the window)
  }

  /** Maps are chosen at load time: save the choice and reload. `openFreeRoam` re-opens the Free Roam hero select afterwards. */
  switchMap(map, openFreeRoam = false) {
    this.settings.map = map === 'singapore' ? 'singapore' : 'nyc';
    this.saveSettings();
    try { if (openFreeRoam) sessionStorage.setItem('sm-open', 'freeroam'); } catch { /* ignore */ }
    this.hud?.toast?.('Loading map...');
    location.reload();
  }

  saveSettings() { try { localStorage.setItem('sm-settings', JSON.stringify(this.settings)); } catch { /* private mode */ } }
}

function loadSettings() {
  const def = { ...DEFAULTS };
  try {
    const raw = JSON.parse(localStorage.getItem('sm-settings') || '{}');
    // stored data is untrusted: keep plain-object input only and drop values whose type differs from the default
    // (ranges and enums are checked by sanitizeSettings in src/ui/settings-core.js when the settings UI installs)
    const saved = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    for (const k of Object.keys(saved)) if (k in def && def[k] !== null && typeof saved[k] !== typeof def[k]) delete saved[k];
    const o = { ...def, ...saved };
    o.map = o.map === 'singapore' ? 'singapore' : 'nyc';
    if (saved.shadows === undefined) o.shadows = o.quality !== 'low';   // untouched: follow the preset
    if (saved.ao === undefined) o.ao = o.quality === 'high' || o.quality === 'ultra';
    return o;
  } catch { return def; }
}

function prettyPad(id) {
  if (/054c.*(05c4|09cc)|dualshock|wireless controller/i.test(id)) return 'DUALSHOCK 4';
  if (/dualsense|0ce6|0df2/i.test(id)) return 'DualSense';
  if (/xbox|045e|xinput/i.test(id)) return 'Xbox controller';
  return id.split('(')[0].trim() || 'Gamepad';
}

const game = new Game();
window.game = game; // handy for debugging in the console
game.init().catch((e) => { console.error(e); game.hud?.fatal?.(e); });
