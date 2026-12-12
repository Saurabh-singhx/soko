// Display Server Detection for Linux:
// 1. If pure Wayland (WAYLAND_DISPLAY set, but DISPLAY is not set), forcing X11 will crash.
//    We must run with --ozone-platform=wayland and enable Wayland window hints.
// 2. If SOKO_WAYLAND=1 or --wayland is passed, user explicitly requested native Wayland.
// 3. Otherwise, if X11 (or XWayland) is available, use --ozone-platform=x11 for maximum
//    frameless transparent overlay and global absolute positioning stability.
if (process.platform === 'linux' && !process.argv.some((arg) => arg.startsWith('--ozone-platform='))) {
  const hasX11 = Boolean(process.env.DISPLAY);
  const isWaylandSession = Boolean(process.env.WAYLAND_DISPLAY) || process.env.XDG_SESSION_TYPE === 'wayland';
  const forceWayland = process.env.SOKO_WAYLAND === '1' || process.argv.includes('--wayland');

  const targetPlatform = (!hasX11 && isWaylandSession) || forceWayland ? 'wayland' : 'x11';
  const extraArgs = targetPlatform === 'wayland'
    ? ['--ozone-platform=wayland', '--enable-features=UseOzonePlatform,WaylandWindowDecorations']
    : ['--ozone-platform=x11'];

  const { spawn } = require('child_process');
  const args = [...extraArgs, ...process.argv.slice(1)];
  const child = spawn(process.execPath, args, {
    stdio: 'inherit',
    env: process.env,
  });
  child.on('exit', (code) => {
    process.exit(code !== null ? code : 0);
  });
  process.on('SIGINT', () => {
    try { child.kill('SIGINT'); } catch {}
  });
  process.on('SIGTERM', () => {
    try { child.kill('SIGTERM'); } catch {}
  });
  return;
}

const { app, BrowserWindow, ipcMain, Tray, Menu, screen, shell, nativeImage, session, dialog } = require('electron');
const path = require('path');
const http = require('http');
const { spawn, fork } = require('child_process');
const fs = require('fs');
const os = require('os');
const { createBridgeCertificateTrust } = require('./bridge-certificate.cjs');

let bridgeCertificateTrust = null;

// Linux & Windows Auto-Start Manager
const { loginOptions, linuxLaunch, desktopExec } = require('./autostart.cjs');
const AUTOSTART_DIR = path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'autostart');
const AUTOSTART_FILE = path.join(AUTOSTART_DIR, 'soko.desktop');

function getAutoStart() {
  if (process.platform === 'linux') {
    try {
      if (fs.existsSync(AUTOSTART_FILE)) {
        const content = fs.readFileSync(AUTOSTART_FILE, 'utf8');
        return !/^Hidden=true$/m.test(content) && !content.includes('X-GNOME-Autostart-enabled=false');
      }
    } catch {}
    return false;
  }
  try {
    const settings = app.getLoginItemSettings(loginOptions(process.platform, process.env, process.execPath));
    return settings.openAtLogin && (process.platform !== 'win32' || settings.executableWillLaunchAtLogin !== false);
  } catch {
    return false;
  }
}

function setAutoStart(enable) {
  // Development Electron must not replace a packaged application's startup entry.
  if (!app.isPackaged) return getAutoStart();
  if (process.platform !== 'linux') {
    app.setLoginItemSettings({
      ...loginOptions(process.platform, process.env, process.execPath),
      openAtLogin: Boolean(enable),
    });
  }

  // 2. Linux XDG Standard Autostart (~/.config/autostart/soko.desktop)
  if (process.platform === 'linux') {
    try {
      if (enable) {
        if (!fs.existsSync(AUTOSTART_DIR)) {
          fs.mkdirSync(AUTOSTART_DIR, { recursive: true });
        }

        const execCmd = desktopExec(linuxLaunch(process.env, process.execPath, process.argv));

        // Resolve icon path with local fallback
        let iconPath = '/usr/share/icons/hicolor/512x512/apps/soko.png';
        if (!fs.existsSync(iconPath)) {
          const localIcon = path.resolve(__dirname, '../build/icons/512x512.png');
          const rootIcon = path.resolve(__dirname, '../build/icon.png');
          if (fs.existsSync(localIcon)) {
            iconPath = localIcon;
          } else if (fs.existsSync(rootIcon)) {
            iconPath = rootIcon;
          } else {
            iconPath = 'soko';
          }
        }

        const desktopContent = [
          '[Desktop Entry]',
          'Type=Application',
          'Name=Soko',
          `Exec=${execCmd}`,
          'Hidden=false',
          'NoDisplay=false',
          'X-GNOME-Autostart-enabled=true',
          'Comment=Soko Dynamic Island HUD & Android Device Companion',
          `Icon=${iconPath}`,
          'Categories=Utility;',
        ].join('\n') + '\n';

        fs.writeFileSync(AUTOSTART_FILE, desktopContent, 'utf8');
        console.log('[AutoStart] Registered XDG autostart entry at', AUTOSTART_FILE);
      } else {
        if (fs.existsSync(AUTOSTART_FILE)) {
          fs.unlinkSync(AUTOSTART_FILE);
          console.log('[AutoStart] Removed XDG autostart entry');
        }
      }
    } catch (err) {
      console.warn('[AutoStart] Linux XDG autostart write error:', err.message);
      throw err;
    }
  }

  // Persist preference to userData
  try {
    const prefPath = path.join(app.getPath('userData'), 'autostart.json');
    fs.writeFileSync(prefPath, JSON.stringify({ enabled: Boolean(enable) }), 'utf8');
  } catch {}

  return getAutoStart();
}

