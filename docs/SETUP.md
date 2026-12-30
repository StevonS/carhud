# RallyHUD setup guide

The hardware, wiring and commands are the same as CarHUD's; the command is still `carhud`.

This guide goes from a bare Raspberry Pi to a HUD that turns on with the car: parts, software, bench tests, building the relay board, wiring, installing it in the car and the first drive.

Work through it in order. Everything up to section 6 happens on a desk, so problems show up before anything is behind the dash.

![Full wiring diagram](images/wiring-full.svg)

**Contents**

1. [What you're building](#1-what-youre-building)
2. [Parts and tools](#2-parts-and-tools)
3. [Install the software](#3-install-the-software)
4. [Bench-test each part](#4-bench-test-each-part)
5. [Build the relay board](#5-build-the-relay-board)
6. [Wire the Pi's header pins](#6-wire-the-pis-header-pins)
7. [Install it in the car](#7-install-it-in-the-car)
8. [First start and checks](#8-first-start-and-checks)
9. [Everyday use](#9-everyday-use)
10. [Troubleshooting](#10-troubleshooting)

> **Not in CarHUD yet:** the automatic shutdown service, the display temperature reading and the backlight cut-off. The wiring for them is in this guide so you can build it all at once; the software comes in a CarHUD update (`carhud update`). Until then, leave the hold wire (Pi pin 31) unconnected and run `sudo poweroff` before switching the car off.

---

## 1. What you're building

| Part | Job |
|---|---|
| Raspberry Pi 3 | Runs CarHUD: the HUD graphics, OBD reading, phone link, sound |
| Midas 5" HUD display (MDT0500D2IH-HDMI) | Lies face up on the dash; the windshield reflects it to you |
| 3.5" SPI touch LCD (Waveshare 3.5" A type) | Plugs onto the Pi; shows the debug console |
| LeMotech 12 V → 5 V converter | Powers the Pi and the HUD display from the car |
| Relay board (home-built) | Turns everything on with the key, and lets the Pi shut down cleanly when you turn the key off |
| OBD-II adapter (USB ELM327) | Reads speed, rpm, temperatures and more from the car |
| USB sound card + ground loop isolator | Plays phone music through the car's AUX input |
| DS18B20 temperature sensor | Watches the HUD display for overheating |
| Your phone | Bluetooth music and calls; GPS and navigation over the Pi's Wi-Fi hotspot |

How power flows: the **constant 12 V** fuse tap feeds the relay. The relay closes when the **key-on 12 V** tap is live, or when the Pi holds it closed. Its output feeds the converter, whose 5 V goes to the Pi and the HUD display. Everything else is powered by the Pi.

---

## 2. Parts and tools

### To buy

| Part | For | Where |
|---|---|---|
| Midas MDT0500D2IH-HDMI, 5" 800×480, 1000 nits | HUD display | DigiKey (ships from Midas UK) |
| LeMotech 12/24 V to 5 V 5 A converter, IP68 potted | 12 V → 5 V | Amazon.ca |
| 12 V relay, 10 A or more contacts (automotive or PCB) | Switches the converter's 12 V | Auto parts store or DigiKey |
| 2 × 2N2222 NPN transistors | Relay driver (key and hold) | DigiKey |
| 2 × 1N4007 diodes | Relay coil and optocoupler protection | DigiKey |
| PC817 optocoupler | Key-on sense for the Pi | DigiKey |
| Resistors: 1 kΩ, 2.2 kΩ, 4.7 kΩ, 2 × 10 kΩ, plus 4.7 kΩ for the sensor | Relay driver, key sense, sensor | DigiKey |
| 1.5KE24A TVS diode | Absorbs voltage spikes at the converter input | DigiKey |
| 1N5822 diode (only if the converter has no reverse protection) | Protects against reversed wiring | DigiKey |
| Small perfboard (about 5 × 7 cm) + screw terminals | The relay board | DigiKey or Amazon |
| Adafruit 642 high-temperature DS18B20 sensor | Display temperature | DigiKey |
| Micro-USB cable with bare wires, 20 AWG ("pigtail") | Converter → Pi | Amazon |
| Short USB-A cable (to cut) or a 2-pin header lead | Converter → display power | Any |
| 30 cm HDMI cable, full-size both ends | Pi → display | Any |
| 2 add-a-fuse taps (match your car's fuse type) + 5 A and 2 A fuses | Constant and key-on feeds | Auto parts store |
| 18 AWG wire (red, orange, black), ring terminals, heat-shrink | Car wiring | Auto parts store |
| Ground loop isolator (3.5 mm) | Stops hum on the AUX input | Amazon |
| Low-profile 90° OBD-II extension cable (optional) | Moves the OBD plug away from your knees | Amazon |
| HUD reflective film for the windshield | Removes the double image | Amazon |
| Pi 3 heatsinks, spare microSD card | Heat; backup of the setup | Any |

Already part of the project: Raspberry Pi 3 with power supply, 3.5" SPI touch LCD, USB ELM327 OBD-II adapter, microSD card (16 GB or more), USB sound card.

### Tools

Soldering iron and solder · multimeter · wire stripper and crimper · heat gun or lighter for heat-shrink · 12 V test light or the multimeter for finding fuses · plastic trim tools · fuse puller · zip ties · electrical tape · a 12 V bench supply or 12 V wall adapter for testing the relay board.

---

## 3. Install the software

1. Flash **Raspberry Pi OS Lite (64-bit)** with Raspberry Pi Imager. In its settings, set the hostname to `carhud`, a username and password, your home Wi-Fi, and turn on SSH.
2. Boot the Pi with a normal USB power supply and SSH in from your computer:
   ```
   ssh <you>@carhud.local
   ```
3. Install RallyHUD (20–40 minutes on a Pi 3):
   ```
   sudo apt-get install -y git
   sudo git clone -b rally https://github.com/StevonS/carhud.git /opt/carhud
   sudo bash /opt/carhud/install.sh
   sudo reboot
   ```
   It first asks for a password for the Pi's own Wi-Fi, **CarHUD**: 8 to 63 letters, digits or symbols. Press Enter to have one made up. After that it runs by itself.
4. After the reboot, check it's running and get the addresses:
   ```
   carhud status
   carhud url
   ```
   The control panel is at `http://carhud.local/` from any device on the same Wi-Fi.
5. To see the car hotspot's password again:
   ```
   carhud wifi
   ```
   To change it: `carhud wifi password`.

Updating later: **Updates** in the phone app, or `carhud update`. Your settings in `/etc/carhud.conf` are kept.

---

## 4. Bench-test each part

Test each part on its own while it's still easy to reach.

### 4.1 HUD display

1. Power the display from a USB power supply (its USB port), and plug it into the Pi's HDMI port.
2. Run `carhud screens`. It should appear as `HDMI-1`, showing the HUD at 800×480.
3. In the control panel's **Screens** card, set it to **HUD** and tick **Mirror**. The windshield flips the picture, so it must be drawn mirrored. Tick **Flip** too if it reads upside down once it's on the dash.

### 4.2 3.5" debug LCD

1. **Power off.** Put electrical tape over the tops of the Pi's USB and Ethernet ports, and over any bare solder points under the LCD. An earlier short there stopped the Pi from booting.
2. Fit the LCD onto the **first 26 pins**, at the end of the header farthest from the USB ports, lined up with the Pi's edges.
3. Power on, then:
   ```
   sudo carhud lcd setup waveshare35a
   sudo reboot
   ```
4. It should show the debug console. If the screen stays white, try the next model: `carhud lcd list`.
5. If taps land in the wrong place, run `carhud lcd calibrate` and tap the five crosses.

### 4.3 Phone

- **Bluetooth:** run `carhud pair`, then pair from the phone's Bluetooth settings within two minutes. `carhud phone --check` shows its health.
- **Hotspot:** run `carhud wifi hotspot 10`, then join **CarHUD** from the phone with the password from step 3.5. Open `http://10.42.0.1/` for the phone page. After 10 minutes the Pi goes back to your home Wi-Fi. `carhud wifi log` shows each join attempt.

### 4.4 Sound

Plug in the USB sound card. In the control panel's **Sound output** card, pick it and press **Test**. Headphones in the sound card should hear the tone.

### 4.5 OBD (in the car)

1. Plug the adapter into the car's OBD port and the Pi's USB. Power the Pi from a USB car charger for now.
2. Start the engine, then run `carhud obd`. It should say the adapter is OK and show the car's voltage, about 13.5–14.5 V with the engine running.
3. If it says "UNABLE TO CONNECT" with the engine running, set `OBD_PROTOCOL=6` in `/etc/carhud.conf`, then `carhud restart`. Try 7, 8 or 9 if 6 doesn't work.

---

## 5. Build the relay board

![Relay board schematic](images/shutdown-circuit.svg)

The relay board does two jobs:

- **Power switching:** the relay connects the constant 12 V to the converter. It closes when the key is on (through Q1), or when the Pi holds it (through Q2).
- **Key sense:** the PC817 optocoupler tells the Pi when the key is turned off, without any 12 V reaching the Pi.

### Build it

1. Lay out the parts on perfboard as in the schematic, with screw terminals along one edge for the outside connections: **+12 V in, key-on in, GND, +12 V out, GND out, key sense, sense GND, hold**.
2. **Relay coil:** connect coil + to +12 V in. Connect coil − to the collectors of Q1 and Q2.
3. **D1** goes across the coil, with the **stripe toward +12 V**. It protects the transistors when the relay switches off.
4. **Q1** (key-on):
   - Emitter to GND.
   - Base through **R1 4.7 kΩ** to key-on in.
   - **R3 10 kΩ** from the base to GND.
5. **Q2** (hold):
   - Emitter to GND.
   - Base through **R2 1 kΩ** to the hold terminal.
   - **R4 10 kΩ** from the base to GND.
6. **Relay contacts:** connect COM to +12 V in, and NO (normally open) to +12 V out.
7. **Key sense:**
   - Key-on in → **R5 2.2 kΩ** → PC817 pin 1 (anode).
   - PC817 pin 2 (cathode) → GND.
   - **D2** across pins 1–2, stripe toward pin 1.
   - PC817 pin 4 → key sense terminal; pin 3 → sense GND terminal.
8. **TVS diode** (1.5KE24A): across the converter's input, stripe toward +.

2N2222 pins: with the flat face toward you and the legs down, they're usually **E-B-C** from left to right. Check the datasheet for your exact part: some versions (PN2222) are reversed.

### Test it on the bench

Use a 12 V bench supply or 12 V adapter, with nothing else connected yet.

1. 12 V to **+12 V in** and **GND**. The relay stays off, and +12 V out reads 0 V.
2. Also connect 12 V to **key-on in**. The relay clicks on, and +12 V out reads 12 V.
3. Remove key-on. The relay clicks off.
4. Connect 3.3 V (or a 1.5 V battery) between **hold** and GND. The relay clicks on, and off again when removed.
5. With key-on connected, measure between **key sense** and **sense GND** in diode mode or resistance. The PC817's output should conduct. With key-on removed, it shouldn't.

---

## 6. Wire the Pi's header pins

![Pi header pin map](images/pi-header.svg)

The 3.5" LCD covers pins 1–26, so CarHUD's wiring uses pins 27–40. There's little room under the LCD board: solder thin wires (26–28 AWG) to the **underside** of the Pi's header pins, or use low-profile right-angle connectors.

| Pi pin | Connects to | What for |
|---|---|---|
| 29 (GPIO 5) | Relay board **key sense** | Key on/off. CarHUD turns on the Pi's pull-up. |
| 30 (GND) | Relay board **sense GND** | |
| 31 (GPIO 6) | Relay board **hold** | Keeps the relay on while the Pi runs. **Leave unconnected until CarHUD's shutdown service is out.** |
| 33 (GPIO 13) | Display header **pin 12** (backlight enable) | Turns the backlight off if the display overheats |
| 37 (GPIO 26) | DS18B20 **white** | Temperature |
| 39 (GND) | DS18B20 **black** | |
| HDMI port | Display HDMI | Picture |
| micro-USB | Converter 5 V out (pigtail) | Power |

### The temperature sensor

1. **Measure first:** power the display alone and find its 3.3 V pin with the multimeter: header pin 1 or 17. Its datasheet disagrees on which of its two headers has it.
2. Sensor **red** → the display's 3.3 V pin. (The Pi's own 3.3 V pins are under the LCD.)
3. Sensor **white** → Pi pin 37. Sensor **black** → Pi pin 39.
4. Solder the **4.7 kΩ resistor between red and white**, at the sensor end, and cover it with heat-shrink.
5. Tape the sensor's metal tip to the middle of the display's back with foil tape or thermal tape.

### Power leads

- **Pi:** cut the micro-USB pigtail to the length you need (short is better). Red to converter OUT +, black to OUT −.
- **Display:** power it through its USB port (CON3) from the same converter output: a USB cable with its far end cut, red to OUT +, black to OUT −. Or use its header pins 2 (5 V) and 6 (GND).
- **Don't stack the display onto the Pi's header,** even though it has Pi-style pins.

---

## 7. Install it in the car

> Work with the car off and the key out. Keep wires away from the pedals, steering column and anything marked SRS or AIRBAG. Don't tap airbag, ABS, engine computer or fuel pump fuses.

### 7.1 Find two fuses

You need one fuse slot that's **always live** and one that's **live only with the key on**.

1. Open the fuse box (often at the end of the dash or under the steering column) and find its diagram.
2. Good choices:
   - **Constant:** interior lights, power locks or the horn.
   - **Key-on:** the radio, the accessory/cigarette socket, or the mirrors.
3. Check each with the test light (clip to a bare metal bolt): pull the fuse, probe both metal contacts in the empty slot.
   - Constant: one side lights with the key **out**.
   - Key-on: one side lights only with the key **on**.
4. Note which side of each slot is the live side.

### 7.2 Fit the add-a-fuse taps

1. Put the car's **original fuse** in the tap's lower slot and the new fuse in the upper slot: **5 A** for constant, **2 A** for key-on.
2. Plug the tap in so its **input leg goes into the live side** of the slot (check the tap's instructions for which leg). That way each fuse protects its own circuit.
3. Crimp 18 AWG wire to each tap's pigtail: **red** for constant, **orange** for key-on.

### 7.3 Ground

Pick a bolt that goes into bare body metal near the fuse box or behind the dash. Sand off any paint under it, crimp a ring terminal onto black 18 AWG wire, and bolt it down firmly. All grounds (relay board, converter) come back here.

### 7.4 Mount the electronics

- **Relay board and converter:** behind the dash or glovebox, on double-sided foam tape or with zip ties, away from heater ducts.
- **Pi:** somewhere it can breathe, with its heatsinks. The debug LCD should be visible or easy to reach.
- Wire everything as in the full diagram at the top of this guide: fuse taps → relay board → converter → Pi and display.

### 7.5 HUD display

![HUD mounting](images/hud-mounting.svg)

1. Put the **HUD film** on the inside of the windshield where the display will reflect, following its instructions (wet application, squeegee out the bubbles).
2. Place the display **face up** on the dash under the film, in front of the steering wheel, a little toward the middle.
3. Build or print a **hood** around it, so the sun can't hit the screen and only the glass sees it. Light-coloured or reflective outside, vented, with an air gap under the display. It's rated to run up to 70 °C, and a dark dash in summer sun gets close to that.
4. Sit in your normal driving position and adjust the angle until the picture sits just above the hood line. Check **Mirror** and **Flip** in the Screens card until it reads correctly.
5. Run the HDMI cable and power lead under the dash trim to the Pi.

### 7.6 OBD and sound

- **OBD:** plug the adapter in. If it hits your knee, use a low-profile 90° extension to mount the socket up out of the way.
- **Sound:** USB sound card → ground loop isolator → car AUX input.

---

## 8. First start and checks

1. **Before turning the key, measure** the converter's input: 0 V with the key off. Then turn the key: 12–14 V, and the relay clicks.
2. The Pi boots in about 30–40 seconds. The debug LCD shows the address and status.
3. Check the power supply is strong enough. `0x0` means fine; anything else means under-voltage, so shorten or thicken the micro-USB lead:
   ```
   vcgencmd get_throttled
   ```
4. With the engine running, run `carhud obd`. It should show live data.
5. **Manual gearbox only: teach it your gears** (a CVT has none to learn; leave *Gearbox* on CVT in the control panel). With a passenger running the command, drive through each gear, holding each one steady for 5–10 s above 15 km/h, then press Enter:
   ```
   carhud gears learn
   ```
6. **Pedal:** parked, press the accelerator to the floor once. The HUD's pedal reading then runs from 0 to 100%.
7. **Turning off (for now):** before switching the car off, run `sudo poweroff`, or wait for the CarHUD update with the automatic shutdown.

---

## 9. Everyday use

- **Key on:** everything powers up; the HUD shows within about 40 seconds.
- **Key off** (once the shutdown service is out): the debug LCD counts down 10 seconds, the Pi shuts down, then the relay switches everything off. Turning the key back on during the countdown cancels it.
- **Phone:** Bluetooth reconnects by itself. For GPS and navigation, join the CarHUD hotspot. It starts by itself about a minute after home Wi-Fi is gone.
- **Updates:** in the phone app, anywhere with mobile data, or `carhud update` at home on your Wi-Fi.

### Android Auto and the HUD on the same phone

**All wireless (recommended).** The RallyHUD Android app reaches the Pi over Bluetooth, and the phone's Wi-Fi stays free for wireless Android Auto.

1. Install the app (next section), at home.
2. On the Pi, run `carhud pair` (or desk → Phone → Pair a phone). In the phone's Bluetooth settings, pick **CarHUD** and confirm the code within two minutes. If it was paired before, that's enough.
3. Tap the gear next to CarHUD in the phone's Bluetooth settings and turn off **Media audio** and **Phone calls**, so those stay with the car.
4. Open the app and tap **Setup**. It lists what still has to be turned on: Bluetooth ("Nearby devices"), keep running, location, Google Maps directions. Home then says *Connected over Bluetooth*.
5. In the car, pair the phone with the car's own Bluetooth and accept Android Auto. Turn on **Wireless Android Auto** in the phone's Android Auto settings.
6. Remove (forget) the CarHUD Wi-Fi on the phone, or turn off its auto-connect: if the phone joins it, wireless Android Auto can't start.

After that nothing needs doing: getting in the car connects both. Planning a route, saved routes and the voice settings are in the app too, under **Routes and settings**: that is the phone page, over Bluetooth. It uses the phone's own internet to search for places.

In the app, open **Setup**, tap **Let it keep running** and allow it. Some phones have their own list too (Samsung: Settings → Battery → Background usage limits → Never sleeping apps → add RallyHUD).

**If the connection still drops:** the app shows the last connections and why each one ended (**Setup → Bluetooth → If it keeps dropping**). **Copy the connection report** there adds the Pi's side (also `carhud bluetooth`): what the Wi-Fi was doing at that moment, radio errors and low power. The Pi 3's Wi-Fi and Bluetooth share one antenna, so while the app is on Bluetooth the Pi's own Wi-Fi rests. A weak USB supply is a common cause: a Pi 3 wants 5 V and 2.5 A.

**With a cable.** Plug the phone into the car's USB port with a cable that carries data, turn off Wireless Android Auto, and join the CarHUD Wi-Fi if you don't use Bluetooth.

The app plays the co-driver as directions, and the music goes down while it speaks. Without the app (or on an iPhone), use **Share location** and **Play calls on this phone** on the phone page and keep it open.

If the location stops after a while with the screen off, the phone is closing the app to save battery: Settings → Apps → RallyHUD → Battery → **Unrestricted**.

If the voice is too quiet: **Co-driver → Volume** on the phone page goes to 150%. Android Auto also keeps a separate volume for directions: turn the car's volume knob while a call is being spoken.

### Changing pages on the car's screen (Android)

**RallyHUD** for Android puts the six pages, voice on/off and timer reset on the car's touchscreen through Android Auto. Android Auto treats it as a music app, because those are the ones it lets you install yourself; it plays nothing.

1. On the phone, open `http://carhud.local:8078/phone/rallyhud-remote.apk` (in the car: `http://10.42.0.1/phone/rallyhud-remote.apk`), allow the browser to install apps, and install it.
2. Open RallyHUD once near the Pi. It should say *Connected*.
3. In the phone's Settings, open **Android Auto**, scroll to **Version** and keep tapping it until it offers developer settings. Accept.
4. Three dots at the top → **Developer settings** → turn on **Unknown sources**.
5. In **Customize launcher**, tick RallyHUD. Disconnect the phone from the car and connect it again.
6. On the car's screen, open RallyHUD from the apps.

To update it, install the new file over the old one; if Android refuses, uninstall the old one first (it keeps no data). Its code and build script are in `android/`.

### Home Wi-Fi and the car's own hotspot

The Pi takes care of this by itself, all the time:

- **A Wi-Fi network it knows is there:** it uses that. A phone hotspot with your home network's name and password counts as home.
- **None is there for about 45 seconds:** it starts its own hotspot, **CarHUD**. `carhud wifi` shows the password, `carhud wifi password` changes it. Join it and open `http://10.42.0.1/`, or `ssh` to `10.42.0.1`.
- **While the hotspot runs,** it looks for a known network once a minute and switches to it. If somebody is using the hotspot, they get 5 minutes first.
- **While the RallyHUD app is on Bluetooth,** Wi-Fi rests: no hotspot and no searching, because both use the same antenna. Two minutes after the app is gone the hotspot is back. A network the Pi has joined stays on, so `ssh` at home keeps working. Parked, it looks for a known network every 5 minutes. `PHONE_AP_REST=0` in `/etc/carhud.conf` turns this off.
- **If joining fails,** the hotspot comes back and it tries again 5 minutes later.

A hotspot you start with `carhud wifi hotspot` stays until its time is up, `carhud wifi home`, or a restart. `carhud wifi log` shows every switch and why. `PHONE_AP=` in `/etc/carhud.conf` can be `auto`, `on` (always the hotspot) or `off`.

With wireless Android Auto, don't let the phone join CarHUD by itself: it needs its Wi-Fi for the car. Forget the network on the phone after using it, or turn off auto-connect for it.

### Live readings and tips

**Live readings and tips** in the app (or `http://carhud.local/live`) shows the car right now: temperatures, boost, fuel use, battery and more, each with what it means, and the most important tip on top. In Android Auto it's the **Live** tab. Android Auto only lets this kind of app show lists, so there it's rows that refresh every couple of seconds; tap one for what it means and the highest value of the drive.

### Trips

The app keeps its own copy of every trip, so Trips opens with the Pi switched off. While you drive it copies the trip so far every minute or two; the finished trip replaces it the next time the HUD is connected. Older trips are copied one by one while connected. Deleting a trip in the app deletes it on the Pi too; deleting it in a browser leaves the phone's copy. Removing the app removes its copies.


Every drive records itself. It starts with the engine and ends two minutes after it stops, or when the Pi loses power. Open **Trips** in the RallyHUD app, or `http://carhud.local/trips` on a computer.

- The OBD cable gives the engine's readings, speed and fuel. The phone's **Share location** gives the map, height and cornering. Either works without the other.
- Which readings there are depends on the car. Fuel is estimated from the air flow if the car doesn't report it.
- Drives under 300 m aren't kept. The demo and test drives are never recorded.
- The files are in `~/.carhud/trips` on the Pi, and go nowhere else unless you save or copy them. They hold where you've been, and anyone on the Pi's Wi-Fi or your home network can open the page. An hour takes well under 1 MB. Recording pauses when the card has less than 300 MB free; nothing is deleted by itself.
- `TRIP_RECORD=0` in `/etc/carhud.conf` turns recording off.

### Grades

| Grade | Looks at | Held against |
|---|---|---|
| Smooth driving | Hard braking, acceleration and cornering, throttle stabs, steady speed | How often per 10 km |
| Spirited driving | At least 5 bends taken at some pace: how steady, braking before or in the bend, how alike | Itself; more speed or more g earns nothing |
| Fuel economy | L/100 km | The official rating (12.7 city, 9.4 highway), mixed to your average speed. The note compares with your own trips |
| Engine performance | Boost when flat out, fuel mixture, heat of the intake air | Subaru's 0.83 bar until there are 3 trips with a full-throttle pull, then your own usual |
| Engine health | Fault codes, coolant, oil, fuel correction, voltage, idle | The temperature limits in the settings, and the usual workshop limits |
| Engine care | Pushing it cold, the redline, high boost at low revs | Seconds |

A+ is 95 and up, A 87, B 75, C 60, D 45. Apart from the fuel rating, boost and fuel correction, the scales are round numbers chosen for this project: good for comparing your trips, not a standard. The rules are in `server/grades.js` and `server/care.js`. The grades can't replace a mechanic: OBD doesn't show knock, oil level or wear.

The Pi often loses its power with the key. The phone then shows the notification about two minutes later, from the last grades it got. On the HUD you only see them if the Pi still has power.

After a tune or new parts, tap **I changed the car** at the bottom of any trip, and boost and fuel are compared with trips from then on.

### Speed differs from the speedometer

Speedometers read slightly high by design. In **Routes and settings → Match my speedometer**, pick the change that makes the HUD agree at a steady speed: if the car shows 102 when the HUD shows 100, choose +2%. Have a passenger do it. The HUD then repeats the speedometer, not a more exact speed.

### Google Maps directions on the HUD (Android)

Google gives other apps no access to its live route, so the RallyHUD app reads the next turn from Google Maps' navigation notification and sends it to the Pi.

1. In the RallyHUD app, open **Setup**, tap **Allow it** under *Google Maps directions* and switch RallyHUD on. If the switch is greyed out: phone Settings → Apps → RallyHUD → three dots → **Allow restricted settings**, then try again.
2. Start navigating in Google Maps, on the phone or the car's screen.
3. The Map page shows where you are and the streets around you, with or without a route. While navigating it adds the next turn, distance, what's left and the arrival time. The other pages show the next turn along the bottom. With *Share location* on, the Pi also follows Google's turns on its own map (OpenStreetMap), and the co-driver reads the bends along the way.

If a route is also running in RallyHUD, the HUD shows whichever was started last.

**No directions on the HUD?** While Google Maps is navigating, open the RallyHUD app, **Setup → Google Maps directions → If directions don't show**:

| It says | Do this |
|---|---|
| Not allowed yet | Step 1 |
| Allowed, but Android hasn't started it | Switch RallyHUD off and on again in the notification access list |
| Listening. Google Maps hasn't shown any directions | Check that Google Maps' notifications are on (phone Settings → Apps → Maps → Notifications) |
| Google Maps said …, the HUD read: nothing | The words weren't understood: tap **Copy what Google Maps said**; the reading is in `server/gmaps.js` |
| not sent: the HUD can't be reached | The Bluetooth link: see the top of the app |

---

### Updating from the phone

**Updates** in the app has a **Check for updates** button. Nothing checks or installs by itself. When there's something new, **Update the HUD** makes the Pi fetch it from GitHub over Bluetooth, with your phone's mobile data. Do it parked, and keep the car's power on until it says it went well. **Get app** downloads the new app in your browser.

- **It needs one `carhud update` first,** which asks for your password a last time. That allows the HUD to run a single thing without it: `/usr/local/sbin/carhud-apply`, which updates this project from GitHub or restarts the Pi, and takes no other orders. Your password and `sudo` stay as they are.
- The connection is encrypted between the Pi and GitHub: the phone passes it on and can't change it. The way out only reaches GitHub, and only works over Bluetooth with a paired phone.
- Now and then an update brings new system packages. Those are too big for Bluetooth, and the app then asks for one `carhud update` on Wi-Fi.
- `PHONE_UPDATES=0` in `/etc/carhud.conf`, then `carhud update`, takes the permission away.

### The phone as the car's screen

**Drive screen on this phone** is for a phone in a holder, without Android Auto: speed, the next turn, the co-driver's next notes, boost and temperatures, warnings, and buttons for the HUD's pages. Set it up before you drive off. The voice comes out of the phone. Without the HUD it shows the phone's own speed and Google Maps' next turn.

### When the connection drops on a drive

The Pi keeps recording the car, and the phone keeps recording where you are. At the next connection, even days later, the phone hands over the missing part of the route, the Pi puts it into the trip, and the app copies the finished trip again. **Trips** on the home screen says when something is still waiting. What neither of them saw stays empty: with the Pi off there are no engine readings.

### The Garage

In the app, tap **Set up your garage** and type the odometer. After that:

- **Due** lists what the car needs, the most urgent first. *No record yet* means it should have been done by now but nobody wrote it down: look in the service history, then tap **Done** and give the real date.
- **Checks** has lists for a car you just bought, every month, before and after winter, and hard drives.
- **To get** is what's worth buying. Tick the winter tires there, and the app reminds you in November and April.
- **History** is everything that was done. The app keeps a copy in Downloads; **Send a copy** puts one somewhere safer.
- **Notes** is for anything else, with a reminder if you give it a day.
- **Car** has the warranty, your extended warranty and prepaid plans, the plan (normal or hard use) and the numbers: oil, pressures, torque.

The odometer goes on with every recorded trip. Correct it now and then if you also drive without the HUD.

## 10. Troubleshooting

| Problem | Likely cause | Fix |
|---|---|---|
| Pi won't boot with the 3.5" LCD on: steady red light, a few green blinks | The LCD's underside is shorting on the USB/Ethernet ports | Tape over them; refit with the power off |
| Under-voltage warnings, random reboots | Thin or long 5 V lead | Shorter, thicker micro-USB lead; check `vcgencmd get_throttled` |
| Relay doesn't click with the key on | Wrong fuse slot, or transistor pins reversed | Recheck the key-on fuse with the test light; check Q1's E-B-C order |
| Relay buzzes or chatters | Low voltage at the coil while cranking | Normal during cranking; if constant, check the ground |
| HUD display blank | No power to its USB port, or HDMI not detected | Check 5 V at the display; run `carhud screens` |
| HUD reads backwards | Mirror not set | Screens card: tick Mirror (and Flip if upside down) |
| Double image on the windshield | No HUD film | Fit the film where the display reflects |
| Bluetooth keeps dropping, and `carhud bluetooth` counts broken Bluetooth messages or power dips | The Pi 3 Model B loses bytes from its Bluetooth chip when it's busy or its power dips | Fix the power first: a 5 V supply good for 2.5 A or more, with a short, thick micro-USB cable, and the screen on its own supply. The update also slows that line down (`krnbt_baudrate` in `config.txt`; restart the Pi once) |
| OBD readings keep dropping | Weak power to the Pi, a loose plug, or the adapter | They come back by themselves within seconds. `carhud bluetooth` shows power, USB and OBD trouble with the times |
| `obd: … UNABLE TO CONNECT` | Car off, or the adapter can't find the protocol | Engine on; set `OBD_PROTOCOL=6`, then `carhud restart` |
| Phone can't join the hotspot | Old saved network on the phone | Forget the CarHUD network on the phone, join again; check `carhud wifi log` |
| Hum on the car speakers | Ground loop | Ground loop isolator between the sound card and AUX |
| Wrong gear on the HUD | Ratios not learned yet | `carhud gears learn` |
| Display goes dark in summer | Overheating | Better hood and vents; take it off the dash when parked in the sun |

More commands: see the [README](../README.md#command-line-carhud) or run `carhud help`.

---

### About the diagrams

The images in `docs/images/` are generated by `docs/images/src/make_diagrams.py`. Change the script and run it again to update them:

```
python3 docs/images/src/make_diagrams.py
```
