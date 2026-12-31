'use strict';
/**
 * Google Maps' directions. Google has no way for another app to get its live route, but its navigation
 * notification says the next turn. The Android app passes that text (and the arrow picture) on, and this reads it.
 * The wording isn't fixed and changes between versions of Maps, so all the reading is done here, where
 * `carhud update` can fix it, and anything it can't read is left out instead of guessed.
 */
const UNIT = { km: 1000, m: 1, mi: 1609.34, ft: 0.3048 };
const DIST = /(\d+(?:[.,]\d+)?)\s?(km|mi|ft|m)\b/i;
const CLOCK = /\b(\d{1,2}[:.]\d{2}(?:\s?[ap]\.?m\b\.?)?)/i;
const TRIP = /\b\d+\s?(min|mins|h|hr|hrs|hours?)\b|\bETA\b|\barriv(al|e at|ing at)\b.*\d/i;
const LIFE = 45000, HOLD = 300000, OLD = 20000;

const metres = (m) => Math.round(parseFloat(m[1].replace(',', '.')) * UNIT[m[2].toLowerCase()]);
const clean = (s) => String(s === undefined || s === null ? '' : s).replace(/[\u00a0\u202f\u2009]/g, ' ').replace(/[\u200e\u200f\u2066-\u2069]/g, '').replace(/ +/g, ' ').trim();

function manoeuvre(s) {
    const t = s.toLowerCase(), side = /\bleft\b/.test(t) ? 'left' : /\bright\b/.test(t) ? 'right' : '';
    if (/\bu-?\s?turn\b/.test(t)) return { type: 'turn', modifier: 'uturn' };
    if (/roundabout|traffic circle|rotary/.test(t)) { const e = /(\d)(?:st|nd|rd|th)\s+exit/.exec(t); return { type: 'roundabout', modifier: side, exit: e ? Number(e[1]) : undefined }; }
    if (/\b(arrived?|you have reached|destination)\b/.test(t)) return { type: 'arrive', modifier: '' };
    if (/\bexit\b|\bramp\b/.test(t) && side) return { type: 'off ramp', modifier: 'slight ' + side };
    if (/\b(keep|merge|slight|bear)\b/.test(t) && side) return { type: 'fork', modifier: 'slight ' + side };
    if (/\bsharp\b/.test(t) && side) return { type: 'turn', modifier: 'sharp ' + side };
    if (/\bturn\b/.test(t) && side) return { type: 'turn', modifier: side };
    if (/^(continue|head|go straight|stay)\b|\bstraight\b/.test(t)) return { type: 'continue', modifier: 'straight' };
    return null;
}

/** the notification's pieces of text -> { dist, step, name, left, eta } with whatever could be read */
function parse(n) {
    const all = [n.title, n.text, n.big, n.sub, n.info, n.short].concat(Array.isArray(n.views) ? n.views : []).map(clean);
    const lines = []; all.forEach((s) => s.split('\n').forEach((l) => { l = l.trim(); if (l && !lines.includes(l)) lines.push(l); }));
    const out = { dist: null, step: null, name: '', left: null, eta: '' };
    const guide = [];
    lines.forEach((l, i) => {
        // a distance on its own straight after "12 min" is what's left of the trip
        if (i && /\bmin|\bhr?s?\b/i.test(lines[i - 1]) && !DIST.test(lines[i - 1]) && DIST.test(l) && l.replace(DIST, '').trim() === '') { if (out.left === null) out.left = metres(DIST.exec(l)); return; }
        if (/^(exit navigation|end|exit|google maps|maps|rerouting|navigating|starting navigation|resume|mute)\b[. …]*$/i.test(l)) return;
        if (TRIP.test(l) || (CLOCK.test(l) && !manoeuvre(l))) {                    // "12 min · 5.3 km · 18:34 ETA": the whole trip, not the turn
            const d = DIST.exec(l), c = CLOCK.exec(l);
            if (d && out.left === null) out.left = metres(d);
            if (c && !out.eta) out.eta = c[1].replace(/\s+/g, ' ');
        } else guide.push(l);
    });
    guide.forEach((l) => {
        const d = DIST.exec(l);
        // only a distance that stands at the start ("300 m · King St", "In 300 m, turn left"), never one inside a name
        if (d && out.dist === null && /^(in |after )?$/i.test(l.slice(0, d.index))) out.dist = metres(d);
        const rest = d && /^(in |after )?$/i.test(l.slice(0, d.index)) ? l.slice(d.index + d[0].length).replace(/^[\s·•,\-–—:|]+/, '') : l;
        if (/^then\b/i.test(rest) || !rest) return;
        const m = manoeuvre(rest);
        if (m && !out.step) out.step = m;
        const on = /\bonto\s+(.+)$/i.exec(rest) || /\b(?:on|towards?|at)\s+(?!the roundabout)(.+)$/i.exec(rest);
        if (!out.name) { if (on) out.name = on[1]; else if (!m) out.name = rest; }
    });
    out.name = out.name.replace(/[.\s]+$/, '').slice(0, 60);
    return out;
}

class GoogleMaps {
    constructor() { this.end(); this.log = []; }
    end() { this.now = null; this.raw = null; this.icon = null; }

    /** a notification from the phone; the app repeats the last one every 15 s while Maps navigates */
    update(n, t) {
        t = t || Date.now();
        const p = parse(n), old = this.now, key = JSON.stringify([n.title, n.text, n.big, n.sub, n.views]);
        this.raw = { title: n.title, text: n.text, big: n.big, sub: n.sub, info: n.info, short: n.short, views: n.views, icon: !!n.icon };
        if (typeof n.icon === 'string' && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(n.icon) && n.icon.length < 20000) { if (!this.icon || this.icon.src !== n.icon) this.icon = { id: (this.icon ? this.icon.id : 0) + 1, src: n.icon }; }
        else this.icon = null;
        if (old && old.key === key) { old.seen = t; return false; }
        if (!old) this.began = t;
        this.now = Object.assign(p, { key, seen: t, driven: 0, icon: this.icon ? this.icon.id : null });
        return !old;
    }
    /** The phone went quiet: the turn stays valid until we've driven up to it, if the car itself says how far we drove (`sure`) */
    active(t) {
        const n = this.now; if (!n) return false;
        const age = (t || Date.now()) - n.seen;
        if (age > (n.sure && n.dist !== null && n.dist - n.driven > 0 ? HOLD : LIFE)) this.end();
        return !!this.now;
    }
    /** nothing new for a while: the HUD shows it dimmed */
    old(t) { return !!this.now && (t || Date.now()) - this.now.seen > OLD; }
    /** the phone's distance only changes in steps: count down with the car's speed in between */
    drive(m, sure) { if (this.now) { this.now.driven += m; this.now.sure = !!sure; } }

    /** what the HUD draws */
    turn() {
        const n = this.now; if (!n) return null;
        return { dist: n.dist === null ? null : Math.max(0, n.dist - n.driven), step: n.step, name: n.name, icon: n.icon };
    }
    left() { const n = this.now; return n && n.left !== null ? Math.max(0, Math.round(n.left - n.driven)) : null; }
    /** what the road follower needs to take the right way out of the next junction */
    hint() {
        const n = this.now; if (!n || n.dist === null) return null;
        const m = n.step ? n.step.modifier : '';
        return { dist: Math.max(0, n.dist - n.driven), dir: /left/.test(m) ? -1 : /right/.test(m) ? 1 : 0, name: n.name, round: !!n.step && n.step.type === 'roundabout', exit: n.step && n.step.exit };
    }
}
module.exports = { GoogleMaps, parse };
