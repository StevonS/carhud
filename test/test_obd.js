'use strict';
/** node test/test_obd.js   the OBD connection against a pretend adapter (test/fake_elm327.py) that misbehaves: it has to come back by itself */
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), { Elm327 } = require('../server/obd/elm327');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'obd-')), dev = path.join(dir, 'adapter'), moodFile = path.join(dir, 'mood'), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let car; const plug = () => { car = spawn('python3', [path.join(__dirname, 'fake_elm327.py'), '--link', dev, '--mood', moodFile], { stdio: 'ignore' }); }, unplug = () => { car.kill('SIGKILL'); try { fs.unlinkSync(dev); } catch (e) { /* gone */ } };
const mood = (m) => fs.writeFileSync(moodFile, m); mood('');
const obd = new Elm327({ OBD_DEVICE: dev, OBD_BAUD: '38400', OBD_PROTOCOL: '0' }), said = []; let bad = 0;
obd.on('log', (l, t) => { said.push(t); if (process.env.SHOW) console.log('      ' + t); });
const fresh = () => obd.state === 'live' && ['rpm', 'speed'].every((k) => Date.now() - (obd.stamps[k] || 0) < 700) && obd.values.rpm > 500 && obd.values.rpm < 8000 && obd.values.speed >= 0 && obd.values.speed < 140;
/** seconds until readings come in again, and stay in for a second and a half */
async function back(most) { const t = Date.now(); let ok = 0; while (Date.now() - t < most * 1000) { await sleep(100); if (fresh()) { if (++ok > 15) return (Date.now() - t - 1500) / 1000; } else ok = 0; } return null; }
function check(what, s) { console.log((s === null ? 'FAILED  ' : 'ok  ') + what + (s === null ? ': never came back (says "' + obd.state + '")' : ' (' + s.toFixed(1) + ' s)')); if (s === null) { bad++; } }
(async () => {
    plug(); await sleep(500); obd.start(); check('connects', await back(20));
    const trouble = async (name, m, secs, most) => {
        if (bad && !fresh()) { obd.reconnect(); unplug(); mood(''); await sleep(1500); plug(); await back(40); }      // each from a good start
        mood(m); await sleep(secs * 1000); if (m !== 'reset') { if (m !== 'garble') { const stale = obd.state === 'live' && Date.now() - (obd.stamps.rpm || 0) > 4500; if (stale) { console.log('FAILED  ' + name + ': still says "live" with old readings'); bad++; } } mood(''); }
        check(name, await back(most));
    };
    await trouble('no answers from the car for 8 s', 'nodata', 8, 15);
    await trouble('late answers for 6 s', 'late', 6, 15);
    await trouble('the adapter restarts (power dip)', 'reset', 1, 20);
    await trouble('garbled answers for 6 s', 'garble', 6, 15);
    await trouble('the adapter hangs for 25 s', 'mute', 25, 30);
    unplug(); await sleep(4000); const off = obd.state !== 'live'; plug(); check('the cable is pulled and put back', off ? await back(25) : null);
    if (obd.multi === false) { console.log('FAILED  still asks for several readings at once'); bad++; } else console.log('ok  still asks for several readings at once');
    obd.stop(); unplug(); fs.rmSync(dir, { recursive: true, force: true }); console.log(bad ? bad + ' failed' : 'all passed'); process.exit(bad ? 1 : 0);
})();
