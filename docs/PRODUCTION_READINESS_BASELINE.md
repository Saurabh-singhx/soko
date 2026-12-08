# Step 01 — Production readiness baseline

Date: 2026-12-08. Source revision: `cd5430a3c5fed5011234be3facffe4756153da57`.

Step 01 is complete as an evidence inventory, not a production approval. No application fixes were made. The historical audit is `audits/production_readiness.md` (2026-11-17). Existing untracked work at entry was `docs/PRODUCTION_READINESS_PLAN.md`; it was preserved and updated for this handoff.

## Method and evidence limits

`agy` successfully produced a read-only checklist from the specifically authorized audit. Its output was treated as historical claims, not current verification. Automatic approval review rejected the broader request to send source/workflows/tests to its model; source inspection and validation below were performed locally instead. No private signing key was opened, exported, or used to sign a build. Signing example/build-script matches were checked locally without displaying credential values.

The baseline includes source inspection, behavioral unit tests, a frontend build using existing dependencies, and verification of existing local APKs. It excludes live LAN/bridge tests, packaged desktop execution, clean dependency installs, vulnerability/license scans, store/release account inspection, and external security review. Nothing was published.

Status vocabulary: **confirmed** means current source demonstrates the stated condition; **partial** means some historical claims changed but an issue remains; **resolved in source** means that narrow claim no longer matches the source, with runtime evidence still needed where indicated; **unverified** means evidence is insufficient. An absent control in inspected paths is not a claim about every possible external release process.

## Audit finding map

| ID | Current status and evidence | Remaining validation / plan step |
| --- | --- | --- |
| S-01 | Confirmed. `git ls-files` lists `scripts/keystore/soko.keystore` and `.env.signing.example`. Local matching finds encoded signing input at example line 8, default credentials at lines 11–13, script defaults at `scripts/build_apks.sh:150`, and repository key fallback around line 160. | Distribution history and key continuity unknown; Steps 02–03. |
| S-02 | Confirmed. Query-token fallback at `scripts/soko_bridge.js:5183`; both HTTP/HTTPS receive WebSocket handlers at 6890–6901; multiplexing at 6903; `0.0.0.0` binding at 6920 and both schemes advertised. | Actual client trust/downgrade tests pending; Steps 04–06. |
| S-03 | Confirmed in upload route at `scripts/soko_bridge.js:6289`. Replaces active transfer, uses shared state, ignores `writeStream.write()` return, and has no route-level streaming byte/quota limit. | Resource, error, concurrency, and filesystem runtime tests pending; Steps 09–10. |
| S-04 | Confirmed capability exposure. Whitelist at `scripts/soko_bridge.js:2927`; prompt dispatch at 4780/6221; privileged packet group at 4806 and CLI execution at 4843. PIN values included in log statements at 4181/5793. | Full route/command threat review and per-device scope behavior remain open; Steps 04, 08, 11–13. |
| S-05 | Partial. Upgrade at `scripts/soko_bridge.js:3626` checks WebSocket key without invoking Host/Origin validation. Current `handleWsData` at 3769 buffers frames and rejects unmasked/non-final/unsupported frames. It rejects valid fragmentation and ignores ping/pong rather than responding to ping. | Historical unmasked-frame acceptance claim no longer matches source. Upgrade/control-frame/limits/adversarial tests pending; Step 07. |
| S-06 | Partial verification. Electron still accepts any localhost/127.0.0.1 certificate at `apps/desktop/electron/main.cjs:698`. Security unit tests passed certificate generation, fingerprint, and POSIX key-mode checks. | Client enrollment, expiry/renewal, wrong-pin rejection, and packaged behavior unverified; Steps 04–06. |
| S-07 | Confirmed current workflow gaps: mutable action tags, `npm install`, broad top-level `contents: write`, and publication without explicit checksum/provenance/security-scan gates in `.github/workflows/release.yml`. Optional macOS-job claim is obsolete. | External settings and actual artifact provenance unverified; Steps 16–17, 19–20. |
| S-08 | Confirmed in inspected paths. `apps/desktop/src-tauri/tauri.conf.json:43` sets CSP null. Electron handlers at `main.cjs:818`, 822, 858 accept IPC without expected-sender checks; external URL handler permits HTTP(S). | Packaged Electron and any distributed Tauri behavior unverified; Step 14. |
| S-09 | Unverified compliance; repository evidence supports the gap. MIT root license exists; file inventory found no project SBOM, third-party notices, or SECURITY.md. No packaged-component license review was performed. | Full artifact inventory and obligations assessment required; Step 18. |
| B-01 | Confirmed. Upload route uses `parseInt(content-length) || 1000000`, fabricated speed, and shared session state (`scripts/soko_bridge.js:6289` onward). | Client progress/cancellation behavior pending; Steps 09–10. |
| B-02 | Partial / narrow TCP claim resolved in source. `handleWsData` retains incomplete bytes in `socket.wsPending` and loops over complete frames. Actual WebSocket fragmented messages remain rejected. | No runtime split/coalesced/fragmentation regression test was run; Step 07 must preserve the existing buffering improvement. |
| B-03 | Confirmed. `packages/security/src/corsHardener.js:35` accepts missing Host; `isOriginAllowed` accepts absent Origin, `null`, and `file://`. | Native/browser policy decision and threat tests needed; Steps 04, 07. |
| D-01 | Resolved in source for the exact optional-macOS-job claim. Current release workflow has Linux/APK and Windows build jobs only; publish requires both at `.github/workflows/release.yml:155`. Current Gist payload has no macOS link. | Official support claims and historical releases unverified; do not reintroduce macOS just to match the old audit. Steps 19/21 still establish asset/support completeness. |
| D-02 | Confirmed reproducibility gap. CI uses `npm install` and nested desktop install at `.github/workflows/ci.yml:28`; release does likewise. Root and desktop npm locks are tracked. Flutter and Cargo locks are not tracked (`git ls-files`); Cargo.lock exists locally but is ignored. | Actual lock drift not measured. Current APK pipeline is generated Java/WebView, not Flutter; Step 16 should prioritize shipped inputs. |

