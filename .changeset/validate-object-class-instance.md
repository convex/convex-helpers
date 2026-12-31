---
"convex-helpers": patch
---

Fix the `validate` error for class instances passed to an object validator. It now says "Expected `object`, got `Date`" instead of the reverse. (#1119)
