---
name: windows-desktop
description: Change or verify Soko Windows desktop behavior with real Windows evidence when required.
---

# Windows desktop

Trace Windows-specific paths, process lifecycle, tray, installer, startup, and updater behavior before changing shared code. Run static and cross-platform tests locally, then use a Windows runner or device for behavior that depends on Windows. Record which checks actually ran on Windows. Do not use or expose signing secrets during ordinary PR work. A successful Linux build is not Windows runtime evidence; leave installation and upgrade checks pending until performed.
