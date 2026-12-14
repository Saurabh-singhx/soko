#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { jwt, assertPrivateFile } = require('./verify.cjs');

const REPO = 'Saurabh-singhx/soko';
const BASE = `/repos/${REPO}`;
const API = 'https://api.github.com';
const ROLES = Object.freeze({
  'issue-writer': { app: 'work', operations: ['issue.create'] },
  'pr-author': { app: 'work', operations: ['pr.create'] },
  'pr-reviewer': { app: 'review', operations: ['review.submit'] },
  'merge-operator': { app: 'merge', operations: ['pr.merge'] },
});
const TOKEN_PERMISSIONS = Object.freeze({
  'issue.create': { issues: 'write' },
  'pr.create': { pull_requests: 'write' },
  'review.submit': { pull_requests: 'write' },
  'pr.merge': { contents: 'write', pull_requests: 'write', checks: 'read' },
});
const REQUIRED_CHECKS = Object.freeze(['Run Test Suites & Build Verification', 'PR metadata', 'Workflow lint']);
const BRANCH = /^(feat|fix|docs|test|ci|chore|refactor|perf|build|security)\/[a-z0-9][a-z0-9._-]*$/;
const SHA = /^[0-9a-f]{40}$/;

function fail(message) { throw new Error(message); }
function text(value, label, max = 10000) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) fail(`invalid ${label}`);
  return value.trim();
}
function number(value, label) {
  if (!Number.isSafeInteger(value) || value < 1) fail(`invalid ${label}`);
  return value;
}
function exactKeys(value, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('invalid request');
  for (const key of Object.keys(value)) if (!allowed.includes(key)) fail(`unknown field: ${key}`);
}
function checkPr(pr, numberValue, sha) {
  if (pr.number !== numberValue || pr.state !== 'open' || pr.base?.ref !== 'master' || pr.base?.repo?.full_name !== REPO) fail('PR is not an open Soko master PR');
  if (pr.head?.sha !== sha) fail('PR head changed');
}
function checkRuns(runs) {
  if (!runs || !Array.isArray(runs.check_runs) || !Number.isSafeInteger(runs.total_count) || runs.total_count > 100 || runs.total_count !== runs.check_runs.length) fail('cannot establish complete check evidence');
  for (const name of REQUIRED_CHECKS) {
    const matching = runs.check_runs.filter(run => run.name === name);
    if (matching.length === 0 || matching.some(run => run.status !== 'completed' || run.conclusion !== 'success')) {
      fail(`required check is not successful: ${name}`);
    }
  }
}
function ownerApproval(filename, numberValue, sha, repoRoot) {
  const resolved = assertPrivateFile(filename, 'merge approval', repoRoot);
  const stat = fs.statSync(resolved);
  if (stat.uid !== process.getuid()) fail('merge approval is not owned by broker user');
  const approval = JSON.parse(fs.readFileSync(resolved, 'utf8'));
  exactKeys(approval, ['number', 'sha', 'review', 'tests', 'visual', 'expiresAt']);
  if (approval.number !== numberValue || approval.sha !== sha || approval.review !== 'passed' || approval.tests !== 'passed' || !['passed', 'not-required'].includes(approval.visual)) fail('owner approval does not satisfy merge policy');
  const expiry = Date.parse(approval.expiresAt);
  if (!Number.isFinite(expiry) || expiry < Date.now() || expiry > Date.now() + 24 * 60 * 60 * 1000) fail('owner approval expired or has an excessive lifetime');
}

