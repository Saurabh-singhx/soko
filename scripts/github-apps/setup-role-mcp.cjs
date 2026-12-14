#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ROLES, SERVER_NAME } = require('./role-mcp.cjs');
const { validateMcpConfig } = require('./run-role.cjs');

function fail(message) { throw new Error(message); }

function configFor(role, repo, socketPath) {
  const selected = ROLES[role];
  if (!selected) fail('unsupported role');
  const tools = { capabilities: { eager: true }, [selected.tool]: { eager: true } };
  return { mcpServers: { [SERVER_NAME]: {
    command: '/usr/bin/node',
    args: [path.join(repo, 'scripts/github-apps/role-mcp.cjs'), role],
    env: { SOKO_GITHUB_BROKER_SOCKET: socketPath },
    enabledTools: Object.keys(tools),
    tools,
  } } };
}

function ensureRoleConfig(configPath, role, repo, socketPath) {
  const configDir = path.dirname(configPath);
  const geminiDir = path.dirname(configDir);
  for (const dir of [geminiDir, configDir]) {
    try { if (fs.lstatSync(dir).isSymbolicLink()) fail('role MCP directory must not be a symlink'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  fs.mkdirSync(configDir, { recursive: true, mode: 0o700 });
  for (const dir of [geminiDir, configDir]) {
    const stat = fs.lstatSync(dir);
    if (stat.isSymbolicLink() || !stat.isDirectory() || stat.uid !== process.getuid()) fail('role MCP directory must be owned by the role and not be a symlink');
    fs.chmodSync(dir, 0o700);
  }
  let present = false;
  try { fs.lstatSync(configPath); present = true; }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (present) {
    const stat = fs.lstatSync(configPath);
    if (stat.isSymbolicLink() || !stat.isFile() || stat.uid !== process.getuid()) fail('MCP configuration must be a role-owned regular file, not a symlink');
    if (stat.size === 0) {
      const fd = fs.openSync(configPath, fs.constants.O_WRONLY | fs.constants.O_NOFOLLOW);
      try {
        const opened = fs.fstatSync(fd);
        if (!opened.isFile() || opened.uid !== process.getuid() || opened.size !== 0) fail('empty MCP configuration changed during setup');
        fs.fchmodSync(fd, 0o600);
        fs.writeFileSync(fd, `${JSON.stringify(configFor(role, repo, socketPath), null, 2)}\n`);
        fs.fsyncSync(fd);
      } finally { fs.closeSync(fd); }
      return 'created';
    }
    validateMcpConfig(JSON.parse(fs.readFileSync(configPath, 'utf8')), role, socketPath, repo);
    return 'existing';
  }
  fs.writeFileSync(configPath, `${JSON.stringify(configFor(role, repo, socketPath), null, 2)}\n`, { flag: 'wx', mode: 0o600 });
  return 'created';
}

function main() {
  if (process.argv.length !== 3) fail('usage: node setup-role-mcp.cjs ROLE');
  const role = process.argv[2];
  const selected = ROLES[role];
  if (!selected || process.getuid() === 0 || os.userInfo().username !== selected.user) fail('run under the matching non-root role account');
  const home = os.userInfo().homedir;
  const repo = path.join(home, 'soko');
  if (fs.realpathSync(process.cwd()) !== fs.realpathSync(repo)) fail('run from the role-owned Soko clone');
  const socketPath = process.env.SOKO_GITHUB_BROKER_SOCKET;
  if (!socketPath || path.basename(socketPath) !== `${role}.sock`) fail('matching broker socket path is required');
  const stat = fs.lstatSync(socketPath);
  const socketDir = fs.lstatSync(path.dirname(socketPath));
  if (stat.isSymbolicLink() || !stat.isSocket() || (stat.mode & 0o777) !== 0o660 || stat.gid !== process.getgid() || stat.uid === process.getuid() || !socketDir.isDirectory() || socketDir.isSymbolicLink() || (socketDir.mode & 0o777) !== 0o711 || socketDir.uid !== stat.uid) fail('matching broker-owned socket and directory are required');
  const configPath = path.join(home, '.gemini/config/mcp_config.json');
  const status = ensureRoleConfig(configPath, role, repo, socketPath);
  process.stdout.write(status === 'existing' ? 'Matching role MCP configuration already exists\n' : `Configured ${SERVER_NAME} for ${role}\n`);
}

if (require.main === module) {
  try { main(); }
  catch (error) { process.stderr.write(`Soko role MCP setup failed: ${error.message}\n`); process.exitCode = 1; }
}

module.exports = { configFor, ensureRoleConfig };
