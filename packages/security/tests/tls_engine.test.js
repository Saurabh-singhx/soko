const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { TlsEngine } = require('../src/tlsEngine');

function fixture(t, ips = ['192.168.31.210']) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soko-tls-engine-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return new TlsEngine({ configDir: dir, getLocalIps: () => ips });
}

test('generated identity has SANs, matching key, private permissions, and survives restart', (t) => {
  const engine = fixture(t);
  const first = engine.initialize();
  const cert = new crypto.X509Certificate(first.cert);
  assert.ok(cert.checkHost('localhost'));
  for (const ip of ['127.0.0.1', '::1', '192.168.31.210']) assert.ok(cert.checkIP(ip));
  assert.ok(cert.checkPrivateKey(crypto.createPrivateKey(first.key)));
  assert.equal(first.fingerprint, `SHA256:${cert.fingerprint256}`);
  const files = engine.paths;
  if (os.platform() !== 'win32') {
    assert.equal(fs.statSync(files.certsDir).mode & 0o777, 0o700);
    assert.equal(fs.statSync(files.keyPath).mode & 0o777, 0o600);
  }
  const second = new TlsEngine({ configDir: engine.configDir }).initialize();
  assert.equal(second.fingerprint, first.fingerprint);
  assert.equal(second.key, first.key);
});

test('incomplete and mismatched identities fail without replacement', (t) => {
  const engine = fixture(t);
  engine.initialize();
  const other = fixture(t);
  other.initialize();
  const originalCert = fs.readFileSync(engine.paths.certPath);
  fs.copyFileSync(other.paths.keyPath, engine.paths.keyPath);
  assert.throws(() => new TlsEngine({ configDir: engine.configDir }).initialize(), /mismatched/);
  assert.deepEqual(fs.readFileSync(engine.paths.certPath), originalCert);
  fs.rmSync(engine.paths.keyPath);
  assert.throws(() => new TlsEngine({ configDir: engine.configDir }).initialize(), /Incomplete TLS identity/);
  assert.deepEqual(fs.readFileSync(engine.paths.certPath), originalCert);
});

test('near-expiry identity fails closed without automatic rotation', (t) => {
  const engine = fixture(t);
  fs.mkdirSync(engine.paths.certsDir, { mode: 0o700 });
  const result = spawnSync('openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', engine.paths.keyPath,
    '-out', engine.paths.certPath, '-days', '1', '-subj', '/CN=Soko Universal Bridge',
    '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1,IP:::1',
  ], { stdio: 'ignore' });
  assert.equal(result.status, 0);
  const originalCert = fs.readFileSync(engine.paths.certPath);
  assert.throws(() => engine.initialize(), /explicit renewal/);
  assert.deepEqual(fs.readFileSync(engine.paths.certPath), originalCert);
});

test('invalid LAN address cannot enter certificate generation arguments', (t) => {
  const engine = fixture(t, ['192.168.1.1,evil.example']);
  assert.throws(() => engine.initialize(), /Invalid LAN IPv4/);
  assert.equal(fs.existsSync(engine.paths.keyPath), false);
});

test('identity symlinks are rejected', (t) => {
  const engine = fixture(t);
  engine.initialize();
  const realKey = `${engine.paths.keyPath}.saved`;
  fs.renameSync(engine.paths.keyPath, realKey);
  fs.symlinkSync(realKey, engine.paths.keyPath);
  assert.throws(() => new TlsEngine({ configDir: engine.configDir }).initialize(), /regular file/);
});

test('dangling key symlink is treated as an incomplete identity', (t) => {
  const engine = fixture(t);
  engine.initialize();
  fs.rmSync(engine.paths.keyPath);
  fs.symlinkSync(path.join(engine.configDir, 'missing-key'), engine.paths.keyPath);
  assert.throws(() => new TlsEngine({ configDir: engine.configDir }).initialize(), /regular file/);
});
