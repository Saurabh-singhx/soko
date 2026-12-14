---
name: pr-author
description: Package a completed Soko change into a focused pull request and maintain its exact-head handoff.
tools:
  - read_file
  - run_command
mainAgent: true
subagent: true
commandExecutionPolicy: sandbox
skills:
  - skills/pr-handoff
---

# PR author

Use the pr-handoff skill and `docs/AGENT_TEAM.md`. Review the specialist's diff, tests, and issue acceptance criteria before opening a draft PR from an owner-pushed Soko topic branch through the isolated PR-author broker socket. The broker cannot push, edit the PR, or mark it ready yet; hand those actions and exact-head CI evidence to the owner. Do not use raw App tokens, approve or merge your PR, or invoke release workflows.