## Additional issues and changed evidence

| Topic | Current evidence / conclusion | Follow-up |
| --- | --- | --- |
| Replay isolation | `scripts/soko_bridge.js:883` defines global `highestSeenPacketId`; 3028–3031 use/update it. Crypto replay unit tests passing does not establish isolation of this separate path. | Step 08: multi-device/reconnect tests. |
| Filename collision/finalization | `sanitizeAndResolveUploadPath` around 3061 uses basename-derived `.part`/final names; upload route uses `renameSync`. Successful files receive mode 0644, an existing mitigation. | Step 10: collision races and Windows/POSIX semantics. |
| Bridge identity/lifecycle | `apps/desktop/electron/main.cjs:363` considers any HTTP 200 on `/api/status` healthy. Shutdown at 281–329 kills the recorded child process, not an observed arbitrary process selected by port. | Step 15: identity proof needed; unrelated-process termination is a test requirement, not a demonstrated current bug. |
| Startup/network exposure | `main.cjs:794` defaults autostart true; bridge binds all IPv4 interfaces at 6920. | Steps 06/15: opt-in and migration. |
| Updater asset mismatch | `scripts/publish_gist_update.js:31` constructs names. Builder global pattern is `soko-${os}-${arch}.${ext}`, while feed uses special `x86_64`/`amd64` Linux names. Actual produced filenames not checked here. | Step 19: compare real staged assets before claiming a mismatch is reproduced. |
| Updater authenticity | `apps/desktop/electron-builder.json` sets `win.verifyUpdateCodeSignature: false`; Gist payload has no explicit artifact signature/digest fields. | Step 20: trace updater paths and enforce authenticated verification. |
| Endpoint authorization / broad resource limits | In-memory middleware tests verify selected policy behavior only. No exhaustive route matrix or live request-limit assessment exists in this baseline. | Steps 04/12. |
| Logging and diagnostics | PIN logging confirmed above; workspace/transcript/log export/retention coverage still needs a complete review. | Step 13. |
| Operational ownership and rights | External protection settings, security contacts, key custodians, incident/rollback procedures, branding and offline music rights were not verified. | Steps 17–18/21–22. |

