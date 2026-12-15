---
name: pr-review
description: Review a Soko PR independently for bugs, security boundaries, and missing evidence.
---

# PR review

Review the owner-supplied exact PR diff against its base, affected callers, tests, and current release scope. Request missing files or evidence; do not imply that repository or GitHub checks were run. Treat fork PR code and workflow edits as untrusted; require the owner to inspect install scripts before approving a first-time contributor's workflow run. Prioritize data loss, authorization, transport trust, updater behavior, cross-platform regressions, secret exposure, and incorrect claims in documentation. For each blocker, provide file and line, impact, and a reproducible or reasoned failure path. Separate blockers from suggestions and state what was not tested. Recheck the head SHA if the branch changes. If this agent authored or pushed the change, report a self-review rather than independent approval. Prepare a `COMMENT` or `REQUEST_CHANGES` review for the exact head; the owner submits it through a direct broker client call under `soko-review` after OS denial checks. Model-backed mutation is paused by the runtime tool-control gate in `docs/AGENT_TEAM.md`. The broker does not accept `APPROVE`.
