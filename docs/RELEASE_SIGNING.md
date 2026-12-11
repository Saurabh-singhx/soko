# Android release signing

The APK generator requires an explicit release key. It never generates a key or falls back to repository/debug signing. It does not automatically load `.env` or `.env.signing`. All missing/invalid inputs fail before SDK discovery, build counters, or asset builds.

Supply these variables through a protected environment or CI secret store:

| Variable | Required value |
| --- | --- |
| `ANDROID_KEYSTORE_FILE` | Readable keystore path, absolute or relative to the invoking directory. Choose this **or** base64, never both. |
| `ANDROID_KEYSTORE_BASE64` | Base64-encoded keystore, as an alternative to the file. Decoded into a private temporary directory and deleted on exit. |
| `ANDROID_KEYSTORE_PASSWORD` | Explicit store password. |
| `ANDROID_KEY_ALIAS` | Explicit private-key alias. |
| `ANDROID_KEY_PASSWORD` | Explicit key password, even when equal to the store password. |
| `ANDROID_SIGNING_CERT_SHA256` | Explicit trusted public certificate SHA-256. Missing, malformed, or mismatched fingerprints fail preflight. |

The release workflow uses the base64 option and the three corresponding credential secrets without defaults. Its public certificate fingerprint is pinned in `.github/workflows/release.yml` and must change only during a reviewed identity migration. Empty example values intentionally fail. For local use, deliberately export values from your protected secret source before `npm run build:apk`. Existing `.env.signing` files are left untouched and must be reviewed before explicit use. Do not paste secrets into command-line arguments or enable shell tracing in the calling shell.

Signing preflight asks `keytool` to sign a disposable certificate request to validate the keystore, private-key alias, and passwords, then checks that alias's certificate against the expected fingerprint. Each produced APK is also checked against the expected signer. Signing tools read passwords from environment variable names, not command-line values. The helper suppresses tool diagnostics that could reveal input values. Temporary decoded keys have mode 0600 in a 0700 directory. As with other environment secrets, same-user host processes remain inside the local trust boundary.

For CI import, `bash scripts/export_keystore_base64.sh /protected/release.keystore /protected/release.keystore.base64` writes only to a new mode-0600 file. It refuses to overwrite an existing file, never generates a key, and never prints the key or passwords. The old `--write-env`/`--env` interface is removed. Import the file through the protected secret-store interface and remove the export when finished.

For verification, set `ANDROID_SIGNING_CERT_SHA256` to the public SHA-256 certificate digest obtained through an independently trusted release channel, then run `bash scripts/verify_apk_signature.sh path/to/app.apk`. A missing/malformed fingerprint or signer mismatch fails. A matching fingerprint proves only the expected signer, not that the key is uncompromised or the application safe.

The previously committed key must be treated as compromised. This change removes it from the current tree only. History cleanup, protected replacement key provisioning, installed-app update continuity, and store-supported migration belong to remediation Step 03. Do not publish a new identity before that work is complete. This release pipeline has no debug-signing mode; disposable test keys belong only in temporary test fixtures.

See [the signing recovery procedure](SIGNING_RECOVERY.md) for published signer evidence and the owner-confirmed direct-distribution recovery path. Step 03 preparation does not authorize a release or a history rewrite.

Regression checks: `python3 tests/signing/test_release_signing.py`. Requires Bash, Python 3, and JDK keytool; real APK signing/verification checks additionally require `apksigner` (set `APKSIGNER` if it is not on PATH). No production keys or APKs are used by the tests.


The owner's replacement local identity is provisioned at `~/.config/soko/signing`.
Load it explicitly with `set +x` followed by `source "$HOME/.config/soko/signing/credentials.env"`.
Do not source the legacy repository `.env.signing` for new builds. The public fingerprint
and incomplete backup/CI recovery work are recorded in [SIGNING_RECOVERY.md](SIGNING_RECOVERY.md).
Local provisioning is not release approval.

## GitHub Actions configuration

Repository: `Saurabh-singhx/soko`. Repository-level **Actions secrets** required:

- `ANDROID_KEYSTORE_BASE64`: base64 encoding of the protected replacement keystore.
- `ANDROID_KEYSTORE_PASSWORD`: replacement store password.
- `ANDROID_KEY_ALIAS`: replacement private-key alias.
- `ANDROID_KEY_PASSWORD`: replacement key password.

The public fingerprint is deliberately checked into the workflow rather than stored as a fifth secret. Configure the four values only through authenticated GitHub secret-management tooling, using standard input rather than command-line values. Never print the base64 key or password. Secret updates should overwrite the corresponding obsolete values; do not add a fallback to old credentials. Existing secrets are not readable back through GitHub, so an accepted API update and metadata timestamps establish upload, while a future controlled signing check establishes runner use.

Configured on 2026-12-09 after the owner authenticated GitHub CLI: all four repository Actions secrets were updated successfully, with GitHub metadata timestamps from 17:08:04Z to 17:08:07Z. The remote master workflow matches the locally tested replacement-certificate pin. GitHub does not expose secret values for read-back; runner use has not yet been exercised. No publishing workflow was dispatched. SSH Git push access alone cannot manage Actions secrets; future changes require authenticated repository secret-management access.


A separate manual workflow named **Validate Android Signing Credentials (No Release)** checks runner access to the configured key and pinned fingerprint. It only runs the shared preflight with read-only repository permission; it does not build or publish APKs. Use it to verify Actions-secret configuration, never the release workflow for this check.
