'use strict';

const assert = require('node:assert/strict');
const { Readable, Writable } = require('node:stream');
const { test } = require('node:test');
const { validateArguments, toolList, handleMessage, serve } = require('../scripts/github-apps/role-mcp.cjs');
const { settingsFor, validateMcpConfig } = require('../scripts/github-apps/run-role.cjs');
const { configFor } = require('../scripts/github-apps/setup-role-mcp.cjs');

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
});

test('MCP handshake and tool call send only the fixed broker operation', async () => {
  const sent = [];
  const context = { role: 'pr-reviewer', socketPath: '/tmp/pr-reviewer.sock', send: async (socket, payload) => { sent.push({ socket, request: JSON.parse(payload) }); return { id: 42, url: 'https://example.test/review/42' }; } };
  const init = await handleMessage({ jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, context);
  assert.equal(init.result.protocolVersion, '2025-06-18');
  assert.deepEqual((await handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, context)).result.tools.map(tool => tool.name), ['capabilities', 'submit_review']);
  const call = await handleMessage({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'submit_review', arguments: { number: 21, sha, body: 'Review', event: 'COMMENT' } } }, context);
  assert.deepEqual(sent, [{ socket: '/tmp/pr-reviewer.sock', request: { operation: 'review.submit', data: { number: 21, sha, body: 'Review', event: 'COMMENT' } } }]);
  assert.deepEqual(call.result.structuredContent, { id: 42, url: 'https://example.test/review/42' });
  const denied = await handleMessage({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'create_issue', arguments: { title: 'X', body: 'Y' } } }, context);
  assert.equal(denied.error.code, -32602);
  assert.equal(sent.length, 1);
});

test('MCP stdio parser responds to newline-delimited requests and rejects malformed JSON', async () => {
  let output = '';
  const writable = new Writable({ write(chunk, _encoding, callback) { output += chunk.toString(); callback(); } });
  await serve({ role: 'issue-writer', socketPath: '/tmp/issue-writer.sock', send: async () => ({ role: 'issue-writer', operations: ['issue.create'] }) }, Readable.from(['{"jsonrpc":"2.0","id":1,"method":"tools/list"}\n', 'not-json\n']), writable);
  const lines = output.trim().split('\n').map(JSON.parse);
  assert.equal(lines[0].result.tools[1].name, 'create_issue');
  assert.equal(lines[1].error.code, -32700);
});

test('role launcher allows only its MCP tools and denies shell and file mutation', () => {
  const settings = settingsFor('issue-writer', '/home/soko-issue', false);
  assert.deepEqual(settings.permissions.allow, ['mcp(soko-github/capabilities)']);
  assert.ok(settings.permissions.deny.includes('mcp(soko-github/create_issue)'));
  assert.ok(settings.permissions.deny.includes('command(*)'));
  assert.ok(settings.permissions.deny.includes('write_file(*)'));
  assert.ok(settings.permissions.deny.includes('read_file(/home/soko-issue/.gemini)'));
  const execute = settingsFor('issue-writer', '/home/soko-issue', true);
  assert.ok(execute.permissions.allow.includes('mcp(soko-github/create_issue)'));
  assert.ok(!execute.permissions.deny.includes('mcp(soko-github/create_issue)'));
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
});