async function execute(role, request, context) {
  const policy = ROLES[role];
  if (!policy) fail('unknown role');
  exactKeys(request, ['operation', 'data']);
  const operation = request.operation;
  if (operation === 'broker.capabilities') {
    exactKeys(request.data, []);
    return { role, operations: policy.operations.filter(name => name !== 'pr.merge' || context.mergeEnabled === true) };
  }
  if (!policy.operations.includes(operation)) fail('operation denied for role');
  const data = request.data;
  const github = context.github;
  if (operation === 'issue.create') {
    exactKeys(data, ['title', 'body']);
    const title = text(data.title, 'issue title', 200);
    const body = text(data.body, 'issue body', 30000);
    const result = await github(policy.app, TOKEN_PERMISSIONS[operation], 'POST', `${BASE}/issues`, { title, body });
    return { number: result.number, url: result.html_url };
  }
  if (operation === 'pr.create') {
    exactKeys(data, ['title', 'body', 'head']);
    const title = text(data.title, 'PR title', 200);
    const body = text(data.body, 'PR body', 30000);
    const head = text(data.head, 'PR branch', 100);
    if (!BRANCH.test(head)) fail('PR branch must be a Soko topic branch');
    const result = await github(policy.app, TOKEN_PERMISSIONS[operation], 'POST', `${BASE}/pulls`, { title, body, head, base: 'master', draft: true });
    return { number: result.number, url: result.html_url };
  }
  if (operation === 'review.submit') {
    exactKeys(data, ['number', 'sha', 'body', 'event']);
    const prNumber = number(data.number, 'PR number');
    const sha = text(data.sha, 'head SHA', 40);
    if (!SHA.test(sha)) fail('invalid head SHA');
    const body = text(data.body, 'review body', 30000);
    if (!['COMMENT', 'REQUEST_CHANGES'].includes(data.event)) fail('review event denied');
    const pr = await github(policy.app, TOKEN_PERMISSIONS[operation], 'GET', `${BASE}/pulls/${prNumber}`);
    checkPr(pr, prNumber, sha);
    const result = await github(policy.app, TOKEN_PERMISSIONS[operation], 'POST', `${BASE}/pulls/${prNumber}/reviews`, { commit_id: sha, body, event: data.event });
    return { id: result.id, url: result.html_url };
  }
  if (operation === 'pr.merge') {
    exactKeys(data, ['number', 'sha']);
    if (context.mergeEnabled !== true) fail('merge operation disabled');
    const prNumber = number(data.number, 'PR number');
    const sha = text(data.sha, 'head SHA', 40);
    if (!SHA.test(sha)) fail('invalid head SHA');
    ownerApproval(path.join(context.approvalDir, `pr-${prNumber}.json`), prNumber, sha, context.repoRoot);
    const pr = await github(policy.app, TOKEN_PERMISSIONS[operation], 'GET', `${BASE}/pulls/${prNumber}`);
    checkPr(pr, prNumber, sha);
    if (pr.mergeable !== true || pr.mergeable_state !== 'clean') fail('PR is not mergeable under branch policy');
    const runs = await github(policy.app, TOKEN_PERMISSIONS[operation], 'GET', `${BASE}/commits/${sha}/check-runs?per_page=100`);
    checkRuns(runs);
    const result = await github(policy.app, TOKEN_PERMISSIONS[operation], 'PUT', `${BASE}/pulls/${prNumber}/merge`, { sha, merge_method: 'squash' });
    if (result.merged !== true) fail('GitHub did not confirm merge');
    return { merged: true, sha: result.sha };
  }
  fail('operation denied');
}

