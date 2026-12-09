"""Behavioral signing regression tests; only disposable keys and artifacts."""
import base64
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]
HELPER = ROOT / 'scripts/signing/release_signing.sh'


class ReleaseSigningTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory(prefix='soko-signing-tests-')
        cls.work = Path(cls.temp.name)
        cls.key = cls.work / 'fixture key.jks'
        cls.env = {k: v for k, v in os.environ.items()
                   if not k.startswith('ANDROID_KEY') and k != 'ANDROID_SIGNING_CERT_SHA256'}
        cls.env.update(ANDROID_KEYSTORE_FILE=str(cls.key),
                       ANDROID_KEYSTORE_PASSWORD='fixture-store-73921',
                       ANDROID_KEY_PASSWORD='fixture-private-84652',
                       ANDROID_KEY_ALIAS='fixture-release', TMPDIR=str(cls.work))
        subprocess.run(['keytool', '-genkeypair', '-keystore', str(cls.key),
                        '-storetype', 'JKS', '-alias', cls.env['ANDROID_KEY_ALIAS'],
                        '-storepass:env', 'ANDROID_KEYSTORE_PASSWORD',
                        '-keypass:env', 'ANDROID_KEY_PASSWORD', '-keyalg', 'RSA',
                        '-keysize', '2048', '-validity', '1', '-dname', 'CN=Disposable Test'],
                       env=cls.env, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        cls.encoded = base64.b64encode(cls.key.read_bytes()).decode()
        cls.original_hash = hashlib.sha256(cls.key.read_bytes()).hexdigest()
        cert = subprocess.run(['keytool', '-exportcert', '-keystore', str(cls.key),
                               '-alias', cls.env['ANDROID_KEY_ALIAS'], '-storepass:env',
                               'ANDROID_KEYSTORE_PASSWORD'], env=cls.env, check=True,
                              capture_output=True).stdout
        cls.env['ANDROID_SIGNING_CERT_SHA256'] = hashlib.sha256(cert).hexdigest()

    @classmethod
    def tearDownClass(cls):
        cls.temp.cleanup()

    def run_helper(self, changes=None, success=True, extra=''):
        env = self.env.copy()
        for key, value in (changes or {}).items():
            if value is None:
                env.pop(key, None)
            else:
                env[key] = value
        script = '''set -e
SIGNING_DIR=""
trap 'if [ -n "$SIGNING_DIR" ]; then rm -rf -- "$SIGNING_DIR"; fi' EXIT
source "$1"
prepare_release_signing
''' + extra
        result = subprocess.run(['bash', '-x', '-c', script, 'test', str(HELPER)],
                                env=env, cwd=self.work, text=True, capture_output=True)
        output = result.stdout + result.stderr
        for name in ['ANDROID_KEYSTORE_PASSWORD', 'ANDROID_KEY_PASSWORD', 'ANDROID_KEYSTORE_BASE64']:
            for value in [self.env.get(name), env.get(name)]:
                if value and value.strip():
                    self.assertNotIn(value, output)
        self.assertEqual(result.returncode == 0, success, output)
        self.assertEqual(list(self.work.glob('soko-signing.*')), [])
        self.assertEqual(hashlib.sha256(self.key.read_bytes()).hexdigest(), self.original_hash)
        return result

    def test_valid_file_and_base64(self):
        self.run_helper()
        self.run_helper({'ANDROID_KEYSTORE_FILE': 'fixture key.jks'})
        self.run_helper({'ANDROID_KEYSTORE_FILE': None, 'ANDROID_KEYSTORE_BASE64': self.encoded},
                        extra='test "$(stat -c %a "$KEYSTORE")" = 600\ntest "$(stat -c %a "$SIGNING_DIR")" = 700\n')

    def test_missing_and_ambiguous_inputs(self):
        for name in ['ANDROID_KEYSTORE_PASSWORD', 'ANDROID_KEY_PASSWORD', 'ANDROID_KEY_ALIAS']:
            for value in [None, '']:
                with self.subTest(name=name, value=value):
                    self.run_helper({name: value}, success=False)
        self.run_helper({'ANDROID_KEYSTORE_FILE': None}, success=False)
        self.run_helper({'ANDROID_KEYSTORE_BASE64': self.encoded}, success=False)

    def test_invalid_inputs_and_private_key_password(self):
        for name in ['ANDROID_KEYSTORE_PASSWORD', 'ANDROID_KEY_PASSWORD', 'ANDROID_KEY_ALIAS']:
            with self.subTest(name=name):
                self.run_helper({name: 'invalid-sentinel-91572'}, success=False)
        self.run_helper({'ANDROID_KEYSTORE_FILE': str(self.work / 'missing')}, success=False)
        self.run_helper({'ANDROID_KEYSTORE_FILE': str(self.work)}, success=False)
        for encoded in ['invalid-sentinel-BASE64!', ' ', base64.b64encode(b'not a key').decode()]:
            self.run_helper({'ANDROID_KEYSTORE_FILE': None, 'ANDROID_KEYSTORE_BASE64': encoded}, success=False)

    def test_expected_certificate_is_required_and_enforced(self):
        for fingerprint in [None, '', 'malformed', '0' * 64]:
            with self.subTest(fingerprint=fingerprint):
                self.run_helper({'ANDROID_SIGNING_CERT_SHA256': fingerprint}, success=False)
        fingerprint = self.env['ANDROID_SIGNING_CERT_SHA256']
        formatted = ':'.join(fingerprint[i:i+2].upper() for i in range(0, 64, 2))
        self.run_helper({'ANDROID_SIGNING_CERT_SHA256': formatted})

    def test_build_fails_before_side_effects_without_explicit_inputs(self):
        # The real repository contains an old ignored .env.signing; it must not
        # be implicitly loaded. No build counter/assets should change on failure.
        counter = ROOT / '.build_number'
        before = counter.read_bytes() if counter.exists() else None
        env = {k: v for k, v in self.env.items() if not k.startswith('ANDROID_KEY')}
        result = subprocess.run(['bash', str(ROOT / 'scripts/build_apks.sh')],
                                env=env, capture_output=True, text=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('must be explicitly supplied', result.stderr)
        self.assertEqual(counter.read_bytes() if counter.exists() else None, before)

    def test_export_is_private_and_never_overwrites(self):
        dest = self.work / 'export.keystore.base64'
        command = ['bash', str(ROOT / 'scripts/export_keystore_base64.sh'), str(self.key), str(dest)]
        result = subprocess.run(command, capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(base64.b64decode(dest.read_bytes()), self.key.read_bytes())
        self.assertEqual(dest.stat().st_mode & 0o777, 0o600)
        self.assertNotIn(self.encoded, result.stdout + result.stderr)
        self.assertNotEqual(subprocess.run(command, capture_output=True).returncode, 0)
        self.assertEqual(base64.b64decode(dest.read_bytes()), self.key.read_bytes())

    def test_real_fixture_signing(self):
        signer = os.environ.get('APKSIGNER') or shutil.which('apksigner')
        if not signer:
            self.skipTest('Set APKSIGNER to enable real fixture signing')
        signer = str(Path(signer).resolve())
        sdk = Path(signer).parents[2]
        aapt2 = Path(signer).with_name('aapt2')
        platforms = sorted((sdk / 'platforms').glob('*/android.jar'))
        if not aapt2.exists() or not platforms:
            self.skipTest('Android SDK aapt2 and android.jar required for APK fixture')
        unsigned = self.work / 'unsigned.apk'
        manifest = self.work / 'AndroidManifest.xml'
        manifest.write_text('''<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="test.soko.signing">
<uses-sdk android:minSdkVersion="26" android:targetSdkVersion="35"/>
<application android:hasCode="false" android:label="Disposable Test"/>
</manifest>''')
        subprocess.run([str(aapt2), 'link', '-I', str(platforms[-1]), '--manifest', str(manifest),
                        '-o', str(unsigned)], check=True, capture_output=True)
        self.env['TEST_APKSIGNER'] = signer
        for mode in ['file', 'base64']:
            changes = {} if mode == 'file' else {'ANDROID_KEYSTORE_FILE': None, 'ANDROID_KEYSTORE_BASE64': self.encoded}
            self.run_helper(changes, extra='''"$TEST_APKSIGNER" sign --min-sdk-version 26 --ks "$KEYSTORE" --ks-key-alias "$KEY_ALIAS" --ks-pass env:ANDROID_KEYSTORE_PASSWORD --key-pass env:ANDROID_KEY_PASSWORD --out signed.apk unsigned.apk
"$TEST_APKSIGNER" verify --min-sdk-version 26 --print-certs signed.apk
''')
        cert = subprocess.run(['keytool', '-exportcert', '-keystore', str(self.key),
                               '-alias', self.env['ANDROID_KEY_ALIAS'], '-storepass:env',
                               'ANDROID_KEYSTORE_PASSWORD'], env=self.env, check=True,
                              capture_output=True).stdout
        for fingerprint, expected_success in [(hashlib.sha256(cert).hexdigest(), True),
                                              ('0' * 64, False), ('', False), ('invalid', False)]:
            env = {**self.env, 'ANDROID_HOME': str(sdk), 'ANDROID_SIGNING_CERT_SHA256': fingerprint}
            result = subprocess.run(['bash', str(ROOT / 'scripts/verify_apk_signature.sh'),
                                     str(self.work / 'signed.apk')], env=env, text=True, capture_output=True)
            self.assertEqual(result.returncode == 0, expected_success, result.stdout + result.stderr)


if __name__ == '__main__':
    unittest.main(verbosity=2)
