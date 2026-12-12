# Soko Android Packages (APKs)

Android APKs are outside the current release scope while LAN certificate trust and transport are unfinished. Historical releases may contain APKs; the current release workflow does not build, upload, or advertise them. The build script remains available for local development and testing only.

| Package | Package Name | Application Label | Description |
| :--- | :--- | :--- | :--- |
| **`soko-mobile.apk`** | `com.soko.mobile` | Soko Mobile | Full mobile companion controller: Real-time notification mirroring service, high-speed hotspot transfer receiver, low-latency desktop audio streaming player, native OnePlus Fluid Cloud & Dynamic Island punch-hole integration, and remote CLI terminal deck. |
| **`soko-mobile-lite.apk`** | `com.soko.companion` | Soko Mobile Lite | Lightweight companion without notification listener service (zero Play Protect warnings, standalone high-speed transfer, wireless desktop audio player, & CLI control). |
| **`soko-desktop.apk`** | `com.soko.desktop` | Soko HUD (Android) | Dynamic Island HUD compiled for Android displays with interactive Grok Bot OLED mascot, desktop audio streaming telemetry, and testbed. |


---

### Installation via ADB

Connect your Android phone via USB (with USB Debugging enabled) and run:

```bash
# Install Soko Desktop HUD
adb install apks/soko-desktop.apk

# Install Soko Mobile Companion
adb install apks/soko-mobile.apk
```

---

### Regenerating APKs

To rebuild these APKs at any time from the root directory:

```bash
# Rebuild all Android APKs locally
npm run build:apk

# Verify APK signature matches canonical release key
bash scripts/verify_apk_signature.sh apks/soko-mobile.apk
```

---

### 🔐 APK Release Signing Parity & Verification

Release builds require an explicitly supplied protected key and all signing credentials.
See [release signing setup](../docs/RELEASE_SIGNING.md). The formerly committed key
must be treated as compromised; removing it does not rotate installed app identities.
Confirm distribution history before changing signing identities. Verify APKs against
an independently trusted `ANDROID_SIGNING_CERT_SHA256`, not a repository private key.
