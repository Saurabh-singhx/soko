---
name: pr-handoff
description: Open and maintain a focused Soko pull request with exact-head CI evidence and reviewer handoff.
---

# PR handoff

Start from the assigned issue or acceptance condition and the owner-supplied full diff, `git status`, generated-file inventory, and `git diff --check` result. Request missing evidence; do not claim to have run repository commands. Check owner-supplied current PR results for an existing contributor PR; do not duplicate it or push to its fork branch by default. Use one owner-pushed Soko topic branch and conventional title for repository-authored work. Prepare the exact draft `pr.create` request with scope, behavior change, tests, risks, release impact, and pending checks. The owner runs the broker client directly under `soko-author` after socket denial checks pass; model-backed mutation is paused by the runtime tool-control gate in `docs/AGENT_TEAM.md`. The broker cannot push, edit, or mark a PR ready yet: hand those actions and exact-head CI links to the owner. Never claim a local inspection is a platform runtime test. Do not self-review, merge, or invoke release publication.
