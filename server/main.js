'use strict';
/**
 * RallyHUD server: runs the HUD you chose (the rally one or the Evangelion one), sends it to the displays, reads the car over OBD-II,
 * and serves the control panel (/), the HUD display (/hud) and the second-screen desk (/desk/).
 *
 *   node server/main.js            (as the carhud service does)
 *   CARHUD_CONF=./my.conf node server/main.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const zlib = require('zlib');
const { spawn, execFile } = require('child_process');

const config = require('./config');
const ws = require('./ws');
const { Rally, PAGES } = require('./rally');
const { Voice } = require('./voice');
const { EvaHud } = require('./evahud');
const { Atlas } = require('./atlas');
const { query: roadQuery, fromOverpass } = require('./roads');
const { haversine } = require('./phone/nav');
const { Saved } = require('./saved');
const { Trips } = require('./trips');
const { Live } = require('./live');
const { Update } = require('./update');
const { Elm327 } = require('./obd/elm327');
const { Derive } = require('./obd/derive');
const https = require('https');
const { Phone } = require('./phone');
const { Screens } = require('./screens');
const { Lcd } = require('./lcd');

const cfg = config.load();
const ROOT = cfg.ROOT;

/* ---------- logging ---------- */
const logs = [];
const dataClients = new Set();
let report = null;
function log(level, text) {
    const e = { t: 'log', level, time: Date.now(), text };
    logs.push(e); if (logs.length > 600) logs.shift();
    (level === 'error' ? console.error : console.log)(new Date().toTimeString().slice(0, 8) + ' ' + level.padEnd(5) + ' ' + text);
    dataClients.forEach((c) => c.wantsLog && c.send(e));
    if (report) report.hear(e);
}
const OFTEN = new Set(['values', 'stats', 'phone', 'nav']);      // the next one is about to come: a slow line (Bluetooth) skips these, so it never falls behind
function broadcast(obj, filter) { const s = JSON.stringify(obj); dataClients.forEach((c) => (!filter || filter(c)) && !(OFTEN.has(obj.t) && c.buffered > 20000) && c.send(s)); }

/* ---------- version ---------- */
function gitHead(dir) {
    try {
        const head = fs.readFileSync(path.join(dir, '.git', 'HEAD'), 'utf8').trim();
        if (!head.startsWith('ref: ')) return head.slice(0, 7);
        const ref = head.slice(5);
        try { return fs.readFileSync(path.join(dir, '.git', ref), 'utf8').trim().slice(0, 7); } catch (e) { /* packed */ }
        const packed = fs.readFileSync(path.join(dir, '.git', 'packed-refs'), 'utf8').split('\n').find((l) => l.endsWith(' ' + ref));
        return packed ? packed.slice(0, 7) : '?';
    } catch (e) { return 'dev'; }
}
let VERSION = '?';
try { VERSION = fs.readFileSync(path.join(ROOT, 'VERSION'), 'utf8').trim(); } catch (e) { /* none */ }
// the Android app that goes with this version, so an older one on the phone can say so
let APP_VERSION = '';
try { APP_VERSION = fs.readFileSync(path.join(ROOT, 'web', 'phone', 'app-version.txt'), 'utf8').trim(); } catch (e) { /* none */ }
const BUILD = VERSION + '-' + gitHead(ROOT) + '-' + Date.now().toString(36);    // displays reload when this changes

/* ---------- persistent state ---------- */
const DATA_DIR = cfg.DATA_DIR;
fs.mkdirSync(DATA_DIR, { recursive: true });
report = new (require('./phone/report').Report)(DATA_DIR);
report.began();
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const MANUAL_DEFAULTS = { rpm: 900, speed: 0, gear: 0, oil: 95, coolant: 90, boost: 0, gLong: 0, gLat: 0, torque: 0, pedal: 0, knock: 0, fuel: 120, afr: 14.7, burn: 8 };
let saved = {};
try { saved = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch (e) { /* first run */ }
const state = {
    source: 'demo',
    auto: cfg.HUD_SOURCE === 'auto' || !['demo', 'manual', 'obd', 'gps'].includes(cfg.HUD_SOURCE),
    manual: Object.assign({}, MANUAL_DEFAULTS, saved.manual || {}),
    hud: saved.hud === 'eva' ? 'eva' : 'rally',        // the one you chose
    drive: typeof saved.drive === 'number' ? saved.drive : null,
};
/* from start to picture: how long Linux had been up when the server started, and when a screen of its own first drew the HUD.
   Only counts in the first 10 minutes: a restart of the server later says nothing about booting */
const boot = { server: Math.round(os.uptime() * 10) / 10, hud: null };
let shown = 'rally';                                    // the one on the screens: a new one takes over once it runs
if (!state.auto) state.source = cfg.HUD_SOURCE;
let saveTimer = null;
function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => fs.writeFile(STATE_FILE, JSON.stringify({ manual: state.manual, hud: state.hud, drive: state.drive }, null, 1), () => {}), 500);
}

/* ---------- OBD-II ---------- */
const obd = new Elm327(cfg);
const derive = new Derive(cfg);
let obdHud = {};
let lastObdPush = 0;
obd.on('log', log);
/** Auto: the car over OBD when the adapter answers, else the phone's GPS while it's sharing; the demo only until it has had a real position once. */
function autoPick() {
    if (obd.state === 'live' || obd.state === 'waiting') return 'obd';
    if (phone.gpsFresh()) return 'gps';          // the phone sharing its GPS (or the route simulator)
    return rally.spot ? 'gps' : 'demo';           // it has been in a car: then no made-up drive when the phone is away, but the map where it was
}
function reconsider(why) {
    if (!state.auto) return;
    const want = autoPick();
    if (want !== state.source) { log('info', 'source auto: ' + want + ' (' + why + ')'); setSource(want, true); }
}
obd.on('state', (s) => {
    reconsider('adapter ' + s);
    if (s !== 'live') { obdHud = {}; if (state.source === 'obd') applySource(); }
    broadcastState();
});
obd.on('data', (v) => {
    const now = Date.now();
    obdHud = derive.hud(v, now);
    if (state.source === 'obd' && now - lastObdPush >= 50) { lastObdPush = now; applySource(); }
});

/* ---------- the phone: Bluetooth + the phone web app ---------- */
const phone = new Phone(cfg);
let lastGpsPush = 0, lastNavSent = '';
phone.on('log', log);
phone.on('change', (ps) => {
    broadcast({ t: 'phone', phone: ps }, (c) => c.wantsData);
    broadcast({ t: 'phone', phone: Object.assign({}, ps, { notifications: undefined, nav: undefined }) }, (c) => c.role === 'phone');
    sendNav();
});
phone.on('pair', (p) => broadcast({ t: 'pair', pair: p }));
phone.on('pair-done', (p) => broadcast({ t: 'pair-done', done: p }));
phone.on('notification', (n) => broadcast({ t: 'notification', n }, (c) => c.wantsData));
phone.on('gps', () => {
    reconsider('phone GPS');
    const now = Date.now();
    if (state.source === 'gps' && now - lastGpsPush >= 100) { lastGpsPush = now; applySource(); }
});

