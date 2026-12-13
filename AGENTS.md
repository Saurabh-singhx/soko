# Soko agent instructions

These instructions apply to the repository root and all subdirectories. Follow the current user's instructions when they set a different scope or authorize a specific action. Treat this file as a workflow guide, and recheck live GitHub state before acting on any dated handoff below.

## Project and release boundary

- Soko is a Node workspace with an Electron desktop app in `apps/desktop`, a bridge in `scripts/soko_bridge.js`, shared packages in `packages`, a browser/mobile companion in `apps/mobile/companion`, and generated Android APK tooling in `scripts/build_apks.sh`.
- The current release scope is **Linux and Windows desktop, loopback only**. The bridge binds `127.0.0.1`. Android APKs and phone/browser LAN pairing are excluded from the current release. Existing historical APKs were not withdrawn. Do not advertise mobile LAN support or add APKs to release assets until the deferred trust and transport gates pass.
- Tauri and Flutter sources exist but are not configured release targets. macOS is not in the current release workflow. Do not infer support from source directories or old README text.
- `docs/PRODUCTION_READINESS_PLAN.md` is the canonical readiness backlog and progress log. Read its **Progress and handoff** section first. `docs/PRODUCTION_READINESS_BASELINE.md` is dated historical evidence; verify findings against current code. Also consult `docs/TRANSPORT_THREAT_MODEL.md`, `docs/SIGNING_RECOVERY.md`, and `docs/RELEASE_SIGNING.md` when relevant.
- No production release is authorized by routine implementation work. Do not create a version tag, dispatch `release.yml`, publish an artifact/feed, change repository protection settings, rotate a signing identity, or rewrite history without the owner's specific authorization for that action.

## Start every task

1. Read the user's request and `git status --short --branch`; preserve existing changes. Confirm the current branch, base, and remote before editing.
2. Read the relevant plan step, code, tests, and workflow. Revalidate the finding. Choose a bounded change with an observable acceptance condition. By default, keep one readiness step or coherent substep per PR. If the owner asks for broader work, checkpoint each completed unit in separate commits or PRs and keep the plan current.
3. Check live GitHub state for work that touches PRs or CI: `gh pr list --state open`, `gh run list --workflow ci.yml`, and the exact PR checks or run logs. Do not rely on a previous agent's statement that CI passed.
4. Keep generated builds, signing data, credentials, and test fixtures out of Git. Do not send repository source or secrets to external agents or services unless authorized for that material. `agy` is suitable only for bounded, approved, nonsecret inventories or summaries; inspect its output before using it. A previous automatic approval review rejected sending repository source/workflows/tests to it.

Before starting an issue, search open PRs/issues for the same work. Link the issue or plan step in the PR. If the request is unclear, write down the acceptance condition and proceed with the safe, reversible portion while seeking any missing owner decision.

## Branches and pull requests

- Prefer a focused branch from the current `origin/master`, named `fix/short-topic`, `feat/short-topic`, `docs/short-topic`, `test/short-topic`, or `ci/short-topic`. Do not overwrite another agent's branch or discard uncommitted work. Direct pushes to `master` require an explicit owner request; earlier direct-push runs do not make that the default for new work.
- Use clear conventional commit and PR titles (`fix:`, `feat:`, `docs:`, `test:`, `ci:`, `chore:`). Split unrelated fixes. Keep lockfile changes with the manifest change that caused them. The root `package-lock.json` is authoritative; use Node 24 and `npm ci`.
- Before opening a PR, review `git diff --check`, `git diff --stat`, the full diff, and any generated or binary files. Check for secrets, unsafe permissions, missing tests, and unintended release-scope changes. Run the smallest meaningful test set, then the required broader gates for the affected surface.
- Open a draft PR while work or validation is incomplete. Use `.github/PULL_REQUEST_TEMPLATE.md` to record the problem, plan step, change, risk, test evidence, CI status, documentation, and release impact. A PR may be marked ready only when its description and evidence match the actual head SHA. Do not claim a test passed if it was skipped, unavailable, or only statically inspected.
- For PR review, read the diff against its base and the affected callers/tests. Prioritize security boundaries, behavior regressions, data migration, cross-platform behavior, dependency/lock drift, and docs accuracy. Report findings with file/line and impact; distinguish a blocker from a suggestion. Review your own changes before requesting human review; do not self-approve or merge on behalf of the owner unless explicitly authorized.
- Dependabot PRs are ordinary code changes: inspect advisories, transitive changes, lockfile diff, API/major-version changes, and the relevant build/test results. Do not bulk merge or auto-approve them.
- After an authorized merge, verify the merge commit and `master` CI, record the result in the handoff, then remove only the branch you own. A closed or merged PR is not evidence that a release was published or validated.