## Build and distribution scope

This is a **configured target matrix**, not proof that any platform shipped or is officially supported.

| Target | Evidence | Baseline result / uncertainty |
| --- | --- | --- |
| Linux x64 Electron | Desktop `main` is `electron/main.cjs`; `electron-builder.json` targets AppImage, deb, tar.gz, dir; release Linux job. | Frontend builds. No packaged/install smoke test or minimum OS verification. Workflow step text also mentions RPM, but current builder targets do not include RPM. |
| Windows x64 Electron | Builder targets portable, zip, NSIS; release Windows job. | Not built/run here. Signer/OS support and updater verification remain unverified. |
| Android generated Java/WebView APKs | `scripts/build_apks.sh:260` generates manifest; 1816 compiles Java, 1821 uses D8, 1833 signs. Workflow uploads mobile, lite, desktop APK names. | Existing local artifacts verify; no fresh build/install/upgrade test. Min SDK 26, target SDK 35 in all three inspected artifacts. |
| Browser companion | `apps/mobile/companion` is copied as an Electron extra resource; QR code reads fingerprints. | Browser certificate trust and full connection flow unverified. Parsing a fingerprint is not proof it is enforced. |
| Flutter source | `apps/mobile/pubspec.yaml` declares 0.1.0+1 and Dart protocol defaults to version 1. | Flutter/Dart unavailable on PATH; current APK script does not establish Flutter distribution. |
| Tauri source | Tauri config and dependencies remain; local Cargo.lock exists but is untracked. | No current release job/build command establishes distribution. Owner must confirm dormant versus supported. |
| macOS | No current release build job, builder target, or Gist download field. | Not a configured release target in inspected files; historical/official support unknown. |

Configured distribution is GitHub Releases (`Saurabh-singhx/soko` in builder/default feed) with an optional Gist metadata publisher. Workflow can publish non-draft releases. No release/store service was queried, and no public download was fetched. Store enrollment, production users, download counts, previous signer lineage, and protected repository settings remain unknown.

Repository root/desktop version: 1.0.5. Dart source packet model defaults to magic `SK`, version 1; bridge emits version 1. `packages/protocol/schema/packet.json` permits integer versions >=1 and uses snake_case field names, while inspected Dart/bridge code uses camelCase. Compatibility/schema enforcement across generated Java, browser, and installed clients must be established in Step 04; the schema alone does not prove negotiation.

## Existing APK identities (public certificate data only)

Inspected **local** artifacts; their publication/provenance is unknown. All are versionName 1.0.4, versionCode 31, min SDK 26, target SDK 35. Each passed Android build-tools 36.0.0 `apksigner verify --print-certs` with exit 0.

All share certificate SHA-256:

`a4ebd2eb8285a6b4a08991ec81adcff9e049b9a27e2c0042be056521e450db84`

| Local artifact | Application ID | File SHA-256 |
| --- | --- | --- |
| `apks/soko-mobile.apk` | `com.soko.mobile` | `a2fc9978e6b782ead2ba93b3c64a7f72db05e13d4ac901a845a49162ddf5ad93` |
| `apks/soko-mobile-lite.apk` | `com.soko.companion` | `5f28570ec0d426022d7cc2043b076ceddf723f8f9d91295131b7dfe65e158077` |
| `apks/soko-desktop.apk` | `com.soko.desktop` | `3b5515a25307e8f3808a64d2f78270fe269adb9334fb7232bf0936eb721aaed4` |

Certificate matching to a trusted published release and the exposed key was not performed. Valid APK signatures do not establish a trustworthy signer, safe contents, or compatibility with installed copies. Do not change application IDs/keys until distribution history is established in Step 03.