// Linux window and rendering stability
if (process.platform === 'linux') {
  const hasX11 = Boolean(process.env.DISPLAY);
  const isWaylandSession = Boolean(process.env.WAYLAND_DISPLAY) || process.env.XDG_SESSION_TYPE === 'wayland';
  const forceWayland = process.env.SOKO_WAYLAND === '1' || process.argv.includes('--wayland');
  const targetPlatform = (!hasX11 && isWaylandSession) || forceWayland ? 'wayland' : 'x11';

  app.commandLine.appendSwitch('ozone-platform', targetPlatform);
  if (targetPlatform === 'wayland') {
    app.commandLine.appendSwitch('enable-features', 'UseOzonePlatform,WaylandWindowDecorations');
  }
  app.commandLine.appendSwitch('enable-transparent-visuals');

  // Hardware Acceleration: Enabled by default on Linux for fluid 60fps animations.
  // Software rasterization fallback only if explicitly requested (--disable-gpu or SOKO_DISABLE_GPU=1).
  const disableGpu = process.env.SOKO_DISABLE_GPU === '1' ||
    process.argv.includes('--disable-gpu') ||
    process.argv.includes('--no-gpu');

  if (disableGpu) {
    app.disableHardwareAcceleration();
    console.log('[Soko Desktop] Linux Software Rendering Fallback Active (--disable-gpu)');
  } else {
    app.commandLine.appendSwitch('enable-gpu-rasterization');
    app.commandLine.appendSwitch('enable-zero-copy');
  }
}

// Windows High-DPI & DWM Compositor Configuration
if (process.platform === 'win32') {
  app.commandLine.appendSwitch('high-dpi-support', '1');
  if (process.env.SOKO_SCALE_FACTOR) {
    app.commandLine.appendSwitch('force-device-scale-factor', process.env.SOKO_SCALE_FACTOR);
  }
}

// In-App Auto-Updater (Silent Background & 1-Click Update)
let autoUpdater = null;
try {
  const updaterModule = require('electron-updater');
  autoUpdater = updaterModule.autoUpdater;
  if (autoUpdater) {
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.logger = console;
  }
} catch (err) {
  console.warn('[AutoUpdater] Failed to load electron-updater module:', err.message);
}

let islandWindow = null;
let settingsWindow = null;
let tray = null;
let bridgeProcess = null;
let islandX = 0;
let islandY = 0;
let islandCenterX = 0;
let currentIslandWidth = 330;
let currentIslandHeight = 68;
let hasUserMovedIsland = false;
let userRelativeOffsetX = 0; // relative to workArea center
let userRelativeOffsetY = 0; // relative to workArea top
let currentDisplayId = null;
let isQuitting = false;

function broadcastUpdateStatus(payload) {
  try {
    if (islandWindow && !islandWindow.isDestroyed()) {
      islandWindow.webContents.send('soko:update-status', payload);
    }
  } catch {}
  try {
    if (settingsWindow && !settingsWindow.isDestroyed()) {
      settingsWindow.webContents.send('soko:update-status', payload);
    }
  } catch {}
}

function getTargetDisplay() {
  if (islandWindow && !islandWindow.isDestroyed()) {
    try {
      const bounds = islandWindow.getBounds();
      return screen.getDisplayNearestPoint({
        x: bounds.x + Math.round(bounds.width / 2),
        y: bounds.y + Math.round(bounds.height / 2),
      });
    } catch {}
  }
  return screen.getPrimaryDisplay();
}

