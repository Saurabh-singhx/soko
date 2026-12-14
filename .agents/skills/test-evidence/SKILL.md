---
name: test-evidence
description: Produce reproducible Soko test evidence for a PR at its exact head SHA.
---

# Test evidence

Use an isolated checkout and disposable configuration for network, signing, or upload tests. Treat fork code as untrusted: use read-only PR CI without publishing secrets, and report first-time contributor workflow approval as pending until a maintainer inspects it. Run the smallest meaningful tests for the change, then inspect required GitHub checks at the exact head SHA. For frontend work, include a visual check path; for Windows or Android, distinguish an actual target-platform test from inspection on Linux. Report command, environment, revision, result, skipped checks, and remaining risk. Do not weaken a test or edit production code in the tester role. Treat a passed workflow check as evidence only for the steps it actually ran.
