---
name: merge-gate
description: Verify Soko PR merge conditions immediately before an authorized merge and confirm master CI afterward.
---

# Merge gate

Read the current PR head SHA, base, draft status, branch protection, required check conclusions, review findings, and test evidence. Require the owner's explicit merge request or a separately recorded standing merge policy for this class of change; a green check alone is insufficient. For a visible UI change, require recorded owner visual acceptance. Stop if evidence is stale, a blocker remains, or the PR changes while checking. Merge only the named PR, then verify the merge commit and `master` CI. Never dispatch a release, alter branch protection, or use a personal credential in place of a scoped merge identity.
