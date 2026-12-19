// npm run build:desktop && xvfb-run -a node tests/test_activity_board.cjs
// Exercise the built settings UI against isolated local fixtures.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { setTimeout: wait } = require('node:timers/promises');
const desktop = path.resolve(__dirname, '../apps/desktop');

function fixture() {
  localStorage.setItem('soko_settings_initial_tab', 'swarm');
  window.WebSocket = class {
    static OPEN = 1;
    readyState = 0;
  };
  window.electronAPI = { getVersion: async () => 'test', closeSettings: () => {} };
  const now = Date.now();
  const session = (sessionId, agent, status, taskSummary, detail, tokensUsed, options) => ({
    sessionId,
    agent,
    name: agent,
    workspaceName: 'soko',
    workspace: '/projects/soko',
    status,
    taskSummary,
    detail,
    tokensUsed,
    mtimeMs: now,
    ...options,
  });
  window.sessions = [
    session(
      'codex-923bbaf1',
      'codex',
      'working',
      'Refine desktop media controls',
      'Checking the Firefox playback state',
      32710,
      { model: 'GPT-5' },
    ),
    session('codex-33bf295a', 'codex', 'completed', 'Test the keyboard shortcuts', 'All 12 checks passed', 4822, {
      isSubagent: true,
      parentSessionId: 'codex-923bbaf1',
    }),
    session('claude-5e31529c', 'claude', 'waiting', 'Review notification permissions', 'Waiting for approval', 10993),
    session('agy-438abbef', 'antigravity', 'thinking', 'Tune the mascot animations', 'Planning idle transitions', 952, {
      workspace: '/experiments/soko',
    }),
  ];
  window.fetch = async (url) => {
    if (url.includes('/api/agent/sessions')) return Response.json({ success: true, sessions: window.sessions });
    if (url.includes('/api/agent/transcript')) {
      if (window.failHistory) return Response.json({ success: false });
      const row = sessions.find((s) => url.includes(s.sessionId));
      return Response.json({
        success: true,
        turns: [
          {
            id: 'turn',
            stepIndex: 0,
            userInput: row.taskSummary,
            timestamp: now,
            responses: [],
            thinking: [],
            toolCalls: [],
            status: row.status === 'completed' ? 'completed' : 'running',
            activity: [
              { text: 'Opened project files', timestamp: now - 3500 },
              { text: row.detail, timestamp: now },
            ],
          },
        ],
      });
    }
    return new Response(null, { status: 503 });
  };
  window.click = (selector) => document.querySelector(selector).click();
  window.choose = (selector, value) => {
    const el = document.querySelector(selector);
    el.value = value;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
}

async function exercise() {
  const { app, BrowserWindow } = require('electron');
  const dir = process.argv.at(-1);
  app.disableHardwareAcceleration();
  app.setPath('userData', dir);
  if (process.env.SOKO_TEST_REDUCED) app.commandLine.appendSwitch('force-prefers-reduced-motion');
  await app.whenReady();
  const win = new BrowserWindow({
    width: 980,
    height: 700,
    frame: false,
    webPreferences: { backgroundThrottling: false },
  });
  const web = win.webContents;
  const errors = [];
  web.session.webRequest.onBeforeRequest((d, cb) =>
    cb({ cancel: !d.url.startsWith('file:') && !d.url.startsWith('data:') }),
  );
  web.on('console-message', (d) => {
    if (d.level === 'error' && !d.message.includes('ERR_BLOCKED_BY_CLIENT')) errors.push(d.message);
  });
  const js = (code) => web.executeJavaScript(code);
  const expect = async (code) => {
    for (let i = 0; i < 90; i++) {
      if (await js(code)) return;
      await wait(50);
    }
    assert.fail([code, ...errors, await js('document.body.innerText')].join('\n'));
  };
  const capture = async (name) => {
    await wait(330);
    if (process.env.SOKO_ACTIVITY_SCREENSHOTS)
      fs.writeFileSync(
        path.join(process.env.SOKO_ACTIVITY_SCREENSHOTS, name + '.png'),
        (await web.capturePage()).toPNG(),
      );
    assert.equal(
      await js(
        "Array.from(document.querySelectorAll('.agent-activity,.activity-projects,.activity-details-body')).every(el=>el.scrollWidth<=el.clientWidth+1)",
      ),
      true,
      name,
    );
  };
  const escape = () => {
    for (const type of ['keyDown', 'keyUp']) web.sendInputEvent({ type, keyCode: 'Escape' });
  };
  await win.loadFile(path.join(dir, 'index.html'), { hash: 'settings' });
  await expect("document.querySelectorAll('.activity-agent-card').length===4");
  assert.equal(await js("document.querySelectorAll('.activity-project').length"), 2);
  assert.equal(
    await js("getComputedStyle(document.querySelector('.activity-bars i')).animationName"),
    process.env.SOKO_TEST_REDUCED ? 'none' : 'activity-pulse',
  );
  await capture('overview');
  await js("click('[data-agent=codex-923bbaf1]')");
  await expect("document.querySelector('dialog[open] .activity-details')");
  await capture('inspector');
  for (const type of ['keyDown', 'keyUp']) web.sendInputEvent({ type, keyCode: '1' });
  await wait(60);
  assert(await js("!!document.querySelector('dialog[open] .activity-details')"));
  await js("click('.activity-relative')");
  await expect("document.querySelector('.activity-details h3')?.innerText.includes('keyboard')");
  escape();
  await expect("!document.querySelector('dialog[open]')");
  await js("click('[data-filter=attention]')");
  await expect("document.querySelectorAll('.activity-agent-card').length===1");
  await js("choose('.activity-filters select','codex')");
  await expect("document.body.innerText.includes('No matching agents')");
  await js("click('.activity-empty button')");
  await expect("document.querySelectorAll('.activity-agent-card').length===4");
  await js("document.querySelector('.activity-search input').focus()");
  await web.insertText('firefox');
  await expect("document.querySelectorAll('.activity-agent-card').length===1");
  escape();
  await expect("document.querySelectorAll('.activity-agent-card').length===4");
  await js(`click('[aria-label="Open activity event log"]')`);
  await expect("document.querySelector('.activity-log[open]')");
  escape();
  await expect("!document.querySelector('dialog[open]')");
  await js(`click('[aria-label="Pause monitoring"]')`);
  await expect("document.querySelector('.agent-activity').dataset.paused==='true'");
  win.setContentSize(800, 550);
  await capture('compact');
  await js("window.failHistory=true;click('.activity-mode-switch button:last-child')");
  await expect("document.body.innerText.includes('Could not load this session')");
  await js("window.failHistory=false;click('.activity-empty button')");
  await expect("document.querySelector('.activity-session-select') && !document.querySelector('.activity-empty')");
  await expect("document.querySelector('.activity-history-header')");
  await capture('history');
  await js("choose('.activity-session-select','codex-923bbaf1')");
  await expect("document.querySelector('.activity-history h3')?.innerText.includes('1')");
  await js("click('.activity-map-switch')");
  await expect("document.body.innerText.toLowerCase().includes('1 child session')");
  await js("document.querySelector('.activity-search input').focus()");
  await web.insertText('keyboard');
  await expect("document.querySelectorAll('.activity-agent-card').length===1");
  await js("click('.activity-agent-card')");
  await expect("document.querySelector('.activity-history-header')?.innerText.includes('keyboard')");
  await js("click('.activity-map-switch')");
  await expect("document.body.innerText.toLowerCase().includes('0 child sessions')");
  await capture('map');
  await js("click('.activity-mode-switch button:first-child')");
  await expect("document.querySelectorAll('.activity-agent-card').length===4");
  await js(`click('[aria-label="Resume monitoring"]')`);
  win.setContentSize(1420, 800);
  await wait(250);
  await js("click('[data-agent=codex-923bbaf1]')");
  await expect("document.querySelector('.activity-inspector-dock .activity-details')");
  await capture('docked');
  await js('window.sessions=[]');
  await expect("document.body.innerText.includes('No agents running') && !document.querySelector('.activity-details')");
  await capture('empty');
  assert.deepEqual(errors, []);
  console.log(
    'Agent activity passed at 800, 980 and 1420 px. Filters, search, inspector, history, pause and stale selection verified.',
  );
}

if (process.versions.electron) {
  const { app } = require('electron');
  exercise().then(
    () => app.exit(0),
    (e) => {
      console.error(e);
      app.exit(1);
    },
  );
} else {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'soko-activity-ui-'));
  try {
    fs.cpSync(path.join(desktop, 'dist'), dir, { recursive: true });
    const file = path.join(dir, 'index.html');
    fs.writeFileSync(
      file,
      fs.readFileSync(file, 'utf8').replace('</head>', `<script>(${fixture.toString()})()</script></head>`),
    );
    const flags = process.platform === 'linux' ? ['--ozone-platform=x11'] : [];
    const r = spawnSync(require(path.join(desktop, 'node_modules/electron')), [...flags, __filename, dir], {
      stdio: 'inherit',
      timeout: 60000,
    });
    if (r.error) throw r.error;
    assert.equal(r.status, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
