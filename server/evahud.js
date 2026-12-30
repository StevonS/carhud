'use strict';
/**
 * The Evangelion HUD (idrive7-EVAHUD) next to the rally one. Only one of them runs: while the rally HUD is on, none of
 * this uses the processor. The project itself isn't in this repo; system/eva-setup.sh fetches it and bakes its fonts.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { Renderer } = require('./render');
const { Streamer } = require('./stream');
const { Eva } = require('./eva');

class EvaHud extends EventEmitter {
    constructor(cfg, dataDir) { super(); this.cfg = cfg; this.dataDir = dataDir; this.eva = null; this.active = false; this.drive = null; this.queue = Promise.resolve(); }
    /** fetched, and its fonts are baked */
    ready() {
        try { const d = path.join(this.cfg.EVA_DIR, 'apps', 'eva_hud'); return fs.existsSync(path.join(d, 'app.json')) && fs.readdirSync(path.join(d, 'hud', 'fonts')).length > 10; } catch (e) { return false; }
    }
    get values() { return this.eva ? this.eva.values : {}; }
    get settings() { return this.eva && this.eva.settings; }
    get status() { return this.eva ? this.eva.status : ''; }
    get state() { return this.eva ? this.eva.state : 'stopped'; }

    /** after one another, so that quick changes of mind end up where you left them */
    start(displays, signals) {
        this.active = true;
        return (this.queue = this.queue.then(async () => {
            if (!this.active) return true;
            if (!this.eva) {
                const sock = path.join(os.tmpdir(), 'carhud-render-' + process.pid + '.sock');
                this.renderer = new Renderer(sock); this.streamer = new Streamer(this.renderer);
                this.eva = new Eva({ evaDir: this.cfg.EVA_DIR, dataDir: path.join(this.dataDir, 'eva'), sockPath: sock, watch: this.cfg.on('EVA_WATCH') });
                this.renderer.on('log', (l, t) => this.emit('log', l, t)); this.eva.on('log', (l, t) => this.emit('log', l, t));
                ['state', 'settings', 'status'].forEach((k) => this.eva.on(k, (x) => this.emit(k, x)));
                await new Promise((ok) => this.renderer.listen(ok));
                displays.forEach((c) => this.add(c));
            }
            this.eva.wanted = true; this.eva.setSignals(signals.mode, signals.values); this.eva.setDrive(this.drive);
            await this.eva.start();
            // its first picture takes a few seconds on a Pi: until then the other HUD stays on
            for (let i = 0; i < 200 && this.active && this.eva.state === 'running' && !this.drawn(); i++) await new Promise((ok) => setTimeout(ok, 100));
            return !this.active || this.eva.state === 'running' && this.drawn();
        }).catch((e) => { this.emit('log', 'error', 'EVA HUD: ' + e.message); return false; }));
    }
    drawn() { return Array.from(this.renderer.layers.values()).some((l) => l.target === 'hud' && l.image); }
    stop() { this.active = false; if (this.eva) this.eva.wanted = false; return (this.queue = this.queue.then(() => (this.active || !this.eva ? null : this.eva.stop())).catch(() => {})); }
    async close() { await this.stop(); if (this.renderer) this.renderer.close(); }
    /** a screen: gets the picture whenever this HUD is on. Without layers there's nothing to send */
    add(c) { if (this.streamer) this.streamer.add(c, 'hud', c.fps || 0); }
    signals(mode, values) { if (this.eva) this.eva.setSignals(mode, values); }
    setDrive(v) { this.drive = v; if (this.eva) this.eva.setDrive(v); }
    set(key, value) { if (this.state !== 'running') throw new Error('the EVA HUD isn\'t running'); this.eva.setSetting(key, value); }
    restart(rebuild) { return this.eva && this.active ? this.eva.restart('asked for', rebuild) : null; }
    stats() { return this.streamer && this.active ? this.streamer.stats() : []; }
}
module.exports = { EvaHud };
