'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { Readable, Writable } = require('node:stream');
const { test } = require('node:test');
const { validateArguments, toolList, handleMessage, serve } = require('../scripts/github-apps/role-mcp.cjs');
const { validateRunMode, settingsFor, validateMcpConfig, validateLocalConfigPaths, validateAgentScope } = require('../scripts/github-apps/run-role.cjs');
const { configFor, ensureRoleConfig } = require('../scripts/github-apps/setup-role-mcp.cjs');

const sha = 'a'.repeat(40);

test('MCP exposes only capabilities and the matching role operation', () => {
  assert.deepEqual(toolList('issue-writer').map(tool => tool.name), ['capabilities', 'create_issue']);
  assert.deepEqual(toolList('pr-author').map(tool => tool.name), ['capabilities', 'create_draft_pr']);
  assert.deepEqual(toolList('pr-reviewer').map(tool => tool.name), ['capabilities', 'submit_review']);
  assert.throws(() => toolList('merge-operator'), /unsupported role/);
  assert.deepEqual(validateArguments('issue-writer', 'create_issue', { title: 'Bug', body: 'Details' }), { operation: 'issue.create', data: { title: 'Bug', body: 'Details' } });
  assert.throws(() => validateArguments('issue-writer', 'create_draft_pr', { title: 'X', body: 'Y', head: 'fix/x' }), /tool denied/);
  assert.throws(() => validateArguments('issue-writer', 'create_issue', { title: 'X', body: 'Y', role: 'pr-author' }), /exactly/);
  assert.throws(() => validateArguments('pr-author', 'create_draft_pr', { title: 'X', body: 'Y', head: 'main' }), /invalid PR branch/);
  assert.throws(() => validateArguments('pr-reviewer', 'submit_review', { number: 1, sha, body: 'Okay', event: 'APPROVE' }), /event denied/);
  assert.deepEqual(validateArguments('pr-author', 'create_draft_pr', { title: ' Fix ', body: 'Details', head: 'fix/valid' }).operation, 'pr.create');
  assert.throws(() => validateArguments('issue-writer', 'capabilities', { extra: true }), /no arguments/);
  for (const number of [0, 1.5]) assert.throws(() => validateArguments('pr-reviewer', 'submit_review', { number, sha, body: 'Okay', event: 'COMMENT' }), /invalid number/);
  assert.throws(() => validateArguments('pr-reviewer', 'submit_review', { number: 1, sha: 'bad', body: 'Okay', event: 'COMMENT' }), /invalid head SHA/);
  assert.throws(() => validateArguments('issue-writer', 'create_issue', { title: '   ', body: 'Details' }), /invalid title/);
});

test('MCP handshake permits capabilities and blocks model-backed mutations before the broker', async () => {
  const sent = [];
  const context = { role: 'pr-reviewer', socketPath: '/tmp/pr-reviewer.sock', send: async (socket, payload) => { sent.push({ socket, request: JSON.parse(payload) }); return { role: 'pr-reviewer', operations: ['review.submit'] }; } };
  const init = await handleMessage({ jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, context);
  assert.equal(init.result.protocolVersion, '2025-06-18');
  assert.equal((await handleMessage({ jsonrpc: '2.0', id: 4, method: 'initialize', params: { protocolVersion: '2025-03-26' } }, context)).result.protocolVersion, '2025-03-26');
  assert.deepEqual((await handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, context)).result.tools.map(tool => tool.name), ['capabilities', 'submit_review']);
  const capabilities = await handleMessage({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'capabilities', arguments: {} } }, context);
  assert.deepEqual(sent, [{ socket: '/tmp/pr-reviewer.sock', request: { operation: 'broker.capabilities', data: {} } }]);
  assert.deepEqual(JSON.parse(capabilities.result.content[0].text), { role: 'pr-reviewer', operations: ['review.submit'] });
  const denied = await handleMessage({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'create_issue', arguments: { title: 'X', body: 'Y' } } }, context);
  assert.equal(denied.error.code, -32602);
  assert.equal(sent.length, 1);
  assert.equal(await handleMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }, context), undefined);
  const failed = await handleMessage({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'capabilities' } }, { ...context, send: async () => { throw new Error('denied'); } });
  assert.equal(failed.result.isError, true);
});

