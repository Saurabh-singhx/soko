# Soko agent team

This is the operating model for repository-local `agy` agents. The current release boundary remains Linux and Windows desktop over loopback. Android APKs and phone/browser LAN pairing are outside the current release scope. `docs/PRODUCTION_READINESS_PLAN.md` is the readiness backlog; an agent task does not authorize a release.

## Owner workflow

The owner can start with a plain report: what they saw, what they expected, and where it happened. The coordinator turns that into one acceptance condition and routes the work. A useful daily prompt is: “Today, fix the Windows tray icon disappearing after restart; I can check the installed Windows app visually.”

1. **Coordinator** checks the current plan and open work, then chooses one issue and specialist. It records the acceptance condition and any missing test environment.
2. **Issue writer** searches for duplicates and drafts a GitHub issue when tracking is requested. The owner prepares the exact request and invokes the broker client directly under `soko-issue` after socket checks pass. The broker does not yet update issues.
3. **Specialist** works in an isolated branch or worktree. Frontend, backend, Linux, Windows, and Android each have a task-specific skill. Android work remains development-only unless the owner explicitly reopens release scope.
4. **PR author** inspects the change and evidence and drafts a PR request for an existing Soko topic branch. The owner pushes the branch, invokes the broker client directly under `soko-author` to create the draft PR, and maintains its body and ready state until those operations are implemented in the broker.
5. **Reviewer and test runner** inspect the PR independently. The reviewer reports blockers and a proposed `COMMENT` or `REQUEST_CHANGES` review; the owner submits that exact review through a direct broker client call under `soko-review` after checking the head. The tester reports commands, platform, revision, passes, failures, and skipped checks. They do not edit the PR branch.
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

The `stream-json` initialization event confirmed each selected agent and advertised built-in tools beyond the `read_file` and `run_command` frontmatter entries, including `write_to_file`, `browser_click_element`, `execute_browser_javascript`, `invoke_subagent`, `run_workflow`, and `schedule`. This inventory does not prove that every advertised tool can execute, but the frontmatter alone cannot establish a narrow runtime tool boundary. Agy logs reported that its terminal sandbox was unavailable on this host because AppArmor restricts unprivileged user namespaces. The effect of `commandExecutionPolicy: sandbox` on command execution in that condition has not been verified; treat shell commands as unsandboxed until it is. A broad command grant would allow shell access to the role's own Agy credentials even though the GitHub App keys remain isolated.

Keep model-backed GitHub roles to drafts and read-only checks; do not let them invoke the broker client while this gate is open, including in interactive sessions. For an explicit GitHub mutation, prepare the exact request and invoke the broker client directly under the matching OS account, then verify the resulting resource and head SHA. Do not use `--dangerously-skip-permissions` or persistent wildcard command grants. An [experimental role MCP adapter](GITHUB_APP_MCP.md) now provides a named tool and per-run deny policy, but it must pass live role-account discovery and denial checks before model-backed mutations are enabled. Repeat the inventory and denial checks after any Agy update. The broker's OS socket boundary remains in force while this gate is open.

## Using `agy`

Run `agy agents` in the repository to see the available roles. A fresh role account must sign in and run `agy --new-project` from its own repository clone before project agents appear in `agy agents`. Start a read-only planning session with `agy --agent coordinator --mode plan`; the terminal sandbox is currently unavailable on the owner host. To choose a specialist for a bounded task, use `agy --agent frontend` (or `backend`, `linux`, `windows`, `android`) in an isolated worktree. Skill files live under `.agents/skills/` and are selected by the agent definitions. For an authorized issue, PR, or review mutation, use an owner-prepared request and a direct broker client call under only the matching OS account. The `merge-operator` role remains inactive for unattended merging until scoped runtime access and a standing merge policy exist.

The existing open PRs are independent of this agent-team setup. Inspect their live status before acting; do not infer merge authorization from this document.

GitHub references: [App endpoint permissions](https://docs.github.com/en/rest/authentication/permissions-required-for-github-apps), [installation token scope](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app), [personal-repository branch protection limits](https://docs.github.com/en/rest/branches/branch-protection), [required PR reviews](https://docs.github.com/en/pull-requests/how-tos/review-pull-requests/approving-a-pull-request-with-required-reviews), [fork workflow permissions](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository), and [maintainer edits to fork branches](https://docs.github.com/en/pull-requests/how-tos/work-with-forks/allowing-changes-to-a-pull-request-branch-created-from-a-fork).
