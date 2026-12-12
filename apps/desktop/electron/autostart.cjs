const fs = require('fs');
const path = require('path');

function loginOptions(platform, env, executable) {
  return { path: platform === 'win32' ? (env.PORTABLE_EXECUTABLE_FILE || executable) : executable, args: ['--autostart'] };
}
function linuxLaunch(env, executable, argv, exists = fs.existsSync, stat = fs.statSync) {
  // Prefer a correctly installed sandbox over a disposable development build.
  const installed = '/opt/Soko/soko';
  let installedReady = false;
  try {
    const helper = stat('/opt/Soko/chrome-sandbox');
    installedReady = exists(installed) && helper.uid === 0 && (helper.mode & 0o4777) === 0o4755;
  } catch {}
  const target = installedReady ? installed : (env.APPIMAGE || executable);
  const args = ['--autostart'];
  // Preserve an explicit launcher choice for portable/unpacked builds only.
  // Never disable the sandbox for a correctly installed application.
  if (!installedReady && argv.includes('--no-sandbox')) args.unshift('--no-sandbox');
  return { path: target, args };
}
function desktopExec(options) {
  const quote = value => '"' + value.replace(/%/g, '%%').replace(/[\\"`$]/g, ch => '\\' + ch).replace(/\\/g, '\\\\') + '"';
  if (/[\r\n]/.test(options.path)) throw new Error('Invalid startup path');
  return [quote(options.path), ...options.args].join(' ');
}
function savedAutoStartPreference(prefPath, readFile = fs.readFileSync) {
  try {
    const saved = JSON.parse(readFile(prefPath, 'utf8'));
    return typeof saved.enabled === 'boolean' ? saved.enabled : null;
  } catch {
    return null;
  }
}
module.exports = { loginOptions, linuxLaunch, desktopExec, savedAutoStartPreference };