test('MCP gate rejects every role mutation without contacting the broker', async () => {
  for (const [role, tool, args] of [
    ['issue-writer', 'create_issue', { title: 'Issue', body: 'Details' }],
    ['pr-author', 'create_draft_pr', { title: 'Draft', body: 'Details', head: 'security/test' }],
    ['pr-reviewer', 'submit_review', { number: 28, sha, body: 'Review', event: 'COMMENT' }],
  ]) {
    let brokerCalls = 0;
    const result = await handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: args } }, {
      role, socketPath: `/tmp/${role}.sock`, send: async () => { brokerCalls++; throw new Error('unexpected broker call'); },
    });
    assert.equal(result.error.code, -32602, role);
    assert.match(result.error.message, /mutations are disabled/, role);
    assert.equal(brokerCalls, 0, role);
  }
});

test('MCP stdio parser responds to newline-delimited requests and rejects malformed JSON', async () => {
  let output = '';
  const writable = new Writable({ write(chunk, _encoding, callback) { output += chunk.toString(); callback(); } });
  await serve({ role: 'issue-writer', socketPath: '/tmp/issue-writer.sock', send: async () => ({ role: 'issue-writer', operations: ['issue.create'] }) }, Readable.from(['{"jsonrpc":"2.0","id":1,"method":"tools/list"}\n', 'not-json\n']), writable);
  const lines = output.trim().split('\n').map(JSON.parse);
  assert.equal(lines[0].result.tools[1].name, 'create_issue');
  assert.equal(lines[1].error.code, -32700);
});

test('MCP stdio parser rejects oversized requests', async () => {
  let output = '';
  const writable = new Writable({ write(chunk, _encoding, callback) { output += chunk.toString(); callback(); } });
  await serve({ role: 'issue-writer', socketPath: '/tmp/issue-writer.sock', send: async () => { throw new Error('unexpected broker call'); } }, Readable.from([`${'x'.repeat(65537)}\n`]), writable);
  assert.equal(JSON.parse(output).error.code, -32600);
});

test('role launcher allows only its MCP tools and denies shell and file mutation', () => {
  const settings = settingsFor('issue-writer', '/home/soko-issue', false);
  assert.deepEqual(settings.permissions.allow, ['mcp(soko-github/capabilities)']);
  assert.ok(settings.permissions.deny.includes('mcp(soko-github/create_issue)'));
  assert.ok(settings.permissions.deny.includes('command(*)'));
  assert.ok(settings.permissions.deny.includes('write_file(*)'));
  assert.ok(settings.permissions.deny.includes('read_file(/home/soko-issue/.gemini)'));
  assert.throws(() => settingsFor('issue-writer', '/home/soko-issue', true), /mutations are disabled/);
});

test('role launcher accepts probes and rejects execute mode', () => {
  assert.doesNotThrow(() => validateRunMode('probe'));
  assert.throws(() => validateRunMode('execute'), /model-backed broker mutations are disabled/);
  assert.throws(() => validateRunMode('other'), /unsupported role or mode/);
});

test('role launcher CLI rejects execute before reading a prompt or contacting the broker', () => {
  const script = path.join(__dirname, '../scripts/github-apps/run-role.cjs');
  const result = spawnSync(process.execPath, [script, 'issue-writer', 'execute', '/tmp/nonexistent-soko-prompt'], { encoding: 'utf8' });
  assert.ifError(result.error);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /model-backed broker mutations are disabled/);
  assert.equal(result.stdout, '');
});

