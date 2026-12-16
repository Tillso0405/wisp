#!/usr/bin/env bash
# Emulator-Test: installiert die APK, macht Screenshots der Hauptseiten und prüft auf Abstürze.
APP=app.wisp.browser
mkdir -p shots
shot() { adb exec-out screencap -p > "shots/$1.png"; }

tap_desc() {
  adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1 || return 0
  local b
  b=$(adb shell cat /sdcard/ui.xml | grep -o "content-desc=\"$1\"[^>]*bounds=\"\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]\"" | head -1 | grep -o '\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]')
  [ -z "$b" ] && { echo "kein Knopf $1"; return 0; }
  local x1 y1 x2 y2
  x1=$(echo "$b" | sed 's/\[\([0-9]*\),\([0-9]*\)\]\[\([0-9]*\),\([0-9]*\)\]/\1/')
  y1=$(echo "$b" | sed 's/\[\([0-9]*\),\([0-9]*\)\]\[\([0-9]*\),\([0-9]*\)\]/\2/')
  x2=$(echo "$b" | sed 's/\[\([0-9]*\),\([0-9]*\)\]\[\([0-9]*\),\([0-9]*\)\]/\3/')
  y2=$(echo "$b" | sed 's/\[\([0-9]*\),\([0-9]*\)\]\[\([0-9]*\),\([0-9]*\)\]/\4/')
  adb shell input tap $(( (x1 + x2) / 2 )) $(( (y1 + y2) / 2 ))
}

adb install -r apk/*.apk
adb logcat -c

adb shell am start -W -n $APP/.MainActivity
sleep 8
shot 01-newtab
tap_desc "KI"
sleep 15
shot 02-ai-panel

adb shell am force-stop $APP
adb shell am start -W -n $APP/.MainActivity -d https://accounts.google.com/ --es ua firefox
sleep 15
shot 03-google-firefox-ua
adb shell am force-stop $APP
adb shell am start -W -n $APP/.MainActivity -d https://accounts.google.com/ --es ua chrome
sleep 15
shot 04-google-chrome-ua

adb shell am force-stop $APP
adb shell am start -W -n $APP/.SettingsActivity
sleep 4
shot 05-settings
adb shell am start -W -n $APP/.LibraryActivity
sleep 3
shot 06-library

echo "== Abstürze:"
if adb logcat -d | grep -E "FATAL EXCEPTION|ANR in app.wisp"; then echo "ABSTURZ GEFUNDEN"; exit 1; fi
echo "keine Abstürze"
