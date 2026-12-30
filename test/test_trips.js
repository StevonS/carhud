#!/usr/bin/env node
'use strict';
/* node test/test_trips.js   the trip recorder, on a pretend clock */
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const { Trips } = require('../server/trips');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0; const ok = async (name, f) => { await f(); n++; console.log('ok  ' + name); };
const mk = () => fs.mkdtempSync(path.join(os.tmpdir(), 'trips-'));
/** a car: seconds, speed(t) km/h, gps or not, cable or not */
function rig(dir, o) { const c = { up: 100, date: 1.75e12, log: [] }; const T = new Trips(dir, Object.assign({ up: () => c.up, date: () => c.date + (c.up - 100) * 1000, boot: 'b1', synced: () => false, log: (l, t) => c.log.push(t) }, o)); c.T = T;
    c.lat = 43.36;
    c.drive = (secs, speed, p) => { p = Object.assign({ gps: true, car: true, rpm: 2000 }, p); for (let i = 0; i < secs * 10; i++) { c.up += 0.1; const v = typeof speed === 'function' ? speed(i / 10) : speed; c.lat += v / 3.6 * 0.1 / 111195; T.tick({ live: p.car, obd: p.car ? { rpm: p.rpm, speed: Math.round(v), coolant: 90, maf: 10 } : {}, hud: p.car ? { boost: v / 100, burn: 6, gLong: 0.1, gear: 1 } : {}, gps: p.gps ? { lat: c.lat, lon: -80.31, speed: v, alt: 300 + (c.lat - 43.36) * 5000, heading: 0, accuracy: 4 } : null, gLong: 0, gLat: 0.2 }); } };
    return c; }
