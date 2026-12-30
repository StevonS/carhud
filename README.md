# RallyHUD

A head-up display for a car, on a Raspberry Pi, with two HUDs in one install: a rally-themed one with a co-driver, and the Evangelion one ([idrive7-EVAHUD](https://github.com/PenguinDukeYDAuto/idrive7-EVAHUD)). You choose which is on in the phone app, on the car's screen, on the control panel or with `carhud hud rally|eva`; only one runs at a time. OBD-II, trips, Bluetooth, Google Maps and updates are the same for both.

- **Two HUDs**, changed from the app: Rally and Evangelion. The Evangelion one is downloaded by `install.sh` or `carhud update`, over Wi-Fi (`EVA_HUD=0` in the settings leaves it out)
- **Rally HUD screen**, reflected off the windshield, with six pages and your speed on every one: Map, Co-driver, Engine, Timer, G-force and Night
- **Co-driver**: pace notes worked out from the shape of the road ("three left, into two right, 200"), shown and spoken in one of four natural voices, with or without a route set
- **Phone app**: changes pages, picks the voice, plans routes, saves them, loads GPX files, shares GPS
- **Desk screen, OBD-II, Bluetooth music, control panel**: as in CarHUD
- **Trips**: records and grades every drive, with a map, graphs, advice for looking after the car, and files to save ([more](docs/SETUP.md#trips))
- **Google Maps**: its next turn on the HUD, and pace notes that follow its directions ([setup](docs/SETUP.md#google-maps-directions-on-the-hud-android))
- **Android Auto remote**: change pages on the car's own touchscreen ([setup](docs/SETUP.md#changing-pages-on-the-cars-screen-android))
- **Atlas**: a desk tile that hands your own copy of Atlas the OBD adapter

Pace notes describe the bend on the map and nothing else. The map doesn't know about ice, gravel, crests, traffic, speed limits or what's round the corner. "Flat" means no bend is close, not that it's safe to go flat out.

```
            ┌──────────── Raspberry Pi ─────────────┐
 OBD-II ──► │ carhud server (Node)                  │ ──HDMI──► HUD screen  (/hud)
 USB cable  │  ├─ OBD reader (ELM327)               │ ──DSI───► desk screen (/desk/)
            │  ├─ rally HUD, pace notes, co-driver   │──sound──► car AUX
            │  └─ web server :8078 ────────────────┼──Wi-Fi──► control panel on your laptop (/)
            └───────────────────────────────────────┘
```

**Putting it in a car?** The [full setup guide](docs/SETUP.md) covers parts, the wiring diagram, the relay board for automatic on/off, and installing it behind the dash.

[![Wiring diagram](docs/images/wiring-full.svg)](docs/SETUP.md)

---

## Install

### Fresh Pi
1. Flash **Raspberry Pi OS Lite (64-bit)** with Raspberry Pi Imager. In its settings, set the hostname to `carhud`, add a username and password and your Wi-Fi, and turn on SSH.
2. Boot it, SSH in (`ssh <you>@carhud.local`), then:
   ```
   sudo apt-get install -y git
   sudo git clone -b rally https://github.com/StevonS/carhud.git /opt/carhud
   sudo bash /opt/carhud/install.sh
   sudo reboot
   ```
   This takes 20–40 minutes on a Pi 3.

### Switching a Pi that already runs CarHUD
```
cd /opt/carhud
git fetch origin
git checkout rally
sudo bash install.sh --update
```
Your settings, paired phones, learned gears and music stay. For the Evangelion HUD, choose it in the app; the `main` branch is the one with only that HUD. `carhud update` always updates whichever one you're on.

### Updating
```
carhud update            # or the Update button in the desk's System app
carhud update --check    # just see if there is one
```
Your settings, your desk apps (`~/carhud-apps`) and your music are never touched.

---

## Using it

### Control panel: `http://carhud.local/` (or `:8078`)
Open it from any device on the same network (`carhud url` prints the address).

- **Live view** of the HUD with a road backdrop, a mirrored view, 1:1 size, a frame-rate limit for slow Wi-Fi, and screenshots. The stats show redraws, data rate, frame age and round trip.
- **Source** decides what drives the HUD:

  | Source | What the HUD shows |
  |---|---|
  | **Auto** | OBD when the adapter answers, else the phone's GPS while it shares, else Demo (default) |
  | **Demo** | A car driving a made-up 3.6 km road with every kind of bend |
  | **Manual** | Exactly the values you set, held until you change them |
  | **OBD** | The car. Engine off shows the parked screens. |
  | **GPS** | Speed and G from the phone app when there's no OBD. The gear shows 1 while moving: GPS can't tell the gear. |
  | **Hold** | Freezes whatever is on the HUD right now, in Manual |

- **Signals**: sliders and number boxes for every value, gear buttons (P, R, 1–8), and presets (Idle, Highway, Pull 3rd, Shift light, Overheat, Overboost, Lean, Knock...). Moving any of them switches to Manual.
- **Page**, **HUD settings**: the page, voice, call timing, redline, temperature warnings, and demo switches (arrive too fast, overheat).
- **OBD-II**: adapter, protocol, battery voltage, poll rate, every PID with its update rate, and the live rpm-per-km/h used for the gear.
- **Log** with level filter and search; **Streams** shows each connected screen and whether it is keeping up.

### The phone as the HUD: `/screen`
The full-screen HUD for a phone. See *Phone link* below.

### The HUD screen: `/hud`
URL options: `?mirror=1` `?flip=1` `?native=1` (1:1) `?stats=1` `?fps=15`.
With a keyboard plugged in: **left / right** change the page, **s** stats, **m** mirror, **f** flip, **n** native size, **r** reload. A cheap Bluetooth or USB button that sends the right-arrow key works as a page button.

### The co-driver
- **1 is the tightest bend, 6 the fastest.** Also: hairpin, junction, tightens, opens, long, into, flat.
- **Caution marks**: one for a hairpin, junction or tightening bend; two or three when your speed needs firm or hard braking for the next bend.
- **With a route**, it reads the route. **Without one**, the phone downloads the roads within 3.5 km (OpenStreetMap) and the Pi follows the road you're on. Where it can't tell which way you'll go, it says "junction ahead" and stops there.
- It needs the phone's GPS (*Share location*). With no position for 4 seconds it stops rather than read old notes.
- **Voices**: Ross, Drew, Maya, Tess. Every phrase is recorded in advance (`tools/render_voices.py`), so a Pi 3 only plays them. They come out of the same output as the music (`carhud audio`).

### Atlas
[Atlas](https://motorsportsresearch.org) (North American Motorsports Research) reads, edits, logs and flashes the VB WRX's ECU. It's free for personal use but **closed source and all rights reserved**, so none of it is in this repo and the HUD can't tune the car itself. What this does is get out of its way:
- The desk's **Atlas** tile (or `carhud atlas start`) stops the HUD's OBD reader, opens Atlas on the desk screen, and takes the adapter back when Atlas closes. It refuses while the car is moving.
- You install it yourself: download **Linux arm64** and the VB definitions, then `mkdir -p ~/Atlas && tar xzf Atlas_Linux_arm64.tar.gz -C ~/Atlas`. About 1.2 GB.
- It needs a **Pi 4 or 5 with 4 GB**: Atlas takes 512 MB the moment it starts, and a Pi 3 has 1 GB for everything. A laptop is the safer place to flash from.
- An **OpenPort 2.0 or OBDLink EX** can flash; a plain ELM327 cable can only log. The OBDLink EX also takes ELM327 commands, so it should suit the HUD too (not tried yet).
- Atlas can't be used on a car married to a COBB Accessport until that's unmarried.

### The desk: `/desk/`
The second screen's home screen. Built-in apps:

| App | |
|---|---|
| Gauges | Speed, gear, rpm bar and every reading the car gives (coolant, oil, boost, AFR, battery, throttle, load, intake, fuel, fuel rate...) |
| HUD | The HUD live, plus source, hold, page and timer buttons |
| OBD | Adapter status and every PID |
| Phone | Pair phones, now playing with controls and volume, iPhone notifications and calls |
| Navigate | The next turn, distance, time left and a route map |
| Music | Plays music and videos from `~/Music` |
| System | IP address, version, CPU temperature, under-voltage warning, and buttons for Update, Reload screens, Restart and Reboot |
| CarPlay | Appears when `CARPLAY_URL` is set (a CarPlay web player or anything else) |

**Your own apps:** add a folder to `~/carhud-apps/` with an `app.json` and an `index.html`. There's a `hello` example and a README in that folder. Your apps get the same live data and controls as the built-in ones.

### Command line: `carhud`
```
carhud status                     source, app, OBD, values
carhud source auto|demo|manual|obd
carhud hold
carhud set rpm=6500 speed=110 gear=3
carhud page next                  or map, codriver, engine, timer, grip, night
carhud say                        hear the voice (carhud setting voiceId maya)
carhud timer reset
carhud atlas [start]
carhud settings / carhud setting redline 6500
carhud obd                        adapter + every PID
carhud watch                      live values
carhud log -f                     follow the log
carhud restart                    restart the HUD
carhud reload                     reload all screens
carhud screens [set|rotate|identify]   what each display shows (see Screens)
carhud screens --windowed|--stop
carhud audio [set <id|auto>|test|volume N]   sound output (car AUX)
carhud lcd [list|setup <model> [rot]|test|calibrate|off]   the 3.5" header-pin LCD
carhud gears 4.111 245/40R18 3.454 1.947 1.296 0.972 0.780 0.666
carhud phone                      Bluetooth phone, music, GPS, route
carhud pair                       let a new phone pair (3 min), shows how it goes
carhud phone --check              why Bluetooth / pairing isn't working
carhud play|pause|next|prev
carhud wifi [hotspot [min] [open]|home|password|log]
carhud nav test [kmh]|stop|end    a test route and a pretend drive
carhud update
```

---

## OBD-II

1. Plug a **USB ELM327** cable (FTDI- or CH340-based cables are the reliable ones) into the Pi and the car's OBD port, and turn the ignition on.
2. With `HUD_SOURCE=auto` (the default), the HUD switches to the car by itself. The OBD panel or `carhud obd` shows what the car answers.
3. **On a CVT, skip this**: leave *Gearbox* on CVT in the HUD settings and no gear is shown. **With a manual, teach it your gears** so the HUD shows the right one. OBD-II doesn't report gear, so CarHUD works it out from rpm ÷ speed. The most accurate way is to let it learn them (a passenger runs this, or start it before you set off):
   ```
   carhud gears learn
   ```
   Drive through the gears, holding each one steady for 5–10 seconds above 15 km/h, then press Enter. It finds each gear from your car's real numbers (tyre wear and speedometer error included) and uses them straight away. `carhud gears` shows what's in use, `carhud gears reset` forgets them. Without driving, `carhud gears <final drive> <tyre size> <gear ratios...>` works them out from the spec sheet (less exact) for `OBD_GEAR_RATIOS=` in `/etc/carhud.conf`.
4. **The pedal** reads 0–100%: CarHUD learns where the pedal sensor sits at rest (often ~15%) and flat out. Press the pedal to the floor once, parked is fine; until then part throttle reads a little high. `carhud pedal reset` relearns it.

What it reads (when the car supports it): rpm, speed, coolant, oil temperature, manifold pressure (gives boost), barometric pressure, throttle/pedal, load, timing, intake air, MAF, fuel rail pressure, wideband lambda (gives AFR), fuel level, fuel rate, battery voltage and torque. It works out gear, boost, longitudinal G (from speed changes), AFR and fuel use from those. Knock isn't part of standard OBD-II.

On CAN cars (most since 2008) it asks for up to six readings per request, and falls back to one at a time if the adapter can't do that. Readings are prioritised: rpm, speed, boost and throttle every round, temperatures every twelfth.

**Testing without a car:** `python3 /opt/carhud/test/fake_elm327.py --link /tmp/fake-obd` runs a pretend adapter and car. Set `OBD_DEVICE=/tmp/fake-obd` and restart carhud. `--no-car` acts like ignition off; `--no-multi` acts like a basic adapter.

---

## Phone link (a home-made CarPlay)

Real CarPlay needs Apple's licensed chip, so CarHUD builds its own version from two connections. Both work with iPhone and Android.

**Bluetooth** (pair once; the phone reconnects by itself):
- **Pairing**: tap *Pair a phone* (desk Phone app, control panel or phone app), or run `carhud pair`. Within 3 minutes, pick **CarHUD** in the phone's Bluetooth settings and tap Pair on the phone. While that window is open the Pi accepts by itself, so no screen is needed. (`PHONE_PAIR_CONFIRM=1` makes a screen confirm every pairing.) If it doesn't work, run `carhud phone --check`.
- **Music**: anything the phone plays comes out of the Pi (`PHONE_AUDIO_DEVICE`; the 3.5 mm jack is `plughw:CARD=Headphones`).
- **Now playing**: song, artist, app and progress on the desk, with play/pause/skip and volume.
- **iPhone notifications**: banners on the desk, including **Answer / Decline for calls**. On the iPhone, turn on *Share System Notifications* for CarHUD (Settings → Bluetooth → ⓘ). Android doesn't offer this to accessories.

**The phone as the HUD screen** (no display needed): open `http://10.42.0.1/screen` on the car hotspot, or `http://carhud.local/screen` at home, or tap *Show HUD* in the phone app. Add it to the home screen (iPhone: Share → *Add to Home Screen*) and it opens straight into a full-screen HUD with no browser bars. Tap the screen for:
- **Mirror**: for laying the phone on the dash under the windshield as a reflection HUD.
- **Flip** and **Turn**: to suit how it lies. An upright phone turns the HUD sideways by itself.
- **Size**, **Height** and **Dim**: for night.

These are remembered on each phone. Set the phone's brightness to full, and Auto-Lock to Never if the screen still sleeps.

**The phone app** over Wi-Fi: `https://carhud.local:8443/phone/`, or `https://10.42.0.1:8443/phone/` in the car:
- **Show HUD**: the live HUD full-screen on the phone. Handy without a display, and with **Mirror** a phone lying on the dash works as a reflection HUD.
- **Share location**: the phone's GPS gives the HUD its speed and G-forces when there's no OBD. *Auto* switches to it by itself; OBD still wins when connected.
- **HUD page**, **Co-driver**: change the page, voice, volume, how early calls come, and full or short calls.
- **Saved routes**: save the route you're on, add a GPX file, drive either way round. A saved route is followed exactly; leaving it doesn't plan a new one.
- **Navigate**: search a place and the phone plans the route with its own mobile data (OpenStreetMap's Nominatim + OSRM). The Pi then follows it. The next turn and distance show on the HUD's Map page. The desk's **Navigate** app shows the turn, distance left, arrival time and a route map. Leaving the route makes the phone find a new one.
- Keep the page open while driving: phones stop sharing location from background pages. The app keeps the screen on.

**Wi-Fi in the car**: when no known network is in range, the Pi starts its own hotspot, and it goes back when one shows up (`PHONE_AP=auto`). Its name and password are on the desk's System app, and in `/etc/carhud.conf`. Phones keep using mobile data for the internet while connected. Switch by hand with `carhud wifi hotspot` / `carhud wifi home`, or the System app. `carhud wifi hotspot 15` tries it for 15 minutes, then goes back to home Wi-Fi. If the hotspot doesn't start, the Pi goes back to home Wi-Fi within a minute, and `carhud wifi log` says why. The log also records each phone's attempt to join (refused for a wrong password, joined, got an address). If a phone can't join, `carhud wifi hotspot 10 open` starts a password-free test hotspot to narrow it down.

**One-time phone setup** (for location): open `http://carhud.local:8078/phone/setup.html` (in the car: `http://10.42.0.1:8078/phone/setup.html`) and follow it. You install the Pi's certificate, because phones only share GPS with secure pages, then add the app to the home screen.

**Testing without a phone or a car**: the control panel's *Phone & navigation* card, or `carhud nav test` (a 1.6 km loop and a pretend drive), plus *Test notification* / *Test call*. `python3 test/test_bt_helper.py` checks the Bluetooth side against a simulated BlueZ; it needs `pip install python-dbusmock`.

**A real CarPlay dongle**: set `CARPLAY_URL` to its player and a CarPlay tile appears on the desk.

## Screens
Every display shows whatever you choose, and you can swap them at any time:

| Screen | |
|---|---|
| HUD | the HUD, with Mirror / Flip per display |
| Desk | the touch home screen |
| Console | the control panel, for debugging on a display in the car |
| Debug console | a compact touch console made for small screens: status, live values, the log and quick actions (the 3.5" LCD's default) |
| Terminal | a full-screen command line (xterm) |
| Gauges, Navigation, Phone & music | one desk app, full screen |
| Black | the display stays on with nothing on it |
| Web address | any page, e.g. a CarPlay dongle player |
| Desktop | no CarHUD window: the plain Pi desktop with its terminal |
| Off | the display is turned off |

Choose in the control panel (**Screens**), the desk's **System** app, or:
```
carhud screens                         what each display shows
carhud screens set HDMI-1 console      e.g. the control panel on HDMI
carhud screens set DSI-1 hud mirror    the HUD, mirrored, on the DSI screen
carhud screens rotate DSI-1 left       turn a display
carhud screens identify                each display shows its name for 5 s
```
Changes swap instantly. Each display runs one page (`/display?output=NAME`) that changes its content without restarting.

## 3.5" touch LCD on the header pins
The cheap 3.5" SPI touch screens that plug straight onto the Pi's 40 pins (Waveshare 3.5" A/B/C and their clones: Kuman, Elegoo, iUniker, "MPI3501", MHS-3.5) work as one more screen, called **LCD**. It's meant for debugging: it shows the **debug console** (status, Wi-Fi and address, power, OBD and phone state, live values, the log, and big buttons for source, reconnect OBD, reload screens, hotspot, restart, reboot), and you can switch it to anything else, including a **Terminal**.

```
carhud lcd list                        the models
sudo carhud lcd setup waveshare35a     turn it on (landscape; add 270 for upside down)
sudo reboot
carhud lcd                             is it working
carhud lcd test                        colour bars
carhud lcd calibrate                   tap 5 crosses if the touch is off
```
Or use the control panel's **3.5" LCD** card. You don't need the vendor's `LCD-show` scripts: they switch the Pi's graphics off for HDMI. If you ran them before, `carhud lcd` lists what to undo.

- **Which model?** Most no-name boards marked "3.5inch RPi LCD" are Waveshare (A) clones. If the screen stays white or shows noise after the reboot, set up the next model (`tft35a`, then `waveshare35b`...).
- **How it works:** the LCD's driver makes a framebuffer (`/dev/fb1`), not a display X can use, so `carhud-screens` gives it a 480×320 area beside the other displays (below them on a Pi 3, whose screen can't be wider than 2048), opens its window there and copies that area to the LCD with ffmpeg (`LCD_FPS`, default 20; lower it if the Pi 3 is busy). Its touch is pointed at the same area.
- It uses GPIO 17, 24 and 25 and the SPI pins; the OBD cable, USB sound card and Bluetooth aren't affected. It also covers the header, so other HATs won't fit.

## Sound output (car AUX)
All sound goes to one output: phone music over Bluetooth, the desk's Music app and the test sound.
- **Automatic** (the default) uses a **USB sound card** as soon as one is plugged in, otherwise the 3.5 mm jack. A USB sound card into the car's AUX input is the cleanest way to the car's speakers.
- If you hear a whine that rises with engine speed, that's a ground loop. A **ground loop isolator** on the AUX cable fixes it.
- Choose, test and set the volume in the control panel (**Sound output**), the desk's System app, or with `carhud audio`, `carhud audio set Device`, `carhud audio test` and `carhud audio volume 80`.

## Screens on a Pi 3
One HDMI port and one DSI connector: the HUD goes on HDMI (a bright 800×480 panel is ideal), and the desk goes on DSI (e.g. the official 7" touchscreen, whose touch input is mapped to it automatically). Settings: `HUD_OUTPUT`, `DESK_OUTPUT`, `HUD_MIRROR`, `HUD_FLIP` in `/etc/carhud.conf`. With one monitor, `carhud screens --windowed` shows both as windows.

## Settings
All in `/etc/carhud.conf`, with comments. Restart after changes: `sudo systemctl restart carhud` (screen settings: `carhud screens`).

## Debugging checklist
- `carhud status` / `carhud log -f` / `journalctl -u carhud -f`
- HUD looks laggy? Open `/hud?stats=1` on the Pi: **frame age** should be a few ms. On the control panel, the Streams table shows whether a screen is skipping frames (it never queues old ones).
- HUD stuck on one screen? Check the Source: Demo loops by itself; Manual holds whatever you set.
- Editing the HUD graphics? They're in `web/js/rally.js`; reload the screen (**r**) to see a change.

---

## Developing
- Run it on your laptop: `CARHUD_CONF=./dev.conf node server/main.js`, then open http://localhost:8078/hud.
- Checks: `node test/test_rally.js`.
- Workflow: change → commit → push → `carhud update` on the Pi.
- No npm dependencies: Node's standard library only, so updates don't need `npm install`.

| Path | |
|---|---|
| `server/main.js` | the server: sources, HTTP API, WebSocket |
| `server/rally.js` | the HUD's brain: road, notes, timer, settings, messages to the screens |
| `server/gmaps.js` | reads Google Maps' next turn |
| `server/phone/bt_link.py` | the Android app's line over Bluetooth |
| `server/roads.js` | the road ahead without a route |
| `server/voice.js`, `sounds/voices/` | the co-driver's voice |
| `server/saved.js`, `server/atlas.js` | saved routes; the Atlas hand-over |
| `web/js/pacenotes.js`, `caller.js` | road shape to notes; when to say what |
| `web/js/rally.js`, `stage.js` | the drawing; the demo drive |
| `server/obd/` | ELM327 driver, PID table, gear/boost/AFR maths |
| `server/screens.js`, `server/lcd.js` | what each display shows; the SPI LCD and its touch mapping |
| `server/phone/` | Bluetooth helper (Python + BlueZ D-Bus), GPS, route following |
| `android/` | the Android Auto remote: `android/build.sh` makes `web/phone/rallyhud-remote.apk` |
| `web/phone/` | the phone app and its setup page |
| `web/` | control panel (`index.html`), HUD screen (`hud.html`), shared JS |
| `desk/` | the desk and its built-in apps |
| `system/` | config, service, screens script, updater |

### API
`GET /api/state`, `/api/values`, `/api/obd`, `/api/settings`, `/api/logs`, `/api/system`
`GET /api/phone`; `POST /api/phone/{discoverable,pair,media,volume,connect,disconnect,forget,notification,gps,route,route/clear,simulate,test-notification}`
`GET /api/lcd`; `POST /api/lcd/{setup {model, rotate},off,test,calibrate,calibration {points},calibration/reset,region}`
`GET /api/rally`; `POST /api/rally/{page {page or by},timer/reset,say,demo {hot, heat}}`, `POST /api/phone/roads {roads}`
`GET /api/routes`; `POST /api/routes/{save {name, route},load {id, reverse},delete {id}}`; `GET /api/atlas`, `POST /api/atlas/start`
`POST /api/source {source}`, `/api/hold`, `/api/manual {values, reset}`, `/api/setting {key, value}`, `/api/app/restart`, `/api/obd/reconnect`, `/api/displays/reload`, `/api/system/{update,screens,restart,reboot}`
WebSocket `/ws`: `?target=hud` for the HUD's `rally` and `road` messages; also `state`, `values`, `obd`, `settings`, `status`, `log` (with `?log=1`).

## Credits
- Built on CarHUD. The Evangelion HUD is [idrive7-EVAHUD](https://github.com/PenguinDukeYDAuto/idrive7-EVAHUD), by bimmer-lab and DukeAPenguin (MIT); how its layers are drawn (`web/js/evaview.js`) is adapted from it.
- Voices made with [Piper](https://github.com/OHF-voice/piper1-gpl) from LibriTTS (CC BY 4.0): see `sounds/voices/LICENSE.txt`.
- Font: Barlow Condensed (OFL, `web/fonts/OFL.txt`). Roads and routes: © OpenStreetMap contributors, via Overpass, OSRM and Nominatim.
- Atlas is North American Motorsports Research's own software; this project isn't connected with them.
