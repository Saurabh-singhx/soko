const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');

const desktopRoot = path.resolve(__dirname, '../apps/desktop');
const ts = require(path.join(desktopRoot, 'node_modules/typescript'));
const React = require(path.join(desktopRoot, 'node_modules/react'));
const ReactDOMServer = require(path.join(desktopRoot, 'node_modules/react-dom/server'));

const desktopRequire = createRequire(path.join(desktopRoot, 'package.json'));

function createMockBrowserEnv() {
  const store = new Map();
  const listeners = new Map();
  let throwOnSet = false;
  let throwOnGet = false;

  const localStorage = {
    getItem(key) {
      if (throwOnGet) throw new Error('storage read error');
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, val) {
      if (throwOnSet) throw new Error('storage write error');
      store.set(key, String(val));
    },
    removeItem(key) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
  };

  const windowObj = {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(event) {
      const set = listeners.get(event.type);
      if (set) {
        for (const fn of set) fn(event);
      }
      return true;
    },
    getSelection() {
      return { toString: () => '' };
    },
    electronAPI: undefined,
  };

  return {
    store,
    listeners,
    localStorage,
    window: windowObj,
    setThrowOnSet(v) { throwOnSet = v; },
    setThrowOnGet(v) { throwOnGet = v; },
  };
}

