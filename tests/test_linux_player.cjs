'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createLinuxPlayer } = require('../packages/media/linux-player');

function fixture(t) {
  const apps = new Map();
  const commands = [];
  const changes = [];
  const f = { apps, commands, changes };
  const run = async (verb, id, path, iface, method) => {
    if (verb === '--acquired') {
      assert.equal(id, 'list');
      return [...apps].map(([connection, app]) => ({
        name: 'org.mpris.MediaPlayer2.' + app.name, connection, pid: app.pid
      }));
    }
    const app = apps.get(id);
    if (!app) throw Error('No such owner');
    if (verb === 'get-property') return { data: app.name };
    if (method === 'GetAll') {
      if (f.block) await f.block;
      return { data: [{
        PlaybackStatus: { data: app.status },
        CanControl: { data: !app.readOnly }, CanPlay: { data: true }, CanPause: { data: true },
        CanGoNext: { data: !!app.next }, CanGoPrevious: { data: false },
        Metadata: { data: { 'xesam:title': { data: app.title }, 'xesam:artist': { data: ['Soko'] } } }
      }] };
    }
    commands.push({ verb, id, path, iface, method });
    if (app.denied) throw Error('Access denied');
    if (method === 'Pause') app.status = 'Paused';
    if (method === 'Play') app.status = 'Playing';
    return null;
  };
  f.player = createLinuxPlayer({
    run,
    watch(signal) {
      f.signal = signal;
      return () => { f.closed = true; };
    },
    onChange(value) {
      changes.push(value);
      f.changed?.();
    }
  });
  t.after(f.player.stop);
  return f;
}

test('signals refresh track, capabilities and playback even without a playing flag change', async t => {
  const f = fixture(t);
  const firefox = { name: 'Firefox', status: 'Playing', title: 'Before' };
  f.apps.set(':1.1', firefox);
  await f.player.start();
  assert.deepEqual(f.player.current(), {
    playerId: ':1.1', activeApp: 'Firefox', title: 'Before — Soko',
    playbackStatus: 'playing', isPlaying: true,
    canPlay: true, canPause: true, canGoNext: false, canGoPrevious: false
  });
  await f.player.refresh();
  assert.equal(f.changes.length, 1);
  firefox.title = 'After';
  const changed = new Promise(resolve => { f.changed = resolve; });
  f.signal();
  await changed;
  assert.equal(f.player.current().title, 'After — Soko');
  firefox.next = true;
  await f.player.refresh();
  assert.equal(f.player.current().canGoNext, true);
  firefox.status = 'Stopped';
  await f.player.refresh();
  assert.equal(f.player.current().isPlaying, false);
  f.apps.clear();
  await f.player.refresh();
  assert.equal(f.player.current(), null);
  assert.equal(f.changes.length, 5);
});

test('latest playing owner wins and only that owner receives commands', async t => {
  const { apps, player, commands } = fixture(t);
  const firefox = { name: 'Firefox', status: 'Playing' };
  const music = { name: 'Music', status: 'Paused' };
  apps.set(':1.9', music);
  apps.set(':1.7', firefox);
  await player.start();
  assert.equal(player.current().playerId, ':1.7');
  music.status = 'Playing';
  await player.refresh();
  await player.refresh();
  assert.equal(player.current().playerId, ':1.9');
  assert.equal(await player.control('Pause', ':1.7'), false);
  assert.equal(await player.control('Pause', ':1.9'), true);
  assert.equal(player.current().playerId, ':1.7');
  assert.deepEqual(commands, [{
    verb: 'call', id: ':1.9', path: '/org/mpris/MediaPlayer2',
    iface: 'org.mpris.MediaPlayer2.Player', method: 'Pause'
  }]);
  apps.delete(':1.7');
  apps.set(':1.10', firefox); // Same name but a different process before dispatch.
  assert.equal(await player.control('pause', ':1.7'), false);
  assert.equal(commands.length, 1);
  assert.equal(await player.control('pause', ':1.10'), true);
  assert.equal(player.current().playerId, ':1.10');
  assert.equal(await player.control('Play'), true);
  assert.equal(player.current().isPlaying, true);
});

test('unsupported, malformed and denied controls never fall through to another player', async t => {
  const { apps, player, commands } = fixture(t);
  apps.set(':1.8', { name: 'Music', status: 'Paused' });
  const app = { name: 'Firefox', status: 'Playing' };
  apps.set(':1.9', app);
  await player.start();
  for (const action of ['next', 'previous', 'constructor', 'play;exit', null, {}]) {
    assert.equal(await player.control(action), false);
  }
  app.readOnly = true;
  await player.refresh();
  assert.equal(await player.control('PlayPause'), false);
  assert.equal(commands.length, 0);
  app.readOnly = false;
  app.denied = true;
  await player.refresh();
  assert.equal(await player.control('PlayPause'), false);
  assert.deepEqual(commands.map(c => [c.id, c.method]), [[':1.9', 'PlayPause']]);
  assert.equal(player.current().isPlaying, true);
});

test('stop closes the monitor and ignores late probes', async t => {
  const f = fixture(t);
  f.apps.set(':1.1', { name: 'Firefox', status: 'Playing' });
  let release;
  f.block = new Promise(resolve => { release = resolve; });
  const start = f.player.start();
  await Promise.resolve();
  f.player.stop();
  release();
  await start;
  assert.equal(f.closed, true);
  assert.equal(f.changes.length, 0);
  assert.equal(f.player.current(), null);
});

test('a paused browser excludes only its own residual audio streams', async t => {
  const { apps, player } = fixture(t);
  apps.set(':1.7', { name: 'Firefox', status: 'Paused', pid: 1234 });
  await player.start();
  assert.equal(player.ownsStream({ 'application.process.id': '1234' }), true);
  assert.equal(player.ownsStream({ 'application.process.binary': 'firefox-bin' }), true);
  assert.equal(player.ownsStream({ 'application.name': 'Other player', 'application.process.id': 222 }), false);
  apps.clear();
  await player.refresh();
  assert.equal(player.ownsStream({ 'application.process.binary': 'firefox-bin' }), false);
});
