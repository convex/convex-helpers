---
"convex-helpers": patch
---

`ts-api-spec` and `open-api-spec` now quote field and module names that aren't plain identifiers, such as `my-field`, so the generated spec is valid and keeps the exact name. (#1094)
