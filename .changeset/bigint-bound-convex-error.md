---
"convex-helpers": patch
---

Fix zod4 custom functions throwing a TypeError instead of a ConvexError when a bigint argument fails a bound check. The issue list now keeps bigint bounds as Convex values instead of JSON serializing them. (#1105)
