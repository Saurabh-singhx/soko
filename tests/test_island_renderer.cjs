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
                closeSettings: () => {},
              };
            </script>
            <script type="module">
              import { connectionService as service } from '/src/services/connection.ts';
              window.service = service;
              window.audio = payload => service.handleInboundPacket({magic:'SK',packetType:'AUDIO_STATUS', payload});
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
    // Choose X11 before Electron initializes the display on a Wayland host.
    const flags = process.platform === 'linux' && process.env.DISPLAY ? ['--ozone-platform=x11'] : [];
    const result = spawnSync(fromDesktop('electron'), [...flags, __filename, dir], {
      stdio: 'inherit', timeout: 100000,
    });
    if (result.error) throw result.error;
    assert.equal(result.status, 0, 'Electron island test failed');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function exercise(app, BrowserWindow) {
  const dir = process.argv.at(-1);
  if (process.env.SOKO_TEST_REDUCED) app.commandLine.appendSwitch('force-prefers-reduced-motion');
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
  app.commandLine.appendSwitch('disable-renderer-backgrounding');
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
    // A shrinking island may request a second size while the OS is still resizing.
    let size, state;
    for (let attempt = 0; attempt < 30; attempt++) {
      size = await js('sizes.at(-1)');
      const viewport = await js('[innerWidth,innerHeight]');
      state = await js(`(() => {
        const el = document.querySelector('.island-shell');
        const box = el.getBoundingClientRect();
        const hub = document.querySelector('.soko-hub');
        return [el.dataset.scene, document.body.innerText, box.bottom <= innerHeight + 1 &&
          box.left >= -1 && box.right <= innerWidth + 1 && (!hub || hub.getBoundingClientRect().bottom <= innerHeight)];
      })()`);
      const content = win.getContentSize();
      if (state[0] === scene && state[1].includes(text) && state[2] &&
        size?.every((value, i) => value === viewport[i] && value === content[i])) break;
      await delay(80);
    }
    assert.deepEqual(win.getContentSize(), size);
    assert.deepEqual(await js('[innerWidth,innerHeight]'), size);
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
    window.agent = {agent:'codex', name:'Codex', sessionId:'a', status:'working', detail:'Checking the island layout', workspaceName:'soko', tokensUsed:12650};
    window.multi = {...agent, activeCount:2, activeSessions:[agent, {...agent, sessionId:'b', name:'Claude', agent:'claude', status:'thinking', detail:'Planning the next test', tokensUsed:8340}]};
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
  // Observe an actual lid closure while status packets keep arriving.
  await js(`window.blinked = false;
    window.lidObserver = new MutationObserver(() => {
      if (document.querySelector('.island-mascot ellipse[opacity="0"]')) window.blinked = true;
    });
    lidObserver.observe(document.querySelector('.island-mascot'), {attributes: true, subtree: true, attributeFilter: ['opacity']})`);
  const reduced = await js("matchMedia('(prefers-reduced-motion: reduce)').matches");
  if (process.env.SOKO_TEST_REDUCED) assert.ok(reduced, 'Expected reduced motion');
  // A streaming status update must not postpone every carousel tick.
  await js("window.stream = setInterval(() => emit('agentActivity', structuredClone(multi)), 120)");
  await delay(4400);
  await js('clearInterval(stream); lidObserver.disconnect()');
  assert.equal(await js('blinked'), !reduced, 'Blink timing should survive streaming updates');
  await check('agent', reduced ? 'Codex' : 'Claude');
  await js("click('.island-switch')");
  await check('agent', reduced ? 'Claude' : 'Codex');
  await js("click('.island-mascot')");
  await check('agent', 'On island');
  await js("click('.hub-session[data-focused=false]')");
  await delay(300);
  assert.equal(await js("document.querySelector('.island-task').innerText.split('\\n')[0]"), reduced ? "Codex" : "Claude");
  const pinnedName = reduced ? 'Codex' : 'Claude';
  await check('agent', 'Pinned');
  assert.ok(await js(`document.querySelector('.hub-session:last-child').getBoundingClientRect().bottom <=
    document.querySelector('.hub-page').getBoundingClientRect().bottom`), 'Two sessions should fit before scrolling');
  if (process.env.SOKO_ACTIVITY_SCREENSHOT) {
    fs.writeFileSync(process.env.SOKO_ACTIVITY_SCREENSHOT, (await web.capturePage()).toPNG());
  }
  await js(`
    window.finished = {...agent, name:'Old task', status:'completed', sessionId:'c', message:'Earlier result'};
    emit('agentActivity', {...finished, activeSessions:[finished, ...[...multi.activeSessions].reverse()]});
  `);
  await delay(340);
  assert.equal(await js("document.querySelector('.island-agent-name').innerText"), pinnedName);
  assert.equal(await js("document.querySelector('.island-switch').innerText.trim()"), reduced ? '1 / 2' : '2 / 2');
  assert.equal(await js("document.querySelector('.hub-session[aria-pressed=true] strong').innerText"), pinnedName);
  assert.equal(await js("document.querySelector('.hub-session[data-status=completed]').disabled"), true);
  await js("escapeKey()");
  await js(`
    window.waiting = {...agent, status:'waiting', detail:'Approve deployment'};
    emit('agentActivity', {...finished, activeSessions:[finished, waiting]});
  `);
  await check('agent', 'Approve deployment');
  assert.equal(await js("document.querySelector('.island-switch')"), null);
  assert.equal(await js("document.querySelector('.island-task-state').innerText"), 'Waiting');
  await js("emit('agentActivity', {...agent, status:'completed', tokensUsed:14300, message:'All checks passed'})");
  await check('done', '14.3k tokens');
  await js(`
    emit('agentActivity', agent);
    emit('agentActivity', null);
    window.track = {playerId:':1.84', playbackStatus:'playing', title:'Night drive', activeApp:'Firefox',
      canGoPrevious:false, canGoNext:true, canPause:true, canPlay:true};
    window.commands = [];
    window.fetch = async (url, options) => {
      if (url.endsWith('/api/audio/status')) return new Promise(resolve => {
        window.finishSnapshot = () => resolve(Response.json(track));
      });
      if (!url.endsWith('/api/audio/control')) return new Response(null,{status:503});
      commands.push(JSON.parse(options.body));
      return Response.json({success:true});
    };
    audio(track);
  `);
  await check('audio', 'Night drive');
  assert.equal(await js("!!document.querySelector('[data-attention=music]')"), true);
  for (const selector of ['.soko-music-bar', '.island-wave i']) {
    assert.equal(await js(`getComputedStyle(document.querySelector('${selector}')).animationName`),
      reduced ? 'none' : 'island-wave');
  }
  assert.equal(await js("!!document.querySelector('[data-control=prev]')"), false);
  await js("emit('agentActivity', {...finished, activeSessions:[finished]})");
  await check('audio', 'Night drive');
  await js("emit('agentActivity', agent);click('.island-mascot')");
  await check('agent', 'Tokens today');
  await js("click('.hub-views button:nth-of-type(2)')");
  await check('agent', 'Night drive');
  assert.equal(await js("!!document.querySelector('.hub-media [data-control=prev]')"), false);
  await js("click('.hub-media [data-control=pause]')");
  await js("audio({...track, playbackStatus:'paused'})");
  await check('agent', 'Resume Night drive');
  await js("click('[data-control=resume]')");
  assert.deepEqual(await js("commands"), ['pause', 'play'].map(action => ({action, playerId:':1.84'})));
  await js("commands.length=0; escapeKey(); audio(track);emit('agentActivity', null)");
  await check('audio', 'Night drive');
  await js("click('[data-control=next]')");
  await js("audio({...track,title:'Track two'})");
  await check('audio', 'Track two');
  await js("click('[data-control=pause]')");
  await js(`
    window.snapshot = service.fetchAudioStatus();
    audio({...track, playbackStatus:'paused', isStreamingToMobile:true});
    finishSnapshot();
    snapshot.then(() => {});
  `);
  await delay(350);
  assert.equal(await js("!!document.querySelector('.island-player,[data-attention=music],.island-wave')"), false);
  await check('status');
  await js("click('.island-mascot')");
  await check('status', 'Tokens today');
  await js("click('.hub-views button:nth-of-type(2)')");
  await check('status', 'Resume Night drive');
  await js("click('[data-control=resume]')");
  assert.deepEqual(await js("commands"), ['next', 'pause', 'play'].map(action => ({action,playerId:':1.84'})));
  await js("audio(track);escapeKey()");
  await check('audio', 'Night drive');
  await js("audio({...track, playbackStatus:'stopped', isPlaying:true})");
  await check('status');
  await js("audio(track)");
  await check('audio', 'Night drive');
  await js(`
    window.fetch = () => new Promise(resolve => window.resolveActivity = resolve);
    window.pendingActivity = service.fetchAgentActivity();
    service.ws.onclose();
    resolveActivity(Response.json({status:'working',sessionId:'old-session'}));
  `);
  assert.equal(await js("pendingActivity.then(() => service.getAgentActivity().status)"), 'idle');
  await check('status');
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
  await check('status');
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
  await check('status');
  const settings = new BrowserWindow({
    x: 300, y: 120, width: 800, height: 550, frame: false,
    webPreferences: { backgroundThrottling: false, partition: 'island-test' },
  });
  settings.webContents.on('console-message', (details) => {
    if (details.level === 'error' && !/ERR_BLOCKED_BY_CLIENT/.test(details.message)) errors.push(details.message);
  });
  const ui = (code) => settings.webContents.executeJavaScript(code);
  await js("localStorage.setItem('soko_settings_initial_tab','mascot')");
  await settings.loadFile(path.join(dir, 'index.html'), { hash: 'settings' });
  await delay(500);
  assert.equal(await ui("document.querySelector('main').ariaLabel"), 'Mascot & island');
  const modes = ['idle', 'thinking', 'working', 'music', 'happy', 'sleep'];
  for (const [index, mode] of modes.entries()) {
    await ui(`document.querySelectorAll('.preview-controls button')[${index}].click();
      document.dispatchEvent(new MouseEvent('mouseleave'))`);
    await delay(250);
    assert.equal(await ui("document.querySelector('.mascot-stage [data-attention]').dataset.attention"), mode);
    if (mode === 'music') {
      assert.equal(await ui("document.querySelector('.mascot-stage svg').animationsPaused()"), reduced);
    }
  }
  console.log('Passed all mascot previews', { reduced });
  await ui("document.querySelector('[title^=\"File transfers\"]').click()");
  await delay(250);
  assert.ok(await ui("document.body.innerText.includes('No transfer history yet')"));
  await ui("document.querySelector('[title^=Updates]').click()");
  await delay(250);
  assert.ok(await ui("document.body.innerText.includes('Could not check for updates')"));
  await ui("window.fetch = async () => Response.json({version:'9.0.0'}); document.querySelector('main .linear-button-primary').click()");
  await delay(250);
  assert.ok(await ui("document.body.innerText.includes('v9.0.0')"));
  await ui("document.querySelector('[title^=Mascot]').click()");
  await delay(250);
  settings.hide();
  win.show();
  win.focus();
  await delay(250);
  const attention = () => js("document.querySelector('.island-mascot [data-attention]').dataset.attention");
  const move = async (x) => {
    await js(`dispatchEvent(new PointerEvent('pointermove', {clientX:${x}, clientY:30}))`);
    web.invalidate();
    await delay(500);
    return js("document.querySelector('.island-mascot g[filter]').getCTM().e");
  };
  const left = await move(0);
  const right = await move(230);
  assert.equal(await attention(), reduced ? 'idle' : 'tracking');
  if (reduced) assert.equal(left, right);
  else assert.ok(right - left > 3, 'The eyes must turn toward the pointer');
  for (const enabled of [false, true]) {
    await ui("document.querySelector('.mascot-tracking button').click()");
    await delay(180);
    await move(220);
    assert.equal(await attention(), enabled && !reduced ? 'tracking' : 'idle');
  }
  await ui('document.querySelector(\'[title*="preview enlarged"]\').click()');
  await check('sleep');
  assert.deepEqual(await ui('sizes'), [], 'Settings must never issue island resize requests');
  settings.destroy();
  await js("emit('agentActivity', {...agent, status:'waiting'})");
  await check('agent', 'Codex');
  assert.equal(await attention(), 'waiting');
  console.log('Passed gaze, cross-window settings, sleep and wake');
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
