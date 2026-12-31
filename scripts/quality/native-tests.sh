#!/usr/bin/env bash
set -euo pipefail
out="reports/coverage-input/$1-coverage-report"
mkdir -p "$out"
case "$1" in
  android)
    pnpm --filter my-reader-mobile exec expo prebuild --platform android --no-install
    (
      cd my-reader-mobile/android
      bash ../../scripts/quality/android-emulator.sh ./gradlew -I ../tests/native-sharing/android.init.gradle -I ../../scripts/quality/android-coverage.init.gradle :my-reader-readium:createDebugUnitTestCoverageReport :google-authorization:createDebugUnitTestCoverageReport :expo-sharing:createDebugUnitTestCoverageReport :my-reader-readium:createDebugAndroidTestCoverageReport -PreactNativeArchitectures=arm64-v8a --console=plain
    )
    python3 scripts/quality/native-coverage.py jacoco my-reader-mobile/modules/readium/android/build/reports/coverage/test/debug/report.xml "$out"/readium-unit.info my-reader-mobile/modules/readium/android/src/main/java
    python3 scripts/quality/native-coverage.py jacoco my-reader-mobile/modules/readium/android/build/reports/coverage/androidTest/debug/connected/report.xml "$out"/readium-device.info my-reader-mobile/modules/readium/android/src/main/java
    python3 scripts/quality/native-coverage.py jacoco my-reader-mobile/node_modules/expo-sharing/android/build/reports/coverage/test/debug/report.xml "$out"/sharing.info my-reader-mobile/node_modules/expo-sharing/android/src/main/java
    python3 scripts/quality/native-coverage.py jacoco my-reader-mobile/modules/google-authorization/android/build/reports/coverage/test/debug/report.xml "$out"/google-authorization.info my-reader-mobile/modules/google-authorization/android/src/main/java
    ;;
  swift)
    derived="$HOME/Library/Caches/MyReader-ci/native-tests"
    pnpm --filter my-reader-mobile exec expo prebuild --platform ios --no-install
    (cd my-reader-mobile/ios && pod install)
    python3 scripts/quality/native-coverage.py prepare-swift
    READER_SIMULATOR=$(xcrun simctl create "MyReader Coverage $GITHUB_RUN_ID" com.apple.CoreSimulator.SimDeviceType.iPhone-17-Pro com.apple.CoreSimulator.SimRuntime.iOS-26-5)
    trap 'xcrun simctl delete "$READER_SIMULATOR"' EXIT
    XCODE_JOBS=$(sysctl -n hw.ncpu)
    # CocoaPods test hosts lack PODS_ROOT, which RN's ccache wrappers otherwise rely on.
    READER_REACT_NATIVE_PATH=$(node --print "require('path').dirname(require.resolve('react-native/package.json', { paths: ['./my-reader-mobile'] }))")
    # Start the cold simulator while xcodebuild compiles the test host.
    xcrun simctl bootstatus "$READER_SIMULATOR" -b
    # Compilation may be reused, but coverage must come from this run.
    rm -rf "$derived/Build/ProfileData"
    xcodebuild test -quiet -showBuildTimingSummary -jobs "$XCODE_JOBS" -workspace my-reader-mobile/ios/MyReader.xcworkspace -scheme Reader-Coverage -configuration Debug -sdk iphonesimulator -destination "platform=iOS Simulator,id=$READER_SIMULATOR" -derivedDataPath "$derived" -resultBundlePath "$out"/Reader.xcresult -only-testing:Readium-Unit-Tests REACT_NATIVE_PATH="$READER_REACT_NATIVE_PATH" ONLY_ACTIVE_ARCH=YES ARCHS="$(uname -m)" ENABLE_TESTABILITY=YES CODE_SIGNING_ALLOWED=YES CODE_SIGN_IDENTITY=-
    python3 scripts/quality/native-coverage.py swift-llvm "$derived" "$READER_SIMULATOR" "$out"/lcov.info
    ;;
  *) exit 2 ;;
esac
