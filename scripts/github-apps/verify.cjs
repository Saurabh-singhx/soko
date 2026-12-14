#!/usr/bin/env node
'use strict';

// Owner-operated setup check. This command never returns an installation token.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const REPO = 'Saurabh-singhx/soko';
const API = 'https://api.github.com';
const REQUIRED = Object.freeze({
  work: { contents: 'write', pull_requests: 'write', issues: 'write', actions: 'read', checks: 'read' },
  review: { contents: 'read', pull_requests: 'write', actions: 'read', checks: 'read' },
  merge: { contents: 'write', pull_requests: 'write', actions: 'read', checks: 'read' },
});

function assertPrivateFile(filename, label, repoRoot) {
  const resolved = fs.realpathSync(filename);
  const root = fs.realpathSync(repoRoot);
  if (resolved === root || resolved.startsWith(root + path.sep)) {
    throw new Error(`${label} must be outside the repository`);
  }
  const stat = fs.statSync(resolved);
  if (!stat.isFile() || (stat.mode & 0o077) !== 0) {
    throw new Error(`${label} must be a regular file with mode 0600 or stricter`);
  }
  return resolved;
}

function jwt(appId, pem, now = Date.now()) {
  const issued = Math.floor(now / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ iat: issued - 60, exp: issued + 540, iss: String(appId) })).toString('base64url');
  const input = `${header}.${payload}`;
  const signature = crypto.sign('RSA-SHA256', Buffer.from(input), pem).toString('base64url');
  return `${input}.${signature}`;
}

async function request(fetchImpl, method, route, bearer, body) {
  const response = await fetchImpl(API + route, {
    method,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${bearer}`,
      'X-GitHub-Api-Version': '2026-03-10',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) throw new Error(`GitHub ${method} ${route} returned HTTP ${response.status}`);
  return response.json();
}

function checkPermissions(actual, required, role) {
  for (const [name, level] of Object.entries(required)) {
    if (actual?.[name] !== level) {
      throw new Error(`${role}: expected ${name}:${level} permission`);
    }
  }
  for (const [name, level] of Object.entries(actual || {})) {
    if (name === 'metadata' && level === 'read') continue;
    if (required[name] !== level) {
      throw new Error(`${role}: unexpected ${name}:${level} permission`);
    }
  }
}

async function verify(config, options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  const repoRoot = options.repoRoot || path.resolve(__dirname, '../..');
  const results = [];
  for (const role of Object.keys(REQUIRED)) {
    const app = config.apps?.[role];
    if (!app || !Number.isSafeInteger(app.appId) || app.appId <= 0 || typeof app.keyPath !== 'string') {
      throw new Error(`${role}: set a numeric appId and keyPath`);
    }
    const keyPath = assertPrivateFile(app.keyPath, `${role} key`, repoRoot);
    const appJwt = jwt(app.appId, fs.readFileSync(keyPath));
    const installation = await request(fetchImpl, 'GET', `/repos/${REPO}/installation`, appJwt);
    if (installation.app_id !== app.appId || !Number.isSafeInteger(installation.id)) {
      throw new Error(`${role}: repository installation does not match App ID`);
    }
    if (app.installationId && installation.id !== app.installationId) {
      throw new Error(`${role}: installation ID does not match local configuration`);
    }
    checkPermissions(installation.permissions, REQUIRED[role], role);
    const scoped = await request(fetchImpl, 'POST', `/app/installations/${installation.id}/access_tokens`, appJwt, {
      repositories: ['soko'], permissions: REQUIRED[role],
    });
    if (!scoped.token) throw new Error(`${role}: installation token missing from response`);
    checkPermissions(scoped.permissions, REQUIRED[role], role);
    const repo = await request(fetchImpl, 'GET', `/repos/${REPO}`, scoped.token);
    if (repo.full_name !== REPO) throw new Error(`${role}: token cannot access expected repository`);
    results.push({ role, appId: app.appId, installationId: installation.id, repository: REPO, status: 'verified' });
  }
  return results;
}

async function main() {
  const filename = process.env.SOKO_GITHUB_APPS_CONFIG;
  if (!filename) throw new Error('Set SOKO_GITHUB_APPS_CONFIG to a private JSON file outside the repository');
  const root = path.resolve(__dirname, '../..');
  const resolved = assertPrivateFile(filename, 'config', root);
  const config = JSON.parse(fs.readFileSync(resolved, 'utf8'));
  const results = await verify(config, { repoRoot: root });
  for (const result of results) {
    process.stdout.write(`${result.role}: App ${result.appId}, installation ${result.installationId}, ${result.repository}: verified\n`);
  }
}

if (require.main === module) {
  main().catch(error => {
    process.stderr.write(`GitHub App verification failed: ${error.message}\n`);
    process.exitCode = 1;
  });
}

module.exports = { verify, jwt, checkPermissions, assertPrivateFile, REQUIRED };
