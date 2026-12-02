---
"convex-helpers": patch
---

`ts-api-spec` and `open-api-spec` now escape string literals and quote field and module names that aren't plain identifiers, so a literal like `12" LP` or a field like `my-field` produces a valid spec with the exact value. (#1093, #1094)
