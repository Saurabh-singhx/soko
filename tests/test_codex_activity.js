const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { parseCodexActivity, readCodexActivityTail } = require('../scripts/codex_activity');

const event = (type, extra = {}) => ({ type: 'event_msg', payload: { type, ...extra } });
const message = (role, text) => ({ type: 'response_item', payload: {
  type: 'message', role, content: [{ type: role === 'user' ? 'input_text' : 'output_text', text }],
} });
const rollout = (items) => items.map((item) => JSON.stringify(item)).join('\n') + '\n';

const firstTurn = [
  { type: 'session_meta', payload: { cwd: '/work/soko' } },
  event('task_started'), message('user', 'Fix the search screen'),
  message('assistant', 'I am checking the search UI'),
  event('task_complete'),
];
const secondTurn = [event('task_started'), message('user', 'Fix the Codex island text')];

let activity = parseCodexActivity(rollout([...firstTurn, ...secondTurn]));
assert.equal(activity.isDone, false, 'old completion does not finish the new turn');
assert.equal(activity.taskSummary, 'Fix the Codex island text');
assert.equal(activity.detail, 'Working on: Fix the Codex island text');
assert.equal(activity.cwd, '/work/soko');

activity = parseCodexActivity(rollout([...firstTurn, ...secondTurn,
  message('assistant', 'I am tracing the rollout records'),
  { type: 'response_item', payload: { type: 'custom_tool_call', name: 'exec' } },
  event('token_count', { info: { total_token_usage: { total_tokens: 4210 } } }),
]));
assert.equal(activity.detail, 'I am tracing the rollout records');
assert.equal(activity.tokensUsed, 4210);
assert.equal(activity.taskSummary, 'Fix the Codex island text');

activity = parseCodexActivity(rollout([...firstTurn, ...secondTurn,
  message('assistant', 'I am tracing the rollout records'), event('task_complete'),
]));
assert.equal(activity.isDone, true);
assert.equal(activity.taskSummary, 'Fix the Codex island text');

activity = parseCodexActivity(rollout([...firstTurn, ...secondTurn,
  event('task_complete'), event('task_started'), message('user', 'Third distinct turn'),
]));
assert.equal(activity.isDone, false);
assert.equal(activity.taskSummary, 'Third distinct turn');

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'soko-codex-'));
try {
  const file = path.join(temp, 'rollout.jsonl');
  const longTurn = rollout([...firstTurn, ...secondTurn,
    { type: 'response_item', payload: { type: 'function_call_output', output: 'x'.repeat(100000) } },
    message('assistant', 'Checking the current turn'),
  ]);
  fs.writeFileSync(file, longTurn);
  activity = parseCodexActivity(readCodexActivityTail(file, Buffer.byteLength(longTurn)));
  assert.equal(activity.taskSummary, 'Fix the Codex island text');
  assert.equal(activity.detail, 'Checking the current turn');
  assert.equal(activity.isDone, false);
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}

console.log('Codex activity turn parsing passed.');

activity = parseCodexActivity(rollout([...secondTurn,
  event('agent_message', { message: 'Checking the startup registration.' }),
]));
assert.equal(activity.detail, 'Checking the startup registration.');
activity = parseCodexActivity(rollout([...secondTurn,
  { type: 'response_item', payload: { type: 'function_call', name: 'exec_command', arguments: JSON.stringify({ cmd: 'npm test' }) } },
]));
assert.equal(activity.detail, '$ npm test');
activity = parseCodexActivity(rollout([...secondTurn,
  { type: 'response_item', payload: { type: 'custom_tool_call', name: 'exec', input: 'await tools.exec_command({cmd: "git status"});' } },
]));
assert.equal(activity.detail, '$ git status');
activity = parseCodexActivity(rollout([...secondTurn,
  event('task_complete', { last_agent_message: 'Fixed startup registration. Tests pass.' }),
  { type: 'response_item', payload: { type: 'function_call_output', output: 'irrelevant output' } },
]));
assert.equal(activity.isDone, true);
assert.equal(activity.detail, 'Fixed startup registration. Tests pass.');
assert.equal(activity.finalMessage, activity.detail);
console.log('Codex island commentary, command, wrapper, and completion text passed.');

// Exercise the production scan block that supplies AGENT_ACTIVITY_STATUS to the
// island, not the separate dashboard transcript endpoint.
const vm = require('node:vm');
const bridgeSource = fs.readFileSync(path.join(__dirname, '../scripts/soko_bridge.js'), 'utf8');
const scanSource = bridgeSource.slice(bridgeSource.indexOf('  // 2. OpenAI Codex Sessions Scan'), bridgeSource.indexOf('  // 3. Anthropic Claude Sessions Scan'));
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'soko-island-scan-'));
try {
  const dir = path.join(home, '.codex/sessions');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'rollout-island.jsonl');
  const registry = new Map();
  const context = { fs, path, home, Buffer, __dirname: path.join(__dirname, "../scripts"), now: Date.now(), process, agentSessionRegistry: registry,
    codexActivityCache: new Map(), parseCodexActivity, readCodexActivityTail, AGENT_COMPLETION_RETENTION_MS: 60000 };
  const scan = records => {
    fs.writeFileSync(file, rollout(records));
    context.codexActivityCache.clear();
    context.now = Date.now();
    vm.runInNewContext(scanSource, context);
    return registry.get('codex:island');
  };
  let session = scan([...secondTurn, event('agent_message', { message: 'Checking the login configuration.' })]);
  assert.equal(session.detail, 'Checking the login configuration.');
  assert.equal(session.status, 'working');
  session = scan([...secondTurn, {type:'response_item',payload:{type:'function_call',name:'exec_command',arguments:'{"cmd":"npm test"}'}}]);
  assert.equal(session.detail, '$ npm test');
  fs.utimesSync(file, new Date(), new Date(Date.now() - 15000));
  context.codexActivityCache.clear();
  vm.runInNewContext(scanSource, context);
  assert.equal(registry.get('codex:island').status, 'working', 'quiet commands must not become completed after eight seconds');
  session = scan([...secondTurn, event('task_complete', {last_agent_message:'Updated startup handling and verified tests.'})]);
  assert.equal(session.status, 'completed');
  assert.equal(session.message, 'Updated startup handling and verified tests.');
  assert.notEqual(session.message, session.taskSummary);
} finally { fs.rmSync(home, {recursive:true,force:true}); }
console.log('Production island watcher supplies live commentary, commands and AI completion text.');
