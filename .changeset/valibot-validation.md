---
"convex-helpers": patch
---

Add `convex-helpers/server/valibot`, to validate function arguments and return values with [Valibot](https://valibot.dev) schemas: `vbCustomQuery`, `vbCustomMutation` and `vbCustomAction` are the equivalents of the Zod custom functions, `vbid` is for document IDs, and `valibotToConvex` and `valibotOutputToConvex` turn Valibot schemas into Convex validators (#1120).
