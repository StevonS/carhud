'use strict';
/**
 * Records every drive: once a second everything the car and the phone say, as one line of JSON, so pulling the key
 * loses a few seconds at most. ~/.carhud/trips/<id>.jsonl while driving, .jsonl.gz afterwards, <id>.json the summary.
 *
 * A trip starts when the engine runs (or, without the OBD cable, when the phone's GPS moves) and ends after two minutes
 * of neither. Time is counted on the Pi's uptime, because the Pi has no clock of its own: the phone tells it the date.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { PIDS } = require('./obd/pids');
const { haversine } = require('./phone/nav');
const { care } = require('./care');
const { Grader, grade, VERSION: GRADES } = require('./grades');

const END_AFTER = 120, END_GPS = 300, WRITE_EVERY = 5, RESUME = 300, PARKED = 120, SHORTEST = 300;        // seconds, seconds, seconds, metres
const ROOM = 300e6;                                                         // bytes that stay free on the card
const OBD = Object.values(PIDS).map((p) => [p.name === 'pedal' ? 'pedalRaw' : p.name, p.label, p.unit, p.name]).filter((k) => !['speed', 'lambda34'].includes(k[0]));
/** key, label, unit; `how` joins several seconds into one point: the mean unless it says otherwise */
const KEYS = [
    { key: 'speed', label: 'Speed', unit: 'km/h' }, { key: 'dist', label: 'Distance', unit: 'km', how: 'last' },
    ...OBD.map(([key, label, unit]) => (key === 'mil' ? { key, label, unit, how: 'last', hide: true } : { key, label, unit })),
    { key: 'volts', label: 'Battery (at the OBD port)', unit: 'V' }, { key: 'boost', label: 'Boost', unit: 'bar' }, { key: 'pedal', label: 'Accelerator', unit: '%' },
    { key: 'afr', label: 'Air-fuel ratio', unit: ':1' }, { key: 'burn', label: 'Fuel use', unit: 'L/h' }, { key: 'fuelUsed', label: 'Fuel used', unit: 'L', how: 'last' },
    { key: 'torque', label: 'Torque', unit: 'Nm' }, { key: 'gear', label: 'Gear', unit: '', how: 'last' },
    { key: 'gLong', label: 'Accelerating / braking', unit: 'g' }, { key: 'gLat', label: 'Cornering', unit: 'g' },
    { key: 'lat', label: 'Latitude', unit: '°', how: 'last' }, { key: 'lon', label: 'Longitude', unit: '°', how: 'last' }, { key: 'alt', label: 'Elevation', unit: 'm' },
    { key: 'gpsSpeed', label: 'GPS speed', unit: 'km/h' }, { key: 'heading', label: 'Heading', unit: '°', how: 'last' }, { key: 'accuracy', label: 'GPS accuracy', unit: 'm' },
    { key: 'speedTop', label: 'Speed, highest that second', unit: 'km/h', how: 'max' }, { key: 'rpmTop', label: 'Engine speed, highest that second', unit: 'rpm', how: 'max' },
    { key: 'boostTop', label: 'Boost, highest that second', unit: 'bar', how: 'max' }, { key: 'gUp', label: 'Hardest acceleration that second', unit: 'g', how: 'max' },
    { key: 'gDown', label: 'Hardest braking that second', unit: 'g', how: 'min' }, { key: 'gSide', label: 'Hardest cornering that second', unit: 'g', how: 'max' },
];
const DIGITS = { lat: 6, lon: 6, dist: 3, fuelUsed: 4, rpm: 0, rpmTop: 0, heading: 0, alt: 1, lambda: 3, lambdaCmd: 3, afr: 2 };
const isNum = (x) => typeof x === 'number' && isFinite(x);
const round = (x, d) => (isNum(x) ? Math.round(x * 10 ** d) / 10 ** d : null);
const bootId = () => { try { return fs.readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim(); } catch (e) { return 'boot' + Math.round(Date.now() / 1000 - os.uptime()); } };