async function githubFor(config, fetchImpl, repoRoot, role, permissions, method, route, body) {
  const app = config.apps[role];
  if (!app || !Number.isSafeInteger(app.appId)) fail('App configuration missing');
  const keyPath = assertPrivateFile(app.keyPath, `${role} key`, repoRoot);
  const tokenJwt = jwt(app.appId, fs.readFileSync(keyPath));
  const request = async (verb, resource, bearer, payload) => {
    const response = await fetchImpl(API + resource, {
      method: verb,
      signal: AbortSignal.timeout(15000),
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${bearer}`, 'X-GitHub-Api-Version': '2026-03-10', ...(payload ? { 'Content-Type': 'application/json' } : {}) },
      ...(payload ? { body: JSON.stringify(payload) } : {}),
    });
    if (!response.ok) fail(`GitHub ${verb} ${resource} returned HTTP ${response.status}`);
    return response.json();
  };
  const installation = await request('GET', `${BASE}/installation`, tokenJwt);
  if (installation.app_id !== app.appId || !Number.isSafeInteger(installation.id)) fail('App installation mismatch');
  if (app.installationId && app.installationId !== installation.id) fail('App installation ID mismatch');
  const scoped = await request('POST', `/app/installations/${installation.id}/access_tokens`, tokenJwt, { repositories: ['soko'], permissions });
  if (!scoped.token) fail('GitHub did not issue a scoped token');
  return request(method, route, scoped.token, body);
}

function validateSocketDir(socketDir, repoRoot) {
  if (typeof socketDir !== 'string') fail('broker socketDir is required');
  const resolved = fs.realpathSync(socketDir);
  const root = fs.realpathSync(repoRoot);
  if (resolved === root || resolved.startsWith(root + path.sep)) fail('socket directory must be outside repository');
  const stat = fs.statSync(resolved);
  if (!stat.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o777) !== 0o711) fail('socket directory must be broker-owned with mode 0711');
  return resolved;
}

function validateApprovalDir(approvalDir, repoRoot) {
  if (typeof approvalDir !== 'string') fail('broker approvalDir is required when merge is enabled');
  const resolved = fs.realpathSync(approvalDir);
  const root = fs.realpathSync(repoRoot);
  if (resolved === root || resolved.startsWith(root + path.sep)) fail('approval directory must be outside repository');
  const stat = fs.statSync(resolved);
  if (!stat.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o777) !== 0o700) fail('approval directory must be broker-owned with mode 0700');
  return resolved;
}

async function start(config, options = {}) {
  if (process.getuid() === 0) fail('do not run broker as root');
  const repoRoot = options.repoRoot || path.resolve(__dirname, '../..');
  const socketDir = validateSocketDir(config.broker?.socketDir, repoRoot);
  const mergeEnabled = config.broker?.mergeEnabled === true;
  const approvalDir = mergeEnabled ? validateApprovalDir(config.broker.approvalDir, repoRoot) : undefined;
  const roleGids = config.broker?.roleGids;
  const gids = Object.values(roleGids || {});
  if (gids.length !== Object.keys(ROLES).length || Object.keys(ROLES).some(role => !Number.isSafeInteger(roleGids[role])) || new Set(gids).size !== gids.length || gids.some(gid => !process.getgroups().includes(gid))) fail('configure distinct broker group IDs and add broker user to each group');
  const context = {
    github: options.github || ((role, permissions, method, route, body) => githubFor(config, options.fetchImpl || fetch, repoRoot, role, permissions, method, route, body)),
    mergeEnabled,
    approvalDir,
    repoRoot,
  };
  const servers = [];
  const previousUmask = process.umask(0o177);
  try {
    for (const role of Object.keys(ROLES)) {
      const socket = path.join(socketDir, `${role}.sock`);
      if (fs.existsSync(socket)) fail(`socket already exists: ${role}`);
      let inFlight = 0;
      const server = http.createServer(async (req, res) => {
        const reply = (code, payload) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(payload)); };
        if (req.method !== 'POST' || req.url !== '/v1/execute') return reply(404, { error: 'not found' });
        if (inFlight >= 4) return reply(429, { error: 'role request limit reached' });
        inFlight++;
        let raw = '';
        try {
          for await (const chunk of req) {
            raw += chunk;
            if (raw.length > 65536) fail('request too large');
          }
          const result = await execute(role, JSON.parse(raw), context);
          reply(200, result);
        } catch (error) { reply(400, { error: error.message }); }
        finally { inFlight--; }
      });
      server.requestTimeout = 15000;
      server.headersTimeout = 10000;
      await new Promise((resolve, reject) => { server.once('error', reject); server.listen(socket, resolve); });
      servers.push(server);
      fs.chownSync(socket, process.getuid(), roleGids[role]);
      fs.chmodSync(socket, 0o660);
    }
  } catch (error) {
    await Promise.all(servers.map(server => new Promise(resolve => server.close(resolve))));
    throw error;
  } finally {
    process.umask(previousUmask);
  }
  return servers;
}

async function main() {
  const filename = process.env.SOKO_GITHUB_APPS_CONFIG;
  if (!filename) fail('SOKO_GITHUB_APPS_CONFIG is required');
  const root = path.resolve(__dirname, '../..');
  const resolved = assertPrivateFile(filename, 'config', root);
  const config = JSON.parse(fs.readFileSync(resolved, 'utf8'));
  await start(config, { repoRoot: root });
  process.stdout.write('Soko GitHub App broker listening on role sockets\n');
}

if (require.main === module) main().catch(error => { process.stderr.write(`Broker startup failed: ${error.message}\n`); process.exitCode = 1; });

module.exports = { execute, start, githubFor, checkRuns, ownerApproval, ROLES, REQUIRED_CHECKS, TOKEN_PERMISSIONS };
