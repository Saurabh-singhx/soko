const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { TlsEngine } = require('../packages/security/src/tlsEngine');
const { createBridgeCertificateTrust } = require('../apps/desktop/electron/bridge-certificate.cjs');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'soko-electron-pin-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const configDir = path.join(root, 'config');
  const pinPath = path.join(root, 'userData', 'bridge_certificate_pin.json');
  const engine = new TlsEngine({ configDir });
  const identity = engine.initialize();
  const trust = createBridgeCertificateTrust({ configDir, pinPath });
  return { root, configDir, pinPath, engine, identity, trust };
}

test('first local identity enrolls, persists, and verifies matching peer', (t) => {
  const f = fixture(t);
  assert.equal(f.trust.status().state, 'unenrolled');
  assert.equal(f.trust.verify('127.0.0.1', { data: f.identity.cert }), true);
  assert.equal(f.trust.status().state, 'trusted');
  assert.equal(createBridgeCertificateTrust({ configDir: f.configDir, pinPath: f.pinPath }).verify('localhost', { data: f.identity.cert }), true);
  assert.equal(f.trust.verify('example.com', { data: f.identity.cert }), null);
  if (os.platform() !== 'win32') assert.equal(fs.statSync(f.pinPath).mode & 0o777, 0o600);
});

test('spoofed local certificate is rejected, including when a pin exists', (t) => {
  const f = fixture(t);
  const other = fixture(t);
  assert.equal(f.trust.verify('127.0.0.1', { data: other.identity.cert }), false);
  assert.equal(f.trust.verify('localhost', { data: f.identity.cert }), true);
  assert.equal(f.trust.verify('localhost', { data: other.identity.cert }), false);
  assert.equal(f.trust.verify('localhost', { data: 'not a certificate' }), false);
});

test('changed local identity fails closed until explicit re-enrollment', (t) => {
  const f = fixture(t);
  f.trust.enroll();
  const other = fixture(t);
  fs.copyFileSync(other.engine.paths.certPath, f.engine.paths.certPath);
  fs.copyFileSync(other.engine.paths.keyPath, f.engine.paths.keyPath);
  assert.equal(f.trust.status().state, 'changed');
  assert.equal(f.trust.verify('127.0.0.1', { data: other.identity.cert }), false);
  assert.throws(() => f.trust.enroll(), /re-enrollment/);
  assert.throws(() => f.trust.enroll({ allowReplacement: true, expectedFingerprint: f.identity.fingerprint }), /changed during enrollment/);
  assert.equal(f.trust.enroll({ allowReplacement: true, expectedFingerprint: other.identity.fingerprint }).state, 'trusted');
  assert.equal(f.trust.verify('127.0.0.1', { data: other.identity.cert }), true);
});

test('missing or malformed pin and missing identity never trust arbitrary peers', (t) => {
  const f = fixture(t);
  f.trust.enroll();
  fs.writeFileSync(f.pinPath, '{broken');
  assert.equal(f.trust.verify('127.0.0.1', { data: f.identity.cert }), false);
  fs.rmSync(f.engine.paths.keyPath);
  assert.equal(f.trust.verify('127.0.0.1', { data: f.identity.cert }), false);
});
