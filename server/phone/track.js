'use strict';
/**
 * Where the car is between two GPS positions, and which positions to believe. The car's own speed (OBD) is read many
 * times a second and is right; the GPS comes once a second, sometimes late, sometimes from the wrong side of a building.
 * So the car moves on at its own speed and heading, and each position only corrects that a little. One that the car
 * can't have reached is left out, unless the next ones say the same.
 *
 *   step(metres per second, now)                       several times a second
 *   fix({ lat, lon, speed (km/h), heading, accuracy }, when)  -> { lat, lon, heading, ok }: the position to use
 *   pose() -> { lat, lon, heading (degrees or null) } now
 */
const K = Math.PI / 180 * 6371000;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

class Track {
    constructor() { this.zero = null; this.reset(); }
    reset() { this.x = this.y = 0; this.h = null; this.w = 0; this.odo = 0; this.v = 0; this.t = 0; this.good = 0; this.turned = 0; this.past = []; this.odd = []; this.oddTurn = null; this.stepped = 0; this.left = 0; }
    _xy(lat, lon) { return [(lon - this.zero[0]) * K * this.cos, (lat - this.zero[1]) * K]; }
    _ll(x, y) { return { lat: this.zero[1] + y / K, lon: this.zero[0] + x / K / this.cos }; }

    step(v, now) { this.stepped = now; this._go(v, now); }
    _go(v, now) {
        const dt = Math.max(0, Math.min(1.5, (now - (this.t || now)) / 1000)), d = v * dt; this.t = now; this.v = v;
        if (this.h !== null && v > 1) { this.h = wrap(this.h + this.w * dt); this.x += Math.sin(this.h) * d; this.y += Math.cos(this.h) * d; }
        this.w *= Math.exp(-dt / 0.8); this.odo += d;
        const l = this.past[this.past.length - 1];
        if (!l || now - l.t >= 60) { this.past.push({ t: now, x: this.x, y: this.y, h: this.h, odo: this.odo }); while (this.past.length > 150) this.past.shift(); }
    }
    /** where it was at that moment */
    at(when) {
        for (let i = this.past.length - 1; i >= 0; i--) if (this.past[i].t <= when) return this.past[i];
        return this.past[0] || { t: when, x: this.x, y: this.y, h: this.h, odo: this.odo };
    }
    /** metres driven since then */
    since(when) { return this.odo - this.at(when).odo; }

    fix(f, when) {
        const now = Date.now(); if (when === undefined) when = now;
        if (!this.stepped || now - this.stepped > 500) this._go((f.speed || 0) / 3.6, now);          // nobody tells the car's speed: the phone's own then
        const far = this.zero && Math.hypot((f.lon - this.zero[0]) * this.cos, f.lat - this.zero[1]) * K > 30000;
        if (!this.zero || far) { this.zero = [f.lon, f.lat]; this.cos = Math.cos(f.lat * Math.PI / 180); this.reset(); this.t = now; }
        const [mx, my] = this._xy(f.lat, f.lon), was = this.at(when), ex = mx - was.x, ey = my - was.y, off = Math.hypot(ex, ey), acc = Math.min(30, f.accuracy || 8);
        const fresh = !this.good || now - this.good > 8000 || !this.past.length;
        let ok = true;
        if (fresh) this._shift(ex, ey);
        else if (off > 14 + 2 * acc + Math.min(12, this.v * 0.4)) {                         // it can't have got there
            this.odd = this.odd.filter((o) => Math.hypot(o[0] - ex, o[1] - ey) < 15 + acc); this.odd.push([ex, ey]);
            if (this.odd.length >= 3) this._shift(ex, ey); else ok = false;                  // unless the last three agree
        } else { const g = this.v < 1 ? 0.05 : off > 12 ? 0.25 : 0.4; this._shift(ex * g, ey * g); }
        if (ok) { this.odd = []; this.good = now; } else this.left++;

        // the heading: a car only turns so fast, and standing still it doesn't turn at all
        let sure = false;
        if (f.heading !== null && f.heading !== undefined && (f.speed === null || f.speed > 6)) {
            const h = f.heading * Math.PI / 180, v = Math.max(3, (f.speed || 0) / 3.6), dt = Math.max(0.3, Math.min(4, (when - this.turned) / 1000));
            const d = this.h === null ? 0 : wrap(h - was.h), most = 0.3 + Math.min(1, 6 / v) * dt;
            if (this.h === null || fresh) { this._turn(wrap(h - (this.h || 0))); sure = true; }
            else if (Math.abs(d) <= most && ok) { const g = v > 6 ? 0.7 : 0.5; this.w = Math.max(-1, Math.min(1, d * 0.6 / dt)); this._turn(d * g); sure = true; this.oddTurn = null; }
            else if (this.oddTurn !== null && Math.abs(wrap(h - this.oddTurn)) < 0.4 && ok) { this._turn(d); this.w = 0; sure = true; this.oddTurn = null; }
            else this.oddTurn = h;
            if (sure) this.turned = when;
        }
        const p = ok ? { lat: f.lat, lon: f.lon } : this._ll(this.at(when).x, this.at(when).y), t = this.at(when).h;
        return { lat: p.lat, lon: p.lon, heading: sure ? f.heading : t === null ? null : (t * 180 / Math.PI + 360) % 360, ok };
    }
    /** it's there: said by the road, while the GPS is silent */
    put(lat, lon, h) { if (!this.zero) return; [this.x, this.y] = this._xy(lat, lon); this.h = h; this.w = 0; }
    _shift(dx, dy) { this.x += dx; this.y += dy; this.past.forEach((p) => { p.x += dx; p.y += dy; }); }
    _turn(d) { this.h = wrap((this.h || 0) + d); this.past.forEach((p) => { p.h = p.h === null ? this.h : wrap(p.h + d); }); }
    pose() { if (!this.zero || !this.good) return null; return Object.assign(this._ll(this.x, this.y), { heading: this.h === null ? null : (this.h * 180 / Math.PI + 360) % 360 }); }
}

/** When was it measured? The phone's clock differs from the Pi's, so: the quickest message seen lately sets what's normal, and one that took longer is that much older */
class Clock {
    constructor() { this.base = null; }
    when(sent, now) {
        if (typeof sent !== 'number' || !isFinite(sent)) return now;
        const d = now - sent;
        if (this.base === null || d < this.base || d - this.base > 15000) this.base = d; else this.base += Math.min(2, (d - this.base) * 0.01);      // clocks drift
        return now - Math.min(6000, d - this.base);
    }
}
module.exports = { Track, Clock };
