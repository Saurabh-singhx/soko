#!/usr/bin/env bash
# Sourced by build_apks.sh. Caller must clean SIGNING_DIR on exit.
# Disable tracing before expanding any credential, including when invoked with -x.
set +x

signing_error() {
  echo "[Signing] ERROR: $1" >&2
  return 1
}

prepare_release_signing() {
  local name
  for name in ANDROID_KEYSTORE_PASSWORD ANDROID_KEY_ALIAS ANDROID_KEY_PASSWORD; do
    if [ -z "${!name:-}" ]; then
      signing_error "${name} must be explicitly supplied."
      return 1
    fi
  done
  if { [ -z "${ANDROID_KEYSTORE_FILE:-}" ] && [ -z "${ANDROID_KEYSTORE_BASE64:-}" ]; } ||
     { [ -n "${ANDROID_KEYSTORE_FILE:-}" ] && [ -n "${ANDROID_KEYSTORE_BASE64:-}" ]; }; then
    signing_error 'Supply exactly one of ANDROID_KEYSTORE_FILE or ANDROID_KEYSTORE_BASE64.'
    return 1
  fi

  SIGNING_DIR="$(mktemp -d "${TMPDIR:-/tmp}/soko-signing.XXXXXXXX")" || return 1
  chmod 700 "${SIGNING_DIR}"
  if [ -n "${ANDROID_KEYSTORE_FILE:-}" ]; then
    # Resolve before the build changes directory; do not print the private path.
    if [ ! -f "${ANDROID_KEYSTORE_FILE}" ] || [ ! -r "${ANDROID_KEYSTORE_FILE}" ]; then
      signing_error 'Keystore file must be a readable regular file.'
      return 1
    fi
    KEYSTORE="$(cd "$(dirname "${ANDROID_KEYSTORE_FILE}")" && pwd)/$(basename "${ANDROID_KEYSTORE_FILE}")"
  else
    KEYSTORE="${SIGNING_DIR}/release.keystore"
    if ! (umask 077; printf '%s' "${ANDROID_KEYSTORE_BASE64}" | base64 --decode > "${KEYSTORE}") 2>/dev/null || [ ! -s "${KEYSTORE}" ]; then
      signing_error 'Keystore base64 must decode to a nonempty keystore.'
      return 1
    fi
  fi
  export ANDROID_KEYSTORE_PASSWORD ANDROID_KEY_PASSWORD
  KEY_ALIAS="${ANDROID_KEY_ALIAS}"
  # Signing a disposable CSR verifies the store, alias, private key, and both
  # passwords without changing the keystore or creating an APK release.
  if ! keytool -certreq -keystore "${KEYSTORE}" -alias "${KEY_ALIAS}" \
      -storepass:env ANDROID_KEYSTORE_PASSWORD -keypass:env ANDROID_KEY_PASSWORD \
      -file "${SIGNING_DIR}/validation.csr" >/dev/null 2>&1; then
    signing_error 'Keystore, private-key alias, or signing credentials are invalid.'
    return 1
  fi
  echo '[Signing] Explicit release signing configuration validated.'
}
