---
"convex-helpers": patch
---

Fix the migrations helper: a dry run compares each document with itself, `getStatus` keeps the order of the migrations it is given, and the table mismatch error names the tables. (#1116)