/* ---------- the rally HUD, its co-driver and Atlas ---------- */
const displays = new Set();            // screens showing the HUD
const rally = new Rally({ dataDir: DATA_DIR, phone });
const evahud = new EvaHud(cfg, DATA_DIR); evahud.setDrive(state.drive);
const HUDS = [['rally', 'Rally'], ['eva', 'Evangelion']];
const voice = new Voice();
const atlas = new Atlas(cfg, obd);
const savedRoutes = new Saved(path.join(DATA_DIR, 'routes'));
/* every drive is recorded: only what the car and the phone really say, never the demo or a pretend drive */
const trips = cfg.on('TRIP_RECORD') ? new Trips(path.join(DATA_DIR, 'trips'), { log, version: VERSION, limits: () => ({ redline: rally.set.redline, coolantMax: rally.set.coolantMax, oilMax: rally.set.oilMax }), rated: { city: Number(cfg.FUEL_CITY) || 12.7, highway: Number(cfg.FUEL_HIGHWAY) || 9.4, boost: Number(cfg.BOOST_MAX) || null } }) : null;
let tripTicks = 0;
const alive = () => report.beat({ app: !!phone.bt.app, obd: obd.state }); setInterval(alive, 20000); setTimeout(alive, 3000);
/* the car right now, for the app's Live page and Android Auto */
const live = new Live(); let advice = { at: -1e9, items: [] };
setInterval(() => {
    const now = Date.now(), car = obd.state === 'live', o = {}; if (car) Object.keys(obd.values).forEach((k) => { if (now - (obd.stamps[k] || 0) < 20000) o[k] = obd.values[k]; });
    const speed = car && typeof obdHud.speed === 'number' ? obdHud.speed : phone.gpsFresh() ? phone.gps.speed : null;
    live.tick(process.uptime(), car, o, car ? obdHud : {}, typeof speed === 'number' ? speed * (1 + rally.set.speedTrim / 100) : null);
    rally.extra = car && state.source === 'obd' ? { mil: o.mil, volts: live.v.volts, trim: live.v.trim, lambda: o.lambda, lambda34: o.lambda34, ambient: o.ambient } : {};
}, 1000);
function liveNow() {
    if (trips && process.uptime() - advice.at > 300) advice = { at: process.uptime(), items: trips.care().items };
    const t = trips && trips.state(), r = t && trips.report(), mins = t ? Math.round(t.duration / 60) : 0;
    return live.now(obd.state, { coolantMax: rally.set.coolantMax, oilMax: rally.set.oilMax, redline: rally.set.redline },
        t && { km: (t.dist / 1000).toFixed(1), time: mins < 60 ? mins + ' min' : Math.floor(mins / 60) + ' h ' + mins % 60 + ' min', l100: t.fuel !== null && t.dist > 1000 ? t.fuel / t.dist * 1e5 : null, grade: r && r.driving ? r.grade : '' }, advice.items);
}
if (trips) trips.ready.then(() => setInterval(() => {
    const now = Date.now(), fresh = {}, live = obd.state === 'live';
    if (live) Object.keys(obd.values).forEach((k) => { if (now - (obd.stamps[k] || 0) < 20000) fresh[k] = obd.values[k]; });
    const g = phone.gpsFresh() && !phone.gps.sim ? phone.gps : null;
    trips.tick({ live, obd: fresh, hud: live ? obdHud : {}, gps: g, gLong: phone.gLong, gLat: phone.gLat });
    if (++tripTicks % 5 === 0) { const r = trips.parked(); if (!r) rally.reportShut = false; rally.report = rally.reportShut ? null : r; }
}, 100));
const tripId = (req) => new URL(req.url, 'http://x').searchParams.get('id') || '';
const tripApi = (f) => async (req, res) => { if (!trips) return json(res, 400, { error: 'recording is off (TRIP_RECORD=0)' }); try { await f(req, res); } catch (e) { json(res, 400, { error: e.message }); } };
/** a screen that can't keep up skips frames, so it never falls behind */
function toDisplays(m, always) {
    const s = JSON.stringify(m);
    displays.forEach((c) => {
        if (!always && c.buffered > 30000) { c.skipped++; return; }
        const now = Date.now(); if (!always && c.minGap && now - c.lastFrame < c.minGap) return;
        c.lastFrame = now; c.frames++; c.bytes += s.length; c.send(s);
    });
}
const update = new Update(ROOT, log);
/** how fast the car goes, from whatever knows */
const movingAt = () => Math.max(obd.state === 'live' && obdHud.speed || 0, phone.gpsFresh() && phone.gps.speed || 0);
rally.on('log', log);
rally.on('state', () => broadcastState());
/* the panels get the settings of the HUD that's on; the phone page always the co-driver's */
rally.on('settings', (s) => broadcast(Object.assign({ t: 'settings' }, s), (c) => shown === 'rally' || !c.wantsData));
const settingsMsg = (c) => Object.assign({ t: 'settings' }, shown === 'eva' && c.wantsData && evahud.settings || rally.settings);
rally.on('frame', (m) => { if (shown === 'rally') toDisplays(m); else warnEva(m.warn); });
/* the Evangelion HUD draws itself; the engine's warnings go on top of it (web/js/evaview.js) */
let warnKey = '', warnAt = 0;
function warnEva(w) { const key = JSON.stringify(w && w.level !== 'cold' ? w : null); if (key === warnKey && Date.now() - warnAt < 3000) return; warnKey = key; warnAt = Date.now(); toDisplays({ t: 'warn', warn: JSON.parse(key) }); }
evahud.on('log', log);
evahud.on('state', () => broadcastState());
evahud.on('settings', () => { if (shown === 'eva') dataClients.forEach((c) => c.wantsData && c.send(settingsMsg(c))); });
evahud.on('status', (s) => broadcast({ t: 'status', s }, (c) => c.wantsData));
/** changes the HUD. The old one stays on the screens until the new one runs, and comes back if it can't */
let picking = 0, pickError = '';
async function pickHud(hud) {
    if (!HUDS.some((h) => h[0] === hud)) throw new Error('hud: rally | eva');
    if (hud === 'eva' && !evahud.ready()) throw new Error('The Evangelion HUD isn\'t on the Pi yet. Connect the Pi to Wi-Fi and run carhud update once.');
    const n = ++picking; pickError = ''; state.hud = hud; save(); if (hud !== shown) broadcastState();
    if (hud === 'eva') {
        const ok = await evahud.start(displays, evaSignals());
        if (n !== picking) return;
        if (!ok) { state.hud = 'rally'; save(); evahud.stop(); broadcastState(); throw new Error('The Evangelion HUD didn\'t start. The rally one stays on; carhud log says why.'); }
    }
    if (shown !== hud) {
        shown = hud; rally.quiet = hud !== 'rally'; log('info', 'HUD: ' + HUDS.find((h) => h[0] === hud)[1]);
        toDisplays({ t: 'hud', hud }, true); if (hud === 'rally') evahud.stop(); else { voice.stop(); sendNav(); }
        dataClients.forEach((c) => c.send(settingsMsg(c)));
    }
    broadcastState();
}
rally.on('road', (m) => toDisplays(m, true));
/** the co-driver speaks: on the phone that offered to (its sound goes to the car through Android Auto), else on the Pi */
let appGpsAt = 0, roadsAt = rally.roadsFrom, roadsAsked = 0;       // the Android app's location, and where the roads we have were downloaded
const appVoices = new Set();           // open connections from the Android app
function sendCall(say) {
    // [urgent, rate, bytes] as 32-bit numbers, then the sound; an empty one every few seconds keeps the line open
    const s = say ? voice.pcm(rally.set.voiceId, say, rally.set.voiceVolume) : { rate: 0, data: Buffer.alloc(0) }, h = Buffer.alloc(12);
    h.writeInt32BE(say && say[0] === 'triple caution' ? 1 : 0, 0); h.writeInt32BE(s.rate, 4); h.writeInt32BE(s.data.length, 8);
    const b = Buffer.concat([h, s.data]); let small = null;
    appVoices.forEach((r) => {
        if (r.small && !small) { const d = Voice.pack(s.data), k = Buffer.from(h); k.writeInt32BE(d.length, 8); small = Buffer.concat([k, d]); }
        if (r.writableLength < 500000) r.write(r.small ? small : b); else r.destroy();
    });
}
setInterval(() => sendCall(null), 4000).unref();
function speak(say) {
    // the Android app first: it lowers the music while it speaks
    if (appVoices.size) { try { sendCall(say); return; } catch (e) { log('error', 'voice: ' + e.message); } }
    const phones = Array.from(dataClients).filter((c) => c.speaks);
    phones.forEach((c) => c.send({ t: 'call', say, voice: rally.set.voiceId, volume: rally.set.voiceVolume }));
    if (!phones.length) voice.say(rally.set.voiceId, say, rally.set.voiceVolume);
}
rally.on('call', (say) => { if (shown !== 'rally') return; if (trips && state.source !== 'demo') trips.called(); speak(say); });
voice.on('log', log);
atlas.on('log', log);
atlas.on('change', () => broadcast(Object.assign({ t: 'atlas' }, atlas.state())));
setInterval(() => { if (state.source !== 'gps' || phone.gpsFresh()) return; reconsider('phone GPS stopped'); if (state.source === 'gps') applySource(); /* or the last speed would stay up */ }, 1000);
/** the small navigation message every screen gets (the HUD draws the next turn from it) */
function navMsg() {
    if (rally.google()) {
        const g = rally.gmaps.turn(), s = g.step || { type: 'continue', modifier: 'straight' };
        return { t: 'nav', active: true, show: cfg.on('HUD_NAV'), google: true, dest: '', left: rally.gmaps.left() === null ? undefined : rally.gmaps.left(), eta: null, arrived: s.type === 'arrive' && (g.dist || 0) < 30, offRoute: false,
            next: g.dist === null && !g.step ? null : { index: -1, type: s.type, modifier: s.modifier, exit: s.exit, name: g.name, distance: Math.round(g.dist || 0) } };
    }
    const n = phone.nav.route ? phone.nav.state() : null;
    if (!n || !n.progress) return { t: 'nav', active: !!n, show: cfg.on('HUD_NAV') };
    const p = n.progress;
    return { t: 'nav', active: true, show: cfg.on('HUD_NAV'), dest: n.dest && n.dest.name, left: p.left, eta: p.eta, arrived: p.arrived, offRoute: p.offRoute, fixed: !!n.fixed,
        next: p.next && { index: p.next.index, type: p.next.type, modifier: p.next.modifier, name: p.next.name, distance: p.next.distance, text: p.next.text, exit: p.next.exit } };
}
function sendNav() { const nav = navMsg(), key = JSON.stringify(nav); if (key !== lastNavSent) { lastNavSent = key; broadcast(nav); } }
setInterval(() => { if (shown === 'eva' && (rally.gmaps.now || /"google":true/.test(lastNavSent))) sendNav(); }, 500);     // the rally HUD has its own way
function routeMsg() { const n = phone.nav.state(); return { t: 'route', route: n && { dest: n.dest, coords: n.coords, steps: n.steps, distance: n.distance, duration: n.duration } }; }

