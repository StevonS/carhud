'use strict';
/**
 * Grades a trip. Grader takes the recorded seconds one by one (live, or again from the file) and keeps a few sums;
 * grade() turns those into marks out of 100. Speed itself never earns anything: the HUD doesn't know the limit.
 *
 * Where the scales come from: fuel, the official rating (settings); fuel trim, the usual +-5% ideal, +-10% limit;
 * boost, Subaru's figure for the stock car (12 psi) until there are three trips to compare with. The rest are sensible round
 * numbers, not a standard: they compare your trips with each other.
 */
const VERSION = 1;
const G = 9.80665, isNum = (x) => typeof x === 'number' && isFinite(x);
/** a straight line between points: [[x, mark], ...], x rising */
function scale(x, pts) { if (x <= pts[0][0]) return pts[0][1]; for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) { const [a, p] = pts[i - 1], [b, q] = pts[i]; return p + (q - p) * (x - a) / (b - a); } return pts[pts.length - 1][1]; }
const letter = (m) => (m >= 95 ? 'A+' : m >= 87 ? 'A' : m >= 75 ? 'B' : m >= 60 ? 'C' : m >= 45 ? 'D' : 'F');
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length, median = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];

class Grader {
    constructor(limits) {
        this.lim = Object.assign({ redline: 6000, coolantMax: 112, oilMax: 135 }, limits);
        this.p = null; this.a = null; this.corner = null; this.hold = {}; this.pull = null;
        this.m = { sec: 0, dist: 0, fuel: null, brakes: 0, launches: 0, corners: 0, jerk: 0, jerkN: 0, stabs: 0, pedalN: 0, sideN: 0, bends: [], car: 0, warm: 0,
            coolant: null, coolantLast: null, cold0: null, oil: null, ambient: null, trim: 0, trimN: 0, low: 0, voltN: 0, high: 0, voltLow: null, idle: [0, 0, 0], light: null, codes: 0,
            coldHard: 0, coldKnown: false, red: 0, lug: 0, pulls: [], heat: 0, heatN: 0, mix: 0, mixN: 0 };
    }
    /** once per stay above a limit, not once per second */
    _event(k, on) { const was = this.hold[k]; this.hold[k] = on; return on && !was; }
    row(r) {
        const m = this.m, p = this.p, dt = p ? r.t - p.t : 0, step = dt > 0.4 && dt < 1.6; this.p = r;
        if (isNum(r.dist)) m.dist = r.dist; if (isNum(r.fuelUsed)) m.fuel = r.fuelUsed;
        m.sec += Math.min(Math.max(dt, 0), 5);
        /* driving */
        const a = step && isNum(r.speed) && isNum(p.speed) ? (r.speed - p.speed) / 3.6 / dt / G : null;
        if (a !== null && Math.abs(a) < 1.3) {
            if (this._event('brake', a < -0.33)) m.brakes++;
            if (this._event('launch', a > 0.29)) m.launches++;
            if (r.speed > 5 && this.a !== null) { m.jerk += Math.abs(a - this.a); m.jerkN++; }
            this.a = a;
        } else this.a = null;
        if (step && isNum(r.pedal) && isNum(p.pedal) && r.speed > 5) { m.pedalN++; if (this._event('stab', Math.abs(r.pedal - p.pedal) > 40)) m.stabs++; }
        if (isNum(r.gLat)) { m.sideN++; if (this._event('side', Math.max(Math.abs(r.gLat), r.gSide || 0) > 0.42)) m.corners++; this._bend(r, a, dt); }
        /* engine */
        if (!isNum(r.rpm)) return; if (r.rpm < 400) return;
        const s = step ? dt : 0; m.car += s;
        if (isNum(r.mil)) { m.light = r.mil & 128 ? 1 : 0; m.codes = r.mil & 127; }
        if (isNum(r.coolant)) { if (m.cold0 === null) m.cold0 = r.coolant; m.coolant = Math.max(m.coolant === null ? -99 : m.coolant, r.coolant); m.coolantLast = r.coolant; }
        if (isNum(r.oil)) m.oil = Math.max(m.oil === null ? -99 : m.oil, r.oil);
        if (isNum(r.ambient)) m.ambient = r.ambient;
        const warm = r.coolant > 70, temp = isNum(r.oil) ? r.oil : r.coolant; if (warm) m.warm += s;
        if (isNum(temp)) { m.coldKnown = true; if (temp < 75 && (r.rpm > 3500 || r.boost > 0.5)) m.coldHard += s; }
        if (r.rpm > this.lim.redline - 150) m.red += s;
        if (r.boost > 0.7 && r.rpm < 2000) m.lug += s;
        if (warm && isNum(r.ltft)) { m.trim += r.ltft + (r.stft || 0); m.trimN++; }
        const v = r.ecuVolts; if (isNum(v) && r.rpm > 700 && r.t > 20) { m.voltN++; if (v < 12.4) m.low++; if (v > 15.3) m.high++; m.voltLow = Math.min(m.voltLow === null ? 99 : m.voltLow, v); }
        if (warm && r.speed === 0 && !(r.pedal > 2) && this.p && step && p.speed === 0) { m.idle[0]++; m.idle[1] += r.rpm; m.idle[2] += r.rpm * r.rpm; }
        if (warm && r.speed > 40 && isNum(r.iat) && isNum(r.ambient)) { m.heat += r.iat - r.ambient; m.heatN++; }
        if (warm && isNum(r.lambda) && isNum(r.lambdaCmd) && r.lambda < 1.5 && !(r.pedal < 3)) { m.mix += Math.abs(r.lambda - r.lambdaCmd); m.mixN++; }
        // flat out for two seconds or more: the most boost it made
        if (warm && r.pedal > 85 && r.rpm > 2300 && isNum(r.boost)) { this.pull = this.pull || { n: 0, top: 0 }; this.pull.n++; this.pull.top = Math.max(this.pull.top, r.boostTop || 0, r.boost); }
        else if (this.pull) { if (this.pull.n >= 2 && m.pulls.length < 40) m.pulls.push(Math.round(this.pull.top * 100) / 100); this.pull = null; }
    }
    /** a proper bend: held at 0.25 g or more for two seconds. Was the car steady in it, and was the braking done before it? */
    _bend(r, a, dt) {
        const side = Math.sign(r.gLat), c = this.corner;
        if (Math.abs(r.gLat) > 0.25 && r.speed > 25 && dt < 2 && (!c || c.side === side)) { const k = c || (this.corner = { side, g: [], a: [] }); k.g.push(Math.abs(r.gLat)); k.a.push(a || 0); return; }
        this.corner = null; if (!c || c.g.length < 3 || this.m.bends.length >= 400) return;
        let wobble = 0; for (let i = 2; i < c.g.length; i++) wobble += Math.abs(c.g[i] - 2 * c.g[i - 1] + c.g[i - 2]);
        wobble /= (c.g.length - 2) * mean(c.g);
        const late = Math.min(...c.a.slice(1)), top = Math.max(...c.g);
        this.m.bends.push(Math.round(scale(wobble, [[0.12, 100], [0.3, 85], [0.6, 55], [1.1, 20]]) * 0.5 + scale(-late, [[0.05, 100], [0.15, 85], [0.3, 45], [0.45, 10]]) * 0.35 + scale(top, [[0.6, 100], [0.75, 70], [0.95, 20]]) * 0.15));
    }
}

