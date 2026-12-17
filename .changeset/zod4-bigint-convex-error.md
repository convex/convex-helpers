---
"convex-helpers": patch
---

Fix zod4 custom functions throwing a TypeError instead of a ConvexError when a bigint argument fails a bound check. Zod issues are now passed to the ConvexError as Convex values instead of round-tripping through JSON.