/* ---------- screens: what each display shows ---------- */
const lcd = new Lcd(cfg);
const screens = new Screens(cfg, lcd);
screens.on('change', () => broadcast(screens.state()));
const X_ENV = { DISPLAY: ':0', XAUTHORITY: path.join(os.homedir(), '.Xauthority') };

/* ---------- the 3.5" SPI LCD on the header pins ---------- */
/** point its touch layer at the LCD's part of the X screen (after a layout, or a new calibration) */
function lcdTouch(cb) {
    const m = lcd.matrix();
    const done = (msg) => { if (msg) log('info', 'LCD touch: ' + msg); if (cb) cb(msg); };
    if (!m) return done('');
    const env = Object.assign({}, process.env, X_ENV);
    execFile('xinput', ['list', '--name-only'], { env, timeout: 4000 }, (err, out) => {
        if (err) return done('xinput not available');
        const devs = String(out).split('\n').map((l) => l.trim()).filter((l) => /ADS7846|XPT2046/i.test(l));
        if (!devs.length) return done('no ADS7846 touch device in X');
        let left = devs.length;
        devs.forEach((d) => execFile('xinput', ['set-prop', d, '--type=float', 'Coordinate Transformation Matrix', ...m.map(String)], { env, timeout: 4000 }, (e) => {
            if (e) log('warn', 'LCD touch: ' + d + ': ' + String(e.message).split('\n')[0]);
            if (--left === 0) done('mapped to ' + lcd.region.w + 'x' + lcd.region.h + '+' + lcd.region.x + '+' + lcd.region.y);
        }));
    });
}
function lcdInfo() { return Object.assign(lcd.state(), { screen: (screens.assignments().LCD || {}).screen || null }); }
function lcdRoot(args, cb) {
    execFile('sudo', ['-n', 'carhud-lcd', ...args], { timeout: 120000 }, (err, out, errOut) => {
        const text = (String(out || '') + String(errOut || '')).trim();
        cb(err ? (text || err.message) : null, text);
    });
}
function relayout(why, only) {
    log('info', 'screens: ' + why);
    runDetached('carhud-screens', only ? ['--only', only] : [], X_ENV);
}

/* ---------- audio output (the car's AUX through a USB sound card, the jack, HDMI) ---------- */
function audioInfo(cb) {
    execFile('carhud-audio', ['list', '--json'], { timeout: 5000 }, (err, out) => {
        let info = { available: false, outputs: [], choice: 'auto', current: null };
        if (!err) { try { info = Object.assign(JSON.parse(out), { available: true }); } catch (e) { /* bad output */ } }
        else info.error = /ENOENT/.test(err.code || err.message) ? 'carhud-audio is not installed (carhud update)' : String(err.message).split('\n')[0];
        execFile('carhud-audio', ['volume'], { timeout: 4000 }, (e2, v) => { info.volume = e2 ? null : parseInt(v, 10); cb(info); });
    });
}

/* ---------- sources ---------- */
/** what the Evangelion HUD gets: standing still with the engine off until the car answers */
function evaSignals() {
    if (state.source === 'demo') return { mode: 'demo' };
    return { mode: 'manual', values: state.source === 'manual' ? state.manual : state.source === 'gps' ? Object.assign(phone.hudValues(), phone.gpsFresh() ? {} : { speed: 0 }) : Object.assign({ rpm: 0, speed: 0, gear: 0 }, obd.state === 'live' ? obdHud : {}) };
}
const hudValues = () => (shown === 'eva' ? evahud.values : rally.values) || {};
function applySource() {
    if (state.hud === 'eva') { const s = evaSignals(); evahud.signals(s.mode, s.values); }
    if (state.source === 'demo') rally.setSignals('demo');
    else if (state.source === 'manual') rally.setSignals('manual', state.manual);
    else if (state.source === 'gps') rally.setSignals('manual', phone.hudValues());
    else {
        // the car: what it gives; no speed until it answers
        const v = Object.assign({ rpm: 0, speed: null, gear: 0 }, obd.state === 'live' ? obdHud : {});
        rally.setSignals('manual', v, obd.state === 'live');       // the car itself says how far we drive, phone or no phone
    }
}
function setSource(src, fromAuto) {
    if (src === 'auto') { state.auto = true; src = autoPick(); }
    else if (!fromAuto) state.auto = false;
    if (!['demo', 'manual', 'obd', 'gps'].includes(src)) return false;
    state.source = src;
    applySource();
    broadcastState();
    if (!fromAuto) log('info', 'source: ' + src);
    return true;
}
/** which HUD is chosen, which one is on the screens (another one while the chosen one is starting), and what went wrong */
const hudMsg = () => ({ hud: state.hud, shown, huds: HUDS.map(([id, name]) => ({ id, name, ready: id !== 'eva' || evahud.ready() })), error: pickError });
function stateMsg() {
    return {
        t: 'state', boot, build: BUILD, version: VERSION, source: state.source, auto: state.auto, hud: state.hud, shown, huds: hudMsg().huds, hudError: pickError, drive: state.drive, app: state.hud === 'eva' ? evahud.state : rally.state,
        manual: state.manual, obd: { state: obd.state, detail: obd.detail }, gps: phone.gpsFresh(), gearRatios: derive.ratios, gearRatiosSet: derive.ratiosConfigured,
    };
}
function broadcastState() { broadcast(stateMsg()); }

/* values for the panels, 4 times a second */
setInterval(() => {
    if (!dataClients.size) return;
    broadcast({ t: 'values', source: state.source, hud: hudValues(), obd: obd.values, derived: obdHud, ratio: derive.ratio }, (c) => c.wantsData);
}, 250);
setInterval(() => {
    if (!dataClients.size) return;
    broadcast({ t: 'obd', snap: obd.snapshot() }, (c) => c.wantsData);
    const eva = shown === 'eva' ? evahud.stats() : null;
    broadcast({ t: 'stats', streams: eva || Array.from(displays).map((c) => ({ target: 'hud', role: c.role, addr: c.addr, frames: c.frames, bytes: c.bytes, skipped: c.skipped, buffered: c.buffered })), clients: dataClients.size, mem: Math.round(process.memoryUsage().rss / 1048576) }, (c) => c.wantsLog);
}, 1000);

/* ---------- HTTP ---------- */
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/svg+xml', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.flac': 'audio/flac', '.wav': 'audio/wav', '.mp4': 'video/mp4', '.webm': 'video/webm', '.apk': 'application/vnd.android.package-archive', '.mkv': 'video/x-matroska' };
const MEDIA_EXT = /\.(mp3|m4a|aac|ogg|flac|wav|mp4|webm|mkv)$/i;

