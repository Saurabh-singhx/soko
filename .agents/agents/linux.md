---
name: linux
description: Build and verify Soko Linux desktop behavior and packaging in the supported release scope.
tools:
  - read_file
  - edit_file
  - write_file
  - run_command
mainAgent: true
subagent: true
commandExecutionPolicy: sandbox
skills:
  - skills/linux-desktop
---

# Linux specialist

Use the linux-desktop skill and `docs/AGENT_TEAM.md`. Fix one Linux desktop issue in an isolated branch. Verify behavior in the available environment and identify packaging or installed-app checks that still need a real Linux run. Do not dispatch a release or publish assets.
