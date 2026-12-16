'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { test } = require('node:test');
const { validateRequest, readRequest, confirmationMatches, checkedRuntime, stageRequest, invokeClient, submitToBroker, main } = require('../scripts/github-apps/submit.cjs');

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

test('request loading refuses symlinks, directories, malformed JSON, and excessive size', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soko-submit-'));
  try {
    const input = path.join(dir, 'input.json');
    fs.writeFileSync(input, JSON.stringify(samples[0][0]));
    const link = path.join(dir, 'link.json');
    fs.symlinkSync(input, link);
    assert.deepEqual(readRequest(input), samples[0][0]);
    assert.throws(() => readRequest(link), /ELOOP|symbolic link/);
    assert.throws(() => readRequest(dir), /regular file/);
    fs.writeFileSync(input, '{');
    assert.throws(() => readRequest(input), SyntaxError);
    fs.writeFileSync(input, ' '.repeat(65537));
    assert.throws(() => readRequest(input), /65536 bytes/);
    const escaped = { operation: 'issue.create', data: { title: 'Escaped body', body: '"'.repeat(30000) } };
    fs.writeFileSync(input, JSON.stringify(escaped));
    assert.ok(fs.statSync(input).size > 32000);
    assert.deepEqual(readRequest(input), escaped);
    fs.writeFileSync(input, JSON.stringify(samples[0][0]));
    const staged = stageRequest(dir, process.getgid(), samples[0][0]);
    assert.equal(fs.statSync(staged).mode & 0o777, 0o640);
    assert.deepEqual(JSON.parse(fs.readFileSync(staged, 'utf8')), samples[0][0]);
    fs.unlinkSync(staged);
    assert.equal(fs.existsSync(staged), false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('runtime checks reject symlink directories, invalid groups, and wrong sockets', () => {
  const selected = validateRequest(samples[0][0]);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soko-runtime-'));
  try {
    fs.chmodSync(dir, 0o711);
    const link = `${dir}-link`;
    fs.symlinkSync(dir, link);
    assert.throws(() => checkedRuntime(`${link}/`, selected), /broker directory/);
    fs.unlinkSync(link);
    const uid = process.getuid();
    const gid = process.getgid();
    const socketStat = { isSocket: () => true, isSymbolicLink: () => false, uid, gid, mode: 0o660 };
    const options = { uid, primaryGid: gid, groups: [], lookupGroup: () => `soko-issue:x:${gid}:`, lstat: candidate => candidate.endsWith('.sock') ? socketStat : fs.lstatSync(candidate) };
    assert.equal(checkedRuntime(dir, selected, options).socketPath, path.join(dir, 'issue-writer.sock'));
    assert.throws(() => checkedRuntime(dir, selected, { ...options, uid: 0 }), /non-root/);
    assert.throws(() => checkedRuntime(dir, selected, { ...options, lookupGroup: () => 'soko-issue:x::' }), /invalid.*group ID/);
    assert.throws(() => checkedRuntime(dir, selected, { ...options, primaryGid: -1 }), /owner must belong/);
    assert.throws(() => checkedRuntime(dir, selected, { ...options, lstat: candidate => candidate.endsWith('.sock') ? { ...socketStat, gid: gid + 1 } : fs.lstatSync(candidate) }), /matching broker socket/);
    fs.chmodSync(dir, 0o755);
    assert.throws(() => checkedRuntime(dir, selected, options), /broker directory/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('staging removes its file if a permission operation fails', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soko-submit-'));
  try {
    for (const method of ['writeFileSync', 'fchownSync', 'fchmodSync', 'fsyncSync']) {
      const io = { ...fs, [method]: () => { throw new Error(`${method} failed`); } };
      assert.throws(() => stageRequest(dir, process.getgid(), samples[0][0], io), new RegExp(`${method} failed`));
      assert.deepEqual(fs.readdirSync(dir), []);
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

function fakeStart(raw, code = 0, signal = null, error = null) {
  return (command, args, options) => {
    assert.equal(command, '/usr/bin/sudo');
    assert.deepEqual(args.slice(0, 3), ['-u', 'soko-issue', '-H']);
    assert.ok(args.includes('SOKO_GITHUB_BROKER_SOCKET=/tmp/issue-writer.sock'));
    assert.ok(args.includes('/home/soko-issue/soko/scripts/github-apps/client.cjs'));
    assert.equal(args.at(-1), '/tmp/request.json');
    assert.equal(options.stdio[1], 'pipe');
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stdout.setEncoding = () => {};
    child.kill = () => {};
    process.nextTick(() => {
      if (error) child.emit('error', error);
      else { child.stdout.emit('data', raw); child.emit('close', code, signal); }
    });
    return child;
  };
}

test('broker client validates subprocess status and JSON output', async () => {
  const selected = validateRequest(samples[0][0]);
  const socket = '/tmp/issue-writer.sock';
  const staged = '/tmp/request.json';
  const good = { number: 1, url: 'https://github.com/Saurabh-singhx/soko/issues/1' };
  assert.deepEqual(await invokeClient(selected, socket, staged, fakeStart(JSON.stringify(good))), good);
  await assert.rejects(invokeClient(selected, socket, staged, fakeStart('', 1)), /status 1/);
  await assert.rejects(invokeClient(selected, socket, staged, fakeStart('{')), SyntaxError);
  await assert.rejects(invokeClient(selected, socket, staged, fakeStart(JSON.stringify({ url: 'https://example.com' }))), /Soko GitHub URL/);
  await assert.rejects(invokeClient(selected, socket, staged, fakeStart('x'.repeat(65537), 0, 'SIGTERM')), /response too large/);
  await assert.rejects(invokeClient(selected, socket, staged, fakeStart('', 0, 'SIGINT')), /interrupted/);
  await assert.rejects(invokeClient(selected, socket, staged, fakeStart('', 0, null, new Error('sudo unavailable'))), /sudo unavailable/);
});

test('broker submission removes the staged request on success and failure', async () => {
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
    assert.equal((await submitToBroker(request, selected, dir, runtime, invoke)).number, 1);
    assert.deepEqual(fs.readdirSync(dir), []);
    await assert.rejects(submitToBroker(request, selected, dir, runtime, async () => { throw new Error('broker failed'); }), /broker failed/);
    assert.deepEqual(fs.readdirSync(dir), []);
    const signals = new EventEmitter();
    await assert.rejects(submitToBroker(request, selected, dir, runtime, async () => {
      assert.equal(fs.readdirSync(dir).length, 1);
      signals.emit('SIGINT');
      assert.deepEqual(fs.readdirSync(dir), []);
      throw new Error('interrupted');
    }, signals), /interrupted/);
    assert.deepEqual(fs.readdirSync(dir), []);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('dry run, missing argument, non-TTY, and cancelled confirmation avoid submission', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soko-submit-'));
  try {
    const input = path.join(dir, 'input.json');
    fs.writeFileSync(input, JSON.stringify(samples[2][0]));
    let output = '';
    const stdout = { isTTY: true, write: chunk => { output += chunk; return true; } };
    const stdin = { isTTY: true };
    let submissions = 0;
    await main(['--dry-run', input], { output: stdout });
    await assert.rejects(main(['--dry-run'], { output: stdout }), /usage:/);
    await assert.rejects(main([input], { input: { isTTY: false }, output: stdout }), /interactive terminal required/);
    await main([input], { input: stdin, output: stdout, ask: async () => 'no', submit: async () => { submissions++; } });
    assert.equal(submissions, 0);
    await main([input], { input: stdin, output: stdout, ask: async () => 'submit review.submit', submit: async (request, selected) => {
      submissions++;
      assert.deepEqual(request, samples[2][0]);
      assert.equal(selected.user, 'soko-review');
      return { id: 1, url: 'https://github.com/Saurabh-singhx/soko/pull/28#pullrequestreview-1' };
    } });
    assert.equal(submissions, 1);
    assert.match(output, /OS account: soko-review/);
    assert.match(output, new RegExp(sha));
    assert.match(output, /Cancelled; no GitHub request sent/);
    assert.deepEqual(fs.readdirSync(dir), ['input.json']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