function recenterIslandWindow(reason = 'manual') {
  if (!islandWindow || islandWindow.isDestroyed()) return;

  const targetDisplay = getTargetDisplay();
  currentDisplayId = targetDisplay.id;
  const { x: workX, y: workY, width: workWidth, height: workHeight } = targetDisplay.workArea;

  if (!hasUserMovedIsland) {
    // Top-center pinned
    islandCenterX = Math.round(workX + workWidth / 2);
    const isTopTaskbar = workY > targetDisplay.bounds.y;
    islandY = isTopTaskbar ? Math.round(workY + 4) : Math.max(workY + 4, 8);
    islandX = Math.round(islandCenterX - currentIslandWidth / 2);
  } else {
    // Preserve custom relative offset clamped to new display bounds
    const targetCenterX = Math.round(workX + workWidth / 2 + userRelativeOffsetX);
    islandCenterX = targetCenterX;
    islandX = Math.round(islandCenterX - currentIslandWidth / 2);
    islandY = Math.round(workY + userRelativeOffsetY);

    // Strict boundary clamping with 8px margin
    const minX = workX + 8;
    const maxX = workX + workWidth - currentIslandWidth - 8;
    const minY = workY + 4;
    const maxY = workY + workHeight - currentIslandHeight - 8;

    islandX = Math.max(minX, Math.min(maxX, islandX));
    islandY = Math.max(minY, Math.min(maxY, islandY));
    islandCenterX = Math.round(islandX + currentIslandWidth / 2);
  }

  try {
    islandWindow.setBounds({
      x: islandX,
      y: islandY,
      width: currentIslandWidth,
      height: currentIslandHeight,
    }, false);
    console.log(`[Display] Island repositioned (${reason}): display=${targetDisplay.id}, bounds=[${islandX}, ${islandY}, ${currentIslandWidth}x${currentIslandHeight}]`);
  } catch (err) {
    console.warn('[Display] setBounds error:', err.message);
  }

  try {
    islandWindow.webContents.send('soko:display-changed', {
      reason,
      displayId: targetDisplay.id,
      scaleFactor: targetDisplay.scaleFactor,
      workArea: targetDisplay.workArea,
      bounds: targetDisplay.bounds,
      isPrimary: targetDisplay.id === screen.getPrimaryDisplay().id,
    });
  } catch {}
}

function forceQuitApp() {
  if (isQuitting) return;
  isQuitting = true;
  console.log('[Soko Desktop] Cleanly shutting down Soko and releasing resources...');

  // 1. Gracefully terminate background bridge daemon and child processes
  if (bridgeProcess) {
    try {
      bridgeProcess.kill('SIGTERM');
    } catch {}
  }

  // 2. Destroy windows cleanly
  try {
    if (settingsWindow && !settingsWindow.isDestroyed()) {
      settingsWindow.destroy();
      settingsWindow = null;
    }
  } catch {}

  try {
    if (islandWindow && !islandWindow.isDestroyed()) {
      islandWindow.destroy();
      islandWindow = null;
    }
  } catch {}

  // 3. Destroy tray icon so it doesn't linger in system notification area
  try {
    if (tray && !tray.isDestroyed()) {
      tray.destroy();
      tray = null;
    }
  } catch {}

  // 4. Request Electron app quit
  try {
    app.quit();
  } catch {}

  // 5. Hard exit fallback to guarantee process termination and single-instance lock release
  setTimeout(() => {
    if (bridgeProcess) {
      try {
        bridgeProcess.kill('SIGKILL');
      } catch {}
    }
    process.exit(0);
  }, 350).unref();
}

// Intercept OS termination signals for clean exit
process.on('SIGINT', () => forceQuitApp());
process.on('SIGTERM', () => forceQuitApp());

const TRANSFERS_DIR = app.isPackaged
  ? (fs.existsSync(path.resolve(process.cwd(), 'transfers'))
      ? path.resolve(process.cwd(), 'transfers')
      : path.join(app.getPath('downloads'), 'Soko Transfers'))
  : path.resolve(__dirname, '../../../transfers');

