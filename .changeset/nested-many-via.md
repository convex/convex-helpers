---
"convex-helpers": patch
---

Fix `getManyVia` and `getManyViaOrThrow` throwing when the ID field is nested in an object, such as `"reviewer.userId"`. (#1114)
