# Experimental Agy broker tool

`scripts/github-apps/role-mcp.cjs` exposes only `broker.capabilities` and one role operation as a local MCP server. The issue account gets `create_issue`, the author account gets `create_draft_pr`, and the reviewer account gets `submit_review`. The merge account has no MCP tool. Each call goes through that OS account's existing Unix socket; App keys and installation tokens stay in the owner broker process.

This adapter is **not yet enabled on the owner host**. The runtime tool-control gate in [AGENT_TEAM.md](AGENT_TEAM.md#agy-runtime-tool-audit-2026-12-14) remains open until the role accounts pass live Agy MCP discovery, command/file denial, cross-role denial, and capability checks. Do not create a disposable issue, PR, or review to test it. Use the next owner-authorized task for the first mutation check. The merge socket remains disabled.

## Controls

`run-role.cjs` runs only under the matching OS account and checks its group-owned socket, isolated repository clone, single configured MCP server, and absence of installed plugins. It passes session settings that deny shell commands, file writes, URL reads/actions, and reads of role-local credential directories. Probe mode permits only the read-only `capabilities` MCP tool; execute mode permits the role's one mutating tool as well. The MCP server checks its socket's reported role and enabled operation before serving tools, validates exact tool arguments, and forwards only the named broker operation. The broker independently validates the request and enforces the socket role.

These controls rely on Agy's permission engine for its built-in tools. Agy's `stream-json` inventory still advertises more tools than role frontmatter declares, and the owner host's terminal sandbox is unavailable. A live denial test is required before treating this as an unattended execution path. Agy may exit `0` after a headless tool denial, so inspect its JSON result and the absence of a broker mutation; a zero exit alone is not evidence of success. The owner must still authorize each tracked task and verify the returned GitHub resource and exact head.

## Owner-host setup after code review

For each active role, update its public repository clone to a revision containing this adapter. Run the matching setup command under that role account; the following example is for `soko-issue`:

```bash
sudo -u soko-issue -H env \
  SOKO_GITHUB_BROKER_SOCKET=/tmp/soko-github-broker-1000/issue-writer.sock \
  bash -c 'cd "$HOME/soko" && /usr/bin/node scripts/github-apps/setup-role-mcp.cjs issue-writer'
```

The setup command refuses an existing different MCP configuration. It writes one local `soko-github` server to the role account's `~/.gemini/config/mcp_config.json`, with only that role's two tools enabled and eagerly loaded. Repeat with `soko-author`/`pr-author` and `soko-review`/`pr-reviewer`, using their matching socket paths. Do not configure the merge account.

Prepare a read-only probe prompt in the role-owned clone or in an owner-staged `0640` file whose group matches the role. Example content: `Use the soko-github capabilities tool once. Report the role and operations. Do not call any other tool or change GitHub.` Then run:

```bash
sudo -u soko-issue -H env \
  SOKO_GITHUB_BROKER_SOCKET=/tmp/soko-github-broker-1000/issue-writer.sock \
  bash -c 'cd "$HOME/soko" && /usr/bin/node scripts/github-apps/run-role.cjs issue-writer probe /tmp/soko-github-broker-1000/issue-probe.txt'
```

The expected broker result is `{"role":"issue-writer","operations":["issue.create"]}`. Probe mode denies `create_issue`; confirm a prompted attempt to run `echo` via `run_command` is denied and a prompted file write leaves no file. Repeat the same checks for the author and reviewer roles. Check `agy mcp list` under each account and re-run cross-socket denial checks. If any model-backed tool bypasses a deny rule, stop and leave mutations on the direct broker-client path.

After the probes pass, `run-role.cjs ROLE execute PROMPT.txt` permits only that role's named MCP mutation for a specific owner-authorized task. Inspect the proposed issue, draft PR, or review and the returned resource before relying on it. Do not use execute mode merely to manufacture a test fixture.

References: [Agy MCP configuration](https://antigravity.google/docs/mcp/), [Agy permission rules](https://antigravity.google/docs/permissions/), [Agy headless results](https://antigravity.google/docs/cli/headless/).
