/* pacenotes.js: turns the shape of a road into rally co-driver notes.
 *   Pacenotes.fromLonLat([[lon, lat], ...])            -> [[x, y], ...] in metres
 *   Pacenotes.read(points, junctions)                  -> [{at, end, dir, grade, ...}, ...]
 *     junctions: [{at, dir, name}] from the route's turn steps, at = metres along the road. A roundabout is one of
 *     them, with round, end and exit (null: not known): its way in, circle and way out are no bends of their own.
 *     silent: no notes there at all
 *   Pacenotes.caution(note, metresToIt, speedKmh)      -> 0..3
 *   Pacenotes.label(note) / Pacenotes.speech(note)     -> words for the screen / for the voice (these exact
 *     phrases are recorded in sounds/voices, see tools/render_voices.py)
 *
 * Grades go from 1 (tightest) to 6 (fastest). They describe the bend's radius on the map, nothing else:
 * the map doesn't know about surface, crests, ice, traffic or sight lines.
 */
(function (root) {
  'use strict';
  const GRADES = [[27, 1], [47, 2], [77, 3], [122, 4], [205, 5], [400, 6]];   // radius up to (m) -> grade
  const STEP = 5;
  const WORDS = ['', 'one', 'two', 'three', 'four', 'five', 'six'];

  function fromLonLat(c) {
    const k = Math.PI / 180 * 6371000, cos = Math.cos(c[0][1] * Math.PI / 180);
    return c.map((p) => [(p[0] - c[0][0]) * k * cos, (p[1] - c[0][1]) * k]);
  }

  /** the same road as evenly spaced points */
  function resample(pts, step) {
    const out = [pts[0]];
    let need = step;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      let at = need;
      while (at <= len) { out.push([a[0] + (b[0] - a[0]) * at / len, a[1] + (b[1] - a[1]) * at / len]); at += step; }
      need = at - len;
    }
    return out;
  }

  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const gradeOf = (r) => { const g = GRADES.find((x) => r <= x[0]); return g ? g[1] : 0; };

  function read(points, junctions) {
    const p = resample(points, STEP), n = p.length;
    const at = (i) => p[Math.max(0, Math.min(n - 1, i))];
    // heading over 20 m, so a map line drawn with few points still reads as a curve
    const head = p.map((_, i) => { const a = at(i - 2), b = at(i + 2); return Math.atan2(b[0] - a[0], b[1] - a[1]); });
    const k = p.map((_, i) => wrap(head[Math.min(n - 1, i + 1)] - head[Math.max(0, i - 1)]) / (2 * STEP));     // + = right
    const smooth = k.map((_, i) => { let s = 0; for (let j = -2; j <= 2; j++) s += k[Math.max(0, Math.min(n - 1, i + j))]; return s / 5; });

    const runs = [];
    let cur = null;
    smooth.forEach((v, i) => {
      if (Math.abs(v) < 1 / 420) return;
      const dir = v > 0 ? 1 : -1;
      if (cur && cur.dir === dir && i - cur.b <= 4) cur.b = i; else { cur = { dir, a: i, b: i }; runs.push(cur); }
    });

    const js = (junctions || []).filter((j) => !j.silent).map((j) => Object.assign({ at: j.at, end: j.round ? Math.max(j.end || 0, j.at + 10) : j.at + 10, dir: j.dir, junction: true, name: j.name || '', grade: 0, radius: j.round ? 14 : 10, mods: [] }, j.round ? { round: true, exit: j.exit || null } : null));
    const none = (junctions || []).filter((j) => j.silent), inRound = (x) => js.some((j) => j.round && (x.at > j.at - 35 && x.at < j.end + 30 || x.at < j.end && x.end > j.at));
    const notes = runs.map((r) => {
      let turn = 0;
      for (let i = r.a; i <= r.b; i++) turn += k[i] * STEP;
      const deg = Math.abs(turn) * 180 / Math.PI;
      const third = Math.max(1, Math.round((r.b - r.a + 1) / 3));
      const mean = (from, to) => { let s = 0; for (let i = from; i < to; i++) s += Math.abs(smooth[i]); return s / (to - from); };
      let peak = 0;
      for (let i = r.a; i <= r.b; i++) peak = Math.max(peak, Math.abs(smooth[i]));
      const radius = 1 / peak, length = (r.b - r.a) * STEP, first = mean(r.a, r.a + third), last = mean(r.b + 1 - third, r.b + 1);
      const mods = [];
      if (length > 60 && last > first * 1.6) mods.push('tightens');
      else if (length > 60 && first > last * 1.6) mods.push('opens');
      else if (deg > 75 && length > 110) mods.push('long');
      return { at: r.a * STEP, end: r.b * STEP, dir: r.dir, deg, radius, grade: gradeOf(radius), hairpin: deg > 140 && radius < 32, mods };
    }).filter((x) => x.deg >= 11 && x.grade && !js.some((j) => !j.round && j.at > x.at - 25 && j.at < x.end + 25) && !inRound(x) && !none.some((j) => x.end > j.at && x.at < j.end));

    const all = notes.concat(js).sort((a, b) => a.at - b.at);
    all.forEach((x, i) => { const m = at(Math.round((x.junction ? x.at : (x.at + x.end) / 2) / STEP)); x.x = m[0]; x.y = m[1]; x.gap = i + 1 < all.length ? Math.max(0, all[i + 1].at - x.end) : null; });
    return all;
  }

  /** a comfortable road speed for a bend, km/h (0.3 g sideways) */
  const comfort = (note) => Math.sqrt(0.3 * 9.81 * note.radius) * 3.6;

  /** how hard you'd have to brake from here: 1 = the note itself deserves care, 3 = brake now */
  function caution(note, dist, kmh) {
    const v = kmh / 3.6, vc = comfort(note) / 3.6;
    const over = v / vc;
    if (dist < 8) { if (over > 1.4) return 3; if (over > 1.25) return 2; }          // already in it
    const brake = dist >= 8 && over > 1.1 ? (v * v - vc * vc) / (2 * dist) : 0;
    if (brake > 4.5) return 3;
    if (brake > 2.6) return 2;
    return note.hairpin || note.junction || note.mods.includes('tightens') ? 1 : 0;
  }

  const side = (n) => (n.dir > 0 ? 'right' : 'left');
  const ORD = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth'], NTH = ['', '1st', '2nd', '3rd', '4th', '5th', '6th'];
  function label(n) {
    if (n.round) return { big: '', line: 'Roundabout', sub: NTH[n.exit] ? NTH[n.exit] + ' exit' : 'ahead' };
    if (n.junction) return { big: '', line: n.dir ? 'Junction ' + side(n) : 'Junction', sub: n.dir ? n.name : 'ahead' };
    if (n.hairpin) return { big: '', line: 'Hairpin ' + side(n), sub: n.mods.join(', ') };
    return { big: String(n.grade), line: side(n)[0].toUpperCase() + side(n).slice(1), sub: n.mods.join(', ') };
  }
  function speech(n) {
    if (n.round) return ORD[n.exit] ? 'roundabout, ' + ORD[n.exit] + ' exit' : 'roundabout ahead';
    const s = n.junction ? (n.dir ? 'junction, turn ' + side(n) : 'junction ahead')
      : n.hairpin ? 'hairpin ' + side(n) : WORDS[n.grade] + ' ' + side(n);
    return s + (n.mods.length ? ', ' + n.mods[0] : '');
  }
  const roundGap = (m) => (m < 100 ? Math.round(m / 10) * 10 : Math.round(m / 50) * 50);

  /** a road you can ask for the position at a distance: line.pose(metres) -> [x, y, heading (0 = north)] */
  function line(pts) {
    const q = resample(pts, STEP), n = q.length;
    const at = (s) => { const f = Math.max(0, Math.min(n - 1.001, s / STEP || 0)), i = Math.floor(f), t = f - i, a = q[i], b = q[i + 1] || a; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; };
    return { pts: q, length: (n - 1) * STEP, pose: (s) => { const p = at(s), a = at(s - 5), b = at(s + 5); return [p[0], p[1], Math.atan2(b[0] - a[0], b[1] - a[1])]; } };
  }

  root.Pacenotes = { fromLonLat, resample, line, read, comfort, caution, label, speech, roundGap };
  if (typeof module !== 'undefined') module.exports = { Pacenotes: root.Pacenotes };
})(typeof window === 'undefined' ? globalThis : window);
