const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const https = require('node:https');
const { once } = require('node:events');
const { TlsEngine } = require('../packages/security/src/tlsEngine');
const { createBridgeCertificateTrust } = require('../apps/desktop/electron/bridge-certificate.cjs');
const { checkBridgeAlive } = require('../apps/desktop/electron/bridge-health.cjs');

async function serve(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
}
async function close(server) {
  await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
}

(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'soko-bridge-health-'));
  try {
    const own = new TlsEngine({ configDir: path.join(root, 'own'), getLocalIps: () => [] });
    own.initialize();
    const other = new TlsEngine({ configDir: path.join(root, 'other'), getLocalIps: () => [] });
    other.initialize();
    const trust = createBridgeCertificateTrust({ configDir: path.join(root, 'own'), pinPath: path.join(root, 'pin.json') });
    for (const [server, expected] of [
      [https.createServer({key: own.getKey(), cert: own.getCert()}, (req, res) => res.end('ok')), true],
      [https.createServer({key: own.getKey(), cert: own.getCert()}, (req, res) => { res.statusCode = 503; res.end(); }), false],
      [https.createServer({key: other.getKey(), cert: other.getCert()}, (req, res) => res.end('ok')), false],
      [http.createServer((req, res) => res.end('ok')), false],
    ]) {
      const port = await serve(server);
      try { assert.equal(await checkBridgeAlive(port, trust), expected); }
      finally { await close(server); }
    }
    assert.equal(trust.status().state, 'trusted');
    console.log('PASS: authenticated bridge health, wrong certificate and plaintext spoof rejection');
  } finally {
    fs.rmSync(root, {recursive: true, force: true});
  }
})().catch(err => { console.error(err); process.exitCode = 1; });
