#!/usr/bin/env bash
set -euo pipefail
export ANDROID_AVD_HOME="$RUNNER_TEMP/avd" ANDROID_SERIAL=emulator-5586
mkdir -p "$ANDROID_AVD_HOME"
if adb devices | grep -q "^$ANDROID_SERIAL[[:space:]]"; then
  echo "$ANDROID_SERIAL is already in use" >&2
  exit 1
fi
echo no | "$ANDROID_HOME/cmdline-tools/latest/bin/avdmanager" create avd -n MyReaderCI -k 'system-images;android-35;google_apis;arm64-v8a' -d pixel_6
"$ANDROID_HOME/emulator/emulator" -avd MyReaderCI -port 5586 -no-window -no-audio -no-snapshot -gpu swiftshader_indirect > "$RUNNER_TEMP/emulator.log" 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
for ((i=0; i<150; i++)); do
  kill -0 "$pid" || { tail -50 "$RUNNER_TEMP/emulator.log"; exit 1; }
  if [[ "$(adb -s "$ANDROID_SERIAL" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" == 1 ]]; then
    "$@"
    exit 0
  fi
  sleep 2
done
echo "API 35 emulator did not boot" >&2
exit 1
