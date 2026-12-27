'use strict';
/** Why the phone's Bluetooth line dropped: what happened to it, to the Wi-Fi next to it and to the Pi, on one time line.
 *  Kept in a file, so a restart or the ignition doesn't wipe it. `carhud bluetooth` and the app's copy button show it. */
const fs = require('fs'), os = require('os'), path = require('path'), { execFile } = require('child_process');
const ABOUT = /^(bluetooth|location|google maps|RallyHUD |HUD: |obd)/;

class Report {
    constructor(dir) { this.file = path.join(dir, 'bluetooth.log'); this.last = ''; }
    /** give it every log line; it keeps the ones that matter here */
    hear(e) {
        if (!ABOUT.test(e.text) || e.text === this.last) return;
        this.last = e.text;
        const line = stamp(new Date(e.time)) + '  up ' + Math.round(os.uptime()) + ' s  ' + e.text.replace(/\s+/g, ' ').slice(0, 220) + '\n';
        try { if (fs.existsSync(this.file) && fs.statSync(this.file).size > 200000) { const t = fs.readFileSync(this.file, 'utf8').slice(-80000); fs.writeFileSync(this.file, t.slice(t.indexOf('\n') + 1)); } fs.appendFileSync(this.file, line); } catch (x) { /* a full card: go without */ }
    }
    async text(version, connected, obd) {
        const [power, kernel, service] = await Promise.all([run('vcgencmd', ['get_throttled']), run('journalctl', ['-k', '-b', '--no-pager', '-o', 'short-iso']), run('systemctl', ['show', 'carhud', '-p', 'NRestarts', '--value'])]);
        const t = parseInt(power.split('=')[1] || '', 16), errors = kernel.split('\n').filter((l) => (/bluetooth|hci\d/i.test(l) && /fail|timeout|error|stalled|reset/i.test(l)) || /under-?voltage/i.test(l) || (/ usb |tty(USB|ACM)|ch34|ftdi|cp210|pl2303/i.test(l) && /disconnect|error|fail|urb/i.test(l)));
        const model = read('/proc/device-tree/model').replace(/\0/g, '').trim();
        const wifi = read('/var/log/carhud-wifi.log').split('\n').filter((l) => /^\d{4}-/.test(l) && !/ join: /.test(l)).slice(-40).map((l) => l.replace(/^(\S+ \S+) /, '$1  Wi-Fi: '));
        const own = read(this.file).split('\n').filter(Boolean).slice(-70);
        return ['RallyHUD ' + version + (model ? ' on a ' + model : '') + ', on for ' + Math.round(os.uptime() / 60) + ' min' + (service.trim() ? ', HUD program restarted ' + service.trim() + ' times by itself' : ''),
            'Android app: ' + (connected ? 'connected over Bluetooth' : 'not on Bluetooth'),
            'OBD:         ' + (obd || 'off'),
            'Power:       ' + (isNaN(t) ? 'unknown' : t & 1 ? 'TOO LOW RIGHT NOW: the supply or cable is too weak' : t & 0x10000 ? 'was TOO LOW since the Pi started: the supply or cable is too weak' : 'fine since the Pi started'),
            'Hotspot:     ' + (fs.existsSync('/run/carhud/hotspot') ? 'on' : 'off'),
            'Radio, USB:  ' + (errors.length ? errors.length + ' errors since the Pi started, the last ones:\n  ' + errors.slice(-8).join('\n  ') : 'no errors seen'),
            'What happened:', ...own.concat(wifi).sort((a, b) => (a.slice(0, 19) < b.slice(0, 19) ? -1 : a.slice(0, 19) > b.slice(0, 19) ? 1 : 0)).slice(-90).map((l) => '  ' + l)].join('\n');
    }
}
function read(f) { try { return fs.readFileSync(f, 'utf8'); } catch (e) { return ''; } }
function run(c, a) { return new Promise((r) => execFile(c, a, { timeout: 5000, maxBuffer: 2e7 }, (e, out) => r(String(out || '')))); }
function stamp(d) { const p = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()); }
module.exports = { Report };
