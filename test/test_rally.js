'use strict';
/* node test/test_rally.js: pace notes, the road ahead without a route, the co-driver's calls, voices, saved routes */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Pacenotes: P } = require('../web/js/pacenotes.js');
const { Caller } = require('../web/js/caller.js');
const Stage = require('../web/js/stage.js');
const { Roads } = require('../server/roads');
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
ok('voices make sound', () => { voices.forEach((v) => { const s = new Voice().pcm(v.id, ['caution', 'three left']); let m = 0; for (let i = 0; i < s.data.length; i += 2) m = Math.max(m, Math.abs(s.data.readInt16LE(i))); assert(s.data.length > s.rate * 1.2 && m > 8000 && m <= 32767, v.id + ' ' + m); }); });
ok('saved routes: save, list, reverse, delete, no escapes', () => {
    const s = new Saved(fs.mkdtempSync(path.join(os.tmpdir(), 'routes-'))), r = s.save('Hill Climb!', { coords: town[1].pts, steps: [{ type: 'turn', modifier: 'sharp left', location: end }] });
    assert.strictEqual(s.list()[0].name, 'Hill Climb!'); const b = s.reversed(s.load(r.id));
    assert.deepStrictEqual(b.coords[0], end); assert.strictEqual(b.steps[0].modifier, 'sharp right'); assert(b.fixed);
    ['../x', 'a/b', ''].forEach((x) => assert.throws(() => s.load(x))); assert.throws(() => s.save('x', { coords: [[1, 2]] }));
    s.remove(r.id); assert.strictEqual(s.list().length, 0);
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
