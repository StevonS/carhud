'use strict';
/**
 * The rally HUD's brain. Takes the car's values and the phone's position, works out the road ahead and its pace
 * notes, runs the trip timer and tells the co-driver when to speak. Screens get two messages from it:
 *   {t:'rally'}  15 times a second: values, where you are along the road, page, timer...
 *   {t:'road'}   when the piece of road around you changes: its shape, the notes on it, the roads beside it
 *
 * Events: 'log', 'values', 'settings', 'status', 'state', 'frame' (msg), 'road' (msg), 'call' (phrases)
 */
const fs = require('fs');
const path = require('path');
const { Warnings } = require('./warnings');
const { EventEmitter } = require('events');
const { Pacenotes } = require('../web/js/pacenotes.js');
const { Caller } = require('../web/js/caller.js');
const Stage = require('../web/js/stage.js');
const { Roads } = require('./roads');
const { Voice } = require('./voice');
const { GoogleMaps } = require('./gmaps');

const PAGES = [['map', 'Map'], ['codriver', 'Co-driver'], ['engine', 'Engine'], ['timer', 'Timer'], ['grip', 'G-force'], ['night', 'Night']];
const WINDOW = [250, 1500];            // metres of road behind / ahead that the screens get
const ROUND = /^(roundabout|rotary|roundabout turn)$/;
const TURNS = /^(turn|end of road|roundabout|rotary|roundabout turn|fork|on ramp|off ramp|merge)$/;

/** saves in one step: the car can cut the power at any moment, and half a file is worse than an old one */
function keep(file, text) { fs.writeFile(file + '.part', text, (e) => { if (!e) fs.rename(file + '.part', file, () => {}); }); }

class Rally extends EventEmitter {
    constructor({ dataDir, phone }) {
        super();
        this.phone = phone;
        this.file = path.join(dataDir, 'rally.json');
        this.voices = Voice.list();
        this.schema = [
            { key: 'page', label: 'Page', type: 'choice', options: PAGES },
            { key: 'voice', label: 'Co-driver speaks', type: 'bool' },
            { key: 'voiceId', label: 'Voice', type: 'choice', options: this.voices.map((v) => [v.id, v.name]) },
            { key: 'voiceVolume', label: 'Voice volume', type: 'number', unit: '%', steps: [20, 40, 60, 80, 100, 125, 150] },
            { key: 'timing', label: 'Calls come', type: 'choice', options: [['early', 'Early'], ['normal', 'Normal'], ['late', 'Late']] },
            { key: 'calls', label: 'Each call says', type: 'choice', options: [['full', 'Everything'], ['short', 'Next bend only']] },
            { key: 'gearbox', label: 'Gearbox', type: 'choice', options: [['cvt', 'CVT (no gear shown)'], ['manual', 'Manual']] },
            { key: 'speedTrim', label: 'Match my speedometer', type: 'number', unit: '%', steps: [-3, -2, -1, 0, 1, 2, 3, 4, 5, 6, 7, 8] },
            { key: 'redline', label: 'Redline', type: 'number', unit: 'rpm', steps: [5500, 5800, 6000, 6200, 6500, 6800, 7000, 7500, 8000] },
            { key: 'coolantMax', label: 'Coolant warning', type: 'number', unit: '°C', steps: [100, 104, 108, 112, 116, 120] },
            { key: 'oilMax', label: 'Oil warning', type: 'number', unit: '°C', steps: [115, 120, 125, 130, 135, 140, 145] },
            { key: 'boostMax', label: 'Boost warning', type: 'number', unit: 'bar', steps: [0.9, 1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.8] },
        ];
        this.set = { page: 'codriver', voice: true, voiceId: 'ross', voiceVolume: 100, timing: 'normal', calls: 'full', gearbox: 'cvt', speedTrim: 0, redline: 6000, coolantMax: 112, oilMax: 135, boostMax: 1.2 };
        this.warnings = new Warnings(); this.warn = null; this.extra = {};       // extra: the car's other readings (main.js)
        try { const s = JSON.parse(fs.readFileSync(this.file, 'utf8')); Object.keys(this.set).forEach((k) => { if (this._valid(k, s[k])) this.set[k] = s[k]; }); } catch (e) { /* first run */ }
        this.settings = { schema: this.schema, values: this.set };
        this.state = 'stopped'; this.status = '';
        this.mode = 'demo'; this.manual = {}; this.values = {};
        this.demo = new Stage.Drive();
        this.roads = new Roads(); this.roadsAt = null;
        this.caller = new Caller();
        this.gmaps = new GoogleMaps();              // Google Maps' next turn, from the Android app
        this.resetTimer();
        this.road = null; this.at = 0; this.fixAt = 0; this.pos = NaN; this.lag = 0; this.miss = 0; this.doubt = 0; this.settled = 0; this.sent = null; this.roadId = 0;
        this.dir = dataDir; this.zero = null; this.spot = null; this.aroundId = 0; this.aroundAt = null; this.roadsFrom = null; this._remember();
        phone.on('gps', (g) => this._gps(g));
        phone.on('route', () => this._route());
    }

