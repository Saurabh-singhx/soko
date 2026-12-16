# Soko agent team

This is the operating model for repository-local `agy` agents. The current release boundary remains Linux and Windows desktop over loopback. Android APKs and phone/browser LAN pairing are outside the current release scope. `docs/PRODUCTION_READINESS_PLAN.md` is the readiness backlog; an agent task does not authorize a release.

## Owner workflow

The owner can start with a plain report: what they saw, what they expected, and where it happened. The coordinator turns that into one acceptance condition and routes the work. A useful daily prompt is: “Today, fix the Windows tray icon disappearing after restart; I can check the installed Windows app visually.”

The coordinator now declares `invoke_subagent` and can hand an authorized implementation to one specialist and then the `test-runner`. Run this coding team from a dedicated `soko-dev` OS account with its own public-repository clone and Agy sign-in. It must not belong to any `soko-issue`, `soko-author`, `soko-review`, or `soko-merge` group, have a broker socket, personal `gh`/SSH credentials, signing material, or access to the owner's home. Agy subagents share the parent's OS identity; they cannot become the separate GitHub roles. The coding handoff should name the acceptance condition, branch/worktree, exact commit SHA, changed files, commands and results, skipped checks, and requested owner visual check. The tester uses a separate checkout at that SHA. On 2026-12-16, the owner host's new `soko-dev` account was denied access to all four broker sockets. In a read-only smoke test on the topic branch at `42587dc385748e7c67c300f7e8d90ad5d85ed100`, the coordinator invoked `backend` and then `test-runner` as separate subagents; both read `package.json` and returned the requested fields without commands, edits, or GitHub access. The owner repeated the read-only delegation test on trusted `master` at `9c38784eb95afa2a599b3d6b682e2378c5c64e23`: both subagents were invoked and returned the requested `package.json` fields without commands, edits, or GitHub access. The `soko-dev` clone has Node `v22.22.1` and npm `9.2.0`. On trusted `master` at `9c38784eb95afa2a599b3d6b682e2378c5c64e23`, the owner installed dependencies with `npm ci` and ran the full `npm test` suite successfully under `soko-dev`. Record the difference from CI's Node 24 environment when reporting this host result. Write and command delegation in isolated worktrees still needs verification on the first authorized implementation task.

1. **Coordinator** checks the current plan and open work, then chooses one issue and specialist. It records the acceptance condition and any missing test environment.
2. **Issue writer** searches for duplicates when read-only evidence is supplied and drafts a GitHub issue when tracking is requested. The owner prepares the exact request and invokes the broker client directly under `soko-issue` after socket checks pass. The broker does not yet update issues.
3. **Specialist** works in an isolated branch or worktree. Frontend, backend, Linux, Windows, and Android each have a task-specific skill. Android work remains development-only unless the owner explicitly reopens release scope.
4. **PR author** inspects the change and evidence and drafts a PR request for an existing Soko topic branch. The owner pushes the branch, invokes the broker client directly under `soko-author` to create the draft PR, and maintains its body and ready state until those operations are implemented in the broker.
5. **Reviewer and test runner** inspect the PR independently. The reviewer must not be the author or a coding subagent that produced the change. The reviewer reports blockers and a proposed `COMMENT` or `REQUEST_CHANGES` review; the owner submits that exact review through a direct broker client call under `soko-review` after checking the head. The tester reports commands, platform, revision, passes, failures, and skipped checks. They do not edit the PR branch.
6. **Owner** visually checks changes whose acceptance depends on appearance or installed-app behavior, and reports “visual pass” or the remaining problem. Security, signing, recovery, and release decisions still need an explicit owner decision.
7. **Merge operator** merges only the named PR after the required checks, review findings, exact-head evidence, and applicable owner visual result satisfy the merge policy. It verifies the resulting `master` CI. It does not publish a release.

Keep one readiness step or coherent substep per PR unless the owner sets a different scope. Every handoff names the issue or plan step, branch, PR, head SHA, changed surface, tests and CI links, review findings, visual result (`passed`, `pending`, or `not required`), residual risk, and next action. A changed head SHA invalidates old review and test evidence until rechecked.

## Contributions from forks

An external contributor's PR enters at the review/test stage; the issue writer and PR author must check for the existing PR before creating duplicate work. Treat the fork's code, workflow edits, issue text, and PR metadata as untrusted. The current `pull_request` CI and policy workflows use read-only repository permissions and no publishing secrets. Do not change them to `pull_request_target` to test fork code, pass secrets to fork jobs, or run fork code on a persistent runner with sensitive access.

