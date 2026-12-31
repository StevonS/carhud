# Changelog

## RallyHUD 1.24.1, app 8.5
- Android Auto: choosing a page no longer opens the player with "Getting your selection". The page list opens again with the new page marked, so you can choose the next one from there. The same goes for the buttons under Controls. If the HUD doesn't answer, the list says so and offers to try again.

## RallyHUD 1.24.0
- **Engine warnings on every page of both HUDs** (`server/warnings.js`), the most urgent one at a time. Red along the bottom: do something now. Yellow in the corner: about to go wrong, or worth knowing. Blue in the corner (rally HUD): still warming up.
- Cold oil: yellow from 3,000 rpm, red from 3,500 or on boost, until the oil is at 75 °C. The lights along the top fill up towards 3,500 instead of the redline until then. If the car doesn't tell its oil temperature, the coolant's counts, plus 5 minutes.
- Also: hot coolant and oil (yellow before red), too much boost (new setting "Boost warning", 1.2 bar), running lean on boost, high boost at low revs, battery voltage, check engine light, hot intake air, fuel correction, and letting hot oil cool down before parking.

## RallyHUD 1.23.0, app 8.4
- **The car no longer jumps or turns by itself on the map.** Between two GPS positions it drives on at the car's own speed along its road, and each position only corrects that a little. One that the car can't have reached, or a heading it can't have turned to, is left out unless the next ones agree. Positions that waited on a bad Bluetooth line count for when they were measured, not for when they arrived.
- The HUD stays on the road you're on until the positions leave no other explanation. It used to pick the road again every second, so one bad position could put you on a side street, with its bends.
- When it does have to correct itself, the map glides there.
- The co-driver waits when the last position doesn't fit the road, so a bad moment doesn't make up a bend.
- **Roundabouts get one call**: "roundabout ahead", or "roundabout, second exit" when Google Maps or your route says which one. The way in, the circle and the way out are no longer called as bends.

## RallyHUD 1.22.0, app 8.3
- **Fixed: Bluetooth "connected", but no location and no page changes.** The Pi 3's own Bluetooth line now and then loses a few bytes. After that the Pi waited for data that never came, for the rest of the drive, while both sides thought they were connected. Now both notice within seconds and carry on, on the same connection.
- The app also ends a connection on which the HUD answers nothing for 40 seconds, and a Bluetooth call that Android never finishes no longer stops it from trying again.
- Android Auto: page buttons no longer wait behind directions that are stuck, and the Live page keeps refreshing (it stopped when something else asked for the readings at the same moment).
- With wireless Android Auto the app no longer spends seconds looking for the Pi on the car's own Wi-Fi.
- **Debug page**: a terminal on the Pi over Bluetooth, with buttons for the usual `carhud` commands. It's an ssh login, so it asks for the Pi's password (`PHONE_SHELL=0` turns it off).

## RallyHUD 1.21.0
- **Short calls** for the co-driver (Routes and settings, Co-driver, "Each call says"): only the next bend and any caution, about 4 seconds before it, without the joined bends and the distance after. A bend that needs real braking still comes sooner.

## RallyHUD 1.20.1, app 8.2
- Fixed: after changing the HUD in the app, changing back did nothing until the app was opened again.

## RallyHUD 1.20.0, app 8.1
- **Both HUDs in one.** The Pi now has the rally HUD and the Evangelion one, and the app's home screen chooses which is on. Also on Android Auto (Controls), the control panel, the phone page and with `carhud hud rally|eva`. The Pi remembers it. Only one of them runs at a time, and the old one stays on until the new one has drawn its first picture.
- Trips, OBD, Bluetooth, saved routes, the garage and updates are the same for both. With the Evangelion HUD on, the co-driver is quiet and Google Maps' next turn still shows.
- The Evangelion HUD has to be downloaded once, over Wi-Fi, with `carhud update`. Until then only the rally one can be chosen.
- `carhud status` and the connection report say how long the last boot took until the HUD was on the screen.