## CI and testing

- Current CI (`.github/workflows/ci.yml`) runs `npm ci`, a production dependency audit, `npm test`, `npm run test:security`, `npm run test:island`, and `npm run build:desktop` on Node 24 for pushes and PRs to `master`/`main`.
- Useful local commands: `npm ci`, `npm test`, `npm run test:security`, `npm run test:display`, `npm run test:autostart`, `npm run test:qr`, and `npm run build:desktop`. Choose tests by the changed behavior; a docs-only PR needs link/content and diff checks, not a full build unless it changes executable examples.
- Security/network tests can bind ports or read local network interfaces. Inspect their setup, use disposable config/trust stores and isolated ports, and avoid touching the installed app or device. The owner previously deferred Android reinstall/migration checks; do not perform them implicitly.
- After pushing, identify the CI run for the **exact head SHA**. Read failed job/step logs, reproduce the failure when possible, fix the cause on the same branch, and rerun relevant local tests. Retry a failed CI job only when evidence points to an infrastructure fault; record why. Never weaken a gate or edit tests solely to make a failure green.
- Useful checks are `gh pr checks <number>`, `gh run view <run-id> --json headSha,status,conclusion,jobs`, and `gh run view <run-id> --log-failed`. Compare `headSha` with `git rev-parse HEAD` before reporting a result.
- A passing source assertion does not prove a runtime security property. For transport, authorization, upload, and updater controls, use isolated behavioral/adversarial tests. Record untested operating systems and installed-app checks as pending.

## Workflow and release changes

- Treat `.github/workflows/**`, signing code, updater code, permissions, and action pins as security-sensitive. Read the whole job graph, triggers, token permissions, artifact handoff, and fork PR behavior. Pass untrusted event data through environment variables or structured arguments instead of interpolating it into shell scripts.
- Keep GitHub Actions pinned to reviewed full commit SHAs. Use read-only permissions by default and grant write permissions only to the job that needs them. PR CI must not receive publishing secrets. Recheck current upstream action guidance before upgrading pins.
- Validate workflow YAML and, where practical, use `actionlint`; test failure fixtures for new release gates. A successful CI run is not a release rehearsal. Release work also needs artifact filename/completeness checks, signing/provenance, SBOM/notices, updater verification, and supported-platform smoke tests from plan Steps 17–22.
- Repository rulesets, required checks, release environments, and secret scanning are external settings. Inspect them when access permits; document what could not be verified. Never imply a YAML file alone enforces an external setting.

## Documentation and handoff

- Update `docs/PRODUCTION_READINESS_PLAN.md` in the same PR as a readiness change: status, exact evidence (command, environment, revision/CI URL), residual risk, and next dependency. Keep `README.md` and user-facing settings copy in sync with the supported release scope.
- For any PR, leave a reproducible handoff: branch/PR URL, head SHA, files changed, tests and CI result, review findings, blockers, and next action. If blocked, say exactly what owner access, platform, or decision is needed. Do not invent owners, contacts, support claims, or test results.
- Record a reviewer-facing summary of what changed, why, how it was tested, and the practical limit. Never treat an open PR, green CI, or completed substep as production readiness by itself.

## Readiness snapshot — 2026-12-13

- `master` was at `e7d9b5e` when this guide was drafted; its CI run `49002534048` passed. Recheck both before using this snapshot.
- Steps 01, 02, 04, and 16 are recorded complete. Step 03 signing recovery is partly complete, with installed Android migration deferred by the owner and a GitHub-managed history cleanup follow-up. Step 05 has Electron certificate work complete; Android WebView/WSS and browser LAN trust remain unfinished and out of the current release scope.
- Step 06 has a loopback-only listener and no LAN advertisement, but its full credential migration is unfinished. Step 15 has startup opt-in and authenticated existing-listener checks, with ownership/startup edge cases pending. Step 17 has SHA-pinned actions, narrower permissions, Dependabot, and a production dependency audit; full build-tool audit, secret scanning, protection settings, and failing-gate exercises remain. Steps 07–14 and 18–22 remain open.
- Ten Dependabot PRs (#2–#11) were open at this snapshot. Triage individually; do not assume they are ready to merge.
- Good next desktop-only candidates are the prerequisite-complete portions of Steps 07, 14, 15, and 17. Resolve the plan's dependencies before selecting others. The release workflow still has tag and manual triggers, so no agent should invoke it during ordinary remediation.
