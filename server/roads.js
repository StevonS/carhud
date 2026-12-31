'use strict';
/**
 * The road ahead when no route is set. The phone downloads the roads around the car (OpenStreetMap, with its
 * own mobile data) and sends them here; this finds the road you're on and follows it, taking the way that
 * carries straight on. Where nobody can say which way you'll go, it stops: the notes end with "junction ahead".
 *
 *   setRoads([{ name, oneway, pts: [[lon, lat], ...] }])
 *   fix({ lat, lon, heading, speed }, hint) -> { pts: [[x, y]...], at, junction, turned, rounds, legs } or null
 *   fit(road, point, heading, at) / extend(road, at, hint): stay on that road, and look further ahead on it
 *     hint: { dist, dir, name, round, exit } the next turn, when Google Maps is navigating: then it knows which way to go
 */
const K = Math.PI / 180 * 6371000;
const AHEAD = 1200, BEHIND = 90;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const dirOf = (a, b) => Math.atan2(b[0] - a[0], b[1] - a[1]);

/** street names as people and maps write them: "King St. W" = "King Street West" */
const SHORT = { street: 'st', road: 'rd', avenue: 'ave', drive: 'dr', boulevard: 'blvd', crescent: 'cres', court: 'crt', ct: 'crt', lane: 'ln', highway: 'hwy', parkway: 'pkwy', place: 'pl', terrace: 'terr', regional: 'reg', north: 'n', south: 's', east: 'e', west: 'w' };
const plain = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[^a-z0-9 ]+/g, ' ').trim().split(/\s+/).map((w) => SHORT[w] || w).join(' ');
function sameStreet(way, said) {
    const a = plain(way); if (!a || !said) return false;
    return String(said).split(/[\/;,]| toward /i).some((x) => { const b = plain(x); return !!b && (a === b || a + ' ' === b.slice(0, a.length + 1) || b + ' ' === a.slice(0, b.length + 1)); });
}

/** a roundabout that isn't marked as one: a small one-way circle */
function loop(w, pts) {
    const a = w.pts[0], b = w.pts[w.pts.length - 1]; if (!w.oneway || pts.length < 5 || a[0] !== b[0] || a[1] !== b[1]) return false;
    let s = 0; for (let i = 1; i < pts.length; i++) s += dist(pts[i], pts[i - 1]); return s > 15 && s < 400;
}

class Roads {
    constructor() { this.ways = []; this.nodes = new Map(); this.origin = null; this.trail = []; this.last = null; }

    toXY(lon, lat) { return [(lon - this.origin[0]) * K * Math.cos(this.origin[1] * Math.PI / 180), (lat - this.origin[1]) * K]; }

