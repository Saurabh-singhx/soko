---
name: android-build
description: Work on Soko Android development builds and deferred trust gates without expanding release scope.
---

# Android build

Read the current readiness-plan Android scope and signing documents before touching build or manifest files. Keep local build tests separate from production signing. Use disposable test identities and record package ID, manifest permissions, certificate fingerprint, device/API level, and install or migration outcome when those checks are requested. Do not publish APKs, update release feeds, enable phone/browser LAN pairing, use the protected keystore, or claim Play enrollment without explicit owner direction and the applicable trust gates.
