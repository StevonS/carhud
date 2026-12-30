#!/bin/bash
# Builds web/phone/rallyhud-remote.apk without Gradle or Android Studio. On Ubuntu/Debian:
#   sudo apt install aapt apksigner dalvik-exchange libandroid-23-java zipalign default-jdk-headless
# Signed with a key made on this computer (~/.rallyhud/key.jks). A copy signed elsewhere has to be uninstalled first;
# that deletes the phone's own copies of the trips; the Pi still has what's on it.
set -euo pipefail
cd "$(dirname "$0")"
JAR=$(ls /usr/lib/android-sdk/platforms/android-*/android.jar | head -1); OUT=$(mktemp -d); APK=../web/phone/rallyhud-remote.apk
python3 page.py "$OUT/assets"
aapt package -f -m -J "$OUT" -M AndroidManifest.xml -S res -A "$OUT/assets" -I "$JAR" -0 arsc -F "$OUT/a.apk"
mkdir "$OUT/c"; javac -nowarn -source 8 -target 8 -bootclasspath "$JAR" -d "$OUT/c" src/ca/rallyhud/remote/*.java "$OUT"/ca/rallyhud/remote/R.java > "$OUT/log" 2>&1 || { cat "$OUT/log"; exit 1; }
dalvik-exchange --dex --min-sdk-version=26 --output="$OUT/classes.dex" "$OUT/c"
(cd "$OUT" && aapt add a.apk classes.dex >/dev/null)
python3 - "$OUT/a.apk" "$OUT/m.apk" <<'P'
import struct, sys, zipfile
old, new = struct.pack('<I', 0x0101001a), struct.pack('<I', 0x01010599)          # initOrder -> foregroundServiceType
with zipfile.ZipFile(sys.argv[1]) as a, zipfile.ZipFile(sys.argv[2], 'w') as z:
    for i in a.infolist():
        d = a.read(i)
        if i.filename == 'AndroidManifest.xml':
            assert d.count(old) == 1, 'initOrder should appear once, in the list of attribute ids'
            d = d.replace(old, new)
        z.writestr(zipfile.ZipInfo(i.filename, (2020, 1, 1, 0, 0, 0)), d, i.compress_type)
P
zipalign -f 4 "$OUT/m.apk" "$OUT/b.apk"
KEY=${RALLYHUD_KEY:-$HOME/.rallyhud/key.jks}
[ -f "$KEY" ] || { mkdir -p "$(dirname "$KEY")"; keytool -genkeypair -keystore "$KEY" -storepass rallyhud -alias k -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=RallyHUD" 2>/dev/null; }
apksigner sign --ks "$KEY" --ks-pass pass:rallyhud --min-sdk-version 26 --out "$APK" "$OUT/b.apk"
sed -n 's/.*android:versionName="\([0-9.]*\)".*/\1/p' AndroidManifest.xml > ../web/phone/app-version.txt       # what the HUD and the app's Updates page go by
rm -rf "$OUT" "$APK.idsig"; ls -l "$APK"
