'use strict';
/* node test/test_drive.js   whole pretend drives (drivesim.js): the car stays put on the map, and the co-driver calls what's there */
const assert = require('assert'), path = require('path'), fs = require('fs'), os = require('os');
const { run, town, GOOD, BAD, ll } = require('./drivesim.js'), { Roads, fromOverpass } = require('../server/roads'), { Pacenotes: P } = require('../web/js/pacenotes.js'), { Caller } = require('../web/js/caller.js'), { Track, Clock } = require('../server/phone/track');
const repo = path.join(__dirname, '..'); let n = 0; const ok = (what, f) => { f(); n++; console.log('ok  ' + what); };
const WORDS = ['', 'one', 'two', 'three', 'four', 'five', 'six'];
/** which bends got called, and what else was said */
function hear(x) {
    const got = x.truth.map(() => 0); let round = 0, other = [];
    x.calls.forEach((c) => {
        if (/roundabout/.test(c.say)) { round++; return; }
        const k = x.truth.findIndex((t) => t.at > c.at - 5 && t.at - c.at < 150), t = x.truth[k], m = c.say.split(', ').find((w) => /left|right/.test(w)) || '';
        if (t && m.endsWith(t.dir > 0 ? 'right' : 'left') && Math.abs(WORDS.indexOf(m.split(' ')[0]) - t.grade) <= 1) got[k]++; else other.push(c.at + ' ' + c.say);
    });
    return { got, round, other };
}
ok('a good GPS: no jumps, every bend once, the roundabout once', () => { for (let i = 1; i <= 8; i++) { const x = run(repo, { faults: GOOD, seed: i * 31 }), h = hear(x); assert.strictEqual(x.jumps + x.turns, 0); assert(x.worst < 10, x.worst); assert(h.got.every((g) => g === 1) && h.round === 1 && !h.other.length, JSON.stringify(h)); } });
ok('a bad one (late, lost, wrong, turned around): right 97% of the time, and the same calls', () => {
    let off = 0, seen = 0, jumps = 0, wrong = 0, missed = 0; for (let i = 1; i <= 16; i++) { const x = run(repo, { faults: BAD, seed: i * 77, stops: i % 2 ? [555, 1130] : null }), h = hear(x); off += x.off; seen += x.seen; jumps += x.jumps; wrong += h.other.length; missed += h.got.filter((g) => !g).length; assert.strictEqual(h.round, 1); }
    assert(off / seen < 0.03, off / seen); assert(jumps < 12, jumps); assert(wrong <= 1 && missed <= 1, wrong + ' ' + missed);
});
ok('off the roundabout another way than straight on: still one call, and it finds the road', () => { [1, 3].forEach((exit) => { for (let i = 1; i <= 6; i++) { const x = run(repo, { faults: GOOD, seed: i * 53, exit }), h = hear(x); assert(h.round === 1 && h.got.every((g) => g === 1) && !h.other.length, JSON.stringify(h)); assert(x.off / x.seen < 0.03 && x.worst < 35, x.worst); } }); });
ok('short calls: one for the roundabout too', () => { const h = hear(run(repo, { faults: GOOD, seed: 5, short: true })); assert(h.round === 1 && !h.other.length, JSON.stringify(h)); });