const DIST_PATH = path.resolve(__dirname, '../dist/index.html');
const candidateBridgeScripts = [
  process.env.SOKO_BRIDGE_SCRIPT,
  path.resolve(os.homedir(), 'coding/soko/scripts/soko_bridge.js'),
  path.resolve(__dirname, '../../../scripts/soko_bridge.js'),
  path.resolve(__dirname, '../../scripts/soko_bridge.js'),
  path.resolve(process.cwd(), 'scripts/soko_bridge.js'),
  path.join(process.resourcesPath || '', 'scripts/soko_bridge.js'),
].filter(Boolean);
const BRIDGE_SCRIPT = candidateBridgeScripts.find((p) => fs.existsSync(p)) || candidateBridgeScripts[0];

// Ensure transfers directory exists
try {
  if (!fs.existsSync(TRANSFERS_DIR)) {
    fs.mkdirSync(TRANSFERS_DIR, { recursive: true });
  }
} catch (e) {
  console.warn('Failed to ensure transfers directory:', e.message);
}

// Check if bridge server is alive
function checkBridgeAlive(port = 8766) {
  return new Promise((resolve) => {
    const req = http.get(`http://127.0.0.1:${port}/api/status`, { timeout: 800 }, (res) => {
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

// Start local background bridge if not already running
async function ensureBridgeServer() {
  const isAlive = await checkBridgeAlive(8766);
  if (!isAlive && fs.existsSync(BRIDGE_SCRIPT)) {
    console.log('[Soko Desktop] Launching local bridge daemon on :8766...');
    try {
      const bridgeEnv = {
        ...process.env,
        PORT: '8766',
        SOKO_TRANSFERS_DIR: TRANSFERS_DIR,
        ELECTRON_RUN_AS_NODE: '1',
      };
      const bridgeCwd = app.isPackaged
        ? (process.resourcesPath || process.cwd())
        : path.resolve(__dirname, '../../..');

      bridgeProcess = fork(BRIDGE_SCRIPT, [], {
        cwd: bridgeCwd,
        env: bridgeEnv,
        execPath: process.execPath,
        stdio: 'inherit',
      });

      bridgeProcess.on('error', (err) => {
        console.warn('[Soko Desktop] Bridge spawn error:', err.message);
      });
      bridgeProcess.on('exit', (code) => {
        console.log(`[Soko Desktop] Bridge daemon stopped (code: ${code})`);
      });
    } catch (err) {
      console.warn('[Soko Desktop] Could not auto-spawn bridge:', err.message);
    }
  } else if (isAlive) {
    console.log('[Soko Desktop] Soko bridge server is online and ready.');
  }
}

function createIslandWindow() {
  const primaryDisplay = screen.getPrimaryDisplay();
  currentDisplayId = primaryDisplay.id;
  const { x: workX, y: workY, width: workWidth } = primaryDisplay.workArea;

  currentIslandWidth = 380;
  currentIslandHeight = 64;
  islandCenterX = Math.round(workX + workWidth / 2);
  islandX = Math.round(islandCenterX - currentIslandWidth / 2);
  const isTopTaskbar = workY > primaryDisplay.bounds.y;
  islandY = isTopTaskbar ? Math.round(workY + 4) : Math.max(workY + 4, 8);

  const windowType = process.env.SOKO_WINDOW_TYPE || undefined;

  islandWindow = new BrowserWindow({
    title: 'Soko Dynamic Island',
    width: currentIslandWidth,
    height: currentIslandHeight,
    x: islandX,
    y: islandY,
    type: windowType,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    hasShadow: false,
    thickFrame: false,
    backgroundColor: '#00000000',
    resizable: false,
    skipTaskbar: false,
    show: false,
    icon: path.resolve(__dirname, '../build/icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  try {
    islandWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  } catch {}

  try {
    islandWindow.setAlwaysOnTop(true, 'screen-saver');
  } catch {}

  islandWindow.loadFile(DIST_PATH, { hash: 'island' });

  let hasShown = false;
  const showWindow = () => {
    if (hasShown || !islandWindow || islandWindow.isDestroyed()) return;
    hasShown = true;
    try {
      islandWindow.setPosition(islandX, islandY, false);
    } catch {}
    if (islandWindow.isMinimized()) islandWindow.restore();
    islandWindow.show();
    islandWindow.focus();
    try {
      islandWindow.setAlwaysOnTop(true, 'screen-saver');
    } catch {}
  };

  islandWindow.once('ready-to-show', showWindow);
  // Fallback timer in case ready-to-show is delayed or missed on Linux X11 compositors
  setTimeout(showWindow, 600);

  islandWindow.on('blur', () => {
    try {
      if (islandWindow && !islandWindow.isDestroyed()) {
        islandWindow.webContents.send('soko:window-blur');
      }
    } catch {}
  });

  islandWindow.on('close', () => {
    if (!isQuitting) {
      forceQuitApp();
    }
  });

  islandWindow.on('closed', () => {
    islandWindow = null;
    if (!isQuitting) {
      forceQuitApp();
    }
  });
}

function openSettingsWindow(initialTab) {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    if (settingsWindow.isMinimized()) settingsWindow.restore();
    settingsWindow.show();
    settingsWindow.focus();
    if (initialTab) {
      try {
        settingsWindow.webContents.send('soko:switch-settings-tab', initialTab);
      } catch {}
    }
    return;
  }

  const isWindows11OrLater = process.platform === 'win32' && (() => {
    try {
      const releaseParts = os.release().split('.');
      const buildNum = parseInt(releaseParts[2] || '0', 10);
      return buildNum >= 22000;
    } catch {
      return false;
    }
  })();

  settingsWindow = new BrowserWindow({
    width: 980,
    height: 700,
    minWidth: 800,
    minHeight: 550,
    title: 'Soko Settings & Connection Hub',
    frame: true,
    autoHideMenuBar: true,
    transparent: false,
    resizable: true,
    show: false,
    backgroundColor: isWindows11OrLater ? '#00000000' : '#090A0F',
    backgroundMaterial: isWindows11OrLater ? 'mica' : undefined,
    icon: path.resolve(__dirname, '../build/icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  settingsWindow.removeMenu();

  settingsWindow.loadFile(DIST_PATH, { hash: 'settings' });

  let settingsShown = false;
  const showSettings = () => {
    if (settingsShown || !settingsWindow || settingsWindow.isDestroyed()) return;
    settingsShown = true;
    if (settingsWindow.isMinimized()) settingsWindow.restore();
    settingsWindow.show();
    settingsWindow.focus();
    if (initialTab) {
      try {
        settingsWindow.webContents.send('soko:switch-settings-tab', initialTab);
      } catch {}
    }
  };

  settingsWindow.once('ready-to-show', showSettings);
  setTimeout(showSettings, 600);

  settingsWindow.on('closed', () => {
    settingsWindow = null;
  });
}

function createTray() {
  try {
    const icon32Path = path.resolve(__dirname, '../build/icons/32x32.png');
    const icon16Path = path.resolve(__dirname, '../build/icons/16x16.png');
    const iconDefaultPath = path.resolve(__dirname, '../build/icon.png');

    let trayIcon = null;
    if (process.platform === 'linux') {
      if (fs.existsSync(icon32Path)) {
        trayIcon = nativeImage.createFromPath(icon32Path).resize({ width: 22, height: 22 });
      } else if (fs.existsSync(icon16Path)) {
        trayIcon = nativeImage.createFromPath(icon16Path);
      } else if (fs.existsSync(iconDefaultPath)) {
        trayIcon = nativeImage.createFromPath(iconDefaultPath).resize({ width: 22, height: 22 });
      }
    } else if (fs.existsSync(iconDefaultPath)) {
      trayIcon = nativeImage.createFromPath(iconDefaultPath);
    }

    if (!trayIcon || trayIcon.isEmpty()) {
      if (fs.existsSync(iconDefaultPath)) {
        tray = new Tray(iconDefaultPath);
      } else {
        return;
      }
    } else {
      tray = new Tray(trayIcon);
    }

    tray.setToolTip('Soko — Dynamic Island Companion');

    const contextMenu = Menu.buildFromTemplate([
      {
        label: 'Show Dynamic Island',
        click: () => {
          if (islandWindow && !islandWindow.isDestroyed()) {
            if (islandWindow.isMinimized()) islandWindow.restore();
            try {
              islandWindow.setPosition(islandX, islandY, false);
            } catch {}
            islandWindow.show();
            islandWindow.focus();
            try {
              islandWindow.setAlwaysOnTop(true);
            } catch {}
          } else {
            createIslandWindow();
          }
        },
      },
      {
        label: 'Open Settings & Devices',
        click: () => openSettingsWindow(),
      },
      {
        label: 'Open Transfers Folder',
        click: () => {
          if (fs.existsSync(TRANSFERS_DIR)) {
            shell.openPath(TRANSFERS_DIR);
          }
        },
      },
      {
        label: 'Start on System Boot',
        type: 'checkbox',
        checked: getAutoStart(),
        click: (menuItem) => {
          setAutoStart(menuItem.checked);
        },
      },
      { type: 'separator' },
      {
        label: 'Quit Soko',
        click: () => forceQuitApp(),
      },
    ]);

    tray.setContextMenu(contextMenu);
    tray.on('click', () => {
      if (islandWindow && !islandWindow.isDestroyed()) {
        if (islandWindow.isMinimized()) islandWindow.restore();
        if (islandWindow.isVisible()) {
          islandWindow.focus();
        } else {
          islandWindow.show();
          islandWindow.focus();
        }
      } else {
        createIslandWindow();
      }
    });
  } catch (err) {
    console.warn('[Soko Desktop] Tray icon not supported in current desktop environment:', err.message);
  }
}

// Single instance lock
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (islandWindow && !islandWindow.isDestroyed()) {
      if (islandWindow.isMinimized()) islandWindow.restore();
      try {
        islandWindow.setPosition(islandX, islandY, false);
      } catch {}
      islandWindow.show();
      islandWindow.focus();
      try {
        islandWindow.setAlwaysOnTop(true);
      } catch {}
      try {
        islandWindow.webContents.send('soko:wake-to-normal-mode');
      } catch {}
    } else {
      createIslandWindow();
    }
    // Also bring forward or open Settings Hub so user gets immediate visual feedback
    try {
      openSettingsWindow();
    } catch {}
  });

  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    await ensureBridgeServer();
    bridgeCertificateTrust = createBridgeCertificateTrust({ pinPath: path.join(app.getPath('userData'), 'bridge_certificate_pin.json') });
    // This runs for every TLS verification, including certificates already trusted by the OS.
    // Other hosts keep Chromium's normal verification result.
    session.defaultSession.setCertificateVerifyProc((request, callback) => {
      const verified = bridgeCertificateTrust.verify(request.hostname, request.certificate);
      callback(verified === null ? -3 : verified ? 0 : -2);
    });
    createIslandWindow();
    createTray();

    // Dynamic Display & Multi-Monitor Watcher:
    // Automatically re-centers or clamps island capsule when displays are plugged/unplugged
    // or when DPI scaling / resolution changes (e.g. 100% -> 125% -> 150%)
    let screenDebounceTimer = null;
    const handleScreenChange = (eventName, display) => {
      if (screenDebounceTimer) clearTimeout(screenDebounceTimer);
      screenDebounceTimer = setTimeout(() => {
        recenterIslandWindow(eventName);
      }, 150);
    };

    screen.on('display-metrics-changed', (_event, display, changedMetrics) => {
      handleScreenChange(`metrics-changed:${changedMetrics.join(',')}`, display);
    });
    screen.on('display-added', (_event, newDisplay) => {
      handleScreenChange('display-added', newDisplay);
    });
    screen.on('display-removed', (_event, oldDisplay) => {
      handleScreenChange('display-removed', oldDisplay);
    });

    // In-App Auto-Updater event listeners
    if (autoUpdater) {
      autoUpdater.on('checking-for-update', () => {
        broadcastUpdateStatus({ status: 'checking' });
      });
      autoUpdater.on('update-available', (info) => {
        console.log('[AutoUpdater] Update available:', info.version);
        broadcastUpdateStatus({
          status: 'available',
          version: info.version,
          releaseDate: info.releaseDate,
          releaseNotes: info.releaseNotes,
        });
      });
      autoUpdater.on('update-not-available', (info) => {
        broadcastUpdateStatus({ status: 'not-available', version: info?.version });
      });
      autoUpdater.on('error', (err) => {
        console.warn('[AutoUpdater] Error:', err.message);
        broadcastUpdateStatus({ status: 'error', error: err.message });
      });
      autoUpdater.on('download-progress', (progressObj) => {
        broadcastUpdateStatus({
          status: 'downloading',
          percent: Math.round(progressObj.percent),
          bytesPerSecond: progressObj.bytesPerSecond,
          transferred: progressObj.transferred,
          total: progressObj.total,
        });
      });
      autoUpdater.on('update-downloaded', (info) => {
        console.log('[AutoUpdater] Update downloaded:', info.version);
        broadcastUpdateStatus({
          status: 'downloaded',
          version: info.version,
          releaseNotes: info.releaseNotes,
        });
      });

      // Background check for updates 15s after startup if packaged
      if (app.isPackaged) {
        setTimeout(() => {
          try {
            autoUpdater.checkForUpdates().catch((err) => {
              console.warn('[AutoUpdater] Startup update check error:', err.message);
            });
          } catch {}
        }, 15000);
      }
    }

    // If launched manually (not system boot autostart), open the main Settings & Hub window
    const isAutostart = process.argv.includes('--autostart') || process.argv.includes('--hidden');
    if (!isAutostart) {
      openSettingsWindow();
    }

    // Auto-register startup if not previously disabled (defaults to true for background HUD)
    try {
      const prefPath = path.join(app.getPath('userData'), 'autostart.json');
      let autoStartVal = true;
      if (fs.existsSync(prefPath)) {
        const pref = JSON.parse(fs.readFileSync(prefPath, 'utf8'));
        if (typeof pref.enabled === 'boolean') {
          autoStartVal = pref.enabled;
        }
      }
      setAutoStart(autoStartVal);
    } catch (e) {
      console.warn('[AutoStart] Initialization error:', e.message);
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createIslandWindow();
      }
    });
  });
}

// IPC Handlers
ipcMain.handle('soko:get-autostart', () => {
  return getAutoStart();
});

ipcMain.handle('soko:bridge-certificate-status', () => {
  return bridgeCertificateTrust?.status() || { state: 'unavailable', current: null, trusted: null };
});

ipcMain.handle('soko:bridge-certificate-enroll', async (event) => {
  if (!settingsWindow || settingsWindow.isDestroyed() || event.sender !== settingsWindow.webContents ||
      event.senderFrame !== settingsWindow.webContents.mainFrame) {
    throw new Error('Bridge certificate enrollment requires the Settings window');
  }
  if (!bridgeCertificateTrust) throw new Error('Bridge certificate trust is unavailable');
  const before = bridgeCertificateTrust.status();
  if (!before.current) throw new Error('Bridge certificate is unavailable');
  const answer = await dialog.showMessageBox(settingsWindow, {
    type: 'warning',
    buttons: ['Cancel', 'Trust certificate'],
    defaultId: 0,
    cancelId: 0,
    message: 'Trust this bridge certificate?',
    detail: `Current fingerprint:\n${before.current}\n\nPreviously trusted:\n${before.trusted || 'None'}\n\nOnly continue if this identity change is expected. Restart Soko after enrollment.`,
  });
  if (answer.response !== 1) return before;
  return bridgeCertificateTrust.enroll({ allowReplacement: true, expectedFingerprint: before.current });
});

ipcMain.handle('soko:set-autostart', (_event, enable) => {
  return setAutoStart(Boolean(enable));
});
ipcMain.on('soko:open-settings', (_event, tab) => {
  openSettingsWindow(tab);
});

ipcMain.on('soko:close-settings', () => {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.close();
  }
});

ipcMain.on('soko:sync-character', (_event, data) => {
  if (islandWindow && !islandWindow.isDestroyed()) {
    islandWindow.webContents.send('soko:character-synced', data);
  }
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.webContents.send('soko:character-synced', data);
  }
});