## RallyHUD 1.19.0, app 8.0
- **Update the HUD from the phone.** Updates in the app looks on GitHub when you tap it, and the Pi then downloads the new version over Bluetooth with the phone's mobile data. No password needed, after one last `carhud update` that sets it up.
- **Nothing gets lost when Bluetooth drops.** The phone keeps your route while the HUD can't hear it and hands it over later, also days later. Trips get their missing pieces and are copied again. When you're standing still, it catches up at full speed.
- **Drive screen**: the phone in a holder as the car's screen, for a car without Android Auto.
- **Colours**: five schemes, one in World Rally blue and yellow.
- The same app works with the Evangelion HUD (the `main` branch).
- Updating no longer interrupts Bluetooth when nothing about it changed.

## RallyHUD 1.18.1, app 7.1
- Garage: **Notes**, with a reminder on the day you choose. The first one is there already: register the car with Subaru Canada.
- Garage, Car: **extended warranty** (company, phone, contract number, deductible, when it ends; reminds you before it does) and **prepaid plans** such as lifetime oil changes, which then show on the jobs they pay for.
- Setting up asks whether you have winter tires.

## RallyHUD 1.18.0, app 7.0
- **The app is for the whole car now.** Its home screen starts with your car, its odometer and what's due; the HUD's pages come below that.
- **Garage**, on the phone, without the Pi: what a 2024 WRX with the CVT needs and when (Subaru Canada's schedule, with a plan for hard use), a log of what was done, checklists, what's worth getting, warranty dates and the car's numbers. Recorded trips move the odometer on. Reminders come as a notification; Android Auto has a Garage tab.
- The garage keeps a copy in the phone's Downloads (`RallyHUD-garage.json`), which can be sent and restored.
- The upkeep on the Trips page follows the same schedule.

## RallyHUD 1.17.0
- **Bluetooth on a Pi 3 Model B**: the line between the Pi and its own Bluetooth chip runs slower (460800), because this board has no flow control on it and loses bytes when it's busy. A real drive showed 4,310 broken messages in 21 minutes, with the phone dropping out along with them. The update puts one line in `config.txt` (the old file stays next to it as `config.txt.before-rallyhud`) and asks for one restart.
- The connection report counts what went wrong by kind and per minute, and shows the line's speed.

## RallyHUD 1.16.2
- The connection report tells when the Pi itself stopped: how long each run lasted, whether it was shut down or just cut off, and how power, heat, Bluetooth and OBD were at the last moment. A Pi that loses power looks like Bluetooth and OBD dropping out together.
- Its lines are in the right order now, also when the Pi's clock jumped back while it was off.

## RallyHUD 1.16.1
- The HUD's picture opens up to 2 seconds sooner at start: it checks four times a second whether the HUD is ready, not every 2 seconds.

## RallyHUD 1.16.0
- **Wi-Fi rests while the app is on Bluetooth.** Not just less searching: the hotspot goes off too, since both share one antenna. It's back two minutes after the app is gone. A network the Pi has joined, like home, stays on, and so does a hotspot somebody is using. `PHONE_AP_REST=0` turns this off.

## RallyHUD 1.15.0 / app 6.0
- **Trips are kept on the phone too.** The Trips page is part of the app now and opens without the Pi. The trip you're driving is copied along the way, because the Pi loses its power with the key.
- **Live readings and tips**: a new page in the app, a **Live** tab in Android Auto, and `/live` in a browser. The readings with what they mean, and what to do about them.
- `docs/PI-SESSION.md`: a brief for making the Pi start faster, for a session that can reach the Pi.

## RallyHUD 1.14.1
- **OBD comes back by itself.** After a few seconds without answers the HUD could give up on every reading for good while still showing "live"; now it looks for the car again after 3 seconds, and a reading that failed is tried again after half a minute.
- A late answer no longer shifts all the ones after it. An adapter that lost its settings in a power dip is set up again, one that hangs is opened again, and if that doesn't help its USB connection is restarted.
- The connection report (app: Setup → Bluetooth, or `carhud bluetooth`) shows OBD and USB trouble too. `node test/test_obd.js` tests all this with a misbehaving pretend adapter.

## RallyHUD 1.14.0 / app 5.2
- **Bluetooth**: the Pi's Wi-Fi stays quiet while a phone is connected. Both share one antenna, and looking for home Wi-Fi every minute, or restarting the hotspot every 5 minutes for it, could cost the phone its connection. It looks every 10 minutes then, and every minute again once Bluetooth is free.
- After a bad drop the Pi's Bluetooth helper could lock up and let no phone in until a restart. Fixed.
- If the app doesn't come back, the Pi switches its Bluetooth radio off and on; if the chip stopped answering, it starts the driver again.
- Changing the page closes the trip's grades on a parked HUD; before, they stayed in front and the tap seemed to do nothing.
- The app says so when Bluetooth is connected but the HUD doesn't answer, and a tap no longer waits behind other messages.
- **Copy the connection report** in the app (Setup → Bluetooth) has the Pi's side too, and `carhud bluetooth` keeps its history over restarts.

## RallyHUD 1.13.2 / app 5.1
- Setting a route no longer restarts the HUD. It happened when the car wasn't on a street the map knows, such as a driveway or a car park, and looked like "no connection to the Pi".
- The Pi sent the whole route again with every position, which slowed Bluetooth down a lot. It's sent once now.
- The routes page comes back by itself after a lost connection, and a route that's waiting is still handed over. It says which side didn't answer: the Pi or the route service.
- App 5.1: Routes and Trips also open over Wi-Fi when Bluetooth is down, as the home screen already did.

## RallyHUD 1.13.1
- When nothing measures the speed (no OBD, and the phone's position has stopped), the HUD shows a dash instead of the last speed, and the distance stops counting.

## RallyHUD 1.13.0
- **The map is always on**: the Map page shows where you are and the streets around you, with no route, also while parked. It remembers the last place and its streets, so it isn't empty after a start. The name of the street shows at the bottom while you drive.
- Once the HUD has had a real position, it no longer shows the made-up demo drive when the phone is away.
- **New look for the app (5.0)**: a home screen for driving, with big page buttons, routes, trips and the voice; everything that's set once is on its own Setup screen, which says what's done and what isn't. The phone page and Trips have the same look, taken from the HUD.

## RallyHUD 1.12.0
- The installer first asks for the password of the car's Wi-Fi hotspot. An update asks once too, if you never chose one. Enter keeps the current one, or makes one up.
- `carhud wifi password` changes it at any time.

## RallyHUD 1.11.0
- **Wi-Fi switches by itself, all the time.** The Pi uses home Wi-Fi when it's there and its own CarHUD hotspot when it isn't, and looks for home once a minute while the hotspot runs. Before, it decided once in the first minute after starting: seen in the driveway, home Wi-Fi was then gone for good on the road.
- Fixed: a hotspot password that can't work (under 8 or over 63 characters) left the Pi without any hotspot, also at the next start. It now gets a working one, which the update prints.
- Fixed: the hotspot refused to start when the Pi didn't know its Wi-Fi country, or when the Wi-Fi took a while to show up at boot.
- A hotspot that fails or stops is started again. `carhud wifi` shows whether the switching runs.
- The hotspot no longer turns off while the app is on Bluetooth. `PHONE_AP=off` does that for good.

## RallyHUD 1.10.0
- **Grades**: every trip gets marks out of 100 for smooth driving, spirited driving, fuel economy, engine performance, engine health and engine care, with the reasons and what would help. Trips recorded earlier are graded too. They show on the Trips page, on the HUD when you switch the engine off, and as a notification from the Android app (4.3).
- **Look after your car** (Trips page): advice from your own trips for the engine, drivetrain, brakes and tires, plus habits and upkeep for a 2024 WRX with the CVT.
- The check engine light and the number of stored fault codes are recorded, and a trip warns about them, about overheating, fuel correction, low voltage and too much boost.
- `FUEL_CITY`, `FUEL_HIGHWAY` and `BOOST_MAX` in the settings say what the car is held against. **I changed the car**, at the bottom of a trip, starts a new normal after a tune or new parts.

## RallyHUD 1.9.0
- **Trips**: every drive is recorded by itself, once a second: all the readings the car gives, plus position, height and G-force from the phone. The Trips page (in the app, or `/trips`) has totals, a map coloured by speed, boost and more, linked graphs, a table, and CSV and GPX files. Pulling the key loses a few seconds at most. `TRIP_RECORD=0` turns it off.
- **Match my speedometer** (phone page): shows the speed up to 8% higher or 3% lower, to agree with the car's dial. Distances, pace notes and trips keep the real figure.
- The Android app (4.2) has a Trips button, sends the time and the height, and saves trip files to the phone's Downloads.

## RallyHUD 1.8.0
- Fixed: the Bluetooth connection cut out during map downloads. The download filled the phone's Bluetooth queue, a position behind it took over 5 seconds, and the app hung up on a working line. Downloads now go in small steps, and only 20 seconds without any sign of life ends a connection.
- Fixed: after a drop the app often never came back. The phone fell asleep with the screen off, and the retries with it. The app (4.1) now stays awake during a drive, retries at least every 10 seconds, and gives up on an attempt that hangs.
- A Google Maps turn stays on the HUD, dimmed, through a gap in the connection while the car's own speed counts it down (needs the OBD cable; up to 5 minutes).
- The Pi leaves its radio to the phone: no calling other paired phones for 15 minutes after the app drops, no iPhone advertising while the app is on, and the automatic hotspot rests while the app is on Bluetooth (`PHONE_AP=on` keeps it on).
- The app no longer takes the player card on Android Auto from Spotify. It never says that it's playing, so it has no player screen or previous/next buttons there any more: pick the page from the list.
- `carhud bluetooth` and the app's connection history say when and why a connection dropped.

## RallyHUD 1.7.0
- Google Maps' directions show along the bottom of every page, not only on Map. They also show while the HUD runs the demo.
- Fixed: a route left running in RallyHUD hid Google Maps' directions. Whichever was started last now shows.
- The Android app (4.0) accepts more kinds of Google Maps notification, and shows what Google Maps last said and what the HUD read from it, with a copy button.
- The app's **Routes and settings** opens the phone page over Bluetooth: no Wi-Fi. Commands that change the Pi itself stay blocked there, as they are over Wi-Fi.

## RallyHUD 1.6.2
- Fixed: a hotspot password shorter than 8 characters (or longer than 63) stopped the whole update with "psk: property is invalid". The update now says what's wrong, skips the hotspot and carries on. Quotes and stray spaces around settings are ignored.
- `carhud update` finishes an update that stopped half way, instead of saying "Already up to date".

## RallyHUD 1.6.1
- Fixed: "No Bluetooth adapter found" when pairing, although Bluetooth was running. After the Bluetooth service restarted (an update does that), the HUD kept asking the old one. It now finds the adapter by itself within a few seconds.

## RallyHUD 1.6.0
- Version numbers: in the Android app (3.1, which also says when a newer one is available), on the HUD for 10 seconds after it starts, on the phone page, and `carhud version`.

## RallyHUD 1.5.0
- The Android app (3.0) talks to the Pi over Bluetooth, so the phone's Wi-Fi is free for wireless Android Auto: no cable, no hotspot to join. Wi-Fi still works as a fallback.
- The Pi no longer opens an audio connection to a phone that has the app, so its music stays with the car.

## RallyHUD 1.4.0
- The Android app (2.1) shares the location and downloads the roads itself, with the screen off. It only uses GPS while it can reach the Pi. The phone page no longer has to stay open.

## RallyHUD 1.3.0
- Google Maps: while it navigates, the next turn, distance and arrival time show on the Map page, and the pace notes follow its turns (Android app 2.0).
- The co-driver is louder: 100% is about 5 dB up, and the volume goes to 150%.
- The Android app can play the calls, turning the music down while they're spoken.

## RallyHUD 1.2.0
- RallyHUD for Android: pages, voice and timer on the car's touchscreen through Android Auto.

## RallyHUD 1.1.0
- The phone can play the co-driver's calls, so they reach the car's speakers through Android Auto. The Pi takes over if the phone goes.

## RallyHUD 1.0.1
- Gearbox setting: CVT (the default) shows revs without a made-up gear; Manual shows the gear.
- Setup guide: installs this version, CVT notes, using Android Auto on the same phone.

## RallyHUD 1.0.0
- Split off from CarHUD 2.6.0. The rally HUD replaces the EVA app: Map, Co-driver, Engine, Timer, G-force and Night pages, speed on all.
- Pace notes from the road's shape, with a route or without one, spoken in four recorded voices.
- Phone app: HUD pages, voice, saved routes, GPX files, downloads the roads around you.
- Desk: an Atlas tile that hands over the OBD adapter.
- Lighter: no image stream, no font baking, no second app to build.

## 2.6.0
- Gears: `carhud gears learn` learns your car's gears by driving through them (each held steady for a few
  seconds), so tyre wear and speedometer error don't matter. Saved in ~/.carhud/gears.json and used
  before OBD_GEAR_RATIOS. `carhud gears` / `carhud gears reset`.
- Gear detection: smoothed over the last 0.7 s, allowance for whole-km/h speed at low speed, a gear only
  when the reading is nearer it than halfway to the next, slower changes while not steady (shifting).
- Pedal: 0% at rest and 100% flat out. The sensors read ~15% at rest; CarHUD learns both ends
  (~/.carhud/pedal.json). `carhud pedal reset`.
- `carhud odb` works as `carhud obd`.

## 2.5.0
- Hotspot: now runs on hostapd. Phones could join the open test hotspot but were refused by the
  passworded one: NetworkManager's hotspot always offers WPA-PSK-SHA256 next to WPA2, which the Pi's
  Wi-Fi chip mishandles with PMF off. hostapd offers plain WPA2-Personal with AES only.
- `carhud wifi log` now shows each phone's attempt from hostapd itself: joining, refused for a wrong or
  old saved password, joined, got an address. `carhud wifi` lists the phones on the hotspot.
- PHONE_AP=auto/on at boot is handled by carhud-wifi-auto.service (the hotspot starts when no known Wi-Fi
  has connected within a minute). PHONE_AP_BACKEND=nm brings back NetworkManager's hotspot.

## 2.4.1
- LCD: the server remembers where the LCD's area is, so touch calibration still applies after a
  `systemctl restart carhud` without re-doing the screen layout.

## 2.4.0
- 3.5" SPI touch LCD on the header pins (Waveshare 3.5" A/B/C and clones, MHS-3.5, "LCD35-show" boards):
  `sudo carhud lcd setup <model>` and a reboot, or the control panel's 3.5" LCD card. It becomes a screen
  called LCD, placed beside the other displays and copied to the LCD; touch is mapped to it, with a
  5-tap calibration (`carhud lcd calibrate`). No vendor LCD-show scripts needed; leftovers from them are
  pointed out.