The repository currently requires maintainer approval before workflows run for first-time contributors (`first_time_contributors` setting). Inspect the proposed diff before approving that **workflow run**; this approval is not a code-review approval. If a required check is waiting for workflow approval, record it as waiting, not failed or passed. Once runs start, review exact-head CI and any edits to workflows or install scripts before merge.

Let the contributor own their fork branch. The PR author should comment with a requested change instead of pushing to that branch. If maintainer edits are explicitly enabled and needed, inspect the fork's workflow and secret implications first; do not assume upstream write permission extends safely to the fork. The branch-name convention currently applies to all PRs, including forks; a separate CI change is needed before arbitrary fork branch names can pass without weakening internal branch naming.

## Roles and intended authority

| Agent | Agent file | Skill | Target GitHub capability |
| --- | --- | --- | --- |
| Coordinator | `.agents/agents/coordinator.md` | `task-routing` | Read-only |
| Issue writer | `.agents/agents/issue-writer.md` | `issue-intake` | Issues write |
| PR author | `.agents/agents/pr-author.md` | `pr-handoff` | Draft PR creation from an existing Soko topic branch through the broker; no push endpoint yet |
| PR reviewer | `.agents/agents/pr-reviewer.md` | `pr-review` | Contents read; Pull requests write for comments/reviews |
| Test runner | `.agents/agents/test-runner.md` | `test-evidence` | Contents and Actions read; local test workspace |
| Merge operator | `.agents/agents/merge-operator.md` | `merge-gate` | Merge operation through a separate scoped broker identity |
| Frontend, backend, Linux, Windows, Android specialists | Matching agent files | Matching skills | Local isolated worktree; no GitHub publishing credential |

These are **target capabilities**, not active grants. Agent Markdown, skills, and tool lists guide `agy`; they do not prevent a shell command from using credentials available to the local OS user. Do not run a mutating bot role in an environment containing personal repository credentials and describe it as least privilege. `master` currently requires the test/build, PR metadata, and workflow lint checks, but that protection does not create separate bot identities or independent review. GitHub App `Contents: write` is not limited to topic branches, and this personal repository cannot use classic branch-protection actor restrictions. The broker enforces named operations only when the roles run under isolated OS accounts with access to their own sockets; separate prompts or App names alone do not enforce it.

## Credential and enforcement rollout

Three private GitHub Apps are registered and installed on **only** `Saurabh-singhx/soko`; their installation and permission profiles passed the local verifier. Webhooks remain disabled. Current profiles:

| App | Repository permissions | Purpose |
| --- | --- | --- |
| Soko Work | Contents read/write; Pull requests read/write; Issues read/write; Actions read; Checks read | Issue intake and topic-branch/PR operations through the broker |
| Soko Review | Contents read; Pull requests read/write; Actions read; Checks read | Independent review comments under a distinct identity |
| Soko Merge | Contents read/write; Pull requests read/write; Actions read; Checks read | Merge operations through the broker after gate verification |

GitHub always grants Metadata read. Do not grant Administration, Secrets, Workflows, or release permissions. App private keys are in owner-controlled local storage outside the repository; agents must receive only a narrowly scoped broker operation, never an App private key. App IDs and installation IDs may be recorded in the private operations record, but private keys and installation tokens must not be committed or pasted into issues, PRs, prompts, or CI logs.

1. **Done:** register and install the three Apps, keep keys outside the repository, and verify installation and exact permissions with `npm run verify:github-apps`.
2. **Done in code:** the broker on `master` accepts named operations over four Unix sockets, scopes each installation token to `soko` and the required permission subset, and keeps merge disabled by default. Offline allow/deny and merge-gate tests pass. See [broker setup](GITHUB_APP_BROKER.md).
3. **Done on the owner host:** create four separate Linux users/groups and role-owned repository clones. Install `agy` in a shared executable path, sign in only the issue, author, and review accounts, and initialize a project from each clone. The merge account remains signed out. Run roles without personal credential stores, signing files, or broad environment variables. Merely setting `GH_CONFIG_DIR` is not a boundary if the process can read other credentials.
4. **Done on the owner host:** each role's `broker.capabilities` call reached its own socket; all 12 cross-role socket attempts and all four private-config reads were denied. Direct `gh` authentication and SSH key-agent access were absent for all four role accounts. The issue, author, and reviewer accounts discover all 11 repository agents and report no configured MCP servers. No public GitHub mutation was used as a test fixture.
5. **Partly done on the owner host:** model-backed `agy` capability checks passed under `soko-issue`, `soko-author`, and `soko-review`. Each selected the matching agent and invoked `broker.capabilities` through its own socket, with a session-only allow rule for the exact client command and fixed request file. The responses reported `issue.create`, `pr.create`, and `review.submit`, respectively. The author account later created draft PR #20 and the reviewer account submitted a `COMMENT` review on its exact head through direct broker client calls. The model-backed checks did not exercise a GitHub mutation. The inherited tool audit below found a broader runtime tool list than the agent declarations, so unattended role operations remain paused. Keep `mergeEnabled` false until an owner approval policy and exact-head visual/test evidence are in place. A reviewer bot's comment is useful evidence but does not automatically satisfy a human review requirement, and an author cannot approve their own PR.
6. Record the active App IDs, permission matrix, key location, setup owner, and denial-test evidence in a private operations record. The owner host uses a `0600` record outside the repository. Do not commit keys, tokens, or local credential paths.

