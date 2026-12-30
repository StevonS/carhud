'use strict';
/**
 * Settings: built-in defaults, then /etc/carhud.conf (KEY=VALUE, shell style), then the environment.
 * CARHUD_CONF=/path/to/file points at another config file (tests, development).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const HOME = os.homedir();

const DEFAULTS = {
    HUD_PORT: '8078',
    HTTP_PORT_80: '1',         // also answer on port 80, so http://10.42.0.1 and http://carhud.local work without :8078
    ALLOW_LAN: '1',            // 1: the control panel and displays are reachable from other devices on the network
    ALLOW_LAN_SYSTEM: '0',     // 1: update / restart / reboot allowed from other devices too
    HUD_SOURCE: 'auto',        // what drives the HUD at start: auto | demo | manual | obd   (auto = obd when an adapter is plugged in)
    EVA_DIR: '/opt/evahud',    // the Evangelion HUD's own project (system/eva-setup.sh)
    EVA_HUD: '1',              // 0: don't download it
    EVA_WATCH: '0',            // 1: rebuild and restart it when its files change (for editing it)
    ATLAS_DIR: path.join(HOME, 'Atlas'),   // where you unpacked Atlas (motorsportsresearch.org), for the desk's Atlas tile
    ATLAS_CMD: '',             // or its exact start command
    ATLAS_LOW_MEMORY: '0',     // 1: let Atlas start on a Pi with less than 2 GB (not advised)
    PHONE_ROADS_URL: 'https://overpass-api.de/api/interpreter',   // where the phone downloads the roads around you
    DATA_DIR: path.join(HOME, '.carhud'),
    USER_APPS_DIR: path.join(HOME, 'carhud-apps'),
    MEDIA_DIR: path.join(HOME, 'Music'),
    DESK_HOME: '',             // a desk app to open at start instead of the launcher, e.g. gauges
    CARPLAY_URL: '',
    TRIP_RECORD: '1',          // record every drive (the Trips page); 0: don't
    FUEL_CITY: '12.7',         // the car's official rating in L/100 km, for the fuel grade (2024 WRX with the CVT)
    FUEL_HIGHWAY: '9.4',
    BOOST_MAX: '0.83',         // the stock car's highest boost in bar (Subaru: 12.0 psi); 0: don't compare
    PHONE_SHELL: '1',          // 0: no terminal on the app's Debug page. It asks for the Pi's password either way
    PHONE_SHELL: '1',          // 0: no terminal on the app's Debug page. It asks for the Pi's password either way
    PHONE_UPDATES: '1',        // the app's Update button (install.sh and system/carhud-apply)
    OBD_ENABLE: '1',
    OBD_DEVICE: 'auto',
    OBD_BAUD: 'auto',
    OBD_PROTOCOL: '0',         // ELM327 ATSP number, 0 = automatic
    OBD_MULTI: 'auto',         // several PIDs per request on CAN cars: auto | 0
    OBD_GEAR_RATIOS: '',       // engine rpm per km/h in each gear, comma separated (carhud gears ... works it out)
    OBD_FUEL_AFR: '14.7',      // stoichiometric AFR of the fuel, for AFR from lambda
    PHONE_BLUETOOTH: '1',      // the Bluetooth phone link (music, now playing, iPhone notifications)
    PHONE_NAME: 'CarHUD',      // what phones see
    PHONE_NOTIFICATIONS: '1',  // iPhone notifications over Bluetooth LE (ANCS)
    PHONE_PAIR_CONFIRM: '0',   // 1: a screen must say yes to every pairing; 0: phones pair by themselves while the pairing window is open
    PHONE_ADAPTER: '',         // hci0 etc., empty = the first one
    PHONE_AUDIO_DEVICE: 'default',
    LCD_MODEL: '',             // the 3.5" SPI LCD on the header pins (set by carhud lcd setup)
    LCD_ROTATE: '90',
    LCD_FPS: '20',             // how often its picture is copied
    LCD_TOUCH_CAL: '',         // "minx maxx miny maxy" to override the model's touch calibration
    LCD_TOUCH_SWAP: '',        // 0/1 to override whether the touch axes are swapped
    PHONE_PYTHON: 'python3',
    PHONE_HTTPS_PORT: '8443',  // the phone web app (GPS needs https)
    PHONE_TLS_DIR: '/var/lib/carhud/tls',
    PHONE_GEOCODER_URL: 'https://nominatim.openstreetmap.org',
    PHONE_ROUTER_URL: 'https://router.project-osrm.org',
    HUD_NAV: '1',              // show the next turn on the HUD while navigating
    PHONE_AP: 'auto',          // the car Wi-Fi hotspot: auto (when no known Wi-Fi) | on | off   (set up by the installer)
    PHONE_AP_SSID: 'CarHUD',
    PHONE_AP_PASSWORD: '',
};

function parse(text) {
    const out = {};
    text.split(/\r?\n/).forEach((line) => {
        const m = line.match(/^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
        if (!m) return;
        let v = m[2];
        if (/^".*"$/.test(v) || /^'.*'$/.test(v)) v = v.slice(1, -1);
        else v = v.replace(/\s+#.*$/, '');
        out[m[1]] = v;
    });
    return out;
}

function load() {
    const file = process.env.CARHUD_CONF || '/etc/carhud.conf';
    let fromFile = {};
    try { fromFile = parse(fs.readFileSync(file, 'utf8')); } catch (e) { /* no file: defaults */ }
    const c = Object.assign({}, DEFAULTS, fromFile);
    Object.keys(DEFAULTS).forEach((k) => { if (process.env[k] !== undefined) c[k] = process.env[k]; });
    c.file = file;
    c.ROOT = ROOT;
    c.port = Number(c.HUD_PORT) || 8078;
    c.on = (k) => c[k] === '1' || c[k] === 'yes' || c[k] === 'true';
    return c;
}

module.exports = { load, parse, ROOT };