    /* ---------- what main.js asks of the HUD app ---------- */
    start() {
        if (this.timer) return;
        this.lastTick = Date.now(); this.n = 0;
        this._pick();
        this.timer = setInterval(() => {
            // a mistake in here must not take the connection, the trip and the directions down with it
            try { this._tick(); } catch (e) { if (Date.now() - (this.slipped || 0) > 10000) { this.slipped = Date.now(); this.emit('log', 'error', 'HUD: ' + String(e.stack).split('\n').slice(0, 3).join(' ')); } }
        }, 33);
        this.state = 'running'; this.emit('state', this.state); this.emit('settings', this.settings);
        this.emit('log', 'info', 'rally HUD started, ' + this.voices.length + ' co-driver voices');
    }
    async stop() { clearInterval(this.timer); this.timer = null; this.state = 'stopped'; this.emit('state', this.state); }
    async restart(why) { this.emit('log', 'info', 'rally HUD: ' + why); await this.stop(); this.caller.reset(); this.sent = null; this.start(); }
    setSignals(mode, values, sure) { this.sure = !!sure; if (mode !== this.mode) { this.mode = mode; this.caller.reset(); this.sent = null; this._pick(); } this.manual = values || {}; }

    _valid(k, v) { const s = this.schema.find((x) => x.key === k); if (!s || v === undefined) return false; return s.type === 'bool' ? typeof v === 'boolean' : s.type === 'choice' ? s.options.some((o) => o[0] === v) : typeof v === 'number' && v >= s.steps[0] && v <= s.steps[s.steps.length - 1]; }
    setSetting(k, v) {
        if (!this._valid(k, v)) throw new Error('can\'t set ' + k + ' to ' + JSON.stringify(v));
        this.set[k] = v;
        if (k === 'page' && this.report) { this.report = null; this.reportShut = true; }       // the trip's grades were in front of it
        try { fs.writeFileSync(this.file, JSON.stringify(this.set, null, 1)); } catch (e) { this.emit('log', 'warn', 'settings not saved: ' + e.message); }
        this.emit('settings', this.settings);
    }
    turnPage(by) { const ids = PAGES.map((p) => p[0]); this.setSetting('page', ids[(ids.indexOf(this.set.page) + (by || 1) + ids.length) % ids.length]); return this.set.page; }
    resetTimer() { this.trip = { seconds: 0, driven: 0, splits: [], started: false }; }

