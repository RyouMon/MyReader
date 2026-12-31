#!/bin/bash
set -euo pipefail

MODULE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MOBILE_DIR="$(cd "$MODULE_DIR/../.." && pwd)"
CLI="$MOBILE_DIR/node_modules/uniffi-bindgen-react-native/crates/ubrn_cli/Cargo.toml"
MODE="${1:---write}"
case "$MODE" in
  --check|--check-jsi|--write) ;;
  *) echo "Usage: $0 [--check|--check-jsi|--write]" >&2; exit 1 ;;
esac
case "$(uname -s)" in
  Darwin) extension=dylib ;;
  Linux) extension=so ;;
  *) echo "Generate mobile bindings on macOS or Linux" >&2; exit 1 ;;
esac

cd "$MODULE_DIR/rust"
# CI uses --check-jsi after the full FFI suite has checked the enum contract.
# UBRN library mode reads the crate's own TOML before generating TypeScript.
enum_tests=(cargo test --locked -p my-reader-core-ffi --lib)
if [[ "$MODE" == --check ]]; then
  "${enum_tests[@]}" types::tests::string_enums_match_core -- --exact
elif [[ "$MODE" == --write ]]; then
  "${enum_tests[@]}" types::tests::export_string_enums -- --exact --ignored
fi
cargo build --locked -p my-reader-core-ffi
target="$(cargo metadata --locked --no-deps --format-version=1 | node -p 'JSON.parse(require("fs").readFileSync(0)).target_directory')"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
# Match the directory layout in ubrn.config.yaml without touching tracked sources.
out="$tmp/my-reader-mobile/modules/my-reader-core"
mkdir -p "$out"/{android,cpp/bindings,src/generated}
cp "$MODULE_DIR"/{package.json,ubrn.config.yaml} "$out/"
ln -s "$MODULE_DIR/rust" "$out/rust"
# An existing, non-Kotlin Gradle file tells UBRN to emit the Java module.
touch "$out/android/build.gradle"
generate_jsi() {
  CARGO_TARGET_DIR="$target" cargo run --quiet --manifest-path "$CLI" -- generate jsi "$@"
}
generate_jsi bindings --library --no-format \
  --ts-dir "$out/src/generated" --cpp-dir "$out/cpp/bindings" \
  "$target/debug/libmy_reader_core_ffi.$extension"

cd "$out"
# Registration order must match across machine locales.
export LC_ALL=C
namespaces=()
for binding in src/generated/*-ffi.ts; do
  namespaces+=("$(basename "$binding" -ffi.ts)")
done
generate_jsi turbo-module "${namespaces[@]}" --config ubrn.config.yaml
clang-format -i --style=LLVM cpp/bindings/*.{cpp,hpp} cpp/my-reader-core.{cpp,h}
node "$MODULE_DIR/scripts/generate-named.mjs" "$out/src/generated"
node "$MOBILE_DIR/node_modules/prettier/bin/prettier.cjs" --write 'src/**/*.ts'

# Include both language bindings and platform glue. Ignore native build products.
files=(src cpp MyReaderCore.podspec ios/MyReaderCore.{h,mm} android/{CMakeLists.txt,build.gradle,cpp-adapter.cpp,src/main/AndroidManifest.xml,src/main/java})
failed=0
for file in "${files[@]}"; do
  if [[ "$MODE" != --write ]]; then
    diff -qr "$MODULE_DIR/$file" "$file" || failed=1
  elif [[ -d "$file" ]]; then
    mkdir -p "$MODULE_DIR/$file"
    cp -R "$file/." "$MODULE_DIR/$file/"
  else
    cp "$file" "$MODULE_DIR/$file"
  fi
done
if [[ "$failed" != 0 ]]; then
  echo "Stale mobile bindings. Run pnpm core:generate-bindings." >&2
  exit 1
fi
