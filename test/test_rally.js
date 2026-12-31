'use strict';
/* node test/test_rally.js: pace notes, the road ahead without a route, the co-driver's calls, voices, saved routes */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Pacenotes: P } = require('../web/js/pacenotes.js');
const { Caller } = require('../web/js/caller.js');
const Stage = require('../web/js/stage.js');
const { Roads, fromOverpass } = require('../server/roads');
const { Voice } = require('../server/voice');
const { Saved } = require('../server/saved');
const { Atlas } = require('../server/atlas');
let n = 0; const ok = (name, f) => { f(); n++; console.log('ok  ' + name); };
const tag = (x) => (x.junction ? 'j' : x.hairpin ? 'hp' : x.grade) + (x.dir > 0 ? 'R' : x.dir < 0 ? 'L' : '');

ok('every bend of the demo road is graded right', () => {
    const st = Stage.build();
    assert.deepStrictEqual(P.read(st.pts, st.junctions).map(tag), st.truth.map((t) => (/^\d|^hp|^j/.test(t.t) ? t.t : '')));
});
const voices = Voice.list(), clips = voices.map((v) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'sounds', 'voices', v.id + '.json'))).clips);
const all = (say, why) => say.forEach((p) => clips.forEach((c, i) => assert(c[p], why + ': "' + p + '" is not recorded for ' + voices[i].id)));
ok('every possible note is recorded in every voice', () => {
    assert(voices.length >= 4);
    for (const dir of [-1, 1]) for (const mods of [[], ['long'], ['tightens'], ['opens']]) {
        for (let g = 1; g <= 6; g++) { const s = P.speech({ dir, grade: g, mods }); all([s, 'into ' + s], 'grade'); }
        const h = P.speech({ dir, grade: 1, hairpin: true, mods }); all([h, 'into ' + h], 'hairpin');
        all([P.speech({ dir, junction: true, mods: [] })], 'junction');
    }
    all([P.speech({ dir: 0, junction: true, mods: [] }), 'caution', 'double caution', 'triple caution', 'then flat'], 'extra');
});
const drive = (hot) => {
    const d = new Stage.Drive(), c = new Caller(), out = []; d.hot = hot; let t = 0;
    while (!d.laps && t < 400) { d.step(0.05); t += 0.05; const s = c.update({ at: d.at, speed: d.v * 3.6, notes: d.notes, timing: 'normal' }, t); if (s) out.push([Math.round(d.at), s]); }
    return { out, d };
};
ok('a normal drive: each bend called once, before it, no triple caution', () => {
    const { out, d } = drive(false), said = out.flatMap((x) => x[1]); all(said, 'drive');
    const bends = said.filter((s) => /left|right/.test(s)); assert.strictEqual(bends.length, d.notes.length, bends.join(' / '));
    assert(!said.includes('triple caution'));
});
ok('arriving too fast: triple caution', () => { const s = drive(true).out.flatMap((x) => x[1]); all(s, 'hot'); assert(s.includes('triple caution')); });

ok('short calls: one bend each, every bend, closer than a full call, no distances', () => {
    const run = (short) => { const d = new Stage.Drive(), c = new Caller(), out = []; let t = 0; while (!d.laps && t < 400) { d.step(0.05); t += 0.05; const n = d.notes.find((x) => x.at > d.at), s = c.update({ at: d.at, speed: d.v * 3.6, notes: d.notes, timing: 'normal', short }, t); if (s) out.push({ s, sec: (n.at - d.at) / d.v }); } return { out, d }; };
    const { out, d } = run(true), full = run(false).out; all(out.flatMap((x) => x.s), 'short');
    assert.strictEqual(out.length, d.notes.length); assert(out.length > full.length);
    out.forEach((x) => { assert(x.s.length <= 2 && !/into|flat|^\d/.test(x.s.join('|')), x.s.join()); assert.strictEqual(x.s.filter((y) => /left|right/.test(y)).length, 1); assert(x.s[0] !== 'triple caution'); });
    const mean = (l) => l.reduce((q, x) => q + x.sec, 0) / l.length; assert(mean(out) < mean(full) - 1, mean(out) + ' ' + mean(full));
});
ok('short calls: a hairpin at speed still comes in time to slow down', () => {
    const at = (radius, kmh, short) => { const n = { at: 1000, x: 0, y: 0, dir: 1, grade: radius < 20 ? 1 : 6, radius, hairpin: radius < 20, mods: [], gap: null }, c = new Caller(); for (let a = 0; a < 1000; a++) if (c.update({ at: a, speed: kmh, notes: [n], timing: 'normal', short }, a / 20)) return 1000 - a; return 0; };
    assert(at(300, 80, true) < 95 && at(300, 80, false) > 140); assert(at(300, 50, true) < 60);      // easy bend: about 4 seconds
    [50, 80, 100].forEach((v) => { const m = at(12, v, true), vc = Math.sqrt(0.3 * 9.81 * 12), w = v / 3.6; assert(m <= at(12, v, false)); if (v <= 80) assert((w * w - vc * vc) / (2 * (m - 1.5 * w)) < 3, v + ': ' + m); });
});