    /* ---------- the road ---------- */
    setRoads(list, old) {
        const n = this.roads.setRoads(list); this.aroundAt = null; if (this.free) this.free.legs = null; this._pick();       // its streets have other numbers now
        // kept for the next start: the map is there before the phone has downloaded anything
        if (!old) { const g = this.gps || this.spot; this.roadsFrom = g ? [g.lon, g.lat] : null; keep(path.join(this.dir, 'streets.json'), JSON.stringify({ when: Date.now(), from: this.roadsFrom, roads: list })); }
        return n;
    }
    /** where the car was last, and the streets there */
    _remember() {
        const read = (f) => { try { return JSON.parse(fs.readFileSync(path.join(this.dir, f), 'utf8')); } catch (e) { return null; } };
        const p = read('position.json'), s = read('streets.json');
        if (p && Number.isFinite(p.lat) && Number.isFinite(p.lon)) this.spot = { lat: p.lat, lon: p.lon, heading: Number.isFinite(p.heading) ? p.heading : null };
        if (this.spot && this.spot.heading !== null) this.heading = this.spot.heading;
        if (s && s.roads) try { this.setRoads(s.roads, true); this.roadsFrom = s.from; } catch (e) { /* the phone brings new ones */ }
    }
    _keepSpot(g) {
        if (g.sim) return;                              // a pretend drive
        const now = Date.now(), was = this.kept;
        this.spot = { lat: g.lat, lon: g.lon, heading: this.heading === undefined ? null : this.heading };
        if (was && (now - was.at < 20000 || Math.abs(was.lat - g.lat) + Math.abs(was.lon - g.lon) < 0.0002)) return;
        this.kept = { at: now, lat: g.lat, lon: g.lon }; keep(path.join(this.dir, 'position.json'), JSON.stringify(this.spot));
    }
    /** the map without a route: the streets around the car, in metres from a fixed point. Sent again as the car moves on */
    _streets(now, speed) {
        const T = this.phone.track, t = T && this.gps && T.pose(), s = t ? { lat: t.lat, lon: t.lon } : this.spot; if (!s) return null;
        const far = (o) => Math.hypot((s.lon - o[0]) * Math.cos(s.lat * Math.PI / 180), s.lat - o[1]) * 111195;
        if (!this.zero || far(this.zero) > 30000) { this.zero = [s.lon, s.lat]; this.aroundAt = null; }
        const m = Math.PI / 180 * 6371000, k = Math.cos(this.zero[1] * Math.PI / 180), age = (now - this.fixAt) / 1000, fresh = !!this.gps && age < 6, h = t && t.heading !== null ? t.heading * Math.PI / 180 : this.heading === undefined || this.heading === null ? null : this.heading * Math.PI / 180;
        const go = !t && fresh && h !== null ? speed / 3.6 * Math.min(age, 2) : 0, x = (s.lon - this.zero[0]) * m * k + Math.sin(h || 0) * go, y = (s.lat - this.zero[1]) * m + Math.cos(h || 0) * go;
        if (!this.aroundAt || Math.hypot(x - this.aroundAt[0], y - this.aroundAt[1]) > 200) {
            this.aroundAt = [x, y]; let list = [];
            if (this.roads.origin) { const o = this.roads.toXY(this.zero[0], this.zero[1]); list = this.roads.near([x + o[0], y + o[1]], 900, 260).map((w) => w.map((p) => [Math.round(p[0] - o[0]), Math.round(p[1] - o[1])])); }
            this.aroundMsg = { t: 'around', id: ++this.aroundId, zero: this.zero, streets: list }; this.emit('road', this.aroundMsg);
        }
        return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, h: h === null ? null : Math.round(h * 1000) / 1000, fresh };
    }

    _route() {
        const nav = this.phone.nav;
        this.route = null; this.routeAt = Date.now(); this.caller.reset();
        if (nav.route) {
            const c = nav.route.coords, pts = Pacenotes.fromLonLat(c), line = Pacenotes.line(pts);
            const total = line.length / (nav.total || 1);               // flat metres here, great-circle metres in nav: same road, tiny difference
            const turns = (nav.route.steps || []).map((s, i) => ({ s, i, at: nav.stepAt[i] })).filter((x) => x.at !== null && TURNS.test(x.s.type))
                .map((x) => {
                    const t = { at: x.at * total, dir: /left/.test(x.s.modifier) ? -1 : /right/.test(x.s.modifier) ? 1 : 0, name: x.s.name || '' };
                    if (!ROUND.test(x.s.type)) return t;
                    const after = nav.route.steps[x.i + 1], end = after && /^exit /.test(after.type) && nav.stepAt[x.i + 1] ? nav.stepAt[x.i + 1] * total : t.at + (x.s.type === 'roundabout turn' ? 30 : 60);
                    return Object.assign(t, { round: true, end: Math.max(t.at + 10, Math.min(t.at + 300, end)), exit: Number(x.s.exit) || null });
                }).filter((x) => x.dir || x.round);
            this.route = { line, k: total, notes: Pacenotes.read(pts, turns), sides: [], start: c[0], routed: true, id: ++this.roadId };
            if (nav.progress) { this.pos = this._along(); this.lag = 0; }        // where the car is on it, now: the next position is up to a second away
        }
        this._pick();
    }

    _along() { const n = this.phone.nav; return (n.doneExact === undefined ? n.progress.done : n.doneExact) * this.route.k; }
    /**
     * A position. The car is already where its own speed took it (_tick); this corrects that a little, and only changes
     * the road when the positions leave no other explanation: one odd second mustn't turn the map or make up a bend.
     */
    _gps(g) {
        this.fixAt = Date.now(); this.gps = g;
        if (g.heading !== null && (g.speed === null || g.speed > 6)) this.heading = g.heading;
        this._keepSpot(g);
        const nav = this.phone.nav, pr = nav.progress, T = this.phone.track, since = T && g.when ? T.since(g.when) : 0;       // how far it has driven since that was measured
        if (this.route && pr && !pr.offRoute && !this.google()) {
            if (g.ok !== false) this._correct(this._along() + since * this.route.k, this.road !== this.route);
            this.free = null; this.miss = 0; this.settled = 9;
        } else if (this.road === this.route && this.route && !this.google() && pr && !this.free) { this._find(g, since); }
        else this._follow(g, since);
        this._pick();
    }
    /** the best guess moves a little towards where the GPS says; what the screen shows glides after it (_tick) */
    _correct(z, jump) {
        const e = z - this.pos;
        if (jump || !isFinite(e) || Math.abs(e) > 60) { this.pos = z; this.lag = 0; return; }
        const d = e * (Math.abs(e) > 20 ? 0.5 : 0.35); this.pos += d; this.lag -= d;
    }
    /** just off a roundabout by a way that nobody told us, or still on it? */
    _guess(at) { const f = this.free; return !!f && !!f.rounds && (f.inside || f.rounds.some((r) => !r.silent && !r.exit && at > r.at - 5 && at < r.end + 120)); }
    _hint() { return this.gmaps.active() ? this.gmaps.hint() : null; }
    _follow(g, since) {
        const f = this.free; if (!f || !f.legs || !this.roads.origin) return this._find(g, since);
        const p = this.roads.toXY(g.lon, g.lat), h = this.heading === undefined || this.heading === null ? null : this.heading * Math.PI / 180, then = this.pos - since;
        const fit = this.roads.fit(f, p, h, then), acc = Math.min(20, g.accuracy || 6), ends = this.pos > f.length - 15;
        if (g.ok === false) { if (this.miss < 5) return; }                                   // not to be believed: the car just drives on
        else {
            const fits = fit && fit.d < 12 + acc && fit.angle < 0.7 && !ends, other = h === null ? null : this.roads.match(p, h), same = other && fit && f.legs.some((l) => l.wi === other.wi && l.dir === other.dir && Math.abs(l.i - other.i) <= 1 && Math.abs(l.from - fit.at) < 80);
            // which way off a roundabout is a guess, unless the directions said so: there the first sign of another way counts
            const guess = this._guess(then), cost = fit ? fit.d + fit.angle * 25 : 99;
            if (guess && other && !same && other.cost + 5 < cost) { this._find(g, since); return; }
            if (fits) {
                this.miss = 0; this.doubt = other && !same && other.cost + 12 < fit.d + fit.angle * 25 ? this.doubt + 1 : 0;
                if (this.doubt < 4) {
                    this.settled++; this._correct(fit.at + since);
                    const hint = this._hint(), key = hint ? hint.name + '|' + hint.dir + '|' + hint.round + '|' + hint.exit : '';
                    // look further ahead when it's needed, on the same road
                    if (key !== f.key || hint && !f.turned && hint.dist < f.length - this.pos + 150 || f.length - this.pos < 700 && !f.shut) { const r = this.roads.extend(f, this.pos, hint); if (r) this._take(r, r.at, key, g); }
                    return;
                }
            } else {
                this.miss++;
                // standing still or crawling, the heading means nothing; and one position off the road isn't a turn yet
                const clear = other && !same && other.cost < 12 + acc * 0.6 && (!fit || fit.angle > 0.8 || f.inside);
                if (this.miss < (ends || clear ? 1 : 3) + (clear && !ends && !f.inside ? 1 : 0)) return;
            }
        }
        this._find(g, since);
    }
    /** which road is this? From nothing, or after leaving the one we were on */
    _find(g, since) {
        const hint = this._hint(), a = this.roads.fix({ lat: g.lat, lon: g.lon, heading: this.heading === undefined ? null : this.heading, speed: g.speed }, hint);
        this.miss = 0; this.doubt = 0;
        if (!a) { this.free = null; this.settled = 0; return; }
        const known = this.free && !this.free.legs; if (!known) this.settled = 0;
        this._take(a, Math.min(a.length, a.at + since), hint ? hint.name + '|' + hint.dir + '|' + hint.round + '|' + hint.exit : '', g);
    }
    _take(a, pos, key, g) {
        const line = Pacenotes.line(a.pts), was = this.free, shown = was && isFinite(this.pos) ? was.line.pose(Math.max(0, Math.min(was.line.length, this.pos + this.lag))) : null;
        const junctions = a.junction && !a.rounds.some((r) => r.at > a.length - 20) ? [{ at: Math.max(0, line.length - 4), dir: 0, name: '' }] : [];
        if (a.turned && a.turned.dir && !a.turned.round) junctions.push({ at: a.turned.len, dir: a.turned.dir, name: a.turned.name });
        a.rounds.forEach((r) => junctions.push(r.silent ? r : Object.assign({ round: true }, r)));
        const p = a.pts[a.pts.length - 1];
        this.free = { line, k: 1, notes: Pacenotes.read(a.pts, junctions), sides: [], routed: false, guided: this.gmaps.active(), id: ++this.roadId, end: p, street: this.roads.street(), legs: a.legs, pts: a.pts, length: a.length, turned: a.turned, rounds: a.rounds, shut: a.junction || a.length - a.at < 1100, inside: !!a.inside, key };
        this.pos = pos; this.lag = 0;
        // the picture carries on from where it was, if that's on this road too
        if (shown) { let best = null; for (let s = Math.max(0, pos - 60); s <= Math.min(line.length, pos + 60); s += 1) { const q = line.pose(s), d = Math.hypot(q[0] - shown[0], q[1] - shown[1]); if (!best || d < best.d) best = { d, s }; } if (best && best.d < 8) this.lag = best.s - pos; }
    }

    /** which road the HUD shows now */
    _pick() {
        if (this.mode === 'demo') { if (!this.demoRoad) this.demoRoad = { line: this.demo.line, k: 1, notes: this.demo.notes, sides: this.demo.road.sides, routed: true, id: ++this.roadId }; this.road = this.demoRoad; return; }
        const nav = this.phone.nav, onRoute = this.route && nav.progress && !nav.progress.offRoute && !this.google();
        this.road = onRoute ? this.route : this.free || null;
    }

    _where(now) {
        if (this.mode === 'demo') return this.demo.at;
        // no fresh position: no notes, rather than old ones. With the car's own speed it can go on for a while longer
        if (!this.road || now - this.fixAt > (this.sure ? 8000 : 4000) || !isFinite(this.pos)) return null;
        return Math.max(0, Math.min(this.road.line.length, this.pos + this.lag));
    }
    /** no position for a while: then the road says which way the car goes, not a straight line */
    _bridge(now) {
        const R = this.road, T = this.phone.track; if (!R || !T || now - this.fixAt < 1500 || now - this.fixAt > 15000 || this.miss || this.settled < 2 || !R.routed && this._guess(this.pos) || !(this.pos < R.line.length - 1)) return;
        const p = R.line.pose(this.pos), o = R.routed ? R.start : this.roads.origin; if (!o) return;
        T.put(o[1] + p[1] / 111194.93, o[0] + p[0] / 111194.93 / Math.cos(o[1] * Math.PI / 180), p[2]);
    }
    /** the car drives on between two positions, and the picture catches up with the best guess without ever going backwards */
    _drive(v, dt) {
        this.pos += v * dt; const step = Math.min(Math.abs(this.lag), v * dt * 0.5 + (v < 1 ? 0 : 0.02)); this.lag -= Math.sign(this.lag) * step;
    }

    /* ---------- 30 times a second ---------- */
    _tick() {
        const now = Date.now(), dt = Math.min(0.2, (now - this.lastTick) / 1000); this.lastTick = now; this.n++;
        let v;
        if (this.mode === 'demo') { this.demo.step(dt); v = this.demo.values(); if (this.demo.laps !== this.laps) { this.laps = this.demo.laps; this.resetTimer(); this.caller.reset(); } }
        else {
            v = Object.assign({}, this.manual);
            // sideways G only comes from the phone's GPS; the pull you feel is away from the bend
            if (this.phone.gpsFresh()) { v.gLat = -(this.phone.gLat || 0); if (typeof v.speed !== 'number' || !v.speed && !v.rpm) v.speed = this.phone.gps && this.phone.gps.speed || 0; }
        }
        this.noSpeed = typeof v.speed !== 'number'; v.speed = v.speed || 0;      // nothing measures it: the HUD shows a dash, not a number
        this.values = v;
        this.gmaps.drive(v.speed / 3.6 * dt, this.sure);
        const T = this.trip;
        if (v.speed > 4) T.started = true;
        if (T.started) { T.seconds += dt; T.driven += v.speed / 3.6 * dt; if (Math.floor(T.driven / 1000) > T.splits.length) T.splits.push(Math.round(T.seconds * 10) / 10); }
        if (this.mode !== 'demo') { if (this.phone.track) this.phone.track.step(v.speed / 3.6, now); if (this.road) this._drive(v.speed / 3.6 * (this.road.k || 1), dt); this._bridge(now); }
        const at = this._where(now), road = this.road;
        // a road that was only just found has to prove itself first, and one that the last position doesn't fit is no ground for a call
        if (at !== null && road && this.set.voice && this.n % 3 === 0 && (this.mode === 'demo' || this.settled > 0 && this.miss === 0)) {
            const say = this.caller.update({ at, speed: v.speed, notes: road.notes, timing: this.set.timing, short: this.set.calls === 'short' }, now / 1000);
            if (say) this.emit('call', say);
        }
        if (this.n % (this.quiet ? 8 : 2)) return;       // quiet: the other HUD is on, and this only feeds the phone
        if (at !== null && road && (!this.sent || this.sent.id !== road.id || at > this.sent.to - 900 && this.sent.to < road.line.length - 1 || at < this.sent.from)) this._sendRoad(at);
        else if (at === null && this.sent) { this.sent = null; this.emit('road', { t: 'road', road: null }); }
        this.warn = this.warnings.tick(process.uptime(), v, this.mode === 'demo' ? {} : this.extra, this.set);
        const f = this.frame(at); f.warn = this.warn;
        if (this.mode !== 'demo') { f.here = this._streets(now, v.speed); if (this.road && this.road.street) f.street = this.road.street; }
        this.emit('frame', f);
    }

    _sendRoad(at) {
        const L = this.road.line, a = Math.max(0, Math.floor((at - WINDOW[0]) / 5)), b = Math.min(L.pts.length, Math.ceil((at + WINDOW[1]) / 5) + 1), r = (n) => Math.round(n * 10) / 10;
        if (!this.road.routed && this.road.legs !== undefined) this.road.sides = this.roads.near(L.pose(at + 300), 1000);
        // the map's side roads come from the phone's download, which has its own zero point
        if (this.road.start && this.roads.origin) { const o = this.roads.toXY(this.road.start[0], this.road.start[1]), p = L.pose(at + 300); this.road.sides = this.roads.near([p[0] + o[0], p[1] + o[1]], 1000).map((s) => s.map((q) => [q[0] - o[0], q[1] - o[1]])); }
        const from = a * 5, to = (b - 1) * 5;
        this.sent = { id: this.road.id, from, to };
        this.roadMsg = { t: 'road', road: { id: this.road.id, from, routed: this.road.routed, guided: !!this.road.guided, ends: b >= L.pts.length, length: L.length,
            pts: L.pts.slice(a, b).map((p) => [r(p[0]), r(p[1])]),
            notes: this.road.notes.filter((n) => n.end > from && n.at < to).map((n) => ({ at: r(n.at), end: r(n.end), dir: n.dir, grade: n.grade, radius: r(n.radius), hairpin: n.hairpin, junction: n.junction, round: n.round, exit: n.exit, name: n.name, mods: n.mods, gap: n.gap })),
            sides: this.road.sides.map((s) => s.map((p) => [Math.round(p[0]), Math.round(p[1])])) } };
        this.emit('road', this.roadMsg);
    }

    /** Google Maps' directions or a route of our own? Whichever was started last */
    google() { return this.gmaps.active() && (!this.phone.nav.route || this.gmaps.began > (this.routeAt || 0)); }
    /** the next notes in words, for the phone's Drive screen: [{ at: metres from here, dir: -1|1|0, grade, text }] */
    ahead(n) {
        const at = this._where(Date.now()); if (at === null || !this.road) return [];
        return this.road.notes.filter((x) => x.at > at - 5).slice(0, n).map((x) => ({ at: Math.max(0, Math.round((x.at - at) * (this.road.k || 1))), dir: x.dir, grade: x.grade, hairpin: !!x.hairpin, junction: !!x.junction, round: !!x.round, exit: x.exit || null, mods: x.mods || [] }));
    }
    frame(at) {
        const v = this.values, r = (x, d) => (typeof x === 'number' && isFinite(x) ? Math.round(x * 10 ** d) / 10 ** d : null), T = this.trip;
        const f = { t: 'rally', page: this.set.page, gearbox: this.set.gearbox, redline: this.set.redline, coolantMax: this.set.coolantMax, oilMax: this.set.oilMax,
            // shown as the car's own speedometer reads it; everything that counts (distance, notes, trips) uses the real figure
            speed: this.noSpeed ? null : r(v.speed * (1 + this.set.speedTrim / 100), 1), rpm: r(v.rpm, 0), gear: v.gear || 0, boost: r(v.boost, 2), coolant: r(v.coolant, 0), oil: r(v.oil, 0), iat: r(v.iat, 0), gLong: r(v.gLong, 2), gLat: r(v.gLat, 2),
            at: r(at, 1), seconds: r(T.seconds, 1), driven: Math.round(T.driven), splits: T.splits.slice(-3), splitCount: T.splits.length, gps: this.phone.gpsFresh() };
        if (this.report) f.report = this.report;
        if (this.mode === 'demo' && !this.gmaps.active()) {
            const j = this.demo.road.junctions[0], left = Math.max(0, this.demo.road.length - at);
            f.routed = true; f.left = Math.round(left); f.eta = Date.now() + left / 17 * 1000;
            f.turn = j.at > at ? { dist: Math.round(j.at - at), step: { type: 'turn', modifier: 'right' }, name: j.name } : { dist: Math.round(left), step: { type: 'arrive' }, name: 'Destination' };
        } else {
            const p = !this.google() && this.phone.nav.route && this.phone.nav.progress;
            f.routed = !!p;
            if (!p && this.gmaps.active()) {
                f.google = true; f.left = this.gmaps.left(); f.etaText = this.gmaps.now.eta; f.turn = this.gmaps.turn(); if (f.turn && this.gmaps.old()) f.turn.old = true;
                if (f.turn && f.turn.dist !== null) f.turn.dist = Math.round(f.turn.dist);
            }
            if (p) {
                f.left = p.left; f.eta = p.eta; f.offRoute = p.offRoute; f.arrived = p.arrived;
                if (p.next) f.turn = { dist: p.next.distance, step: { type: p.next.type, modifier: p.next.modifier, exit: p.next.exit }, name: p.next.type === 'arrive' ? (this.phone.nav.route.dest || {}).name || 'Destination' : p.next.name };
            }
        }
        return f;
    }
}
module.exports = { Rally, PAGES };