## Baseline validation

Environment: Linux workspace; Node v24.22.1, npm 11.19.1; existing node_modules. CI specifies Node 22 while release specifies Node 20, so this is not a CI-runtime reproduction. Java and Cargo available; Flutter/Dart absent from PATH. Android SDK build-tools 34/35/36 are present locally; 36.0.0 used for read-only APK verification.

| Command | Observed result | What it establishes |
| --- | --- | --- |
| `node packages/security/tests/crypto_unit.test.js` | Exit 0; 17/17 passed | Behavioral in-memory key agreement, fingerprints, envelope encryption/tampering, replay helper checks. |
| `node packages/security/tests/security_unit.test.js` | Exit 0; 22/22 passed | Behavioral trust-store/token/CORS/rate-limit/TLS-helper tests, isolated temp directory; POSIX checks only. |
| `node scripts/middleware/tests/middleware_unit.test.js` | Exit 0; 36/36 passed | Behavioral pipeline tests using mock requests/services, not the running bridge. |
| `npm run build:desktop` | Exit 0; TypeScript + Vite build succeeded | Frontend compilation with existing dependencies. JS chunk 720.56 kB; Vite warned about chunks >500 kB. No packaged Electron proof. |
| `/home/saurabh/Android/Sdk/build-tools/36.0.0/apksigner verify --print-certs apks/<name>.apk` for the three named APKs | All exit 0 | Existing APK signature validity/certificate identity. Parallel Java invocations emitted a harmless hsperfdata lock warning; verification succeeded. |
| `/home/saurabh/Android/Sdk/build-tools/36.0.0/aapt dump badging apks/<name>.apk` and `sha256sum` | Metadata and hashes recorded above | Existing artifact identities, not freshly built source equivalence. |

No test/build failure was observed among executed checks. No dependency changes were made. Frontend build output is ignored; final Git status contains only the plan and baseline documentation additions.

### Why broad integration tests were not run

`tests/test_security.js` uses port 8798 and a temporary `SOKO_CONFIG_DIR`, but its spawn environment at 251 does not isolate transfers or host-agent discovery. `tests/test_crypto_e2ee.js` also spawns the complete bridge. The bridge references real user directories, invokes audio/process helpers, and calls `ensureMusicConnectorDaemon()` on startup at 6964. Port/config isolation alone is insufficient for host isolation. The master listener also binds LAN and increments the port when occupied. These suites need a disposable host or fully isolated harness before running safely as security evidence.

The root `npm test` and `test:all` include broad integration/live-discovery tests, so they were not used as a blanket baseline. Some other tests include source-text assertions (for example HTML string checks in `tests/test_general_settings.js:225` onward), and some reimplement behavior locally. Such checks are useful regression hints but cannot prove deployed authentication, network boundaries, or packaged UI behavior. No new tests were added in this inventory step.

## Decisions and prerequisites to carry forward

1. **Before Step 03:** owner supplies authoritative distribution/store history for each Android application ID, trusted published artifact fingerprints, existing installed population, and recovery/key custodian details. The old key must not be assumed unused.
2. **Before Step 04–06:** determine which generated Java/WebView, browser, Flutter, and desktop clients must migrate together; define version compatibility and trust enrollment.
3. **Before Step 14/19:** confirm official Linux/Windows/Android support, minimum OS versions, and whether Tauri/Flutter/macOS are dormant or shipped. Current workflow evidence favors Electron and generated Android APKs.
4. **Before live integration validation:** choose a disposable environment or isolate bridge discovery, transfers, services, and network binding; do not treat skipped checks as passes.
5. **Before Step 17–22:** verify release settings/access, signer ownership, inventory/license obligations, operational contacts, and independent-review arrangements.

These unknowns do not prevent Step 02's current-tree cleanup and fail-closed signing configuration. They do prevent claiming identity recovery or release readiness. Next eligible action: **Step 02 only**.