function isLocal(req) { const a = req.socket.remoteAddress || ''; return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1'; }

/** A file under base, or null (no ../ escapes). */
function safeJoin(base, rel) {
    const p = path.normalize(path.join(base, decodeURIComponent(rel)));
    return p === base || p.startsWith(base + path.sep) ? p : null;
}

function sendFile(req, res, file, cache) {
    fs.stat(file, (err, st) => {
        if (!err && st.isDirectory()) return sendFile(req, res, path.join(file, 'index.html'), cache);
        if (err || !st.isFile()) { res.writeHead(404); return res.end('not found'); }
        const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
        const range = req.headers.range && /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
        const headers = { 'content-type': type, 'cache-control': cache ? 'max-age=3600' : 'no-cache', 'accept-ranges': 'bytes' };
        if (range) {
            const start = range[1] ? Number(range[1]) : Math.max(0, st.size - Number(range[2]));
            const end = range[1] && range[2] ? Math.min(Number(range[2]), st.size - 1) : st.size - 1;
            if (start >= st.size || start > end) { res.writeHead(416, { 'content-range': 'bytes */' + st.size }); return res.end(); }
            res.writeHead(206, Object.assign(headers, { 'content-range': 'bytes ' + start + '-' + end + '/' + st.size, 'content-length': end - start + 1 }));
            return fs.createReadStream(file, { start, end }).pipe(res);
        }
        res.writeHead(200, Object.assign(headers, { 'content-length': st.size }));
        fs.createReadStream(file).pipe(res);
    });
}

function json(res, code, obj) { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(obj)); }
/** the same, zipped: over Bluetooth that's the difference between one second and four */
function packed(req, res, obj) {
    if (!/gzip/.test(req.headers['accept-encoding'] || '')) return json(res, 200, obj);
    zlib.gzip(JSON.stringify(obj), (e, b) => { if (e) return json(res, 200, obj); res.writeHead(200, { 'content-type': 'application/json', 'content-encoding': 'gzip', 'cache-control': 'no-store' }); res.end(b); });
}
function body(req) {
    return new Promise((resolve) => {
        const parts = []; let n = 0;
        req.on('data', (d) => { parts.push(d); n += d.length; if (n > 2e7) req.destroy(); });
        req.on('end', () => {
            const b = Buffer.concat(parts), done = (e, x) => { try { resolve(e ? {} : JSON.parse(x.toString('utf8') || '{}')); } catch (err) { resolve({}); } };
            if (req.headers['content-encoding'] === 'gzip') require('zlib').gunzip(b, { maxOutputLength: 2e7 }, done); else done(null, b);
        });
    });
}

/* desk apps: the built-in ones, then the user's own folder (kept across updates) */
function deskApps() {
    const out = [];
    const scan = (dir, urlBase, builtin) => {
        let ids = []; try { ids = fs.readdirSync(dir); } catch (e) { return; }
        ids.forEach((id) => {
            let m; try { m = JSON.parse(fs.readFileSync(path.join(dir, id, 'app.json'), 'utf8')); } catch (e) { return; }
            let url = m.type === 'url' ? String(m.url || '').replace(/\$\{([A-Z_]+)\}/g, (x, k) => cfg[k] || '') : urlBase + id + '/' + (m.entry || 'index.html');
            if (!url || m.hidden) return;
            const icon = m.icon && /\.(png|svg|jpg)$/.test(m.icon) ? urlBase + id + '/' + m.icon : (m.icon || '■');
            out.push({ id, name: m.name || id, icon, url, order: m.order === undefined ? 50 : m.order, builtin, color: m.color || null });
        });
    };
    scan(path.join(ROOT, 'desk', 'apps'), '/desk/apps/', true);
    scan(cfg.USER_APPS_DIR, '/user-apps/', false);
    const seen = new Set();
    return out.reverse().filter((a) => !seen.has(a.id) && seen.add(a.id)).reverse().sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
}

function mediaList() {
    const base = cfg.MEDIA_DIR, out = [];
    const walk = (dir, depth) => {
        if (depth > 4 || out.length > 3000) return;
        let ents = []; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
        ents.sort((a, b) => a.name.localeCompare(b.name)).forEach((e) => {
            if (e.name[0] === '.') return;
            const p = path.join(dir, e.name);
            if (e.isDirectory()) walk(p, depth + 1);
            else if (MEDIA_EXT.test(e.name)) out.push(path.relative(base, p));
        });
    };
    walk(base, 0);
    return { dir: base, files: out };
}

function systemInfo(cb) {
    const ifs = os.networkInterfaces(), ips = [];
    Object.keys(ifs).forEach((n) => ifs[n].forEach((a) => { if (a.family === 'IPv4' && !a.internal) ips.push({ iface: n, ip: a.address }); }));
    let temp = null; try { temp = Number(fs.readFileSync('/sys/class/thermal/thermal_zone0/temp', 'utf8')) / 1000; } catch (e) { /* not a Pi */ }
    const info = {
        hostname: os.hostname(), ips, port: cfg.port, version: VERSION, commit: gitHead(ROOT), node: process.version,
        uptime: os.uptime(), load: os.loadavg(), memTotal: os.totalmem(), memFree: os.freemem(), temp, throttled: null, config: cfg.file,
    };
    execFile('nmcli', ['-t', '-f', 'NAME,TYPE,DEVICE', 'connection', 'show', '--active'], { timeout: 3000 }, (e2, out2) => {
        if (!e2) {
            const w = String(out2).split('\n').map((l) => l.split(':')).find((f) => /wireless/.test(f[1] || ''));
            info.wifi = w ? { connection: w[0], hotspot: w[0] === 'carhud-ap' } : { connection: null, hotspot: false };
        }
        // the hostapd hotspot (carhud-wifi) isn't a NetworkManager connection: it leaves its name here
        try { const ap = fs.readFileSync('/run/carhud/hotspot', 'utf8').trim(); if (ap) info.wifi = { connection: ap, hotspot: true }; } catch (e) { /* off */ }
        sysDone();
    });
    let pending = 2;
    const sysDone = () => { if (--pending === 0) cb(info); };
    execFile('vcgencmd', ['get_throttled'], { timeout: 2000 }, (err, out) => {
        if (!err) {
            const v = parseInt(String(out).split('=')[1], 16);
            if (isFinite(v)) info.throttled = { raw: '0x' + v.toString(16), underVoltageNow: !!(v & 1), throttledNow: !!(v & 4), underVoltageSinceBoot: !!(v & 0x10000), throttledSinceBoot: !!(v & 0x40000) };
        }
        sysDone();
    });
}