/** marks for the sums. `before`: the sums of earlier trips, newest first; `o`: { city, highway } in L/100 km */
function grade(m, before, o, lim) {
    lim = Object.assign({ redline: 6000, coolantMax: 112, oilMax: 135 }, lim);
    const items = [], alerts = [], f = (x, d) => x.toFixed(d || 0), per10 = (n) => n / Math.max(m.dist, 3) * 10;
    const part = (label, value, mark, tip) => ({ label, value, mark: Math.round(Math.max(0, Math.min(100, mark))), tip });
    const add = (id, name, parts, none) => { parts = parts.filter(Boolean); if (none || !parts.length) { items.push({ id, name, mark: null, none: none || 'Nothing to go on for this trip.' }); return; }
        const t = parts.reduce((x, p) => x + (p.w || 1), 0), mk = Math.round(parts.reduce((x, p) => x + p.mark * (p.w || 1), 0) / t), worst = Math.min(...parts.map((p) => p.mark));
        const mark = Math.round(Math.min(mk, worst + 45)); items.push({ id, name, mark, grade: letter(mark), parts: parts.map((p) => ({ label: p.label, value: p.value, mark: p.mark, tip: p.tip })) }); };
    const times = (n) => (n === 1 ? 'once' : n === 2 ? 'twice' : n + ' times');

    add('smooth', 'Smooth driving', [
        part('Hard braking', m.brakes ? times(m.brakes) : 'none', scale(per10(m.brakes), [[0, 100], [1.5, 82], [4, 60], [9, 25]]), 'Look further ahead and lift off sooner: fewer hard stops.'),
        part('Hard acceleration', m.launches ? times(m.launches) : 'none', scale(per10(m.launches), [[0, 100], [2, 84], [6, 60], [12, 30]]), 'Ease onto the throttle over a second or two.'),
        m.sideN > 60 ? part('Hard cornering', m.corners ? times(m.corners) : 'none', scale(per10(m.corners), [[0, 100], [2, 84], [6, 60], [12, 30]]), 'Take a little more speed off before the bend.') : null,
        m.jerkN > 60 ? part('Steady speed', m.jerk / m.jerkN < 0.05 ? 'steady' : m.jerk / m.jerkN < 0.08 ? 'a bit busy' : 'jerky', scale(m.jerk / m.jerkN, [[0.03, 100], [0.055, 82], [0.09, 50], [0.15, 15]]), 'Hold a steadier speed: less on and off the throttle.') : null,
        m.pedalN > 60 ? part('Throttle stabs', m.stabs ? times(m.stabs) : 'none', scale(per10(m.stabs), [[0, 100], [4, 84], [12, 60], [25, 30]]), 'Squeeze the throttle instead of stabbing it.') : null,
    ], m.dist < 1 ? 'The trip was too short to tell.' : '');
    add('spirited', 'Spirited driving', [m.bends.length ? Object.assign(part('Control in ' + m.bends.length + ' bends', 'steady cornering, braking done before the bend', mean(m.bends), 'Finish braking before you turn in, then hold one steady line.'), { w: 3 }) : null, m.bends.length > 3 ? part('Consistency', 'how alike your bends were', scale(Math.sqrt(mean(m.bends.map((b) => (b - mean(m.bends)) ** 2))), [[6, 100], [14, 82], [24, 55], [36, 25]]), 'Drive each bend the same way: same braking, same rhythm.') : null],
        m.sideN < 60 ? 'Needs the phone\'s location, to feel the bends.' : m.bends.length < 5 ? 'Not enough bends taken with some pace. That\'s fine.' : '');

    const l100 = isNum(m.fuel) && m.dist >= 2 ? m.fuel / m.dist * 100 : null, usual = before.filter((b) => isNum(b.fuel) && b.dist >= 2).slice(0, 20);
    if (l100 === null) add('fuel', 'Fuel economy', [], isNum(m.fuel) ? 'The trip was under 2 km.' : 'Needs the OBD cable.');
    else {
        // the rating's city test averages about 32 km/h and its highway test about 78: rate a trip against the same mix
        const kmh = m.dist / Math.max(m.sec, 1) * 3600, want = scale(kmh, [[32, o.city], [78, o.highway]]), u = usual.length >= 3 ? usual.reduce((x, b) => x + b.fuel, 0) / usual.reduce((x, b) => x + b.dist, 0) * 100 : null, d = u ? Math.round((l100 / u - 1) * 100) : 0;
        const cold = m.cold0 !== null && m.cold0 < 50 && m.dist < 12;
        const p = [part('Against the official rating', f(l100, 1) + ' L/100 km; rated about ' + f(want, 1) + ' at this pace', scale(l100 / want, [[0.85, 100], [1, 87], [1.15, 72], [1.35, 50], [1.75, 15]]), cold ? 'Mostly the cold start: join short trips together when you can.' : 'Gentler starts and coasting up to red lights save the most fuel.')];
        add('fuel', 'Fuel economy', p); items[items.length - 1].note = u ? (d === 0 ? 'The same as your usual ' : Math.abs(d) + '% ' + (d < 0 ? 'less' : 'more') + ' than your usual ') + f(u, 1) + ' L/100 km.' : 'After three trips it also compares with your own average.';
    }

    const noCar = m.car < 60 ? 'Needs the OBD cable.' : '';
    const pulls = before.filter((b) => b.pulls && b.pulls.length).slice(0, 20).map((b) => Math.max(...b.pulls)), top = m.pulls.length ? Math.max(...m.pulls) : null, own = pulls.length >= 3 ? median(pulls) : null, base = own !== null ? own : o.boost || null;
    add('performance', 'Engine performance', [
        top !== null && base !== null ? Object.assign(part('Boost, flat out', f(top, 2) + ' bar; ' + (own !== null ? 'usually ' : 'Subaru says up to ') + f(base, 2), scale(base - top - (own !== null ? 0 : 0.08), [[0.05, 100], [0.12, 80], [0.2, 50], [0.35, 15]]), 'Less boost than usual. Hot days and height do that; if it stays, have the intake checked for leaks.'), { w: 2 }) : null,
        m.mixN > 60 ? part('Fuel mixture', 'within ' + f(m.mix / m.mixN * 100, 1) + '% of what the engine asked for', scale(m.mix / m.mixN, [[0.015, 100], [0.035, 85], [0.07, 55], [0.12, 20]]), 'The mixture drifts from what the engine asks for. If it stays, have it looked at.') : null,
        m.heatN > 60 ? part('Intake air', f(Math.max(0, m.heat / m.heatN)) + ' °C warmer than outside', scale(m.heat / m.heatN, [[15, 100], [25, 85], [40, 55], [60, 25]]), 'Hot intake air costs power: keep moving for a few minutes before asking for full boost.') : null,
    ], noCar || '');
    { const it = items[items.length - 1]; if (it.mark !== null || !noCar) it.note = top === null ? 'No full-throttle pull, so boost isn\'t graded this time.' : own === null ? 'Learning your car\'s own normal boost: ' + pulls.length + ' of 3 earlier trips so far.' : ''; }

    const cm = lim.coolantMax, om = lim.oilMax, trim = m.trimN > 60 ? m.trim / m.trimN : null, n = m.idle[0], im = n ? m.idle[1] / n : 0, wob = n > 25 ? Math.sqrt(Math.max(0, m.idle[2] / n - im * im)) : null;
    if (m.light) alerts.push('The check engine light is on' + (m.codes ? ' (' + m.codes + (m.codes === 1 ? ' code' : ' codes') + ' stored)' : '') + '. Have the codes read.'); else if (m.codes) alerts.push(m.codes + (m.codes === 1 ? ' fault code is' : ' fault codes are') + ' stored, without the light. Have ' + (m.codes === 1 ? 'it' : 'them') + ' read.');
    if (m.coolant >= cm) alerts.push('Coolant reached ' + f(m.coolant) + ' °C. If it happens again, stop, let it cool and have it checked.');
    if (m.oil >= om) alerts.push('Oil reached ' + f(m.oil) + ' °C. Ease off when it gets that hot.');
    if (o.boost && top > o.boost + 0.2) alerts.push('Boost reached ' + f(top, 2) + ' bar; Subaru says up to ' + f(o.boost, 2) + ' for a stock car. If it isn\'t tuned, have the boost control checked.');
    if (trim !== null && Math.abs(trim) > 10) alerts.push('The engine is correcting its fuel by ' + (trim > 0 ? '+' : '−') + f(Math.abs(trim)) + '% on average; within 10% is normal. ' + (trim > 0 ? 'It runs lean: often an air leak or a dirty air flow sensor.' : 'It runs rich.'));
    if (m.voltN > 60 && m.low / m.voltN > 0.2) alerts.push('The battery voltage was under 12.4 V for much of the drive. Have the battery and alternator tested.');
    add('health', 'Engine health', [
        m.light !== null ? Object.assign(part('Fault codes', m.light ? 'check engine light on' : m.codes ? m.codes + ' stored' : 'none', m.light ? 10 : m.codes ? 45 : 100, 'Have the fault codes read.'), { w: 2 }) : null,
        m.coolant !== null ? part('Coolant', 'highest ' + f(m.coolant) + ' °C', scale(m.coolant, [[cm - 8, 100], [cm - 3, 75], [cm, 35], [cm + 6, 0]]), 'The coolant ran hot.') : null,
        m.oil !== null ? part('Oil', 'highest ' + f(m.oil) + ' °C', scale(m.oil, [[om - 18, 100], [om - 8, 80], [om, 40], [om + 10, 0]]), 'The oil ran hot: give it a gentle few minutes after hard driving.') : null,
        trim !== null ? part('Fuel correction', (trim >= 0 ? '+' : '−') + f(Math.abs(trim), 1) + '% on average', scale(Math.abs(trim), [[5, 100], [10, 75], [15, 40], [25, 0]]), 'The engine is correcting its fuel more than it should.') : null,
        m.voltN > 60 ? part('Charging', m.low ? 'dipped to ' + f(m.voltLow, 1) + ' V' : 'steady', scale((m.low + m.high) / m.voltN, [[0.02, 100], [0.1, 80], [0.3, 40], [0.6, 10]]), 'Have the battery and alternator tested.') : null,
        wob !== null ? part('Idle', wob < 45 ? 'steady' : 'uneven', scale(wob, [[45, 100], [90, 80], [160, 45], [260, 15]]), 'The idle was uneven. The air conditioning can do that; if it stays, have it checked.') : null,
    ], noCar);
    add('care', 'Engine care', [
        m.coldKnown ? part('Warming up', m.coldHard < 1 ? 'gentle while cold' : 'pushed for ' + f(m.coldHard) + ' s while cold', scale(m.coldHard, [[1, 100], [5, 80], [20, 50], [60, 10]]), 'Stay under 3,500 rpm and off the boost until the oil is warm.') : null,
        part('Redline', m.red < 1 ? 'kept clear of it' : f(m.red) + ' s at the redline', scale(m.red, [[1, 100], [5, 80], [15, 50], [40, 10]]), 'Shift, or lift, a little before the redline.'),
        part('Low revs, high boost', m.lug < 2 ? 'none' : f(m.lug) + ' s', scale(m.lug, [[2, 100], [12, 78], [40, 45], [90, 15]]), 'Let the revs rise before asking for full boost: high boost under 2,000 rpm is hard on the engine.'),
    ], noCar);

    const W = { smooth: 25, spirited: 10, fuel: 20, performance: 10, health: 20, care: 15 }, got = items.filter((i) => i.mark !== null);
    if (!got.length) return { v: VERSION, mark: null, items, alerts, tip: '' };
    // however well it was driven, a trip with a sick engine isn't a good one
    const hp = items.find((i) => i.id === 'health').mark, all = Math.round(got.reduce((a, i) => a + i.mark * W[i.id], 0) / got.reduce((a, i) => a + W[i.id], 0)), mark = hp !== null && hp < 60 ? Math.min(all, hp + 25) : all;
    // the advice that would help most: what lost the most, by weight
    const parts = got.flatMap((i) => i.parts.map((p) => ({ tip: p.tip, lost: (100 - p.mark) * W[i.id] / i.parts.length, mark: p.mark }))).filter((p) => p.mark < 80).sort((a, b) => b.lost - a.lost);
    return { v: VERSION, mark, grade: letter(mark), items, alerts, tip: parts.length ? parts[0].tip : 'Nothing to improve on this one.' };
}
module.exports = { Grader, grade, letter, VERSION };