- Debug console: a compact touch screen for small displays (the LCD's default): status, address, Wi-Fi,
  power, OBD, phone, live values, the log, and big buttons (source, hold, reconnect OBD, reload screens,
  re-do layout, restart app, hotspot, pair, restart CarHUD, reboot). Any display can show it.
- Terminal: a new screen type, a full-screen command line on any display.

## 2.3.0
- Interchangeable screens: each display can show the HUD, the desk, the Console (control panel), Gauges,
  Navigation, Phone & music, black, any web address, the plain Desktop (for a terminal and debugging), or
  nothing (off). It can also be turned (rotated). Choose in the control panel's Screens card, the desk's
  System app or with `carhud screens set <output> <screen>`. Most changes swap instantly with no window
  restart; `carhud screens identify` shows each display's name on it.
- Sound output (AUX): pick where all sound goes: a USB sound card for the car's AUX, the 3.5 mm jack or
  HDMI. Automatic prefers a USB sound card the moment one is plugged in. Phone music and the browser play
  at once (shared ALSA device). Test sound and volume in the control panel, the desk or `carhud audio`.

## 2.2.3
- Hotspot: full NetworkManager setting names (802-11-wireless-security.*) everywhere. `carhud wifi` failed
  with "invalid field 'wifi-sec.proto'": nmcli only accepts the short alias when changing settings,
  not when reading them.

## 2.2.2
- Hotspot: the way back to home Wi-Fi is a systemd timer (carhud-wifi-return), so it happens even when
  the background switch is gone, and returns to the exact network the Pi was on.
- The hotspot's name and password are re-applied from /etc/carhud.conf on every switch, so the printed
  password is the one in use. `carhud wifi` shows the real password and flags a mismatch.
- While the hotspot runs, each phone's attempt to join is logged: refused for a wrong password, joined,
  got an address (`carhud wifi log`).
- `carhud wifi hotspot 10 open`: an open test hotspot "<name>-test", to rule password problems out.
- No power saving on the hotspot; IPv6 off on it.

## 2.2.1
- Hotspot fix: the hotspot profile now uses settings the Pi's Wi-Fi chip accepts (WPA2/CCMP only,
  protected management frames off, a fixed channel: PHONE_AP_CHANNEL, default 6). These are re-applied on
  every switch, and dnsmasq is installed if missing.