ipcMain.on('soko:open-transfers', () => {
  if (fs.existsSync(TRANSFERS_DIR)) {
    shell.openPath(TRANSFERS_DIR);
  }
});

ipcMain.on('soko:open-file', (_event, filename) => {
  if (!filename) return;
  const filePath = path.join(TRANSFERS_DIR, path.basename(filename));
  if (fs.existsSync(filePath)) {
    shell.openPath(filePath);
  }
});

ipcMain.on('soko:open-external', (_event, url) => {
  if (url && (url.startsWith('https://') || url.startsWith('http://'))) {
    shell.openExternal(url);
  }
});

ipcMain.handle('soko:get-version', () => {
  return app.getVersion();
});

ipcMain.on('soko:set-ignore-mouse-events', (event, { ignore, forward }) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win && !win.isDestroyed()) {
    // On Linux (X11 & Wayland), forward: true is NOT supported by Chromium/Electron.
    // Calling setIgnoreMouseEvents(true) permanently disables all mouse events on the window,
    // breaking all hover, clicks, and dragging. The window bounds are already tightly fitted
    // to the capsule via soko:set-window-size, so keep mouse events active on Linux.
    if (process.platform === 'linux') {
      win.setIgnoreMouseEvents(false);
      return;
    }
    win.setIgnoreMouseEvents(Boolean(ignore), { forward: forward !== false });
  }
});

