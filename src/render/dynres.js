// Display scaling: pixel ratio from the quality tier, a pixel budget (so ultrawide and 4K canvases do not blow up the MSAA HDR
// targets), and dynamic resolution that lowers the render scale when frames run long and recovers when there is headroom.
//
// The base ratio is the settings one (settings-core pixelRatioFor: tier cap x render scale slider). This module multiplies it by
// `scale` (1 .. MIN_SCALE) and clamps the drawing buffer to the tier's pixel budget. Changing the ratio resizes the post targets
// (a few ms), so changes are rate limited and quantised to STEPS.
import { pixelRatioFor } from '../ui/settings-core.js';
import { isSoftwareRenderer } from './quality.js';

const STEPS = [1, 0.85, 0.72, 0.6];
// drawing-buffer pixel budget per tier (css px x ratio^2): 1.4 MP low, 2.1 MP (1080p) medium, 3.7 MP (1440p) high, 8.3 MP (4K) ultra
const BUDGET = { low: 1.4e6, medium: 2.1e6, high: 3.7e6, ultra: 8.3e6 };
const MIN_RATIO = 0.35;

export class DynamicResolution {
  constructor(game) {
    this.game = game;
    this.enabled = !isSoftwareRenderer(game.renderer);   // software GL is slow by definition; scaling down would only blur it
    this.step = 0;           // index into STEPS
    this.target = 1 / 60;    // seconds per frame we aim for (the fps cap lowers it to the cap)
    this._avg = this.target; // smoothed frame interval
    this._slow = 0; this._fast = 0;   // seconds spent over / under budget
    this._cool = 0;          // seconds until the next change is allowed
    this._last = 0;
    this.ratio = game.renderer.getPixelRatio();
  }

  get scale() { return STEPS[this.step]; }

  /** Ratio the renderer should run at right now. */
  desired() {
    const g = this.game, q = g.settings.quality, w = Math.max(1, innerWidth), h = Math.max(1, innerHeight);
    let r = pixelRatioFor(g) * this.scale;
    const budget = (BUDGET[q] ?? BUDGET.high) * Math.max(0.5, g.settings.renderScale ?? 1);
    r = Math.min(r, Math.sqrt(budget / (w * h)));
    return Math.max(MIN_RATIO, Math.round(r * 100) / 100);
  }

  /** Re-apply the ratio (resize, DPR change, settings change). Returns true when something changed. */
  apply(force = false) {
    const g = this.game, want = this.desired();
    if (!force && Math.abs(g.renderer.getPixelRatio() - want) < 0.005) return false;
    g.renderer.setPixelRatio(want);
    g.renderer.setSize(innerWidth, innerHeight);
    g.post?.setSize?.(innerWidth, innerHeight);
    this.ratio = want;
    return true;
  }

  /** Call once per frame with the wall-clock time since the previous frame. Only acts while playing. */
  update(now) {
    const dt = this._last ? Math.min(0.25, (now - this._last) / 1000) : 0;
    this._last = now;
    const g = this.game;
    if (!this.enabled || g.state !== 'playing' || document.hidden || dt <= 0) return;
    // the display refresh is the floor (vsync): aim for 60 Hz, or the cap when the player chose a lower one
    const cap = g.settings.fpsCap;
    this.target = cap && cap < 60 ? 1 / cap : 1 / 60;
    this._avg += (dt - this._avg) * Math.min(1, dt * 4);
    this._cool -= dt;
    // external changes (settings slider, DPR change) are re-applied first
    if (Math.abs(g.renderer.getPixelRatio() - this.desired()) > 0.005 && this._cool <= 0) { this.apply(); this._cool = 1; return; }
    if (this._avg > this.target * 1.28) { this._slow += dt; this._fast = 0; }
    else if (this._avg < this.target * 1.08) { this._fast += dt; this._slow = 0; }
    else { this._slow = Math.max(0, this._slow - dt); this._fast = Math.max(0, this._fast - dt); }
    if (this._cool > 0) return;
    if (this._slow > 0.9 && this.step < STEPS.length - 1) { this.step++; this._slow = 0; this._cool = 2.5; this.apply(); }
    else if (this._fast > 4 && this.step > 0) { this.step--; this._fast = 0; this._cool = 2.5; this.apply(); }
  }
}