- `carhud wifi hotspot [minutes]` switches in the background, so it survives SSH dropping. It checks the
  Wi-Fi country, dnsmasq and rfkill first, falls back to home Wi-Fi within a minute if the hotspot doesn't
  come up, and writes what NetworkManager and the driver said to /var/log/carhud-wifi.log (`carhud wifi log`).
  With minutes, it returns to home Wi-Fi by itself.

## 2.2.0
- The phone as the HUD screen: `/screen` is a full-screen HUD page. Add it to the home screen and it
  opens straight into the HUD with no browser bars. Tap for Mirror, Flip, Turn (upright phones), size,
  height and dimming, all remembered per phone. Keeps the screen on and reconnects by itself.
- Plain addresses: also answers on port 80, so `http://10.42.0.1` (car hotspot) and `http://carhud.local`
  work. Phones opening the address land on the phone app.
- Pairing fixed for setups without a desk screen: phones now pair by themselves while the pairing
  window is open (you confirm the code on the phone). PHONE_PAIR_CONFIRM=1 asks a screen every time.
  The prompt, code and errors show on the desk, the control panel, the phone app and `carhud pair`.
- `carhud pair` follows the pairing live; `carhud phone --check` finds out why Bluetooth isn't working.
- Pair buttons say what went wrong (Bluetooth off, not running, no adapter).

