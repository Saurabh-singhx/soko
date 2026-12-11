# Android signing recovery — Step 03

Prepared 2026-12-09 against `b396d25b89423438b34978dd81778d85779105ee`.
Status: **03a and 03b complete. Replacement identity, local encrypted backup recovery, Actions secrets, legacy local credential retirement, and runner validation verified. Installation migration and history cleanup remain.**

## Owner facts and chosen direction

The owner confirmed on 2026-12-09 that they are the only person using the Android app and it has never been enrolled in Google Play. GitHub APK publication is independently confirmed below. Therefore Play upload-key reset and Play app-signing-key upgrade are not the current recovery path.

The owner approved a fresh reinstall on 2026-12-09. Use a newly provisioned, protected direct-distribution signing identity; preserve any needed data before uninstalling. In-place update continuity is not required. The owner selected `~/.config/soko/signing`; the replacement identity has now been provisioned and locally verified there. A local encrypted backup has been created and recovery-tested; off-machine copying and legacy local-input retirement remain outstanding; repository Actions secrets have been updated. No device uninstall or CI-secret change has been performed.

The existing IDs are `com.soko.mobile`, `com.soko.companion`, and `com.soko.desktop` (from the local APK baseline). A fresh reinstall can keep these IDs; changing the certificate does not automatically require a new application ID. Uninstalling may remove app data. Do not describe a newly signed APK as an in-place update without device evidence.

## Evidence gathered this run

