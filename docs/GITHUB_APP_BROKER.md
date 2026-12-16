# Local GitHub App broker

The broker accepts a small set of GitHub operations over four Unix sockets. It keeps App private keys and installation tokens in the owner process. A role account sees only its own socket. The broker is **not active** merely because this code is merged; the OS accounts, socket groups, and separate `agy` homes must be set up first.

## Owner host status (2026-12-14)

The owner host has four dedicated role accounts and role-owned public-repository clones. Own-socket capability checks passed; all 12 cross-role socket attempts and private-config reads were denied. Each role also lacked direct `gh` authentication and an accessible SSH key agent. The issue, author, and reviewer accounts discover the 11 project agents and report no MCP servers. Model-backed `agy` runs under those three accounts selected their matching agents and invoked the read-only `broker.capabilities` operation through their own sockets. Each used a session-only allow rule for the exact client command and fixed request file. The responses identified the socket role and reported its enabled operation: `issue.create`, `pr.create`, or `review.submit`. The author account later created draft PR #20, and the reviewer account submitted a `COMMENT` review at its exact head, through direct broker client calls. The merge account is intentionally signed out and `mergeEnabled` is `false`. No public issue, PR, review, or merge was created as a disposable test fixture. The inherited Agy tool audit and current unattended-use gate are recorded in [Soko agent team](AGENT_TEAM.md#agy-runtime-tool-audit-2026-12-14).

The broker runs as an enabled user systemd service named `soko-github-broker.service`. Its local unit file is outside the repository under the owner's systemd user configuration. The service passed a restart check and recreated the four `0660` group-owned sockets. Check it with `systemctl --user is-active soko-github-broker.service`. The private operations record holds setup and denial-test evidence without storing keys or tokens in the repository.

| Socket role | App | Allowed operation |
| --- | --- | --- |
| `issue-writer` | Work | `issue.create` |
| `pr-author` | Work | `pr.create` (draft PR from an existing Soko topic branch) |
| `pr-reviewer` | Review | `review.submit` (`COMMENT` or `REQUEST_CHANGES` at the exact head) |
| `merge-operator` | Merge | `pr.merge` only when explicitly enabled and an owner approval file and live gates pass |

Every socket also accepts `broker.capabilities`, which returns its role and currently enabled operations without contacting GitHub. A role name in the request body never changes the socket's role. Tokens are minted for `soko` and the permission subset needed for each call. The broker returns only GitHub resource IDs/URLs, never a token. It does not expose arbitrary HTTP, Git push, workflow, release, or admin operations. The PR author cannot push a branch through this first version; the owner must push a topic branch before the PR author creates a draft PR.

## Required isolation

Run the broker as the owner's non-root account. Create four **different OS users and groups** for the mutating roles. Give each role account membership in only its matching group, a separate home and worktree, and no access to the owner's home, SSH agent, `gh` credentials, signing files, or App keys. Run `agy` under those accounts; running all `agy` roles as the owner would bypass the socket boundary. The broker owner belongs to all four groups so it can assign each socket its role group.

On a Linux host with `sudo`, a system administrator can create the groups and accounts (adapt names to existing local accounts):

```bash
sudo groupadd soko-issue
sudo groupadd soko-author
sudo groupadd soko-review
sudo groupadd soko-merge
sudo useradd -m -s /bin/bash -g soko-issue soko-issue
sudo useradd -m -s /bin/bash -g soko-author soko-author
sudo useradd -m -s /bin/bash -g soko-review soko-review
sudo useradd -m -s /bin/bash -g soko-merge soko-merge
sudo usermod -aG soko-issue,soko-author,soko-review,soko-merge saurabh
```

Start a new login session for `saurabh` after the group change. Check that `id -G` includes all four group IDs. Record their numeric IDs with `getent group soko-issue soko-author soko-review soko-merge`. The role accounts must not share these groups or the owner's primary group.

Create the socket directory outside the repository. Its mode must be `0711` so roles can reach their own group-owned socket but cannot list the directory:

```bash
mkdir -p /tmp/soko-github-broker-1000
chmod 711 /tmp/soko-github-broker-1000
```

The directory must be owned by the broker account. The `1000` suffix is the owner's UID on this host; use a different path if it changes. A permanent deployment may use a systemd-managed runtime directory with the same ownership and mode.

Add this `broker` object to the existing private `~/.config/soko/github-apps/config.json` (keep file mode `0600`; replace the group IDs with the numeric results from `getent`):

```json
"broker": {
  "socketDir": "/tmp/soko-github-broker-1000",
  "roleGids": {
    "issue-writer": 1111,
    "pr-author": 1112,
    "pr-reviewer": 1113,
    "merge-operator": 1114
  },
  "mergeEnabled": false
}
```

Start the broker in a trusted owner session:

```bash
SOKO_GITHUB_APPS_CONFIG="$HOME/.config/soko/github-apps/config.json" npm run broker:github-apps
```

