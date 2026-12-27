'use strict';
/**
 * The co-driver's voice. Every phrase is already recorded (sounds/voices/<voice>.ulaw + .json, made by
 * tools/render_voices.py), so a Pi 3 only has to join them up and play them through the sound output that
 * `carhud audio` picked (the car's AUX).
 */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { EventEmitter } = require('events');

const DIR = path.join(__dirname, '..', 'sounds', 'voices');
const TABLE = Int16Array.from({ length: 256 }, (_, i) => { const u = i / 127.5 - 1; return Math.round(Math.sign(u) * (Math.pow(256, Math.abs(u)) - 1) / 255 * 32000); });

// The recordings leave headroom; music doesn't. 100% lifts the voice to about music's loudness, and the tanh rounds off
// the peaks so they don't crackle. The phone page does the same sum.
const BOOST = 2.6;

class Voice extends EventEmitter {
    constructor(player) { super(); this.player = player || 'aplay'; this.cache = {}; this.child = null; this.next = null; this.failed = 0; }

    static list() {
        try { return fs.readdirSync(DIR).filter((f) => f.endsWith('.json')).sort().map((f) => ({ id: f.slice(0, -5), name: JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')).name })); } catch (e) { return []; }
    }
    _load(id) {
        if (!/^[a-z0-9_-]+$/.test(id)) throw new Error('unknown voice');
        if (this.cache.id !== id) this.cache = Object.assign(JSON.parse(fs.readFileSync(path.join(DIR, id + '.json'), 'utf8')), { id, data: fs.readFileSync(path.join(DIR, id + '.ulaw')) });
        return this.cache;
    }
    /** phrases -> 16-bit sound, with a breath between them */
    pcm(id, phrases, volume) {
        const v = this._load(id), gap = Math.round(v.rate * 0.07), g = Math.max(0, Math.min(150, volume === undefined ? 100 : volume)) / 100;
        const loud = Int16Array.from(TABLE, (x) => Math.round(Math.tanh(x / 32000 * BOOST * g) * 32000));
        const clips = phrases.map((p) => v.clips[p]).filter(Boolean);
        const out = Buffer.alloc(clips.reduce((n, c) => n + c[1] + gap, gap) * 2);
        let at = gap;
        clips.forEach(([s, n]) => { for (let i = 0; i < n; i++) out.writeInt16LE(loud[v.data[s + i]], (at + i) * 2); at += n + gap; });
        return { rate: v.rate, data: out };
    }
    index(id) { const v = this._load(id); return { rate: v.rate, clips: v.clips }; }
    /** the whole recording as a WAV file, for a phone that plays the calls itself */
    wav(id) {
        const v = this._load(id), n = v.data.length, b = Buffer.alloc(44 + n * 2);
        b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
        b.writeUInt32LE(v.rate, 24); b.writeUInt32LE(v.rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
        for (let i = 0; i < n; i++) b.writeInt16LE(TABLE[v.data[i]], 44 + i * 2);
        return b;
    }
    /** 16-bit sound -> the recordings' own 8 bits, half the size for Bluetooth: i = ((log curve) + 1) * 127.5 */
    static pack(b) {
        const out = Buffer.alloc(b.length >> 1);
        for (let i = 0; i < out.length; i++) { const x = Math.max(-1, Math.min(1, b.readInt16LE(i * 2) / 32000)); out[i] = Math.round((Math.sign(x) * Math.log1p(255 * Math.abs(x)) / Math.log(256) + 1) * 127.5); }
        return out;
    }
    /** say it now; while something is being said, only the newest call waits (an urgent one cuts in) */
    say(id, phrases, volume) {
        const urgent = phrases[0] === 'triple caution';
        if (this.child && !urgent) { this.next = [id, phrases, volume, Date.now()]; return; }
        if (this.child) { this.next = null; const c = this.child; this.child = null; c.kill(); }
        let s; try { s = this.pcm(id, phrases, volume); } catch (e) { this.emit('log', 'error', 'voice: ' + e.message); return; }
        const c = spawn(this.player, ['-q', '-t', 'raw', '-f', 'S16_LE', '-c', '1', '-r', String(s.rate)], { stdio: ['pipe', 'ignore', 'pipe'] });
        this.child = c;
        let err = '';
        c.stderr.on('data', (d) => { err += d; });
        c.stdin.on('error', () => {});
        c.on('error', (e) => { err = e.message; });
        c.on('close', (code) => {
            if (code && c === this.child && this.failed++ < 3) this.emit('log', 'warn', 'voice: no sound (' + (err.trim().split('\n')[0] || 'code ' + code) + '). Check: carhud audio test');
            if (!code) this.failed = 0;
            if (c !== this.child) return;
            this.child = null;
            const n = this.next; this.next = null;
            if (n && Date.now() - n[3] < 1500) this.say(n[0], n[1], n[2]);
        });
        c.stdin.end(s.data);
    }
    stop() { this.next = null; if (this.child) { const c = this.child; this.child = null; c.kill(); } }
}
module.exports = { Voice };
