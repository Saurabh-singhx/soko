const https = require('node:https');
const crypto = require('node:crypto');

function checkBridgeAlive(port, trust) {
  return new Promise((resolve) => {
    const req = https.get(`https://127.0.0.1:${port}/api/status`, {
      timeout: 800,
      rejectUnauthorized: false,
    }, (res) => {
      let trusted = false;
      try {
        const peer = res.socket.getPeerCertificate();
        trusted = Boolean(peer?.raw && trust.verify('127.0.0.1', {
          data: new crypto.X509Certificate(peer.raw).toString(),
        }));
      } catch {}
      res.resume();
      resolve(trusted && res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

module.exports = { checkBridgeAlive };