- `git ls-remote --heads --tags origin` confirmed remote `main` at `59410fdcfa8241ca7dd0690b2333f21851a42535`, `master` at `b396d25b89423438b34978dd81778d85779105ee`, and tags `v1.0.1`–`v1.0.5`.
- Local path history first adds the repository keystore at `d26d63c` (2026-10-17) and the encoded signing example at `31a344e` (2026-11-07). Commit dates are metadata, not proof of first public exposure.
- Local `main`, `origin/main`, and `backup/master-latest-20261124` still contain both historical paths. Tags `v1.0.3`–`v1.0.5` contain the key; `v1.0.4`–`v1.0.5` also contain the signing example. `master` removed the key but retains the safe placeholder example. Every descendant may still reach old blobs through history.
- Public [GitHub release metadata](https://api.github.com/repos/Saurabh-singhx/soko/releases?per_page=100) returned published releases `v1.0.1`, `v1.0.2`, and `v1.0.5`. The initial snapshot reported four downloads for each v1.0.1 APK, zero for the other six APKs. Counts are not install counts and may include owner/automation activity; this review's later downloads may change them.
- Nine public APKs were downloaded to disposable temporary storage, inspected with SDK 36.0.0 `apksigner verify --print-certs`, and removed automatically. All verified with exit 0; none was installed or executed.
- GitHub CLI lacks authentication in this environment. Public API reads and Git SSH reads succeeded. No authenticated repository settings, CI secret contents, private release metadata, forks, PR refs, or installed-device state were inspected. `git-filter-repo` is not installed/on PATH.
- `agy` supplied a generic recovery checklist without receiving repository contents or key material. Its simplified legacy-platform and Play-upgrade advice was checked against official sources; the procedure below uses current source guidance instead.

### Published certificate identities

All three APK names within each release share that release's certificate:

| Release | Certificate SHA-256 |
| --- | --- |
| v1.0.1 | `6d3be6b7ce52cbce132ef4aa035639ead7fea8df31445131301749b3bcfb8b00` |
| v1.0.2 | `2bb8e8d76f8f07a7494f31bbd077b88bea43ed9b1a91aa2fa954f79ee324f1b1` |
| v1.0.5 | `a4ebd2eb8285a6b4a08991ec81adcff9e049b9a27e2c0042be056521e450db84` |

The v1.0.5 certificate matches the local artifacts recorded in the baseline and the old verifier's expected public fingerprint. Different published certificates require separate install/upgrade tests; no signing lineage or cross-release update continuity was established. Signature validity does not establish uncompromised signing or safe app contents.

### Downloaded artifact hashes

| Release | APK | File SHA-256 |
| --- | --- | --- |
| v1.0.1 | soko-desktop.apk | `3d5a87c00440783151b63f1d17af7ba9dc35eb88f70fa7da962d715ca9ee6643` |
| v1.0.1 | soko-mobile-lite.apk | `b260e95606cfd40bd6fb4109cc0fe73b535764f443b35b85d4fab31bc53f6312` |
| v1.0.1 | soko-mobile.apk | `e0fa265e49b05fe453fecd586e5a76604f87839e1cc09bda68bfc6824701f6ec` |
| v1.0.2 | soko-desktop.apk | `f6cde1f59fdf7e18aa0117bc35c2b6cd60125670d0c93b011db11089a505d999` |
| v1.0.2 | soko-mobile-lite.apk | `f05e058aa60d51c4924f9656b5ca95e9e6c96c4e7d2e8c82cd0833a6e72ae307` |
| v1.0.2 | soko-mobile.apk | `cacb71cab74fa1cf369ce281af6831408abac6a155f654e0c4863d4184b006ce` |
| v1.0.5 | soko-desktop.apk | `a0ea391d8fdf515a71568b675e43e3543a40e093223444226015e5a1266bebe0` |
| v1.0.5 | soko-mobile-lite.apk | `b808b62b5b72459bc02058c1ed34cbc2103328c8069b260ee8c83ac530c19596` |
| v1.0.5 | soko-mobile.apk | `91d01bc11845589a8ee8acef9b7b21ed7332a4516dbaf9aaf77f6c0e27aa25a4` |

## Remaining single-run substeps

Execute only one substep per run; do not treat preparing this procedure as completing Step 03.

### 03b — Approve and provision the protected replacement identity

Fresh reinstall and local key location are approved. The owner-controlled directory `~/.config/soko/signing` has been created and the replacement key validated. Do not generate another identity on resume. The owner-approved local encrypted backup/recovery check is complete; off-machine copying remains an owner follow-up. Obtain access for external CI changes and proceed to 03c installation migration.

1. Record the installed package versions, Android OS versions, and public signing certificates on the owner's devices. Back up required settings/data using supported export methods; never copy private signing keys into an app backup.
2. Select a restricted location outside the repository and synchronized folders, or a signing service. Generate a new identity without overwriting any existing key. Keep passwords in the protected secret store; record only alias, public fingerprint, custodian, and storage reference in project docs.
3. Store an encrypted backup separately, limit access, and prove recovery using a temporary verification operation. Do not log or send key bytes/passwords to `agy` or chat.
4. Replace explicit local/CI signing inputs with the new identity; remove obsolete signing secret versions when safe. Audit the ignored `.env.signing` locally because Step 02 left it untouched. Check that no release path consumes the old identity and define an expected-certificate gate for future builds.
5. Validate preflight and a disposable signing operation; rerun Step 02 regression tests. Record the new public fingerprint and secret-storage/access evidence. No public release in this substep.

### 03c — Verify the chosen installation migration

1. Build candidate APKs in an isolated output directory with the new explicit identity. Verify each APK and its expected certificate using `scripts/verify_apk_signature.sh`; record app ID, version, digest, and signer.
2. If fresh reinstall is approved, first verify recoverable data export, then perform the owner-authorized uninstall/reinstall and restore on each relevant device. Test pairing, notifications, file transfer, and permissions. Record any lost data or reset state rather than claiming seamless updates.
3. If continuity is required, stop the reinstall path. Design signing lineage and OS-specific tests before touching devices. Android supports rotation via v3, but AOSP warns against relying on rotation for Android 12 and earlier; the app's existing minimum SDK is 26. Merely replacing the keystore or creating a lineage does not prove older-device compatibility or revoke attackers' copies. See [AOSP v3 guidance](https://source.android.com/docs/security/features/apksigning/v3) and [apksigner options](https://developer.android.com/tools/apksigner).
4. Verify no new artifacts are signed by an obsolete certificate. Document rollback/data recovery without reactivating the compromised production key. Keep candidates private until the broader production gates pass.

### 03d — Coordinate and execute historical exposure cleanup

Prerequisites: identity-recovery evidence, explicit approval for the exact remote refs and release-asset changes, a maintenance window, and appropriate repository administrator access. A normal commit/push authorization is not authorization to rewrite historical refs or delete releases.

1. Re-inventory all remote heads/tags, PR refs, forks, mirrors, release assets, workflow artifacts/caches, and local backup branches. Record expected old object IDs and a reviewed ref-update list. The local backup branch must not later repopulate remote history.
2. Decide whether history rewriting remains necessary after identity recovery. GitHub prioritizes revocation/rotation and warns that rewriting changes commit identities, invalidates signatures, and cannot erase others' clones. Keep a restricted recovery snapshot only if needed; it contains the exposed material and must never be republished. Coordinate fresh clones and any protection changes. See [GitHub sensitive-data removal](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository).
3. In a fresh isolated clone, use a reviewed `git-filter-repo` version with sensitive-data removal support to remove historical `scripts/keystore/soko.keystore` and `.env.signing.example` content. Scan for copies/renamed paths before choosing the final filter. One concrete path-removal rehearsal is:

   ```bash
   git filter-repo --sensitive-data-removal --invert-paths \
     --path scripts/keystore/soko.keystore --path .env.signing.example
   ```

   This command is a future rehearsal inside a disposable clone, not a command executed in this run. It removes the safe example too; restore the reviewed Step 02 placeholder version in a new commit after filtering. Search historical blobs for encoded/raw duplicates and credential literals without emitting them. Expand the filter if needed.
4. Compare before/after refs, inspect rewritten trees, run the current signing tests, and record the exact old/new ref manifest. Prepare a scoped push for only approved refs with expected-old-value protection. Do not perform a blind mirror push, delete refs incidentally, or reintroduce old tags.
5. Before updating any `v*` ref, disable or otherwise prevent the tag-triggered release workflow with owner authorization. The no-release constraint remains in force. Restore workflow/protection settings after verification; do not dispatch a release.
6. With approval, apply the reviewed ref updates. Inspect old downloadable source archives, vulnerable historical release workflows, APK download links, PR/cached views, and workflow artifacts independently; rewriting Git is not sufficient to remove those copies. Coordinate host support where applicable and document copies outside owner control.
7. Re-clone and rescan all advertised refs, require collaborators/automation to discard stale clones, and quarantine/remove obsolete local refs/backups under an agreed retention policy. Record residual exposure honestly.

### 03e — Close recovery with evidence

Record the replacement public fingerprint, private-storage/backup owners, successful installed-app migration, obsolete-secret retirement, approved history/ref cleanup results (or an explicit revised decision), artifact/link handling, and residual risks. Verify that ordinary builds cannot unknowingly reuse the old identity. S-01 stays open until these controls have evidence; neither this procedure nor Step 02's source cleanup closes it.

## Validation and execution boundary

This run performed read-only Git/API queries, nine public APK signature checks, official-guidance review, and documentation checks. No private key was generated/read/exported, no application was installed/uninstalled, no secrets or release settings were changed, and no refs were rewritten. The owner clarified sole usage and no Google Play enrollment. Fresh reinstall is now approved. That initial evidence run made only documentation changes; the subsequent local provisioning run is recorded below. No push or release is part of either run.


## 2026-12-09 — Local identity provisioned (03b partial)

Owner approved the local storage path. The directory was absent before provisioning; no previous key or credentials were overwritten. Provisioning used restrictive permissions from creation and generated a random password without exposing it to chat, command-line arguments, or agy. PKCS12 uses the same generated password for store/key compatibility; this is not a default credential.

| Item | Recorded value |
| --- | --- |
| Custodian | Repository owner, local OS user |
| Private storage | `~/.config/soko/signing`, mode 0700 |
| Keystore | `release.keystore`, PKCS12, RSA 4096, SHA256withRSA, validity 10,000 days |
| Alias | `soko-release-20261209` |
| Local environment | `credentials.env`, mode 0600; explicit loading required |
| Public certificate | `certificate.der` and `certificate.sha256` |
| Public certificate SHA-256 | `86b54efea8477adf9b09bf9b7405d2ca12a5f5a3173912f7c742febf739cfbed` |
| Backup status | Local encrypted archive and recovery check completed; owner will copy off-machine later |
| CI status | Four repository Actions secrets updated; dedicated no-release runner check succeeded 2026-12-11 |

All files have mode 0600 and the current user's ownership. The environment file provides the explicit keystore path, alias, passwords, and expected public fingerprint, and clears any inherited base64 keystore input. It remains outside the repository. To load it locally without tracing:

```bash
set +x
source "$HOME/.config/soko/signing/credentials.env"
```

Validation: signing preflight passed; a generated minimal APK was signed with the replacement key and passed the repository verifier against the expected certificate; temporary fixture files were removed. Reloading the saved environment independently passed preflight and certificate fingerprint comparison. All six existing signing regression groups passed with real fixture signing enabled. agy supplied a generic checklist only and received no secret material.

This verifies the working copy of the key, not backup recovery. No release APK, device install/uninstall, CI-secret update, old-key deletion, or historical rewrite occurred. The ignored repository `.env.signing` was retired in the 2026-12-11 run after its signer fingerprint matched the exposed v1.0.5 key. At the time of this entry, runner validation and legacy-input retirement were pending. These were completed in the 2026-12-11 entry below; do not re-provision this key.


## 2026-12-09 — Encrypted local backup created and recovery verified

The owner requested a local encrypted file for later copying. Created:

- Archive: `~/soko-signing-backups/soko-signing-20261209T165320Z.tar.gpg`
- Checksum sidecar: the same archive path with `.sha256` appended.
- Separate random decryption password: `~/.config/soko/signing/backup-passphrase.txt` (mode 0600). The password is not inside the archive or repository and was never printed.
- Archive SHA-256: `b7a0308313e535d752914a12ab891c5046491ca4c62760b975fb12ffaae5ad36`.

The archive uses GnuPG AES-256 symmetric encryption with iterated/salted password derivation. It contains `release.keystore`, `credentials.env`, `certificate.der`, and `certificate.sha256`. Backup directory permissions are 0700; archive, checksum, and password files are 0600.

Recovery validation decrypted into private temporary storage, compared every restored file byte-for-byte, generated a certificate request using the restored private key/passwords, and checked the recovered public certificate against the expected fingerprint. All passed; temporary plaintext and temporary GnuPG state were removed. No new signing identity was generated and no existing file was overwritten.

Owner handoff: copy the archive and checksum to the chosen external/cloud destination when ready, and save the decryption password separately in a trusted password manager or separate secure location. Losing the password makes the archive unusable. Both current copies are on this computer, so they do not yet protect against loss of this machine/disk. This limitation was accepted for temporary storage; off-machine copying remains pending.

To verify the archive after copying, run `sha256sum -c soko-signing-20261209T165320Z.tar.gpg.sha256` from its directory. To restore, use `gpg --output recovery.tar --decrypt <archive>` in a private working directory and enter the saved password through GnuPG's prompt; never put it directly in a shell command. Restore only into an empty restricted directory, then update the restored environment's keystore path for that location and verify its certificate before use. Do not overwrite the working signing key during recovery.

At the time of this backup entry, CI and legacy-input work remained open. They are recorded in later entries below. No device migration or historical rewrite was performed by the backup task.


## 2026-12-09 — Actions workflow pin prepared; secret upload blocked

The owner requested GitHub Actions configuration. The release workflow now supplies the replacement public fingerprint explicitly alongside its four existing Actions-secret references. Preflight requires a well-formed fingerprint, exports the selected alias's certificate, and rejects a mismatch. Each finished APK additionally goes through the expected-signer verifier. Local protected credentials pass the new gate.

Seven signing regression groups passed, including missing/empty/malformed/wrong fingerprints and normalized uppercase/colon formatting. Bash syntax, parsed workflow YAML, exact secret references, fingerprint equality with the public local certificate, and unchanged tag/manual release triggers were checked. agy supplied a generic test checklist without source or secrets.

**Remote secret configuration has not been completed:** `gh auth status --hostname github.com` reports no login, both inside and outside the sandbox. SSH Git access works but is insufficient for Actions-secret management. The owner was asked to run `gh auth login --hostname github.com --git-protocol ssh --web`; no credentials should be pasted into chat. After login, send only the replacement keystore (base64), alias, and passwords to the four named repository Actions secrets through standard input, inspect update metadata, and record the result. No old secret values were retrieved or printed, and no secret upload was attempted without authentication.

The certificate gate is now implemented; CI secret migration and legacy local-input retirement remain open. No release workflow was dispatched and no release/tag was created.


## 2026-12-09 — GitHub Actions secrets configured

After the owner completed GitHub CLI login, authenticated repository permissions confirmed administrative access to `Saurabh-singhx/soko`. Revalidated the protected local keystore, credentials, and replacement certificate before uploading. Each value was passed directly to `gh secret set --app actions --repo Saurabh-singhx/soko` through standard input; no key or password was printed, committed, or sent to agy.

GitHub accepted all four updates and returned these repository-secret metadata timestamps:

| Actions secret | Updated at (UTC) |
| --- | --- |
| ANDROID_KEYSTORE_BASE64 | 2026-12-09T17:08:04Z |
| ANDROID_KEYSTORE_PASSWORD | 2026-12-09T17:08:05Z |
| ANDROID_KEY_ALIAS | 2026-12-09T17:08:06Z |
| ANDROID_KEY_PASSWORD | 2026-12-09T17:08:07Z |

Read the remote `master` workflow through the API and confirmed it exactly matches the tested local file, including the replacement public certificate pin. The existing named repository secrets were replaced; no unrelated secrets or account settings were changed. GitHub cannot return stored secret values, so these checks establish accepted upload and metadata, not execution inside a runner.

At the time of this entry, no runner workflow had been dispatched. A later 2026-12-11 entry records the dedicated no-release runner validation. The owner should still copy the encrypted backup and retain its password separately off-machine.


## 2026-12-11 — Legacy local credentials retired; runner check prepared

The ignored root `.env.signing` was mode 0664 and contained a base64 keystore. Without printing or logging its contents, decoded it only to a mode-0600 temporary file, exported the configured alias certificate, and matched its fingerprint to the publicly observed compromised v1.0.5 signer. Deleted the legacy `.env.signing` and temporary decoded file. The replacement key, credentials, and verified encrypted backup remain intact. Filesystem-level forensic recovery is outside this deletion; the legacy key is considered compromised regardless.

Added `.github/workflows/validate-android-signing.yml`, manually dispatched only, with `contents: read`, Java setup, the four Actions secrets, and the pinned public certificate. It invokes the shared preflight, which decodes to a private temporary directory, proves private-key access, checks the leaf certificate fingerprint, and removes temporary files. It has no APK build, artifact, tag, or publish step. Seven local signing regression groups still pass; all workflow YAML parses and structural checks confirm the no-build/no-publish boundaries.

Runner dispatch is blocked by GitHub CLI's current credential: `gh auth status` reports that its stored token is invalid. No runner job has started. Re-authenticate with `gh auth login --hostname github.com --git-protocol ssh --web`, then dispatch only `Validate Android Signing Credentials (No Release)` and inspect that run's logs for the success message and absence of secret values. Do not dispatch the multi-platform release workflow.

No external Actions secrets were changed in this run. No release artifacts were produced or published. Step 03b remains open until the protected secrets pass on a runner; Step 03c device reinstall remains separate.


## 2026-12-11 — Step 03b runner validation passed

GitHub CLI was reauthenticated through device login. Dispatched only **Validate Android Signing Credentials (No Release)** on `master`; run [48816130805](https://github.com/Saurabh-singhx/soko/actions/runs/48816130805) completed successfully. The job used the four repository Actions secrets, validated access to the private signing key, and matched its certificate to the pinned public SHA-256. No APK build or artifact upload occurred, and the release workflow was not dispatched.

Inspected the run log without printing it. The expected success message was present; searches for the locally stored passwords and encoded keystore found no matches. This supports that the current runner received the configured secret values and did not log them. It does not retrieve or expose the remote secret values.

The ignored `.env.signing` containing the old compromised signer was deleted after fingerprint identification. The replacement private key and credentials remain under `~/.config/soko/signing` with 0700/0600 permissions. Its encrypted backup was decrypted and recovery-tested locally; copying archive/checksum off this computer and storing the password separately remains an owner follow-up. CI release signing now has an explicit certificate gate.

**Step 03b complete.** No device was uninstalled or reinstalled. No release or history rewrite occurred. Next is Step 03c only: create private candidate APKs with the replacement identity and carry out the approved fresh reinstall after data backup.


## Owner deferral and Step 03d rehearsal

On 2026-12-11 the owner deferred Step 03c and asked to move on. [History-cleanup rehearsal](HISTORY_CLEANUP_REHEARSAL.md) records an isolated branch/tag rewrite and scan, plus retained local checkpoint copies. Step 03d remains in progress. Remote rewrite requires the reviewed ref scope and explicit approval; installation migration evidence remains deferred.


## 2026-12-11 — Necessary history cleanup authorized and applied

See [execution manifest](HISTORY_CLEANUP_RESULT.md). Writable remote branches/tags and local refs were rewritten and verified, while preserving the current master source tree. Release automation was temporarily disabled and restored without a release run. The earlier rehearsal table was incorrect and has been replaced by a pointer to the verified actual IDs.

Closed PR #1 retains old GitHub-managed history; support request prepared, not sent. Existing packaged workflow artifacts/releases remain subject to separate exposure review. Step 03d is not fully closed until host-side follow-up is resolved; Step 03c installation migration remains deferred at the owner's request.
