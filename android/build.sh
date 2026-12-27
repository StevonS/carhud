#!/bin/bash
# Builds web/phone/rallyhud-remote.apk without Gradle or Android Studio. On Ubuntu/Debian:
#   sudo apt install aapt apksigner dalvik-exchange libandroid-23-java zipalign default-jdk-headless
# Signed with a key made on this computer (~/.rallyhud/key.jks). A copy signed elsewhere has to be uninstalled first;
# the app keeps no data, so nothing is lost.
set -euo pipefail
cd "$(dirname "$0")"
JAR=$(ls /usr/lib/android-sdk/platforms/android-*/android.jar | head -1); OUT=$(mktemp -d); APK=../web/phone/rallyhud-remote.apk
aapt package -f -m -J "$OUT" -M AndroidManifest.xml -S res -I "$JAR" -0 arsc -F "$OUT/a.apk"
rm -f "$APK"
mkdir "$OUT/c"; javac -nowarn -source 8 -target 8 -bootclasspath "$JAR" -d "$OUT/c" src/ca/rallyhud/remote/*.java "$OUT"/ca/rallyhud/remote/R.java 2>&1 | grep -v '^warning\|^Picked\|^[0-9]* warning' || true
[ -f "$OUT/c/ca/rallyhud/remote/CarService.class" ]
dalvik-exchange --dex --min-sdk-version=26 --output="$OUT/classes.dex" "$OUT/c"
(cd "$OUT" && aapt add a.apk classes.dex >/dev/null)
zipalign -f 4 "$OUT/a.apk" "$OUT/b.apk"
KEY=${RALLYHUD_KEY:-$HOME/.rallyhud/key.jks}
[ -f "$KEY" ] || { mkdir -p "$(dirname "$KEY")"; keytool -genkeypair -keystore "$KEY" -storepass rallyhud -alias k -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=RallyHUD" 2>/dev/null; }
apksigner sign --ks "$KEY" --ks-pass pass:rallyhud --min-sdk-version 26 --out "$APK" "$OUT/b.apk"
rm -rf "$OUT" "$APK.idsig"; ls -l "$APK"
