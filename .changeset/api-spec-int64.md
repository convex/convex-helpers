---
"convex-helpers": patch
---

Fix `ts-api-spec` failing on bigint literals like `v.literal(1n)`, and `open-api-spec` describing bigint literals, `v.int64()` and `v.commitTs()` with a schema the HTTP API doesn't accept or return. (#1115)
