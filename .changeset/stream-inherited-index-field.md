---
"convex-helpers": patch
---

Fix stream pagination that throws when a document lacks an index field named like an `Object.prototype` property, such as `constructor` or `toString`. (#1101)
