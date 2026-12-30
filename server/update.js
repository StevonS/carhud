'use strict';
/**
 * Updates started from the phone app. The Pi fetches the new version itself, over https, with the phone's mobile data as
 * its way out (server/phone/bt_link.py). system/carhud-apply does the work as root, outside this server, so that a restart
 * of the HUD doesn't cut it off; what it says about its progress is in /var/lib/carhud/phone-update.
 */
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const HELPER = process.env.CARHUD_APPLY || '/usr/local/sbin/carhud-apply', SAYS = process.env.CARHUD_APPLY_STATE || '/var/lib/carhud/phone-update', REBOOT = '/run/carhud-reboot';

class Update {
    constructor(root, log) { this.root = root; this.log = log; this.started = 0; this.error = ''; }
    branch() { try { const m = /^ref: refs\/heads\/([\w./-]+)$/.exec(fs.readFileSync(path.join(this.root, '.git', 'HEAD'), 'utf8').trim()); return m ? m[1] : ''; } catch (e) { return ''; } }
    /** state: idle | fetching | installing | done | failed */
    state() {
        let state = 'idle', text = '', at = 0;
        try { at = fs.statSync(SAYS).mtimeMs; const l = fs.readFileSync(SAYS, 'utf8').split('\n'); if (['fetching', 'installing', 'done', 'failed'].includes(l[0])) { state = l[0]; text = l[1] || ''; } } catch (e) { /* never */ }
        const busy = state === 'fetching' || state === 'installing';
        // the power went half way: nothing is running, whatever the note says
        if (busy && at < Date.now() - require('os').uptime() * 1000) { state = 'failed'; text = 'The Pi lost its power during the update. Try again.'; }
        if (this.error) { state = 'failed'; text = this.error; }
        return { state, text, branch: this.branch(), ready: fs.existsSync(HELPER), reboot: fs.existsSync(REBOOT) };
    }
    /** time: the phone's clock in ms; via: phone | direct */
    start(time, via) {
        return new Promise((ok, no) => {
            if (!fs.existsSync(HELPER)) return no(new Error('Run carhud update on the Pi once. After that it works from here.'));
            this.error = ''; const args = ['start', String(Math.round(Number(time) / 1000) || 0), via === 'phone' ? 'phone' : 'direct'];
            execFile('sudo', ['-n', HELPER, ...args], { timeout: 20000 }, (e, out, err) => {
                if (e) { this.error = 'The Pi didn\'t let it start: ' + (String(err || e.message).trim().split('\n').pop()); this.log('warn', 'update: ' + this.error); return no(new Error(this.error)); }
                this.log('info', 'update: started from the phone' + (via === 'phone' ? ', over its mobile data' : '')); ok(this.state());
            });
        });
    }
    reboot() { this.log('info', 'restart asked for by the phone app'); setTimeout(() => execFile('sudo', ['-n', HELPER, 'reboot'], () => {}), 500); }
}
module.exports = { Update };