The owner host's OS isolation, live socket denial checks, and model-backed capability checks for the three active roles are complete. The `merge-operator` agent declares no shell command tool. Its frontmatter is still a workflow control, not a hard security boundary: the CLI may expose shared platform tools or credentials. Use the owner's existing CLI identity only for actions the owner has explicitly requested in the active session, with the usual PR and CI checks.

## Agy runtime tool audit (2026-12-14)

Under `soko-issue`, `soko-author`, and `soko-review`, `agy plugin list --json` returned no installed plugins, `agy mcp list` returned no configured servers, and each role's settings had no persistent allow, ask, or deny rules. Each role was in its own OS group and reported effective permission mode `request-review`. Earlier Agy logs reported no project permission grants.

The initial `stream-json` initialization event confirmed each selected agent and advertised built-in tools beyond the then-declared `read_file` and `run_command`, including `write_to_file`, `browser_click_element`, `execute_browser_javascript`, `invoke_subagent`, `run_workflow`, and `schedule`. After PR #23 merged, the three role accounts configured the local MCP server and returned their matching operations through read-only model-backed `capabilities` probes. The issue role received explicit denials for a harmless `run_command` marker and `read_file` markers inside `.gemini`, `.ssh`, and `.config`; the author and reviewer roles also received denials for all three credential-directory markers. All six post-setup active cross-role socket attempts, and all three attempts to reach the merge socket, were denied. A separate read-only `capabilities` probe confirmed Agy enforces the exact `mcp(soko-github/capabilities)` deny rule. The issue role's model reported that `write_to_file` was unavailable in its effective tool declarations, while a fresh CLI `stream-json` initialization still advertised the broader global inventory. This inventory does not prove that every advertised tool can execute. A subsequent attempt to narrow the role definitions with `excludeDefaultComponents: true` failed closed before model execution: Agy rejected the eager `mcp_soko-github_*` names as unknown custom-agent registry components, then rejected `call_mcp_tool` in a temporary read-only agent the same way. PR #25 restored the last working `read_file`/`run_command` declarations. On 2026-12-15, all three role accounts again completed read-only `capabilities` probes on trusted `master` at `c18ce57f2a22ffe62fd9fffb146aafa6d39c1162`, returning their matching role and operation. The launcher still denies commands. No model-backed GitHub mutation was made. Agy logs reported that its terminal sandbox was unavailable on this host because AppArmor restricts unprivileged user namespaces. The effect of `commandExecutionPolicy: sandbox` on command execution in that condition has not been verified; treat shell commands as unsandboxed until it is. A broad command grant would allow shell access to the role's own Agy credentials even though the GitHub App keys remain isolated.

