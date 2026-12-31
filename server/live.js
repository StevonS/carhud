'use strict';
/**
 * The car right now, in words: readings with what they mean, and at most a few tips. The app's Live page and the car's
 * own screen (Android Auto) both show exactly this. Limits are the ones the trips are graded by (server/grades.js) and
 * the advice comes from (server/care.js); coolantMax and oilMax are the HUD's own settings.
 */
const isNum = (x) => typeof x === 'number' && isFinite(x), f = (x, d) => x.toFixed(d || 0);
const OIL_WARM = 75, OIL_HARD = 120, REVS_COLD = 3500, BOOST_COLD = 0.5;

class Live {
    constructor() { this.reset(); }
    reset() { this.top = {}; this.since = {}; this.last = {}; this.v = {}; this.car = false; }
    /** how long something has been going on, in seconds */
    _for(k, on, t) { if (!on) { delete this.since[k]; return 0; } if (this.since[k] === undefined) this.since[k] = t; return t - this.since[k]; }
    /** once a second. t: seconds, never going back; o: fresh readings; h: worked out from them; speed: what the HUD shows */
    tick(t, car, o, h, speed) {
        if (car && !this.car && this.offAt !== undefined && t - this.offAt > 600) this.reset();                // another drive
        if (!car && this.car) this.offAt = t;
        this.car = car; this.speed = isNum(speed) ? speed : null; if (!car) { this.v = {}; this.since = {}; return; }
        const amb = o.ambient, v = this.v = { rpm: o.rpm, boost: h.boost, oil: o.oil, coolant: o.coolant, iat: o.iat, ambient: amb, volts: isNum(o.ecuVolts) ? o.ecuVolts : o.volts, burn: h.burn, trim: isNum(o.ltft) ? o.ltft + (o.stft || 0) : undefined,
            afr: h.afr, torque: h.torque, load: o.load, tank: o.fuelLevel, mil: o.mil };
        for (const k of Object.keys(v)) if (isNum(v[k])) this.top[k] = Math.max(this.top[k] === undefined ? -Infinity : this.top[k], v[k]);
        const on = v.rpm > 400, temp = isNum(v.oil) ? v.oil : v.coolant;
        this.on = on; this.temp = temp; this.cold = on && isNum(temp) && temp < OIL_WARM;
        this.lowV = this._for('lowV', on && v.rpm > 700 && isNum(v.volts) && v.volts < 12.4, t); this.highV = this._for('highV', on && isNum(v.volts) && v.volts > 15.3, t);
        this.idle = this._for('idle', on && this.speed !== null && this.speed < 1, t);
        this.lean = this._for('lean', on && v.coolant > 70 && isNum(v.trim) && Math.abs(v.trim) > 10, t);
        const seen = (k, is) => { if (is) this.last[k] = t; };
        seen('pushed', this.cold && (v.rpm > REVS_COLD || v.boost > BOOST_COLD)); seen('lug', v.boost > 0.7 && v.rpm < 2000 && v.rpm > 400); seen('hot', v.oil >= OIL_HARD);
        this.t = t;
    }
    _ago(k) { return this.last[k] === undefined ? Infinity : this.t - this.last[k]; }

