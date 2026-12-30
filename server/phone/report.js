'use strict';
/** Why the phone's Bluetooth line dropped: what happened to it, to the Wi-Fi next to it and to the Pi, on one time line.
 *  Kept in a file, so a restart or the ignition doesn't wipe it. `carhud bluetooth` and the app's copy button show it. */
const fs = require('fs'), os = require('os'), path = require('path'), { execFile } = require('child_process');
const ABOUT = /^(bluetooth|location|google maps|RallyHUD |HUD: |obd)/;

class Report {
    constructor(dir, opts) {
        opts = opts || {}; this.file = path.join(dir, 'bluetooth.log'); this.box = path.join(dir, 'alive.json'); this.last = ''; this.wifiLog = opts.wifiLog || '/var/log/carhud-wifi.log';
        this.up = opts.up || os.uptime; this.boot = opts.boot || read('/proc/sys/kernel/random/boot_id').slice(0, 4) || '?'; this.low = false;
    }
    /** a new start of the Pi: how did the run before it end? Its clock can't tell, because it stands still while the Pi is off */
    began() {
        let b = null; try { b = JSON.parse(read(this.box)); } catch (e) { /* the first time */ }
        if (!b || !b.boot || b.boot === this.boot) return;
        this._write('the Pi started. The run before lasted ' + mins(b.up) + ' and ' + (b.clean ? 'was shut down properly' : 'stopped without a shutdown (power gone, or it froze)')
            + '. Last seen: power ' + (b.now ? 'TOO LOW' : b.low ? 'had been TOO LOW' : 'fine') + (b.temp ? ', ' + Math.round(b.temp) + ' °C' : '') + (b.app ? ', app on Bluetooth' : ', no app') + (b.obd ? ', OBD ' + b.obd : ''));
    }
    /** how long it took until the HUD was on the screen (seconds since Linux started) */
    booted(b) { this.first = b; this._write('the HUD is on the screen, ' + b.hud + ' s after the start (its server after ' + b.server + ' s)'); }
    /** every 20 seconds: still alive, and how things are. A sudden end leaves the last one behind */
    async beat(o) {
        const t = parseInt((await run('vcgencmd', ['get_throttled'])).split('=')[1] || '0', 16), now = !!(t & 1);
        if (now && !this.low) this._write('power TOO LOW: the supply or its cable can\'t keep up'); this.low = now;
        this._box(Object.assign({ now, low: !!(t & 0x10000), temp: Number(read('/sys/class/thermal/thermal_zone0/temp')) / 1000 || null, clean: false }, o));
    }
    _box(o) { this.state = Object.assign(this.state || {}, o, { boot: this.boot, up: Math.round(this.up()) }); try { const fd = fs.openSync(this.box + '.part', 'w'); fs.writeSync(fd, JSON.stringify(this.state)); fs.fsyncSync(fd); fs.closeSync(fd); fs.renameSync(this.box + '.part', this.box); } catch (e) { /* go without */ } }
    ended() { this._box({ clean: true }); }
    /** give it every log line; it keeps the ones that matter here */
    hear(e) {
        if (!ABOUT.test(e.text) || e.text === this.last) return;
        this.last = e.text; this._write(e.text, e.time);
    }
    _write(text, at) {
        const line = stamp(new Date(at || Date.now())) + ' [' + this.boot + ' up ' + Math.round(this.up()) + ' s]  ' + text.replace(/\s+/g, ' ').slice(0, 220) + '\n';
        try { if (fs.existsSync(this.file) && fs.statSync(this.file).size > 200000) { const t = fs.readFileSync(this.file, 'utf8').slice(-80000); fs.writeFileSync(this.file, t.slice(t.indexOf('\n') + 1)); } fs.appendFileSync(this.file, line); } catch (x) { /* a full card: go without */ }
    }
    async text(version, connected, obd) {
        const [power, kernel, service] = await Promise.all([run('vcgencmd', ['get_throttled']), run('journalctl', ['-k', '-b', '--no-pager', '-o', 'short-iso']), run('systemctl', ['show', 'carhud', '-p', 'NRestarts', '--value'])]);
        const t = parseInt(power.split('=')[1] || '', 16), errors = kernel.split('\n').filter((l) => (/bluetooth|hci\d/i.test(l) && /fail|timeout|error|stalled|reset/i.test(l)) || /under-?voltage/i.test(l) || (/ usb |tty(USB|ACM)|ch34|ftdi|cp210|pl2303/i.test(l) && /disconnect|error|fail|urb/i.test(l)));
        const model = read('/proc/device-tree/model').replace(/\0/g, '').trim();
        const wifi = read(this.wifiLog).split('\n').filter((l) => /^\d{4}-/.test(l) && !/ join: /.test(l)).slice(-40).map((l) => l.replace(/^(\S+ \S+)( \[[^\]]*\])? +/, '$1$2  Wi-Fi: '));
        const own = read(this.file).split('\n').filter(Boolean).slice(-70);
        return ['RallyHUD ' + version + (model ? ' on a ' + model : '') + ', on for ' + Math.round(os.uptime() / 60) + ' min' + (service.trim() ? ', HUD program restarted ' + service.trim() + ' times by itself' : ''),
            'Android app: ' + (connected ? 'connected over Bluetooth' : 'not on Bluetooth'),
            'OBD:         ' + (obd || 'off'),
            'Power:       ' + (isNaN(t) ? 'unknown' : t & 1 ? 'TOO LOW RIGHT NOW: the supply or cable is too weak' : t & 0x10000 ? 'was TOO LOW since the Pi started: the supply or cable is too weak' : 'fine since the Pi started'),
            'Last boot:   ' + (this.first ? 'HUD on the screen after ' + this.first.hud + ' s, its server after ' + this.first.server + ' s' : 'not measured (no HUD screen since the Pi started, or the HUD was restarted later)'),
            'Hotspot:     ' + (fs.existsSync('/run/carhud/hotspot') ? 'on' : 'off'),
            'Bluetooth:   its line runs at ' + (lineSpeed() || 'an unknown speed') + (fs.existsSync('/run/carhud-reboot') ? '; RESTART THE PI for the new speed' : ''),
            'Radio, USB:  ' + (errors.length ? kinds(errors) + ' since the Pi started, the last ones:\n  ' + errors.slice(-6).join('\n  ') : 'no errors seen'),
            'What happened:', ...inOrder(own, wifi).slice(-90).map((l) => '  ' + l)].join('\n');
    }
}
/** what the kernel complained about, counted; and per minute, so a short drive and a long one compare */
function kinds(a) {
    const n = { 'broken Bluetooth messages': /reassembly/i, 'Bluetooth timeouts': /hci\d.*timeout/i, 'power dips': /under-?voltage/i }, out = []; let rest = a.length;
    for (const k in n) { const c = a.filter((l) => n[k].test(l)).length; if (c) { out.push(c + ' ' + k); rest -= c; } }
    if (rest > 0) out.push(rest + ' other errors'); return out.join(', ') + ' (' + (a.length / Math.max(1, os.uptime() / 60)).toFixed(1) + ' a minute)';
}
/** between the Pi and its own Bluetooth chip, in bits a second */
function lineSpeed() { try { return fs.readFileSync('/proc/device-tree/soc/serial@7e201000/bluetooth/max-speed').readUInt32BE(0); } catch (e) { return 0; } }
const mins = (s) => (s < 90 ? s + ' seconds' : Math.round(s / 60) + ' minutes');
/** both logs as one, run by run, and by the seconds since each start: the clock jumps back when the Pi was off */
function inOrder(...logs) {
    const runs = new Map(), old = [];
    logs.forEach((a) => a.forEach((l) => { const m = /^\S+ \S+ \[(\S+) up (\d+) s\]/.exec(l); if (!m) old.push(l); else { if (!runs.has(m[1])) runs.set(m[1], []); runs.get(m[1]).push([Number(m[2]), l]); } }));
    // each run's place: its first line's date, but never before the run it follows in its own log
    const order = [], seen = new Set(); logs.forEach((a) => { let after = -1; a.forEach((l) => { const m = /\[(\S+) up/.exec(l); if (!m || !runs.has(m[1])) return; if (seen.has(m[1])) { after = Math.max(after, order.indexOf(m[1])); return; } seen.add(m[1]); order.splice(after + 1, 0, m[1]); after++; }); });
    old.sort((a, b) => (a.slice(0, 19) < b.slice(0, 19) ? -1 : a.slice(0, 19) > b.slice(0, 19) ? 1 : 0));
    return old.concat(...order.map((k) => runs.get(k).sort((a, b) => a[0] - b[0]).map((x) => x[1])));
}
function read(f) { try { return fs.readFileSync(f, 'utf8'); } catch (e) { return ''; } }
function run(c, a) { return new Promise((r) => execFile(c, a, { timeout: 5000, maxBuffer: 2e7 }, (e, out) => r(String(out || '')))); }
function stamp(d) { const p = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()); }
module.exports = { Report, inOrder, kinds };
