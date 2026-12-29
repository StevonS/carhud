'use strict';
/** node test/test_live.js   the Live page's readings and tips */
const assert = require('assert'), { Live } = require('../server/live'), lim = { coolantMax: 112, oilMax: 135, redline: 6000 };
const base = { rpm: 2000, oil: 95, coolant: 90, iat: 25, ambient: 15, ecuVolts: 14.1, ltft: 1, stft: 1, fuelLevel: 60, mil: 0, load: 30 };
let n = 0; const ok = (w, f) => { f(); n++; console.log('ok  ' + w); };
const run = (secs, o, h, speed, L) => { L = L || new Live(); const t0 = L.t || 0; for (let i = 1; i <= secs; i++) L.tick(t0 + i, true, Object.assign({}, base, o), Object.assign({ boost: 0, burn: 6 }, h), speed === undefined ? 60 : speed); return L; }, tips = (L) => L.now('live', lim).tips.map((t) => t.title), item = (L, id) => L.now('live', lim).items.find((i) => i.id === id);
ok('all normal: says so, and nothing is marked', () => { const r = run(5).now('live', lim); assert.deepStrictEqual(r.tips.map((t) => t.title), ['Everything looks normal']); assert(r.items.length === 9 && r.items.every((i) => i.level === 'ok')); });
ok('cold oil: gentle; pushed: says so, for a few seconds', () => { const L = run(3, { oil: 40 }); assert(/still cold/.test(tips(L)[0])); run(1, { oil: 40, rpm: 4200 }, {}, 60, L); assert.strictEqual(tips(L)[0], 'Too hard for cold oil'); run(9, { oil: 40 }, {}, 60, L); assert(/still cold/.test(tips(L)[0])); });
ok('no oil reading: goes by the coolant', () => { assert(/still cold/.test(tips(run(3, { oil: undefined, coolant: 30 }))[0])); });
ok('hot coolant comes first, and at most three tips', () => { const t = tips(run(40, { coolant: 114, oil: 136, mil: 130, ecuVolts: 11.9, fuelLevel: 5 })); assert(t.length === 3 && /Coolant/.test(t[0]) && /Oil/.test(t[1])); });
ok('low voltage: only when it lasts', () => { const L = run(20, { ecuVolts: 12.1 }); assert.strictEqual(item(L, 'volts').level, 'ok'); run(15, { ecuVolts: 12.1 }, {}, 60, L); assert.strictEqual(item(L, 'volts').level, 'act'); });
ok('hot oil earlier: cool down before parking', () => { const L = run(5, { oil: 124 }); run(60, { oil: 105 }, {}, 60, L); assert(/Cool it down/.test(tips(L)[0])); });
ok('standing: litres per hour; driving: per 100 km', () => { assert.strictEqual(item(run(3, {}, {}, 0), 'burn').unit, 'L/h'); const b = item(run(3, {}, {}, 60), 'burn'); assert(b.unit === 'L/100 km' && b.value === '10.0'); });
ok('the cable drops: no old numbers', () => { const L = run(5); L.tick(6, false, {}, {}, null); const r = L.now('searching', lim); assert(!r.car && !r.items.length && r.speed === null && /No readings/.test(r.tips[0].title)); });
ok('missing readings are left out, never shown as 0', () => { const L = new Live(); L.tick(1, true, { rpm: 900 }, {}, 0); assert.deepStrictEqual(L.now('live', lim).items.map((i) => i.id), ['rpm']); assert(!/NaN|undefined|null/.test(JSON.stringify(L.now('live', lim).tips))); });
console.log(n + ' checks passed');