/* a small town: Main St runs north, bends right; Side St leaves it; it ends at a T with Cross Rd */
const k = 111195, lat0 = 43.36, lon0 = -80.31, ll = (x, y) => [lon0 + x / (k * Math.cos(lat0 * Math.PI / 180)), lat0 + y / k];
const bend = []; for (let a = 0; a <= 60; a += 6) bend.push(ll(60 - 60 * Math.cos(a * Math.PI / 180), 400 + 60 * Math.sin(a * Math.PI / 180)));
const ex = 60 - 60 * Math.cos(Math.PI / 3), ey = 400 + 60 * Math.sin(Math.PI / 3), h = Math.PI / 3, end = ll(ex + 300 * Math.sin(h), ey + 300 * Math.cos(h));
const cross = (d) => ll(ex + 300 * Math.sin(h) + d * Math.cos(h), ey + 300 * Math.cos(h) - d * Math.sin(h));
const town = [{ name: 'Main St', pts: [ll(0, 0), ll(0, 200)] }, { name: 'Main St', pts: [ll(0, 200), ...bend, end] }, { name: 'Side St', pts: [ll(0, 200), ll(-200, 200)] }, { name: 'Cross Rd', pts: [cross(-200), end, cross(200)] }];
ok('no route: follows Main St past Side St, reads the bend, stops at the T', () => {
    const r = new Roads(); r.setRoads(town); const p = ll(3, 50);
    const a = r.fix({ lon: p[0], lat: p[1], heading: 2, speed: 50 }); assert(a && a.junction);
    const line = P.line(a.pts), notes = P.read(a.pts, [{ at: line.length - 4, dir: 0 }]);
    assert.deepStrictEqual(notes.map(tag), ['3R', 'j']); assert(Math.abs(line.length - a.at - 713) < 8, String(line.length));
});
ok('no route: the other way round, and lost off the road', () => {
    const r = new Roads(); r.setRoads(town);
    let p = ll(ex + 250 * Math.sin(h), ey + 250 * Math.cos(h)); const a = r.fix({ lon: p[0], lat: p[1], heading: 240, speed: 50 });
    assert.strictEqual(tag(P.read(a.pts, [])[0]), '3L');
    p = ll(900, 100); assert.strictEqual(r.fix({ lon: p[0], lat: p[1], heading: 0, speed: 50 }), null);
});
ok('no route: not the wrong way up a one-way', () => {
    const r = new Roads(); r.setRoads([{ name: 'A', oneway: true, pts: [ll(0, 0), ll(0, 300)] }]); const p = ll(0, 150);
    assert(r.fix({ lon: p[0], lat: p[1], heading: 0 })); assert.strictEqual(r.fix({ lon: p[0], lat: p[1], heading: 180 }), null);
});
const { GoogleMaps, parse } = require('../server/gmaps');
ok('Google Maps: reads the different ways it words a turn', () => {
    const p = (n) => { const r = parse(n); return [r.dist, r.step && r.step.type + ' ' + r.step.modifier, r.name, r.left, r.eta]; };
    assert.deepStrictEqual(p({ title: '300 m · Turn right onto King St W', sub: '12 min · 5.3 km · 18:34 ETA' }), [300, 'turn right', 'King St W', 5300, '18:34']);
    assert.deepStrictEqual(p({ title: '1.2 km', text: 'Castlemore Ave', sub: '6:34 PM ETA' }), [1200, null, 'Castlemore Ave', null, '6:34 PM']);
    assert.deepStrictEqual(p({ title: 'Turn left onto Main Street', views: ['450\u00a0m', '8 min', '3,4 km', 'Exit navigation'] }), [450, 'turn left', 'Main Street', 3400, '']);
    assert.deepStrictEqual(p({ title: 'In 80 m, at the roundabout, take the 2nd exit onto Franklin Blvd' }), [80, 'roundabout ', 'the roundabout, take the 2nd exit onto Franklin Blvd'].slice(0, 2).concat(['Franklin Blvd', null, '']));
    assert.deepStrictEqual(p({ title: '0.3 mi · Keep left', text: 'Then turn right onto Side Rd' }), [483, 'fork slight left', '', null, '']);
    assert.deepStrictEqual(p({ title: 'Turn left onto Main Street', views: ['8 min', '3.4 km'] }), [null, 'turn left', 'Main Street', 3400, '']);
    assert.deepStrictEqual(p({ title: 'Rerouting...', text: '' }), [null, null, '', null, '']);
    assert.deepStrictEqual(p({ title: 'Head north on Hwy 8', sub: 'Arrive at 9:05 a.m.' }), [null, 'continue straight', 'Hwy 8', null, '9:05 a.m.']);
});
ok('Google Maps: counts down between updates and forgets when it stops', () => {
    const g = new GoogleMaps(), n = { title: '300 m · Turn right onto King St' };
    assert(g.update(n, 1000)); g.drive(120); assert(!g.update(n, 16000)); assert.strictEqual(g.turn().dist, 180); assert(g.active(50000)); assert(!g.active(62000)); assert.strictEqual(g.turn(), null);
});
ok('Google Maps: takes the turn it announced, by name or by side, and drives past the others', () => {
    const p = ll(0, 20), at = { lon: p[0], lat: p[1], heading: 0, speed: 50 }, ways = (h) => { const r = new Roads(); r.setRoads(town); return r.fix(at, h); };
    const side = ways({ dist: 180, dir: 0, name: 'Side Street' }); assert(side.turned && side.turned.dir === -1 && !side.junction);
    assert.deepStrictEqual(P.read(side.pts, [{ at: side.turned.len, dir: -1 }]).map(tag), ['jL']);
    assert.strictEqual(ways({ dist: 170, dir: -1, name: '' }).turned.name, 'Side St');
    const t = ways({ dist: 740, dir: 1, name: 'Cross Road' }); assert(t.turned && t.turned.dir === 1 && t.turned.name === 'Cross Rd');
    const e = ll(ex + 300 * Math.sin(h) + 200 * Math.cos(h), ey + 300 * Math.cos(h) - 200 * Math.sin(h)), r = new Roads(); r.setRoads(town); const q = r.toXY(e[0], e[1]), z = t.pts[t.pts.length - 1];
    assert(Math.hypot(q[0] - z[0], q[1] - z[1]) < 1, 'ends at the right-hand end of Cross Rd');
    assert(ways(null).junction && !ways(null).turned);
});
ok('reads the map server\'s answer, reversed one-ways included', () => {
    const g = [{ lat: 1, lon: 2 }, { lat: 3, lon: 4 }], w = fromOverpass({ elements: [{ tags: { ref: '8', highway: 'motorway' }, geometry: g }, { tags: { name: 'A', oneway: '-1' }, geometry: g }, { tags: {} }] });
    assert.deepStrictEqual(w, [{ name: '8', round: false, oneway: true, pts: [[2, 1], [4, 3]] }, { name: 'A', round: false, oneway: true, pts: [[4, 3], [2, 1]] }]);
});
ok('voices make sound', () => { voices.forEach((v) => { const s = new Voice().pcm(v.id, ['caution', 'three left']); let m = 0; for (let i = 0; i < s.data.length; i += 2) m = Math.max(m, Math.abs(s.data.readInt16LE(i))); assert(s.data.length > s.rate * 1.2 && m > 8000 && m <= 32767, v.id + ' ' + m); }); });
ok('saved routes: save, list, reverse, delete, no escapes', () => {
    const s = new Saved(fs.mkdtempSync(path.join(os.tmpdir(), 'routes-'))), r = s.save('Hill Climb!', { coords: town[1].pts, steps: [{ type: 'turn', modifier: 'sharp left', location: end }] });
    assert.strictEqual(s.list()[0].name, 'Hill Climb!'); const b = s.reversed(s.load(r.id));
    assert.deepStrictEqual(b.coords[0], end); assert.strictEqual(b.steps[0].modifier, 'sharp right'); assert(b.fixed);
    ['../x', 'a/b', ''].forEach((x) => assert.throws(() => s.load(x))); assert.throws(() => s.save('x', { coords: [[1, 2]] }));
    s.remove(r.id); assert.strictEqual(s.list().length, 0);
});
ok('Google Maps or our own route: the one started last shows', () => {
    const { Rally } = require('../server/rally'), g = Rally.prototype.google, gm = new GoogleMaps(), T = Date.now();
    const r = { gmaps: gm, phone: { nav: { route: null } }, routeAt: 0 };
    assert(!g.call(r)); gm.update({ title: '300 m', text: 'Turn right onto King St' }, T - 5000); assert(g.call(r));
    r.phone.nav.route = {}; r.routeAt = T - 9000; assert(g.call(r));                     // a leftover route
    r.routeAt = T - 1000; gm.update({ title: '250 m', text: 'Turn right onto King St' }, T); assert(!g.call(r));   // ours, started during Google's
});
ok('Google Maps: a turn survives a gap in the connection, until the car has driven there', () => {
    const T = Date.now(), mk = () => { const g = new GoogleMaps(); g.update({ title: '900 m', text: 'Turn right onto King St' }, T); return g; };
    let g = mk(); g.drive(100, true); assert(g.active(T + 120000)); assert(g.old(T + 120000)); assert.strictEqual(Math.round(g.turn().dist), 800);
    g.drive(900, true); assert(!g.active(T + 121000));                                  // driven past it
    g = mk(); g.drive(1, true); assert(!g.active(T + 301000));                           // too long ago
    g = mk(); g.drive(1, false); assert(!g.old(T + 15000)); assert(g.active(T + 44000)); assert(!g.active(T + 46000));      // no car speed: can't know
});
ok('the map without a route: position and streets while parked, driving and after a restart', () => {
    const fs = require('fs'), os = require('os'), path = require('path'), { Rally } = require('../server/rally'), { EventEmitter } = require('events');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rally-')), phone = () => Object.assign(new EventEmitter(), { nav: {}, gpsFresh: () => true });
    const r = new Rally({ dataDir: dir, phone: phone() }), sent = []; r.on('road', (m) => sent.push(m)); r.mode = 'gps';
    assert.strictEqual(r._streets(Date.now(), 0), null);                                       // never had a position
    const fix = (lat, lon, heading, speed) => r._gps({ lat, lon, heading, speed });
    fix(43.36, -80.31, null, 0); let h = r._streets(Date.now(), 0); assert(h.fresh && h.h === null); assert.deepStrictEqual(sent.pop().streets, []);          // parked, no map yet
    const roads = []; for (let i = -6; i <= 6; i++) { roads.push({ name: 'Row ' + i, pts: [[-80.33, 43.36 + i * 0.001], [-80.29, 43.36 + i * 0.001]] }); }
    r.setRoads(roads); r._streets(Date.now(), 0); const a = sent.pop(); assert(a.t === 'around' && a.streets.length === 13);
    assert(Math.abs(a.streets[0][0][1]) < 2, 'the closest street runs through the car');
    fix(43.36, -80.31, 90, 50); h = r._streets(Date.now(), 50); assert(Math.abs(h.h - Math.PI / 2) < 0.01); assert.strictEqual(r.free.street, 'Row 0');
    sent.length = 0; fix(43.36, -80.306, 90, 50); h = r._streets(Date.now(), 50); assert(Math.abs(h.x - 323) < 5, h.x); assert.strictEqual(sent.filter((m) => m.t === 'around').length, 1);
    const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'rally-'));
    fs.writeFileSync(path.join(dir2, 'position.json'), JSON.stringify({ lat: 43.36, lon: -80.306, heading: 90 })); fs.writeFileSync(path.join(dir2, 'streets.json'), JSON.stringify({ from: [-80.31, 43.36], roads }));
    const q = new Rally({ dataDir: dir2, phone: phone() }), s2 = []; q.on('road', (m) => s2.push(m)); h = q._streets(Date.now(), 0); assert(!h.fresh && h.h > 1.5); assert.strictEqual(s2[0].streets.length, 13); assert.deepStrictEqual(q.roadsFrom, [-80.31, 43.36]);
});
ok('nothing measures the speed: a dash and no distance, never the last number', () => {
    const fs = require('fs'), os = require('os'), path = require('path'), { Rally } = require('../server/rally'), { EventEmitter } = require('events');
    let fresh = true; const ph = Object.assign(new EventEmitter(), { nav: {}, gps: { speed: 50 }, gpsFresh: () => fresh }), r = new Rally({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'rally-')), phone: ph });
    let f; r.on('frame', (m) => { f = m; }); const go = () => { r.n = 1; r.lastTick = Date.now() - 100; r._tick(); return f.speed; };
    r.setSignals('manual', { rpm: 0, speed: null, gear: 0 }); assert.strictEqual(go(), 50);          // the OBD cable came loose, the phone still knows
    fresh = false; const d = r.trip.driven; assert.strictEqual(go(), null); assert.strictEqual(r.trip.driven, d);
    r.setSignals('manual', { rpm: 800, speed: 0, gear: 0 }, true); assert.strictEqual(go(), 0);      // standing still, and the car says so
});
ok('a route set while parked off the map: starts where the car is', () => {
    const fs = require('fs'), os = require('os'), path = require('path'), { Rally } = require('../server/rally'), { Phone } = require('../server/phone');
    const ph = new Phone({ on: () => false }), r = new Rally({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'rally-')), phone: ph }); ph.changed = () => {};
    let f; r.on('frame', (m) => { f = m; }); const tick = () => { r.n = 1; r.lastTick = Date.now() - 30; r._tick(); };
    r.setRoads([{ name: 'Far Rd', pts: [[-80.32, 43.363], [-80.30, 43.363]] }]);        // streets are there, but none where the car is parked
    r.setSignals('manual', { rpm: 0, speed: 0, gear: 0 }); ph.fix({ lat: 43.36, lon: -80.31, speed: 0, heading: null, accuracy: 5 }); tick();
    const coords = Array.from({ length: 200 }, (_, i) => [-80.31 + Math.sin(i / 9) * 0.0009, 43.358 + i * 0.0002]);
    ph.setRoute({ dest: { name: 'Lake' }, coords, steps: [{ type: 'arrive', location: coords[199], text: 'x' }] });
    tick(); assert(f.at > 150 && f.at < 400, f.at);       // before the next position came
    ph.fix({ lat: 43.36, lon: -80.31, speed: 0, heading: null, accuracy: 5 }); const was = f.at; tick(); assert(Math.abs(f.at - was) < 3);
    const s = JSON.stringify(ph.state()); assert(s.length < 1500, 'the route goes out with every position: ' + s.length);
    ph.clearRoute(); tick(); assert.strictEqual(f.at, null);
});
ok('parked, the trip\'s grades on screen: choosing a page shows the page', () => {
    const fs = require('fs'), os = require('os'), path = require('path'), { Rally } = require('../server/rally'), { Phone } = require('../server/phone');
    const r = new Rally({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'rally-')), phone: new Phone({ on: () => false }) }); r.report = { grade: 'A' };
    assert(r.frame(null).report); r.setSetting('page', 'map'); assert(!r.frame(null).report && r.reportShut); assert.strictEqual(r.frame(null).page, 'map');
});
ok('Atlas: refuses while moving, hands the adapter over and back', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-')); let log = [];
    const cfg = { ATLAS_DIR: dir, ATLAS_CMD: '', ATLAS_LOW_MEMORY: '1', on: (x) => x !== 'none' }, obd = { stop: () => log.push('stop'), start: () => log.push('start') };
    const a = new Atlas(cfg, obd); assert.throws(() => a.start(0), /not in/);
    fs.mkdirSync(dir + '/Atlas'); fs.writeFileSync(dir + '/Atlas/Atlas', '#!/bin/sh\nexit 0\n');
    assert.throws(() => a.start(30), /stop the car/); assert.deepStrictEqual(log, []);
    a.start(0); assert(a.state().running); assert.deepStrictEqual(log, ['stop']);
    setTimeout(() => { assert(!a.state().running); assert.deepStrictEqual(log, ['stop', 'start']); console.log('ok  Atlas: adapter came back\n' + (n + 1) + ' checks passed'); }, 6800);
});
