'use strict';
/**
 * Atlas (motorsportsresearch.org) on the desk screen. Atlas is free for personal use but closed source, so it
 * isn't part of this project: you download it yourself into ATLAS_DIR. Only one program can use the OBD
 * adapter, so this hands the adapter over while Atlas runs and takes it back when it closes.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { EventEmitter } = require('events');

class Atlas extends EventEmitter {
    constructor(cfg, obd) { super(); this.cfg = cfg; this.obd = obd; this.child = null; this.since = null; }

    /** its start script, or null: ATLAS_CMD, else AppRun / Atlas somewhere in ATLAS_DIR */
    find() {
        if (this.cfg.ATLAS_CMD) return fs.existsSync(this.cfg.ATLAS_CMD) ? this.cfg.ATLAS_CMD : null;
        const look = (dir, depth) => {
            let ents = []; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return null; }
            const run = ents.find((e) => e.isFile() && e.name === 'AppRun') || ents.find((e) => e.isFile() && e.name === 'Atlas');
            if (run) return path.join(dir, run.name);
            if (depth) for (const e of ents) { if (e.isDirectory() && e.name !== 'jre') { const f = look(path.join(dir, e.name), depth - 1); if (f) return f; } }
            return null;
        };
        return look(this.cfg.ATLAS_DIR || path.join(os.homedir(), 'Atlas'), 4);
    }
    state() { return { installed: !!this.find(), running: !!this.child, since: this.since, dir: this.cfg.ATLAS_DIR, memory: Math.round(os.totalmem() / 1048576) }; }

    /** speed: km/h, from the car or the phone's GPS */
    start(speed, env) {
        if (this.child) throw new Error('Atlas is already open');
        if (speed > 2) throw new Error('stop the car first: Atlas only opens when parked');
        const cmd = this.find(), mem = Math.round(os.totalmem() / 1048576);
        if (!cmd) throw new Error('Atlas is not in ' + this.cfg.ATLAS_DIR + ' yet');
        // Atlas takes 512 MB the moment it starts. Running out of memory half way through a flash is how ECUs get bricked.
        if (mem < 1800 && !this.cfg.on('ATLAS_LOW_MEMORY')) throw new Error('this Pi has ' + mem + ' MB of memory, too little to run Atlas safely: use a Pi 4 or 5 with 4 GB, or a laptop');
        try { fs.chmodSync(cmd, 0o755); } catch (e) { /* not ours */ }
        this.emit('log', 'info', 'atlas: OBD adapter handed over, starting ' + cmd);
        this.obd.stop();
        const c = spawn(cmd, [], { cwd: path.dirname(cmd), stdio: ['ignore', 'ignore', 'pipe'], env: Object.assign({}, process.env, env || {}) });
        const began = Date.now();
        this.child = c; this.since = began;
        let err = '';
        c.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
        const done = (why) => {
            if (this.child !== c) return;
            this.child = null; this.since = null;
            this.emit('log', why ? 'warn' : 'info', 'atlas: closed' + (why ? ' (' + why + ')' : '') + ', OBD adapter back with the HUD');
            // the reader's old loop needs a moment to notice it was stopped
            if (this.cfg.on('OBD_ENABLE')) setTimeout(() => { if (!this.child) this.obd.start(); }, Math.max(0, 6000 - (Date.now() - began)));
            this.emit('change');
        };
        c.on('error', (e) => done(e.message));
        c.on('exit', (code) => done(code ? 'code ' + code + ' ' + err.trim().split('\n').pop() : ''));
        this.emit('change');
    }
}
module.exports = { Atlas };
