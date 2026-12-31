/* caller.js: decides when the co-driver speaks and what is said.
 *   const c = new Caller();  c.update({ at, speed, notes, length, timing, short }) -> null or ['caution', 'three left', 'into two right', '200']
 * Every string is a recorded phrase (sounds/voices). Notes are remembered by where they are on the ground,
 * so a route or road that gets re-read a few metres differently isn't called twice.
 */
(function (root) {
  'use strict';
  const P = root.Pacenotes || require('./pacenotes.js').Pacenotes;
  const LEAD = { early: 8.5, normal: 6.5, late: 5 };          // seconds before the bend
  /* short calls: only the next bend and its caution, close to it. A bend that needs real braking still comes sooner:
     in time to hear it and slow down gently, but never sooner than a full call would */
  const NEAR = { early: 5, normal: 4, late: 3 };
  function shortLead(n, v, timing, full) {
    const vc = P.comfort(n) / 3.6, slow = v > vc ? (v * v - vc * vc) / (2 * 2) + 2.5 * v : 0;
    return Math.min(full, Math.max(45, v * (NEAR[timing] || NEAR.normal), slow));
  }
  const GAPS = [50, 60, 70, 80, 90, 100, 150, 200, 250, 300, 350, 400, 450, 500];

  class Caller {
    constructor() { this.done = []; }
    reset() { this.done = []; }
    _seen(n, now) { return this.done.find((d) => now - d.t < 120 && !d.round === !n.round && (n.round ? Math.hypot(d.x - n.x, d.y - n.y) < 70 : d.dir === n.dir && Math.hypot(d.x - n.x, d.y - n.y) < 35)); }

    update(s, now) {
      if (now === undefined) now = Date.now() / 1000;
      this.done = this.done.filter((d) => now - d.t < 120);
      if (!(s.speed > 12)) return null;
      if (s.notes.some((n) => n.round && s.at > n.at - 3 && s.at < n.end)) return null;      // on the roundabout: what comes after it can wait until we're off it
      const i = s.notes.findIndex((n) => n.at > s.at);
      if (i < 0) return null;
      const n = s.notes[i], dist = n.at - s.at, v = s.speed / 3.6, care = P.caution(n, dist, s.speed), old = this._seen(n, now);
      if (old) {                                               // already called: only speak again if it has become urgent
        if (n.round) return null;                              // a roundabout gets one call, whatever happens
        if (care === 3 && !old.urgent) { old.urgent = true; return ['triple caution', P.speech(n)]; }
        return null;
      }
      const full = Math.max(70, v * (LEAD[s.timing] || LEAD.normal));
      if (dist > (s.short ? shortLead(n, v, s.timing, full) : full)) return null;
      const say = [];
      if (care) say.push(['', 'caution', 'double caution', 'triple caution'][care]);
      let k = i, last = n;
      say.push(P.speech(n));
      const mark = (m) => this.done.push({ x: m.x, y: m.y, dir: m.dir, round: !!m.round, t: now, urgent: m === n && care === 3 });
      mark(n);
      if (n.round || s.short) return say;                                 // the next bend gets its own call
      while (last.gap !== null && last.gap < 45 && s.notes[k + 1] && k - i < 2 && !s.notes[k + 1].junction) { k++; last = s.notes[k]; say.push('into ' + P.speech(last)); mark(last); }
      const run = last.gap === null ? null : last.gap;
      if (run !== null && run > 520) say.push('then flat');
      else if (run !== null && run >= 45) say.push(String(GAPS.reduce((a, b) => (Math.abs(b - run) < Math.abs(a - run) ? b : a))));
      return say;
    }
  }
  root.Caller = Caller;
  if (typeof module !== 'undefined') module.exports = { Caller };
})(typeof window === 'undefined' ? globalThis : window);