## 2.1.0
- Phone link, a home-made CarPlay:
  - Bluetooth pairing confirmed on the desk, with auto-reconnect.
  - Phone music through the Pi (bluez-alsa), now playing, controls and volume.
  - iPhone notifications with Answer / Decline for calls (ANCS).
- Phone app over Wi-Fi/https: shows the HUD full-screen on the phone (with mirror), shares GPS,
  searches places and routes with the phone's own data.
- Navigation: the Pi follows the route; the next turn on the HUD and a Navigate app on the desk, with
  reroute when you leave the route.
- GPS source: Auto uses the phone's GPS when there is no OBD.
- Car Wi-Fi hotspot when no known network is in range; own certificate so phones allow location.
- Desk: Phone and Navigate apps, pairing prompt, notification and call banners, now-playing in the bar.
- Control panel: Phone & navigation card with test route, test drive, test notification and call.
- `carhud phone | pair | play | pause | next | prev | wifi | nav`.

## 2.0.0
- CarHUD is a git project: `carhud update` pulls it and redoes only what changed.
- Own server in place of the HUD project's bench page: only changed pixels are sent, and each screen
  acknowledges what it gets, so a slow screen gets the newest picture instead of a backlog (low latency
  on the Pi's HDMI and over Wi-Fi).
- Sources: Auto, Demo, Manual, OBD, plus Hold. Manual holds exactly what you set; the screen never
  switches views by itself.
- OBD-II over a USB ELM327 cable: auto-detect, multi-PID requests on CAN, gear from rpm/speed, boost,
  AFR, G, fuel use; handles ignition off and unplugging.
- Desk: a touch home screen for the second display with Gauges, HUD, OBD, Music and System apps, plus
  your own apps in ~/carhud-apps. Replaces v1's CarPlay placeholder (CARPLAY_URL now adds a tile).
- Control panel: live view with stats, signals with presets, HUD settings, OBD table, log, streams.
- `carhud` command line tool; `/hud` display options and keyboard shortcuts.

## 1.0.0
- Setup kit zip: desktop, SSH, the HUD project's bench simulator, two-screen launcher.
