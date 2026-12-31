'use strict';
/* node test/test_warnings.js   what the HUD warns about, and when (server/warnings.js) */
const assert = require('assert'), { Warnings } = require('../server/warnings'); let n = 0; const ok = (what, f) => { f(); n++; console.log('ok  ' + what); };
const LIM = { coolantMax: 112, oilMax: 135, boostMax: 1.2 }, V = { rpm: 1800, speed: 50, oil: 95, coolant: 90, boost: 0, iat: 30 };
/** run it for some seconds; f(t) gives what differs from a normal drive. Returns the last warning and all that were seen */
const drive = (w, from, sec, v, x) => { let last = null; const seen = []; for (let t = from; t < from + sec; t += 0.1) { last = w.tick(t, Object.assign({}, V, typeof v === 'function' ? v(t - from) : v), x, LIM); const k = last && last.level + ' ' + last.id; if (k !== seen[seen.length - 1]) seen.push(k); } return { last, seen }; };
ok('a normal warm drive: nothing', () => assert.deepStrictEqual(drive(new Warnings(), 0, 60).seen, [null]));
ok('cold oil: blue, yellow from 3,000, red from 3,500, and back', () => {
    const w = new Warnings(), r = drive(w, 0, 20, (t) => ({ oil: 42, rpm: t < 5 ? 1500 : t < 8 ? 3100 : t < 11 ? 3700 : 1500 }));
    assert.deepStrictEqual(r.seen, ['cold cold', 'watch coldsoon', 'act coldrevs', 'cold cold']); assert.strictEqual(r.last.limit, 3500);
    const red = drive(new Warnings(), 0, 1, { oil: 42, rpm: 3700 }).last; assert.strictEqual(red.title + ': ' + red.text, 'Oil cold, 42°: stay under 3,500 rpm');
});
ok('the same revs with warm oil: nothing', () => assert.deepStrictEqual(drive(new Warnings(), 0, 5, { rpm: 5500 }).seen, [null]));
ok('boost with cold oil', () => assert.strictEqual(drive(new Warnings(), 0, 2, { oil: 40, boost: 0.6, rpm: 2500 }).last.id, 'coldboost'));
ok('a car that only tells the coolant: cold until 5 minutes after the coolant is warm', () => {
    const w = new Warnings(); assert.strictEqual(drive(w, 0, 5, { oil: null, coolant: 30 }).last.title, 'Engine 30°'); assert.strictEqual(drive(w, 5, 200, { oil: undefined, coolant: 90, rpm: 3600 }).last.title, 'Oil still warming');
    assert.strictEqual(drive(w, 205, 110, { oil: null, coolant: 90, rpm: 3600 }).last, null); assert.strictEqual(drive(new Warnings(), 0, 5, { oil: null, coolant: 88, rpm: 4000 }).last, null, 'started warm');
});
ok('nothing known about temperatures: no guesses', () => assert.strictEqual(drive(new Warnings(), 0, 60, { oil: null, coolant: null, rpm: 5000 }).last, null));
ok('hot: yellow, then red, without flickering at the limit', () => {
    const w = new Warnings(), r = drive(w, 0, 60, (t) => ({ coolant: 100 + t / 60 * 16 })); assert.deepStrictEqual(r.seen, [null, 'watch coolantsoon', 'act coolant']);
    assert.deepStrictEqual(drive(w, 60, 20, (t) => ({ coolant: 111.5 + Math.sin(t * 5) })).seen, ['act coolant']); assert.strictEqual(drive(new Warnings(), 0, 2, { oil: 124 }).last.id, 'oilsoon');
});
ok('the worst one first', () => assert.strictEqual(drive(new Warnings(), 0, 2, { coolant: 115, oil: 40, rpm: 4000 }, { mil: 129 }).last.id, 'coolant'));
ok('check engine light: 15 seconds, and again after 10 minutes', () => { const w = new Warnings(); assert.deepStrictEqual(drive(w, 0, 599, {}, { mil: 129 }).seen, ['watch mil', null]); assert.deepStrictEqual(drive(w, 599, 30, {}, { mil: 129 }).seen, [null, 'watch mil', null]); });
ok('check engine light with cold oil at speed: the oil first, the light afterwards', () => { const w = new Warnings(); assert.strictEqual(drive(w, 0, 30, { oil: 40, rpm: 3700 }, { mil: 128 }).last.id, 'coldrevs'); assert.strictEqual(drive(w, 30, 5, { oil: 40 }, { mil: 128 }).last.id, 'mil'); });
ok('battery: only when it stays low', () => { const w = new Warnings(); assert.strictEqual(drive(w, 0, 20, {}, { volts: 12.1 }).last, null); assert.strictEqual(drive(w, 20, 15, {}, { volts: 12.1 }).last.id, 'volts'); });
ok('too much boost, lean on boost, boost at low revs', () => {
    assert.strictEqual(drive(new Warnings(), 0, 2, { boost: 1.3, rpm: 3500 }).last.id, 'overboost'); assert.strictEqual(drive(new Warnings(), 0, 0.4, { boost: 1.3, rpm: 3500 }).last, null, 'a spike');
    assert.strictEqual(drive(new Warnings(), 0, 4, { boost: 0.8, rpm: 3500 }, { lambda: 1.12 }).last.id, 'lean'); assert.strictEqual(drive(new Warnings(), 0, 4, { boost: 0.8, rpm: 3500 }, { lambda: 0.82 }).last, null); assert.strictEqual(drive(new Warnings(), 0, 4, { boost: 0, rpm: 3500 }, { lambda: 1.9 }).last, null, 'off the gas');
    assert.strictEqual(drive(new Warnings(), 0, 2, { boost: 0.8, rpm: 1700 }).last.id, 'lug');
});
ok('hot oil, then stopping: let it idle', () => { const w = new Warnings(); drive(w, 0, 30, { oil: 123 }); drive(w, 30, 60, { oil: 112 }); assert.strictEqual(drive(w, 90, 6, { oil: 110, speed: 0, rpm: 800 }).last.id, 'cooldown'); });
ok('a moment too many revs stays long enough to read', () => { const w = new Warnings(); drive(w, 0, 5, { oil: 42 }); w.tick(5, Object.assign({}, V, { oil: 42, rpm: 3600 }), {}, LIM); assert.strictEqual(w.tick(5.8, Object.assign({}, V, { oil: 42 }), {}, LIM).id, 'coldrevs'); assert.strictEqual(w.tick(7, Object.assign({}, V, { oil: 42 }), {}, LIM).id, 'cold'); });
ok('engine off: nothing, and a stop at a shop doesn\'t start over', () => { const w = new Warnings(); drive(w, 0, 20, {}, { mil: 128 }); assert.strictEqual(drive(w, 20, 200, { rpm: 0, coolant: 120 }).last, null); assert.strictEqual(drive(w, 220, 5, {}, { mil: 128 }).last, null); });
console.log(n + ' checks passed');
