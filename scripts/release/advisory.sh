#!/usr/bin/env bash
set -euo pipefail
test "${RUNNER_NAME:?}" = macmini
suite=$1
out=$2
cache=$3
maestro="$cache/maestro-2.11.0"
venv="$cache/e2e-python"
export CI=true E2E_REPORT_DIR="$PWD/reports/mobile-$suite"
export E2E_PYTHON="$venv/bin/python3" PATH="$maestro/bin:$PATH"
case "$suite" in
  prepare)
    mkdir -p "$cache" "$out"
    if [[ ! -x "$maestro/bin/maestro" ]]; then
      curl -fsSL --retry 3 https://github.com/mobile-dev-inc/Maestro/releases/download/cli-2.11.0/maestro.zip -o "$out/maestro.zip"
      echo "5384593cb4e7a106489e75a821d157dd43f4e438df6bc308b72e82c685e1283a  $out/maestro.zip" | shasum -a 256 --check
      unzip -q "$out/maestro.zip" -d "$out"
      chmod +x "$out/maestro/bin/maestro"
      mv "$out/maestro" "$maestro"
    fi
    if [[ ! -x "$E2E_PYTHON" ]]; then python3 -m venv "$venv"; fi
    requirements=my-reader-mobile/e2e/requirements.txt
    if ! cmp -s "$requirements" "$venv/requirements.txt"; then
      "$E2E_PYTHON" -m pip install --disable-pip-version-check -r "$requirements"
      cp "$requirements" "$venv/requirements.txt"
    fi
    ;;
  android)
    bash scripts/quality/android-emulator.sh node my-reader-mobile/e2e/scripts/run-release.mjs android "$out"/assets/*.apk emulator-5586
    ;;
  iPhone|iPad)
    driver="$maestro-driver-$(git rev-parse HEAD:my-reader-mobile/e2e/scripts/prepare-ios-maestro.py)-$(xcodebuild -version | tail -1 | awk '{print $NF}')"
    if [[ ! -x "$driver/bin/maestro" ]]; then
      python3 my-reader-mobile/e2e/scripts/prepare-ios-maestro.py "$maestro" "$driver" --evidence "$E2E_REPORT_DIR/driver"
    fi
    export PATH="$driver/bin:$PATH"
    device="iPhone 17 Pro"
    if [[ "$suite" == iPad ]]; then device="iPad Pro 13-inch (M5)"; fi
    device_type=$(xcrun simctl list devicetypes -j | jq -er --arg name "$device" '.devicetypes[] | select(.name == $name) | .identifier')
    simulator=$(xcrun simctl create "MyReader release $suite" "$device_type" com.apple.CoreSimulator.SimRuntime.iOS-26-5)
    trap 'xcrun simctl delete "$simulator"' EXIT
    xcrun simctl boot "$simulator"
    xcrun simctl bootstatus "$simulator" -b
    xcrun simctl spawn "$simulator" launchctl disable system/com.apple.apsd || true
    xcrun simctl spawn "$simulator" launchctl bootout system/com.apple.apsd || true
    node my-reader-mobile/e2e/scripts/run-release.mjs ios "$out/assets/MyReader.app" "$simulator"
    ;;
  *) exit 2 ;;
esac