ipcMain.on('soko:set-window-size', (_event, { width, height }) => {
  if (islandWindow && !islandWindow.isDestroyed()) {
    // Dynamically resize physical window bounds matching active island content (compact, sleep, notification, popover)
    // Horizontal center (islandCenterX) remains pinned so island NEVER jumps or drifts
    const targetW = Math.max(68, Math.min(800, Math.round(width || currentIslandWidth)));
    const targetH = Math.max(50, Math.min(800, Math.round(height || currentIslandHeight)));
    if (targetW === currentIslandWidth && targetH === currentIslandHeight) {
      return;
    }

    const widthChanged = targetW !== currentIslandWidth;
    currentIslandWidth = targetW;
    currentIslandHeight = targetH;

    if (widthChanged) {
      // Horizontal width changed (e.g. sleep orb <-> awake mode)
      islandX = Math.round(islandCenterX - currentIslandWidth / 2);
      try {
        islandWindow.setBounds({
          x: islandX,
          y: islandY,
          width: currentIslandWidth,
          height: currentIslandHeight,
        }, false);
      } catch (e) {
        console.warn('[Soko Desktop] setBounds error:', e.message);
      }
    } else {
      // Width is identical (opening/closing popovers, vertical sizing)
      // setSize modifies height without sending X/Y coordinates to X11/Wayland compositors,
      // completely eliminating window repositioning flicker!
      try {
        islandWindow.setSize(currentIslandWidth, currentIslandHeight, false);
      } catch (e) {
        console.warn('[Soko Desktop] setSize error:', e.message);
      }
    }
  }
});