test('role launcher refuses extra or mismatched MCP servers', () => {
  const repo = '/home/soko-issue/soko';
  const socket = '/tmp/soko-github-broker-1000/issue-writer.sock';
  const config = configFor('issue-writer', repo, socket);
  const entry = config.mcpServers['soko-github'];
  assert.doesNotThrow(() => validateMcpConfig(config, 'issue-writer', socket, repo));
  assert.throws(() => validateMcpConfig({ mcpServers: { 'soko-github': entry, other: {} } }, 'issue-writer', socket, repo), /only/);
  assert.throws(() => validateMcpConfig({ mcpServers: { 'soko-github': { ...entry, args: [`${repo}/scripts/github-apps/role-mcp.cjs`, 'pr-author'] } } }, 'issue-writer', socket, repo), /does not match/);
  assert.throws(() => validateMcpConfig({ mcpServers: { 'soko-github': { ...entry, enabledTools: ['create_issue'] } } }, 'issue-writer', socket, repo), /only eager/);
  assert.throws(() => validateMcpConfig({ mcpServers: { 'soko-github': { ...entry, enabledTools: ['capabilities,create_issue'] } } }, 'issue-writer', socket, repo), /only eager/);
  assert.throws(() => validateMcpConfig({ ...config, extra: true }, 'issue-writer', socket, repo), /top-level/);
  assert.throws(() => validateMcpConfig([], 'issue-writer', socket, repo), /top-level/);
  assert.throws(() => validateMcpConfig({ mcpServers: { 'soko-github': { ...entry, tools: { ...entry.tools, other: { eager: true } } } } }, 'issue-writer', socket, repo), /unexpected tool options/);
  assert.throws(() => validateMcpConfig({ mcpServers: { 'soko-github': { ...entry, tools: { ...entry.tools, capabilities: { eager: true, extra: true } } } } }, 'issue-writer', socket, repo), /unexpected tool options/);
  assert.throws(() => validateMcpConfig({ mcpServers: { 'soko-github': { ...entry, disabled: true } } }, 'issue-writer', socket, repo), /does not match/);
  assert.throws(() => validateMcpConfig({ mcpServers: { 'soko-github': { ...entry, env: { ...entry.env, OTHER: 'x' } } } }, 'issue-writer', socket, repo), /unexpected environment/);
});

test('role setup creates private config and refuses existing overrides or symlinks', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'soko-role-mcp-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const repo = path.join(home, 'soko');
  fs.mkdirSync(repo);
  const socket = '/tmp/soko-github-broker-1000/issue-writer.sock';
  const configPath = path.join(home, '.gemini/config/mcp_config.json');
  assert.equal(ensureRoleConfig(configPath, 'issue-writer', repo, socket), 'created');
  assert.equal(fs.statSync(configPath).mode & 0o777, 0o600);
  assert.equal(fs.statSync(path.dirname(configPath)).mode & 0o777, 0o700);
  assert.equal(ensureRoleConfig(configPath, 'issue-writer', repo, socket), 'existing');
  fs.writeFileSync(configPath, '');
  fs.chmodSync(configPath, 0o644);
  fs.chmodSync(path.dirname(configPath), 0o755);
  assert.equal(ensureRoleConfig(configPath, 'issue-writer', repo, socket), 'created');
  assert.equal(fs.statSync(configPath).mode & 0o777, 0o600);
  assert.equal(fs.statSync(path.dirname(configPath)).mode & 0o777, 0o700);
  assert.doesNotThrow(() => validateMcpConfig(JSON.parse(fs.readFileSync(configPath, 'utf8')), 'issue-writer', socket, repo));
  fs.writeFileSync(configPath, ' ');
  assert.throws(() => ensureRoleConfig(configPath, 'issue-writer', repo, socket), SyntaxError);
  fs.writeFileSync(configPath, '{}');
  assert.throws(() => ensureRoleConfig(configPath, 'issue-writer', repo, socket), /top-level/);
  fs.unlinkSync(configPath);
  fs.mkdirSync(configPath);
  assert.throws(() => ensureRoleConfig(configPath, 'issue-writer', repo, socket), /regular file/);
  fs.rmdirSync(configPath);
  const zeroByteTarget = path.join(home, 'zero-byte-target');
  fs.writeFileSync(zeroByteTarget, '');
  fs.symlinkSync(zeroByteTarget, configPath);
  assert.throws(() => ensureRoleConfig(configPath, 'issue-writer', repo, socket), /symlink/);
  assert.equal(fs.statSync(zeroByteTarget).size, 0);
});

