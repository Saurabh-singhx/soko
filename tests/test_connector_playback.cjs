'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { createInterface } = require('node:readline');

async function isolatedBridge(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'soko-connector-'));
  let child;
  t.after(async () => {
    if (child && child.exitCode === null && child.signalCode === null) {
      const closed = once(child, 'close');
      child.kill();
      await closed;
    }
    fs.rmSync(home, { recursive: true, force: true });
  });

  // Permit TLS setup, but never discover a live desktop player or start the Python sidecar.
  const openssl = process.env.PATH.split(path.delimiter)
    .map(dir => path.resolve(dir, 'openssl')).find(file => fs.existsSync(file));
  assert.ok(openssl, 'The bridge needs OpenSSL for its disposable loopback certificate');
  fs.symlinkSync(openssl, path.join(home, 'openssl'));
  const server = net.createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  await new Promise(resolve => server.close(resolve));

  child = spawn(process.execPath, [path.resolve(__dirname, '../scripts/soko_bridge.js')], {
    cwd: home,
    env: {
      HOME: home, PATH: home, PORT: String(port), NODE_ENV: 'test',
      XDG_CONFIG_HOME: home, XDG_RUNTIME_DIR: home,
      DBUS_SESSION_BUS_ADDRESS: 'unix:path=' + path.join(home, 'missing-bus'),
      SOKO_TRANSFERS_DIR: path.join(home, 'transfers'), SOKO_WORKSPACE: home,
    },
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const lines = createInterface({ input: child.stdout });
  for await (const line of lines) {
    if (line.includes('Bridge running on port ' + port)) {
      child.stdout.resume();
      return '127.0.0.1:' + port;
    }
  }
  assert.fail('Disposable bridge exited before binding its test port');
}

function assertIdle(status) {
  assert.equal(status.isPlaying, false, 'Cached music must not start the island visualizer');
  assert.equal(status.playbackStatus, 'stopped');
  assert.equal(status.isStreamingToMobile, false);
  assert.notEqual(status.playerId, 'connector');
}

test('browser cache notifications cannot claim desktop playback', {
  skip: process.platform !== 'linux', timeout: 20000,
}, async t => {
  const host = await isolatedBridge(t);
  const request = async (endpoint, data) => {
    const res = await fetch('http://' + host + '/api/' + endpoint, data && {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
    });
    assert.equal(res.status, 200);
    return res.json();
  };
  assertIdle(await request('audio/status'));

  const cached = {
    id: 'test-song-1', title: 'Offline copy', artist: 'Test artist', duration: 300,
    isDownloaded: true, audioUrl: '/transfers/music/test-song-1.opus',
  };
  const announcements = [
    cached,
    { ...cached, source: 'youtube' },
    { ...cached, source: 'youtube', status: 'playing', isPlaying: true },
  ];
  for (const payload of announcements) {
    await t.test('HTTP ' + (payload.source || 'cache hit') + (payload.status ? ' stale playing flag' : ''), async () => {
      assert.equal((await request('music/now-playing', payload)).success, true);
      const saved = await request('music/now-playing');
      assert.equal(saved.id, payload.id);
      assert.equal(saved.audioUrl, payload.audioUrl);
      assertIdle(await request('audio/status'));
    });
  }

  await t.test('a stale control cannot target the connector', async () => {
    const result = await request('audio/control', { action: 'pause', playerId: 'connector' });
    assert.equal(result.success, false);
  });

  await t.test('a duplicate WebSocket announcement preserves metadata without waking the island', async () => {
    await request('music/now-playing', cached);
    const ws = new WebSocket('ws://' + host);
    try {
      await once(ws, 'open');
      const statuses = [];
      const relayed = new Promise(resolve => {
        ws.onmessage = ({ data }) => {
          const packet = JSON.parse(data);
          if (packet.packetType === 'AUDIO_STATUS') statuses.push(packet.payload);
          if (packet.packetType === 'MUSIC_NOW_PLAYING') resolve(packet.payload);
        };
      });
      const now = Date.now();
      ws.send(JSON.stringify({
        magic: 'SK', version: 1, timestamp: now, packetId: now,
        packetType: 'MUSIC_NOW_PLAYING', payload: cached,
      }));
      assert.equal((await relayed).id, cached.id);
      assertIdle(await request('audio/status'));
      statuses.forEach(assertIdle);
    } finally {
      ws.close();
    }
  });
});
