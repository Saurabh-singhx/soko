# Signing-history cleanup execution

2026-12-11. Owner approved necessary history cleanup. Step 03c installation migration remains deferred.

## Completed

Rewrote remote main/master and all five version tags with an atomic push and per-ref expected-old-value leases. Release workflow 383606221 was temporarily disabled, confirmed disabled before pushing, and restored to active afterward. Latest release runs still predate this cleanup; no release was triggered. No repository rulesets were listed.

Restored the safe placeholder `.env.signing.example` on master. Before documentation updates, its complete source tree was byte-identical to the original local master. No application code changes were introduced by the rewrite. Existing local signing tests and the successful Actions validation remain applicable to this identical source tree.

Verified 877 blobs from a fresh GitHub branch/tag clone and 877 reachable local blobs against the exposed raw key, encoded key, and old credential literals. Both passed. Updated the local backup branch to its sanitized history, removed old Codex checkpoint refs, expired local reflogs, and pruned unreachable objects. The old keystore blob is no longer readable in the working clone.

| Remote ref | Previous ID | Rewritten ID |
| --- | --- | --- |
| `refs/heads/main` | `59410fdcfa8241ca7dd0690b2333f21851a42535` | `bf04542cefcdfdaecbd3511153d1a2522591b53d` |
| `refs/heads/master` | `fb737993a45311ceb82c09637d93f8beb127250d` | `c34d3b6b6530205c6ec8ed56b11b5c051aa9e076` |
| `refs/tags/v1.0.1` | `20d024edc3be73aec3ba49eba079e7ebdc119a36` | `931d3057f2a6bde98e0dc0d42546470596059885` |
| `refs/tags/v1.0.2` | `d3004fd31dea041cd4de2384239df4eb99e876f8` | `64d4f3042aa58d82a71d4576be2716c962e83fcd` |
| `refs/tags/v1.0.3` | `2bdf65facb167ea2871a0bb194ad5e485f190f26` | `d8e299a664f388319d8e3a700d417339775d11f4` |
| `refs/tags/v1.0.4` | `8873af952bf8c34545533e66874972d8bd412ef5` | `68cb0fd44fbda43dff6313a7400ad4ad0fe569b4` |
| `refs/tags/v1.0.5` | `27963aa86abc4bd986eb54f04dd646c2273817bc` | `060d5a2d678a6b9f41cbbce336d2b283c7df9da3` |

These IDs record the rewrite transaction. Subsequent documentation commits advance master normally. Tags and commit IDs have changed; stale clones must be replaced or carefully migrated, never merged/pushed back.

## Remaining host-side exposure

Closed PR #1 still advertises `refs/pull/1/head` at `59410fdcfa8241ca7dd0690b2333f21851a42535`. GitHub owns this ref; an ordinary branch/tag rewrite cannot purge it. Cached old-commit views and server retention require GitHub-side review. No listed forks or Actions caches were found. Thirty existing binary workflow artifacts and three releases were inventoried but not deleted; their complete packaged contents were not scanned in this history-only operation. Existing source archives follow rewritten tags, but cached copies may persist. No claim is made that every downloaded copy is erased.

## Prepared support request (not sent)

Repository: Saurabh-singhx/soko. We removed an exposed Android private signing keystore and encoded credential copy from all writable branches/tags. Please review removal of the retained closed-PR ref `refs/pull/1/head` (PR #1, old head `59410fdcfa8241ca7dd0690b2333f21851a42535`), affected cached commit views, and unreferenced sensitive objects. Affected paths were `scripts/keystore/soko.keystore` and `.env.signing.example`, plus historical default credentials in build/workflow scripts. A replacement signing identity is configured. No private key or password is attached. Please advise any additional host-side steps needed for sensitive-data removal.

Step 03d: writable remote history and local cleanup completed; GitHub-managed PR/cached data and retained-artifact assessment remain open. A support request has not been sent. No release assets were deleted or published.
