#!/usr/bin/env bash
set -euo pipefail

repo_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
gate="$repo_root/scripts/ci/check_desktop_release_scope.sh"
fixture_dir=$(mktemp -d)
trap 'rm -rf "$fixture_dir"' EXIT

expect_pass() {
  if ! bash "$gate" "$1" > /dev/null 2>&1; then
    echo "Expected release scope fixture to pass: $2" >&2
    exit 1
  fi
}

expect_fail() {
  if bash "$gate" "$1" > /dev/null 2>&1; then
    echo "Expected release scope fixture to fail: $2" >&2
    exit 1
  fi
}

expect_fail "$fixture_dir/missing" 'missing directory'
mkdir -p "$fixture_dir/assets/nested"
expect_fail "$fixture_dir/assets" 'empty directory'

touch "$fixture_dir/assets/soko.AppImage" "$fixture_dir/assets/soko.exe"
expect_pass "$fixture_dir/assets" 'desktop assets'

touch "$fixture_dir/assets/nested/legacy.APK"
expect_fail "$fixture_dir/assets" 'nested uppercase APK'
rm "$fixture_dir/assets/nested/legacy.APK"

ln -s soko.exe "$fixture_dir/assets/download.apk"
expect_fail "$fixture_dir/assets" 'APK symlink'
rm "$fixture_dir/assets/download.apk"

touch "$fixture_dir/assets/nested/notes.apk.txt"
expect_pass "$fixture_dir/assets" 'non-APK suffix'

echo 'PASS: desktop release scope gate rejects missing, empty, and APK fixtures.'
