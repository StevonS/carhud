# wifi-password.sh: asks for the car hotspot's password and saves it. Used by install.sh and carhud-wifi (sourced).
# Talks to the terminal itself (/dev/tty), so it works inside the installer's log and nothing typed ends up in that log.

wifi_can_ask() { { : < "${CARHUD_TTY:-/dev/tty}"; } 2>/dev/null && { : >> "${CARHUD_TTY:-/dev/tty}"; } 2>/dev/null; }

# says what's wrong with a password; nothing when it's fine
wifi_password_problem() {
    if printf '%s' "$1" | LC_ALL=C grep -q '[^ -~]'; then echo "Only plain letters, digits and symbols work (no accents or emoji)."
    elif [ ${#1} -lt 8 ]; then echo "That's ${#1} characters. It needs at least 8."
    elif [ ${#1} -gt 63 ]; then echo "That's ${#1} characters. It can have at most 63."
    else case "$1" in [\ \"\']*|*[\ \"\']) echo "It can't start or end with a space or a quote.";; esac; fi
}

# wifi_ask_password NAME CURRENT -> the answer in WIFI_NEW; empty: keep what there is. 1: nobody answered
wifi_ask_password() {
    local tty=${CARHUD_TTY:-/dev/tty} bad; WIFI_NEW=
    exec 8<"$tty" 7>>"$tty"
    { echo; echo "Choose a password for the Pi's own Wi-Fi, \"$1\". You'll type it on your phone or laptop to connect in the car."
      echo "8 to 63 letters, digits or symbols. You'll see it as you type."
      if [ -n "$2" ]; then echo "Press Enter to keep the one you have: $2"; else echo "Press Enter to have one made up for you."; fi; } >&7
    while :; do
        printf 'Password: ' >&7
        # nobody there after three minutes: go on without
        if ! IFS= read -r -t "${CARHUD_ASK_WAIT:-180}" -u 8 WIFI_NEW; then WIFI_NEW=; echo >&7; echo "No answer, so it stays as it is. Later: carhud wifi password" >&7; exec 8<&- 7>&-; return 1; fi
        [ -z "$WIFI_NEW" ] && break
        bad=$(wifi_password_problem "$WIFI_NEW"); [ -z "$bad" ] && break
        echo "$bad Try again." >&7
    done
    exec 8<&- 7>&-
}

# wifi_save_password FILE PASSWORD: in place, so the file keeps its owner and rights
wifi_save_password() {
    local new; new=$(WIFI_PW=$2 awk '/^PHONE_AP_PASSWORD=/ { if (!done) print "PHONE_AP_PASSWORD=" ENVIRON["WIFI_PW"]; done = 1; next } { print } END { if (!done) print "PHONE_AP_PASSWORD=" ENVIRON["WIFI_PW"] }' "$1") || return 1
    printf '%s\n' "$new" > "$1"
}
