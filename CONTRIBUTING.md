# Contributing to Soko

Open an issue or check existing issues and PRs before starting a larger change. Fork the repository, make one focused change on your branch, and open a PR against `master`. Use a conventional PR title such as `fix: repair tray icon` or `docs: clarify setup`. Your fork branch may use any name; branches created in the main repository follow the `type/short-topic` convention.

Describe what changed, how you tested it, and which Linux, Windows, or development Android environment you actually used. Include reproduction steps for a bug and the expected result for a feature. The current release scope is Linux and Windows desktop over loopback; Android APKs and phone/browser LAN pairing are not part of the current release.

PR checks run with read-only permissions and no publishing secrets. GitHub may require a maintainer to approve the workflow run for a first-time contributor; that approval only permits CI to run. A reviewer will inspect the diff and results before merge. Please do not include credentials, signing files, personal data, generated release assets, or unrelated dependency updates in the PR.
