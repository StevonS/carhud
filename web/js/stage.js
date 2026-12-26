/* stage.js: the demo. A made-up 3.6 km road and a simple car that drives it, so the HUD has something to
 * show without a car or a phone.   const d = new Stage.Drive(); d.step(0.05); d.values(); d.at; d.road
 */
(function (root) {
  'use strict';
  const P = root.Pacenotes || require('./pacenotes.js').Pacenotes;
  // s = straight (m); r + a = bend radius (m) and angle (degrees, + is right); j = a junction turn
  const PLAN = [{ s: 260 }, { r: 100, a: 55, t: '4R' }, { s: 90 }, { r: 60, a: -70, t: '3L' }, { s: 25 }, { r: 38, a: 85, t: '2R' }, { s: 320 },
    { r: 280, a: -30, t: '6L' }, { s: 180 }, { r: 160, a: 40, t: '5R' }, { s: 90 }, { r: 16, a: -165, t: 'hpL' }, { s: 240 },
    { j: 'Mill Road', r: 9, a: 90, t: 'jR' }, { s: 420 }, { r: 130, a: 35, t: '3R' }, { r: 58, a: 50 }, { s: 130 }, { r: 65, a: -60, t: '3L' }, { s: 40 }, { r: 65, a: 60, t: '3R' },
    { s: 350 }, { r: 22, a: -80, t: '1L' }, { s: 200 }, { r: 180, a: 35, t: '5R' }, { s: 320 }];
  const SIDES = [[150, -1, 260, 3], [740, 1, 300, -2], [1120, -1, 280, 3], [1960, 1, 340, 2], [2790, -1, 320, -3], [3420, 1, 200, 2]];
  const RATIO = [117, 69, 47, 36, 29, 24];

  function build() {
    const pts = [[0, 0]], junctions = [], truth = [];
    let x = 0, y = 0, h = 0, at = 0;
    PLAN.forEach((e) => {
      const len = e.s || Math.abs(e.a) * Math.PI / 180 * e.r, n = Math.ceil(len / 2), d = len / n;
      if (e.j) junctions.push({ at: at + len / 2, dir: Math.sign(e.a), name: e.j });
      if (e.t) truth.push({ at, t: e.t });
      const dh = e.s ? 0 : e.a * Math.PI / 180 / n;
      for (let i = 0; i < n; i++) { h += dh / 2; x += Math.sin(h) * d; y += Math.cos(h) * d; h += dh / 2; pts.push([x, y]); }
      at += len;
    });
    const line = P.line(pts);
    const sides = SIDES.map(([s, side, len, bend]) => { let [a, b, c] = line.pose(s); c += side * 1.35; const out = [[a, b]]; for (let d = 0; d < len; d += 20) { c += bend / 50; a += Math.sin(c) * 20; b += Math.cos(c) * 20; out.push([a, b]); } return out; });
    const j = junctions[0], p = line.pose(j.at), jh = line.pose(j.at - 25)[2];
    [[jh, 420], [jh - 1.5, 360]].forEach(([c, len]) => sides.push([[p[0], p[1]], [p[0] + Math.sin(c) * len, p[1] + Math.cos(c) * len]]));
    return { pts, junctions, truth, sides, length: at };
  }

  class Drive {
    constructor() {
      this.road = build(); this.line = P.line(this.road.pts); this.notes = P.read(this.road.pts, this.road.junctions);
      this.hot = false; this.heat = false; this.coolant = 91; this.oil = 98; this.laps = 0; this.restart();
    }
    restart() { this.at = 40; this.v = 12; this.gear = 2; this.boost = 0; this.gLat = 0; this.gLong = 0; }
    step(dt) {
      const L = this.road.length;
      let want = 92 / 3.6;
      this.notes.forEach((n) => { if (n.end < this.at) return; const c = P.comfort(n) / 3.6 * 0.93, d = Math.max(0, n.at - this.at - 9); want = Math.min(want, Math.sqrt(c * c + 2 * (this.hot ? 7 : 2) * d)); });
      if (L - this.at < 120) want = Math.min(want, Math.sqrt(4 * Math.max(0, L - this.at - 8)));
      const a = Math.max(this.hot ? -8 : -3.4, Math.min((want - this.v) * 1.6, 3.4 - this.v * 0.075));
      this.v = Math.max(0, this.v + a * dt); this.at += this.v * dt;
      const k = 1 - Math.exp(-dt * 6), kv = this.v * 3.6;
      const turn = this.line.pose(this.at + 5)[2] - this.line.pose(this.at - 5)[2];
      this.gLong += (a / 9.81 - this.gLong) * k;
      this.gLat += (this.v * this.v * Math.atan2(Math.sin(turn), Math.cos(turn)) / 10 / 9.81 - this.gLat) * k;
      this.boost += (Math.max(0, a > 0.4 ? 0.25 + a * 0.3 : 0) - this.boost) * k * 0.6;
      this.coolant += ((this.heat ? 118 : 91) - this.coolant) * dt * 0.35; this.oil += ((this.heat ? 128 : 98) - this.oil) * dt * 0.3;
      if (kv * RATIO[this.gear - 1] > 5600 && this.gear < 6) this.gear++; else if (kv * RATIO[this.gear - 1] < 2100 && this.gear > 1) this.gear--;
      if (L - this.at < 14 || (this.v < 0.3 && this.at > 200)) { this.restart(); this.laps++; }
    }
    values() {
      const kv = this.v * 3.6;
      return { speed: kv, rpm: Math.max(850, kv * RATIO[this.gear - 1]), gear: this.gear, boost: this.boost, coolant: this.coolant, oil: this.oil, iat: 34 + this.boost * 6, gLong: this.gLong, gLat: this.gLat };
    }
  }
  root.Stage = { build, Drive };
  if (typeof module !== 'undefined') module.exports = root.Stage;
})(typeof window === 'undefined' ? globalThis : window);
