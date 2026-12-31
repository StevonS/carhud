'use strict';
/**
 * What the engine needs you to know now, for every page of either HUD: at most one warning, the most urgent.
 *   act    red, along the bottom: do something at once
 *   watch  yellow, in the corner: about to go wrong, or worth knowing
 *   cold   blue, in the corner: still warming up
 * Things about how you're driving show for as long as they last. Things you can't fix this minute (check engine light,
 * battery) show for 15 seconds and come back now and then, so they don't sit in your view for a whole trip.
 * The limits are the ones the Live page and the trip grades use (live.js).
 */
const { OIL_WARM, OIL_HARD, REVS_COLD, BOOST_COLD } = require('./live');
const isNum = (x) => typeof x === 'number' && isFinite(x), deg = (x) => Math.round(x) + '°';
const REVS = REVS_COLD.toLocaleString('en-US'), HOLD = 1.5, OIL_LATER = 300;      // seconds that the oil needs after the coolant is warm, when the car only tells the coolant

class Warnings {
    constructor() { this.reset(); }
    reset() { this.since = {}; this.seen = {}; this.shown = {}; this.level = {}; this.now = null; this.wasCold = false; this.warmAt = null; this.hotAt = -Infinity; this.off = 0; }
    _for(k, on, t) { if (!on) { delete this.since[k]; return 0; } if (this.since[k] === undefined) this.since[k] = t; return t - this.since[k]; }
    /** past a limit, and not back until it's `gap` under it, so it doesn't flicker */
    _over(k, x, lim, gap) { return (this.level[k] = isNum(x) && x >= lim - (this.level[k] ? gap : 0)); }

    /** t: seconds; v: what the HUD shows (rpm, speed, oil, coolant, boost, iat); x: other fresh readings; lim: { coolantMax, oilMax, boostMax } */
    tick(t, v, x, lim) {
        x = x || {};
        if (!(v.rpm > 400)) { if (!this.off) this.off = t; if (t - this.off > 600) { const o = this.off; this.reset(); this.off = o; } this.since = {}; this.level = {}; return (this.now = null); }      // engine off
        this.off = 0;
        const oil = isNum(v.oil), temp = oil ? v.oil : v.coolant, list = [], add = (id, level, on, title, text, once) => { if (on) list.push({ id, level, title, text, once }); };
        // is the oil warm? The car may only tell the coolant's temperature, and the oil gets there minutes later
        let cold = isNum(temp) && temp < OIL_WARM - (this.wasCold ? 0 : 2);
        if (cold) { this.wasCold = true; this.warmAt = null; } else if (this.wasCold && isNum(temp)) { if (this.warmAt === null) this.warmAt = t; if (!oil && t - this.warmAt < OIL_LATER) cold = true; else this.wasCold = false; }
        const what = oil ? 'Oil cold, ' + deg(temp) : temp < OIL_WARM ? 'Engine cold, ' + deg(temp) : 'Oil still warming';
        const coolHot = this._over('coolant', v.coolant, lim.coolantMax, 2), oilHot = this._over('oil', v.oil, lim.oilMax, 2);
        if (v.oil >= OIL_HARD) this.hotAt = t;

        add('coolant', 'act', coolHot, 'Coolant ' + deg(v.coolant), 'ease off, heater on full');
        add('oil', 'act', oilHot, 'Oil ' + deg(v.oil), 'ease off');
        add('overboost', 'act', this._for('overboost', v.boost > lim.boostMax, t) > 0.6, 'Boost ' + (v.boost || 0).toFixed(2) + ' bar', 'ease off');
        const lam = isNum(x.lambda) ? x.lambda : x.lambda34;
        add('lean', 'act', this._for('lean', v.boost > 0.5 && v.rpm > 2500 && isNum(lam) && lam > 1.08, t) > 2, 'Running lean on boost', 'ease off');
        add('coldrevs', 'act', cold && this._over('coldrevs', v.rpm, REVS_COLD, 150), what, 'stay under ' + REVS + ' rpm');
        add('coldboost', 'act', cold && this._for('coldboost', v.boost > BOOST_COLD, t) > 0.5, what, 'stay off the boost');
        add('volts', 'act', this._for('volts', v.rpm > 700 && isNum(x.volts) && x.volts < 12.4, t) > 30, 'Battery low, ' + (x.volts || 0).toFixed(1) + ' V', 'have it checked soon', 300);
        add('highvolts', 'act', this._for('highvolts', isNum(x.volts) && x.volts > 15.3, t) > 10, 'Battery ' + (x.volts || 0).toFixed(1) + ' V', 'charging too high', 300);
        add('mil', 'watch', !!(x.mil & 128), 'Check engine light', 'drive gently', 600);
        add('coldsoon', 'watch', cold && this._over('coldsoon', v.rpm, REVS_COLD - 500, 150), what, 'stay under ' + REVS + ' rpm');
        add('lug', 'watch', this._for('lug', v.boost > 0.7 && v.rpm < 2000, t) > 0.6, 'High boost, low revs', 'press more gently');
        add('coolantsoon', 'watch', !coolHot && this._over('coolantsoon', v.coolant, Math.min(105, lim.coolantMax - 5), 2), 'Coolant ' + deg(v.coolant), 'hotter than usual');
        add('oilsoon', 'watch', !oilHot && this._over('oilsoon', v.oil, Math.min(OIL_HARD, lim.oilMax - 5), 2), 'Oil ' + deg(v.oil), 'getting hot');
        add('iat', 'watch', isNum(v.iat) && isNum(x.ambient) && v.iat > 60 && v.iat - x.ambient > 40, 'Intake air ' + deg(v.iat || 0), 'less power for now', 300);
        add('trim', 'watch', this._for('trim', v.coolant > 70 && isNum(x.trim) && Math.abs(x.trim) > 10, t) > 60, 'Fuel correction high', 'have it checked', 900);
        add('cooldown', 'watch', t - this.hotAt < 600 && v.oil > 105 && this._for('slow', v.speed < 5, t) > 4, 'Oil was hot', 'let it idle a minute', 300);
        add('cold', 'cold', cold, oil ? 'Oil ' + deg(temp) : what.replace('Engine cold,', 'Engine'), 'warming up');

        const RANK = { act: 0, watch: 1, cold: 2 }, sorted = list.map((w, i) => [w, i]).sort((a, b) => RANK[a[0].level] - RANK[b[0].level] || a[1] - b[1]).map((a) => a[0]);
        const ready = sorted.find((w) => {
            if (!w.once) return true;
            const s = this.shown[w.id]; if (s === undefined || t - s >= w.once) { this.shown[w.id] = t; return true; }
            return t - s < 15;
        }) || null;
        // one that was only there for a moment stays long enough to be read, unless something worse comes
        const was = this.now; if (ready) this.seen[ready.id] = t;
        if (was && (!ready || ready.id !== was.id && RANK[ready.level] > RANK[was.level]) && !was.once && was.level !== 'cold' && t - this.seen[was.id] < HOLD) { was.limit = cold ? REVS_COLD : null; return was; }
        return (this.now = ready ? { id: ready.id, level: ready.level, title: ready.title, text: ready.text, once: ready.once, limit: cold ? REVS_COLD : null } : null);
    }
}
module.exports = { Warnings };