ipcMain.on('soko:move-window', (_event, { deltaX, deltaY }) => {
  if (islandWindow && !islandWindow.isDestroyed()) {
    hasUserMovedIsland = true;
    islandCenterX += deltaX;
    islandY += deltaY;
    const newX = Math.round(islandCenterX - currentIslandWidth / 2);
    islandX = newX;

    const targetDisplay = getTargetDisplay();
    const { x: workX, y: workY, width: workWidth } = targetDisplay.workArea;
    userRelativeOffsetX = islandCenterX - Math.round(workX + workWidth / 2);
    userRelativeOffsetY = islandY - workY;

    islandWindow.setPosition(newX, Math.round(islandY), false);
  }
});

ipcMain.on('soko:reset-window-pos', () => {
  hasUserMovedIsland = false;
  userRelativeOffsetX = 0;
  userRelativeOffsetY = 0;
  recenterIslandWindow('reset-pos');
});

ipcMain.on('soko:recenter-island', () => {
  recenterIslandWindow('ipc-recenter');
});

ipcMain.handle('soko:get-display-server', () => {
  const isWaylandSession = Boolean(process.env.WAYLAND_DISPLAY) || process.env.XDG_SESSION_TYPE === 'wayland';
  const hasX11Display = Boolean(process.env.DISPLAY);
  const ozonePlatform = process.argv.find((arg) => arg.startsWith('--ozone-platform='))?.split('=')[1] ||
    (process.platform === 'linux' ? (isWaylandSession && !hasX11Display ? 'wayland' : 'x11') : 'native');

  const targetDisplay = getTargetDisplay();

  return {
    platform: process.platform,
    isWayland: isWaylandSession,
    hasX11: hasX11Display,
    ozonePlatform,
    compositor: process.env.XDG_CURRENT_DESKTOP || process.env.DESKTOP_SESSION || (process.platform === 'win32' ? 'DWM' : 'Quartz'),
    display: {
      id: targetDisplay.id,
      scaleFactor: targetDisplay.scaleFactor,
      bounds: targetDisplay.bounds,
      workArea: targetDisplay.workArea,
      isPrimary: targetDisplay.id === screen.getPrimaryDisplay().id,
    },
  };
});

// Auto-Updater IPC Controls
ipcMain.handle('soko:check-update', async () => {
  if (!app.isPackaged) {
    return { status: 'dev-mode', message: 'Auto-updater is active in packaged builds.' };
  }
  if (!autoUpdater) {
    return { status: 'unsupported', message: 'electron-updater module not loaded.' };
  }
  try {
    const result = await autoUpdater.checkForUpdates();
    return { status: 'success', updateInfo: result?.updateInfo };
  } catch (err) {
    return { status: 'error', error: err.message };
  }
});

ipcMain.handle('soko:download-update', async () => {
  if (!autoUpdater || !app.isPackaged) {
    return { status: 'error', message: 'Download is available in packaged builds only.' };
  }
  try {
    await autoUpdater.downloadUpdate();
    return { status: 'downloading' };
  } catch (err) {
    return { status: 'error', error: err.message };
  }
});

ipcMain.on('soko:quit-and-install', () => {
  if (autoUpdater && app.isPackaged) {
    autoUpdater.quitAndInstall(false, true);
  } else {
    forceQuitApp();
  }
});

ipcMain.on('soko:quit', () => {
  forceQuitApp();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    forceQuitApp();
  }
});

app.on('before-quit', () => {
  forceQuitApp();
});