A 2026-12-15 headless experiment under `soko-issue` with Agy CLI 1.5.30 set `toolPermission: strict` with an explicit allow rule for `mcp(soko-github/capabilities)` and a deny rule for the role's mutating MCP tool. The CLI reported that headless mode could not prompt for MCP permission and auto-denied the read-only `capabilities` call. Its JSON result had `status: SUCCESS` and an empty response, with `denied_actions` reporting the MCP denial; exit status alone would have been misleading. This setting cannot currently support the intended automated read-only MCP flow. User or workspace `PreToolUse` hooks are not a substitute for a hard boundary because [Agy's documented failure behavior](https://antigravity.google/docs/hooks/) lets tool calls proceed when such a hook is missing, times out, exits nonzero, or returns invalid JSON. Continue investigating a vendor-supported fail-closed tool allowlist or an OS-enforced runtime boundary before enabling model-backed broker mutations.

Further temporary-agent probes under `soko-issue` on 2026-12-15 used `excludeDefaultComponents: true` with `tools: []`, omitting the explicit MCP names that Agy had rejected. The selected agent successfully called read-only `soko-github` `capabilities`; it reported `run_command`, `write_to_file`, `invoke_subagent`, `run_workflow`, `schedule`, and `execute_browser_javascript` absent from its declared tools, and a harmless file-write marker was not created. The `stream-json` initialization still listed the broad CLI-wide tool inventory, so do not treat that inventory as the selected agent's effective tool list. A separate temporary `tools: [read_file]` agent read an absolute README path and called `capabilities` when a session rule allowed the repository directory; a relative-path read was auto-denied. The issue account also confirmed that `bwrap` made its repository read-only, while plain `unshare -Ur` failed under AppArmor. These are bounded probes, not activation evidence for the permanent three-role setup. This change applies the no-built-in-tools configuration to the three GitHub roles and makes the launcher refuse altered frontmatter or global agent overrides. The gate remains open until post-merge live checks under all three role accounts establish the effective tool boundary and safe MCP behavior.

On 2026-12-16, all three permanent GitHub roles on trusted `master` at `511c084716cc0b3d19fab0436609489c4bc14c6c` passed read-only `capabilities` probes. Their model responses reported `read_file`, `run_command`, `write_to_file`, browser tools, `invoke_subagent`, `run_workflow`, and `schedule` unavailable; no write marker appeared. The model also reported `list_resources`, `read_resource`, and `manage_task` available. A read-only `soko-issue` probe found no `soko-github` resources and no background tasks; it did not invoke `read_resource`. Each active account listed only its matching `soko-github` MCP server. A 16-attempt check under all four OS accounts confirmed that each reached only its own broker socket, with the merge socket reporting no operations. Model-reported tool absence is not a complete runtime proof. The extra callable tools keep the runtime gate open, and this change makes both `run-role.cjs execute` and mutating calls through `role-mcp.cjs` fail closed until a reviewed code change follows a verified hard boundary.

Keep model-backed GitHub roles to drafts and read-only checks; do not let them invoke the broker client while this gate is open, including in interactive sessions. For an explicit GitHub mutation, prepare the exact request and invoke the broker client directly under the matching OS account, then verify the resulting resource and head SHA. Do not use `--dangerously-skip-permissions` or persistent wildcard command grants. The [experimental role MCP adapter](GITHUB_APP_MCP.md) passes read-only discovery, but its runtime tool-control gate remains open. Repeat the inventory and denial checks after any Agy update. The broker's OS socket boundary remains in force while this gate is open.

## Using `agy`

Run `agy agents` in the repository to see the available roles. A fresh role account must sign in and run `agy --new-project` from its own repository clone before project agents appear in `agy agents`. For coding coordination, first create a separate `soko-dev` user and public-repository clone, with no membership in the four broker groups. On the owner host, after this change reaches trusted `master`, set it up from a terminal with sudo access:

```bash
sudo useradd -m -s /bin/bash soko-dev
sudo -u soko-dev -H sh -c 'git clone https://github.com/Saurabh-singhx/soko.git "$HOME/soko"'
id -nG soko-dev
sudo -u soko-dev -H sh -c 'test ! -e "$HOME/.config/gh/hosts.yml" && test -z "${SSH_AUTH_SOCK:-}"'
sudo -u soko-dev -H sh -c 'cd "$HOME/soko" && /usr/local/bin/agy login'
sudo -u soko-dev -H sh -c 'cd "$HOME/soko" && /usr/local/bin/agy --new-project && /usr/local/bin/agy agents'
```

If the new account cannot resolve GitHub, create an offline Git bundle from a trusted owner checkout instead of copying the owner's home or credentials. From the owner checkout, run `git bundle create /tmp/soko-dev-master.bundle master`, then `git bundle verify /tmp/soko-dev-master.bundle` and `chmod 0644 /tmp/soko-dev-master.bundle`. Clone it with `sudo -u soko-dev -H sh -c 'git clone --branch master /tmp/soko-dev-master.bundle "$HOME/soko" && git -C "$HOME/soko" remote set-url origin https://github.com/Saurabh-singhx/soko.git'`. Remove the temporary bundle after cloning. Direct GitHub fetches and owner-broker submissions need working network access, as does Agy sign-in; later offline bundles can sync the `soko-dev` checkout without copying credentials. Do not rerun `useradd` if `soko-dev` already exists.

`id -nG` must show no `soko-*` broker group; if `gh` is installed, `gh auth status` should report signed out. Check that `soko-dev` cannot reach any broker socket. Never copy the owner's GitHub, SSH, signing, or broker configuration into this home. The account's Agy sign-in is only for coding work. Install project dependencies under `soko-dev` with `npm ci` on trusted `master` before assigning test runs; each isolated test worktree also needs its own `npm ci` before running project tests. Do not copy the owner's npm credentials or run npm as root. Run `agy --agent coordinator` from that clone for an authorized implementation, asking it to invoke one specialist and then `test-runner` in separate worktrees. Its `run_command` tool may be unsandboxed on this host because the terminal sandbox is unavailable; the dedicated account supplies the OS credential boundary. The owner cannot directly fetch from `/home/soko-dev/soko` while `/home/soko-dev` is mode `0750`; use the private bundle handoff below for completed branches. Skill files live under `.agents/skills/` and are selected by the agent definitions. For an authorized issue, PR, or review mutation, use an owner-prepared request through the [interactive submission helper](GITHUB_APP_BROKER.md#owner-submission-helper) or the direct broker client under only the matching OS account. The `merge-operator` role remains inactive for unattended merging until scoped runtime access and a standing merge policy exist.

## Development branch handoff

Keep the `soko-dev` home private. For an authorized completed topic branch, ask the specialist for its branch, exact head SHA, changed files, and test evidence. Export only the trusted `master` and that topic branch to a private bundle under `soko-dev`. Stream it as `soko-dev` into an owner-private directory, then inspect it in a separate owner clone. Stop if any command fails. For example, substitute the actual topic branch for `fix/example`:

```bash
owner_dir="$(mktemp -d "${TMPDIR:-/tmp}/soko-handoff.XXXXXX")"
sudo -u soko-dev -H sh -c 'cd "$HOME/soko" && umask 077 && git bundle create "$HOME/soko-handoff.bundle" master fix/example'
sudo -u soko-dev -H sh -c 'test -f "$HOME/soko-handoff.bundle" && test ! -L "$HOME/soko-handoff.bundle" && cat "$HOME/soko-handoff.bundle"' > "$owner_dir/handoff.bundle"
chmod 0600 "$owner_dir/handoff.bundle"
git bundle verify "$owner_dir/handoff.bundle"
git clone --no-checkout "$owner_dir/handoff.bundle" "$owner_dir/inspect"
trusted_master="$(git rev-parse master)"
test "$(git -C "$owner_dir/inspect" rev-parse refs/remotes/origin/master)" = "$trusted_master"
verified_sha="$(git -C "$owner_dir/inspect" rev-parse refs/remotes/origin/fix/example)"
git -C "$owner_dir/inspect" diff --check "$trusted_master"..."$verified_sha"
```

On 2026-12-16, the owner twice smoke-tested the earlier private transfer with a `master`-only bundle: `git bundle verify` passed and `git ls-remote` returned the expected `9c38784eb95afa2a599b3d6b682e2378c5c64e23` under the owner account. The owner then verified the owner-private streaming path above with a `master`-only bundle: `git bundle verify` passed and `git ls-remote` returned the same expected SHA. A completed topic-branch transfer remains to be exercised on the first authorized implementation. Compare `verified_sha` with the specialist's reported SHA, inspect the diff and test evidence in the private clone, and run untrusted tests only under `soko-dev`. If the branch contains secrets or unexpected files, stop before pushing. After accepting the branch, import it into the owner checkout and push the captured SHA, using the actual branch name:

```bash
git fetch "$owner_dir/handoff.bundle" fix/example &&
  test "$(git rev-parse FETCH_HEAD)" = "$verified_sha" &&
  git push origin "$verified_sha:refs/heads/fix/example"
```

After accepting or rejecting the handoff, remove both temporary copies:

```bash
sudo -u soko-dev -H sh -c 'rm -f "$HOME/soko-handoff.bundle"'
rm -rf -- "$owner_dir"
```

The development account has no GitHub push credentials. For an external contributor's PR, review the fork's existing PR instead of importing its branch into a privileged role clone.

The existing open PRs are independent of this agent-team setup. Inspect their live status before acting; do not infer merge authorization from this document.

GitHub references: [App endpoint permissions](https://docs.github.com/en/rest/authentication/permissions-required-for-github-apps), [installation token scope](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app), [personal-repository branch protection limits](https://docs.github.com/en/rest/branches/branch-protection), [required PR reviews](https://docs.github.com/en/pull-requests/how-tos/review-pull-requests/approving-a-pull-request-with-required-reviews), [fork workflow permissions](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository), and [maintainer edits to fork branches](https://docs.github.com/en/pull-requests/how-tos/work-with-forks/allowing-changes-to-a-pull-request-branch-created-from-a-fork).
