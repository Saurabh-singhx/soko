#!/usr/bin/env bash
set +x
set -e

# ==============================================================================
# Soko APK Signature Parity Verifier
# Compares an APK with an explicitly supplied, independently trusted certificate digest
# ==============================================================================

PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET_APK="${1:-${PROJECT_ROOT}/apks/soko-mobile.apk}"

if [ ! -f "${TARGET_APK}" ]; then
  echo "[ERROR] Target APK not found: ${TARGET_APK}"
  echo "Usage: $0 [path/to/app.apk]"
  exit 1
fi

SDK_HOME="${ANDROID_HOME:-}"
if [ -z "${SDK_HOME}" ] || [ ! -d "${SDK_HOME}" ]; then
  if [ -d "${HOME}/Android/Sdk" ]; then
    SDK_HOME="${HOME}/Android/Sdk"
  elif [ -d "/home/saurabh/Android/Sdk" ]; then
    SDK_HOME="/home/saurabh/Android/Sdk"
  fi
fi

APKSIGNER=""
if [ -n "${SDK_HOME}" ] && [ -d "${SDK_HOME}/build-tools" ]; then
  for dir in $(find "${SDK_HOME}/build-tools" -mindepth 1 -maxdepth 1 -type d | sort -Vr); do
    if [ -f "${dir}/apksigner" ]; then
      APKSIGNER="${dir}/apksigner"
      break
    fi
  done
fi

if [ -z "${APKSIGNER}" ]; then
  APKSIGNER="$(which apksigner 2>/dev/null || true)"
fi

if [ -z "${APKSIGNER}" ]; then
  echo "[ERROR] apksigner tool not found."
  exit 1
fi

EXPECTED_SHA256="$(printf '%s' "${ANDROID_SIGNING_CERT_SHA256:-}" | tr -d ':' | tr '[:upper:]' '[:lower:]')"
if ! [[ "${EXPECTED_SHA256}" =~ ^[0-9a-f]{64}$ ]]; then
  echo '[ERROR] Supply ANDROID_SIGNING_CERT_SHA256 as a trusted 64-digit SHA-256 certificate digest.' >&2
  exit 1
fi

APK_INFO="$("${APKSIGNER}" verify --print-certs "${TARGET_APK}" 2>/dev/null)"
APK_SHA256="$(echo "${APK_INFO}" | grep -i "certificate SHA-256 digest" | head -n 1 | awk '{print $NF}' | tr -d ' ' | tr '[:upper:]' '[:lower:]' | tr -d ':')"

echo "=============================================================================="
echo " Soko APK Signature Verification"
echo "=============================================================================="
echo "Target APK:        ${TARGET_APK}"
echo "Expected Digest: ${EXPECTED_SHA256}"
echo "APK Digest:        ${APK_SHA256}"
echo "------------------------------------------------------------------------------"

if [ -n "${APK_SHA256}" ] && [ "${APK_SHA256}" == "${EXPECTED_SHA256}" ]; then
  echo "✓ [PASS] Signature matches the supplied trusted certificate!"
  exit 0
else
  echo "✗ [FAIL] Signature MISMATCH! APK was signed with a different key."
  exit 1
fi