    /** state: the OBD connection's own words; lim: { coolantMax, oilMax }; trip, care: what the recorder has */
    now(state, lim, trip, care) {
        const v = this.v, items = [], tips = [], T = this.top, cm = lim.coolantMax, om = lim.oilMax;
        const add = (id, name, x, d, unit, level, word, text, lo, hi) => { if (isNum(x)) items.push({ id, name, value: f(x, d), n: Math.round(x * 100) / 100, unit, level, word, text, lo, hi, top: isNum(T[id]) ? f(T[id], d) : null }); };
        const tip = (level, title, text) => tips.push({ level, title, text });
        if (this.car) {
            const o = v.oil, c = v.coolant, warm = 'Gentle until ' + OIL_WARM + ' °C';
            add('oil', 'Oil', o, 0, '°C', o >= om ? 'act' : o >= OIL_HARD ? 'watch' : o < OIL_WARM ? 'cold' : 'ok', o >= om ? 'Too hot' : o >= OIL_HARD ? 'Hot' : o < OIL_WARM ? warm : 'Normal', 'Warm from ' + OIL_WARM + ' °C. Your limit is ' + om + ' °C.', 0, om + 10);
            add('coolant', 'Coolant', c, 0, '°C', c >= cm ? 'act' : c >= 105 ? 'watch' : c < 70 ? 'cold' : 'ok', c >= cm ? 'Too hot' : c >= 105 ? 'Hotter than usual' : c < 70 ? 'Warming up' : 'Normal', 'Usually 80 to 100 °C once warm. Your limit is ' + cm + ' °C.', 0, cm + 10);
            add('boost', 'Boost', v.boost, 2, 'bar', this._ago('lug') < 8 ? 'watch' : 'ok', this._ago('lug') < 8 ? 'High for these revs' : isNum(T.boost) && T.boost > 0.05 ? 'Highest ' + f(T.boost, 2) : 'None yet', 'Stock, this car makes up to about 0.83 bar.', 0, 1.2);
            add('rpm', 'Engine speed', v.rpm, 0, 'rpm', this.cold && v.rpm > REVS_COLD ? 'watch' : 'ok', this.on ? this.cold ? 'Stay under 3,500' : 'Highest ' + f(T.rpm) : 'Engine off', 'Until the oil is warm, stay under 3,500 rpm.', 0, lim.redline + 500);
            const roll = this.speed > 5, use = isNum(v.burn) ? (roll ? v.burn / this.speed * 100 : v.burn) : null;
            add('burn', 'Fuel use', use === null ? null : Math.min(use, 99), 1, roll ? 'L/100 km' : 'L/h', 'ok', trip && isNum(trip.l100) ? 'This trip ' + f(trip.l100, 1) + ' L/100 km' : 'Right now', 'Rated 12.7 in the city and 9.4 on the highway, in L/100 km.', 0, roll ? 30 : 10); if (items.length && items[items.length - 1].id === 'burn') items[items.length - 1].top = null;
            const d = isNum(v.iat) && isNum(v.ambient) ? v.iat - v.ambient : null;
            add('iat', 'Intake air', v.iat, 0, '°C', d > 40 ? 'watch' : 'ok', d === null ? 'Air the engine breathes' : d > 40 ? 'Hot, so less power' : f(Math.max(0, d)) + '° above outside', 'Hot intake air costs power. It cools once you\'re moving.', -20, 80);
            const lv = this.lowV > 30, hv = this.highV > 10;
            add('volts', 'Battery', v.volts, 1, 'V', lv || hv ? 'act' : 'ok', lv ? 'Low' : hv ? 'High' : this.on ? 'Normal' : 'Engine off', 'It moves around with the engine on, because the car decides when to charge. Under 12.4 V for long is low.', 11, 16);
            add('trim', 'Fuel correction', v.trim, 0, '%', this.lean > 60 ? 'watch' : 'ok', this.lean > 60 ? 'Larger than normal' : 'Normal', 'How far the engine corrects its own fuel. Within 5% is ideal; past 10% for long, have it checked.', -25, 25);
            add('torque', 'Torque', v.torque, 0, 'Nm', 'ok', isNum(T.torque) ? 'Highest ' + f(T.torque) : '', 'What the engine says it makes.', 0, 400);
            add('tank', 'Fuel left', v.tank, 0, '%', v.tank < 12 ? 'watch' : 'ok', v.tank < 12 ? 'Fill up soon' : 'In the tank', 'As the tank sensor sees it. It moves with hills and bends.', 0, 100); if (items.length && items[items.length - 1].id === 'tank') items[items.length - 1].top = null;

            if (c >= cm) tip('act', 'Coolant is too hot: ease off', 'Turn the heater up full. If it keeps rising, stop where it\'s safe. Don\'t open the cap.');
            if (o >= om) tip('act', 'Oil is too hot: ease off', 'Drive gently until it\'s under ' + OIL_HARD + ' °C.');
            if (v.mil & 128) tip('act', 'Check engine light is on', 'Don\'t drive hard. If it flashes, ease off and stop when it\'s safe.');
            if (lv) tip('act', 'Battery voltage is low', 'Switch off what you don\'t need, and have the battery and alternator tested.');
            if (hv) tip('act', 'Battery voltage is high', 'Have the charging checked soon.');
            if (this._ago('pushed') < 8) tip('watch', 'Too hard for cold oil', 'Under 3,500 rpm and off the boost until ' + OIL_WARM + ' °C.');
            else if (this.cold) tip('cold', 'Oil is still cold: ' + f(this.temp) + ' °C', 'Drive off gently. Under 3,500 rpm until ' + OIL_WARM + ' °C.');
            if (this._ago('lug') < 8) tip('watch', 'High boost at low revs', 'Press more gently, or shift down first.');
            if (this.lean > 60) tip('watch', 'Fuel correction is large', 'If you see this on more trips, have the mixture checked.');
            if (v.tank < 12) tip('watch', 'Fuel is low', 'Fill up with 91.');
            if (this._ago('hot') < 600 && !(o >= om)) tip('watch', 'Cool it down before you park', 'The oil got hot. Take the last few minutes gently.');
            if (this.idle > 180) tip('ok', 'Standing for ' + f(this.idle / 60) + ' minutes', 'Switching the engine off saves fuel.');
            if (!tips.length) { const h = care && care.find((i) => i.level === 'better'); tip('ok', this.on ? 'Everything looks normal' : 'Engine off', h ? 'From your trips: ' + h.title.charAt(0).toLowerCase() + h.title.slice(1) + '.' : 'No warnings right now.'); }
        } else tip('off', 'No readings from the car', state === 'waiting' ? 'The cable works, but the car isn\'t answering. Is the ignition on?' : state === 'off' ? 'OBD is switched off in the HUD\'s settings.' : 'Looking for the OBD cable. It comes back by itself.');
        return { car: this.car, speed: this.speed === null ? null : Math.round(this.speed), items, tips: tips.slice(0, 3), trip: trip || null };
    }
}
module.exports = { Live, OIL_WARM, OIL_HARD, REVS_COLD, BOOST_COLD };
