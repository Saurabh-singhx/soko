// Run from the repository root with node tests/test_island_renderer.cjs (xvfb-run -a on headless Linux).
// Build the actual renderer with a local event fixture. No Soko daemon, OS settings, or user profile.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const { spawnSync } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const desktop = path.resolve(__dirname, '../apps/desktop');
const fromDesktop = createRequire(path.join(desktop, 'package.json'));

async function run() {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'soko-render-'));
  try {
    process.chdir(desktop);
    const vite = path.dirname(fromDesktop.resolve('vite/package.json'));
    const { build } = await import(require('node:url').pathToFileURL(path.join(vite, 'dist/node/index.js')).href);
    await build({
      logLevel: 'error',
      build: { outDir: dir, minify: false },
      plugins: [
        {
          name: 'island-test',
          transformIndexHtml: {
            order: 'pre',
            handler: (html) =>
              html.replace(
                '</head>',
                `
            <script>
              window.WebSocket = class { static OPEN = 1; readyState = 0; };
              window.fetch = async () => new Response(null, {status: 503});
              window.sizes = [];
              window.electronAPI = {
                setWindowSize: (width, height) => {
                  sizes.push([width, height]);
                  console.info('resize:' + JSON.stringify([width, height]));
                },
                getVersion: async () => 'test',
              };
            </script>
            <script type="module">
              import { connectionService as service } from '/src/services/connection.ts';
              window.emit = (name, value) => {
                if (name === 'agentActivity') service.agentActivity = value;
                service[name + 'Listeners'].forEach(listener => listener(value));
              };
            </script></head>`,
              ),
          },
        },
      ],
    });
    const result = spawnSync(fromDesktop('electron'), [__filename, dir], { stdio: 'inherit', timeout: 60000 });
    if (result.error) throw result.error;
    assert.equal(result.status, 0, 'Electron island test failed');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function exercise(app, BrowserWindow) {
  const dir = process.argv[2];
  if (process.env.SOKO_TEST_REDUCED) app.commandLine.appendSwitch('force-prefers-reduced-motion');
  app.setPath('userData', dir);
  await app.whenReady();
  const win = new BrowserWindow({
    show: true,
    x: 0,
    y: 0,
    frame: false,
    width: 380,
    height: 70,
    webPreferences: { backgroundThrottling: false, partition: 'island-test' },
  });
  const web = win.webContents;
  web.session.webRequest.onBeforeRequest((details, cb) =>
    cb({ cancel: !details.url.startsWith('file:') && !details.url.startsWith('data:') }),
  );
  const errors = [];
  web.on('console-message', (details) => {
    if (details.message.startsWith('resize:')) win.setContentSize(...JSON.parse(details.message.slice(7)));
    if (details.level === 'error' && !/ERR_BLOCKED_BY_CLIENT/.test(details.message)) errors.push(details.message);
  });
  const js = (code) => web.executeJavaScript(code);
  const check = async (scene, text = '') => {
    await delay(580);
    const size = await js('sizes.at(-1)');
    assert.deepEqual(win.getContentSize(), size);
    for (let attempt = 0; attempt < 30; attempt++) {
      const viewport = await js('[innerWidth,innerHeight]');
      if (viewport.every((value, i) => value === size[i])) break;
      await delay(80);
    }
    assert.deepEqual(await js('[innerWidth,innerHeight]'), size);
    const state = await js(`(() => {
      const el = document.querySelector('.island-shell');
      const box = el.getBoundingClientRect();
      const hub = document.querySelector('.soko-hub');
      return [el.dataset.scene, document.body.innerText, box.bottom <= innerHeight + 1 &&
        box.left >= -1 && box.right <= innerWidth + 1 && (!hub || hub.getBoundingClientRect().bottom <= innerHeight)];
    })()`);
    assert.equal(state[0], scene);
    assert.ok(state[1].includes(text), JSON.stringify(state));
    if (!state[2])
      console.log(
        size,
        win.getContentSize(),
        await js(
          '[innerWidth, innerHeight, ...Array.from(document.querySelectorAll(".island-shell,.soko-hub"),n=>n.getBoundingClientRect().toJSON())]',
        ),
      );
    assert.ok(state[2], 'Clipped ' + scene);
    console.log('Passed', scene, text, size);
  };
  await win.loadFile(path.join(dir, 'index.html'));
  await js(`
    window.agent = {agent:'codex', name:'Codex', sessionId:'a', status:'working', detail:'Checking files', workspaceName:'soko'};
    window.multi = {...agent, activeCount:2, activeSessions:[agent, {...agent, sessionId:'b', name:'Claude', agent:'claude'}]};
    window.click = selector => document.querySelector(selector).click();
    window.escapeKey = () => dispatchEvent(new KeyboardEvent('keydown', {key:'Escape'}));
    window.notify = id => emit('notification', {id, title:id, appName:'Mail', packageName:'test', body:'A long line. '.repeat(100), isTaskDone:true});
    void 0;
  `);
  await check('status', 'Soko');
  await js("click('.island-mascot')");
  await check('status', 'Tokens today');
  await js("click('.hub-views button:nth-of-type(3)')");
  await check('status', 'Local bridge');
  await js("click('.hub-views button:nth-of-type(2)')");
  await check('status', 'Preview');
  await js('click(\'[title="Preview mascot now"]\')');
  await check('sleep');
  await js("emit('agentActivity', multi)");
  await check('agent', 'Codex');
  const reduced = await js("matchMedia('(prefers-reduced-motion: reduce)').matches");
  if (process.env.SOKO_TEST_REDUCED) assert.ok(reduced, 'Expected reduced motion');
  // A streaming status update must not postpone every carousel tick.
  await js("window.stream = setInterval(() => emit('agentActivity', structuredClone(multi)), 120)");
  await delay(4400);
  await js('clearInterval(stream)');
  await check('agent', reduced ? 'Codex' : 'Claude');
  await js("click('.island-switch')");
  await check('agent', reduced ? 'Claude' : 'Codex');
  await js("click('.island-mascot')");
  await check('agent', 'On island');
  await js("click('.hub-page [aria-pressed=false]')");
  await delay(300);
  assert.equal(await js("document.querySelector('.island-task').innerText.split('\\n')[0]"), reduced ? "Codex" : "Claude");
  await js("escapeKey()");
  await js("emit('agentActivity', {...agent, status:'completed', tokensUsed:14300, message:'All checks passed'})");
  await check('done', '14.3k tokens');
  await js(
    "emit('agentActivity', agent); emit('agentActivity', null); emit('audioStatus', {isPlaying:true, title:'Night drive'})",
  );
  await check('audio', 'Night drive');
  await js("emit('audioStatus', {isPlaying:false})");
  await check('audio', 'Paused');
  await js("notify('First'); notify('Second')");
  await check('notification', 'First');
  assert.ok(
    await js(`(() => {
    const body = document.querySelector('.island-body .overflow-y-auto');
    body.scrollTop = body.scrollHeight;
    return body.scrollTop > 0 && body.getBoundingClientRect().bottom < document.querySelector('.island-shell').getBoundingClientRect().bottom;
  })()`),
    'Long messages must scroll inside the pill',
  );
  await js('escapeKey()');
  await check('notification', 'Second');
  await js('escapeKey()');
  await check('audio');
  await js(
    "emit('transfer', {id:'file', filename:'build.log', status:'active', bytesDownloaded:256,totalBytes:1024, speedBytesPerSec:100, percentage:25})",
  );
  await check('transfer', '25%');
  await js('click(\'[title="Cancel file transfer"]\')');
  await check('transfer', 'Cancelled');
  await js("emit('cli', {status:'running', title:'Build', output:'line 1\\nline 2'})");
  await delay(2300);
  await check('cli', 'Build');
  await js("click('.island-mascot'); dispatchEvent(new Event('soko:preview-mascot-mode'))");
  await check('sleep');
  await js("dispatchEvent(new Event('soko:wake-to-normal-mode'))");
  await delay(2800); // Paused controls persist for 10 seconds.
  await check('status');
  assert.deepEqual(errors, []);
}

if (process.versions.electron) {
  const { app, BrowserWindow } = require('electron');
  exercise(app, BrowserWindow).then(
    () => app.exit(0),
    (err) => {
      console.error(err);
      app.exit(1);
    },
  );
} else {
  run().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