test('role launcher rejects project and user config overrides and symlinked MCP config', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'soko-role-paths-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const repo = path.join(home, 'soko');
  fs.mkdirSync(repo);
  const socket = '/tmp/soko-github-broker-1000/issue-writer.sock';
  const configPath = path.join(home, '.gemini/config/mcp_config.json');
  ensureRoleConfig(configPath, 'issue-writer', repo, socket);
  assert.equal(validateLocalConfigPaths(home, repo), configPath);
  fs.mkdirSync(path.join(repo, '.gemini/config'), { recursive: true });
  const projectConfig = path.join(repo, '.gemini/config/settings.json');
  fs.writeFileSync(projectConfig, '{}');
  assert.throws(() => validateLocalConfigPaths(home, repo), /project configuration/);
  fs.unlinkSync(projectConfig);
  fs.writeFileSync(path.join(repo, '.gemini/config.json'), '{"personal_customization_dir":"person"}');
  assert.throws(() => validateLocalConfigPaths(home, repo), /project configuration/);
  fs.unlinkSync(path.join(repo, '.gemini/config.json'));
  const userConfig = path.join(home, '.gemini/settings.json');
  fs.writeFileSync(userConfig, '{}');
  assert.throws(() => validateLocalConfigPaths(home, repo), /user configuration/);
  fs.unlinkSync(userConfig);
  fs.unlinkSync(configPath);
  fs.symlinkSync(path.join(home, 'missing'), configPath);
  assert.throws(() => validateLocalConfigPaths(home, repo), /symlink/);
});

test('role launcher refuses broadened or shadowed GitHub agent tool scope', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'soko-role-agent-scope-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const repo = path.join(home, 'soko');
  const agentsDir = path.join(repo, '.agents/agents');
  fs.mkdirSync(agentsDir, { recursive: true });
  fs.mkdirSync(path.join(home, '.gemini/config'), { recursive: true });
  for (const role of ['issue-writer', 'pr-author', 'pr-reviewer']) {
    fs.copyFileSync(path.join(__dirname, '..', '.agents/agents', `${role}.md`), path.join(agentsDir, `${role}.md`));
    assert.doesNotThrow(() => validateAgentScope(home, repo, role));
  }
  const issueAgent = path.join(agentsDir, 'issue-writer.md');
  const original = fs.readFileSync(issueAgent, 'utf8');
  fs.writeFileSync(issueAgent, original.replace('tools: []', 'tools:\n  - run_command'));
  assert.throws(() => validateAgentScope(home, repo, 'issue-writer'), /tool scope/);
  fs.writeFileSync(issueAgent, original);
  fs.writeFileSync(issueAgent, original.replace('excludeDefaultComponents: true', 'excludeDefaultComponents: false'));
  assert.throws(() => validateAgentScope(home, repo, 'issue-writer'), /tool scope/);
  fs.writeFileSync(issueAgent, original);
  const globalAgents = path.join(home, '.gemini/config/agents');
  fs.mkdirSync(globalAgents, { recursive: true });
  fs.writeFileSync(path.join(globalAgents, 'issue-writer.md'), original);
  assert.throws(() => validateAgentScope(home, repo, 'issue-writer'), /global agent discovery/);
  fs.unlinkSync(path.join(globalAgents, 'issue-writer.md'));
  const alternateAgent = path.join(agentsDir, 'issue-writer/agent.md');
  fs.mkdirSync(path.dirname(alternateAgent));
  fs.writeFileSync(alternateAgent, original);
  assert.throws(() => validateAgentScope(home, repo, 'issue-writer'), /unexpected project agent/);
  fs.rmSync(path.dirname(alternateAgent), { recursive: true });
  fs.writeFileSync(path.join(agentsDir, 'override.md'), original);
  assert.throws(() => validateAgentScope(home, repo, 'issue-writer'), /name does not match/);
  fs.unlinkSync(path.join(agentsDir, 'override.md'));
  const backend = path.join(agentsDir, 'backend.md');
  fs.writeFileSync(backend, '---\nname: backend\nname: issue-writer\n---\n');
  assert.throws(() => validateAgentScope(home, repo, 'issue-writer'), /name does not match/);
  fs.unlinkSync(backend);
  fs.rmdirSync(globalAgents);
  fs.symlinkSync(path.join(home, 'missing-agents'), globalAgents);
  assert.throws(() => validateAgentScope(home, repo, 'issue-writer'), /global agent discovery/);
  fs.unlinkSync(globalAgents);
  fs.unlinkSync(issueAgent);
  fs.symlinkSync(path.join(agentsDir, 'pr-author.md'), issueAgent);
  assert.throws(() => validateAgentScope(home, repo, 'issue-writer'), /regular file/);
});
