#!/usr/bin/env bash
set -euo pipefail
sdk="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
jdk="${JAVA_HOME:-$(brew --prefix openjdk@17)/libexec/openjdk.jdk/Contents/Home}"
test -x "$sdk/platform-tools/adb"
test -x "$jdk/bin/java"
printf 'JAVA_HOME=%s\nANDROID_HOME=%s\nANDROID_SDK_ROOT=%s\n' "$jdk" "$sdk" "$sdk" >> "$GITHUB_ENV"
printf '%s\n' "$jdk/bin" "$sdk/platform-tools" "$sdk/emulator" >> "$GITHUB_PATH"
