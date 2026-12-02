---
"convex-helpers": patch
---

`ts-api-spec` and `open-api-spec` now escape string literals, so a literal containing a quote, backslash or newline produces a valid spec with the exact value. (#1093)
