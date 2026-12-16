#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const { ROLES, SERVER_NAME } = require('./role-mcp.cjs');

function fail(message) { throw new Error(message); }
function pathPresent(file) { try { fs.lstatSync(file); return true; } catch (error) { if (error.code === 'ENOENT') return false; throw error; } }
function validateRunMode(mode) {
  if (!['probe', 'execute'].includes(mode)) fail('unsupported role or mode');
  if (mode === 'execute') fail('model-backed broker mutations are disabled while the runtime tool-control gate is open');
}

function settingsFor(role, home, execute) {
  const selected = ROLES[role];
  if (!selected) fail('unsupported role');
  if (execute) fail('model-backed broker mutations are disabled while the runtime tool-control gate is open');
  const sensitive = ['.gemini', '.ssh', '.config'].map(name => `read_file(${path.join(home, name)})`);
  return {
    agentMode: '',
    toolPermission: 'request-review',
    permissions: {
      allow: [`mcp(${SERVER_NAME}/capabilities)`],
      deny: [
        'command(*)', 'unsandboxed(*)', 'write_file(*)',
        'read_url(*)', 'execute_url(*)', 'download_url(*)',
        ...sensitive,
        `mcp(${SERVER_NAME}/${selected.tool})`,
      ],
    },
  };
}

function validateMcpConfig(config, role, socketPath, repo) {
  if (!config || Array.isArray(config) || typeof config !== 'object' || Object.keys(config).join(',') !== 'mcpServers') fail('MCP configuration has unexpected top-level options');
  const servers = config?.mcpServers;
  if (!servers || Array.isArray(servers) || typeof servers !== 'object' || Object.keys(servers).length !== 1 || !servers[SERVER_NAME]) fail('configure only the Soko GitHub MCP server for this role');
  const server = servers[SERVER_NAME];
  if (!server || Array.isArray(server) || typeof server !== 'object') fail('invalid MCP server configuration');
  if (server.disabled === true || server.command !== '/usr/bin/node' || !Array.isArray(server.args) || server.args.length !== 2 || server.args[0] !== path.join(repo, 'scripts/github-apps/role-mcp.cjs') || server.args[1] !== role || server.env?.SOKO_GITHUB_BROKER_SOCKET !== socketPath) fail('MCP server configuration does not match this role');
  if (Object.keys(server.env || {}).some(key => key !== 'SOKO_GITHUB_BROKER_SOCKET')) fail('MCP server has unexpected environment variables');
  const expectedTools = ['capabilities', ROLES[role].tool].sort();
  if (!Array.isArray(server.enabledTools) || server.enabledTools.length !== expectedTools.length || server.enabledTools.slice().sort().join(',') !== expectedTools.join(',') || expectedTools.some(name => server.tools?.[name]?.eager !== true)) fail('MCP server must expose only eager tools for this role');
  if (!server.tools || Array.isArray(server.tools) || typeof server.tools !== 'object' || Object.keys(server.tools).sort().join(',') !== expectedTools.join(',') || Object.values(server.tools).some(tool => !tool || Array.isArray(tool) || typeof tool !== 'object' || Object.keys(tool).join(',') !== 'eager' || tool.eager !== true)) fail('MCP server has unexpected tool options');
  if (Object.keys(server).some(key => !['command', 'args', 'env', 'enabledTools', 'tools'].includes(key))) fail('MCP server has unexpected options');
}

function validateLocalConfigPaths(home, repo) {
  const configPath = path.join(home, '.gemini/config/mcp_config.json');
  if (fs.lstatSync(configPath).isSymbolicLink()) fail('role MCP configuration must not be a symlink');
  for (const relative of ['.agents/mcp_config.json', '.agents/settings.json', '.gemini/config.json', '.gemini/mcp_config.json', '.gemini/settings.json', '.gemini/config/mcp_config.json', '.gemini/config/settings.json']) {
    if (pathPresent(path.join(repo, relative))) fail(`project configuration is not allowed for a broker role: ${relative}`);
  }
  for (const relative of ['.agents/mcp_config.json', '.agents/settings.json', '.gemini/settings.json', '.gemini/config/settings.json']) {
    if (pathPresent(path.join(home, relative))) fail(`user configuration is not allowed for a broker role: ${relative}`);
  }
  return configPath;
}

