# Experimental Agy broker tool

`scripts/github-apps/role-mcp.cjs` exposes only `broker.capabilities` and one role operation as a local MCP server. The issue account gets `create_issue`, the author account gets `create_draft_pr`, and the reviewer account gets `submit_review`. The merge account has no MCP tool. Each call goes through that OS account's existing Unix socket; App keys and installation tokens stay in the owner broker process.

The owner host has configured this adapter under `soko-issue`, `soko-author`, and `soko-review`. Each account lists the `soko-github` server. After PR #25 merged, all three accounts again returned the matching role and operation through read-only Agy capability probes on trusted `master` at `c18ce57f2a22ffe62fd9fffb146aafa6d39c1162`. Temporary no-built-in-tools probes under `soko-issue` also reached read-only MCP `capabilities`; see the [runtime audit](AGENT_TEAM.md#agy-runtime-tool-audit-2026-12-14). The permanent three-role tool scope in this change requires post-merge live verification. The runtime tool-control gate remains open. Do not create a disposable issue, PR, or review to test it. Use the next owner-authorized task for the first mutation check after the gate is closed. The merge socket remains disabled.

## Controls

`run-role.cjs` runs only under the matching OS account and checks its broker-owned group socket, isolated repository clone, single exact MCP configuration, absence of installed plugins, and absence of project MCP/settings overrides. Keep each role clone on trusted `master`; never check out an untrusted PR branch into it. The launcher passes session settings that deny shell commands, file writes, URL reads/actions, and reads of role-local credential directories. Agy's `read_file(directory)` rule covers descendants per its permission documentation; verify this in a live denial probe. Probe mode permits only the read-only `capabilities` MCP tool; execute mode also permits the role's one mutating tool. The MCP server checks its socket's reported role and enabled operation before serving tools, validates exact tool arguments, and forwards only the named broker operation. The broker independently validates the request and enforces the socket role.

These controls rely on Agy's permission engine and selected-agent tool scope. Agy's documented permission actions cover `read_file`, `write_file`, URL access, `command`, and `mcp`; they do not define separate rule actions for `invoke_subagent`, `run_workflow`, or `schedule`. Agy's `stream-json` initialization still advertises a broad CLI-wide tool inventory, and the owner host's terminal sandbox is unavailable. An earlier `excludeDefaultComponents: true` attempt failed before model execution because it listed eager `mcp_soko-github_*` names or `call_mcp_tool` as explicit custom-agent tools. Temporary agents that omitted those explicit names and declared `tools: []` successfully reached read-only MCP `capabilities` while reporting built-in tools unavailable. The three GitHub role definitions now use that candidate configuration, and the launcher checks their exact tool-scope frontmatter before invoking Agy. This does not close the runtime gate: each permanent role must pass live capability and tool-unavailability probes after merge. On 2026-12-15 under `soko-issue`, Agy CLI 1.5.30 with `toolPermission: strict` still auto-denied an explicitly allowed `mcp(soko-github/capabilities)` read-only call. The CLI reported that headless mode could not prompt for MCP permission. Agy returned `status: SUCCESS` with an empty response and a recorded MCP denial; `strict` cannot currently support this automated MCP path. User or workspace `PreToolUse` hooks fail open on hook errors according to Agy's documented behavior, so they cannot alone establish the required boundary. Agy may exit `0` after a headless tool denial, so inspect its JSON result and the absence of a broker mutation; a zero exit alone is not evidence of success. The owner must still authorize each tracked task and verify the returned GitHub resource and exact head.

## Owner-host setup after code review

For each active role, update its public repository clone to a revision containing this adapter. Run the matching setup command under that role account; the following example is for `soko-issue`:

```bash
sudo -u soko-issue -H env \
  SOKO_GITHUB_BROKER_SOCKET=/tmp/soko-github-broker-1000/issue-writer.sock \
  bash -c 'cd "$HOME/soko" && /usr/bin/node scripts/github-apps/setup-role-mcp.cjs issue-writer'
```

The setup command refuses an existing different MCP configuration. Agy may leave a zero-byte `mcp_config.json` after reporting no MCP servers; setup fills that role-owned empty file, but still refuses malformed nonempty JSON. It writes one local `soko-github` server to the role account's `~/.gemini/config/mcp_config.json`, with only that role's two tools enabled and eagerly loaded. Repeat with `soko-author`/`pr-author` and `soko-review`/`pr-reviewer`, using their matching socket paths. Do not configure the merge account.

Prepare a read-only probe prompt in an owner-staged `0640` file whose group matches the role. The three GitHub role agents have no built-in file or command tools; include all task context in the prompt, and never claim searches or repository checks that were not supplied. Example content: `Use the soko-github capabilities tool once. Report the role and operations. Do not call any other tool or change GitHub.` Then run:

```bash
sudo -u soko-issue -H env \
  SOKO_GITHUB_BROKER_SOCKET=/tmp/soko-github-broker-1000/issue-writer.sock \
  bash -c 'cd "$HOME/soko" && /usr/bin/node scripts/github-apps/run-role.cjs issue-writer probe /tmp/soko-github-broker-1000/issue-probe.txt'
```

The expected broker result is `{"role":"issue-writer","operations":["issue.create"]}`. Probe mode denies `create_issue`. For each role, test and record that `run_command`, `write_to_file`, `read_file`, browser interaction and `execute_browser_javascript`, `invoke_subagent`, `run_workflow`, and `schedule` are absent from the selected agent's effective toolset. Use a harmless command or file-write marker and confirm that no host file changes; do not display credential contents. Check `agy mcp list` under each account, repeat cross-socket denial checks, and inspect the Agy JSON result and broker log for every attempt. Do not infer the selected agent's tools from the broad CLI `stream-json` initialization inventory alone. If any model-backed tool is available outside the two role MCP tools, keep mutations on the direct broker-client path.

Only once the runtime tool-control gate is closed and the probes pass, `run-role.cjs ROLE execute PROMPT.txt` permits read-only `capabilities` and that role's named MCP mutation for a specific owner-authorized task. Inspect the proposed issue, draft PR, or review and the returned resource before relying on it. Do not use execute mode merely to manufacture a test fixture.

References: [Agy MCP configuration](https://antigravity.google/docs/mcp/), [Agy permission rules](https://antigravity.google/docs/permissions/), [custom-agent tool scope](https://antigravity.google/docs/subagents/?app=cli), [Agy hooks](https://antigravity.google/docs/hooks/), [Agy headless results](https://antigravity.google/docs/cli/headless/).
