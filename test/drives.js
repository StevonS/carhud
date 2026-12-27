'use strict';
/** pretend drives with a character of their own, for testing the grades: rows once a second as the recorder makes them */
function drive(o) {
    o = Object.assign({ mins: 25, acc: 0.14, brake: 0.17, top: 80, stops: 90, side: 0.18, wobble: 0.03, late: 0, noise: 0.012, coolant: 92, oil: 98, cold: 20, trim: 2, volts: 14.1, idle: 12, boostTop: 0, use: 1, mil: 0, heat: 14, cruise: 0, seed: 1, coldPush: false }, o);
    let s = o.seed * 7919, v = 0, target = 0, dist = 0, fuel = 0, cool = o.cold, oil = o.cold, side = 0, bend = 0, pedal = 0, pull = 0; const R = () => (s = (s * 16807) % 2147483647) / 2147483647, N = () => R() + R() + R() - 1.5, out = [];
    for (let t = 1; t <= o.mins * 60; t++) {
        if (t % o.stops === 5) target = o.top * (0.7 + 0.3 * R()); if (t % o.stops === o.stops - 22 && !o.cruise) target = 0;
        const dv = (target - v) / 3.6, lim = (dv > 0 ? o.acc : o.brake) * 9.81; let a = Math.max(-lim, Math.min(lim * (dv > 0 ? 1 - v / 260 : 1), dv * 0.6)); if (v < 1 && target === 0) a = -v / 3.6;
        // bends: 7 s each, in and out
        const ph = t % 20; if (v > 30 && ph < 8) { bend = [0.1, 0.6, 1, 1, 1, 1, 0.6, 0.1][ph]; side = (Math.floor(t / 20) % 2 ? 1 : -1) * o.side * bend * (1 + N() * o.wobble * 4); if (o.late && ph === 3) a -= o.late * 9.81; } else side = 0;
        a += N() * o.noise * 9.81 * (v > 5 ? 1 : 0); const was = v; v = Math.max(0, Math.round(v + a * 3.6)); if (target === 0 && v < 3) v = 0;
        dist += (was + v) / 7200; const G = (v - was) / 3.6 / 9.81;
        if (o.boostTop && t > 600 && t % 240 < 4 && v > 30) pull = 1; else pull = 0;
        const want = pull ? 100 : Math.max(0, Math.min(70, 12 + G * 220)); pedal = v === 0 ? 0 : o.cruise ? 15 : pull ? 100 : pedal + (want - pedal) * (o.acc > 0.3 ? 1 : 0.5);
        cool += (o.coolant - cool) * 0.006; oil += (o.oil - oil) * 0.0035;
        const rpm = v === 0 ? 720 + N() * o.idle * 2 : 1300 + v * 14 + Math.max(0, G) * 9000 + (pull ? 1800 : 0) + (o.coldPush ? 1500 : 0), burn = (1.0 + v * 0.055 + Math.max(0, G) * 60) * o.use; fuel += burn / 3600;
        out.push({ t, speed: v, dist, rpm, pedal, coolant: Math.max(cool, 0), oil, ambient: 5, iat: 5 + o.heat, boost: pull ? o.boostTop : Math.max(0, G * 1.2), boostTop: pull ? o.boostTop : 0, burn, fuelUsed: fuel, ltft: o.trim, stft: N() * 2, ecuVolts: o.volts + N() * 0.1, mil: o.mil, lambda: 1 + N() * 0.02, lambdaCmd: 1, gLong: G, gLat: side, gSide: Math.abs(side), rpmTop: rpm, speedTop: v });
    }
    return out;
}
module.exports = { drive };