class Trips {
    constructor(dir, opts) {
        opts = opts || {};
        this.dir = dir; this.log = opts.log || (() => {}); this.version = opts.version || '';
        this.up = opts.up || (() => Number(process.hrtime.bigint() / 1000000n) / 1000);      // seconds since the Pi started, whatever happens to its clock
        this.date = opts.date || Date.now; this.boot = opts.boot || bootId();
        this.synced = opts.synced || (() => fs.existsSync('/run/systemd/timesync/synchronized'));
        this.offset = 0; this.sure = false;                    // what the phone's clock says minus ours
        this.now = null; this.idle = 0; this.last = null; this.full = false; this.busy = Promise.resolve();
        fs.mkdirSync(dir, { recursive: true });
        this.all = new Map();
        for (const f of fs.readdirSync(dir)) if (/^[a-z0-9-]+\.json$/.test(f) && f !== 'baseline.json') try { const s = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); this.all.set(s.id, s); } catch (e) { /* half written: made again below */ }
        this.limits = opts.limits || (() => ({})); this.rated = opts.rated || { city: 12.7, highway: 9.4, boost: 0.83 };
        this.since = 0; try { this.since = JSON.parse(fs.readFileSync(path.join(dir, 'baseline.json'), 'utf8')).since || 0; } catch (e) { /* never reset */ }
        this.ended = null;
        this.ready = this._leftovers(); this.ready.then(() => this._regrade()).catch((e) => this.log('warn', 'trip grades: ' + e.message));
    }
    file(id, ext) { if (!/^[a-z0-9-]{1,60}$/.test(String(id))) throw new Error('no such trip'); return path.join(this.dir, id + ext); }

    /** trips that never got to end: the key was pulled, or the HUD was updated */
    async _leftovers() {
        for (const f of fs.readdirSync(this.dir)) {
            const m = /^([a-z0-9-]+)\.jsonl(\.gz)?$/.exec(f); if (!m || this.all.has(m[1]) && m[2]) continue;
            try {
                const s = await this._sum(m[1]);
                if (!m[2] && s.boot === this.boot && this.up() - (s.up0 + s.last) < RESUME && !this.now) {
                    this.now = Object.assign(this._blank(), { id: s.id, up0: s.up0, start: s.start, sure: s.clock, name: s.name, dist: s.dist, fuel: s.fuel || 0, hasFuel: s.fuel !== null, est: s.fuelEst, moved: this.up(), at: s.last, wrote: s.last, lines: ['', JSON.stringify({ e: 'keys', keys: KEYS.map((k) => k.key) })], grader: s.grader });
                    this.log('info', 'trip: carrying on after a restart');
                } else { s.grades = this._grade(s.m, s); await this._keep(s, !m[2]); }
            } catch (e) { if (e.message === 'empty') { fs.rmSync(path.join(this.dir, f), { force: true }); continue; } this.log('warn', 'trip ' + m[1] + ' can\'t be read: ' + e.message); }
        }
    }

    /* ---------- the date ---------- */
    wall() { return this.date() + this.offset; }
    /** the phone's time, in ms */
    clock(ms) {
        ms = Number(ms); if (!(ms > 1.7e12 && ms < 4e12)) return;
        if (this.sure && Math.abs(ms - this.wall()) < 5000) return;
        this.offset = ms - this.date(); this._dated();
    }
    _dated() {
        this.sure = true; const boot = this.wall() - this.up() * 1000, t = this.now;
        if (t && (!t.sure || Math.abs(t.start - (boot + t.up0 * 1000)) > 5000)) { t.start = Math.round(boot + t.up0 * 1000); t.sure = true; t.lines.push(JSON.stringify({ e: 'clock', start: t.start })); }
        for (const s of this.all.values()) if (!s.clock && s.boot === this.boot) { s.start = Math.round(boot + s.up0 * 1000); s.clock = true; this._write(s); }
    }

    /* ---------- recording: called ten times a second ---------- */
    /** v: { live: the car answers, obd: its fresh readings, hud: worked-out values, gps: a fresh fix or null, gLat } */
    tick(v) {
        const up = this.up(), dt = this.last === null ? 0 : Math.min(1, up - this.last); this.last = up;
        this.n = (this.n || 0) + 1; if (!this.sure && this.n % 50 === 1 && this.synced()) this._dated();
        const o = v.obd || {}, h = v.hud || {}, g = v.gps, byCar = v.live && isNum(o.rpm);
        const speed = byCar && isNum(o.speed) ? o.speed : g && isNum(g.speed) ? g.speed : null;
        const on = byCar ? o.rpm > 300 || speed > 3 : !!g && speed > 8;
        let t = this.now;
        if (!t) {
            this.idle = on ? this.idle + dt : 0;
            if (this.idle < (byCar ? 1 : 5) || this._noRoom()) return;
            t = this._begin(up);
        }
        if (on || byCar && speed > 0) { t.moved = up; t.car = byCar; }
        if (byCar && isNum(o.speed)) t.v = o.speed;
        t.rolling = !!g && g.speed > 5;
        // no cable and the phone was gone for a bit: at least the straight line in between
        if (g) { if (!byCar && t.fix && up - t.fix.up > 4) t.dist += haversine([t.fix.lon, t.fix.lat], [g.lon, g.lat]); t.fix = { lat: g.lat, lon: g.lon, up }; }
        if (isNum(speed)) {
            t.dist += speed / 3.6 * dt; t.top.speedTop = Math.max(t.top.speedTop || 0, speed); this._launch(t, speed, up);
        }
        if (byCar && isNum(h.burn)) { t.fuel += h.burn * dt / 3600; t.hasFuel = true; if (!isNum(o.fuelRate)) t.est = true; }
        const top = (k, x, f) => { if (isNum(x)) t.top[k] = t.top[k] === undefined ? x : f(t.top[k], x); };
        if (byCar) { top('rpmTop', o.rpm, Math.max); top('boostTop', h.boost, Math.max); }
        const gLong = byCar ? h.gLong : g ? v.gLong : null, gLat = g ? v.gLat : null;
        top('gUp', gLong, Math.max); top('gDown', gLong, Math.min); if (isNum(gLat)) top('gSide', Math.abs(gLat), Math.max);
        if (up - t.up0 >= t.at + 1) {
            t.at = Math.max(t.at + 1, Math.floor(up - t.up0));
            const r = Object.assign({}, t.top, { speed, dist: t.dist / 1000, gLong, gLat });
            if (byCar) {
                OBD.forEach(([k, , , from]) => { r[k] = o[from]; }); if (!isNum(r.lambda)) r.lambda = o.lambda34;
                Object.assign(r, { volts: o.volts, boost: h.boost, pedal: h.pedal, afr: h.afr, burn: h.burn, torque: h.torque, gear: h.gear, fuelUsed: t.hasFuel ? t.fuel : null });
            }
            if (g) Object.assign(r, { lat: g.lat, lon: g.lon, alt: g.alt, gpsSpeed: g.speed, heading: g.heading, accuracy: g.accuracy });
            t.lines.push('[' + [round(up - t.up0, 1)].concat(KEYS.map((k) => { const x = round(r[k.key], DIGITS[k.key] === undefined ? 2 : DIGITS[k.key]); return x === null ? '' : x; })).join(',') + ']');
            t.top = {}; t.row = r; t.grader.row(Object.assign({ t: round(up - t.up0, 1) }, r));
            if (t.at - t.wrote >= WRITE_EVERY) { t.wrote = t.at; this._flush(t); }
        }
        if (up - t.moved > (t.car ? END_AFTER : END_GPS)) this.end();
    }
    _blank() { return { dist: 0, fuel: 0, hasFuel: false, est: false, at: 0, wrote: 0, lines: [], top: {}, row: {}, calls: 0, launch: null, grader: new Grader(this.limits()) }; }
    _begin(up) {
        const start = Math.round(this.wall()), id = new Date(start).toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-') + '-' + Math.random().toString(36).slice(2, 6);
        const t = this.now = Object.assign(this._blank(), { id, up0: up, start, sure: this.sure, moved: up, name: '' });
        t.lines.push(JSON.stringify({ v: 1, id, start, clock: t.sure, boot: this.boot, up0: round(up, 1), hud: this.version, keys: KEYS.map((k) => k.key) }));
        this.idle = 0; this._flush(t); this.log('info', 'trip: recording'); return t;
    }
    /** standstill to 50 and 100 km/h, to a tenth or two: the car reports whole km/h a few times a second */
    _launch(t, speed, up) {
        const L = t.launch;
        if (speed < 1) { t.launch = { at: up, last: 0, lastUp: up, done: {} }; return; }
        if (!L) return;
        // let go, or a jump no car makes (a reading went missing): not a run
        if (speed < L.last - 3 || speed - L.last > 3 + 60 * (up - L.lastUp) || speed - L.last > 25) { t.launch = null; return; }
        [50, 100].forEach((k) => { if (!L.done[k] && speed >= k && L.last < k) { L.done[k] = true; t.lines.push(JSON.stringify({ e: 'run', to: k, s: round(L.lastUp + (up - L.lastUp) * (k - L.last) / (speed - L.last) - L.at, 1), at: Math.round(up - t.up0) })); } });
        if (speed !== L.last) { L.last = speed; L.lastUp = up; }
        if (up - L.at > 60) t.launch = null;
    }
    called() { if (this.now) this.now.calls++; }
    _noRoom() {
        let free = Infinity; try { const s = fs.statfsSync(this.dir); free = s.bavail * s.bsize; } catch (e) { /* older Node: can't tell */ }
        const full = free < ROOM; if (full && !this.full) this.log('warn', 'trip: not recorded, the memory card is nearly full (delete some trips)');
        this.full = full; return full;
    }
    /** on the card now, not when Linux gets round to it: the power goes with the key */
    _flush(t) {
        const text = t.lines.splice(0).join('\n') + '\n'; if (text === '\n') return;
        this.busy = this.busy.then(() => new Promise((ok) => {
            fs.open(this.file(t.id, '.jsonl'), 'a', (e, fd) => {
                if (e) { this.log('warn', 'trip: can\'t write: ' + e.message); return ok(); }
                fs.write(fd, text, (e2) => { if (e2) this.log('warn', 'trip: can\'t write: ' + e2.message); fs.fsync(fd, () => fs.close(fd, () => ok())); });
            });
        }));
    }
    async end() {
        const t = this.now; if (!t) return null;
        this.now = null; this.idle = 0; t.lines.push(JSON.stringify({ e: 'calls', n: t.calls })); this._flush(t); await this.busy;
        const s = await this._sum(t.id); if (t.name) s.name = t.name;
        s.grades = this._grade(s.m, s); const kept = await this._keep(s, true); if (kept) this.ended = { id: s.id, up: this.up(), car: !!t.car }; return kept;
    }
    /* ---------- grades ---------- */
    /** against the trips before it, back to when the car was last changed */
    _grade(m, s) {
        const before = Array.from(this.all.values()).filter((x) => x.id !== s.id && x.m && x.start < s.start && x.start >= this.since).sort((a, b) => b.start - a.start).map((x) => x.m);
        return grade(m, before, Object.assign({}, this.rated, this.since ? { boost: null } : {}), this.limits());      // a changed car isn't held to the stock boost
    }
    /** trips from before there were grades, or before the rules changed: oldest first, so each is held against its own past */
    async _regrade() {
        const todo = Array.from(this.all.values()).filter((s) => !s.grades || s.grades.v !== GRADES).sort((a, b) => a.start - b.start);
        for (const s of todo) { try { s.m = (await this._sum(s.id)).m; if (!this.all.has(s.id)) continue; s.grades = this._grade(s.m, s); this._write(s); } catch (e) { this.log('warn', 'trip ' + s.id + ' can\'t be graded: ' + e.message); } }
        if (todo.length) this.log('info', 'trips: graded ' + todo.length);
    }
    care() { return care(Array.from(this.all.values()).filter((s) => s.m).sort((a, b) => b.start - a.start).map((s) => s.m)); }
    /** the car was changed (a tune, new parts): what's normal starts again from here */
    baseline() { this.since = Math.round(this.wall()); fs.writeFileSync(path.join(this.dir, 'baseline.json'), JSON.stringify({ since: this.since })); }
    /** engine off and standing. A cable that comes loose on the road looks much the same: then the last speed wasn't 0, or the phone still moves */
    _off(t, secs) { return !!t.car && this.up() - t.moved > secs && !(t.v > 3) && !t.rolling; }
    /** the current trip, or the last one, in a few words: for the phone's notification and the HUD */
    report() {
        const t = this.now; let s, g, final;
        if (t) { if (t.dist < SHORTEST) return null; s = { id: t.id, dist: t.dist, duration: t.at, start: t.start, clock: t.sure, name: t.name }; if (!t.graded || t.at - t.graded.at >= 5) t.graded = { at: t.at, g: this._grade(t.grader.m, s) }; g = t.graded.g; final = this._off(t, 3); }
        else { s = Array.from(this.all.values()).sort((a, b) => b.start - a.start)[0]; if (!s || !s.grades) return null; g = s.grades; final = true; }
        if (final && g.mark === null) return null;                                                   // too short to say anything
        const mins = Math.max(1, Math.round(s.duration / 60));
        return { id: s.id, final, driving: !!t && !final, age: s.clock ? Math.max(0, Math.round((this.wall() - s.start) / 1000 - s.duration)) : null, mark: g.mark, grade: g.grade || '', km: round(s.dist / 1000, 1), time: mins < 60 ? mins + ' min' : Math.floor(mins / 60) + ' h ' + mins % 60 + ' min',
            items: g.items.filter((i) => i.mark !== null).map((i) => ({ name: i.name, grade: i.grade, mark: i.mark })), alerts: g.alerts, tip: g.tip };
    }
    /** what the HUD shows after you switch the engine off, for as long as the Pi has power, up to two minutes */
    parked() {
        const t = this.now, up = this.up();
        if (t) { const off = up - t.moved; return this._off(t, 1.5) && off < PARKED && t.grader.m.dist >= 1 ? this.report() : null; }
        const e = this.ended; return e && !e.car && up - e.up < 60 ? this.report() : null;                 // without the cable: once the trip has ended
    }
    /** the HUD stops (an update, a restart): the trip carries on when it's back */
    stop() { const t = this.now; this.now = null; if (t && t.lines.length) try { fs.appendFileSync(this.file(t.id, '.jsonl'), t.lines.join('\n') + '\n'); } catch (e) { /* lost */ } }

    async _keep(s, pack) {
        if (s.dist < SHORTEST) { ['.jsonl', '.jsonl.gz', '.json'].forEach((x) => fs.rmSync(this.file(s.id, x), { force: true })); this.all.delete(s.id); this.log('info', 'trip: under ' + SHORTEST + ' m, not kept'); return null; }
        if (pack) {
            const raw = this.file(s.id, '.jsonl');
            await new Promise((ok, no) => fs.createReadStream(raw).on('error', no).pipe(zlib.createGzip()).pipe(fs.createWriteStream(raw + '.part')).on('error', no).on('finish', ok));
            fs.renameSync(raw + '.part', raw + '.gz'); fs.rmSync(raw);
        }
        this.all.set(s.id, s); this._write(s); this.log('info', 'trip: saved, ' + (s.dist / 1000).toFixed(1) + ' km'); return s;
    }
    _write(s) { this.rev = (this.rev || 0) + 1; const f = this.file(s.id, '.json'); fs.writeFileSync(f + '.part', JSON.stringify(s)); fs.renameSync(f + '.part', f); }

    /* ---------- reading ---------- */
    /** every line of a trip, a few hundred at a time so that the HUD keeps moving meanwhile */
    async _read(id, row, event) {
        let f = this.file(id, '.jsonl.gz'), b;
        if (fs.existsSync(f)) b = await new Promise((ok, no) => fs.readFile(f, (e, d) => (e ? no(e) : zlib.gunzip(d, (e2, x) => (e2 ? no(e2) : ok(x))))));
        else { f = this.file(id, '.jsonl'); if (!fs.existsSync(f)) throw new Error('no such trip'); await this.busy; b = await fs.promises.readFile(f); }
        const lines = b.toString().split('\n'); let keys = null, filled = 0;
        // where the phone was while the line was down (fill() below): these lines come after the rows they belong to
        const later = new Map(); if (b.includes('{"e":"gps"')) for (const l of lines) if (l.startsWith('{"e":"gps"')) try { JSON.parse(l).fix.forEach((x) => later.set(Math.round(x[0]), x)); } catch (e) { /* cut off */ }
        for (let i = 0; i < lines.length; i++) {
            if (i % 400 === 399) await new Promise((ok) => setImmediate(ok));
            const l = lines[i]; if (!l) continue;
            if (l[0] === '{') { let e; try { e = JSON.parse(l); } catch (x) { continue; } if (e.keys) keys = e.keys; event(e); continue; }
            if (!keys || l[0] !== '[' || l[l.length - 1] !== ']') continue;                   // cut off when the power went
            const c = l.slice(1, -1).split(','), r = { t: Number(c[0]) }; if (c.length !== keys.length + 1) continue;
            for (let k = 0; k < keys.length; k++) r[keys[k]] = c[k + 1] === '' ? null : Number(c[k + 1]);
            if (later.size && r.lat === null) {
                const n = Math.round(r.t), x = later.get(n) || later.get(n - 1) || later.get(n + 1);
                if (x) { [r.lat, r.lon, r.accuracy, r.gpsSpeed, r.heading, r.alt] = x.slice(1); if (r.speed === null) r.speed = r.gpsSpeed; filled++; }
            }
            row(r);
        }
        if (!keys) throw new Error('empty');
        return filled;
    }
    /**
     * fixes the phone took while the HUD couldn't hear it: [[its clock in ms, lat, lon, accuracy, km/h, heading, height], ...].
     * They go into the trips they belong to, also ones from other days. Sent twice does no harm.
     */
    async fill(fixes) {
        const good = (Array.isArray(fixes) ? fixes : []).filter((x) => Array.isArray(x) && x[0] > 1.7e12 && x[0] < 4e12 && Math.abs(x[1]) <= 90 && Math.abs(x[2]) <= 180).slice(0, 5000), used = new Set(); let filled = 0;
        const cut = (start, last) => good.filter((x) => { const t = (x[0] - start) / 1000; if (t < -1 || t > last + 2) return false; used.add(x); return true; }).map((x) => [round((x[0] - start) / 1000, 1), round(x[1], 6), round(x[2], 6), round(x[3], 1), round(x[4], 1), round(x[5], 0), round(x[6], 1)]);
        const t = this.now; if (t && t.sure) { const f = cut(t.start, this.up() - t.up0); if (f.length) { t.lines.push(JSON.stringify({ e: 'gps', fix: f })); this._flush(t); await this.busy; filled += f.length; } }
        for (const s of Array.from(this.all.values())) {
            if (!s.clock) continue; const f = cut(s.start, s.last); if (!f.length) continue;
            const gz = this.file(s.id, '.jsonl.gz'); if (!fs.existsSync(gz)) continue;
            // a gzip file may have several parts, so the trip itself isn't packed again. On the card before the old one goes
            const h = await fs.promises.open(gz + '.part', 'w'); try { await h.writeFile(Buffer.concat([await fs.promises.readFile(gz), zlib.gzipSync(JSON.stringify({ e: 'gps', fix: f }) + '\n')])); await h.sync(); } finally { await h.close(); }
            if (!this.all.has(s.id)) { fs.rmSync(gz + '.part', { force: true }); continue; } fs.renameSync(gz + '.part', gz);
            const n = await this._sum(s.id); if (!this.all.has(s.id)) continue; if (n.fixes === (s.fixes || 0)) continue;
            filled += n.fixes - (s.fixes || 0); n.name = s.name; n.start = s.start; n.clock = true; n.grades = this._grade(n.m, n); this.all.set(s.id, n); this._write(n);
        }
        return { filled, used: used.size };
    }
    async _sum(id) {
        const s = { id, name: '', start: 0, clock: false, boot: '', up0: 0, duration: 0, last: 0, moving: 0, dist: 0, stops: 0, climb: null, fuel: null, fuelEst: false, runs: {}, calls: 0, stats: {}, preview: [] };
        const grader = new Grader(this.limits()); const track = []; let prev = null, still = 0, low = null, climb = 0, smooth = null;
        s.fixes = await this._read(id, (r) => {
            grader.row(r); const dt = prev ? Math.min(5, r.t - prev.t) : 0; s.last = r.t; if (r.rpm > 300 || r.speed > 1) s.duration = r.t; if (isNum(r.dist)) s.dist = r.dist * 1000;
            if (r.speed > 1) { s.moving += dt; still = 0; } else if (isNum(r.speed)) { still += dt; if (still >= 3 && still - dt < 3 && s.dist > 20) s.stops++; }
            if (isNum(r.fuelUsed)) { s.fuel = r.fuelUsed; if (!isNum(r.fuelRate)) s.fuelEst = true; }
            KEYS.forEach(({ key }) => { const x = r[key]; if (!isNum(x)) return; const a = s.stats[key] || (s.stats[key] = { min: x, max: x, sum: 0, n: 0 }); a.min = Math.min(a.min, x); a.max = Math.max(a.max, x); a.sum += x; a.n++; });
            if (isNum(r.lat)) { if (!track.length || haversine(track[track.length - 1], [r.lon, r.lat]) > 15) track.push([r.lon, r.lat]); }
            // GPS height wanders by metres: smooth it, and only count a climb of 6 m or more
            if (isNum(r.alt)) { smooth = smooth === null ? r.alt : smooth + (r.alt - smooth) * 0.1; if (low === null || smooth < low) low = smooth; else if (smooth - low > 6) { climb += smooth - low; low = smooth; } s.climb = Math.round(climb); }
            prev = r;
        }, (e) => {
            if (e.v) Object.assign(s, { start: e.start, clock: !!e.clock, boot: e.boot, up0: e.up0, hud: e.hud });
            else if (e.e === 'clock') { s.start = e.start; s.clock = true; }
            else if (e.e === 'name') s.name = e.name;
            else if (e.e === 'run') { if (!s.runs[e.to] || e.s < s.runs[e.to]) s.runs[e.to] = e.s; }
            else if (e.e === 'calls') s.calls = e.n;
        });
        Object.keys(s.stats).forEach((k) => { const a = s.stats[k], d = DIGITS[k] === undefined ? 2 : DIGITS[k]; s.stats[k] = { min: a.min, max: a.max, avg: round(a.sum / a.n, d) }; });
        ['lat', 'lon', 'dist', 'fuelUsed', 'heading', 'gear', 'mil'].forEach((k) => delete s.stats[k]);
        if (s.fuel !== null) s.fuel = round(s.fuel, 3);
        s.m = grader.m; Object.defineProperty(s, 'grader', { value: grader });
        s.dist = Math.round(s.dist); s.moving = Math.round(s.moving);
        // a small outline for the list: east-west shrinks with latitude
        if (track.length > 2) { const c = Math.cos(track[0][1] * Math.PI / 180), p = track.map((q) => [(q[0] - track[0][0]) * c * 1e5, (q[1] - track[0][1]) * 1e5]), n = 70; s.preview = p.filter((q, i) => i === p.length - 1 || i % Math.ceil(p.length / n) === 0).map((q) => q.map(Math.round)); }
        return s;
    }

    list() { return { trips: Array.from(this.all.values()).map((s) => Object.assign({}, s, { stats: undefined, m: undefined, grades: s.grades && { mark: s.grades.mark, grade: s.grades.grade, alerts: s.grades.alerts.length }, max: s.stats.speedTop && s.stats.speedTop.max })).sort((a, b) => b.start - a.start), now: this.state(), full: this.full, rev: this.revision() }; }
    /** changes whenever the list does, so the app knows when to read it again */
    revision() { return this.boot.slice(0, 8) + '-' + process.pid + '-' + (this.rev || 0); }
    /** the trip being driven */
    state() {
        const t = this.now; if (!t) return null; const r = t.row;
        return { id: t.id, start: t.start, clock: t.sure, duration: Math.round(t.at), dist: Math.round(t.dist), fuel: t.hasFuel ? round(t.fuel, 2) : null, fuelEst: t.est, speed: r.speed === undefined ? null : r.speed, car: isNum(r.rpm), gps: isNum(r.lat) };
    }
    /** a trip for the screen: up to `points` steps, each value joined the way it should be */
    async get(id, points) {
        points = Math.max(50, Math.min(2000, Number(points) || 700));
        const s = this.all.get(id) || await this._sum(id), rows = [], events = [];
        const live = !!(this.now && this.now.id === id);
        await this._read(id, (r) => { if (live || r.t <= s.duration + 2) rows.push(r); }, (e) => { if (e.e === 'run') events.push(e); });
        const step = Math.max(1, rows.length / points), n = Math.min(points, rows.length), cols = {}, t = [], bins = [];
        for (let i = 0; i < n; i++) { const a = rows.slice(Math.floor(i * step), Math.max(Math.floor(i * step) + 1, Math.floor((i + 1) * step))); bins.push(a); t.push(a[a.length - 1].t); }
        KEYS.forEach(({ key, how }) => {
            if (key === 'lat' || key === 'lon' || key === 'mil' || !rows.some((r) => isNum(r[key]))) return;
            const d = DIGITS[key] === undefined ? 2 : DIGITS[key];
            cols[key] = bins.map((a) => { const x = a.map((r) => r[key]).filter(isNum); if (!x.length) return null; return round(how === 'last' ? x[x.length - 1] : how === 'max' ? Math.max(...x) : how === 'min' ? Math.min(...x) : x.reduce((p, q) => p + q, 0) / x.length, d); });
        });
        const track = [], every = Math.max(1, Math.floor(rows.length / 2000)), bands = [], gg = [];
        rows.forEach((r, i) => {
            if (isNum(r.lat) && (i % every === 0 || i === rows.length - 1)) track.push([round(r.lat, 5), round(r.lon, 5), Math.min(n - 1, Math.floor(i / step))]);
            if (r.speed > 1) { const b = Math.floor(r.speed / 10); bands[b] = (bands[b] || 0) + (i ? Math.min(5, r.t - rows[i - 1].t) : 1); }
            if (isNum(r.gLat) && isNum(r.gLong) && r.speed > 5 && i % Math.max(1, Math.floor(rows.length / 900)) === 0) gg.push([round(r.gLat, 2), round(r.gLong, 2)]);
        });
        const grades = live ? this._grade(this.now.grader.m, { id, start: this.now.start }) : s.grades || null;
        return { summary: Object.assign({}, s, { m: undefined, grades: undefined }), grades, live, t, cols, track, bands: Array.from(bands, (x) => Math.round(x || 0)), gg, events, keys: KEYS.filter((k) => cols[k.key]) };
    }
    async csv(id) {
        const s = this.all.get(id) || await this._sum(id), out = ['time,seconds,' + KEYS.map((k) => '"' + k.label + (k.unit ? ' (' + k.unit + ')' : '') + '"').join(',')];
        await this._read(id, (r) => out.push((s.clock ? new Date(s.start + r.t * 1000).toISOString() : '') + ',' + r.t + ',' + KEYS.map((k) => (isNum(r[k.key]) ? r[k.key] : '')).join(',')), () => {});
        return out.join('\n') + '\n';
    }
    async gpx(id) {
        const s = this.all.get(id) || await this._sum(id), esc = (x) => String(x).replace(/[&<>"]/g, (c) => '&#' + c.charCodeAt(0) + ';'), p = [];
        await this._read(id, (r) => { if (isNum(r.lat)) p.push('<trkpt lat="' + r.lat + '" lon="' + r.lon + '">' + (isNum(r.alt) ? '<ele>' + r.alt + '</ele>' : '') + (s.clock ? '<time>' + new Date(s.start + r.t * 1000).toISOString() + '</time>' : '') + '</trkpt>'); }, () => {});
        if (!p.length) throw new Error('this trip has no GPS: the phone wasn\'t sharing its location');
        return '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="RallyHUD" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>' + esc(s.name || 'Trip') + '</name><trkseg>\n' + p.join('\n') + '\n</trkseg></trk></gpx>\n';
    }
    rename(id, name) {
        name = String(name || '').trim().slice(0, 60);
        if (this.now && this.now.id === id) { this.now.name = name; this.now.lines.push(JSON.stringify({ e: 'name', name })); return; }
        const s = this.all.get(id); if (!s) throw new Error('no such trip'); s.name = name; this._write(s);
    }
    remove(id) {
        if (this.now && this.now.id === id) throw new Error('this trip is still being recorded');
        if (!this.all.has(id)) throw new Error('no such trip');
        this.rev = (this.rev || 0) + 1; this.all.delete(id); ['.json', '.jsonl.gz', '.jsonl'].forEach((x) => fs.rmSync(this.file(id, x), { force: true }));
    }
}
module.exports = { Trips, KEYS };
