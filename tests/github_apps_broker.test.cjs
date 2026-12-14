'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const http = require('node:http');
const { test } = require('node:test');
const { execute, githubFor, checkRuns, REQUIRED_CHECKS } = require('../scripts/github-apps/broker.cjs');
const { send } = require('../scripts/github-apps/client.cjs');

const sha = 'a'.repeat(40);
const repo = 'Saurabh-singhx/soko';
const cleanPr = { number: 19, state: 'open', base: { ref: 'master', repo: { full_name: repo } }, head: { sha }, mergeable: true, mergeable_state: 'clean' };

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soko-broker-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const approval = path.join(dir, 'pr-19.json');
  fs.writeFileSync(approval, JSON.stringify({ number: 19, sha, review: 'passed', tests: 'passed', visual: 'passed', expiresAt: new Date(Date.now() + 600000).toISOString() }), { mode: 0o600 });
  const calls = [];
  const github = async (app, permissions, method, route, body) => {
    calls.push({ app, permissions, method, route, body });
    if (route.endsWith('/check-runs?per_page=100')) return { total_count: 3, check_runs: REQUIRED_CHECKS.map(name => ({ name, status: 'completed', conclusion: 'success' })) };
    if (route.endsWith('/merge')) return { merged: true, sha: 'b'.repeat(40) };
    if (method === 'GET') return cleanPr;
    return { number: 19, id: 42, html_url: 'https://github.com/Saurabh-singhx/soko/pull/19' };
  };
  return { dir, calls, github, approval };
}

test('each role can call only its named operation', async t => {
  const { dir, calls, github } = fixture(t);
  const context = { github, repoRoot: path.resolve(__dirname, '..'), approvalDir: dir, mergeEnabled: false };
  assert.deepEqual(await execute('issue-writer', { operation: 'broker.capabilities', data: {} }, context), { role: 'issue-writer', operations: ['issue.create'] });
  assert.deepEqual(await execute('merge-operator', { operation: 'broker.capabilities', data: {} }, context), { role: 'merge-operator', operations: [] });
  const denied = [
    ['issue-writer', 'pr.merge'], ['issue-writer', 'pr.create'],
    ['pr-author', 'pr.merge'], ['pr-author', 'review.submit'],
    ['pr-reviewer', 'pr.create'], ['pr-reviewer', 'pr.merge'],
    ['merge-operator', 'issue.create'], ['merge-operator', 'pr.create'],
  ];
  for (const [role, operation] of denied) {
    await assert.rejects(execute(role, { operation, data: {} }, context), /operation denied/);
  }
  assert.equal(calls.length, 0);
  await execute('issue-writer', { operation: 'issue.create', data: { title: 'Bug', body: 'Details' } }, context);
  await execute('pr-author', { operation: 'pr.create', data: { title: 'fix: bug', body: 'Details', head: 'fix/bug' } }, context);
  await execute('pr-reviewer', { operation: 'review.submit', data: { number: 19, sha, body: 'Please fix', event: 'REQUEST_CHANGES' } }, context);
  assert.deepEqual(calls.map(call => call.app), ['work', 'work', 'review', 'review']);
  assert.deepEqual(calls[0].permissions, { issues: 'write' });
  assert.deepEqual(calls[1].body, { title: 'fix: bug', body: 'Details', head: 'fix/bug', base: 'master', draft: true });
});

test('review refuses stale head and cannot approve', async t => {
  const { dir, calls, github } = fixture(t);
  const context = { github, repoRoot: path.resolve(__dirname, '..'), approvalDir: dir };
  await assert.rejects(execute('pr-reviewer', { operation: 'review.submit', data: { number: 19, sha, body: 'Looks good', event: 'APPROVE' } }, context), /review event denied/);
  await assert.rejects(execute('pr-reviewer', { operation: 'review.submit', data: { number: 19, sha: 'c'.repeat(40), body: 'Review', event: 'COMMENT' } }, context), /PR head changed/);
  assert.equal(calls.filter(call => call.method === 'POST').length, 0);
});

test('merge needs owner approval, clean exact head, and successful checks', async t => {
  const { dir, calls, github, approval } = fixture(t);
  const request = { operation: 'pr.merge', data: { number: 19, sha } };
  const context = { github, repoRoot: path.resolve(__dirname, '..'), approvalDir: dir, mergeEnabled: false };
  await assert.rejects(execute('merge-operator', request, context), /disabled/);
  assert.equal(calls.length, 0);
  context.mergeEnabled = true;
  fs.chmodSync(approval, 0o644);
  await assert.rejects(execute('merge-operator', request, context), /0600/);
  fs.chmodSync(approval, 0o600);
  const result = await execute('merge-operator', request, context);
  assert.deepEqual(result, { merged: true, sha: 'b'.repeat(40) });
  assert.equal(calls.at(-1).method, 'PUT');
  assert.deepEqual(calls.at(-1).body, { sha, merge_method: 'squash' });
  fs.writeFileSync(approval, JSON.stringify({ number: 19, sha, review: 'passed', tests: 'passed', visual: 'passed', expiresAt: new Date(Date.now() - 60000).toISOString() }));
  await assert.rejects(execute('merge-operator', request, context), /expired/);
});

test('check evidence fails closed on missing, failed, or incomplete runs', () => {
  assert.throws(() => checkRuns({ total_count: 0, check_runs: [] }), /required check/);
  assert.throws(() => checkRuns({ total_count: 101, check_runs: [] }), /complete check evidence/);
  assert.throws(() => checkRuns({ total_count: 3, check_runs: REQUIRED_CHECKS.map(name => ({ name, status: 'completed', conclusion: name === 'Workflow lint' ? 'failure' : 'success' })) }), /Workflow lint/);
});

test('GitHub transport requests only the operation permission and never returns its token', async t => {
  const { dir } = fixture(t);
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const keyPath = path.join(dir, 'work.pem');
  fs.writeFileSync(keyPath, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith('/installation')) return { ok: true, json: async () => ({ app_id: 6198730, id: 123 }) };
    if (url.endsWith('/access_tokens')) return { ok: true, json: async () => ({ token: 'secret-token' }) };
    return { ok: true, json: async () => ({ number: 19, html_url: 'https://github.com/Saurabh-singhx/soko/issues/19' }) };
  };
  const result = await githubFor({ apps: { work: { appId: 6198730, keyPath } } }, fetchImpl, path.resolve(__dirname, '..'), 'work', { issues: 'write' }, 'POST', '/repos/Saurabh-singhx/soko/issues', { title: 'Bug', body: 'Details' });
  assert.equal(calls.length, 3);
  assert.deepEqual(JSON.parse(calls[1].init.body), { repositories: ['soko'], permissions: { issues: 'write' } });
  assert.equal(calls[2].init.headers.Authorization, 'Bearer secret-token');
  assert.ok(!JSON.stringify(result).includes('secret-token'));
});

test('client exchanges JSON over a Unix socket and reports denial', async t => {
  const { dir } = fixture(t);
  const socket = path.join(dir, 'role.sock');
  const server = http.createServer((request, response) => {
    response.writeHead(request.url === '/v1/execute' ? 400 : 404, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ error: 'operation denied for role' }));
  });
  await new Promise(resolve => server.listen(socket, resolve));
  t.after(() => server.close());
  await assert.rejects(send(socket, JSON.stringify({ operation: 'pr.merge', data: {} })), /operation denied for role/);
});