const T = town(), at = (y) => { const p = ll([0, y]); return { lon: p[0], lat: p[1], heading: 0, speed: 50 }; };
const M = T.way, near = (() => { const l = P.line(M), p = l.pose(T.round.at - 200), q = ll(p); return { lon: q[0], lat: q[1], heading: p[2] * 180 / Math.PI, speed: 50 }; })();
const notes = (r) => P.read(r.pts, r.rounds.map((x) => (x.silent ? x : Object.assign({ round: true }, x))).concat(r.turned && r.turned.dir && !r.turned.round ? [{ at: r.turned.len, dir: r.turned.dir }] : []));
const roads = (w) => { const r = new Roads(); r.setRoads(w); return r; };
ok('directions say which exit: by number, by name, by side', () => {
    [[{ dist: 200, dir: 0, name: '', round: true, exit: 3 }, 3, 'West Rd', -1], [{ dist: 190, dir: 0, name: 'East Road', round: true }, 1, 'East Rd', 1], [{ dist: 210, dir: 1, name: '', round: true }, 1, 'East Rd', 1]].forEach(([h, no, name, dir]) => {
        const a = roads(T.ways).fix(near, h), k = notes(a).filter((x) => x.junction); assert.strictEqual(k.length, 1); assert(k[0].round && k[0].exit === no && k[0].dir === dir, JSON.stringify(k[0])); assert.strictEqual(a.turned.name, name);
        assert.strictEqual(P.speech(k[0]), 'roundabout, ' + ['', 'first', 'second', 'third'][no] + ' exit'); assert.deepStrictEqual(P.label(k[0]).sub, ['', '1st', '2nd', '3rd'][no] + ' exit');
    });
});
ok('nobody says: "roundabout ahead", no exit made up', () => { const k = notes(roads(T.ways).fix(near)).filter((x) => x.at < 320); assert.strictEqual(k.length, 1); assert(k[0].round && k[0].exit === null); assert.strictEqual(P.speech(k[0]), 'roundabout ahead'); });
ok('a roundabout drawn in pieces, with its ways in and out apart, and one that isn\'t marked', () => {
    const ring = T.ways.find((w) => w.round), cut = (a, b) => ({ name: '', oneway: true, round: true, pts: ring.pts.slice(a, b + 1) });
    [[cut(0, 6), cut(6, 12), cut(12, 24)], [{ name: '', oneway: true, pts: ring.pts }]].forEach((parts) => { const k = notes(roads(T.ways.filter((w) => w !== ring).concat(parts)).fix(near, { dist: 200, dir: 0, name: '', round: true, exit: 2 })).filter((x) => x.at < 320); assert.strictEqual(k.length, 1, JSON.stringify(k)); assert.strictEqual(k[0].exit, 2); });
    // the northern arm as two one-way roads: only the way out counts as an exit
    const top = ring.pts[12], side = ring.pts[11], X = (p, x, y) => [p[0] + x * 1.7e-5, p[1] + y * 1.2e-5], w = T.ways.filter((q) => q.pts[0] !== top && !(q.pts[0][0] === top[0] && q.pts[0][1] === top[1]));
    const two = w.concat([{ name: 'Main St', oneway: true, pts: [top, X(top, 0, 20), X(top, 0, 300)] }, { name: 'Main St', oneway: true, pts: [X(top, -10, 300), X(top, -10, 20), ring.pts[13]] }]);
    const k = notes(roads(two).fix(near, { dist: 200, dir: 0, name: '', round: true, exit: 3 })).find((x) => x.round); assert.strictEqual(k.exit, 3); assert.strictEqual(k.name, 'West Rd'); void side;
});
ok('reads roundabouts from the map server', () => { const g = [{ lat: 1, lon: 2 }, { lat: 3, lon: 4 }], w = fromOverpass({ elements: [{ tags: { junction: 'roundabout' }, geometry: g }, { tags: { name: 'A' }, geometry: g }] }); assert(w[0].round && w[0].oneway && !w[1].round && !w[1].oneway); });
ok('a route of our own: one call with its exit, nothing for the circle', () => {
    const { Rally } = require('../server/rally'), { Phone } = require('../server/phone'), ph = new Phone({ on: () => false }); ph.changed = () => {};
    const r = new Rally({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'rally-')), phone: ph }), c = M.map(ll), L = P.line(M), loc = (s) => ll(L.pose(s));
    ph.setRoute({ dest: { name: 'x' }, coords: c, steps: [{ type: 'depart', location: c[0] }, { type: 'roundabout', modifier: 'straight', exit: 2, name: 'Main St', location: loc(T.round.at) }, { type: 'exit roundabout', modifier: 'right', name: 'Main St', location: loc(T.round.end) }, { type: 'arrive', location: c[c.length - 1] }] });
    const k = r.route.notes.filter((x) => x.at > T.round.at - 60 && x.at < T.round.end + 40); assert.strictEqual(k.length, 1, JSON.stringify(k)); assert(k[0].round && k[0].exit === 2);
    const caller = new Caller(), said = []; for (let s = T.round.at - 200; s < T.round.end + 60; s += 0.5) { const x = caller.update({ at: s, speed: 40, notes: r.route.notes, timing: 'normal' }, s / 11); if (x) said.push(x.join(', ')); } assert.deepStrictEqual(said.filter((x) => /roundabout/.test(x)), ['caution, roundabout, second exit']); assert(said.length <= 2, said.join(' | '));
});
ok('too fast for a roundabout: still one call', () => { const c = new Caller(), N = [{ at: 500, end: 550, x: 0, y: 0, dir: 0, junction: true, round: true, exit: null, grade: 0, radius: 14, mods: [], gap: null }], said = []; for (let s = 200; s < 560; s++) { const x = c.update({ at: s, speed: 100, notes: N, timing: 'late' }, s / 28); if (x) said.push(x); } assert.strictEqual(said.length, 1); });
ok('late positions count for when they were measured, whatever the phone\'s clock says', () => { const c = new Clock(); c.when(5000, 100000); c.when(6000, 101010); assert(Math.abs(c.when(7000, 104000) - 102000) < 30); assert.strictEqual(c.when(undefined, 7), 7); c.when(500000, 105000); assert(Math.abs(c.when(501000, 106000) - 106000) < 5, 'the phone\'s clock was set'); });
ok('one wrong position is left out, three that agree are believed', () => {
    const real = Date.now; let now = 1e12; Date.now = () => now; try {
        const t = new Track(), at = (x, y) => { const p = ll([x, y]); return { lat: p[1], lon: p[0], speed: 50, heading: 0, accuracy: 5 }; }; let y = 0; const go = (f) => { for (let i = 0; i < 30; i++) { now += 33; y += 13.9 * 0.033; t.step(13.9, now); } return t.fix(f(y), now); };
        for (let i = 0; i < 5; i++) go((q) => at(0, q)); assert(!go((q) => at(70, q)).ok); assert(go((q) => at(0, q)).ok); const spin = go((q) => Object.assign(at(0, q), { heading: 140 })); assert(spin.ok && (spin.heading < 5 || spin.heading > 355), spin.heading);
        assert(!go((q) => at(80, q)).ok); assert(!go((q) => at(80, q)).ok); assert(go((q) => at(80, q)).ok);
    } finally { Date.now = real; }
});
console.log(n + ' checks passed');
