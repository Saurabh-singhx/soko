#!/usr/bin/env bash
set -euo pipefail

assets_dir=${1:-}
if [[ -z "$assets_dir" || ! -d "$assets_dir" ]]; then
  echo 'Release assets directory is missing.' >&2
  exit 1
fi

file_match=$(find "$assets_dir" -type f -print -quit)
if [[ -z "$file_match" ]]; then
  echo 'Release assets directory contains no files.' >&2
  exit 1
fi

apk_match=$(find "$assets_dir" -iname '*.apk' -print -quit)
if [[ -n "$apk_match" ]]; then
  echo 'Android APKs are outside the current release scope.' >&2
  exit 1
fi

echo 'Desktop release scope check passed.'
