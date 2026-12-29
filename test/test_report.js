'use strict';
/** node test/test_report.js   the connection report: how each run of the Pi ended, and its two logs in the right order */
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), { Report, inOrder } = require('../server/phone/report');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rep-')), wifiLog = path.join(dir, 'wifi.log'); let n = 0, up = 0; const ok = async (w, f) => { await f(); n++; console.log('ok  ' + w); };
const start = (boot) => { up = 20; const r = new Report(dir, { boot, up: () => up, wifiLog }); r.began(); return r; }, log = () => fs.readFileSync(path.join(dir, 'bluetooth.log'), 'utf8').trim().split('\n');
(async () => {
    await ok('the first start ever: nothing to say', async () => { const r = start('aaaa'); assert(!fs.existsSync(path.join(dir, 'bluetooth.log'))); up = 320; await r.beat({ app: true, obd: 'live' }); });
    await ok('the power goes: the next start says how long it ran and how things were', () => { start('bbbb'); const l = log().pop(); assert(/\[bbbb up 20 s\].*lasted 5 minutes and stopped without a shutdown.*power fine.*app on Bluetooth, OBD live/.test(l), l); });
    await ok('an update restarts only the program: no new run', async () => { const r = new Report(dir, { boot: 'bbbb', up: () => 40, wifiLog }); await r.beat({ app: false }); r.ended(); new Report(dir, { boot: 'bbbb', up: () => 50, wifiLog }).began(); assert.strictEqual(log().length, 1); });
    await ok('a proper shutdown is told apart', () => { start('cccc'); assert(/was shut down properly/.test(log().pop())); });
    await ok('both logs, run by run, though the clock jumped back', () => {
        const own = ['2026-12-27 18:00:00 [a up 20 s]  one', '2026-12-27 18:05:00 [a up 320 s]  three', '2026-12-27 18:01:00 [b up 20 s]  four'], wifi = ['2026-12-27 18:00:10 [a up 30 s] two', '2026-12-27 18:01:10 [b up 30 s] five', '2026-12-27 17:59:00 [c up 5 s] six'];
        assert.deepStrictEqual(inOrder(own, wifi).map((l) => l.split(' ').pop()), ['one', 'two', 'three', 'four', 'five', 'six']); });
    await ok('the report itself, with lines from older versions', async () => { fs.writeFileSync(wifiLog, '2026-12-27 12:00:00 old one\n2026-12-27 12:00:09 [cccc up 25 s] hotspot ON\n2026-12-27 12:00:10 [cccc up 26 s] join: a phone\n'); const t = await new Report(dir, { boot: 'cccc', up: () => 60, wifiLog }).text('1', true, 'live'); assert(/ {2}Wi-Fi: old one/.test(t) && /\[cccc up 25 s\] {2}Wi-Fi: hotspot ON/.test(t) && !/a phone$/m.test(t)); });
    fs.rmSync(dir, { recursive: true, force: true }); console.log(n + ' checks passed');
})().catch((e) => { console.log('FAILED ' + e.stack); process.exit(1); });
