---
name: pr-review
description: Review a Soko PR independently for bugs, security boundaries, and missing evidence.
---

# PR review

Read the exact PR diff against its base and the affected callers, tests, and current release scope. Treat fork PR code and workflow edits as untrusted; inspect install scripts before approving a first-time contributor's workflow run. Prioritize data loss, authorization, transport trust, updater behavior, cross-platform regressions, secret exposure, and incorrect claims in documentation. For each blocker, provide file and line, impact, and a reproducible or reasoned failure path. Separate blockers from suggestions and state what was not tested. Recheck the head SHA if the branch changes. If this agent authored or pushed the change, report a self-review rather than independent approval. Comments or reviews on GitHub require a scoped Pull requests credential.
