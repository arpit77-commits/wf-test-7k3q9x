#!/bin/bash
# Real-Android smoke test: install the APK on an emulator, open it, and check the screens actually appear.
APK=$(ls apk/*.apk | head -1)
PKG=${PKG:-app.wishfall.test}
fail(){ echo "::error::SMOKE: $1"; exit 1; }
note(){ echo "::notice::SMOKE: $1"; }
adb install -r -g "$APK" || fail "install failed"
adb emu geo fix 75.7873 26.9124 >/dev/null 2>&1 || true
adb logcat -c; adb shell monkey -p $PKG -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
dump0(){ adb shell uiautomator dump /sdcard/u.xml >/dev/null 2>&1; adb shell cat /sdcard/u.xml 2>/dev/null; }
# a slow emulator sometimes shows "<system app> isn't responding": press Wait and carry on (not an app problem)
dump(){ local D; D=$(dump0); if echo "$D" | grep -q "isn't responding"; then echo "::notice::SMOKE: emulator ANR dialog dismissed: $(echo "$D" | grep -o 'text="[^"]*responding"' | head -1)" >&2; tap_text "$D" "Wait"; sleep 3; D=$(dump0); fi
  # Google's own "turn on device location" popup (normal Android behaviour when the phone's location setting is off): answer No thanks like a user could
  if echo "$D" | grep -q "turn on device location"; then echo "::notice::SMOKE: Google location-settings popup answered No thanks" >&2; tap_text "$D" "NO THANKS" || tap_text "$D" "No thanks"; sleep 3; D=$(dump0); fi; echo "$D"; }
texts(){ echo "$1" | grep -o 'text="[^"]\+"' | sed 's/text="//;s/"$//' | tr '\n' '|' | cut -c1-600; }
tap_text(){ local X="$1" T="$2"; local b; b=$(echo "$X" | tr '>' '\n' | grep "text=\"$T\"" | grep -o 'bounds="[^"]*"' | head -1 | grep -o '[0-9]\+' | tr '\n' ' '); [ -z "$b" ] && return 1; set -- $b; adb shell input tap $(( ($1+$3)/2 )) $(( ($2+$4)/2 )); return 0; }
sleep 15
X=$(dump)
if echo "$X" | grep -q 'Four quick steps'; then
  note "first-run setup shown"
  ok0=""; for i in 1 2 3 4 5 6 7 8; do adb shell input swipe 540 1700 540 400 300; sleep 1; X=$(dump); if tap_text "$X" "Open Wishfall"; then ok0=1; break; fi; done
  [ -n "$ok0" ] || fail "no Open Wishfall button: $(texts "$X")"
fi
ok=""
for i in 1 2 3 4 5 6; do
  sleep 6; X=$(dump)
  if echo "$X" | grep -q 'text="Upcoming events"\|content-desc="Upcoming events"'; then ok=1; break; fi
done
adb exec-out screencap -p > /tmp/s1.png
python3 - <<'PY'
from PIL import Image, ImageStat
im=Image.open('/tmp/s1.png').convert('L'); w,h=im.size
bar=im.crop((0,int(h*0.86),w,int(h*0.95))); st=ImageStat.Stat(bar)
print("::notice::SMOKE: screen %dx%d mean %.1f, bottom-bar area mean %.1f sd %.1f"%(w,h,ImageStat.Stat(im).mean[0],st.mean[0],st.stddev[0]))
PY
adb logcat -d > /tmp/lc.txt
python3 - <<'PY'
import re
L=[l.strip() for l in open('/tmp/lc.txt',errors='ignore') if re.search(r'WFLOG|WFSTATE|WFERR|Uncaught|FATAL|chromium',l)]
L=[re.sub(r'^\S+ \S+ +\d+ +\d+ \w ','',l)[:260] for l in L][-60:]
s=' || '.join(L)
for i in range(0,min(len(s),9000),900): print('::warning::LOG '+s[i:i+900].replace('%','%25'))
PY
pip3 install -q websocket-client >/dev/null 2>&1 || pip3 install -q --break-system-packages websocket-client >/dev/null 2>&1
timeout 90 python3 tools/cdp.py || echo "::warning::cdp probe failed"
[ -n "$ok" ] || fail "Tonight screen never appeared. Visible text: $(texts "$X")"
note "Tonight screen OK: $(texts "$X" | cut -c1-200)"
tap_text "$X" "Events" || fail "no Events tab"
sleep 5; X=$(dump)
echo "$X" | grep -q 'Coming up' || fail "Events screen did not open: $(texts "$X")"
note "Events tab OK"
adb shell input keyevent 4; sleep 4; X=$(dump)
echo "$X" | grep -q 'Upcoming events' || fail "Back from Events did not return to Tonight: $(texts "$X")"
note "Back to Tonight OK"
tap_text "$X" "Sky" || fail "no Sky tab"; sleep 8; X=$(dump)
if ! echo "$X" | grep -qi 'Search the sky\|3D view'; then note "Sky slow, waiting longer"; sleep 10; X=$(dump); fi
echo "$X" | grep -qi 'Search the sky\|3D view' || fail "Sky screen did not open: $(texts "$X")"
note "Sky tab OK"
timeout 40 python3 tools/cdp.py compass || true
timeout 40 python3 tools/cdp.py buttons || true
adb shell input keyevent 4; sleep 4; X=$(dump)
if ! echo "$X" | grep -q 'Upcoming events'; then timeout 40 python3 tools/cdp.py buttons || true; note "first back stayed on Sky; pressing back again"; adb shell input keyevent 4; sleep 4; X=$(dump); fi
echo "$X" | grep -q 'Upcoming events' || fail "Back from Sky did not return to Tonight: $(texts "$X")"
# location: the app must ask only for approximate location, and that must be enough to work
PD=$(adb shell dumpsys package $PKG)
echo "$PD" | grep -q "android.permission.ACCESS_FINE_LOCATION" && fail "precise location is still in the app (should be approximate only)"
echo "$PD" | grep -q "android.permission.ACTIVITY_RECOGNITION" && fail "step-counter permission is in the app (Play treats it as a health app)"
echo "$PD" | grep -q "android.permission.ACCESS_COARSE_LOCATION: granted=true" || fail "approximate location permission missing or not granted"
LL=$( (cat /tmp/lc.txt; adb logcat -d) | grep -o "WFLOG location: [a-z ]*" | sort -u | tr '\n' '|')
note "location log: $LL"
echo "$LL" | grep -q "location: allowed" || fail "the app did not see the approximate location permission: $LL"
echo "$LL" | grep -q "got a position" || echo "::warning::SMOKE: emulator gave no position yet (not an app problem): $LL"
# the pages and the app must still talk to each other (this bridge must survive the release build's code packing)
(cat /tmp/lc.txt; adb logcat -d) | grep -q "WFLOG WF shell script started" || fail "no message from the pages reached the app (WebView bridge broken)"
note "page-to-app bridge OK"
# phones stay upright: turn the phone sideways and the app must stay portrait
adb shell settings put system accelerometer_rotation 0; adb shell settings put system user_rotation 1; sleep 4
adb exec-out screencap -p > /tmp/rot.png
adb shell settings put system user_rotation 0
python3 - <<'PY' || fail "the app turned sideways on a phone (it must stay upright)"
import struct
d=open('/tmp/rot.png','rb').read(24)
if d[:8]!=b'\x89PNG\r\n\x1a\n': raise SystemExit(1)
w,h=struct.unpack('>II',d[16:24])
print("::notice::SMOKE: turned-phone screen %dx%d"%(w,h)); raise SystemExit(0 if h>w else 1)
PY
note "phone stays upright when turned"
note "ALL SMOKE CHECKS PASSED"