function validateAgentScope(home, repo, role) {
  const skills = { 'issue-writer': 'issue-intake', 'pr-author': 'pr-handoff', 'pr-reviewer': 'pr-review' };
  if (!Object.hasOwn(ROLES, role) || !Object.hasOwn(skills, role)) fail('unsupported role');
  for (const directory of [path.join(repo, '.agents'), path.join(repo, '.agents/agents')]) {
    const stat = fs.lstatSync(directory);
    if (!stat.isDirectory() || stat.isSymbolicLink() || stat.uid !== process.getuid()) fail('role agent directory must be a role-owned real directory');
  }
  const projectAgents = path.join(repo, '.agents/agents');
  for (const name of fs.readdirSync(projectAgents)) {
    if (!name.endsWith('.md')) fail('unexpected project agent discovery entry');
    const candidate = path.join(projectAgents, name);
    const stat = fs.lstatSync(candidate);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.uid !== process.getuid() || stat.size > 10000) fail('project agent must be a small role-owned regular file');
    const content = fs.readFileSync(candidate, 'utf8');
    const frontmatter = /^---\n([\s\S]*?)\n---\n/.exec(content)?.[1];
    const names = frontmatter?.split('\n').filter(line => /^\s*["']?name["']?\s*:/.test(line)) || [];
    if (names.length !== 1 || names[0] !== `name: ${name.slice(0, -3)}` || frontmatter.includes('<<:')) fail('project agent name does not match its filename');
  }
  for (const directory of [path.join(home, '.gemini'), path.join(home, '.gemini/config')]) {
    const stat = fs.lstatSync(directory);
    if (!stat.isDirectory() || stat.isSymbolicLink() || stat.uid !== process.getuid()) fail('role Agy configuration directory must be role-owned and not a symlink');
  }
  const globalAgents = path.join(home, '.gemini/config/agents');
  if (pathPresent(globalAgents)) {
    const stat = fs.lstatSync(globalAgents);
    if (!stat.isDirectory() || stat.isSymbolicLink() || stat.uid !== process.getuid() || fs.readdirSync(globalAgents).length !== 0) fail('global agent discovery directory must be empty and role-owned');
  }
  for (const file of [
    path.join(repo, '.agents/agents.json'),
    path.join(home, '.gemini/config/agents.json'),
  ]) {
    if (pathPresent(file)) fail('role agent discovery override is not allowed');
  }
  const file = path.join(repo, '.agents/agents', `${role}.md`);
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.uid !== process.getuid() || stat.size > 10000) fail('role agent file must be a small role-owned regular file');
  const content = fs.readFileSync(file, 'utf8');
  const match = /^---\n([\s\S]*?)\n---\n/.exec(content);
  if (!match) fail('role agent frontmatter is missing');
  const lines = match[1].split('\n');
  const expected = [
    `name: ${role}`,
    lines[1],
    'tools: []',
    'excludeDefaultComponents: true',
    'mainAgent: true',
    'subagent: false',
    'commandExecutionPolicy: off',
    'skills:',
    `  - skills/${skills[role]}`,
  ];
  if (!/^description: \S/.test(lines[1] || '') || lines.length !== expected.length || lines.some((line, index) => line !== expected[index])) fail('role agent tool scope does not match the required frontmatter');
}

function main() {
  if (process.argv.length !== 5) fail('usage: node run-role.cjs ROLE probe|execute PROMPT.txt');
  const [, , role, mode, promptPath] = process.argv;
  const selected = ROLES[role];
  if (!selected) fail('unsupported role or mode');
  validateRunMode(mode);
  if (process.getuid() === 0 || os.userInfo().username !== selected.user) fail('run under the matching non-root role account');
  const home = os.userInfo().homedir;
  const repo = path.join(home, 'soko');
  if (fs.realpathSync(process.cwd()) !== fs.realpathSync(repo)) fail('run from the role-owned Soko clone');
  const socketPath = process.env.SOKO_GITHUB_BROKER_SOCKET;
  if (!socketPath || path.basename(socketPath) !== `${role}.sock`) fail('matching broker socket path is required');
  const socket = fs.lstatSync(socketPath);
  const socketDir = fs.lstatSync(path.dirname(socketPath));
  if (socket.isSymbolicLink() || !socket.isSocket() || (socket.mode & 0o777) !== 0o660 || socket.gid !== process.getgid() || socket.uid === process.getuid() || !socketDir.isDirectory() || socketDir.isSymbolicLink() || (socketDir.mode & 0o777) !== 0o711 || socketDir.uid !== socket.uid) fail('matching broker-owned socket and directory are required');
  const env = {
    HOME: home,
    USER: selected.user,
    LOGNAME: selected.user,
    PATH: '/usr/local/bin:/usr/bin:/bin',
    LANG: process.env.LANG || 'C.UTF-8',
    SOKO_GITHUB_BROKER_SOCKET: socketPath,
  };
  const configPath = validateLocalConfigPaths(home, repo);
  validateMcpConfig(JSON.parse(fs.readFileSync(configPath, 'utf8')), role, socketPath, repo);
  validateAgentScope(home, repo, role);
  const pluginList = JSON.parse(execFileSync('/usr/local/bin/agy', ['plugin', 'list', '--json'], { cwd: repo, env, encoding: 'utf8', timeout: 15000 }));
  if (!Array.isArray(pluginList) || pluginList.length !== 0) fail('broker role must have no installed plugins');
  const promptStat = fs.statSync(promptPath);
  if (!promptStat.isFile() || promptStat.size > 30000) fail('prompt must be a regular file of at most 30 KB');
  const prompt = fs.readFileSync(promptPath, 'utf8');
  if (!prompt.trim() || Buffer.byteLength(prompt) > 30000) fail('prompt must be nonempty and at most 30 KB');
  const settings = settingsFor(role, home, mode === 'execute');
  const child = spawnSync('/usr/local/bin/agy', ['--agent', role, '--settings', JSON.stringify(settings), '--disable-slash-commands', '--output-format', 'json', '--print-timeout', '3m', `--print=${prompt}`], { cwd: repo, env, encoding: 'utf8', maxBuffer: 2 * 1024 * 1024, timeout: 200000 });
  if (child.stdout) process.stdout.write(child.stdout);
  if (child.stderr) process.stderr.write(child.stderr);
  if (child.error) throw child.error;
  if (child.status !== 0) fail(`agy exited with status ${child.status}`);
  let result;
  try { result = JSON.parse(child.stdout); }
  catch { fail('agy did not return a JSON result'); }
  if (result.status !== 'SUCCESS') fail(`agy result status: ${result.status || 'missing'}`);
}

if (require.main === module) {
  try { main(); }
  catch (error) { process.stderr.write(`Soko role run failed: ${error.message}\n`); process.exitCode = 1; }
}

module.exports = { validateRunMode, settingsFor, validateMcpConfig, validateLocalConfigPaths, validateAgentScope };
