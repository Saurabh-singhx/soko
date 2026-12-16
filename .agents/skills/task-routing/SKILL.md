---
name: task-routing
description: Route a Soko owner request to one bounded issue, specialist, and verification path.
---

# Task routing

Read `docs/AGENT_TEAM.md` and the current `docs/PRODUCTION_READINESS_PLAN.md` progress section. Convert the owner's report into observed behavior, expected behavior, affected platform, and one observable acceptance condition. Check for an existing issue or PR before routing when read-only access is available; otherwise ask the owner for that information. Choose one domain specialist by affected code and one verification path by risk. For an authorized implementation, invoke the specialist in an isolated branch/worktree, then invoke `test-runner` on its exact commit in a separate checkout. Give the tester the acceptance condition, diff or branch, changed files, and specialist's test results. Do not treat a specialist's own checks as independent testing. Report the branch, exact head SHA, changed files, commands and results, skipped checks, visual check, and next owner action. Do not invoke GitHub roles as subagents or give any coding agent a broker socket. Keep Android LAN and APK release work deferred unless the owner explicitly reopens that scope. A role name does not confer GitHub access; check the active identity and credential boundary before mutation.
