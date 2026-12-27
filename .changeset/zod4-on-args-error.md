---
"convex-helpers": minor
---

Add an optional `onArgsError` hook to the Zod 4 custom function builders (`zCustomQuery`, `zCustomMutation`, `zCustomAction`). When a function's arguments fail its Zod schema, the hook receives the error plus `{ ctx, args }` and can throw the app's own error shape instead of the default `ConvexError({ ZodError })`; if the hook returns, the default error still applies. (#1104, #1117)
