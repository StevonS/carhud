'use strict';
/* A pretend town and a pretend drive through it, with a GPS as bad as you like. The clock is pretend too, so ten minutes take a second.
 *   run(repo, { faults, seed, exit }) -> { calls: [{ at, say }], jumps, turns, worst, off, frames, seen }
 * Used by test_drive.js, and by hand to compare two versions: node test/drivesim.js OTHER_CHECKOUT */
const path = require('path'), os = require('os'), fs = require('fs');
const K = Math.PI / 180 * 6371000, LAT = 43.36, LON = -80.31, C = Math.cos(LAT * Math.PI / 180);
const ll = (p) => [LON + p[0] / K / C, LAT + p[1] / K];
const rnd = (seed) => { let s = seed || 1; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; };

/** a road from a start and heading: [length] straight, [radius, degrees] a bend (+ right) */
function trace(x, y, h, plan) {
    const out = [[x, y]];
    plan.forEach(([a, deg]) => { const len = deg ? Math.abs(deg) * Math.PI / 180 * a : a, n = Math.max(1, Math.round(len / 8)), d = len / n, dh = deg ? deg * Math.PI / 180 / n : 0; for (let i = 0; i < n; i++) { h += dh / 2; x += Math.sin(h) * d; y += Math.cos(h) * d; h += dh / 2; out.push([x, y]); } });
    out.h = h; return out;
}
/** a roundabout (anticlockwise, as here): its circle, starting and ending at the south point */
const circle = (c, r, n) => Array.from({ length: n + 1 }, (_, i) => (i === n ? 0 : i)).map((i) => [c[0] + Math.sin(i * 2 * Math.PI / n) * r, c[1] - Math.cos(i * 2 * Math.PI / n) * r]);

/** Main St north: bends, cross streets every 150 m, a parallel street 22 m to the east, then a roundabout with four arms, then a country road */
function town(exit) {
    const ways = [], add = (name, pts, more) => { ways.push(Object.assign({ name, pts: pts.map(ll) }, more)); return pts; };
    const main = trace(0, 0, 0, [[420], [70, 60], [160], [110, -60], [380]]), end = main[main.length - 1], C1 = [end[0], end[1] + 18];
    add('Main St', main);
    const pt = (d) => { let s = 0; for (let i = 1; i < main.length; i++) { s += Math.hypot(main[i][0] - main[i - 1][0], main[i][1] - main[i - 1][1]); if (s >= d) return i; } return main.length - 1; };
    [150, 300, 560, 820, 960].forEach((d, k) => { const i = pt(d), p = main[i], h = Math.atan2(main[i + 1][0] - main[i - 1][0], main[i + 1][1] - main[i - 1][1]) + Math.PI / 2; add('Cross ' + (k + 1), [-160, -80, 0, 80, 160].map((q) => [p[0] + Math.sin(h) * q, p[1] + Math.cos(h) * q])); });
    add('Service Rd', [[22, 20], [22, 200], [22, 395]]);
    const ring = circle(C1, 18, 24); ring[0] = ring[24] = end;
    add('', ring, { oneway: true, round: true });
    const arms = [6, 12, 18].map((i) => ring[i]);         // east (1st), north (2nd), west (3rd)
    const north = trace(arms[1][0], arms[1][1], 0, [[260], [38, 85], [300], [160, -50], [500]]), east = trace(arms[0][0], arms[0][1], Math.PI / 2, [[300], [60, -70], [400]]), west = trace(arms[2][0], arms[2][1], -Math.PI / 2, [[300], [60, 70], [400]]);
    add('Main St', north); add('East Rd', east); add('West Rd', west);
    const n = { 1: 6, 2: 12, 3: 18 }[exit || 2], way = main.concat(ring.slice(1, n + 1), { 1: east, 2: north, 3: west }[exit || 2].slice(1));
    return { ways, way, round: { at: length(main), end: length(main) + length(ring.slice(0, n + 1)) } };
}
const length = (p) => { let s = 0; for (let i = 1; i < p.length; i++) s += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return s; };

