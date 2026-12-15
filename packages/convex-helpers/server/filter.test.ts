import { filter } from "./filter.js";
import { convexTest } from "convex-test";
import { v } from "convex/values";
import { expect, test } from "vitest";
import { defineSchema, defineTable } from "convex/server";
import { modules } from "./setup.test.js";

const schema = defineSchema({
  tableA: defineTable({
    count: v.number(),
  }),
  tableB: defineTable({
    tableAId: v.id("tableA"),
    name: v.string(),
  }),
});

test("filter", async () => {
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    for (let i = 0; i < 10; i++) {
      const tableAId = await ctx.db.insert("tableA", { count: i });
      await ctx.db.insert("tableB", { tableAId, name: String(i) });
    }
  });
  const evens = await t.run((ctx) =>
    filter(ctx.db.query("tableA"), (c) => c.count % 2 === 0).collect(),
  );
  expect(evens).toMatchObject([
    { count: 0 },
    { count: 2 },
    { count: 4 },
    { count: 6 },
    { count: 8 },
  ]);
  // For comparison, even filters that were possible before, it's much more
  // readable to use the JavaScript filter.
  const evensBuiltin = await t.run((ctx) =>
    ctx.db
      .query("tableA")
      // eslint-disable-next-line @convex-dev/no-filter-in-query
      .filter((q) => q.eq(q.mod(q.field("count"), 2), 0))
      .collect(),
  );
  expect(evens).toMatchObject(evensBuiltin);

  const withLookup = await t.run((ctx) =>
    filter(
      ctx.db.query("tableB"),
      async (c) => ((await ctx.db.get("tableA", c.tableAId))?.count ?? 0) > 5,
    ).collect(),
  );
  expect(withLookup).toMatchObject([
    { name: "6" },
    { name: "7" },
    { name: "8" },
    { name: "9" },
  ]);

  // Check that ordering works, before or after the filter.
  const withOrder = await t.run((ctx) =>
    filter(ctx.db.query("tableA").order("desc"), (c) => c.count > 5).collect(),
  );
  expect(withOrder).toMatchObject([
    { count: 9 },
    { count: 8 },
    { count: 7 },
    { count: 6 },
  ]);

  const withOrderAfter = await t.run((ctx) =>
    filter(ctx.db.query("tableA"), (c) => c.count > 5)
      .order("desc")
      .collect(),
  );
  expect(withOrderAfter).toMatchObject([
    { count: 9 },
    { count: 8 },
    { count: 7 },
    { count: 6 },
  ]);
});

test("filter take", async () => {
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    for (let i = 0; i < 10; i++) {
      await ctx.db.insert("tableA", { count: i });
    }
  });

  // take(0) returns [] without reading or running the predicate, like native.
  const zero = await t.run(async (ctx) => {
    const seen: number[] = [];
    const page = await filter(ctx.db.query("tableA"), (c) => {
      seen.push(c.count);
      return true;
    }).take(0);
    return { page, seen };
  });
  expect(zero.page).toEqual([]);
  expect(zero.seen).toEqual([]);
  expect(await t.run((ctx) => ctx.db.query("tableA").take(0))).toEqual([]);

  // take(n) returns the first n matches and stops evaluating after that.
  for (const n of [1, 2]) {
    const { page, seen } = await t.run(async (ctx) => {
      const seen: number[] = [];
      const page = await filter(ctx.db.query("tableA"), (c) => {
        seen.push(c.count);
        return c.count % 2 === 1;
      }).take(n);
      return { page, seen };
    });
    expect(page.map((d) => d.count)).toEqual([1, 3].slice(0, n));
    expect(seen).toEqual([0, 1, 2, 3].slice(0, n * 2));
  }

  // Fewer than n matches returns all of them.
  const few = await t.run((ctx) =>
    filter(ctx.db.query("tableA"), (c) => c.count > 6).take(5),
  );
  expect(few.map((d) => d.count)).toEqual([7, 8, 9]);

  // Invalid n throws the same error as native take(n).
  for (const n of [-1, 1.5, NaN, Infinity]) {
    const native = await t
      .run((ctx) => ctx.db.query("tableA").take(n))
      .then(
        () => undefined,
        (e: Error) => e.message,
      );
    expect(native).toContain("must be a non-negative integer");
    await expect(
      t.run((ctx) => filter(ctx.db.query("tableA"), () => true).take(n)),
    ).rejects.toThrow(native!);
  }
});
