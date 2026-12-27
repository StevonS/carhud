'use strict';
/**
 * The road ahead when no route is set. The phone downloads the roads around the car (OpenStreetMap, with its
 * own mobile data) and sends them here; this finds the road you're on and follows it, taking the way that
 * carries straight on. Where nobody can say which way you'll go, it stops: the notes end with "junction ahead".
 *
 *   setRoads([{ name, oneway, pts: [[lon, lat], ...] }])
 *   fix({ lat, lon, heading, speed }, hint) -> { pts: [[x, y]...], at, junction, turned } or null
 *     hint: { dist, dir, name } the next turn, when Google Maps is navigating: then it knows which way to go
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

class Roads {
    constructor() { this.ways = []; this.nodes = new Map(); this.origin = null; this.trail = []; this.last = null; }

    toXY(lon, lat) { return [(lon - this.origin[0]) * K * Math.cos(this.origin[1] * Math.PI / 180), (lat - this.origin[1]) * K]; }

    setRoads(list) {
        const ways = (Array.isArray(list) ? list : []).filter((w) => w && Array.isArray(w.pts) && w.pts.length > 1 && w.pts.every((p) => Array.isArray(p) && isFinite(p[0]) && isFinite(p[1]))).slice(0, 6000);
        if (!ways.length) throw new Error('no roads in that');
        this.origin = ways[0].pts[0].slice();
        this.nodes = new Map(); this.trail = []; this.last = null;
        this.ways = ways.map((w, wi) => {
            const pts = w.pts.map((p) => this.toXY(p[0], p[1]));
            w.pts.forEach((p, i) => {                 // ways that share a point are joined there
                const key = p[0].toFixed(6) + ',' + p[1].toFixed(6);
                if (!this.nodes.has(key)) this.nodes.set(key, []);
                this.nodes.get(key).push([wi, i]);
            });
            return { name: String(w.name || ''), oneway: !!w.oneway, pts, keys: w.pts.map((p) => p[0].toFixed(6) + ',' + p[1].toFixed(6)),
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
                out.push({ wi: w2, i: j, dir: d, turn, signed, name: w.name, same: w.name && w.name === this.ways[wi].name });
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
        this.last = m.wi;
        // where we've been, so a bend we're already in keeps its shape
        const t = this.trail, tail = t[t.length - 1];
        if (!tail || dist(tail, m.q) > 4) { if (tail && dist(tail, m.q) > 150) t.length = 0; t.push(m.q); }
        let len = 0; for (let k = t.length - 1; k > 0; k--) { len += dist(t[k], t[k - 1]); if (len > BEHIND) { t.splice(0, k - 1); break; } }
        const pts = t.slice(); if (dist(pts[pts.length - 1], m.q) > 0.5) pts[pts.length - 1] = m.q;
        let at = 0; for (let k = 1; k < pts.length; k++) at += dist(pts[k - 1], pts[k]);

        let { wi, i, dir } = m, ahead = 0, junction = false, cur = m.q, turned = null;
        for (let guard = 0; ahead < AHEAD && guard < 3000; guard++) {
            const w = this.ways[wi], next = w.pts[i];
            if (!next) break;
            const step = dist(cur, next), heading = step > 0.5 ? dirOf(cur, next) : (pts.length > 1 ? dirOf(pts[pts.length - 2], pts[pts.length - 1]) : f.heading * Math.PI / 180);
            if (step > 0.5) { pts.push(next); ahead += step; cur = next; }
            const outs = this.exits(w.keys[i], wi, i, dir, heading);
            if (!outs.length) break;                                    // dead end
            if (hint && !turned) {
                // Google's distances are rounded, and measured to the middle of the junction
                const off = Math.abs(ahead - hint.dist), named = outs.filter((x) => !x.same && sameStreet(x.name, hint.name));
                let take = off < Math.max(80, hint.dist * 0.2) && named.length ? named.sort((a, b) => (hint.dir ? (Math.sign(a.signed) === hint.dir ? 0 : 9) - (Math.sign(b.signed) === hint.dir ? 0 : 9) : 0) + a.turn - b.turn)[0] : null;
                if (!take && hint.dir && !hint.round && off < Math.max(35, hint.dist * 0.12)) take = outs.filter((x) => x.signed * hint.dir > 0.35).sort((a, b) => b.turn - a.turn).find((x) => x.turn < 2.4) || null;
                if (take) {
                    turned = { len: at + ahead, dir: take.turn > 0.35 ? Math.sign(take.signed) : 0, name: take.name };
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
        return pts.length > 1 ? { pts, at, junction, turned } : null;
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
        return { name: g.name || g.ref || '', oneway: back || g.oneway === 'yes' || g.junction === 'roundabout' || g.highway === 'motorway', pts: back ? pts.reverse() : pts };
    });
}
module.exports = { Roads, query, fromOverpass };