/** `carhud wifi password` can change it while we run */
function apPassword() {
    try { const m = fs.readFileSync(cfg.file, 'utf8').match(/^PHONE_AP_PASSWORD=(.*)$/gm); if (m) return m[m.length - 1].slice(18).trim().replace(/^(["'])(.*)\1$/, '$2'); } catch (e) { /* no file: what we started with */ }
    return cfg.PHONE_AP_PASSWORD;
}
function runDetached(cmd, args, env) {
    const p = spawn(cmd, args, { detached: true, stdio: 'ignore', env: Object.assign({}, process.env, env || {}) });
    p.on('error', (e) => log('error', cmd + ': ' + e.message));
    p.unref();
}

const UPDATE_LOG = path.join(os.tmpdir(), 'carhud-update.log');
const routes = {
    'GET /api/state': (req, res) => json(res, 200, stateMsg()),
    'GET /api/live': (req, res) => json(res, 200, liveNow()),
    'GET /api/values': (req, res) => json(res, 200, { source: state.source, hud: rally.values, obd: obd.values, derived: obdHud, ratio: derive.ratio }),
    'GET /api/obd': (req, res) => json(res, 200, obd.snapshot()),
    /* learning the gear ratios by driving (carhud gears learn) */
    'GET /api/obd/gears': (req, res) => json(res, 200, derive.learning()),
    'POST /api/obd/gears': async (req, res) => {
        const b = await body(req);
        try {
            if (b.action === 'learn') { log('info', 'gears: learning started'); return json(res, 200, derive.learn(true)); }
            if (b.action === 'stop') return json(res, 200, derive.learn(false));
            if (b.action === 'save') { const r = derive.saveLearned(); log('info', 'gears: learned ' + r.join(', ') + ' rpm per km/h'); broadcast(stateMsg()); return json(res, 200, derive.learning()); }
            if (b.action === 'pedal-reset') { derive.resetPedal(); log('info', 'pedal: rest and flat-out positions forgotten'); return json(res, 200, {}); }
            if (b.action === 'reset') { derive.forgetLearned(); log('info', 'gears: learned ratios forgotten (' + derive.ratiosFrom + ' now)'); broadcast(stateMsg()); return json(res, 200, derive.learning()); }
        } catch (e) { return json(res, 400, { error: e.message }); }
        json(res, 400, { error: 'action: learn | stop | save | reset' });
    },
    'GET /api/settings': (req, res) => json(res, 200, settingsMsg({ wantsData: true })),
    'GET /api/logs': (req, res) => json(res, 200, logs),
    'GET /api/desk/apps': (req, res) => json(res, 200, { apps: deskApps(), home: cfg.DESK_HOME }),
    'GET /api/media': (req, res) => json(res, 200, mediaList()),
    'GET /api/system': (req, res) => systemInfo((i) => json(res, 200, i)),
    'GET /api/system/update-log': (req, res) => fs.readFile(UPDATE_LOG, 'utf8', (e, s) => json(res, 200, { log: e ? '' : s })),
    'POST /api/source': async (req, res) => { const b = await body(req); json(res, setSource(b.source) ? 200 : 400, stateMsg()); },
    'POST /api/hold': (req, res) => {
        const v = hudValues();
        Object.keys(MANUAL_DEFAULTS).forEach((k) => { if (typeof v[k] === 'number') state.manual[k] = Math.round(v[k] * 100) / 100; });
        save(); setSource('manual'); log('info', 'hold: froze the current values in manual');
        json(res, 200, stateMsg());
    },
    'POST /api/manual': async (req, res) => {
        const b = await body(req);
        if (b.reset) state.manual = Object.assign({}, MANUAL_DEFAULTS);
        Object.keys(b.values || {}).forEach((k) => { const n = Number(b.values[k]); if (isFinite(n)) state.manual[k] = n; });
        save();
        if (b.switch !== false && state.source !== 'manual') setSource('manual'); else { applySource(); broadcastState(); }
        json(res, 200, stateMsg());
    },
    'POST /api/setting': async (req, res) => {
        const b = await body(req);
        try { if (shown === 'eva' && b.key in ((evahud.settings || {}).values || {})) evahud.set(b.key, b.value); else rally.setSetting(b.key, b.value); } catch (e) { return json(res, 400, { error: e.message }); }
        if (b.key === 'voiceId' || b.key === 'voiceVolume') speak(['three left', 'into two right', '200']);
        log('info', 'setting ' + b.key + ' = ' + JSON.stringify(b.value));
        json(res, 200, { ok: true });
    },
    'POST /api/app/restart': async (req, res) => { const b = await body(req); json(res, 200, { ok: true }); if (shown === 'eva') evahud.restart(!!b.rebuild); else rally.restart('restart requested'); },
    /* which HUD: the rally one or the Evangelion one. Always 200, so that the app can show the reason */
    'GET /api/hud': (req, res) => json(res, 200, hudMsg()),
    'POST /api/hud': async (req, res) => { const b = await body(req); const p = pickHud(b.hud).catch((e) => { pickError = e.message; log('warn', 'HUD: ' + e.message); broadcastState(); }); await Promise.race([p, new Promise((ok) => setTimeout(ok, 4000))]); json(res, 200, hudMsg()); },
    /* the drive mode buttons: the Evangelion HUD has a design for each */
    'POST /api/drive': async (req, res) => { const b = await body(req), v = b.value === null || b.value === undefined || b.value === '' ? null : Number(b.value); state.drive = isFinite(v) ? v : null; evahud.setDrive(state.drive); save(); broadcastState(); json(res, 200, stateMsg()); },
    /* the rally HUD: pages, trip timer, a sample of the voice, demo switches */
    'GET /api/rally': (req, res) => json(res, 200, state.hud === 'eva' ? { page: '', voice: false, pages: [], pick: hudMsg(), hudVersion: VERSION, appVersion: APP_VERSION } : Object.assign(rally.frame(rally._where(Date.now(), rally.values.speed || 0)), { pick: hudMsg(), hudVersion: VERSION, appVersion: APP_VERSION, pages: PAGES, voices: rally.voices, settings: rally.set, road: rally.sent && rally.roadMsg.road })),
    'POST /api/rally/page': async (req, res) => { const b = await body(req); try { if (b.page) rally.setSetting('page', b.page); else rally.turnPage(b.by === -1 ? -1 : 1); json(res, 200, { page: rally.set.page }); } catch (e) { json(res, 400, { error: e.message }); } },
    'POST /api/rally/timer/reset': (req, res) => { rally.resetTimer(); json(res, 200, {}); },
    'POST /api/rally/say': (req, res) => { speak(['three left', 'into two right', '200']); json(res, 200, {}); },
    'POST /api/rally/demo': async (req, res) => { const b = await body(req); if (b.hot !== undefined) rally.demo.hot = !!b.hot; if (b.heat !== undefined) rally.demo.heat = !!b.heat; json(res, 200, { hot: rally.demo.hot, heat: rally.demo.heat }); },
    /* roads around the car, downloaded by the phone, for notes without a route */
    'POST /api/phone/roads': async (req, res) => { const b = await body(req); try { const n = rally.setRoads(b.elements ? fromOverpass(b) : b.roads); roadsAt = phone.gps && [phone.gps.lon, phone.gps.lat]; log('info', 'map: ' + n + ' roads around the car'); json(res, 200, { roads: n }); } catch (e) { json(res, 400, { error: e.message }); } },
    /* recorded trips */
    'GET /api/trips': tripApi(async (req, res) => { await trips.ready; packed(req, res, /[?&]now=1/.test(req.url) ? { now: trips.state(), full: trips.full, rev: trips.revision() } : trips.list()); }),
    'GET /api/trips/get': tripApi(async (req, res) => packed(req, res, await trips.get(tripId(req)))),
    'GET /api/trips/csv': tripApi(async (req, res) => { const b = await trips.csv(tripId(req)); res.writeHead(200, { 'content-type': 'text/csv', 'content-disposition': 'attachment; filename="trip-' + tripId(req) + '.csv"' }); res.end(b); }),
    'GET /api/trips/gpx': tripApi(async (req, res) => { const b = await trips.gpx(tripId(req)); res.writeHead(200, { 'content-type': 'application/gpx+xml', 'content-disposition': 'attachment; filename="trip-' + tripId(req) + '.gpx"' }); res.end(b); }),
    'POST /api/trips/rename': tripApi(async (req, res) => { const b = await body(req); trips.rename(b.id, b.name); json(res, 200, {}); }),
    'POST /api/trips/delete': tripApi(async (req, res) => { const b = await body(req); trips.remove(b.id); json(res, 200, {}); }),
    'POST /api/trips/end': tripApi(async (req, res) => json(res, 200, { saved: !!(await trips.end()) })),
    'GET /api/trips/report': tripApi(async (req, res) => { await trips.ready; json(res, 200, trips.report() || {}); }),
    'GET /api/trips/care': tripApi(async (req, res) => { await trips.ready; json(res, 200, trips.care()); }),
    'POST /api/trips/baseline': tripApi(async (req, res) => { trips.baseline(); log('info', 'trips: a new normal starts here'); json(res, 200, {}); }),
    'POST /api/trips/clock': tripApi(async (req, res) => { const b = await body(req); trips.clock(b.time); json(res, 200, {}); }),
    /* where the phone was while the line was down: into the trips' gaps */
    'POST /api/phone/track': tripApi(async (req, res) => { const b = await body(req); await trips.ready; if (b.now) trips.clock(b.now); const r = await trips.fill(b.fixes); if (r.filled) log('info', 'trips: ' + r.filled + ' missing seconds of the way filled in'); json(res, 200, r); }),
    /* the phone's Drive screen: one small answer, once a second */
    'GET /api/drive': (req, res) => {
        const f = rally.frame(rally._where(Date.now(), rally.values.speed || 0)), l = liveNow(), tip = l.tips.find((t) => t.level === 'act' || t.level === 'watch' || t.level === 'cold');
        const eva = state.hud === 'eva';      // it changes its screens by itself
        packed(req, res, { page: eva ? '' : f.page, pages: eva ? [] : PAGES, demo: state.source === 'demo', speed: f.speed, rpm: f.rpm, redline: f.redline, boost: f.boost, coolant: f.coolant, oil: f.oil, car: l.car, turn: f.turn || null, left: f.left === undefined ? null : f.left, eta: f.eta || null, etaText: f.etaText || '', offRoute: !!f.offRoute, notes: rally.ahead(3), tip: tip || null, trip: l.trip });
    },
    /* updates from the app: over Bluetooth only (bt_link.py asks from this machine itself) */
    'GET /api/phone/update': (req, res) => json(res, 200, Object.assign(update.state(), { version: VERSION, moving: movingAt() > 3 })),
    'POST /api/phone/update': async (req, res) => {
        if (!isLocal(req) && !cfg.on('ALLOW_LAN_SYSTEM')) return json(res, 403, { error: 'Connect over Bluetooth to update the HUD.' });
        const b = await body(req); if (movingAt() > 3) return json(res, 200, { error: 'Park first: the HUD goes dark for a moment.' });
        if (b.action === 'reboot') { update.reboot(); return json(res, 200, {}); }
        try { json(res, 200, await update.start(b.time, b.via)); } catch (e) { json(res, 200, { error: e.message }); }
    },
    /* saved routes */
    'GET /api/routes': (req, res) => json(res, 200, savedRoutes.list()),
    'POST /api/routes/save': async (req, res) => { const b = await body(req); try { json(res, 200, savedRoutes.save(b.name, b.route || phone.nav.route)); } catch (e) { json(res, 400, { error: e.message }); } },
    'POST /api/routes/load': async (req, res) => {
        const b = await body(req);
        try { const r = savedRoutes.load(b.id); phone.setRoute(b.reverse ? savedRoutes.reversed(r) : r); json(res, 200, { ok: true }); } catch (e) { json(res, 400, { error: e.message }); }
    },
    'POST /api/routes/delete': async (req, res) => { const b = await body(req); try { savedRoutes.remove(b.id); json(res, 200, {}); } catch (e) { json(res, 400, { error: e.message }); } },
    /* Atlas: hand the OBD adapter over and open it on the desk screen */
    'GET /api/atlas': (req, res) => json(res, 200, atlas.state()),
    'POST /api/atlas/start': (req, res) => {
        const kmh = Math.max(state.source === 'demo' ? 0 : rally.values.speed || 0, phone.gpsFresh() ? phone.gps.speed || 0 : 0, obdHud.speed || 0);
        try { atlas.start(kmh, X_ENV); json(res, 200, atlas.state()); } catch (e) { json(res, 409, { error: e.message }); }
    },
    'POST /api/obd/reconnect': (req, res) => { obd.reconnect(); json(res, 200, { ok: true }); },
    'GET /api/phone/report': async (req, res) => json(res, 200, { text: await report.text(VERSION, !!phone.bt.app, obd.state + (obd.detail ? ' (' + obd.detail + ')' : '') + (obd.info.volts ? ', ' + obd.info.volts + ' V' : '')) }),
    'GET /api/phone/link': (req, res) => json(res, 200, { app: !!phone.bt.app, moving: movingAt() > 3 }),
    'GET /api/phone': (req, res) => json(res, 200, Object.assign(phone.state(), { route: routeMsg().route, config: phoneConfig() })),
    'POST /api/phone/discoverable': async (req, res) => {
        const b = await body(req);
        if (!cfg.on('PHONE_BLUETOOTH')) return json(res, 503, { error: 'Bluetooth is off in the settings (PHONE_BLUETOOTH=0)' });
        if (!phone.send({ t: 'discoverable', on: b.on !== false, seconds: Number(b.seconds) || 180 })) return json(res, 503, { error: "Bluetooth isn't running on the Pi: " + (phone.bt.error || 'starting up') });
        if (!phone.bt.adapter) return json(res, 503, { error: 'No Bluetooth adapter found on the Pi' + (phone.bt.error ? ': ' + phone.bt.error : '') + '. Try: carhud phone --check' });
        json(res, 200, { ok: true, name: phone.bt.adapter.name });
    },
    'POST /api/phone/pair': async (req, res) => { const b = await body(req); json(res, phone.send({ t: 'pair-reply', accept: !!b.accept }) ? 200 : 503, {}); },
    'POST /api/phone/media': async (req, res) => { const b = await body(req); json(res, phone.send({ t: 'media', action: String(b.action) }) ? 200 : 503, {}); },
    'POST /api/phone/volume': async (req, res) => { const b = await body(req); json(res, phone.send({ t: 'volume', value: Number(b.value) }) ? 200 : 503, {}); },
    'POST /api/phone/connect': async (req, res) => { const b = await body(req); json(res, phone.send({ t: 'connect', address: b.address }) ? 200 : 503, {}); },
    'POST /api/phone/disconnect': async (req, res) => { const b = await body(req); json(res, phone.send({ t: 'disconnect', address: b.address }) ? 200 : 503, {}); },
    'POST /api/phone/forget': async (req, res) => { const b = await body(req); json(res, phone.send({ t: 'forget', address: b.address }) ? 200 : 503, {}); },
    'POST /api/phone/notification': async (req, res) => { const b = await body(req); json(res, phone.send({ t: 'notif-action', uid: b.uid, positive: !!b.positive }) ? 200 : 503, {}); },
    'POST /api/phone/notifications/clear': (req, res) => { phone.notifications = []; phone.changed(); json(res, 200, {}); },
    'POST /api/phone/gps': async (req, res) => {
        const b = await body(req), ok = phone.fix(b);
        if (!ok || !b.app) return json(res, ok ? 200 : 400, {});
        // the Android app: it goes before the phone page, and it's told when to download the roads around the car
        if (Date.now() - appGpsAt > 5000) log('info', 'location: from the Android app'); appGpsAt = Date.now(); if (trips && b.time) trips.clock(b.time);
        const far = !roadsAt || haversine(roadsAt, [phone.gps.lon, phone.gps.lat]) > 1500, ask = far && Date.now() - roadsAsked > 30000;
        if (ask) roadsAsked = Date.now();
        json(res, 200, ask ? { url: cfg.PHONE_ROADS_URL, data: roadQuery(phone.gps.lat, phone.gps.lon) } : {});
    },
    'POST /api/phone/route': async (req, res) => {
        const b = await body(req);
        try { phone.setRoute(b.route); json(res, 200, { ok: true }); } catch (e) { json(res, 400, { error: e.message }); }
    },
    /* the co-driver's voice as a stream, for the Android app */
    'GET /api/rally/calls': (req, res) => {
        res.writeHead(200, { 'content-type': 'application/octet-stream', 'cache-control': 'no-store' }); res.flushHeaders(); req.socket.setNoDelay(true);
        res.small = /[?&]ulaw=1/.test(req.url);
        appVoices.add(res); voice.stop(); log('info', 'voice: played by the Android app');
        res.on('close', () => { if (appVoices.delete(res)) log('info', 'voice: Android app gone'); });
    },
    /* Google Maps' next turn, from the Android app */
    'POST /api/phone/gmaps': async (req, res) => {
        const b = await body(req), g = rally.gmaps;
        if (b.end) { if (g.now) log('info', 'google maps: directions ended'); g.end(); return json(res, 200, {}); }
        const icon = g.icon && g.icon.id;
        if (g.update(b)) log('info', 'google maps: directions started');
        if (g.icon && g.icon.id !== icon) toDisplays(Object.assign({ t: 'navicon' }, g.icon), true);
        const t = g.turn();
        json(res, 200, { read: t, says: [t.dist === null ? '' : Math.round(t.dist) + ' m', t.step ? (t.step.type + ' ' + (t.step.modifier || '')).trim() : t.icon ? 'arrow picture' : '', t.name].filter(Boolean).join(', ') || 'nothing it understands' });
    },
    'GET /api/phone/gmaps': (req, res) => json(res, 200, { active: rally.gmaps.active(), raw: rally.gmaps.raw, turn: rally.gmaps.turn(), left: rally.gmaps.left() }),
    'POST /api/phone/route/clear': (req, res) => { phone.clearRoute(); json(res, 200, {}); },
    'POST /api/phone/simulate': async (req, res) => { const b = await body(req); json(res, 200, { simulating: phone.simulate(b.speed) }); },
    'GET /api/phone/config': (req, res) => json(res, 200, phoneConfig()),
    /* testing without a phone: a pretend notification (or call) on the desk */
    'POST /api/phone/test-notification': async (req, res) => {
        const b = await body(req), call = b.call === true, uid = 900000 + Math.floor(Math.random() * 99999);
        setTimeout(() => phone._msg({ t: 'notification-removed', uid }), 20000);
        phone._msg({ t: 'notification', uid, category: call ? 'incoming-call' : 'social',
            appName: call ? 'Phone' : 'Messages', app: 'test', title: call ? 'Test caller' : 'Test message', message: call ? 'Incoming call' : 'This is how a notification looks on the desk.',
            positive: call ? 'Answer' : '', negative: call ? 'Decline' : '', hasPositive: call, hasNegative: call, preexisting: false, silent: false });
        json(res, 200, {});
    },
    'POST /api/displays/reload': (req, res) => { broadcast({ t: 'reload' }); displays.forEach((d) => d.send({ t: 'reload' })); json(res, 200, { ok: true }); },
    'POST /api/system/screens': (req, res) => {
        runDetached('carhud-screens', [], { DISPLAY: ':0', XAUTHORITY: path.join(os.homedir(), '.Xauthority') });
        json(res, 200, { ok: true });
    },
    'POST /api/system/restart': (req, res) => { json(res, 200, { ok: true }); setTimeout(() => runDetached('sudo', ['-n', 'systemctl', 'restart', 'carhud']), 200); },
    'GET /api/screens': (req, res) => screens.refresh(() => json(res, 200, screens.state())),
    'GET /api/screens/layout': (req, res) => screens.refresh(() => { res.writeHead(200, { 'content-type': 'text/plain' }); res.end(screens.layoutText()); }),
    'POST /api/screens': async (req, res) => {
        const b = await body(req);
        let needs;
        try { needs = screens.set(b.output, b); } catch (e) { return json(res, 400, { error: e.message }); }
        const a = screens.assignments()[b.output];
        if (needs === 'layout') relayout(b.output + ' → ' + a.screen + (a.rotate !== 'normal' ? ', rotated ' + a.rotate : '') + ': redoing the layout');
        else if (needs === 'window') relayout(b.output + ' → ' + a.screen, b.output);
        else log('info', 'screens: ' + b.output + ' → ' + a.screen);
        json(res, 200, screens.state());
    },
    'POST /api/screens/identify': (req, res) => { broadcast({ t: 'identify', until: Date.now() + 5000 }); json(res, 200, {}); },
    'POST /api/screens/relayout': (req, res) => { relayout('layout requested'); json(res, 200, {}); },
    'GET /api/lcd': (req, res) => json(res, 200, lcdInfo()),
    /* carhud-screens tells where it put the LCD's area of the X screen: x y w h and the whole screen's size */
    'POST /api/lcd/region': async (req, res) => {
        const b = await body(req), r = {};
        for (const k of ['x', 'y', 'w', 'h', 'sw', 'sh']) { r[k] = Number(b[k]); if (!isFinite(r[k]) || (k !== 'x' && k !== 'y' && r[k] <= 0)) return json(res, 400, { error: 'bad ' + k }); }
        lcd.setRegion(r);
        screens.refresh();
        lcdTouch(() => json(res, 200, lcdInfo()));
    },
    'POST /api/lcd/setup': async (req, res) => {
        const b = await body(req), args = ['setup', String(b.model || '')];
        if (b.rotate !== undefined) args.push(String(Number(b.rotate)));
        lcdRoot(args, (err, text) => {
            if (err) return json(res, 400, { error: err.split('\n').slice(-3).join(' ') });
            cfg.LCD_MODEL = String(b.model); if (b.rotate !== undefined) cfg.LCD_ROTATE = String(Number(b.rotate));
            log('info', 'LCD: set up ' + b.model + ', reboot to start it');
            json(res, 200, Object.assign(lcdInfo(), { result: text, reboot: true }));
        });
    },
    'POST /api/lcd/off': (req, res) => lcdRoot(['off'], (err, text) => {
        if (err) return json(res, 400, { error: err });
        cfg.LCD_MODEL = ''; log('info', 'LCD: turned off, reboot to finish');
        json(res, 200, Object.assign(lcdInfo(), { result: text, reboot: true }));
    }),
    'POST /api/lcd/test': (req, res) => execFile('carhud-lcd', ['test'], { timeout: 15000 }, (err, out) => json(res, err ? 400 : 200, { result: String(out || (err && err.message) || '').trim() })),
    /* touch calibration: the LCD shows four targets; the taps come back here */
    'POST /api/lcd/calibrate': (req, res) => { broadcast({ t: 'lcd-calibrate' }); json(res, 200, {}); },
    'POST /api/lcd/calibration': async (req, res) => {
        const b = await body(req);
        try { lcd.calibrate(b.points); } catch (e) { return json(res, 400, { error: e.message }); }
        log('info', 'LCD touch calibrated from ' + b.points.length + ' taps');
        lcdTouch(() => json(res, 200, lcdInfo()));
    },
    'POST /api/lcd/calibration/reset': (req, res) => { lcd.resetCalibration(); lcdTouch(() => json(res, 200, lcdInfo())); },
    'GET /api/audio': (req, res) => audioInfo((i) => json(res, 200, i)),
    'POST /api/audio': async (req, res) => {
        const b = await body(req);
        execFile('sudo', ['-n', 'carhud-audio', 'set', String(b.output || 'auto')], { timeout: 15000 }, (err, out, errOut) => {
            const msg = String(out || '').trim().split('\n').pop();
            if (err) return json(res, 400, { error: (String(errOut || '').trim() || msg || err.message).split('\n').slice(-1)[0] });
            log('info', 'audio: ' + msg);
            audioInfo((i) => json(res, 200, i));
        });
    },
    'POST /api/audio/test': (req, res) => { execFile('carhud-audio', ['test'], { timeout: 8000 }, (err, out) => json(res, err ? 400 : 200, { result: String(out || err && err.message).trim() })); },
    'POST /api/audio/volume': async (req, res) => {
        const b = await body(req);
        execFile('carhud-audio', ['volume', String(Math.max(0, Math.min(100, Number(b.value) || 0)))], { timeout: 4000 }, (err, out) => json(res, err ? 400 : 200, err ? { error: String(out || err.message).trim() } : { volume: parseInt(out, 10) }));
    },
    'POST /api/system/wifi': async (req, res) => {
        const b = await body(req);
        // hotspot on now, or off (the Pi then joins a known Wi-Fi network by itself)
        const args = ['-n', '/usr/local/bin/carhud-wifi', b.mode === 'ap' ? 'hotspot' : 'home'];
        json(res, 200, { ok: true });
        setTimeout(() => runDetached('sudo', args), 300);
        log('info', 'Wi-Fi: ' + (b.mode === 'ap' ? 'switching to the hotspot' : 'leaving the hotspot'));
    },
    'POST /api/system/reboot': (req, res) => { json(res, 200, { ok: true }); setTimeout(() => runDetached('sudo', ['-n', 'systemctl', 'reboot']), 500); },
    'POST /api/system/update': (req, res) => {
        fs.writeFileSync(UPDATE_LOG, 'Starting update...\n');
        // run outside this service, so restarting the service at the end does not cut the update off
        runDetached('sudo', ['-n', 'systemd-run', '--collect', '--quiet', '--uid=' + os.userInfo().username, '--setenv=HOME=' + os.homedir(),
            '/bin/sh', '-c', 'exec /usr/local/bin/carhud update > ' + UPDATE_LOG + ' 2>&1']);
        json(res, 200, { ok: true, log: UPDATE_LOG });
    },
};
const SYSTEM_ACTIONS = /^POST \/api\/(system\/|atlas\/|lcd\/(setup|off)$)/;
function phoneConfig() {
    return { name: cfg.PHONE_NAME, httpsPort: tlsOk ? Number(cfg.PHONE_HTTPS_PORT) : null, httpPort: cfg.port,
        geocoder: cfg.PHONE_GEOCODER_URL, version: VERSION, appVersion: APP_VERSION, router: cfg.PHONE_ROUTER_URL, roads: cfg.PHONE_ROADS_URL, hostname: os.hostname(),
        ap: cfg.PHONE_AP, apSsid: cfg.PHONE_AP_SSID, apPassword: apPassword() };
}

const handler = async (req, res) => {
    if (!cfg.on('ALLOW_LAN') && !isLocal(req)) { res.writeHead(403); return res.end('LAN access is off (ALLOW_LAN=0)'); }
    const url = req.url.split('?')[0];
    const key = req.method + ' ' + url;
    try {
        if (routes[key]) {
            if (SYSTEM_ACTIONS.test(key) && !isLocal(req) && !cfg.on('ALLOW_LAN_SYSTEM') && !['POST /api/system/screens'].includes(key)) {
                return json(res, 403, { error: 'system actions are only allowed on the Pi itself (set ALLOW_LAN_SYSTEM=1 to allow)' });
            }
            return await routes[key](req, res);
        }
        if (req.method !== 'GET') { res.writeHead(404); return res.end(); }
        // a phone opening the plain address (e.g. http://10.42.0.1 on the car hotspot) lands on the phone app
        if (url === '/' && /iPhone|Android.+Mobile|Mobile Safari/.test(req.headers['user-agent'] || '') && !/[?&]panel/.test(req.url)) {
            res.writeHead(302, { location: '/phone/' }); return res.end();
        }
        if (url === '/favicon.ico') { res.writeHead(301, { location: '/favicon.svg' }); return res.end(); }
        if (url === '/') return sendFile(req, res, path.join(ROOT, 'web', 'index.html'));
        if (url === '/hud') return sendFile(req, res, path.join(ROOT, 'web', 'hud.html'));
        if (url === '/screen') return sendFile(req, res, path.join(ROOT, 'web', 'screen.html'));
        if (url === '/live') return sendFile(req, res, path.join(ROOT, 'web', 'live.html'));
        if (url === '/trips') return sendFile(req, res, path.join(ROOT, 'web', 'trips.html'));
        if (url === '/debug') return sendFile(req, res, path.join(ROOT, 'web', 'debug.html'));
        if (url === '/lcd-calibrate') return sendFile(req, res, path.join(ROOT, 'web', 'lcd-calibrate.html'));
        if (url === '/display') return sendFile(req, res, path.join(ROOT, 'web', 'display.html'));
        if (url === '/phone') { res.writeHead(302, { location: '/phone/' }); return res.end(); }
        if (url === '/phone/carhud-ca.crt') {
            res.setHeader('content-disposition', 'attachment; filename="carhud-ca.crt"');
            return fs.readFile(path.join(cfg.PHONE_TLS_DIR, 'ca.crt'), (e, b) => { if (e) { res.writeHead(404); return res.end('no certificate yet: run the installer'); } res.writeHead(200, { 'content-type': 'application/x-x509-ca-cert' }); res.end(b); });
        }
        const vm = /^\/voices\/([a-z0-9_-]+)\.(json|wav)$/.exec(url);
        if (vm && rally.voices.some((v) => v.id === vm[1])) {
            const b = vm[2] === 'wav' ? voice.wav(vm[1]) : JSON.stringify(voice.index(vm[1]));
            res.writeHead(200, { 'content-type': vm[2] === 'wav' ? 'audio/wav' : 'application/json', 'content-length': Buffer.byteLength(b), 'cache-control': 'max-age=86400' });
            return res.end(b);
        }
        if (url === '/desk' ) { res.writeHead(302, { location: '/desk/' }); return res.end(); }
        if (url === '/desk/') return sendFile(req, res, path.join(ROOT, 'desk', 'index.html'));
        const pick = (prefix, base) => url.startsWith(prefix) && safeJoin(base, url.slice(prefix.length));
        let f;
        if ((f = pick('/desk/', path.join(ROOT, 'desk')))) return sendFile(req, res, f);
        if ((f = pick('/user-apps/', cfg.USER_APPS_DIR))) return sendFile(req, res, f);
        if ((f = pick('/media/', cfg.MEDIA_DIR))) return sendFile(req, res, f, true);
        if ((f = pick('/', path.join(ROOT, 'web')))) return sendFile(req, res, f);
        res.writeHead(404); res.end('not found');
    } catch (e) {
        log('error', 'http ' + key + ': ' + e.message);
        if (!res.headersSent) json(res, 500, { error: e.message });
    }
};
const server = http.createServer(handler);
/* the phone web app is served over https too: browsers only give a page GPS on https */
let tlsServer = null, tlsOk = false;
try {
    const key = fs.readFileSync(path.join(cfg.PHONE_TLS_DIR, 'server.key')), cert = fs.readFileSync(path.join(cfg.PHONE_TLS_DIR, 'server.crt'));
    tlsServer = https.createServer({ key, cert }, handler);
    tlsOk = true;
} catch (e) { /* no certificate: http only */ }

const onWs = (c, req) => {
    if (!cfg.on('ALLOW_LAN') && !isLocal(req)) return c.close();
    const q = new URL(req.url, 'http://x').searchParams;
    c.addr = req.socket.remoteAddress;
    c.role = q.get('role') || (q.get('target') ? 'display' : 'panel');
    c.wantsData = q.get('data') !== '0';
    c.wantsLog = q.get('log') === '1';
    c.send({ t: 'hello', build: BUILD, version: VERSION });
    c.send(stateMsg());
    c.on('message', (m) => {
        if (!m) return;
        if (m.t === 'drawn') { if (boot.hud === null && boot.server < 600 && isLocal(req)) { boot.hud = Math.round(os.uptime() * 10) / 10; report.booted(boot); log('info', 'HUD on the screen ' + boot.hud + ' s after Linux started (server after ' + boot.server + ' s)'); broadcastState(); } }
        else if (m.t === 'ping') c.send({ t: 'pong', id: m.id, server: Date.now() });
        else if (m.t === 'gps') { if (Date.now() - appGpsAt > 5000) phone.fix(m); }
        else if (m.t === 'speaks') { c.speaks = !!m.on; voice.stop(); log('info', 'voice: ' + (m.on ? 'played by the phone' : 'back on the Pi')); }
    });
    dataClients.add(c);
    c.on('close', () => { if (c.speaks) log('info', 'voice: phone gone, back on the Pi'); dataClients.delete(c); displays.delete(c); });
    if (c.wantsData) {
        c.send(Object.assign({ t: 'atlas' }, atlas.state()));
        c.send({ t: 'obd', snap: obd.snapshot() });
        c.send({ t: 'phone', phone: phone.state() });
    } else if (c.role === 'phone') c.send({ t: 'phone', phone: Object.assign(phone.state(), { notifications: undefined, nav: undefined }) });
    c.send(settingsMsg(c));
    if (shown === 'eva' && evahud.status) c.send({ t: 'status', s: evahud.status });
    c.send(navMsg());
    c.send(screens.state());
    if (c.wantsLog) logs.forEach((e) => c.send(e));
    if (q.get('target')) {
        c.frames = c.bytes = c.skipped = c.lastFrame = 0; c.minGap = Number(q.get('fps')) > 0 ? 900 / Number(q.get('fps')) : 0;
        c.fps = Number(q.get('fps')) || 0; c.send({ t: 'hud', hud: shown }); displays.add(c); evahud.add(c); if (rally.sent) c.send(rally.roadMsg); if (rally.aroundMsg) c.send(rally.aroundMsg); if (rally.gmaps.icon) c.send(Object.assign({ t: 'navicon' }, rally.gmaps.icon));
    }
};
ws.attach(server, (u) => u.split('?')[0] === '/ws', onWs);
if (tlsServer) ws.attach(tlsServer, (u) => u.split('?')[0] === '/ws', onWs);

/* ---------- start ---------- */
{
    server.listen(cfg.port, cfg.on('ALLOW_LAN') ? '0.0.0.0' : '127.0.0.1', () => {
        log('info', 'RallyHUD ' + VERSION + ' on port ' + cfg.port + (cfg.on('ALLOW_LAN') ? ' (LAN on)' : ' (this Pi only)') + ', config ' + cfg.file);
        applySource();
        rally.start();
        if (state.hud === 'eva') pickHud('eva').catch((e) => { pickError = e.message; log('warn', e.message); state.hud = 'rally'; broadcastState(); });      // not saved: with its files back, your choice counts again
        if (cfg.on('OBD_ENABLE')) obd.start(); else log('info', 'OBD off (OBD_ENABLE=0)');
        phone.start();
        // the plain address too (http://10.42.0.1, http://carhud.local): port 80 needs the service's
        // CAP_NET_BIND_SERVICE, which the installer gives it
        if (cfg.on('HTTP_PORT_80') && cfg.port !== 80) {
            const plain = http.createServer(handler);
            ws.attach(plain, (u) => u.split('?')[0] === '/ws', onWs);
            plain.on('error', (e) => log(e.code === 'EACCES' ? 'info' : 'warn', 'port 80 not available (' + e.code + '): use port ' + cfg.port));
            plain.listen(80, cfg.on('ALLOW_LAN') ? '0.0.0.0' : '127.0.0.1', () => log('info', 'also on port 80'));
        }
        if (tlsServer) {
            tlsServer.on('error', (e) => log('warn', 'https server: ' + e.message));
            tlsServer.listen(Number(cfg.PHONE_HTTPS_PORT), cfg.on('ALLOW_LAN') ? '0.0.0.0' : '127.0.0.1', () => log('info', 'phone app on https port ' + cfg.PHONE_HTTPS_PORT));
        } else log('info', 'no certificate in ' + cfg.PHONE_TLS_DIR + ': the phone app runs on http only (no GPS)');
    });
}
server.on('error', (e) => { log('error', 'http server: ' + e.message); process.exit(1); });

async function shutdown() {
    log('info', 'stopping'); report.ended();
    if (trips) trips.stop();
    obd.stop();
    phone.stop();
    await rally.stop(); await evahud.close();
    voice.stop();
    process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
