/* hudview.js: the live rally HUD on a canvas, from the server's {t:'rally'} and {t:'road'} messages.
 *   const view = new RallyView(canvas, { backdrop: false });  view.message(m)
 * The server sends 15 pictures' worth of data a second; this moves the car along the road in between.
 */
(function () {
  'use strict';
  if (document.fonts && window.FontFace) [[600], [700]].forEach(([w]) => { const f = new FontFace('Barlow Condensed', 'url(/fonts/barlow-condensed-latin-' + w + '-normal.woff2)', { weight: String(w) }); f.load().then((x) => document.fonts.add(x)).catch(() => {}); });

  class RallyView {
    constructor(canvas, opts) {
      this.canvas = canvas; this.opts = Object.assign({ target: 'hud', backdrop: false }, opts || {});
      canvas.width = 800; canvas.height = 480;
      this.hud = new RallyHud(canvas); this.frame = null; this.road = null;
      this.stats = { fps: 0, mps: 0, kbps: 0, age: null }; this._n = 0; this._m = 0; this._b = 0; this._t = performance.now(); this._last = 0;
      const loop = (t) => { requestAnimationFrame(loop); if (!this.off && t - this._last > 30) { this._last = t; this.draw(t); } };
      requestAnimationFrame(loop);
    }
    set(k, v) { this.opts[k] = v; }
    message(m) {
      if (m.t === 'road') { this.road = m.road && Object.assign(m.road, { line: Pacenotes.line(m.road.pts) }); return; }
      if (m.t === 'around') { this.hud.around = m; return; }
      if (m.t === 'hello') { this.version = m.version; this.until = performance.now() + 10000; return; }
      if (m.t === 'navicon') { const i = new Image(); i.onload = () => { this.hud.icon = { id: m.id, img: i }; }; i.src = m.src; return; }
      if (m.t !== 'rally') return;
      this.frame = m; this.got = performance.now(); this._m++; this._b += JSON.stringify(m).length;
    }
    draw(t) {
      if (t - this._t > 1000) { const s = (t - this._t) / 1000; Object.assign(this.stats, { fps: Math.round(this._n / s), mps: Math.round(this._m / s), kbps: Math.round(this._b / s / 102.4) / 10 }); this._n = this._m = this._b = 0; this._t = t; }
      if (!this.frame) return;
      const age = t - this.got, f = Object.assign({}, this.frame); this.stats.age = Math.max(0, Math.round(age));
      f.road = this.road;
      if (this.version && t < this.until) f.about = 'RallyHUD ' + this.version;       // for the first seconds after it starts
      if (f.at !== null && f.road) f.at = Math.min(f.at + f.speed / 3.6 * Math.min(age, 300) / 1000, f.road.length);
      this.hud.draw(f); this._n++;
      if (this.opts.backdrop) { const g = this.canvas.getContext('2d'); g.save(); g.globalCompositeOperation = 'destination-over'; const s = g.createLinearGradient(0, 0, 0, 480); s.addColorStop(0, '#3a4654'); s.addColorStop(0.45, '#77706a'); s.addColorStop(0.46, '#2c3230'); s.addColorStop(1, '#1c1f22'); g.fillStyle = s; g.fillRect(0, 0, 800, 480); g.restore(); }
    }
    screenshot() { const c = document.createElement('canvas'); c.width = 800; c.height = 480; const g = c.getContext('2d'); g.fillRect(0, 0, 800, 480); g.drawImage(this.canvas, 0, 0); return c.toDataURL('image/png'); }
  }
  window.RallyView = RallyView;
})();
