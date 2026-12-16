#!/usr/bin/env bash
# Emulator-Test: installiert die APK, macht Screenshots der Hauptseiten und prüft auf Abstürze.
APP=app.wisp.browser
mkdir -p shots
shot() { adb exec-out screencap -p > "shots/$1.png"; }

# Tippt relativ zur Bildschirmgröße (uiautomator stürzt auf dem Emulator ab): x und y in Promille
tap_rel() {
  local size w h
  size=$(adb shell wm size | grep -o '[0-9]*x[0-9]*' | tail -1)
  w=${size%x*}; h=${size#*x}
  adb shell input tap $(( w * $1 / 1000 )) $(( h * $2 / 1000 ))
}

adb install -r apk/*.apk
adb logcat -c

adb shell am start -W -n $APP/.MainActivity
sleep 8
shot 01-newtab
tap_rel 640 80
sleep 15
shot 02-ai-panel

adb shell am force-stop $APP
adb shell am start -W -n $APP/.MainActivity -a android.intent.action.VIEW -d 'https://accounts.google.com/o/oauth2/v2/auth?client_id=wisp-test.apps.googleusercontent.com&redirect_uri=https://example.com/cb&response_type=code&scope=email' --es ua firefox
sleep 15
shot 03-google-firefox-ua
adb logcat -d | grep -E 'AndroidRuntime|ActivityTaskManager.*wisp|app.wisp' | tail -15
adb shell am force-stop $APP
adb shell am start -W -n $APP/.MainActivity -a android.intent.action.VIEW -d 'https://accounts.google.com/o/oauth2/v2/auth?client_id=wisp-test.apps.googleusercontent.com&redirect_uri=https://example.com/cb&response_type=code&scope=email' --es ua chrome
sleep 15
shot 04-google-chrome-ua

adb shell am force-stop $APP
adb shell am start -W -n $APP/.SettingsActivity
sleep 4
shot 05-settings
adb shell am start -W -n $APP/.LibraryActivity
sleep 3
shot 06-library

echo "== Abstürze der App:"
if adb logcat -d | grep -A4 "FATAL EXCEPTION" | grep "Process: app.wisp"; then adb logcat -d | grep -B2 -A25 "Process: app.wisp" | head -80; echo "ABSTURZ GEFUNDEN"; exit 1; fi
echo "keine Abstürze"
