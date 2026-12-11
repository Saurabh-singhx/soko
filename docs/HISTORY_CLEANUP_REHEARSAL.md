# History cleanup rehearsal — superseded

The initial rehearsal passed a branch/tag scan but retained local checkpoint copies. Its original before/after table was incorrect because the source IDs had already been rewritten. Do not use that table for ref operations.

See [the verified execution manifest](HISTORY_CLEANUP_RESULT.md) for actual previous and rewritten remote IDs, fresh-clone verification, and remaining host-side exposure.
