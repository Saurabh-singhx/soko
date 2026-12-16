#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const readline = require('node:readline/promises');

const ROLES = Object.freeze({
  'issue.create': { user: 'soko-issue', role: 'issue-writer' },
  'pr.create': { user: 'soko-author', role: 'pr-author' },
  'review.submit': { user: 'soko-review', role: 'pr-reviewer' },
});
const BRANCH = /^(feat|fix|docs|test|ci|chore|refactor|perf|build|security)\/[a-z0-9][a-z0-9._-]*$/;
const SHA = /^[0-9a-f]{40}$/;
const MAX_REQUEST_BYTES = 65536;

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
    if (!stat.isFile() || stat.size > MAX_REQUEST_BYTES) fail(`request must be a regular file of at most ${MAX_REQUEST_BYTES} bytes`);
    const request = JSON.parse(fs.readFileSync(fd, 'utf8'));
    validateRequest(request);
    return request;
  } finally { fs.closeSync(fd); }
}
function confirmationMatches(answer, operation) { return answer.trim() === `submit ${operation}`; }
function lookupGroup(name) {
  const result = spawnSync('/usr/bin/getent', ['group', name], { encoding: 'utf8' });
  if (result.error || result.status !== 0) fail(`missing ${name} group`);
  return result.stdout;
}
function checkedRuntime(socketDir, selected, options = {}) {
  const uid = options.uid ?? process.getuid();
  const primaryGid = options.primaryGid ?? process.getgid();
  const groups = options.groups ?? process.getgroups();
  const lstat = options.lstat ?? fs.lstatSync;
  const getGroup = options.lookupGroup ?? lookupGroup;
  if (uid === 0) fail('run this helper as the non-root broker owner');
  const directory = path.resolve(socketDir);
  const dir = lstat(directory);
  if (!dir.isDirectory() || dir.isSymbolicLink() || dir.uid !== uid || (dir.mode & 0o777) !== 0o711) fail('broker directory must be owner-owned, non-symlink, and mode 0711');
  const fields = getGroup(selected.user).trim().split(':');
  if (fields.length < 3 || !/^\d+$/.test(fields[2])) fail(`invalid ${selected.user} group ID`);
  const gid = Number(fields[2]);
  if (!Number.isSafeInteger(gid) || !(groups.includes(gid) || primaryGid === gid)) fail(`owner must belong to ${selected.user} group`);
  const socketPath = path.join(directory, `${selected.role}.sock`);
  const socket = lstat(socketPath);
  if (!socket.isSocket() || socket.isSymbolicLink() || socket.uid !== uid || socket.gid !== gid || (socket.mode & 0o777) !== 0o660) fail('matching broker socket has unexpected ownership or mode');
  return { gid, socketPath };
}
function stageRequest(socketDir, gid, request, io = fs) {
  const filename = path.join(socketDir, `owner-request-${crypto.randomBytes(16).toString('hex')}.json`);
  const fd = io.openSync(filename, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_NOFOLLOW, 0o600);
  try {
    io.writeFileSync(fd, JSON.stringify(request));
    io.fchownSync(fd, process.getuid(), gid);
    io.fchmodSync(fd, 0o640);
    io.fsyncSync(fd);
  } catch (error) {
    try { io.closeSync(fd); }
    finally { io.unlinkSync(filename); }
    throw error;
  }
  io.closeSync(fd);
  return filename;
}
function invokeClient(selected, socketPath, staged, start = spawn) {
  const clone = path.join('/home', selected.user, 'soko');
  const client = path.join(clone, 'scripts/github-apps/client.cjs');
  return new Promise((resolve, reject) => {
    const child = start('/usr/bin/sudo', ['-u', selected.user, '-H', '/usr/bin/env', '-i', `HOME=/home/${selected.user}`, `USER=${selected.user}`, `LOGNAME=${selected.user}`, 'PATH=/usr/bin:/bin', `SOKO_GITHUB_BROKER_SOCKET=${socketPath}`, '/usr/bin/node', client, staged], { stdio: ['inherit', 'pipe', 'inherit'] });
    let raw = '';
    let interrupted = false;
    let tooLarge = false;
    const onInterrupt = signal => { interrupted = true; child.kill(signal); };
    const onSigint = () => onInterrupt('SIGINT');
    const onSigterm = () => onInterrupt('SIGTERM');
    const detachSignals = () => { process.off('SIGINT', onSigint); process.off('SIGTERM', onSigterm); };
    process.on('SIGINT', onSigint);
    process.on('SIGTERM', onSigterm);
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      if (tooLarge) return;
      raw += chunk;
      if (Buffer.byteLength(raw) > MAX_REQUEST_BYTES) { tooLarge = true; child.kill(); }
    });
    child.once('error', error => { detachSignals(); reject(error); });
    child.once('close', (code, signal) => {
      detachSignals();
      try {
        if (tooLarge) fail('broker client response too large');
        if (interrupted || signal === 'SIGINT' || signal === 'SIGTERM') fail('broker client interrupted');
        if (code !== 0) fail(`broker client exited with status ${code}`);
        const response = JSON.parse(raw);
        if (typeof response.url !== 'string' || !response.url.startsWith('https://github.com/Saurabh-singhx/soko/')) fail('broker response did not contain a Soko GitHub URL');
        resolve(response);
      } catch (error) { reject(error); }
    });
  });
}
async function submitToBroker(request, selected, socketDir, runtime = checkedRuntime, invoke = invokeClient, signals = process) {
  const { gid, socketPath } = runtime(socketDir, selected);
  const staged = stageRequest(socketDir, gid, request);
  const cleanup = () => { try { fs.unlinkSync(staged); } catch (error) { if (error.code !== 'ENOENT') throw error; } };
  const onInterrupt = () => { try { cleanup(); } catch (error) { process.stderr.write(`Staged request cleanup failed: ${error.message}\n`); } };
  signals.on('SIGINT', onInterrupt);
  signals.on('SIGTERM', onInterrupt);
  try { return await invoke(selected, socketPath, staged); }
  finally {
    signals.off('SIGINT', onInterrupt);
    signals.off('SIGTERM', onInterrupt);
    cleanup();
  }
}
async function askConfirmation(question, input, output) {
  const prompt = readline.createInterface({ input, output });
  try { return await prompt.question(question); }
  finally { prompt.close(); }
}
async function main(argv = process.argv.slice(2), options = {}) {
  const dryRun = argv[0] === '--dry-run';
  if (argv.length !== (dryRun ? 2 : 1) || argv.some(value => typeof value !== 'string' || !value)) fail('usage: node submit.cjs [--dry-run] REQUEST.json');
  const request = readRequest(argv[dryRun ? 1 : 0]);
  const selected = validateRequest(request);
  const input = options.input ?? process.stdin;
  const output = options.output ?? process.stdout;
  output.write(`GitHub operation: ${request.operation}\nOS account: ${selected.user}\nExact request:\n${JSON.stringify(request, null, 2)}\n`);
  if (dryRun) return;
  if (!input.isTTY || !output.isTTY) fail('interactive terminal required for submission');
  const ask = options.ask ?? askConfirmation;
  const answer = await ask(`Type "submit ${request.operation}" to send this request: `, input, output);
  if (!confirmationMatches(answer, request.operation)) { output.write('Cancelled; no GitHub request sent.\n'); return; }

  const socketDir = options.socketDir ?? process.env.SOKO_GITHUB_BROKER_DIR ?? `/tmp/soko-github-broker-${process.getuid()}`;
  const submit = options.submit ?? submitToBroker;
  const response = await submit(request, selected, socketDir);
  output.write(`${JSON.stringify(response)}\n`);
}

if (require.main === module) main().catch(error => { process.stderr.write(`Soko GitHub submission failed: ${error.message}\n`); process.exitCode = 1; });
module.exports = { validateRequest, readRequest, confirmationMatches, stageRequest, checkedRuntime, invokeClient, submitToBroker, main };
