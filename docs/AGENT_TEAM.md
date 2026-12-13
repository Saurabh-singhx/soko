# Soko agent team

This is the operating model for repository-local `agy` agents. The current release boundary remains Linux and Windows desktop over loopback. Android APKs and phone/browser LAN pairing are outside the current release scope. `docs/PRODUCTION_READINESS_PLAN.md` is the readiness backlog; an agent task does not authorize a release.

## Owner workflow

The owner can start with a plain report: what they saw, what they expected, and where it happened. The coordinator turns that into one acceptance condition and routes the work. A useful daily prompt is: “Today, fix the Windows tray icon disappearing after restart; I can check the installed Windows app visually.”

1. **Coordinator** checks the current plan and open work, then chooses one issue and specialist. It records the acceptance condition and any missing test environment.
2. **Issue writer** searches for duplicates and creates or updates the GitHub issue when tracking is requested and its scoped credential is available.
3. **Specialist** works in an isolated branch or worktree. Frontend, backend, Linux, Windows, and Android each have a task-specific skill. Android work remains development-only unless the owner explicitly reopens release scope.
4. **PR author** inspects the change and evidence, opens a draft PR, and maintains the body and CI links for the exact head SHA.
5. **Reviewer and test runner** inspect the PR independently. The reviewer reports blockers; the tester reports commands, platform, revision, passes, failures, and skipped checks. They do not edit the PR branch.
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
| PR author | `.agents/agents/pr-author.md` | `pr-handoff` | Topic-branch push and Pull requests write through a scoped broker |
| PR reviewer | `.agents/agents/pr-reviewer.md` | `pr-review` | Contents read; Pull requests write for comments/reviews |
| Test runner | `.agents/agents/test-runner.md` | `test-evidence` | Contents and Actions read; local test workspace |
| Merge operator | `.agents/agents/merge-operator.md` | `merge-gate` | Merge operation through a separate scoped broker identity |
| Frontend, backend, Linux, Windows, Android specialists | Matching agent files | Matching skills | Local isolated worktree; no GitHub publishing credential |

These are **target capabilities**, not active grants. Agent Markdown, skills, and tool lists guide `agy`; they do not prevent a shell command from using credentials available to the local OS user. Do not run a mutating bot role in an environment containing personal repository credentials and describe it as least privilege. `master` currently requires the test/build, PR metadata, and workflow lint checks, but that protection does not create separate bot identities or independent review. GitHub App `Contents: write` is not limited to topic branches, and this personal repository cannot use classic branch-protection actor restrictions. An isolated broker or a suitable organization-level rule is needed to enforce the PR-author versus merge-operator boundary; separate prompts or App names alone do not enforce it.

## Credential and enforcement rollout

For this personal repository, use three private GitHub App registrations as identities for an eventual isolated broker. Install each on **only** `Saurabh-singhx/soko`; disable webhooks until there is a webhook receiver. Suggested profiles (names may need to change if already taken):

| App | Repository permissions | Purpose |
| --- | --- | --- |
| Soko Work | Contents read/write; Pull requests read/write; Issues read/write; Actions read; Checks read | Issue intake and topic-branch/PR operations through the broker |
| Soko Review | Contents read; Pull requests read/write; Actions read; Checks read | Independent review comments under a distinct identity |
| Soko Merge | Contents read/write; Pull requests read/write; Actions read; Checks read | Merge operations through the broker after gate verification |

GitHub always grants Metadata read. Do not grant Administration, Secrets, Workflows, or release permissions. Store App private keys outside the repository in owner-controlled storage; agents receive only a narrowly scoped operation, never an App private key. App IDs and installation IDs may be recorded in the private operations record, but private keys and installation tokens must not be committed or pasted into issues, PRs, prompts, or CI logs. No App has been registered by this repository change.

1. Create repository-scoped GitHub App identity or identities for the write roles. Use short-lived installation tokens with only the permission needed for that invocation. Keep App private keys and tokens outside the repository and agent prompts. No role needs Administration, Secrets, release publication, or signing credentials for ordinary work. GitHub App registration and installation are one-time owner actions through GitHub settings.
2. Run roles in separate containers, OS accounts, or remote agent environments with only their intended token and worktree mounted. Exclude personal credential stores, signing files, and broad environment variables. Merely setting `GH_CONFIG_DIR` is not a complete boundary if the same process can read other credentials.
3. Add an endpoint/branch-aware broker for PR-author and merge operations, or move the repository to an organization that can restrict protected-branch actors. Test each identity with an allowed operation and a denied operation. Specifically verify the issue role cannot push or merge, the review/test roles cannot push, and the PR role cannot merge to `master` even when a PR is otherwise mergeable. Test the merge identity only against a disposable PR with all gates satisfied; never test by publishing a release. If a denied operation succeeds, the authority split is incomplete.
4. Once identity isolation works, decide whether to add a required independent GitHub approval. A reviewer bot's comment is useful evidence but does not automatically satisfy a human review requirement, and an author cannot approve their own PR.
5. Record the active App IDs, permission matrix, token location, setup owner, and denial-test evidence in a private operations record. Do not commit keys, tokens, or local credential paths.

Until the credential rollout is complete, use agents in plan/read-only mode for issue drafting, review, and test planning. The `merge-operator` agent declares no shell command tool. Its frontmatter is still a workflow control, not a hard security boundary: the CLI may expose shared platform tools or credentials. Use the owner's existing CLI identity only for actions the owner has explicitly requested in the active session, with the usual PR and CI checks.

## Using `agy`

Run `agy agents` in the repository to see the available roles. Start a read-only planning session with `agy --agent coordinator --mode plan --sandbox`. To choose a specialist for a bounded task, use `agy --agent frontend` (or `backend`, `linux`, `windows`, `android`) in an isolated worktree. Skill files live under `.agents/skills/` and are selected by the agent definitions. The `merge-operator` role is intentionally not a delegated subagent and remains inactive for unattended merging until scoped credentials and a standing merge policy exist.

The existing open PRs are independent of this agent-team setup. Inspect their live status before acting; do not infer merge authorization from this document.

GitHub references: [App endpoint permissions](https://docs.github.com/en/rest/authentication/permissions-required-for-github-apps), [installation token scope](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app), [personal-repository branch protection limits](https://docs.github.com/en/rest/branches/branch-protection), [required PR reviews](https://docs.github.com/en/pull-requests/how-tos/review-pull-requests/approving-a-pull-request-with-required-reviews), [fork workflow permissions](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository), and [maintainer edits to fork branches](https://docs.github.com/en/pull-requests/how-tos/work-with-forks/allowing-changes-to-a-pull-request-branch-created-from-a-fork).
