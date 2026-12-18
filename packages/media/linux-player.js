'use strict';

const { execFile, spawn } = require('node:child_process');
const { promisify } = require('node:util');
const { createInterface } = require('node:readline');

const exec = promisify(execFile);
const ROOT = 'org.mpris.MediaPlayer2';
const PATH = '/org/mpris/MediaPlayer2';
const PLAYER = ROOT + '.Player';
const PROPERTIES = 'org.freedesktop.DBus.Properties';
const PRIORITY = { playing: 2, paused: 1, stopped: 0 };

async function busctl(...args) {
  const { stdout } = await exec('busctl', ['--user', '--json=short', '--auto-start=no', ...args],
    { timeout: 1200, maxBuffer: 512 * 1024 });
  return stdout.trim() ? JSON.parse(stdout) : null;
}

function watchPlayers(notify, disconnected) {
  // Profile mode emits signal headers only, so track data never goes into logs.
  const child = spawn('dbus-monitor', ['--session', '--profile',
    `type='signal',path='${PATH}',interface='${PROPERTIES}',member='PropertiesChanged',arg0='${PLAYER}'`,
    `type='signal',sender='org.freedesktop.DBus',interface='org.freedesktop.DBus',member='NameOwnerChanged',arg0namespace='${ROOT}'`
  ], { stdio: ['ignore', 'pipe', 'ignore'] });
  const lines = createInterface({ input: child.stdout });
  lines.on('line', line => {
    if (/\t(PropertiesChanged|NameOwnerChanged)$/.test(line)) notify();
  });
  const kill = () => child.kill();
  process.once('exit', kill);
  child.on('error', () => {}); // Missing dbus-monitor also emits close.
  child.once('close', () => {
    process.off('exit', kill);
    disconnected();
  });
  child.unref();
  child.stdout.unref();
  return kill;
}

function label(value) {
  return typeof value === 'string' ? value.trim().slice(0, 256) : '';
}

async function readPlayer(run, { name, connection }, previous) {
  // Both reads and commands use the unique bus owner. A restarted application
  // with the same well-known name must not receive a stale button press.
  const [reply, identity] = await Promise.all([
    run('call', connection, PATH, PROPERTIES, 'GetAll', 's', PLAYER),
    previous?.activeApp || run('get-property', connection, PATH, ROOT, 'Identity')
      .then(result => label(result?.data)).catch(() => '')
  ]);
  const props = reply?.data?.[0];
  const playbackStatus = label(props?.PlaybackStatus?.data).toLowerCase();
  if (!Object.hasOwn(PRIORITY, playbackStatus)) return null;
  const metadata = props.Metadata?.data;
  const title = label(metadata?.['xesam:title']?.data);
  const artists = metadata?.['xesam:artist']?.data;
  const artist = Array.isArray(artists) ? artists.map(label).filter(Boolean).join(', ') : '';
  const can = key => props.CanControl?.data === true && props[key]?.data === true;
  return {
    playerId: connection,
    activeApp: name.startsWith(ROOT + '.firefox.') ? 'Firefox' : identity || name.slice(ROOT.length + 1).split('.')[0],
    title: title && artist ? `${title} — ${artist}`.slice(0, 512) : title,
    playbackStatus, isPlaying: playbackStatus === 'playing',
    canPlay: can('CanPlay'), canPause: can('CanPause'),
    canGoNext: can('CanGoNext'), canGoPrevious: can('CanGoPrevious')
  };
}

async function discover(run, history) {
  const names = await run('--acquired', 'list');
  const owners = new Map();
  for (const entry of names) {
    if (entry.name.startsWith(ROOT + '.') && /^:[0-9]+\.[0-9]+$/.test(entry.connection)) {
      owners.set(entry.connection, entry);
    }
  }
  const results = await Promise.all(Array.from(owners.values(), entry =>
    readPlayer(run, entry, history.get(entry.connection)?.player)
      .then(player => player && { player, owner: entry }).catch(() => null)));
  return results.filter(Boolean);
}

