'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { validateRequest, readRequest, confirmationMatches, stageRequest, submitToBroker, main } = require('../scripts/github-apps/submit.cjs');

const sha = 'a'.repeat(40);
const samples = [
  [{ operation: 'issue.create', data: { title: 'Fix tray icon', body: 'Observed and expected behavior' } }, 'soko-issue'],
  [{ operation: 'pr.create', data: { title: 'Fix tray icon', body: 'Tests and visual check', head: 'fix/tray-icon' } }, 'soko-author'],
  [{ operation: 'review.submit', data: { number: 28, sha, body: 'No blockers found.', event: 'COMMENT' } }, 'soko-review'],
];

test('submission maps only the three supported operations to matching accounts', () => {
  for (const [request, user] of samples) assert.equal(validateRequest(request).user, user);
  assert.throws(() => validateRequest({ operation: 'pr.merge', data: { number: 28, sha } }), /only issue.create/);
  assert.throws(() => validateRequest({ operation: 'broker.capabilities', data: {} }), /only issue.create/);
  assert.throws(() => validateRequest({ operation: '__proto__', data: samples[2][0].data }), /only issue.create/);
});

test('submission rejects malformed requests before preview', () => {
  assert.throws(() => validateRequest({ operation: 'issue.create', data: { title: ' ', body: 'body' } }), /invalid title/);
  assert.throws(() => validateRequest({ operation: 'pr.create', data: { title: 'PR', body: 'body', head: 'fork:branch' } }), /topic branch/);
  assert.throws(() => validateRequest({ operation: 'review.submit', data: { number: 3, sha: 'wrong', body: 'review', event: 'APPROVE' } }), /head SHA/);
  assert.throws(() => validateRequest({ operation: 'issue.create', data: { title: 'A', body: 'B', token: 'bad' } }), /invalid issue fields/);
  assert.equal(confirmationMatches('submit review.submit\n', 'review.submit'), true);
  assert.equal(confirmationMatches('yes', 'review.submit'), false);
});

test('request loading refuses symlinks and staged file has role-readable mode', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soko-submit-'));
  try {
    const input = path.join(dir, 'input.json');
    fs.writeFileSync(input, JSON.stringify(samples[0][0]));
    const link = path.join(dir, 'link.json');
    fs.symlinkSync(input, link);
    assert.deepEqual(readRequest(input), samples[0][0]);
    assert.throws(() => readRequest(link), /ELOOP|symbolic link/);
    const staged = stageRequest(dir, process.getgid(), samples[0][0]);
    assert.equal(fs.statSync(staged).mode & 0o777, 0o640);
    assert.deepEqual(JSON.parse(fs.readFileSync(staged, 'utf8')), samples[0][0]);
    fs.unlinkSync(staged);
    assert.equal(fs.existsSync(staged), false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('broker submission removes the staged request on success and failure', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soko-submit-'));
  try {
    const request = samples[0][0];
    const selected = validateRequest(request);
    const runtime = () => ({ gid: process.getgid(), socketPath: path.join(dir, 'issue-writer.sock') });
    const invoke = (role, socket, staged) => {
      assert.equal(role.user, 'soko-issue');
      assert.equal(socket, path.join(dir, 'issue-writer.sock'));
      assert.deepEqual(JSON.parse(fs.readFileSync(staged, 'utf8')), request);
      return { number: 1, url: 'https://github.com/Saurabh-singhx/soko/issues/1' };
    };
    assert.equal(submitToBroker(request, selected, dir, runtime, invoke).number, 1);
    assert.deepEqual(fs.readdirSync(dir), []);
    assert.throws(() => submitToBroker(request, selected, dir, runtime, () => { throw new Error('broker failed'); }), /broker failed/);
    assert.deepEqual(fs.readdirSync(dir), []);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('dry run previews without a broker and normal invocation requires a terminal', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soko-submit-'));
  try {
    const input = path.join(dir, 'input.json');
    fs.writeFileSync(input, JSON.stringify(samples[2][0]));
    let output = '';
    const originalWrite = process.stdout.write;
    process.stdout.write = chunk => { output += chunk; return true; };
    try {
      await main(['--dry-run', input]);
      await assert.rejects(main([input]), /interactive terminal required/);
    } finally { process.stdout.write = originalWrite; }
    assert.match(output, /OS account: soko-review/);
    assert.match(output, new RegExp(sha));
    assert.deepEqual(fs.readdirSync(dir), ['input.json']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
