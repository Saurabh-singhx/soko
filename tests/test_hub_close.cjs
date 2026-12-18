// Linux integration test. Run "npm run build:desktop && node tests/test_hub_close.cjs".
// A private Xvfb display confines all native pointer events to the two test windows.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const desktop = path.resolve(__dirname, '../apps/desktop');

async function exercise() {
  const { app, BrowserWindow, ipcMain } = require('electron');
  assert.equal(process.env.XAUTHORITY, path.join(process.argv.at(-1), 'Xauthority'));
  app.commandLine.appendSwitch('force-device-scale-factor', '1');
  if (process.env.SOKO_TEST_REDUCED) app.commandLine.appendSwitch('force-prefers-reduced-motion');
  app.disableHardwareAcceleration();
  app.setPath('userData', process.argv.at(-1));
  await app.whenReady();

  const behind = new BrowserWindow({ frame: false, x: 0, y: 0, width: 760, height: 600 });
  await behind.loadURL('data:text/html,<body style="background:teal"></body>');
  const background = (code) => behind.webContents.executeJavaScript(code);
  await background('window.hits = []; document.onclick = e => hits.push([e.screenX,e.screenY]); void 0');
  const center = 320,
    top = 12;
  const { ISLAND_HOST, createIslandResizer } = require('../apps/desktop/electron/island-size.cjs');
  const position = (width) => ({ x: center - width / 2, y: top });
  const island = new BrowserWindow({
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    alwaysOnTop: true,
    hasShadow: false,
    ...position(ISLAND_HOST.width),
    ...ISLAND_HOST,
    webPreferences: { preload: path.join(desktop, 'electron/preload.cjs'), backgroundThrottling: false },
  });
  const web = island.webContents;
  web.session.webRequest.onBeforeRequest((details, done) => {
    done({ cancel: !/^(file|data):/.test(details.url) });
  });
  const js = (code) => web.executeJavaScript(code);
  ipcMain.handle('soko:get-version', () => 'test');
  island.on('blur', () => web.send('soko:window-blur'));
  const resize = createIslandResizer(island, position, true);
  resize(252, 62);
  let region;
  ipcMain.on('soko:set-window-size', (e, { width, height }) => {
    assert.equal(e.sender, web);
    region = { width, height };
    resize(width, height);
  });

  await island.loadFile(path.join(desktop, 'dist/index.html'), { hash: 'island' });
  const mouse = (...args) => execFileSync('xdotool', args.map(String), { timeout: 3000 });
  const click = (x, y) => mouse('mousemove', x, y, 'mousedown', 1, 'mouseup', 1);
  const waitFor = async (predicate, why) => {
    for (let i = 0; i < 160; i++) {
      if (await predicate()) return;
      await delay(12);
    }
    console.log(
      await background('hits'),
      await js('document.body.innerText'),
      mouse('getmouselocation').toString(),
    );
    assert.fail(why + ' ' + JSON.stringify(island.getBounds()));
  };
  await waitFor(() => region?.width === 252, 'initial compact window');
  island.show();
  await delay(450);
  const compact = { width: 252, height: 62 };
  const anchor = { ...position(ISLAND_HOST.width), ...ISLAND_HOST };
  assert.ok(resize.usesShape);
  assert.deepEqual(island.getBounds(), anchor);

  // Checking DOM coordinates alone misses the compositor displaying the old
  // frame at a new origin. Record native moves and resizes over every toggle.
  const changes = [];
  const record = () => changes.push(island.getBounds());
  island.on('move', record);
  island.on('resize', record);
  // Bare Xvfb has no window manager to honor the always-on-top hint.
  const islandId = island.getNativeWindowHandle().readUInt32LE(0);
  const open = async () => {
    mouse('windowraise', islandId, 'windowfocus', islandId);
    click(center, top + 30);
    await waitFor(
      async () => region.height === 516 && (await js("!!document.querySelector('.soko-hub')")),
      'open hub',
    );
    await delay(400);
  };
  const verifyClose = async (name) => {
    await waitFor(() => js("!document.querySelector('.soko-hub')"), 'hub did not exit');
    const expected = resize.usesShape ? anchor : { ...position(compact.width), ...compact };
    assert.deepEqual(region, compact, name + ' left the input region expanded');
    const actual = island.getBounds();
    const count = await background('hits.length');
    click(center, top + 200);
    await waitFor(
      async () => (await background('hits.length')) > count,
      name + ' blocked the first click below the island',
    );
    assert.deepEqual(
      await background('hits.slice(' + count + ')'),
      [[center, top + 200]],
      name + ' blocked the first click below the island',
    );
    assert.deepEqual(actual, expected, name + ' left the native window expanded');
    mouse('windowraise', islandId);
    click(center - 165, top + 32);
    await waitFor(
      async () => (await background('hits.length')) === count + 2,
      name + ' blocked a click beside the island',
    );
    await delay(220);
    assert.deepEqual(island.getBounds(), expected, name + ' changed bounds again');
    console.log('Passed', name, 'bounds at exit', actual, 'both clicks reached the window behind Soko');
  };
  // Sample the on-screen position from before opening through the last exit frame.
  await js(`
    window.framesSeen = [];
    function sample() {
      const hub = document.querySelector('.soko-hub');
      if (window.stopSampling) return;
      const pill = document.querySelector('.island-shell').getBoundingClientRect();
      framesSeen.push({ width: pill.width, center: window.screenX + pill.left + pill.width / 2,
        height: hub?.offsetHeight, opacity: hub && +getComputedStyle(hub).opacity,
        inert: hub?.inert, pointer: hub && getComputedStyle(hub).pointerEvents });
      requestAnimationFrame(sample);
    }
    sample();
  `);
  await open();
  await js("document.querySelector('.hub-views button:nth-of-type(2)').click()");
  await waitFor(() => js('!!document.querySelector(\'[title="Preview mascot now"]\')'), 'Quick settings');
  const clickCloseButton = async () => {
    const closeButton = await js(
      'document.querySelector(\'[aria-label="Close Soko Hub"]\').getBoundingClientRect().toJSON()',
    );
    click(
      Math.round(island.getBounds().x + closeButton.x + closeButton.width / 2),
      Math.round(top + closeButton.y + closeButton.height / 2),
    );
  };
  await clickCloseButton();
  await verifyClose('close button');
  const frames = await js('window.stopSampling = true; framesSeen');
  for (const frame of frames) {
    assert.ok(Math.abs(frame.center - center) < 1, 'Island jumped on screen to ' + frame.center);
  }
  console.log('Checked screen position across', frames.length, 'frames');
  const exit = frames.filter((frame) => frame.inert);
  const reduced = await js("matchMedia('(prefers-reduced-motion: reduce)').matches");
  assert.equal(reduced, Boolean(process.env.SOKO_TEST_REDUCED));
  if (!reduced) {
    assert.ok(exit.length, 'Expected an animated exit');
    for (const [i, frame] of exit.entries()) {
      assert.equal(frame.pointer, 'none');
      assert.equal(frame.height, 420);
      if (i) {
        assert.ok(frame.opacity <= exit[i - 1].opacity + 0.01, 'Panel flashed during exit');
        assert.ok(frame.width <= exit[i - 1].width + 1, 'Pill bounced during exit');
      }
    }
    console.log('Checked', exit.length, 'animation frames');
  }
  await open();
  click(center, top + 30);
  await verifyClose('toggle');
  await open();
  mouse('key', 'Escape');
  await verifyClose('Escape');
  await open();
  mouse('windowfocus', behind.getNativeWindowHandle().readUInt32LE(0));
  await verifyClose('focus loss');
  await open();
  click(center, top + 30);
  await delay(45);
  click(center, top + 30);
  await delay(450);
  assert.equal(region.height, 516, 'stale collapse after reopening');
  assert.equal(await js("document.querySelectorAll('.soko-hub').length"), 1);
  click(center, top + 30);
  await verifyClose('rapid reopen');

  assert.deepEqual(changes, [], 'Opening or closing changed the native window geometry');

  // Exercise the ordinary resize path when the platform rejects a shape.
  // Trigger a failure on open, then close from the part outside the old clip.
  const setShape = island.setShape.bind(island);
  island.setShape = (rects) => {
    if (rects.length) throw new Error('Simulated unsupported window shape');
    setShape(rects);
  };
  await open();
  assert.equal(resize.usesShape, false);
  assert.deepEqual(island.getSize(), [380, 516]);

  // Simulate the compositor dropping the first shrink request.
  const setBounds = island.setBounds.bind(island);
  let dropped = false;
  island.setBounds = (...args) => {
    if (!dropped && args[0].width === compact.width) {
      dropped = true;
      return;
    }
    setBounds(...args);
  };
  await clickCloseButton();
  await waitFor(() => dropped && island.getSize()[1] === compact.height, 'retry missed shrink');
  await verifyClose('retried resize');
}

if (process.versions.electron) {
  const { app } = require('electron');
  exercise().then(
    () => app.exit(0),
    (err) => {
      console.error(err);
      app.exit(1);
    },
  );
} else {
  const profile = mkdtempSync(path.join(tmpdir(), 'soko-hub-'));
  try {
    const electron = require(require.resolve('electron', { paths: [desktop] }));
    execFileSync(
      'xvfb-run',
      ['-a', '-f', path.join(profile, 'Xauthority'), electron, '--ozone-platform=x11', __filename, profile],
      { stdio: 'inherit', env: { ...process.env, WAYLAND_DISPLAY: '', XDG_SESSION_TYPE: 'x11' }, timeout: 40000 },
    );
  } finally {
    rmSync(profile, { recursive: true, force: true });
  }
}
