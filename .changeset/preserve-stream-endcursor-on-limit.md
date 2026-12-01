---
"convex-helpers": patch
---

Preserve `endCursor` as `continueCursor` when a bounded stream `paginate` call hits `maximumRowsRead` or `maximumBytesRead`, preventing `usePaginatedQuery` splits from dropping rows between the read limit and `endCursor`. (#1092)
