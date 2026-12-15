---
"convex-helpers": patch
---

Fix `filter(...).take(n)` to return `[]` for `take(0)` without reading, and to throw for a negative or non-integer `n`, like native `take(n)`. (#1108)
