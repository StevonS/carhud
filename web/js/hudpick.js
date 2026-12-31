/* hudpick.js: the live HUD on a canvas, whichever one is on: the rally HUD (hudview.js) or the Evangelion one (evaview.js).
 *   const view = new HudView(canvas, { backdrop: false });  view.message(m);  view.binary(buffer)
 * The server says which with { t: 'hud', hud: 'rally' | 'eva' }, also when it changes. */
(function () {
  'use strict';
  class HudView {
    constructor(canvas, opts) {
      this.canvas = canvas; this.opts = Object.assign({ target: 'hud', backdrop: false }, opts || {});
      this.views = { rally: new RallyView(canvas, this.opts), eva: null }; this.hud = 'rally'; this.nav = null;
    }
    get now() { return this.views[this.hud]; }
    get drawn() { return !!this.now.frame || !!(this.now.images && this.now.images.size); }
    get stats() { return this.now.stats; }
    set onError(f) { this._err = f; if (this.views.eva) this.views.eva.onError = f; }
    set(k, v) { this.opts[k] = v; Object.values(this.views).forEach((x) => x && x.set(k, v)); }
    /** made when it's first needed: its pictures come a moment before the word that it's on */
    eva() {
      if (!this.views.eva) { const e = this.views.eva = new EvaView(this.canvas, this.opts); e.off = this.hud !== 'eva'; e.onError = this._err; if (this.nav) e.message(this.nav); }
      return this.views.eva;
    }
    pick(hud) {
      if (hud === this.hud) return;
      if (hud === 'eva') this.eva();
      this.hud = hud; Object.entries(this.views).forEach(([k, x]) => { if (x) x.off = k !== hud; });
      this.canvas.width = 800; this.canvas.height = 480;              // also wipes what the other one drew
      if (hud === 'eva') this.views.eva.dirty = true;
    }
    message(m) { if (m.t === 'hud') return this.pick(m.hud); if (m.t === 'nav') this.nav = m; if (m.t === 'warn' && !this.views.eva) return; if (m.t === 'scene') this.eva(); Object.values(this.views).forEach((x) => x && x.message(m)); }
    binary(b) { this.eva().binary(b); }
    screenshot() { const c = document.createElement('canvas'); c.width = 800; c.height = 480; const g = c.getContext('2d'); g.fillRect(0, 0, 800, 480); g.drawImage(this.canvas, 0, 0); return c.toDataURL('image/png'); }
  }
  window.HudView = HudView;
})();