(async () => {
    await ok('a drive: starts with the engine, ends two minutes after it stops, adds up', async () => {
        const d = mk(), c = rig(d); await c.T.ready; c.drive(5, 0); assert(c.T.now); c.drive(600, 60); c.drive(10, 0); c.drive(125, 0, { rpm: 0 }); assert(!c.T.now); for (let i = 0; i < 100 && !(c.T.list().trips.length && fs.readdirSync(d).every((f) => /\.json(l\.gz)?$/.test(f))); i++) await wait(50);
        const l = c.T.list(); assert.strictEqual(l.trips.length, 1); const s = l.trips[0]; assert(Math.abs(s.dist - 10000) < 30, s.dist); assert(Math.abs(s.duration - 615) < 4, s.duration); assert(Math.abs(s.moving - 600) < 4);
        assert(Math.abs(s.fuel - 6 * 740 / 3600) < 0.25, s.fuel); assert(s.fuelEst); assert.strictEqual(s.stops, 1); assert(Math.abs(s.climb - 450) < 15, s.climb); assert(s.preview.length > 20);
        assert.deepStrictEqual(fs.readdirSync(d).filter((f) => !/\.json(l\.gz)?$/.test(f)), []);
        const g = await c.T.get(s.id, 100); assert.strictEqual(g.t.length, 100); assert.strictEqual(g.cols.speed[50], 60); assert(g.t[99] < 620); assert(g.bands[6] > 590); assert(g.track.length > 500); assert(!g.cols.lat);
        assert((await c.T.csv(s.id)).split('\n').length > 700); assert(/<trkpt lat="43\.3/.test(await c.T.gpx(s.id)));
        c.T.rename(s.id, 'Hill'); assert.strictEqual(rig(d).T.list().trips[0].name, 'Hill'); c.T.remove(s.id); assert.deepStrictEqual(fs.readdirSync(d), []); assert.throws(() => c.T.remove('../x')); });
    await ok('power cut: the trip is there after the next start, to the last few seconds', async () => {
        const d = mk(), c = rig(d); await c.T.ready; c.drive(200, 50); await wait(80);
        const f = fs.readdirSync(d)[0]; fs.appendFileSync(path.join(d, f), '[201.1,50,2.7'); const e = rig(d, { boot: 'b2', up: () => 20 }); await e.T.ready;
        const s = e.T.list().trips[0]; assert(s.duration > 190 && s.duration <= 201, s.duration); assert(s.dist > 2600); assert(!e.T.now); });
    await ok('the line dropped: the phone fills the gap later, in this trip and in one from days ago', async () => {
        const d = mk(), c = rig(d); await c.T.ready; c.T.clock(1.75e12 + 5000); const wall = () => c.T.wall();
        const lost = (secs, speed) => { const f = []; for (let i = 0; i < secs; i++) { f.push([Math.round(wall() + 500), c.lat, -80.3, 5, speed, 90, 300]); c.drive(1, speed, { gps: false }); } return f; };
        c.drive(100, 60); const one = lost(200, 60); c.drive(100, 60); await c.T.end(); const s = c.T.list().trips[0], g0 = await c.T.get(s.id), rev = c.T.revision(); assert.strictEqual(s.fixes, 0);
        c.up += 4000; c.drive(100, 40); const two = lost(60, 40); c.drive(30, 40);
        const r = await c.T.fill(one.concat(two, [[1.6e12, 1, 1], 'x', [wall() + 9e8, 43, -80, 1, 1, 1, 1]])); assert.strictEqual(r.used, 260); assert(r.filled >= 255, r.filled);
        const l = c.T.list().trips[0]; assert(l.fixes >= 195 && l.fixes <= 200, l.fixes); assert.notStrictEqual(c.T.revision(), rev); assert.strictEqual(l.dist, s.dist); assert.strictEqual(l.start, s.start); assert(l.grades);
        const g = await c.T.get(s.id); assert(g.track.length > g0.track.length + 150); assert(/300/.test((await c.T.csv(s.id)).split('\n')[250]));
        assert.strictEqual((await c.T.fill(one)).filled, 0);                                       // sent twice
        await c.T.end(); assert(c.T.list().trips[0].fixes >= 55); const e = rig(d, { boot: 'b9' }); await e.T.ready; assert.strictEqual(e.T.list().trips.length, 2); assert((await e.T.get(s.id)).track.length === g.track.length); assert(!fs.readdirSync(d).some((f) => /part/.test(f))); });
    await ok('an update in the middle: the same trip carries on', async () => {
        const d = mk(), c = rig(d); await c.T.ready; c.drive(100, 50); await wait(50); c.T.stop(); const e = rig(d); e.up = c.up + 20; await e.T.ready; assert(e.T.now); e.lat = c.lat; e.drive(100, 50); await e.T.end();
        const l = e.T.list().trips; assert.strictEqual(l.length, 1); assert(Math.abs(l[0].dist - 2778) < 50, l[0].dist); assert(Math.abs(l[0].duration - 220) < 3); });
    await ok('the date: unknown until the phone says it, then right for this trip and earlier ones', async () => {
        const c = rig(mk()); await c.T.ready; c.drive(60, 60); await c.T.end(); assert(!c.T.list().trips[0].clock); c.drive(20, 60); const real = 1.7983e12; c.T.clock(real);
        const s = c.T.list(); assert(s.trips[0].clock && s.now.clock); assert(Math.abs(s.now.start - (real - 20000)) < 1500); assert(Math.abs(s.trips[0].start - (real - 80000)) < 2500); c.T.clock('x'); c.T.clock(5);
        c.drive(30, 60); const f = await c.T.end(); assert(Math.abs(f.start - (real - 20000)) < 1500); });
    await ok('without the cable: from the phone\'s GPS, across a gap; without the phone: from the car', async () => {
        const c = rig(mk()); await c.T.ready; c.drive(100, 72, { car: false }); c.lat += 600 / 111195; for (let i = 0; i < 300; i++) { c.up += 0.1; c.T.tick({ live: false, obd: {}, hud: {}, gps: null }); } c.drive(50, 72, { car: false }); const s = await c.T.end(); assert(Math.abs(s.dist - 3500) < 150, s.dist); assert.strictEqual(s.fuel, null);
        c.drive(100, 72, { gps: false }); const q = await c.T.end(); assert(Math.abs(q.dist - 2000) < 40); assert.strictEqual(q.preview.length, 0); await assert.rejects(c.T.gpx(q.id), /no GPS/); });
    await ok('moving it in the driveway isn\'t a trip; 0 to 100 is timed', async () => {
        const c = rig(mk()); await c.T.ready; c.drive(20, 10); await c.T.end(); assert.strictEqual(c.T.list().trips.length, 0);
        c.drive(4, 0); c.drive(12, (t) => t * 10); c.drive(30, 110); const s = await c.T.end(); assert(Math.abs(s.runs[100] - 10) < 0.4, JSON.stringify(s.runs)); assert(Math.abs(s.runs[50] - 5) < 0.4);
        c.drive(4, 0); c.drive(30, 90); assert.deepStrictEqual((await c.T.end()).runs, {}); });
    await ok('grades: in the report during the drive, on the HUD when parked, kept with the trip, made for older ones', async () => {
        const d = mk(), c = rig(d); await c.T.ready; assert.strictEqual(c.T.report(), null); c.drive(300, (t) => 50 + 10 * Math.sin(t / 15)); let r = c.T.report(); assert(r.driving && !r.final && r.grade); assert.strictEqual(c.T.parked(), null);
        c.drive(10, 0); assert.strictEqual(c.T.parked(), null, 'a red light is not parking'); c.drive(5, 0, { rpm: 0 }); r = c.T.parked(); assert(r.final && r.items.length >= 3); const id = r.id; await c.T.end(); assert.strictEqual(c.T.report().id, id); assert(c.T.list().trips[0].grades.mark > 50); assert((await c.T.get(id)).grades.items.length === 6);
        { const x = rig(mk()); await x.T.ready; x.drive(200, 60); for (let i = 0; i < 100; i++) { x.up += 0.1; x.T.tick({ live: false, obd: {}, hud: {}, gps: null }); } assert.strictEqual(x.T.parked(), null, 'a loose cable is not parking'); assert(!x.T.report().final); }
        const j = path.join(d, id + '.json'), s = JSON.parse(fs.readFileSync(j)); delete s.grades; delete s.m; fs.writeFileSync(j, JSON.stringify(s)); const e = rig(d); await e.T.ready; await wait(80); assert(e.T.list().trips[0].grades.mark > 50); assert(JSON.parse(fs.readFileSync(j)).grades);
        e.T.baseline(); assert.strictEqual(rig(d).T.since, e.T.since); assert.strictEqual(rig(d).T.list().trips.length, 1); });
    console.log(n + ' checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
