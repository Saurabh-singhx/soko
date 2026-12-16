#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const { send } = require('./client.cjs');

const SERVER_NAME = 'soko-github';
const PROTOCOL_VERSION = '2025-06-18';
const SUPPORTED_PROTOCOLS = new Set(['2024-11-05', '2025-03-26', '2025-06-18', '2025-11-25']);
const ROLES = Object.freeze({
  'issue-writer': { user: 'soko-issue', operation: 'issue.create', tool: 'create_issue', fields: { title: 'string', body: 'string' } },
  'pr-author': { user: 'soko-author', operation: 'pr.create', tool: 'create_draft_pr', fields: { title: 'string', body: 'string', head: 'string' } },
  'pr-reviewer': { user: 'soko-review', operation: 'review.submit', tool: 'submit_review', fields: { number: 'integer', sha: 'string', body: 'string', event: 'string' } },
});

function fail(message) { throw new Error(message); }
function object(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function policy(role) { const value = ROLES[role]; if (!value) fail('unsupported role'); return value; }
function validateArguments(role, tool, args) {
  const selected = policy(role);
  if (tool === 'capabilities') {
    if (!object(args) || Object.keys(args).length !== 0) fail('capabilities takes no arguments');
    return { operation: 'broker.capabilities', data: {} };
  }
  if (tool !== selected.tool) fail('tool denied for role');
  if (!object(args) || Object.keys(args).sort().join(',') !== Object.keys(selected.fields).sort().join(',')) fail('tool arguments must contain exactly the required fields');
  for (const [key, type] of Object.entries(selected.fields)) {
    const value = args[key];
    if (type === 'integer') {
      if (!Number.isSafeInteger(value) || value < 1) fail(`invalid ${key}`);
    } else if (typeof value !== 'string' || !value.trim()) fail(`invalid ${key}`);
  }
  if (args.title && args.title.length > 200) fail('title too long');
  if (args.body && args.body.length > 30000) fail('body too long');
  if (role === 'pr-author' && (args.head.length > 100 || !/^(feat|fix|docs|test|ci|chore|refactor|perf|build|security)\/[a-z0-9][a-z0-9._-]*$/.test(args.head))) fail('invalid PR branch');
  if (role === 'pr-reviewer' && !['COMMENT', 'REQUEST_CHANGES'].includes(args.event)) fail('review event denied');
  if (role === 'pr-reviewer' && !/^[0-9a-f]{40}$/.test(args.sha)) fail('invalid head SHA');
  return { operation: selected.operation, data: args };
}

function toolList(role) {
  const selected = policy(role);
  const properties = {};
  for (const [name, type] of Object.entries(selected.fields)) properties[name] = {
    type,
    ...(name === 'title' ? { minLength: 1, maxLength: 200 } : {}),
    ...(name === 'body' ? { minLength: 1, maxLength: 30000 } : {}),
    ...(name === 'head' ? { pattern: '^(feat|fix|docs|test|ci|chore|refactor|perf|build|security)/[a-z0-9][a-z0-9._-]*$', maxLength: 100 } : {}),
    ...(name === 'sha' ? { pattern: '^[0-9a-f]{40}$' } : {}),
    ...(name === 'event' ? { enum: ['COMMENT', 'REQUEST_CHANGES'] } : {}),
    ...(name === 'number' ? { minimum: 1 } : {}),
  };
  return [
    { name: 'capabilities', description: 'Read this socket role and its enabled GitHub operations without changing GitHub.', inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true } },
    { name: selected.tool, description: `Submit only ${selected.operation} through the isolated Soko GitHub broker. Use this only for an owner-authorized task.`, inputSchema: { type: 'object', properties, required: Object.keys(selected.fields), additionalProperties: false }, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true } },
  ];
}

async function handleMessage(message, context) {
  if (!object(message) || message.jsonrpc !== '2.0') return { jsonrpc: '2.0', id: message?.id ?? null, error: { code: -32600, message: 'invalid request' } };
  const { id, method } = message;
  if (id === undefined) return undefined;
  const result = value => ({ jsonrpc: '2.0', id, result: value });
  const error = (code, text) => ({ jsonrpc: '2.0', id, error: { code, message: text } });
  if (method === 'initialize') {
    if (typeof message.params?.protocolVersion !== 'string') return error(-32602, 'protocol version is required');
    return result({ protocolVersion: SUPPORTED_PROTOCOLS.has(message.params.protocolVersion) ? message.params.protocolVersion : PROTOCOL_VERSION, capabilities: { tools: {} }, serverInfo: { name: SERVER_NAME, version: '1.0.0' } });
  }
  if (method === 'ping') return result({});
  if (method === 'tools/list') return result({ tools: toolList(context.role) });
  if (method !== 'tools/call') return error(-32601, 'method not found');
  const params = message.params;
  if (!object(params) || typeof params.name !== 'string') return error(-32602, 'invalid tool call');
  let request;
  try { request = validateArguments(context.role, params.name, params.arguments ?? {}); }
  catch (cause) { return error(-32602, cause.message); }
  if (request.operation !== 'broker.capabilities') return error(-32602, 'model-backed broker mutations are disabled while the runtime tool-control gate is open');
  try {
    const response = await context.send(context.socketPath, JSON.stringify(request));
    return result({ content: [{ type: 'text', text: JSON.stringify(response) }] });
  } catch (cause) {
    return result({ content: [{ type: 'text', text: `Broker request failed: ${cause.message}` }], isError: true });
  }
}

async function serve(context, input = process.stdin, output = process.stdout) {
  for await (const line of readline.createInterface({ input, crlfDelay: Infinity })) {
    if (Buffer.byteLength(line) > 65536) { output.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'request too large' } })}\n`); continue; }
    let message;
    try { message = JSON.parse(line); }
    catch { output.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } })}\n`); continue; }
    const response = await handleMessage(message, context);
    if (response) output.write(`${JSON.stringify(response)}\n`);
  }
}

async function main() {
  const role = process.argv[2];
  const selected = policy(role);
  if (process.argv.length !== 3 || process.getuid() === 0 || require('node:os').userInfo().username !== selected.user) fail('run under the matching non-root role account');
  const socketPath = process.env.SOKO_GITHUB_BROKER_SOCKET;
  if (!socketPath || path.basename(socketPath) !== `${role}.sock`) fail('matching broker socket is required');
  const socket = fs.lstatSync(socketPath);
  const socketDir = fs.lstatSync(path.dirname(socketPath));
  if (socket.isSymbolicLink() || !socket.isSocket() || (socket.mode & 0o777) !== 0o660 || socket.gid !== process.getgid() || socket.uid === process.getuid() || !socketDir.isDirectory() || socketDir.isSymbolicLink() || (socketDir.mode & 0o777) !== 0o711 || socketDir.uid !== socket.uid) fail('matching broker-owned socket and directory are required');
  const capabilities = await send(socketPath, JSON.stringify({ operation: 'broker.capabilities', data: {} }));
  if (capabilities.role !== role || !capabilities.operations.includes(selected.operation)) fail('broker role or operation mismatch');
  await serve({ role, socketPath, send });
}

if (require.main === module) main().catch(error => { process.stderr.write(`Soko role MCP failed: ${error.message}\n`); process.exitCode = 1; });

module.exports = { SERVER_NAME, ROLES, policy, validateArguments, toolList, handleMessage, serve };