    setRoads(list) {
        const ways = (Array.isArray(list) ? list : []).filter((w) => w && Array.isArray(w.pts) && w.pts.length > 1 && w.pts.every((p) => Array.isArray(p) && isFinite(p[0]) && isFinite(p[1]))).slice(0, 6000);
        if (!ways.length) throw new Error('no roads in that');
        // the same zero point for as long as possible: the co-driver remembers what was called by where it is
        const o = ways[0].pts[0]; if (!this.origin || Math.abs(this.origin[0] - o[0]) + Math.abs(this.origin[1] - o[1]) > 0.3) this.origin = o.slice();
        this.nodes = new Map(); this.trail = []; this.last = null;
        this.ways = ways.map((w, wi) => {
            const pts = w.pts.map((p) => this.toXY(p[0], p[1]));
            w.pts.forEach((p, i) => {                 // ways that share a point are joined there
                const key = p[0].toFixed(6) + ',' + p[1].toFixed(6);
                if (!this.nodes.has(key)) this.nodes.set(key, []);
                this.nodes.get(key).push([wi, i]);
            });
            return { name: String(w.name || ''), oneway: !!w.oneway, round: !!w.round || loop(w, pts), pts, keys: w.pts.map((p) => p[0].toFixed(6) + ',' + p[1].toFixed(6)),
                box: [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))] };
        });
        return this.ways.length;
    }

    /** the piece of road under the car: near it and pointing the way it drives */
    match(p, h) {
        let best = null;
        this.ways.forEach((w, wi) => {
            if (p[0] < w.box[0] - 35 || p[0] > w.box[2] + 35 || p[1] < w.box[1] - 35 || p[1] > w.box[3] + 35) return;
            for (let i = 1; i < w.pts.length; i++) {
                const a = w.pts[i - 1], b = w.pts[i], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
                const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
                const q = [a[0] + dx * t, a[1] + dy * t], d = dist(p, q);
                if (d > 35) continue;
                const off = wrap(dirOf(a, b) - h), fwd = Math.abs(off) <= Math.PI / 2;
                const angle = fwd ? Math.abs(off) : Math.PI - Math.abs(off);
                if (angle > 0.9 || (!fwd && w.oneway)) continue;
                const cost = d + angle * 25 + (this.last === wi ? -6 : 0);
                if (!best || cost < best.cost) best = { cost, wi, i: fwd ? i : i - 1, dir: fwd ? 1 : -1, q };
            }
        });
        return best;
    }

    /** the ways out of a point, except back where you came from: [{wi, i, dir, turn}] */
    exits(key, wi, i, dir, heading) {
        const out = [];
        (this.nodes.get(key) || []).forEach(([w2, j]) => {
            const w = this.ways[w2];
            [1, -1].forEach((d) => {
                if (!w.pts[j + d] || (d < 0 && w.oneway) || (w2 === wi && j === i && d === -dir)) return;
                const signed = wrap(dirOf(w.pts[j], w.pts[j + d]) - heading), turn = Math.abs(signed);
                if (turn > 2.8) return;
                out.push({ wi: w2, i: j, dir: d, turn, signed, round: w.round, name: w.name, same: w.name && w.name === this.ways[wi].name });
            });
        });
        return out;
    }

    /** the street the car is on, once it was found */
    street() { const w = this.last === null ? null : this.ways[this.last]; return w ? w.name : ''; }

    fix(f, hint) {
        if (!this.ways.length || f.heading === null || f.heading === undefined) return null;
        const p = this.toXY(f.lon, f.lat), m = this.match(p, f.heading * Math.PI / 180);
        if (!m) { this.trail = []; this.last = null; return null; }
        // where we've been, so a bend we're already in keeps its shape
        const t = this.trail, tail = t[t.length - 1];
        if (!tail || dist(tail, m.q) > 4) { if (tail && dist(tail, m.q) > 150) t.length = 0; t.push(m.q); }
        let len = 0; for (let k = t.length - 1; k > 0; k--) { len += dist(t[k], t[k - 1]); if (len > BEHIND) { t.splice(0, k - 1); break; } }
        const pts = t.slice(); if (dist(pts[pts.length - 1], m.q) > 0.5) pts[pts.length - 1] = m.q;
        return this.walk(m, pts, f.heading * Math.PI / 180, hint);
    }

    /** the same road again from `at` metres along it, further ahead or with a new hint */
    extend(r, at, hint) {
        const g = r.legs.find((x) => x.to >= at) || r.legs[r.legs.length - 1]; if (!g) return null;
        const a = Math.max(0, Math.min(1, (at - g.from) / (g.to - g.from || 1))), q = [g.a[0] + (g.b[0] - g.a[0]) * a, g.a[1] + (g.b[1] - g.a[1]) * a];
        const back = [q]; let s = 0; for (let k = r.pts.length - 1, c = r.length; k >= 0; k--) { if (c < at - 0.5) { s = at - c; back.unshift(r.pts[k]); if (s > BEHIND) break; } if (k) c -= dist(r.pts[k], r.pts[k - 1]); }
        return this.walk({ wi: g.wi, i: g.i, dir: g.dir, q }, back, dirOf(g.a, g.b), hint);
    }

    /** how well a position fits the road we're following, near `at`: { at, d, angle, cost } or null */
    fit(r, p, h, at) {
        let best = null;
        for (const g of r.legs) {
            if (g.to < at - 35 || g.from > at + 45) continue;
            const dx = g.b[0] - g.a[0], dy = g.b[1] - g.a[1], l2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((p[0] - g.a[0]) * dx + (p[1] - g.a[1]) * dy) / l2));
            const d = dist(p, [g.a[0] + dx * t, g.a[1] + dy * t]), angle = h === null ? 0 : Math.abs(wrap(dirOf(g.a, g.b) - h)), z = g.from + (g.to - g.from) * t, cost = d + angle * 25 + Math.abs(z - at) * 0.1;
            if (!best || cost < best.cost) best = { at: z, d, angle, cost, round: this.ways[g.wi] && this.ways[g.wi].round };
        }
        return best;
    }

    /** round a roundabout from the point where we get onto it: its points in driving order, and the ways off it */
    circle(first, key) {
        const steps = [], exits = []; let { wi, i, dir } = first, cur = this.ways[wi].pts[i], len = 0;
        for (let guard = 0; guard < 200 && len < 600; guard++) {
            i += dir; const w = this.ways[wi], next = w.pts[i]; if (!next) break;
            const a = cur; len += dist(a, next); cur = next; steps.push({ wi, i, dir, a, b: next });
            if (w.keys[i] === key) break;
            const outs = this.exits(w.keys[i], wi, i, dir, dirOf(a, next)), off = outs.filter((x) => !x.round), on = outs.filter((x) => x.round).sort((x, y) => x.turn - y.turn)[0];
            if (off.length) exits.push({ take: off.sort((x, y) => x.turn - y.turn)[0], n: steps.length, len });
            if (w.pts[i + dir]) continue;
            if (!on) break;
            ({ wi, i, dir } = on);
        }
        return { steps, exits };
    }

    /** which exit: what the directions say, else the one that carries straight on. known: somebody said so */
    _exit(ring, from, hint, near) {
        const c = [0, 0]; ring.steps.forEach((s) => { c[0] += s.b[0] / ring.steps.length; c[1] += s.b[1] / ring.steps.length; });
        const come = dirOf(from, c);
        ring.exits.forEach((e, k) => {
            const w = this.ways[e.take.wi]; let p = w.pts[e.take.i], l = 0; for (let i = e.take.i + e.take.dir; w.pts[i] && l < 30; i += e.take.dir) { l += dist(p, w.pts[i]); p = w.pts[i]; }
            e.no = k + 1; e.angle = wrap(dirOf(c, p) - come);
        });
        const by = (f) => ring.exits.slice().sort((a, b) => f(a) - f(b))[0];
        if (hint && near) {
            if (hint.exit && ring.exits[hint.exit - 1]) return Object.assign(ring.exits[hint.exit - 1], { known: true });
            const named = ring.exits.find((e) => sameStreet(e.take.name, hint.name)); if (named) return Object.assign(named, { known: true });
            if (hint.dir) { const e = by((x) => Math.abs(wrap(x.angle - hint.dir * Math.PI / 2))); if (e && Math.abs(wrap(e.angle - hint.dir * Math.PI / 2)) < 0.8) return Object.assign(e, { known: true }); }
        }
        const e = by((x) => Math.abs(x.angle)); return e && Math.abs(e.angle) < 0.6 ? e : null;
    }

    walk(m, pts, heading0, hint) {
        this.last = m.wi; const legs = [], rounds = [];
        let at = 0; for (let k = 1; k < pts.length; k++) at += dist(pts[k - 1], pts[k]);
        for (let k = 1, s = 0; k < pts.length; k++) { const l = dist(pts[k - 1], pts[k]); legs.push({ from: s, to: s + l, a: pts[k - 1], b: pts[k], wi: m.wi, i: m.i, dir: m.dir }); s += l; }
        let { wi, i, dir } = m, ahead = 0, junction = false, cur = m.q, turned = null;
        const go = (next, l) => { const step = dist(cur, next); if (step > 0.5) { legs.push({ from: at + ahead, to: at + ahead + step, a: cur, b: next, wi: l.wi, i: l.i, dir: l.dir }); pts.push(next); ahead += step; cur = next; } };
        if (this.ways[wi].round) {                                      // on the roundabout, and nobody knows where we get off: just the circle, no calls
            go(this.ways[wi].pts[i], m); const key = this.ways[wi].keys[i], ring = this.circle({ wi, i, dir, }, key); if (!ring.steps.length) { const o = this.exits(key, wi, i, dir, heading0).find((x) => x.round); if (o) ring.steps = this.circle(o, key).steps; }
            for (const s of ring.steps) go(s.b, s);
            return pts.length > 1 ? { pts, at, junction: false, turned: null, legs, rounds: [{ at: 0, end: at + ahead, silent: true }], length: at + ahead, inside: true } : null;
        }
        for (let guard = 0; ahead < AHEAD && guard < 3000; guard++) {
            const w = this.ways[wi], next = w.pts[i];
            if (!next) break;
            const step = dist(cur, next), heading = step > 0.5 ? dirOf(cur, next) : (pts.length > 1 ? dirOf(pts[pts.length - 2], pts[pts.length - 1]) : heading0);
            go(next, { wi, i, dir });
            const outs = this.exits(w.keys[i], wi, i, dir, heading);
            if (!outs.length) break;                                    // dead end
            const on = outs.find((x) => x.round);
            if (on) {                                                   // a roundabout is one thing: one note, whatever its lines look like
                let k = pts.length - 1, l = 0; while (k > 0 && l < 40) { l += dist(pts[k], pts[k - 1]); k--; }
                const ring = this.circle(on, w.keys[i]), near = !!hint && !turned && Math.abs(ahead - hint.dist) < Math.max(80, hint.dist * 0.2), e = this._exit(ring, pts[k], hint, near), start = at + ahead;
                if (!e) { rounds.push({ at: start, end: start + 5, dir: 0 }); junction = true; break; }
                ring.steps.slice(0, e.n).forEach((s) => go(s.b, s));
                rounds.push({ at: start, end: at + ahead, dir: Math.abs(e.angle) > 0.6 ? Math.sign(e.angle) : 0, exit: e.known ? e.no : null, name: e.known ? e.take.name : '' });
                if (e.known && near) turned = { len: start, dir: 0, name: e.take.name, round: true };
                ({ wi, i, dir } = e.take); i += dir; continue;
            }
            if (hint && !turned) {
                // Google's distances are rounded, and measured to the middle of the junction
                const off = Math.abs(ahead - hint.dist), named = outs.filter((x) => !x.same && sameStreet(x.name, hint.name));
                let take = off < Math.max(80, hint.dist * 0.2) && named.length ? named.sort((a, b) => (hint.dir ? (Math.sign(a.signed) === hint.dir ? 0 : 9) - (Math.sign(b.signed) === hint.dir ? 0 : 9) : 0) + a.turn - b.turn)[0] : null;
                if (!take && hint.dir && !hint.round && off < Math.max(35, hint.dist * 0.12)) take = outs.filter((x) => x.signed * hint.dir > 0.35).sort((a, b) => b.turn - a.turn).find((x) => x.turn < 2.4) || null;
                if (take) {
                    turned = { len: at + ahead, dir: take.turn > 0.35 ? Math.sign(take.signed) : 0, name: take.name };
                    if (hint.round) { rounds.push({ at: at + ahead, end: at + ahead + 15, dir: turned.dir, exit: hint.exit || null, name: take.name }); turned.round = true; }      // a painted one, that the map doesn't draw
                    ({ wi, i, dir } = take); i += dir; continue;
                }
            }
            if (outs.length === 1) { ({ wi, i, dir } = outs[0]); i += dir; continue; }
            outs.sort((a, b) => (a.turn - (a.same ? 0.5 : 0)) - (b.turn - (b.same ? 0.5 : 0)));
            // carrying on is only obvious when it's fairly straight (or keeps the road's name) and clearly the straightest
            const o = outs[0], other = Math.min(...outs.slice(1).map((x) => x.turn));
            const before = hint && !turned && ahead < hint.dist - Math.max(80, hint.dist * 0.2);     // Google would have said if we turned here
            if (before && o.turn < 0.9) { ({ wi, i, dir } = o); i += dir; continue; }
            if ((o.turn > 0.7 && !o.same) || (other - o.turn < 0.25 && !o.same)) { junction = true; break; }
            ({ wi, i, dir } = o); i += dir;
        }
        return pts.length > 1 ? { pts, at, junction, turned, legs, rounds, length: at + ahead } : null;
    }

    /** the roads around a point, for the map: the closest ones if there are more than fit */
    near(p, r, most) {
        const out = [];
        for (const w of this.ways) {
            if (p[0] < w.box[0] - r || p[0] > w.box[2] + r || p[1] < w.box[1] - r || p[1] > w.box[3] + r) continue;
            let d = Infinity; for (let i = 0; i < w.pts.length; i++) { const e = dist(p, w.pts[i]); if (e < d) d = e; }
            out.push([Math.min(d, p[0] >= w.box[0] && p[0] <= w.box[2] && p[1] >= w.box[1] && p[1] <= w.box[3] ? r / 3 : d), w.pts]);
        }
        return out.sort((a, b) => a[0] - b[0]).slice(0, most || 90).map((x) => x[1]);
    }
}
/** what to ask the map server for: the roads within 3.5 km */
function query(lat, lon) {
    return '[out:json][timeout:20];way(around:3500,' + lat.toFixed(5) + ',' + lon.toFixed(5) + ')[highway~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link)$"];out tags geom;';
}
/** the map server's answer -> what setRoads wants */
function fromOverpass(j) {
    return (j.elements || []).filter((w) => Array.isArray(w.geometry)).map((w) => {
        const g = w.tags || {}, back = g.oneway === '-1', pts = w.geometry.filter(Boolean).map((p) => [p.lon, p.lat]);
        const round = /^(roundabout|circular)$/.test(g.junction || '');
        return { name: g.name || g.ref || '', round, oneway: back || g.oneway === 'yes' || round || g.highway === 'motorway', pts: back ? pts.reverse() : pts };
    });
}
module.exports = { Roads, query, fromOverpass };
