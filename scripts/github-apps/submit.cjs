#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const readline = require('node:readline/promises');

const ROLES = Object.freeze({
  'issue.create': { user: 'soko-issue', role: 'issue-writer' },
  'pr.create': { user: 'soko-author', role: 'pr-author' },
  'review.submit': { user: 'soko-review', role: 'pr-reviewer' },
});
const BRANCH = /^(feat|fix|docs|test|ci|chore|refactor|perf|build|security)\/[a-z0-9][a-z0-9._-]*$/;
const SHA = /^[0-9a-f]{40}$/;

function fail(message) { throw new Error(message); }
function exactKeys(value, keys, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`invalid ${label}`);
  if (Object.keys(value).some(key => !keys.includes(key)) || Object.keys(value).length !== keys.length) fail(`invalid ${label} fields`);
}
function requiredText(value, label, max) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) fail(`invalid ${label}`);
}
function validateRequest(request) {
  exactKeys(request, ['operation', 'data'], 'request');
  if (typeof request.operation !== 'string' || !Object.hasOwn(ROLES, request.operation)) fail('only issue.create, pr.create, and review.submit are supported');
  const selected = ROLES[request.operation];
  const data = request.data;
  if (request.operation === 'issue.create') {
    exactKeys(data, ['title', 'body'], 'issue');
    requiredText(data.title, 'title', 200);
    requiredText(data.body, 'body', 30000);
  } else if (request.operation === 'pr.create') {
    exactKeys(data, ['title', 'body', 'head'], 'pull request');
    requiredText(data.title, 'title', 200);
    requiredText(data.body, 'body', 30000);
    requiredText(data.head, 'head', 100);
    if (!BRANCH.test(data.head)) fail('head must be a Soko topic branch');
  } else {
    exactKeys(data, ['number', 'sha', 'body', 'event'], 'review');
    if (!Number.isSafeInteger(data.number) || data.number < 1) fail('invalid PR number');
    if (typeof data.sha !== 'string' || !SHA.test(data.sha)) fail('invalid PR head SHA');
    requiredText(data.body, 'body', 30000);
    if (!['COMMENT', 'REQUEST_CHANGES'].includes(data.event)) fail('review event must be COMMENT or REQUEST_CHANGES');
  }
  return selected;
}
function readRequest(filename) {
  const fd = fs.openSync(filename, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.size > 32000) fail('request must be a regular file of at most 32000 bytes');
    const request = JSON.parse(fs.readFileSync(fd, 'utf8'));
    validateRequest(request);
    return request;
  } finally { fs.closeSync(fd); }
}
function confirmationMatches(answer, operation) { return answer.trim() === `submit ${operation}`; }
function checkedRuntime(socketDir, selected) {
  if (typeof process.getuid !== 'function' || process.getuid() === 0) fail('run this helper as the non-root broker owner');
  const dir = fs.lstatSync(socketDir);
  if (!dir.isDirectory() || dir.isSymbolicLink() || dir.uid !== process.getuid() || (dir.mode & 0o777) !== 0o711) fail('broker directory must be owner-owned, non-symlink, and mode 0711');
  const group = spawnSync('/usr/bin/getent', ['group', selected.user], { encoding: 'utf8' });
  if (group.error || group.status !== 0) fail(`missing ${selected.user} group`);
  const gid = Number(group.stdout.trim().split(':')[2]);
  if (!Number.isSafeInteger(gid) || !process.getgroups().includes(gid)) fail(`owner must belong to ${selected.user} group`);
  const socketPath = path.join(socketDir, `${selected.role}.sock`);
  const socket = fs.lstatSync(socketPath);
  if (!socket.isSocket() || socket.isSymbolicLink() || socket.uid !== process.getuid() || socket.gid !== gid || (socket.mode & 0o777) !== 0o660) fail('matching broker socket has unexpected ownership or mode');
  return { gid, socketPath };
}
function stageRequest(socketDir, gid, request) {
  const filename = path.join(socketDir, `owner-request-${crypto.randomBytes(16).toString('hex')}.json`);
  const fd = fs.openSync(filename, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_NOFOLLOW, 0o600);
  try {
    fs.writeFileSync(fd, JSON.stringify(request));
    fs.fchownSync(fd, process.getuid(), gid);
    fs.fchmodSync(fd, 0o640);
    fs.fsyncSync(fd);
  } catch (error) {
    fs.closeSync(fd);
    fs.unlinkSync(filename);
    throw error;
  }
  fs.closeSync(fd);
  return filename;
}
function invokeClient(selected, socketPath, staged) {
  const clone = path.join('/home', selected.user, 'soko');
  const client = path.join(clone, 'scripts/github-apps/client.cjs');
  const result = spawnSync('/usr/bin/sudo', ['-u', selected.user, '-H', '/usr/bin/env', '-i', `HOME=/home/${selected.user}`, `USER=${selected.user}`, `LOGNAME=${selected.user}`, 'PATH=/usr/bin:/bin', `SOKO_GITHUB_BROKER_SOCKET=${socketPath}`, '/usr/bin/node', client, staged], { encoding: 'utf8', stdio: ['inherit', 'pipe', 'inherit'] });
  if (result.error) throw result.error;
  if (result.status !== 0) fail(`broker client exited with status ${result.status}`);
  const response = JSON.parse(result.stdout);
  if (typeof response.url !== 'string' || !response.url.startsWith('https://github.com/Saurabh-singhx/soko/')) fail('broker response did not contain a Soko GitHub URL');
  return response;
}
function submitToBroker(request, selected, socketDir, runtime = checkedRuntime, invoke = invokeClient) {
  const { gid, socketPath } = runtime(socketDir, selected);
  const staged = stageRequest(socketDir, gid, request);
  try { return invoke(selected, socketPath, staged); }
  finally { fs.unlinkSync(staged); }
}
async function main(argv = process.argv.slice(2)) {
  if (argv.length < 1 || argv.length > 2 || (argv.length === 2 && argv[0] !== '--dry-run')) fail('usage: node submit.cjs [--dry-run] REQUEST.json');
  const dryRun = argv[0] === '--dry-run';
  const request = readRequest(argv[dryRun ? 1 : 0]);
  const selected = validateRequest(request);
  process.stdout.write(`GitHub operation: ${request.operation}\nOS account: ${selected.user}\nExact request:\n${JSON.stringify(request, null, 2)}\n`);
  if (dryRun) return;
  if (!process.stdin.isTTY || !process.stdout.isTTY) fail('interactive terminal required for submission');
  const prompt = readline.createInterface({ input: process.stdin, output: process.stdout });
  let answer;
  try { answer = await prompt.question(`Type "submit ${request.operation}" to send this request: `); }
  finally { prompt.close(); }
  if (!confirmationMatches(answer, request.operation)) { process.stdout.write('Cancelled; no GitHub request sent.\n'); return; }

  const socketDir = process.env.SOKO_GITHUB_BROKER_DIR || `/tmp/soko-github-broker-${process.getuid()}`;
  const response = submitToBroker(request, selected, socketDir);
  process.stdout.write(`${JSON.stringify(response)}\n`);
}

if (require.main === module) main().catch(error => { process.stderr.write(`Soko GitHub submission failed: ${error.message}\n`); process.exitCode = 1; });
module.exports = { validateRequest, readRequest, confirmationMatches, stageRequest, checkedRuntime, submitToBroker, main };