function loadTsxModule(relPath, { env, mocks = {} }) {
  const absPath = path.resolve(desktopRoot, relPath);
  const source = fs.readFileSync(absPath, 'utf8');
  const transpiled = ts.transpileModule(source, {
    fileName: absPath,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText;

  const mod = { exports: {} };
  const customRequire = (specifier) => {
    if (mocks[specifier]) return mocks[specifier];
    if (specifier.startsWith('.')) {
      const target = path.resolve(path.dirname(absPath), specifier);
      const relToDesktop = path.relative(desktopRoot, target);
      if (mocks[relToDesktop]) return mocks[relToDesktop];
      return loadTsxModule(relToDesktop, { env, mocks });
    }
    return desktopRequire(specifier);
  };

  const sandbox = {
    module: mod,
    exports: mod.exports,
    require: customRequire,
    __filename: absPath,
    __dirname: path.dirname(absPath),
    localStorage: env.localStorage,
    window: env.window,
    Event,
    console,
    setTimeout,
    clearTimeout,
  };
  vm.runInNewContext(transpiled, sandbox, { filename: absPath });
  return mod.exports;
}

const framerMotionMock = {
  motion: new Proxy({}, {
    get(_target, tag) {
      return React.forwardRef(({ children, initial, animate, exit, transition, ...rest }, ref) =>
        React.createElement(String(tag), { ...rest, ref }, children)
      );
    },
  }),
  AnimatePresence: ({ children }) => React.createElement(React.Fragment, null, children),
};

const appIconMock = {
  AppIcon: ({ appName }) => React.createElement('span', { 'data-testid': 'app-icon' }, appName),
  getAppBrandInfo: () => ({ color: '#22c55e', badgeBg: 'rgba(34,197,94,0.15)' }),
};

let passed = 0;
function test(name, fn) {
  fn();
  console.log(`  ✓ [PASS] ${name}`);
  passed++;
}

console.log('================================================================');
console.log(' SOKO GENERAL PREFERENCES & NOTIFICATION PRIVACY TEST SUITE');
console.log('================================================================\n');

// 1. Preferences store tests
console.log('[Suite 1/4] General Preferences Store (preferences.ts)');
{
  const env = createMockBrowserEnv();
  const prefs = loadTsxModule('src/features/settings/preferences.ts', { env });

  test('Returns default preferences when localStorage is empty', () => {
    assert.deepEqual({ ...prefs.getGeneralPreferences() }, {
      phoneNotifications: true,
      messagePreviews: true,
      notificationDuration: 0,
    });
  });

  test('Returns referentially stable snapshot when raw storage is unchanged', () => {
    const first = prefs.getGeneralPreferences();
    const second = prefs.getGeneralPreferences();
    assert.strictEqual(first, second);
  });

  test('Saves partial preferences, preserves other fields, and dispatches change event', () => {
    let eventCount = 0;
    env.window.addEventListener('soko:general-preferences-changed', () => { eventCount++; });

    prefs.saveGeneralPreferences({ messagePreviews: false, notificationDuration: 10000 });
    assert.equal(eventCount, 1);
    assert.deepEqual({ ...prefs.getGeneralPreferences() }, {
      phoneNotifications: true,
      messagePreviews: false,
      notificationDuration: 10000,
    });

    prefs.saveGeneralPreferences({ phoneNotifications: false });
    assert.equal(eventCount, 2);
    assert.deepEqual({ ...prefs.getGeneralPreferences() }, {
      phoneNotifications: false,
      messagePreviews: false,
      notificationDuration: 10000,
    });
  });

  test('Sanitizes invalid notificationDuration and non-boolean fields from storage', () => {
    env.store.set('soko_general_preferences', JSON.stringify({
      phoneNotifications: 'yes',
      messagePreviews: 0,
      notificationDuration: 99999,
    }));
    assert.deepEqual({ ...prefs.getGeneralPreferences() }, {
      phoneNotifications: true,
      messagePreviews: true,
      notificationDuration: 0,
    });
  });

  test('Falls back cleanly on malformed JSON or storage read errors', () => {
    env.store.set('soko_general_preferences', '{bad-json');
    assert.deepEqual({ ...prefs.getGeneralPreferences() }, { ...prefs.DEFAULT_PREFERENCES });

    env.setThrowOnGet(true);
    assert.deepEqual({ ...prefs.getGeneralPreferences() }, { ...prefs.DEFAULT_PREFERENCES });
    env.setThrowOnGet(false);
  });
}

// 2. GeneralSettings component rendering & accessibility tests
console.log('\n[Suite 2/4] GeneralSettings Component Rendering & Accessibility');
{
  const env = createMockBrowserEnv();
  const prefs = loadTsxModule('src/features/settings/preferences.ts', { env });
  const { GeneralSettings } = loadTsxModule('src/features/settings/components/GeneralSettings.tsx', {
    env,
    mocks: {
      'src/features/settings/preferences.ts': {
        ...prefs,
        useGeneralPreferences: () => prefs.getGeneralPreferences(),
      },
    },
  });

  test('Renders Desktop and Phone notifications sections with expected controls and ARIA attributes', () => {
    const html = ReactDOMServer.renderToStaticMarkup(
      React.createElement(GeneralSettings, {
        autoStartEnabled: true,
        isSavingAutoStart: false,
        startupError: null,
        onToggleAutoStart: () => {},
      })
    );
    assert.ok(html.includes('Make Soko work for you'));
    assert.ok(html.includes('Launch at login'));
    assert.ok(html.includes('Available in the Soko desktop app.'));
    assert.ok(html.includes('id="launch-soko"'));
    assert.ok(html.includes('id="reset-island"'));
    assert.ok(html.includes('id="phone-notifications"'));
    assert.ok(html.includes('id="message-previews"'));
    assert.ok(html.includes('id="notification-duration"'));
    assert.ok(html.includes('role="switch"'));
    assert.ok(html.includes('aria-checked="true"'));
  });

  test('Disables message previews and duration selector when phoneNotifications is off', () => {
    prefs.saveGeneralPreferences({ phoneNotifications: false, notificationDuration: 20000 });
    const html = ReactDOMServer.renderToStaticMarkup(
      React.createElement(GeneralSettings, {
        autoStartEnabled: false,
        isSavingAutoStart: false,
        startupError: 'Could not update launch at login.',
        onToggleAutoStart: () => {},
      })
    );
    assert.ok(html.includes('role="alert"'));
    assert.ok(html.includes('Could not update launch at login.'));
    assert.match(html, /<button id="message-previews"[^>]*disabled=""/);
    assert.match(html, /<select id="notification-duration"[^>]*disabled=""/);
  });

  test('Enables Launch at login and Reset position when electronAPI hooks exist', () => {
    env.window.electronAPI = {
      setAutoStart: async () => true,
      resetPosition: async () => {},
    };
    const html = ReactDOMServer.renderToStaticMarkup(
      React.createElement(GeneralSettings, {
        autoStartEnabled: true,
        isSavingAutoStart: false,
        startupError: null,
        onToggleAutoStart: () => {},
      })
    );
    assert.ok(html.includes('Keep Soko ready whenever you sign in to your computer.'));
    assert.doesNotMatch(html, /<button id="launch-soko"[^>]*disabled=""/);
    assert.doesNotMatch(html, /<button id="reset-island"[^>]*disabled=""/);
  });
}

{
  const character = { capabilities: { supportsCursorTracking: true } };
  const { MascotPreview } = loadTsxModule('src/features/settings/components/MascotPreview.tsx', {
    env: createMockBrowserEnv(),
    mocks: {
      'src/characters/registry.ts': { getActiveCharacter: () => character },
      'src/characters/CharacterHost.tsx': {
        CharacterHost: ({ mood, enableCursorTracking }) => React.createElement('span', {
          'data-mood': mood, 'data-tracking': String(enableCursorTracking),
        }),
      },
      'src/components/common/IslandErrorBoundary.tsx': { IslandErrorBoundary: ({ children }) => children },
    },
  });
  const render = tracking => ReactDOMServer.renderToStaticMarkup(
    React.createElement(MascotPreview, { tracking, onToggle: () => {} })
  );

  test('Preview starts in Idle, offers all six reactions and respects the cursor preference', () => {
    for (const tracking of [false, true]) {
      const html = render(tracking);
      assert.match(html, /data-mood="idle"/);
      assert.ok(html.includes(`data-tracking="${tracking}"`));
      assert.ok(html.includes(`aria-checked="${tracking}"`));
      assert.match(html, /aria-pressed="true">Idle<\/button>/);
      assert.deepEqual(Array.from(html.matchAll(/aria-pressed="false">([a-z]+)<\/button>/gi), match => match[1]),
        ['Thinking', 'Working', 'Music', 'Happy', 'Sleep']);
    }
  });

  test('Preview disables cursor tracking for a fixed-gaze character', () => {
    character.capabilities.supportsCursorTracking = false;
    const html = render(true);
    assert.match(html, /role="switch"[^>]*disabled=""[^>]*aria-checked="false"/);
    assert.match(html, /data-tracking="false"/);
  });
}

// 3. NotificationBanner privacy preview tests
console.log('\n[Suite 3/4] NotificationBanner Message Preview Privacy');
{
  const env = createMockBrowserEnv();
  const { NotificationBanner } = loadTsxModule('src/components/island/NotificationBanner.tsx', {
    env,
    mocks: {
      'framer-motion': framerMotionMock,
      'src/components/island/AppIcon.tsx': appIconMock,
    },
  });

  const sampleNotification = {
    id: 'notif-1',
    appName: 'WhatsApp',
    packageName: 'com.whatsapp',
    title: 'Alice',
    body: 'Secret OTP is 482910',
    timestamp: Date.now(),
  };

  test('Displays sender title and message body when hidePreview is false', () => {
    const html = ReactDOMServer.renderToStaticMarkup(
      React.createElement(NotificationBanner, {
        notification: sampleNotification,
        hidePreview: false,
        onDismiss: () => {},
      })
    );
    assert.ok(html.includes('WhatsApp'));
    assert.ok(html.includes('Alice'));
    assert.ok(html.includes('Secret OTP is 482910'));
    assert.ok(html.includes('Click to copy message'));
  });

  test('Redacts title, body, and copy affordance when hidePreview is true', () => {
    const html = ReactDOMServer.renderToStaticMarkup(
      React.createElement(NotificationBanner, {
        notification: sampleNotification,
        hidePreview: true,
        onDismiss: () => {},
      })
    );
    assert.ok(html.includes('WhatsApp'));
    assert.ok(html.includes('New notification'));
    assert.ok(html.includes('Open your phone to read this message.'));
    assert.ok(!html.includes('Alice'));
    assert.ok(!html.includes('Secret OTP is 482910'));
    assert.ok(!html.includes('Click to copy message'));
  });
}

// 4. DynamicIsland & SettingsView integration checks
console.log('\n[Suite 4/4] DynamicIsland & SettingsView Integration Wiring');
{
  const islandSrc = fs.readFileSync(path.join(desktopRoot, 'src/components/island/DynamicIsland.tsx'), 'utf8');
  const settingsViewSrc = fs.readFileSync(path.join(desktopRoot, 'src/components/settings/SettingsView.tsx'), 'utf8');

  test('DynamicIsland respects phoneNotifications while always allowing agent/task completion notices', () => {
    assert.ok(islandSrc.includes('if (!getGeneralPreferences().phoneNotifications && !notif.isAgentDone && !notif.isTaskDone) return;'));
    assert.ok(islandSrc.includes('notificationQueueRef.current = notificationQueueRef.current.filter(item => item.isAgentDone || item.isTaskDone);'));
  });

  test('DynamicIsland applies custom notificationDuration and messagePreviews only to phone notifications', () => {
    assert.ok(islandSrc.includes('const isPhoneNotification = !activeNotification?.isAgentDone && !activeNotification?.isTaskDone;'));
    assert.ok(islandSrc.includes('const readDelay = (isPhoneNotification && preferences.notificationDuration) ||'));
    assert.ok(islandSrc.includes('hidePreview={!preferences.messagePreviews && !activeNotification.isAgentDone && !activeNotification.isTaskDone}'));
  });

  test('SettingsView mounts GeneralSettings for the general tab', () => {
    assert.ok(settingsViewSrc.includes("import { GeneralSettings } from '../../features/settings/components/GeneralSettings.tsx';"));
    assert.ok(settingsViewSrc.includes('<GeneralSettings autoStartEnabled={autoStartEnabled} isSavingAutoStart={isSavingAutoStart} startupError={startupError} onToggleAutoStart={handleToggleAutoStart} />'));
  });
}

console.log('\n================================================================');
console.log(` RESULTS: ${passed} / ${passed} tests passed (100%)`);
console.log('================================================================');
