# Working on the Pi itself: faster start, less running

For a Claude Code session on a computer that reaches the Pi over SSH. Nothing here has been tried on the real Pi yet: measure first, change one thing, reboot, measure again, and keep a list of what was changed and how to undo it.

**Goal.** From power on to the HUD drawing, as short as possible, and nothing running that the HUD doesn't need.

**Before anything.** The owner uses **only the HUD screen**: no desk (second screen) and no 3.5" LCD, so everything that's only there for those can go (his answer, 29 December 2026). Ask for a copy of the memory card (or make one) first. Ask before removing packages, changing `config.txt` or `cmdline.txt`, or rebooting.

**Measure.** `systemd-analyze`, `systemd-analyze blame`, `systemd-analyze critical-chain graphical.target`, `free -m`, `ps aux --sort=-rss | head -20`, `vcgencmd get_throttled`, `vcgencmd measure_temp`, and the time in `journalctl -b -u carhud` until "RallyHUD ... on port". Time the picture too: when the browser first asks for `/hud`. Three starts each, since the first after a change is slower.

**Likely gains, to be checked, not assumed**
- `NetworkManager-wait-online`, `apt-daily*`, `man-db`, `ModemManager`, `cups*`, `triggerhappy`, `packagekit`, `udisks2`, `colord`, `cloud-init`: turn off what's there and unused. Do updates by hand instead.
- `config.txt`: `boot_delay=0`, `disable_splash=1`; `cmdline.txt`: `quiet`. Leave the display lines alone.
- **The desktop** (`lightdm`, `lightdm-gtk-greeter`, `openbox`, `tint2`, `pcmanfm`) makes way for a service that starts X and the HUD's one browser window directly. Likely the biggest gain and the biggest change: do it last, as a setting that `install.sh` follows, with one command to go back. Two steps: first drop `tint2` and `pcmanfm` from the openbox autostart (small, easy to undo), then replace `lightdm` and `openbox`.
  - The server runs `carhud-screens` with `DISPLAY=:0` and `~/.Xauthority` (`server/main.js`, `server/screens.js`), and `carhud update` reopens the screens when it finds `Xorg` (`install.sh`). Keep both working.
  - X must start as the same user, without a password, and without blanking (`-s 0 -dpms`). `unclutter` hides the pointer.
  - If X or the browser stops, it has to come back by itself.
- **Not needed with one screen:** `lxterminal`, `mousepad`, `obconf`, `xterm`, `ffmpeg` (only for the LCD). Removing them saves space on the card, hardly any time, so it isn't urgent.
- **Chromium's start:** `carhud-screens` keeps its profile in `/tmp`, so it may start from nothing every time. Compare with a profile that stays. The fixed waits in that script (`sleep`) are worth a look too.
- The 1 GB swap file on the card: compare with zram.

**Has to stay.** `carhud`, `carhud-wifi-auto`, `carhud-audio`, `bluetooth`, `NetworkManager`, `hostapd` and `dnsmasq-base` (the car hotspot), `avahi-daemon` (`carhud.local`), `ssh`, `bluez-alsa` if music plays through the Pi. Time sync, or the dates of trips are wrong. Don't make the card read-only: trips and the last position are saved on it, and the power goes with the key.

**Put it in the project.** What works goes into `install.sh`, safe to run twice, so `carhud update` keeps it. Only on the `rally` branch. Run the tests in `test/` before pushing.
