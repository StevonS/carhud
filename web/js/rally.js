/* rally.js: the rally HUD, drawn on an 800x480 canvas. Black is see-through on the windshield, so it
 * only draws bright shapes. Speed sits in the same place on every page.
 *
 *   const hud = new RallyHud(canvas);  hud.page = 'map'|'codriver'|'engine'|'timer'|'grip'|'night';
 *   hud.draw(frame)   a {t:'rally'} message from the server, plus road: {pts, from, notes, sides, length, line} or null
 */
(function (root) {
  'use strict';
  const W = '#ffffff', Y = '#ffd21f', B = '#5cc0ff', R = '#ff4436', D = '#93a1ad', F = '#3c4650';
  const PAGES = ['map', 'codriver', 'engine', 'timer', 'grip', 'night'];
  const ANGLE = [0, 115, 90, 68, 48, 32, 18];
  const TAU = Math.PI * 2, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const P = root.Pacenotes;
  const clock = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0') + '.' + Math.floor(s * 10 % 10);
  const km = (m) => (m < 1000 ? P.roundGap(m) + ' m' : (m / 1000).toFixed(1) + ' km');

  class RallyHud {
    constructor(canvas) { this.c = canvas; this.g = canvas.getContext('2d'); this.page = 'codriver'; this.trail = []; this.peak = 0; }

    text(s, x, y, size, color, align, weight, italic) {
      const g = this.g;
      g.font = (italic ? 'italic ' : '') + (weight || 700) + ' ' + size + 'px "Barlow Condensed", "Arial Narrow", sans-serif';
      g.textAlign = align || 'left'; g.textBaseline = 'alphabetic'; g.fillStyle = color || W;
      g.fillText(s, x, y);
      return g.measureText(s).width;
    }
    /** text that shrinks to fit */
    fit(s, x, y, size, max, color, align) {
      let z = size; const g = this.g;
      do { g.font = '700 ' + z + 'px "Barlow Condensed", "Arial Narrow", sans-serif'; z -= 2; } while (g.measureText(s).width > max && z > 18);
      this.text(s, x, y, z + 2, color, align);
    }

    draw(s) {
      const g = this.g;
      g.setTransform(this.c.width / 800, 0, 0, this.c.height / 480, 0, 0);
      g.clearRect(0, 0, 800, 480);
      if (s.page) this.page = s.page;
      s.notes = s.road && s.at !== null ? s.road.notes : [];
      s.length = s.road ? s.road.length : 0;
      const next = s.notes.find((n) => n.end > s.at);
      const dist = next ? Math.max(0, next.at - s.at) : 0;
      const care = next && dist < 220 ? P.caution(next, dist, s.speed) : 0;
      this.shift(s);
      this.speed(s, care);
      if (s.report) { this.report(s.report); return; }
      this[this.page](s, next, dist, care);
      if (this.page !== 'map') this.ribbon(s);
      if (s.about && !s.warn) this.text(s.about, 34, 458, 26, D, 'left', 600);
      this.alerts(s, next, care);
    }

    /** parked: how the trip went. The speed stays where it always is */
    report(r) {
      const c = (m) => (m >= 75 ? W : m >= 60 ? Y : R), rows = r.items.slice(0, 6);
      this.text('Trip grade', 34, 330, 30, D, 'left', 600);
      if (r.mark !== null) { const w = this.text(r.grade, 34, 420, 112, c(r.mark)); this.text(String(r.mark), 34 + w + 14, 420, 44, D, 'left', 600); }
      this.text(r.km + ' km, ' + r.time, 785, 74, 34, D, 'right', 600);
      rows.forEach((i, k) => { const y = 126 + k * 50; this.text(i.name, 300, y, 38, W, 'left', 600); this.text(i.grade, 785, y, 44, c(i.mark), 'right'); });
      const say = r.alerts.length ? r.alerts[0].split(/[.(]/)[0] : r.tip; this.fit(say, 785, 458, 32, r.alerts.length ? 730 : 730, r.alerts.length ? Y : D, 'right');
    }

    /* ---------- on every page ---------- */
    shift(s) {
      // with cold oil the lights fill up towards the cold limit instead of the redline
      const g = this.g, top = s.warn && s.warn.limit ? s.warn.limit : s.redline * 0.95, from = top * 0.76, n = 12, lit = Math.floor((s.rpm - from) / (top - from) * n) + 1;
      if (s.rpm < from) return;
      const all = lit > n && Math.floor(performance.now() / 80) % 2;
      for (let i = 0; i < n; i++) if (i < lit && !(lit > n && all)) { g.fillStyle = i < 6 ? B : i < 10 ? Y : R; g.fillRect(24 + i * 63.5, 10, 54, 12); }
    }
    speed(s, care) {
      const night = this.page === 'night' && !s.report, x = night ? 520 : 236;
      const color = care === 3 ? R : night ? '#ffb52e' : W;
      this.text(s.speed === null ? '–' : String(Math.round(s.speed)), x, night ? 330 : 236, night ? 270 : 176, color, 'right');
      this.text('km/h', x - 4, night ? 380 : 274, 30, D, 'right', 600);
      if (s.report) return;
      if (night) return;
      if (!s.rpm) return;                                   // phone GPS only: it can't tell the gear or revs
      const gear = s.gear ? String(s.gear) : 'N';
      if (s.gearbox !== 'cvt') {                            // a CVT's ratio slides, so rpm / speed can't give a gear
        this.g.strokeStyle = F; this.g.lineWidth = 3; this.g.strokeRect(34, 312, 76, 94);
        this.text(gear, 72, 386, 82, Y, 'center');
      }
      const lim = s.warn && s.warn.limit; this.text((s.rpm / 1000).toFixed(1), 236, 362, 54, lim && s.rpm >= lim ? R : lim && s.rpm >= lim - 500 ? Y : W, 'right');
      this.text('× 1000 rpm', 236, 394, 24, D, 'right', 600);
    }
    /** in order: a bend that comes too fast, then what the engine needs (server/warnings.js) */
    alerts(s, next, care) {
      const g = this.g, w = s.warn, y = 432;
      if (care === 3) { this.bar('Too fast for the ' + (next.round ? 'roundabout' : next.junction ? 'junction' : 'bend') + ', slow down', R); return; }
      if (!w) return;
      if (w.level === 'act') { this.bar(w.title + ': ' + w.text, R); return; }
      // the rest goes in the corner under the revs, where no page has anything
      const c = w.level === 'cold' ? B : Y;
      if (w.level === 'cold') { this.fit(w.title, 60, y + 1, 30, 200, c); this.text(w.text, 60, y + 27, 24, D, 'left', 600); this.drop(30, y - 22, c); return; }
      g.fillStyle = c; g.fillRect(24, y - 30, 252, 72); this.fit(w.title, 36, y, 32, 230, '#000'); this.fit(w.text, 36, y + 29, 26, 230, '#000');
    }
    /** along the bottom, over everything */
    bar(msg, color) { const g = this.g; g.fillStyle = color; g.fillRect(0, 432, 800, 48); this.fit(msg, 400, 468, 38, 780, '#000', 'center'); }
    /** a thermometer */
    drop(x, y, c) { const g = this.g; g.strokeStyle = g.fillStyle = c; g.lineCap = 'round'; g.lineWidth = 7; g.beginPath(); g.moveTo(x + 6, y + 4); g.lineTo(x + 6, y + 32); g.stroke(); g.beginPath(); g.arc(x + 6, y + 38, 10, 0, TAU); g.fill(); }

    /** the next turn along the bottom of every other page: quiet when it's far off, bright when it's close */
    ribbon(s) {
      const g = this.g, T = s.turn; if (!T || s.offRoute || s.arrived) return;
      const has = typeof T.dist === 'number', near = has && !T.old && T.dist < Math.max(250, s.speed / 3.6 * 15), night = this.page === 'night';
      const c = night ? '#ffb52e' : near ? Y : D, x = 290, y = 420;
      if (T.step) root.NavIcon.draw(g, x, y, 50, T.step, c);
      else if (T.icon && this.icon && this.icon.id === T.icon) { g.globalAlpha = near || night ? 1 : 0.6; g.drawImage(this.icon.img, x, y, 50, 50); g.globalAlpha = 1; }
      const w = has ? this.text(km(T.dist), x + 62, y + 43, 48, night ? c : near ? W : D) + 18 : 0;
      this.fit(T.name || '', 785, y + 41, 36, 420 - w, c, 'right');
    }

    /* ---------- pages ---------- */
    map(s) {
      const g = this.g, cx = 545, cy = 360, scale = clamp(0.95 - s.speed / 260, 0.55, 0.95), road = s.road;
      if (!road || s.at === null) { this.streets(s, cx, cy, scale); if (s.google) this.strip(s); return; }
      const car = this.ease(road.line.pose(s.at - road.from), road.routed ? 'route' : 'free'), sin = Math.sin(car.h), cos = Math.cos(car.h);
      const to = (p) => { const dx = p[0] - car.x, dy = p[1] - car.y; return [cx + (dx * cos - dy * sin) * scale, cy - (dx * sin + dy * cos) * scale]; };
      const line = (pts, w, color) => { g.strokeStyle = color; g.lineWidth = w; g.lineCap = g.lineJoin = 'round'; g.beginPath(); pts.forEach((p, i) => { const q = to(p); i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); }); g.stroke(); };
      g.save(); g.beginPath(); g.rect(285, 30, 515, 400); g.clip();
      road.sides.forEach((r) => line(r, 5, F));
      const i = Math.floor((s.at - road.from) / 5);
      line(road.pts.slice(Math.max(0, i - 40), i + 1), 7, F);
      line(road.pts.slice(i, i + 180), road.routed || road.guided ? 12 : 7, road.routed || road.guided ? Y : D);
      if (road.routed && road.ends && i + 180 >= road.pts.length) { const q = to(road.pts[road.pts.length - 1]); g.fillStyle = W; g.beginPath(); g.arc(q[0], q[1], 11, 0, TAU); g.fill(); }
      g.restore();
      g.fillStyle = W; g.beginPath(); g.moveTo(cx, cy - 22); g.lineTo(cx + 17, cy + 18); g.lineTo(cx, cy + 8); g.lineTo(cx - 17, cy + 18); g.closePath(); g.fill();
      if (!road.routed && !s.google) { this.fit(s.offRoute ? 'Off the route' : s.street || '', 785, 420, 36, 480, D, 'right'); return; }
      this.strip(s);
    }
    /** the way the map looks turns and moves gently, also when the car turns out to be on another road */
    ease([x, y, h], where) {
        const now = performance.now(), e = this.eye, dt = e ? (now - e.t) / 1000 : 9; let ox = 0, oy = 0, oh = 0;
        if (e && e.where === where && dt < 0.5) {
            // what's left of the last correction, plus a new one if this is further than the car can have driven
            const k = Math.exp(-dt / 0.35), jump = Math.hypot(x - e.px, y - e.py), turn = Math.atan2(Math.sin(h - e.ph), Math.cos(h - e.ph));
            ox = e.ox * k; oy = e.oy * k; oh = e.oh * k;
            if (jump > 4 + 90 * dt) { ox += e.px - x; oy += e.py - y; if (Math.hypot(ox, oy) > 60) ox = oy = 0; }
            if (Math.abs(turn) > 0.25) oh -= turn;
        }
        this.eye = { x, y, h, px: x, py: y, ph: h, ox, oy, oh, where, t: now };
        return { x: x + ox, y: y + oy, h: h + Math.atan2(Math.sin(oh), Math.cos(oh)) };
    }
    /** no road to follow (yet): where the car is among the streets, always. North is up until it has driven a little */
    streets(s, cx, cy, scale) {
      const g = this.g, p = s.here, A = this.around; if (!p) { this.lost(s); return; }
      const c0 = this.ease([p.x, p.y, p.h || 0], 'streets' + (this.around ? this.around.zero : '')), h = c0.h, sin = Math.sin(h), cos = Math.cos(h), to = (q) => { const dx = q[0] - c0.x, dy = q[1] - c0.y; return [cx + (dx * cos - dy * sin) * scale, cy - (dx * sin + dy * cos) * scale]; };
      const line = (pts, w, color) => { g.strokeStyle = color; g.lineWidth = w; g.lineCap = g.lineJoin = 'round'; g.beginPath(); pts.forEach((q, i) => { const a = to(q); i ? g.lineTo(a[0], a[1]) : g.moveTo(a[0], a[1]); }); g.stroke(); };
      // where we've been: all there is to see until the streets are here
      const zero = A ? String(A.zero) : ''; if (this.trailOf !== zero) { this.trail = []; this.trailOf = zero; }
      const t = this.trail[this.trail.length - 1]; if (p.fresh && (!t || Math.hypot(t[0] - p.x, t[1] - p.y) > 8)) { this.trail.push([p.x, p.y]); if (this.trail.length > 150) this.trail.shift(); }
      const list = A ? A.streets : [];
      g.save(); g.beginPath(); g.rect(285, 30, 515, 400); g.clip();
      list.forEach((q) => line(q, 6, F)); if (this.trail.length > 1) line(this.trail.concat([[p.x, p.y]]), 6, D);
      g.restore();
      const c = p.fresh ? W : D; g.fillStyle = c;
      if (p.h === null) { g.beginPath(); g.arc(cx, cy, 13, 0, TAU); g.fill(); } else { g.beginPath(); g.moveTo(cx, cy - 22); g.lineTo(cx + 17, cy + 18); g.lineTo(cx, cy + 8); g.lineTo(cx - 17, cy + 18); g.closePath(); g.fill(); }
      const say = !p.fresh ? 'Last known position' : !list.length ? 'Loading the streets' : ''; if (say) this.text(say, 785, 420, 32, D, 'right', 600);
    }
    /** the next turn along the top, what's left at the bottom */
    strip(s) {
      const g = this.g, T = s.turn;
      if (T) {
        g.fillStyle = '#000'; g.fillRect(285, 34, 500, 82);
        if (T.step) root.NavIcon.draw(g, 290, 42, 68, T.step, T.old ? D : Y);
        else if (T.icon && this.icon && this.icon.id === T.icon) g.drawImage(this.icon.img, 290, 42, 68, 68);      // Google's own arrow
        const has = typeof T.dist === 'number';
        if (has) this.text(km(T.dist), 372, 96, 62, T.old ? D : W);
        this.fit(T.name || '', 785, 94, 40, has ? 250 : 405, D, 'right');
      }
      if (typeof s.left === 'number') this.text(km(s.left), 785, 384, 40, W, 'right');
      const eta = s.eta ? new Date(s.eta).toTimeString().slice(0, 5) : s.etaText;
      if (eta) this.text('arrive ' + eta, 785, 418, 28, D, 'right', 600);
    }

    /** nothing known about the road: say why */
    lost(s) {
      this.text(s.gps ? 'Finding the road' : 'No position', 290, 190, 64, D);
      this.text(s.gps ? 'The notes start once you drive' : 'Share location in the phone app', 290, 236, 34, D, 'left', 600);
    }

    codriver(s, next, dist, care) {
      if (!s.road || s.at === null) { this.lost(s); return; }
      const g = this.g, list = s.notes.filter((n) => n.end > s.at);
      const near = next && dist < Math.max(150, s.speed / 3.6 * 7);
      const x = 290;
      if (!near) {
        const run = next ? dist : s.length - s.at;
        this.bend(370, 150, 170, 0, B);
        this.text('Flat', 480, 176, 130, B);
        this.text(P.roundGap(run) + ' m', 480, 236, 58, W);
      } else {
        const l = P.label(next), c = care === 3 ? R : care ? Y : W;
        const deg = next.junction ? 90 * Math.abs(next.dir) : next.hairpin ? 180 : ANGLE[next.grade];
        if (next.round) this.round(275, 55, 190, next, c); else this.bend(370, 150, 190, deg * next.dir, c);
        if (l.big) { this.text(l.big, 480, 216, 220, c); this.fit(l.line, 590, 142, 72, 195, W); this.fit(l.sub, 590, 190, 42, 195, Y); }
        else { this.fit(l.line, 480, 136, 72, 305, W); this.fit(l.sub, 480, 184, 42, 305, Y); }
        for (let i = 0; i < care; i++) this.mark(752 - i * 40, 206, 30, care === 3 ? R : Y);
        const full = Math.max(150, s.speed / 3.6 * 7), part = dist > 0 ? dist / full : 1;
        g.fillStyle = F; g.fillRect(x, 270, 380, 10); g.fillStyle = c; g.fillRect(x, 262, 380 * clamp(part, 0, 1), 18);
        this.text(dist > 0 ? P.roundGap(dist) + ' m' : 'Now', 785, 286, 46, c, 'right');
      }
      const rest = near ? list.slice(1, 4) : list.slice(0, 3);
      rest.forEach((n, i) => {
        const left = x + i * 170, prev = i ? rest[i - 1] : near ? next : null, gap = prev ? n.at - prev.end : n.at - s.at;
        this.text(gap < 45 ? 'into' : P.roundGap(gap) + ' m', left, 334, 28, D, 'left', 600);
        const deg = n.junction ? 90 : n.hairpin ? 180 : ANGLE[n.grade];
        if (n.round) { this.round(left, 340, 84, n, Y); if (n.exit) this.text(String(n.exit), left + 88, 410, 76, W); return; }
        this.bend(left + 34, 384, 70, deg * (n.dir || 1), n.hairpin || n.junction || n.mods.includes('tightens') ? Y : W);
        this.text(n.junction ? 'Jct' : n.hairpin ? 'Hp' : String(n.grade), left + 78, n.junction || n.hairpin ? 402 : 410, n.junction || n.hairpin ? 48 : 76, W);
      });
      if (!list.length) this.text(s.road.routed ? 'Finish' : 'End of known road', x, 384, 44, D);
    }

    engine(s) {
      const g = this.g, x0 = 290, n = 32, top = s.redline * 1.06;
      for (let i = 0; i < n; i++) {
        const r = (i + 1) / n * top, h = 60 + 70 * Math.pow(i / n, 1.6);
        g.fillStyle = s.rpm >= r - top / n ? (r > s.redline * 0.97 ? R : r > s.redline * 0.8 ? Y : W) : F;
        g.fillRect(x0 + i * 15.5, s.rpm >= r - top / n ? 186 - h : 178, 11, s.rpm >= r - top / n ? h : 8);
      }
      this.text('Boost', x0, 236, 30, D, 'left', 600);
      this.text(typeof s.boost === 'number' ? s.boost.toFixed(2) : '--', 785, 240, 60, B, 'right');
      g.fillStyle = F; g.fillRect(x0, 252, 495, 8); g.fillStyle = B; g.fillRect(x0, 248, 495 * clamp((s.boost || 0) / 1.4, 0, 1), 14);
      [['Coolant', s.coolant, s.coolantMax], ['Oil', s.oil, s.oilMax], ['Intake', s.iat, 65]].forEach((v, i) => {
        const x = x0 + i * 170;
        this.text(v[0], x, 322, 30, D, 'left', 600);
        this.text(typeof v[1] === 'number' ? Math.round(v[1]) + '°' : '--', x, 396, 82, v[1] >= v[2] ? R : v[1] >= v[2] * 0.93 ? Y : W);
      });
    }

    timer(s) {
      const x = 290;
      this.text(clock(s.seconds), 785, 168, 150, W, 'right');
      [['Driven', (s.driven / 1000).toFixed(2), 'km'], ['Average', String(Math.round(s.seconds > 1 ? s.driven / s.seconds * 3.6 : 0)), 'km/h'], ['To go', s.left !== undefined && s.left !== null ? (s.left / 1000).toFixed(1) : '--', 'km']].forEach((v, i) => {
        this.text(v[0], x + i * 172, 224, 28, D, 'left', 600);
        const w = this.text(v[1], x + i * 172, 276, 58, i === 2 ? Y : W);
        this.text(v[2], x + i * 172 + w + 6, 276, 26, D, 'left', 600);
      });
      if (!s.splits.length) this.text('First split at 1 km', x, 370, 32, D, 'left', 600);
      s.splits.slice(-3).forEach((t, i, a) => {
        const k = (s.splitCount || s.splits.length) - a.length + i + 1, y = 332 + i * 38;
        this.text('km ' + k, x, y, 32, D, 'left', 600); this.text(clock(t), x + 200, y, 36, W, 'right');
      });
    }

    grip(s) {
      const gx = s.gLat || 0, gy = s.gLong || 0, g = this.g, cx = 470, cy = 232, r = 172, px = cx + gx * r, py = cy + gy * r;       // 1 g at the ring; braking is up
      g.strokeStyle = F; g.lineWidth = 3;
      [0.5, 1].forEach((k) => { g.beginPath(); g.arc(cx, cy, r * k, 0, TAU); g.stroke(); });
      g.beginPath(); g.moveTo(cx - r, cy); g.lineTo(cx + r, cy); g.moveTo(cx, cy - r); g.lineTo(cx, cy + r); g.stroke();
      this.trail.push([px, py]); if (this.trail.length > 70) this.trail.shift();
      g.strokeStyle = B; g.lineWidth = 5; g.lineJoin = 'round'; g.beginPath(); this.trail.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.stroke();
      const tot = Math.hypot(gx, gy); this.peak = Math.max(this.peak * 0.9995, tot);
      g.fillStyle = tot > 0.6 ? R : Y; g.beginPath(); g.arc(px, py, 15, 0, TAU); g.fill();
      this.text(tot.toFixed(2), 785, 130, 84, W, 'right'); this.text('g now', 785, 162, 28, D, 'right', 600);
      this.text(this.peak.toFixed(2), 785, 262, 60, B, 'right'); this.text('g peak', 785, 292, 28, D, 'right', 600);
    }

    night(s, next, dist, care) {
      if (care >= 2 && next.round) this.round(595, 165, 130, next, care === 3 ? R : '#ffb52e');
      else if (care >= 2) { this.bend(660, 230, 130, next.dir * 80, care === 3 ? R : '#ffb52e'); }
    }

    /* ---------- shapes ---------- */
    /** a roundabout, with the way out if it's known */
    round(x, y, size, n, color) { root.NavIcon.draw(this.g, x, y, size, { type: 'roundabout', modifier: n.dir < 0 ? 'left' : n.dir > 0 ? 'right' : 'straight', exit: n.exit || undefined }, color); }
    /** a road bending by `deg` (+ right), with an arrowhead; 180 = a hairpin */
    bend(cx, cy, size, deg, color) {
      const g = this.g, w = size * 0.15, d = Math.sign(deg) || 1, a = Math.abs(deg);
      g.save(); g.translate(cx, cy); g.scale(d, 1);
      g.strokeStyle = g.fillStyle = color; g.lineWidth = w; g.lineCap = 'butt'; g.lineJoin = 'round';
      const p = []; let x = 0, y = 0, h = 0;
      const go = (len, turn) => { for (let i = 0; i < 14; i++) { h += turn / 14 * Math.PI / 180; x += Math.sin(h) * len / 14; y -= Math.cos(h) * len / 14; p.push([x, y]); } };
      p.push([0, 0]);
      go(size * (a > 150 ? 0.5 : 0.36), 0);
      if (a) go(size * (a > 150 ? 0.58 : 0.34), a);
      go(size * (a > 150 ? 0.2 : a ? 0.14 : 0.3), 0);
      const hs = size * 0.21, tip = [x + Math.sin(h) * hs, y - Math.cos(h) * hs];
      const xs = p.map((q) => q[0]).concat(tip[0]), ys = p.map((q) => q[1]).concat(tip[1]);
      g.translate(-(Math.min(...xs) + Math.max(...xs)) / 2, -(Math.min(...ys) + Math.max(...ys)) / 2);
      g.beginPath(); p.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]))); g.stroke();
      g.translate(x, y); g.rotate(h); g.beginPath(); g.moveTo(0, -hs * 1.15); g.lineTo(hs * 0.95, hs * 0.2); g.lineTo(-hs * 0.95, hs * 0.2); g.closePath(); g.fill();
      g.restore();
    }
    /** one caution mark */
    mark(x, y, h, color) {
      const g = this.g; g.fillStyle = color;
      g.beginPath(); g.moveTo(x + 5, y - h * 0.4); g.lineTo(x + 25, y - h * 0.4); g.lineTo(x + 19, y + h * 0.62); g.lineTo(x + 11, y + h * 0.62); g.closePath(); g.fill();
      g.fillRect(x + 10, y + h * 0.76, 10, 9);
    }
  }
  RallyHud.PAGES = PAGES;
  root.RallyHud = RallyHud;
})(window);
