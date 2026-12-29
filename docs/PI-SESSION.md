# Working on the Pi itself: faster start, less running

For a Claude Code session on a computer that reaches the Pi over SSH. Nothing here has been tried on the real Pi yet: measure first, change one thing, reboot, measure again, and keep a list of what was changed and how to undo it.

**Goal.** From power on to the HUD drawing, as short as possible, and nothing running that the HUD doesn't need.

**Before anything.** Ask the owner for a copy of the memory card (or make one), and which screens are in use: HUD only, or also the desk (second screen) and the 3.5" LCD. Ask before removing packages, changing `config.txt` or `cmdline.txt`, or rebooting.

**Measure.** `systemd-analyze`, `systemd-analyze blame`, `systemd-analyze critical-chain graphical.target`, `free -m`, `ps aux --sort=-rss | head -20`, `vcgencmd get_throttled`, `vcgencmd measure_temp`, and the time in `journalctl -b -u carhud` until "RallyHUD ... on port". Time the picture too: when the browser first asks for `/hud`. Three starts each, since the first after a change is slower.

**Likely gains, to be checked, not assumed**
- `NetworkManager-wait-online`, `apt-daily*`, `man-db`, `ModemManager`, `cups*`, `triggerhappy`, `packagekit`, `udisks2`, `colord`, `cloud-init`: turn off what's there and unused. Do updates by hand instead.
- `config.txt`: `boot_delay=0`, `disable_splash=1`; `cmdline.txt`: `quiet`. Leave the display lines alone.
- Only the HUD on screen: the desktop parts (`lightdm`, `tint2`, `pcmanfm`) can make way for a service that starts X and the HUD's browser directly. That's likely the biggest gain and the biggest change: do it last, as an option in `install.sh`, with a way back.
- Chromium's start: its profile on the card, extensions and first-run checks off. Check `system/carhud-screens`.
- The 1 GB swap file on the card: compare with zram.

**Has to stay.** `carhud`, `carhud-wifi-auto`, `carhud-audio`, `bluetooth`, `NetworkManager`, `hostapd` and `dnsmasq-base` (the car hotspot), `avahi-daemon` (`carhud.local`), `ssh`, `bluez-alsa` if music plays through the Pi. Time sync, or the dates of trips are wrong. Don't make the card read-only: trips and the last position are saved on it, and the power goes with the key.

**Put it in the project.** What works goes into `install.sh`, safe to run twice, so `carhud update` keeps it. Only on the `rally` branch. Run the tests in `test/` before pushing.
