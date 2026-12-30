#!/bin/bash
# Fetches the Evangelion HUD (github.com/PenguinDukeYDAuto/idrive7-EVAHUD) and bakes its fonts. install.sh runs it; it only
# does what's missing. It needs the internet the first time (about 20 MB, and a few minutes of work on a Pi 3).
#   eva-setup.sh EVA_DIR STATE_DIR USER       3: no internet now, 1: something else
set -euo pipefail
EVA_DIR=$1 STATE=$2 OWNER=$3; DIR=$(cd "$(dirname "$(readlink -f "$0")")/.." && pwd)
EVA_URL=https://github.com/PenguinDukeYDAuto/idrive7-EVAHUD.git
EVA_REF=$(cat "$DIR/eva.ref")
FONTS=$EVA_DIR/tools/fonts-src; SUBDIR=$STATE/fonts; BAKED=$EVA_DIR/apps/eva_hud/hud/fonts
FACES="BarlowCondensed-Bold BarlowCondensed-SemiBold BarlowSemiCondensed-SemiBold BarlowSemiCondensed-Medium Barlow-Medium"
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=safe.directory GIT_CONFIG_VALUE_0="$EVA_DIR"

# your own MatissePro, if you have a licence: put it in /var/lib/carhud/fonts/
MATISSE_FILE=$(ls "$SUBDIR"/MatissePro-EB.otf /opt/carhud.old/fonts/MatissePro-EB.otf /boot/firmware/carhud-setup/fonts/MatissePro-EB.otf 2>/dev/null | head -n1 || true)
if [ -n "$MATISSE_FILE" ]; then MATISSE=$SUBDIR/MatissePro-EB.otf SCALES=
else MATISSE=$SUBDIR/ShipporiMinchoB1-ExtraBold.ttf SCALES="label=0.8,line=0.8,motto=0.9,word=0.9"; fi      # its glyphs run taller: a few sizes shrink to fit
KEY="$EVA_REF $(basename "$MATISSE") $SCALES $(sha1sum "$DIR/tools/eva_bake.py" | cut -c1-12)"
HAVE=$(git -C "$EVA_DIR" rev-parse HEAD 2>/dev/null || true)
if [ "$HAVE" = "$EVA_REF" ] && [ "$(cat "$STATE/fonts.key" 2>/dev/null || cat "$STATE/fonts" 2>/dev/null)" = "$KEY" ] && [ -n "$(ls -A "$BAKED" 2>/dev/null)" ]; then echo "ready"; exit 0; fi

curl -fsS -m 10 -o /dev/null https://raw.githubusercontent.com/StevonS/carhud/rally/VERSION || { echo "no internet right now"; exit 3; }
if [ "$HAVE" != "$EVA_REF" ]; then
    if [ -z "$HAVE" ]; then rm -rf "$EVA_DIR.new"; git clone --quiet "$EVA_URL" "$EVA_DIR.new"; rm -rf "$EVA_DIR"; mv "$EVA_DIR.new" "$EVA_DIR"; fi
    git -C "$EVA_DIR" cat-file -e "$EVA_REF^{commit}" 2>/dev/null || git -C "$EVA_DIR" fetch --quiet origin "$EVA_REF" || git -C "$EVA_DIR" fetch --quiet origin
    git -C "$EVA_DIR" checkout --quiet -f "$EVA_REF"
fi
echo "HUD project at $(echo "$EVA_REF" | cut -c1-7)"
mkdir -p "$FONTS"; [ -d "$SUBDIR" ] || { rm -f "$SUBDIR"; mkdir -p "$SUBDIR"; }
get() { [ -s "$1" ] || { curl -fsSL --retry 3 --connect-timeout 15 -o "$1.part" "$2" && mv "$1.part" "$1"; }; }
for f in $FACES; do get "$FONTS/$f.ttf" "https://raw.githubusercontent.com/jpt/barlow/main/fonts/ttf/$f.ttf"; done
if [ -n "$MATISSE_FILE" ]; then cp -n "$MATISSE_FILE" "$SUBDIR/" 2>/dev/null || true
else get "$MATISSE" https://raw.githubusercontent.com/google/fonts/main/ofl/shipporiminchob1/ShipporiMinchoB1-ExtraBold.ttf; fi
echo "baking its fonts with $(basename "$MATISSE") (a few minutes on a Pi 3)..."
MATISSE="$MATISSE" EVA_FONT_SCALES="$SCALES" python3 "$DIR/tools/eva_bake.py" "$EVA_DIR"
echo "$KEY" > "$STATE/fonts.key"
chown -R "$OWNER:$OWNER" "$EVA_DIR"
echo "ready"