Do not launch `agy` under the owner account once using the scoped roles. Give each role only its matching socket path. Test with `broker.capabilities` from each account; for example:

```bash
sudo -u soko-issue curl --silent --show-error --unix-socket /tmp/soko-github-broker-1000/issue-writer.sock -H 'Content-Type: application/json' -d '{"operation":"broker.capabilities","data":{}}' http://localhost/v1/execute
```

That request should return `issue-writer` and `issue.create`. The same command aimed at `merge-operator.sock` must fail with a Unix socket permission error. A request for `pr.merge` sent to `issue-writer.sock` must return `operation denied for role`. These checks make no GitHub mutation. Repeat the own-socket success and other-socket denial for every role. If another role's socket is reachable, stop the rollout and fix the OS group boundary.

For an owner-authorized role request, prepare the exact JSON outside the role account. Stage it in the owner-controlled `0711` socket directory with group ownership matching the role and file mode `0640`, so that role can read it without access to the owner's home or another role's request. For example, the owner can run `install -m 0640 -g soko-issue REQUEST.json /tmp/soko-github-broker-1000/issue-request.json`, then run `SOKO_GITHUB_BROKER_SOCKET=/tmp/soko-github-broker-1000/issue-writer.sock node scripts/github-apps/client.cjs /tmp/soko-github-broker-1000/issue-request.json` directly under `soko-issue`. Remove the staged request after use. The client has no App key or token and cannot choose a different role through the request body. Do not let model-backed `agy` invoke this client while the [runtime tool-control gate](AGENT_TEAM.md#agy-runtime-tool-audit-2026-12-14) is open, including in interactive sessions. Socket denial checks must pass before any role request.

## Owner submission helper

The owner can use `npm run github:submit -- REQUEST.json` instead of manually staging and deleting the file. First review the proposed JSON yourself; the helper then prints the complete request and requires you to type `submit issue.create`, `submit pr.create`, or `submit review.submit` in an interactive terminal. It checks the owner-owned broker directory and matching socket, stages a random `0640` request readable by the owner and matching role group, invokes the direct broker client with `sudo -u` under that account, and removes the staged request afterward, including on client failure or an interrupt while the child is running. It prints the broker's JSON response, including the Soko GitHub URL. Request files are limited to 65536 bytes; GitHub body text remains limited to 30000 characters by the broker. Run `sudo -v` first if your sudo ticket has expired. `npm run github:submit -- --dry-run REQUEST.json` only validates and previews; it does not access the broker. The helper does not support merge or change the model-backed mutation gate. If a submitted request is interrupted or times out, check GitHub for the resource before retrying; the request may already have completed.

Examples of the exact JSON input:

```json
{"operation":"issue.create","data":{"title":"Tray icon disappears after restart","body":"Observed: ...\nExpected: ...\nAcceptance: ..."}}
```

```json
{"operation":"pr.create","data":{"title":"Fix tray icon restart","body":"Summary: ...\nTests: ...\nVisual check: pending","head":"fix/tray-icon-restart"}}
```

```json
{"operation":"review.submit","data":{"number":28,"sha":"0123456789abcdef0123456789abcdef01234567","body":"Findings: ...","event":"COMMENT"}}
```

For a review, independently check the live PR head before confirming. The broker checks it again immediately before posting and rejects a changed head. For a draft PR, push the named topic branch and check its CI first. For an issue, check for duplicates before submission. Keep the request outside any untrusted fork checkout; treat model drafts as proposed text to inspect. The helper itself has no GitHub App key, does not push a branch, update a PR, approve a review, or merge.

## Merge gate

The merge socket exists but lists no operations while `mergeEnabled` is `false`. Enabling it requires a separate private directory with mode `0700`, configured as `approvalDir`, and a per-PR file named `pr-N.json` with mode `0600` owned by the broker account. The owner creates that file only after recording exact-head review, test, and visual results. Example:

```json
{
  "number": 19,
  "sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "review": "passed",
  "tests": "passed",
  "visual": "passed",
  "expiresAt": "2026-12-13T18:00:00Z"
}
```

The approval expires within 24 hours. At merge time, the broker checks the owner file, the live PR head and base, GitHub's mergeable state, and all three required check runs at that SHA. It sends the exact SHA to GitHub's merge endpoint, which rejects a changed head. A changed head needs a fresh approval file and fresh evidence. No release action is implemented.

This broker does not claim a human reviewer automatically exists: the owner is currently the sole human tester. The owner must decide whether `visual` is `passed` or `not-required` for each change. The Review App can report findings but cannot submit an `APPROVE` review through this broker.

GitHub API references: [installation token scope](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app), [PR merge SHA guard](https://docs.github.com/en/rest/pulls/pulls), [check runs](https://docs.github.com/en/rest/checks/runs), [reviews](https://docs.github.com/en/rest/pulls/reviews).
