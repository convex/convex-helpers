---
"convex-helpers": patch
---

Fix `corsRouter` replacing a `Vary` header set by the route's handler. It now adds `Origin` to it, so caches keep telling the handler's responses apart. (#1111)
