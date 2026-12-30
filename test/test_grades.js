#!/usr/bin/env node
'use strict';
/* node test/test_grades.js   do the grades say what a person would? */
const assert = require('assert'), { Grader, grade } = require('../server/grades'), { drive } = require('./drives');
const O = { city: 12.7, highway: 9.4, boost: 0.83 }, sums = (o) => { const g = new Grader(); drive(o).forEach((r) => g.row(r)); return g.m; }, run = (o, before) => { const r = grade(sums(o), before || [], O); r.of = {}; r.items.forEach((i) => { r.of[i.id] = i; }); return r; };
const show = (n, r) => { console.log(n.padEnd(20) + (r.grade + ' ' + r.mark).padEnd(8) + r.items.map((i) => i.id + ' ' + (i.mark === null ? '-' : i.grade + i.mark)).join('  ') + (r.alerts.length ? '\n    ! ' + r.alerts.join('\n    ! ') : '') + '\n    ' + r.tip); if (process.env.WHY) r.items.forEach((i) => (i.parts || []).forEach((p) => console.log('      ' + i.id + ': ' + p.label + ' ' + p.mark + ' ' + p.value))); return r; };
const calm = show('calm', run({})), city = show('city, stop and go', run({ top: 50, stops: 60 })), hard = show('aggressive', run({ acc: 0.38, brake: 0.5, side: 0.5, noise: 0.03, stops: 60, use: 1.5 }));
assert(calm.of.smooth.mark >= 87); assert(city.of.smooth.mark >= 80); assert(hard.of.smooth.mark < 55); assert(calm.mark > hard.mark + 15); assert.strictEqual(calm.of.spirited.mark, null); assert.deepStrictEqual(calm.alerts, []);
const neat = show('twisty, neat', run({ side: 0.45, wobble: 0.015, brake: 0.28, stops: 200 })), rough = show('twisty, sloppy', run({ side: 0.55, wobble: 0.16, late: 0.35, brake: 0.4, stops: 200 }));
assert(neat.of.spirited.mark >= 80); assert(rough.of.spirited.mark < 60);
const slow = run({ side: 0.4, top: 60, wobble: 0.015, stops: 200 }), fast = run({ side: 0.4, top: 130, wobble: 0.015, stops: 200 }); assert(fast.of.spirited.mark <= slow.of.spirited.mark + 5, 'speed earns nothing'); assert(fast.of.smooth.mark <= slow.of.smooth.mark + 5);
const sick = show('faults', run({ trim: 16, volts: 12.1, coolant: 116, idle: 160, mil: 130 })); assert(sick.of.health.mark < 45); assert(sick.mark < 60); assert.strictEqual(sick.alerts.length, 4); assert(/2 codes/.test(sick.alerts[0]));
const cold = show('pushed while cold', run({ coldPush: true, acc: 0.3 })); assert(cold.of.care.mark < 80 && cold.of.care.mark < calm.of.care.mark);
const past = [0.82, 0.8, 0.84].map((b, i) => sums({ boostTop: b, seed: i + 2 })), good = show('boost as usual', run({ boostTop: 0.82 }, past)), weak = show('boost down', run({ boostTop: 0.58 }, past)); assert(good.of.performance.mark > 90); assert(weak.of.performance.mark < good.of.performance.mark - 15); assert(/usual/.test(good.of.fuel.note));
assert(/1 of 3/.test(run({ boostTop: 0.8 }, past.slice(0, 1)).of.performance.note)); assert(run({ boostTop: 0.75 }).of.performance.mark > 90); assert(/Subaru says up to 0.83/.test(run({ boostTop: 1.2 }).alerts[0]));
const thirsty = show('thirsty', run({ use: 1.7 }, past)); assert(thirsty.of.fuel.mark < calm.of.fuel.mark - 20); assert(/more than your usual/.test(thirsty.of.fuel.note));
const phone = show('phone only', (() => { const g = new Grader(); drive({}).forEach((r) => g.row({ t: r.t, speed: r.speed, dist: r.dist, gLat: r.gLat, gSide: r.gSide })); const r = grade(g.m, [], O); r.of = {}; r.items.forEach((i) => { r.of[i.id] = i; }); return r; })()); assert(phone.of.smooth.mark > 80); assert.strictEqual(phone.of.health.mark, null); assert.strictEqual(phone.of.fuel.none, 'Needs the OBD cable.');
const none = grade(new Grader().m, [], O); assert.strictEqual(none.mark, null);
const { care } = require('../server/care'), T = (a) => care(a).items.map((i) => i.level + ':' + i.title);
const kind = T([1, 2, 3, 4].map((s) => sums({ seed: s }))); console.log(kind.join('\n')); assert(kind.every((x) => /^good/.test(x)) && kind.length >= 4);
const rude = T([1, 2, 3, 4].map((s) => sums({ seed: s, acc: 0.38, brake: 0.5, side: 0.5, stops: 60, coldPush: true, mins: 6, trim: 14 }))); console.log(rude.join('\n')); ['act:Have the fuel mixture checked', 'better:Let the oil warm up first', 'better:Easier starts', 'better:Brake earlier', 'better:Change the oil more often'].forEach((x) => assert(rude.includes(x), x)); assert(!rude.includes('good:Readings'));
assert.deepStrictEqual(care([]).items, []); assert(care([]).upkeep.length);
console.log('all passed');