function command(action, player) {
  switch (typeof action === 'string' && action.toLowerCase()) {
    case 'play': return player.canPlay && 'Play';
    case 'pause': return player.canPause && 'Pause';
    case 'playpause':
    case 'play-pause':
    case 'toggle': return (player.isPlaying ? player.canPause : player.canPlay) && 'PlayPause';
    case 'next': return player.canGoNext && 'Next';
    case 'prev':
    case 'previous': return player.canGoPrevious && 'Previous';
    default: return false;
  }
}

function createLinuxPlayer({ onChange = () => {}, run = busctl, watch = watchPlayers } = {}) {
  let history = new Map();
  let selected = null;
  let sequence = 0;
  let generation = 0;
  let pending, queued, pollTimer, signalTimer, unwatch;

  function select(players) {
    const candidates = new Map();
    for (const { player, owner } of players) {
      const previous = history.get(player.playerId);
      const started = player.isPlaying && !previous?.player.isPlaying;
      candidates.set(player.playerId, { player, owner, order: started ? ++sequence : previous?.order || 0 });
    }
    history = candidates;
    const best = [...history.values()].sort((a, b) =>
      PRIORITY[b.player.playbackStatus] - PRIORITY[a.player.playbackStatus] || b.order - a.order)[0];
    const next = best?.player || null;
    if (JSON.stringify(next) !== JSON.stringify(selected)) {
      selected = next;
      onChange(selected);
    }
  }

  // Paused browsers may leave a running stream. Match the application as
  // well as the PID because the stream can belong to a browser subprocess.
  function ownsStream(props) {
    const pid = Number(props['application.process.id']);
    const names = [props['application.name'], props['application.process.binary'], props['node.name']]
      .map(value => label(value).toLowerCase()).filter(Boolean);
    for (const { player, owner } of history.values()) {
      if (pid && pid === Number(owner.pid)) return true;
      const app = owner.name.slice(ROOT.length + 1).split('.')[0];
      if ([app, owner.process, player.activeApp].some(value =>
        value && names.some(name => name.includes(value.toLowerCase())))) return true;
    }
    return false;
  }

  // Coalesce concurrent status requests, but never lose a transition during a read.
  function refresh() {
    queued = true;
    if (!pending) {
      const token = generation;
      pending = (async () => {
        try {
          do {
            queued = false;
            const players = await discover(run, history).catch(() => []);
            if (token !== generation) return;
            select(players);
          } while (queued);
        } finally {
          if (token === generation) pending = null;
        }
      })();
    }
    return pending;
  }

  async function control(action, playerId = selected?.playerId) {
    if (!playerId || playerId !== selected?.playerId || !command(action, selected)) return false;
    await refresh();
    if (playerId !== selected?.playerId) return false;
    const method = command(action, selected);
    if (!method) return false;
    try {
      await run('call', selected.playerId, PATH, PLAYER, method);
      return true;
    } catch {
      return false;
    } finally {
      await refresh();
    }
  }

  function start() {
    if (pollTimer) return;
    const token = generation;
    const poll = ms => {
      clearInterval(pollTimer);
      pollTimer = setInterval(refresh, ms);
      pollTimer.unref();
    };
    poll(5000);
    unwatch = watch(() => {
      if (signalTimer || token !== generation) return;
      signalTimer = setTimeout(() => {
        signalTimer = null;
        refresh();
      }, 20);
    }, () => { if (token === generation) poll(1000); });
    return refresh();
  }

  function stop() {
    generation++;
    clearInterval(pollTimer);
    clearTimeout(signalTimer);
    unwatch?.();
    pollTimer = signalTimer = unwatch = pending = selected = null;
    history.clear();
  }

  return { start, stop, refresh, current: () => selected, control, ownsStream };
}

module.exports = { createLinuxPlayer };
