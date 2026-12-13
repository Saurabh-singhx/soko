---
name: pr-handoff
description: Open and maintain a focused Soko pull request with exact-head CI evidence and reviewer handoff.
---

# PR handoff

Start from the assigned issue or acceptance condition and inspect the full diff, `git status`, changed generated files, and `git diff --check`. Check for an existing contributor PR; do not duplicate it or push to its fork branch by default. Use one topic branch and conventional title for repository-authored work. Open a draft PR with scope, behavior change, tests, risks, release impact, and pending checks. After each push, compare the PR head SHA with the CI run head and update the body with direct run links. Mark ready only when the relevant checks pass and unresolved failures are described. Never claim a local inspection is a platform runtime test. Do not self-review, merge, or invoke release publication.