function run(repo, o) {
    const { Rally } = require(path.join(repo, 'server/rally')), { Phone } = require(path.join(repo, 'server/phone')), { Pacenotes: P } = require(path.join(repo, 'web/js/pacenotes.js'));
    const T = town(o.exit), line = P.line(T.way), truth = P.read(T.way, []).filter((n) => n.end < T.round.at - 20 || n.at > T.round.end + 25), r = rnd(o.seed), real = Date.now, F = o.faults || {}; let now = 1.8e12;
    const g = () => Math.sqrt(-2 * Math.log(r())) * Math.cos(2 * Math.PI * r());
    Date.now = () => now;
    try {
        const ph = new Phone({ on: () => false }), R = new Rally({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'sim-')), phone: ph }); ph.changed = () => {}; R.voiceless = true;
        const calls = [], out = { calls, jumps: 0, turns: 0, worst: 0, off: 0, frames: 0, seen: 0, truth, round: T.round, length: line.length };
        let s = 30, v = 0, road = null, last = null, base = Math.random, drift = [0, 0], queue = [], tickAt = now, fixAt = now, burst = 0;
        if (o.short) R.set.calls = 'short';
        R.on('road', (m) => { if (m.t === 'road') road = m.road && Object.assign({}, m.road, { line: P.line(m.road.pts) }); });
        R.on('call', (say) => calls.push({ at: Math.round(s), say: say.join(', ') }));
        const zero = R.roads;
        // where the picture puts the car: on its road, or among the streets
        R.on('frame', (f) => {
            if (v < 3) return; out.frames++;
            const [tx, ty, th] = line.pose(s); let x, y, h;
            if (road && f.at !== null) { const p = road.line.pose(f.at - road.from), q = zero.toXY(LON, LAT); x = p[0] - q[0]; y = p[1] - q[1]; h = p[2]; } else if (f.here && f.here.h !== null) { const m = K, z = R.zero; x = f.here.x + (z[0] - LON) * m * Math.cos(z[1] * Math.PI / 180); y = f.here.y + (z[1] - LAT) * m; h = f.here.h; } else { last = null; return; }
            out.seen++;
            const e = Math.hypot(x - tx, y - ty), t = Math.abs(P_wrap(h - th)); if (e > out.worst) { out.worst = e; out.worstAt = Math.round(s); } if (e > 25 || t > 0.8) out.off++;
            if (last) { const moved = Math.hypot(x - last.x, y - last.y), dt = (now - last.t) / 1000; if (moved > v * dt * 2 + 6) out.jumps++; if (Math.abs(P_wrap(h - last.h)) > 0.5) out.turns++; }
            last = { x, y, h, t: now };
        });
        R.setRoads(T.ways); R.lastTick = now; R.n = 0;
        while (s < line.length - 60) {
            now += 33; const dt = 0.033; let want = 50 / 3.6;
            P.read(T.way, []).forEach((n) => { if (n.end > s && n.at - s < 60) want = Math.min(want, Math.max(4.5, Math.sqrt(P.comfort(n) ** 2 / 12.96 + 4 * Math.max(0, n.at - s)))); });
            (o.stops || []).forEach((q) => { if (q > s && q - s < 40) want = Math.min(want, Math.sqrt(3 * Math.max(0, q - s - 1))); if (Math.abs(q - s) < 1.6 && !q.done) { o.held = (o.held || 0) + dt; want = 0; if (o.held > 12) { o.stops = o.stops.filter((z) => z !== q); o.held = 0; } } });
            v += Math.max(-4, Math.min(2.5, (want - v) * 2)) * dt; if (v < 0) v = 0; s += v * dt;
            if (now - fixAt >= 1000) {
                fixAt = now; const [x, y, h] = line.pose(s); drift = drift.map((d) => d * 0.9 + g() * (F.noise || 0) * 0.44);
                let ex = drift[0], ey = drift[1], eh = g() * (F.turn || 0) * 8 / Math.max(3, v);
                if (r() < (F.wild || 0)) { ex += g() * 45; ey += g() * 45; } if (r() < (F.spin || 0)) eh += (r() < 0.5 ? -1 : 1) * (50 + r() * 100);
                const p = ll([x + ex, y + ey]), late = 80 + r() * 120 + (r() < (F.late || 0) ? 800 + r() * 2000 : 0), at = now;
                if (r() < (F.lost || 0)) burst = 1 + Math.floor(r() * 4);
                if (burst > 0) burst--; else queue.push({ due: Math.max(now + late, queue.length ? queue[queue.length - 1].due : 0), f: { app: true, lat: p[1], lon: p[0], speed: Math.max(0, v + g() * 0.3), heading: v < 0.4 ? null : (h * 180 / Math.PI + eh + 720) % 360, accuracy: 4 + Math.abs(drift[0]) + (F.noise || 0), fixed: at - 7000, time: at - 7000 + Math.max(0, late - 150) } });      // the phone's clock is 7 s behind
            }
            while (queue.length && queue[0].due <= now) ph.fix(queue.shift().f);
            if (now - tickAt >= 33) { tickAt = now; R.setSignals('manual', { rpm: 1800, speed: Math.round(v * 3.6), gear: 0 }, true); R._tick(); }
            if (now > 1.8e12 + 900000) break;
        }
        return out;
    } finally { Date.now = real; }
}
const P_wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const GOOD = { noise: 1.5, turn: 1 }, BAD = { noise: 5, turn: 2, wild: 0.04, spin: 0.05, late: 0.2, lost: 0.05 };
const show = (o) => Math.round(o.seen / o.frames * 100) + '% shown, ' + o.jumps + ' jumps, ' + o.turns + ' sudden turns, wrong ' + (o.off / o.seen * 100).toFixed(1) + '% of the time, worst ' + Math.round(o.worst) + ' m, ' + o.calls.length + ' calls';
module.exports = { run, town, show, GOOD, BAD, ll };
if (require.main === module) {
    const repo = path.resolve(process.argv[2] || path.join(__dirname, '..'));
    [['good GPS', GOOD], ['bad GPS', BAD]].forEach(([n, f]) => { const S = [1, 2, 3, 4, 5, 6].map((seed) => run(repo, { faults: f, seed: seed * 101 })), sum = (k) => S.reduce((a, x) => a + x[k], 0); console.log(n + ', 6 drives: ' + show({ seen: sum('seen'), frames: sum('frames'), jumps: sum('jumps'), turns: sum('turns'), off: sum('off'), worst: Math.max(...S.map((x) => x.worst)), calls: { length: S.reduce((a, x) => a + x.calls.length, 0) } }));
        const a = S[0]; console.log('  the bends: ' + a.truth.map((q) => Math.round(q.at) + ' ' + (q.dir > 0 ? 'right ' : 'left ') + q.grade).join(' | ') + ' | roundabout ' + Math.round(a.round.at)); console.log('  first drive: ' + a.calls.map((c) => c.at + ': ' + c.say).join(' | ')); });
}
