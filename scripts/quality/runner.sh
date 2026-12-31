#!/usr/bin/env bash
# The mbpm5m runner executes one job at a time. Only this CI clone is disposable.
set -euo pipefail
test "${RUNNER_NAME:?}" = mbpm5m
export HUSKY=0
cache="$HOME/Library/Caches/MyReader-ci"
src="$cache/quality"
mkdir -p "$cache"
head=$(git rev-parse HEAD)
test "$head" = "${HEAD_SHA:?}"
if [[ ! -e "$src" ]]; then git init -q "$src"; fi
test ! -L "$src"
test "$(git -C "$src" rev-parse --show-toplevel)" = "$src"
test "$src" != "$(git rev-parse --show-toplevel)"
git -C "$src" fetch -q --no-tags "$PWD" "$head" "${BASE_SHA:-$head}"
cd "$src"
git checkout -q --detach --force "$head"
git clean -qffdx -e node_modules/ -e /.eslintcache
test "$(git rev-parse HEAD)" = "$head"

# Reuse the developer's package stores and compiled dependencies. Never link
# node_modules, secrets, generated projects or test reports into the checkout.
target="${MYREADER_DEV_ROOT:-$HOME/Projects/MyReader}/target"
if [[ ! -d "$target" ]]; then target="$cache/target"; fi
printf 'CI_SOURCE=%s\nCARGO_TARGET_DIR=%s\nHUSKY=0\n' "$src" "${CARGO_TARGET_DIR:-$target}" >> "$GITHUB_ENV"
echo "/opt/homebrew/opt/llvm/bin" >> "$GITHUB_PATH"
node --version
pnpm --version
rustc --version
fingerprint=$(
  {
    node -p 'process.version + ":" + process.arch'
    pnpm --version
    git ls-files -s -- package.json '*/package.json' pnpm-workspace.yaml pnpm-lock.yaml .npmrc patches
  } | shasum -a 256
)
stamp=node_modules/.myreader-install
if [[ "$(cat "$stamp" 2>/dev/null || true)" != "$fingerprint" ||
      ! -x node_modules/.bin/eslint || ! -x my-reader/node_modules/.bin/vitest ||
      ! -x my-reader-mobile/node_modules/.bin/jest ]]; then
  rm -f "$stamp"
  pnpm install --frozen-lockfile --prefer-offline
  printf '%s\n' "$fingerprint" > "$stamp"
else
  echo 'Reusing the verified frozen workspace install'
  node my-reader-mobile/scripts/prepare-reader-fonts.mjs
fi
