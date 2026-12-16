---
name: issue-intake
description: Turn a Soko bug report or feature request into a useful GitHub issue without duplicating open work.
---

# Issue intake

Use owner-supplied current open-issue and PR search results to check for the same behavior; request them if absent and do not claim a search was performed. Record the owner's words faithfully, then add reproduction steps or a concrete example, expected behavior, supported platform, evidence, acceptance criteria, and the smallest known risk. State unknowns as unknowns. Link a relevant readiness step only when the owner supplies it; otherwise request the reference. Return a ready-to-post draft and, if the owner authorized tracking, the exact proposed `issue.create` request. The owner runs the broker client directly under `soko-issue` after socket denial checks pass; model-backed mutation is paused by the runtime tool-control gate in `docs/AGENT_TEAM.md`. The broker does not yet update issues. Do not create an issue to manufacture work unrelated to the owner's request.
