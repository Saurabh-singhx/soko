const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');

function configDir() {
  if (process.env.SOKO_CONFIG_DIR) return path.resolve(process.env.SOKO_CONFIG_DIR);
  if (process.platform === 'win32') return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'soko');
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'soko');
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'soko');
}

function sameFingerprint(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false;
  const a = Buffer.from(left, 'utf8');
  const b = Buffer.from(right, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function readLocalIdentity(dir) {
  const certPath = path.join(dir, 'certs', 'bridge_cert.pem');
  const keyPath = path.join(dir, 'certs', 'bridge_key.pem');
  for (const file of [certPath, keyPath]) {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Bridge identity is not a regular file');
  }
  const cert = new crypto.X509Certificate(fs.readFileSync(certPath));
  const key = crypto.createPrivateKey(fs.readFileSync(keyPath));
  const now = Date.now();
  if (new Date(cert.validFrom).getTime() > now || new Date(cert.validTo).getTime() <= now) {
    throw new Error('Bridge certificate is not currently valid');
  }
  if (!cert.checkPrivateKey(key) || !cert.verify(cert.publicKey) || cert.issuer !== cert.subject ||
      !cert.checkHost('localhost') || !cert.checkIP('127.0.0.1')) {
    throw new Error('Bridge certificate or key is invalid');
  }
  return cert;
}

function createBridgeCertificateTrust(options = {}) {
  const dir = options.configDir || configDir();
  const pinPath = options.pinPath;
  if (!pinPath) throw new Error('Bridge certificate pin path is required');

  function readPin() {
    try {
      const stat = fs.lstatSync(pinPath);
      if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Bridge pin is not a regular file');
      const pin = JSON.parse(fs.readFileSync(pinPath, 'utf8'));
      if (!/^SHA256:(?:[A-F0-9]{2}:){31}[A-F0-9]{2}$/.test(pin.fingerprint)) throw new Error('Bridge pin is malformed');
      return pin.fingerprint;
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }

  function writePin(fingerprint) {
    fs.mkdirSync(path.dirname(pinPath), { recursive: true, mode: 0o700 });
    const temporary = `${pinPath}.${crypto.randomBytes(8).toString('hex')}.tmp`;
    try {
      fs.writeFileSync(temporary, JSON.stringify({ fingerprint }), { encoding: 'utf8', mode: 0o600, flag: 'wx' });
      fs.renameSync(temporary, pinPath);
    } finally {
      try { fs.unlinkSync(temporary); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
  }

  function status() {
    try {
      const current = `SHA256:${readLocalIdentity(dir).fingerprint256}`;
      const trusted = readPin();
      return { state: !trusted ? 'unenrolled' : sameFingerprint(trusted, current) ? 'trusted' : 'changed', current, trusted };
    } catch (error) {
      return { state: 'unavailable', current: null, trusted: null, error: error.message };
    }
  }

  function enroll({ allowReplacement = false, expectedFingerprint = null } = {}) {
    const cert = readLocalIdentity(dir);
    const current = `SHA256:${cert.fingerprint256}`;
    if (expectedFingerprint && !sameFingerprint(expectedFingerprint, current)) {
      throw new Error('Bridge certificate changed during enrollment; review the new fingerprint');
    }
    const previous = readPin();
    if (previous && !sameFingerprint(previous, current) && !allowReplacement) {
      throw new Error('Bridge certificate changed; owner re-enrollment is required');
    }
    if (!previous || !sameFingerprint(previous, current)) writePin(current);
    return status();
  }

  function verify(hostname, peer) {
    if (hostname !== '127.0.0.1' && hostname !== 'localhost') return null;
    try {
      if (!peer || typeof peer.data !== 'string') return false;
      const local = readLocalIdentity(dir);
      const remote = new crypto.X509Certificate(peer.data);
      const now = Date.now();
      if (new Date(remote.validFrom).getTime() > now || new Date(remote.validTo).getTime() <= now) return false;
      if (!remote.checkHost(hostname) && !remote.checkIP(hostname)) return false;
      const pin = readPin() || enroll().trusted;
      return sameFingerprint(pin, `SHA256:${local.fingerprint256}`) &&
        sameFingerprint(pin, `SHA256:${remote.fingerprint256}`);
    } catch {
      return false;
    }
  }

  return { status, enroll, verify };
}

module.exports = { createBridgeCertificateTrust };
