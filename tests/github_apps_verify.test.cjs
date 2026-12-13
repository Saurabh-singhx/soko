'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { test } = require('node:test');
const { verify, jwt, REQUIRED, assertPrivateFile, checkPermissions } = require('../scripts/github-apps/verify.cjs');

const ids = { work: 6198730, review: 6198786, merge: 6198805 };

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soko-app-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const keyPath = path.join(dir, 'app.pem');
  fs.writeFileSync(keyPath, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  const apps = Object.fromEntries(Object.entries(ids).map(([role, appId]) => [role, { appId, keyPath }]));
  return { dir, apps, publicKey };
}

test('JWT is RS256 signed and expires within ten minutes', t => {
  const { apps, publicKey } = fixture(t);
  const value = jwt(ids.work, fs.readFileSync(apps.work.keyPath), 1700000000000);
  const [header, body, signature] = value.split('.');
  assert.equal(JSON.parse(Buffer.from(header, 'base64url')).alg, 'RS256');
  const claims = JSON.parse(Buffer.from(body, 'base64url'));
  assert.deepEqual(claims, { iat: 1699999940, exp: 1700000540, iss: String(ids.work) });
  assert.ok(crypto.verify('RSA-SHA256', Buffer.from(`${header}.${body}`), publicKey, Buffer.from(signature, 'base64url')));
});

test('verification scopes tokens to one repository and prints no tokens', async t => {
  const { apps } = fixture(t);
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    const roleIndex = Math.floor((calls.length - 1) / 3);
    const role = Object.keys(ids)[roleIndex];
    const route = new URL(url).pathname;
    let value;
    if (route.endsWith('/installation')) value = { app_id: ids[role], id: 100 + roleIndex, permissions: REQUIRED[role] };
    else if (route.endsWith('/access_tokens')) value = { token: `secret-${role}`, permissions: REQUIRED[role] };
    else value = { full_name: 'Saurabh-singhx/soko' };
    return { ok: true, json: async () => value };
  };
  const results = await verify({ apps }, { fetchImpl, repoRoot: path.resolve(__dirname, '..') });
  assert.equal(results.length, 3);
  assert.equal(calls.length, 9);
  for (const role of Object.keys(ids)) {
    const call = calls[Object.keys(ids).indexOf(role) * 3 + 1];
    assert.deepEqual(JSON.parse(call.init.body), { repositories: ['soko'], permissions: REQUIRED[role] });
  }
  assert.ok(!JSON.stringify(results).includes('secret-'));
});

test('rejects excess permissions, mismatched installation and exposed key files', async t => {
  const { apps } = fixture(t);
  const keyPath = apps.work.keyPath;
  fs.chmodSync(keyPath, 0o644);
  assert.throws(() => assertPrivateFile(keyPath, 'key', path.resolve(__dirname, '..')), /0600/);
  fs.chmodSync(keyPath, 0o600);
  assert.throws(() => checkPermissions({ ...REQUIRED.work, administration: 'write' }, REQUIRED.work, 'work'), /unexpected administration/);
  assert.throws(() => checkPermissions({ ...REQUIRED.review, contents: 'write' }, REQUIRED.review, 'review'), /expected contents:read/);
  const fetchImpl = async () => ({ ok: true, json: async () => ({ app_id: ids.review, id: 1, permissions: { ...REQUIRED.work, administration: 'write' } }) });
  await assert.rejects(verify({ apps }, { fetchImpl, repoRoot: path.resolve(__dirname, '..') }), /does not match App ID/);
});
