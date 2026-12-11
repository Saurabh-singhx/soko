# History cleanup rehearsal

2026-12-11. Step 03c deferred at owner request. No remote history changed.

Isolated rehearsal with git-filter-repo 2.47.0 removed the keystore and signing example paths and replaced historical default literals. 873 blobs reachable from rewritten branches/tags passed the raw-key/base64/default-credential scan.

**All-ref scan is not clean:** local Codex checkpoint refs retained original blobs. They are not advertised remote branches/tags. The working clone checkpoint refs were left untouched; an actual cleanup must account for these local copies and avoid republishing them.

| Ref | Before | Rehearsal result |
| --- | --- | --- |
| `refs/heads/backup/master-latest-20261124` | `13d0c0d5d9b628af6ca9f4f2269e71f3d4e247ed` | `13d0c0d5d9b628af6ca9f4f2269e71f3d4e247ed` |
| `refs/heads/main` | `bf04542cefcdfdaecbd3511153d1a2522591b53d` | `bf04542cefcdfdaecbd3511153d1a2522591b53d` |
| `refs/heads/master` | `403e06ae2e34be5985e29d035029aa00f909b321` | `403e06ae2e34be5985e29d035029aa00f909b321` |
| `refs/tags/v1.0.1` | `931d3057f2a6bde98e0dc0d42546470596059885` | `931d3057f2a6bde98e0dc0d42546470596059885` |
| `refs/tags/v1.0.2` | `64d4f3042aa58d82a71d4576be2716c962e83fcd` | `64d4f3042aa58d82a71d4576be2716c962e83fcd` |
| `refs/tags/v1.0.3` | `d8e299a664f388319d8e3a700d417339775d11f4` | `d8e299a664f388319d8e3a700d417339775d11f4` |
| `refs/tags/v1.0.4` | `68cb0fd44fbda43dff6313a7400ad4ad0fe569b4` | `68cb0fd44fbda43dff6313a7400ad4ad0fe569b4` |
| `refs/tags/v1.0.5` | `060d5a2d678a6b9f41cbbce336d2b283c7df9da3` | `060d5a2d678a6b9f41cbbce336d2b283c7df9da3` |

Before execution: refresh remote IDs, inspect PR refs/forks/caches/releases, repeat against the approved snapshot, restore the safe placeholder example, and review final trees. The local backup branch is not a new remote branch to publish.

Remote history changes require approval for affected main/master/tag refs and temporary release-workflow disabling during tag updates. Use explicit ref updates with expected-old-value protection, never a blind mirror push. Leave unchanged tags unchanged. Published APKs and third-party copies require separate handling.

Step 03d remains in progress. This report is rehearsal evidence, not a claim that historical exposure is removed.
