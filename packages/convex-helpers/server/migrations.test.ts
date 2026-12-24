import { convexTest } from "convex-test";
import type {
  ApiFromModules,
  DataModelFromSchemaDefinition,
  MutationBuilder,
} from "convex/server";
import {
  anyApi,
  defineSchema,
  defineTable,
  internalMutationGeneric,
} from "convex/server";
import { v } from "convex/values";
import { afterEach, describe, expect, test, vi } from "vitest";
import { getStatus, makeMigration, migrationsTable } from "./migrations.js";
import { modules } from "./setup.test.js";

const schema = defineSchema({
  migrations: migrationsTable,
  users: defineTable({ name: v.string(), nickname: v.optional(v.string()) }),
  posts: defineTable({ title: v.string() }),
});
type DataModel = DataModelFromSchemaDefinition<typeof schema>;
const internalMutation = internalMutationGeneric as MutationBuilder<
  DataModel,
  "internal"
>;

const migration = makeMigration(internalMutation, {
  migrationTable: "migrations",
});

export const addNicknames = migration({
  table: "users",
  migrateOne: (_ctx, user) =>
    user.nickname === undefined ? { nickname: user.name[0]! } : undefined,
});
export const touchPosts = migration({
  table: "posts",
  migrateOne: () => undefined,
});

const testApi: ApiFromModules<{
  fns: {
    addNicknames: typeof addNicknames;
    touchPosts: typeof touchPosts;
  };
}>["fns"] = anyApi["migrations.test"] as any;

const ADD_NICKNAMES = "migrations.test:addNicknames";
const TOUCH_POSTS = "migrations.test:touchPosts";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("dry run", () => {
  async function dryRun(users: { name: string; nickname?: string }[]) {
    const t = convexTest(schema, modules);
    await t.run(async (ctx) => {
      for (const user of users) await ctx.db.insert("users", user);
    });
    const debug = vi.spyOn(console, "debug").mockImplementation(() => {});
    await expect(
      t.mutation(testApi.addNicknames, { fn: ADD_NICKNAMES, dryRun: true }),
    ).rejects.toThrow("Dry run");
    return debug.mock.calls.map(([logged]) => logged);
  }

  test("shows the first document that changes, before and after", async () => {
    const logged = await dryRun([
      { name: "Ada", nickname: "Countess" },
      { name: "Bo" },
    ]);

    expect(logged).toEqual([
      expect.objectContaining({
        before: expect.objectContaining({ name: "Bo" }),
        after: expect.objectContaining({ name: "Bo", nickname: "B" }),
      }),
    ]);
  });

  test("shows no change when no document changes", async () => {
    const logged = await dryRun([
      { name: "Ada", nickname: "Countess" },
      { name: "Bo", nickname: "B" },
    ]);

    expect(logged).toEqual([]);
  });
});

describe("getStatus", () => {
  async function withBothMigrationsRun() {
    vi.spyOn(console, "debug").mockImplementation(() => {});
    const t = convexTest(schema, modules);
    for (const [ref, fn] of [
      [testApi.addNicknames, ADD_NICKNAMES],
      [testApi.touchPosts, TOUCH_POSTS],
    ] as const) {
      await t.mutation(ref, { fn, cursor: null });
    }
    return t;
  }

  test("keeps the order of the migrations it is given", async () => {
    const t = await withBothMigrationsRun();
    const { addNicknames, touchPosts } = testApi;

    const statuses = await t.run((ctx) =>
      getStatus(ctx, {
        migrationTable: "migrations",
        migrations: [touchPosts, addNicknames],
      }),
    );
    expect(statuses.map(({ name }) => name)).toEqual([
      TOUCH_POSTS,
      ADD_NICKNAMES,
    ]);
  });

  test("lists all migrations oldest first", async () => {
    const t = await withBothMigrationsRun();

    const statuses = await t.run((ctx) =>
      getStatus(ctx, { migrationTable: "migrations" }),
    );
    expect(statuses.map(({ name }) => name)).toEqual([
      ADD_NICKNAMES,
      TOUCH_POSTS,
    ]);
  });
});

test("the table mismatch error names both tables", async () => {
  vi.spyOn(console, "debug").mockImplementation(() => {});
  const t = convexTest(schema, modules);
  await t.mutation(testApi.addNicknames, { fn: ADD_NICKNAMES, cursor: null });

  await expect(
    t.mutation(testApi.touchPosts, { fn: ADD_NICKNAMES }),
  ).rejects.toThrow("Table mismatch: users !== posts.");
});
