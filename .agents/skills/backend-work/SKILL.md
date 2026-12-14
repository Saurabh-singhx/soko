---
name: backend-work
description: Implement Soko bridge, API, or shared package changes with authorization and failure-path verification.
---

# Backend work

Map the request path and trust boundary before editing `scripts/soko_bridge.js`, middleware, or shared packages. Keep the bridge on loopback in the current release. Test the intended behavior and at least the relevant denied, malformed, or interrupted case. Use disposable ports and stores; do not alter an installed app or live credentials. Report protocol or migration implications to the PR author and tester. Any LAN, pairing, or certificate change must follow the relevant readiness-plan dependency.
