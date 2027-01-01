import * as vb from "valibot";
import { convexTest } from "convex-test";
import * as srv from "convex/server";
import * as cv from "convex/values";
import { describe, expect, expectTypeOf, test } from "vitest";
import { modules } from "./setup.test.js";
import { customCtx, NoOp } from "./customFunctions.js";
import * as vbt from "./valibot.js";
import type { Equals } from "../index.js";
import { validate } from "../validators.js";

const {
  actionGeneric,
  anyApi,
  defineSchema,
  defineTable,
  mutationGeneric,
  queryGeneric,
} = srv;
const { v, ConvexError } = cv;
const {
  valibotOutputToConvex,
  valibotOutputToConvexFields,
  valibotToConvex,
  valibotToConvexFields,
  vbCustomAction,
  vbCustomMutation,
  vbCustomQuery,
  vbid,
  withSystemFields,
} = vbt;

type AnySchema = vb.GenericSchema | vb.GenericSchemaAsync;
type Check<A, E> =
  Equals<A, E> extends true
    ? unknown
    : "Expected type must exactly match the converted validator type";

function checkIn<S extends AnySchema, E extends cv.GenericValidator>(
  schema: S,
  expected: E & Check<vbt.ConvexValidatorFromValibot<S>, E>,
) {
  expect(valibotToConvex(schema)).toEqual(expected);
}
function checkOut<S extends AnySchema, E extends cv.GenericValidator>(
  schema: S,
  expected: E & Check<vbt.ConvexValidatorFromValibotOutput<S>, E>,
) {
  expect(valibotOutputToConvex(schema)).toEqual(expected);
}
function checkBoth<S extends AnySchema, E extends cv.GenericValidator>(
  schema: S,
  expected: E &
    Check<vbt.ConvexValidatorFromValibot<S>, E> &
    Check<vbt.ConvexValidatorFromValibotOutput<S>, E>,
) {
  expect(valibotToConvex(schema)).toEqual(expected);
  expect(valibotOutputToConvex(schema)).toEqual(expected);
}
function unordered<
  Type,
  Members extends cv.Validator<any, "required", any>[],
  IsOptional extends cv.OptionalProperty,
  FieldPaths extends string,
>(
  union: cv.VUnion<Type, Members, IsOptional, FieldPaths>,
): cv.VUnion<Type, Members[number][], IsOptional, FieldPaths> {
  return union;
}
function expectUnsupported(...schemas: AnySchema[]) {
  for (const schema of schemas) {
    expect(() => valibotToConvex(schema)).toThrowError(/is not supported/);
    expect(() => valibotOutputToConvex(schema)).toThrowError(
      /is not supported/,
    );
  }
}

const vbString = vb.string();
const vbNumber = vb.number();
const str = () => v.string();
const num = () => v.number();
const opt = v.optional;
const strOrNull = () => v.union(str(), v.null());
const optStrOrNull = () => opt(strOrNull());
const defaultX = () => "x";
const isString = (x: unknown) => typeof x === "string";
const lazyString = () => vbString;
const lazyAsyncString = () => Promise.resolve(vbString);
const toLength = (s: string) => s.length;
const parseNum = (s: string) => Number(s);
const fallbackString = (s: string | undefined) => s ?? "fallback";
const isNonEmpty = async (value: string) => value.length > 0;
const startsWithOk = async (s: string) => s.startsWith("ok");
const isOrdered = (input: { start: number; end: number }) =>
  input.start < input.end;

describe("valibotToConvex / valibotOutputToConvex", () => {
  test("primitives and literals", () => {
    checkBoth(vbString, str());
    checkBoth(vbNumber, num());
    checkBoth(vb.nan(), num());
    checkBoth(vb.bigint(), v.int64());
    checkBoth(vb.boolean(), v.boolean());
    checkBoth(vb.null(), v.null());
    checkBoth(vb.any(), v.any());
    checkBoth(vb.unknown(), v.any());
    checkBoth(vb.never(), v.union());
    checkBoth(vb.literal("hi"), v.literal("hi"));
    checkBoth(vb.literal(42), v.literal(42));
    checkBoth(vb.literal(42n), v.literal(42n));
    checkBoth(vb.literal(true), v.literal(true));
  });
  test("picklist and enums", () => {
    checkBoth(vb.picklist(["a", "b"]), v.union(v.literal("a"), v.literal("b")));
    enum Color {
      Red = "red",
      Blue = "blue",
    }
    checkBoth(
      vb.enum(Color),
      unordered(v.union(v.literal(Color.Red), v.literal(Color.Blue))),
    );
    enum Rank {
      Low = 0,
      High = 1,
    }
    checkBoth(
      vb.enum(Rank),
      unordered(v.union(v.literal(Rank.Low), v.literal(Rank.High))),
    );
  });
  test("array and object shapes", () => {
    checkBoth(vb.array(vbString), v.array(str()));
    const fields = { name: vbString, age: vb.optional(vbNumber) };
    const expected = v.object({ name: str(), age: opt(num()) });
    checkBoth(vb.object(fields), expected);
    checkBoth(vb.looseObject(fields), expected);
    checkBoth(vb.strictObject(fields), expected);
    checkBoth(vb.objectWithRest(fields, vb.boolean()), expected);
  });
  test("tuples", () => {
    checkBoth(vb.tuple([vbString]), v.array(v.union(str())));
    const sn = v.array(v.union(str(), num()));
    checkBoth(vb.tuple([vbString, vbNumber]), sn);
    checkBoth(vb.strictTuple([vbString, vbNumber]), sn);
    checkBoth(vb.looseTuple([vbString, vbNumber]), v.array(v.any()));
    checkBoth(
      vb.tupleWithRest([vbString, vbNumber], vb.boolean()),
      v.array(v.union(str(), num(), v.boolean())),
    );
  });
  test("union, variant, intersect, custom, lazy, instance", () => {
    checkBoth(vb.union([vbString, vbNumber]), v.union(str(), num()));
    const inner = vb.variant("kind", [
      vb.object({ kind: vb.literal("num"), value: vbNumber }),
    ]);
    checkBoth(
      vb.variant("type", [
        vb.object({ type: vb.literal("a"), text: vbString }),
        vb.object({ type: vb.literal("b"), nested: inner }),
      ]),
      v.union(
        v.object({ type: v.literal("a"), text: str() }),
        v.object({
          type: v.literal("b"),
          nested: v.union(v.object({ kind: v.literal("num"), value: num() })),
        }),
      ),
    );
    checkBoth(
      vb.intersect([vb.object({ a: vbString }), vb.object({ b: vbNumber })]),
      v.any(),
    );
    checkBoth(vb.custom<string>(isString), v.any());
    checkBoth(vb.lazy(lazyString), str());
    checkBoth(vb.lazyAsync(lazyAsyncString), v.any());
    checkBoth(vb.instance(ArrayBuffer), v.bytes());
  });
  test("records", () => {
    checkBoth(vb.record(vbString, vbNumber), v.record(str(), num()));
    const recUser = v.record(v.id("users"), num());
    checkBoth(vb.record(vbid("users"), vbNumber), recUser);
    const recUnion = v.record(v.union(v.id("users"), v.id("docs")), num());
    checkBoth(
      vb.record(vb.union([vbid("users"), vbid("docs")]), vbNumber),
      recUnion,
    );
    const recAB = v.object({ a: opt(num()), b: opt(num()) });
    checkBoth(vb.record(vb.picklist(["a", "b"]), vbNumber), recAB);
    checkBoth(
      vb.record(vb.literal("user"), vbNumber),
      v.object({ user: opt(num()) }),
    );
  });
  test("record without possible keys", () => {
    const schema = vb.record(vb.never(), vbString);
    checkBoth(schema, v.record(v.union(), str()));
  });
  test("optional, exactOptional, undefinedable", () => {
    checkBoth(vb.optional(vbString), opt(str()));
    checkIn(vb.optional(vbString, "x"), opt(str()));
    checkOut(vb.optional(vbString, "x"), str());
    checkIn(vb.optional(vbString, defaultX), opt(str()));
    checkOut(vb.optional(vbString, defaultX), str());
    checkIn(vb.optional(vb.nullable(vbString), null), optStrOrNull());
    checkOut(vb.optional(vb.nullable(vbString), null), strOrNull());
    checkBoth(vb.exactOptional(vbString), opt(str()));
    checkIn(vb.exactOptional(vbString, "x"), opt(str()));
    checkOut(vb.exactOptional(vbString, "x"), str());
    checkIn(vb.exactOptional(vbString, defaultX), opt(str()));
    checkOut(vb.exactOptional(vbString, defaultX), str());
    const exactDefault = vb.exactOptional(vb.optional(vbString), "x");
    checkBoth(exactDefault, opt(str()));
    checkBoth(vb.undefinedable(vbString), opt(str()));
    checkIn(vb.undefinedable(vbString, "x"), opt(str()));
    checkOut(vb.undefinedable(vbString, "x"), str());
    checkIn(vb.undefinedable(vbString, defaultX), opt(str()));
    checkOut(vb.undefinedable(vbString, defaultX), str());
  });
  test("nullable and nullish", () => {
    checkBoth(vb.nullable(vbString), strOrNull());
    checkIn(vb.nullable(vbString, "x"), strOrNull());
    checkOut(vb.nullable(vbString, "x"), str());
    checkIn(vb.nullable(vbString, defaultX), strOrNull());
    checkOut(vb.nullable(vbString, defaultX), str());
    checkBoth(vb.nullable(vbString, null), strOrNull());
    checkBoth(vb.nullish(vbString), optStrOrNull());
    checkIn(vb.nullish(vbString, "x"), optStrOrNull());
    checkOut(vb.nullish(vbString, "x"), str());
    checkIn(vb.nullish(vbString, defaultX), optStrOrNull());
    checkOut(vb.nullish(vbString, defaultX), str());
    checkIn(vb.nullish(vbString, null), optStrOrNull());
    checkOut(vb.nullish(vbString, null), strOrNull());
  });
  test("nonOptional, nonNullable, nonNullish", () => {
    checkBoth(vb.nonOptional(vbString), str());
    checkBoth(vb.nonOptional(vb.optional(vbString)), str());
    checkBoth(vb.nonNullable(vbString), str());
    checkBoth(vb.nonNullable(vb.nullable(vbString)), v.union(str()));
    checkBoth(vb.nonNullable(vb.null()), v.union());
    checkBoth(vb.nonNullable(vb.optional(vb.null())), opt(v.union()));
    checkBoth(vb.nonNullish(vbString), str());
    checkBoth(vb.nonNullish(vb.nullish(vbString)), v.union(str()));
    checkBoth(vb.nonNullish(vb.nullable(vbString)), v.union(str()));
  });
  test("nullable and optional nesting", () => {
    checkBoth(vb.nullable(vb.optional(vbString)), optStrOrNull());
    checkBoth(vb.optional(vb.nullable(vbString)), optStrOrNull());
  });
  test("pipes and transformations", () => {
    checkBoth(vb.pipe(vbString, vb.minLength(2), vb.regex(/^[a-z]+$/)), str());
    const transformed = vb.pipe(vbString, vb.transform(toLength));
    checkIn(transformed, str());
    checkOut(transformed, v.any());
    const toNumPipe = vb.pipe(vbString, vb.transform(parseNum), vbNumber);
    checkIn(toNumPipe, str());
    checkOut(toNumPipe, num());
    const picklist = vb.picklist(["a", "b"] as string[]);
    const picklistPipe = vb.pipe(picklist, vb.trim(), vb.toLowerCase());
    type P = cv.VUnion<string, cv.VLiteral<string>[]>;
    const pickIn = v.union(v.literal("a"), v.literal("b")) as never as P;
    checkIn(picklistPipe, pickIn);
    checkOut(picklistPipe, str());
    const brandedString = vb.pipe(vbString, vb.brand("UserId"));
    checkIn(brandedString, str());
    checkOut(brandedString, str() as cv.VString<string & vb.Brand<"UserId">>);
    const brandedNumber = vb.pipe(vbNumber, vb.brand("Cents"));
    checkIn(brandedNumber, num());
    checkOut(brandedNumber, num() as cv.VFloat64<number & vb.Brand<"Cents">>);
    const objSchema = vb.object({ name: vbString });
    const brandedObject = vb.pipe(objSchema, vb.brand("Entity"));
    checkIn(brandedObject, v.object({ name: str() }));
    checkOut(
      brandedObject,
      v.object({ name: str() }) as cv.VObject<
        { name: string } & vb.Brand<"Entity">,
        { name: cv.VString },
        "required",
        "name"
      >,
    );
    const toNumber = vb.pipe(vbString, vb.toNumber());
    checkIn(toNumber, str());
    checkOut(toNumber, num());
    const toBigint = vb.pipe(vbString, vb.toBigint());
    checkIn(toBigint, str());
    checkOut(toBigint, v.int64());
    const toBoolean = vb.pipe(vbString, vb.toBoolean());
    checkIn(toBoolean, str());
    checkOut(toBoolean, v.boolean());
    checkBoth(vb.pipe(vbNumber, vb.toMinValue(1), vb.toMaxValue(5)), num());
    const toString = vb.pipe(vbNumber, vb.toString());
    checkIn(toString, num());
    checkOut(toString, str());
    checkBoth(vb.pipe(vb.pipe(vbString, vb.trim()), vb.minLength(2)), str());
    const optPipe = vb.pipe(
      vb.optional(vbString),
      vb.transform(fallbackString),
    );
    const pipeObj = vb.object({ name: optPipe });
    checkIn(pipeObj, v.object({ name: opt(str()) }));
    checkOut(pipeObj, v.object({ name: opt(v.any()) }));
  });
  test("unsupported schemas throw", () => {
    expectUnsupported(vb.date(), vb.map(vbString, vbNumber), vb.set(vbString));
    expectUnsupported(vb.symbol(), vb.promise(), vb.blob(), vb.file());
    expectUnsupported(vb.function_(), vb.void_(), vb.undefined_());
    expectUnsupported(vb.instance(Date));
    const optionalArray = vb.array(vb.optional(vbString));
    const arrayErr = "Arrays of optional values are not supported";
    expect(() => valibotToConvex(optionalArray)).toThrowError(arrayErr);
    expect(() => valibotOutputToConvex(optionalArray)).toThrowError(arrayErr);
    const toDate = vb.pipe(vbString, vb.toDate());
    checkIn(toDate, str());
    const dateErr =
      "The output of Valibot action to_date is not supported in Convex";
    expect(() => valibotOutputToConvex(toDate)).toThrowError(dateErr);
  });
  test("recursive lazy schema and reused schema", () => {
    const recursive: vb.GenericSchema = vb.object({
      name: vbString,
      children: vb.array(vb.lazy(() => recursive)),
    });
    const expected = v.object({ name: str(), children: v.array(v.any()) });
    const inputValidator = valibotToConvex(recursive);
    expect(inputValidator).toEqual(expected);
    expect(valibotOutputToConvex(recursive)).toEqual(expected);
    expectTypeOf<typeof inputValidator>().toEqualTypeOf<cv.GenericValidator>();
    const shared = vb.object({ name: vbString });
    const child = v.object({ name: str() });
    checkBoth(
      vb.object({ first: shared, second: shared }),
      v.object({ first: child, second: child }),
    );
  });
  test("vbid wrappers, system fields and fields helpers", () => {
    checkBoth(vbid("users"), v.id("users"));
    checkBoth(vb.pipe(vbid("users"), vb.minLength(1)), v.id("users"));
    checkBoth(vb.optional(vbid("users")), opt(v.id("users")));
    checkBoth(
      vb.fallback(vbid("users"), "users_1" as cv.GenericId<"users">),
      v.id("users"),
    );
    const userFields = { name: vbString, age: vb.optional(vbNumber) };
    const sys = withSystemFields("users", userFields);
    const expectedKeys = ["name", "age", "_id", "_creationTime"];
    expect(Object.keys(sys)).toEqual(expectedKeys);
    const convexFields = valibotToConvexFields(sys);
    expect(convexFields).toEqual({
      name: str(),
      age: opt(num()),
      _id: v.id("users"),
      _creationTime: num(),
    });
    type UserIdValidator = cv.VId<cv.GenericId<"users">>;
    expectTypeOf(convexFields._id).toEqualTypeOf<UserIdValidator>();
    expect(valibotOutputToConvexFields(sys)).toEqual(convexFields);
    const fieldsSchema = defineSchema({
      users: defineTable(valibotToConvexFields(userFields)),
      posts: defineTable(
        valibotOutputToConvexFields({ title: vbString, views: vbNumber }),
      ),
    });
    expect(fieldsSchema).toBeDefined();
  });
  test("validators accept the values that Valibot accepts and returns", () => {
    const schema = vb.object({
      id: vbid("users"),
      trimmed: vb.pipe(vbString, vb.trim(), vb.minLength(1)),
      length: vb.pipe(vbString, vb.transform(toLength)),
      number: vb.pipe(vbString, vb.toNumber()),
      withDefault: vb.optional(vbString, "x"),
      nullDefault: vb.nullish(vbString, null),
      optional: vb.pipe(vb.optional(vbString), vb.transform(fallbackString)),
      record: vb.record(vb.picklist(["a", "b"]), vbNumber),
      tuple: vb.tuple([vbString, vb.bigint()]),
      variant: vb.variant("type", [
        vb.object({ type: vb.literal("a"), a: vbString }),
        vb.object({ type: vb.literal("b"), b: vb.nullable(vbNumber) }),
      ]),
    });
    const input: vb.InferInput<typeof schema> = {
      id: "users_1" as cv.GenericId<"users">,
      trimmed: " a ",
      length: "abc",
      number: "3",
      record: { a: 1 },
      tuple: ["a", 1n],
      variant: { type: "b", b: null },
    };
    const output = vb.parse(schema, input);
    expect(output).toMatchObject({ length: 3, number: 3, withDefault: "x" });
    const inputValidator = valibotToConvex(schema);
    const outputValidator = valibotOutputToConvex(schema);
    expect(validate(inputValidator, input)).toBe(true);
    expect(validate(outputValidator, output)).toBe(true);
    expect(validate(inputValidator, output)).toBe(false);
    expect(validate(outputValidator, input)).toBe(false);
  });
  test("async schemas", () => {
    checkBoth(
      vb.objectAsync({ name: vbString, count: vbNumber }),
      v.object({ name: str(), count: num() }),
    );
    checkBoth(vb.pipeAsync(vbString, vb.checkAsync(isNonEmpty)), str());
  });
});

const schema = defineSchema({
  users: defineTable({ name: v.string() }),
});
type DataModel = srv.DataModelFromSchemaDefinition<typeof schema>;
type Queries = srv.QueryBuilder<DataModel, "public">;
type Mutations = srv.MutationBuilder<DataModel, "public">;
type Actions = srv.ActionBuilder<DataModel, "public">;
const query = queryGeneric as Queries;
const mutation = mutationGeneric as Mutations;
const action = actionGeneric as Actions;
const vbQuery = vbCustomQuery(query, NoOp);

export const testQuery = vbQuery({
  args: { name: vbString, age: vbNumber },
  handler: async (_ctx, args) => ({
    message: `Hello ${args.name}, you are ${args.age} years old`,
    doubledAge: args.age * 2,
  }),
  returns: vb.object({ message: vbString, doubledAge: vbNumber }),
});
export const argsObjectSchema = vbQuery({
  args: vb.object({ label: vbString, count: vbNumber }),
  handler: async (_ctx, args) => `${args.label}:${args.count}`,
});
export const checkedArgs = vbQuery({
  args: vb.pipe(
    vb.object({ start: vbNumber, end: vbNumber }),
    vb.forward(
      vb.partialCheck(
        [["start"], ["end"]],
        isOrdered,
        "start must be before end",
      ),
      ["start"],
    ),
  ),
  handler: async (_ctx, args) => args,
});
export const transformAndDefaults = vbQuery({
  args: {
    name: vb.pipe(vbString, vb.trim(), vb.toLowerCase()),
    count: vb.pipe(vbString, vb.toNumber()),
    greeting: vb.optional(vbString, "hello"),
    maybe: vb.nullable(vbString),
  },
  handler: async (_ctx, args) => args,
});
export const asyncCheck = vbQuery({
  args: { value: vb.pipeAsync(vbString, vb.checkAsync(startsWithOk)) },
  handler: async (_ctx, args) => args.value,
});
export const returnsBareObject = vbQuery({
  args: {},
  handler: async () => ({ message: "hi", count: 2 }),
  returns: { message: vbString, count: vbNumber },
});
export const transformedReturn = vbQuery({
  args: {},
  handler: async () => ({ size: "3" }),
  returns: { size: vb.pipe(vbString, vb.toNumber()) },
});
export const rejectedReturn = vbQuery({
  args: {},
  handler: async () => ({ name: 123 as unknown as string }),
  returns: vb.object({ name: vbString }),
});
export const defaultReturn = vbQuery({
  args: {},
  handler: async () => undefined,
  returns: vb.optional(vbString, "default"),
});
export const nullReturn = vbQuery({
  args: {},
  handler: async () => {},
  returns: vb.null(),
});
const ctxBuilder = vbCustomQuery(
  query,
  customCtx(async () => ({ greeting: "hello" as const })),
);
export const ctxQuery = ctxBuilder({
  args: { name: vbString },
  handler: async (ctx, args) => `${ctx.greeting}, ${args.name}`,
});
const customizedBuilder = vbCustomMutation(mutation, {
  args: { token: v.string() },
  input: async (_ctx, args) => {
    const token = args.token;
    return {
      ctx: { token },
      args: { injected: "injected" as const },
      onSuccess: async ({ ctx, args: parsedArgs, result }) => {
        const message = (result as { message: string }).message;
        await ctx.db.insert("users", {
          name: `${token}|${String(parsedArgs.name)}|${message}`,
        });
      },
    };
  },
});
export const customizedMutation = customizedBuilder({
  args: { name: vbString },
  handler: async (ctx, args) => ({
    message: `${ctx.token}:${args.name}:${args.injected}`,
    injected: args.injected,
  }),
});
const actionBuilder = vbCustomAction(
  action,
  customCtx(async () => ({ greeting: "hello" as const })),
);
export const testAction = actionBuilder({
  args: { name: vb.pipe(vbString, vb.trim(), vb.minLength(2)) },
  handler: async (ctx, args) => ({ message: `${ctx.greeting}, ${args.name}` }),
  returns: { message: vbString, status: vb.optional(vbString, "sent") },
});
export const skippedValidation = vbQuery({
  args: { name: vbString, badReturn: vb.optional(vb.boolean(), false) },
  handler: async (_ctx, args) =>
    args.badReturn ? { name: 123 as unknown as string } : { name: args.name },
  returns: vb.object({ name: vbString }),
  skipConvexValidation: true,
});
export const skippedLooseArgs = vbQuery({
  args: vb.looseObject({ name: vbString }),
  handler: async (_ctx, args) => args,
  skipConvexValidation: true,
});
export const skippedStrictArgs = vbQuery({
  args: vb.strictObject({ name: vbString }),
  handler: async (_ctx, args) => args,
  skipConvexValidation: true,
});
export const noArgsQuery = vbQuery({
  args: {},
  handler: async () => "no args",
});
export const implicitNoArgsQuery = vbQuery({
  handler: async () => "implicit no args",
});
export const validatedArgs = vbQuery({
  args: {
    count: vb.pipe(vb.bigint(), vb.minValue(5n)),
    code: vb.pipe(vbString, vb.regex(/^[a-z]+$/)),
    list: vb.array(vb.object({ name: vb.pipe(vbString, vb.minLength(2)) })),
  },
  handler: async (_ctx, args) => args,
});

type ValibotTestApi = srv.ApiFromModules<{
  fns: typeof import("./valibot.test");
}>["fns"];
const testApi = anyApi["valibot.test"] as unknown as ValibotTestApi;
type FnArgs<K extends keyof ValibotTestApi> = srv.FunctionArgs<
  ValibotTestApi[K]
>;
type FnRet<K extends keyof ValibotTestApi> = srv.FunctionReturnType<
  ValibotTestApi[K]
>;

async function expectValibotIssue(
  promise: Promise<unknown>,
  issue: Record<string, unknown>,
) {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(ConvexError);
  const data = (error as { data: { ValibotError: Record<string, unknown>[] } })
    .data;
  expect(data).toEqual({ ValibotError: [issue] });
  expect(Object.keys(data.ValibotError[0]).sort()).toEqual([
    "expected",
    "kind",
    "message",
    "path",
    "received",
    "type",
  ]);
}
async function expectRejectIssue(
  promise: Promise<unknown>,
  issue: Record<string, unknown>,
) {
  await expect(promise).rejects.toMatchObject({
    data: { ValibotError: [expect.objectContaining(issue)] },
  });
}

describe("Convex functions with Valibot", () => {
  const t = convexTest(schema, modules);
  test("bare object args and schema returns", async () => {
    expect(
      await t.query(testApi.testQuery, { name: "Alice", age: 30 }),
    ).toEqual({
      message: "Hello Alice, you are 30 years old",
      doubledAge: 60,
    });
    expectTypeOf<FnArgs<"testQuery">>().toEqualTypeOf<{
      name: string;
      age: number;
    }>();
    expectTypeOf<FnRet<"testQuery">>().toEqualTypeOf<{
      message: string;
      doubledAge: number;
    }>();
  });
  test("object schema as args", async () => {
    expect(
      await t.query(testApi.argsObjectSchema, { label: "x", count: 2 }),
    ).toBe("x:2");
    expectTypeOf<FnArgs<"argsObjectSchema">>().toEqualTypeOf<{
      label: string;
      count: number;
    }>();
    expectTypeOf<FnRet<"argsObjectSchema">>().toEqualTypeOf<string>();
  });
  test("object-level cross-field check runs", async () => {
    expect(await t.query(testApi.checkedArgs, { start: 1, end: 5 })).toEqual({
      start: 1,
      end: 5,
    });
    await expectRejectIssue(
      t.query(testApi.checkedArgs, { start: 5, end: 1 }),
      {
        kind: "validation",
        type: "partial_check",
        message: "start must be before end",
        path: ["start"],
      },
    );
  });
  test("transforms and defaults reach the handler", async () => {
    expect(
      await t.query(testApi.transformAndDefaults, {
        name: "  AbC ",
        count: "42",
        maybe: null,
      }),
    ).toEqual({ name: "abc", count: 42, greeting: "hello", maybe: null });
  });
  test("async check", async () => {
    expect(await t.query(testApi.asyncCheck, { value: "ok!" })).toBe("ok!");
    await expectRejectIssue(t.query(testApi.asyncCheck, { value: "nope" }), {
      kind: "validation",
      type: "check",
      path: ["value"],
    });
  });
  test("returns and transformations", async () => {
    expect(await t.query(testApi.returnsBareObject)).toEqual({
      message: "hi",
      count: 2,
    });
    expectTypeOf<FnRet<"returnsBareObject">>().toEqualTypeOf<{
      message: string;
      count: number;
    }>();
    expect(await t.query(testApi.transformedReturn)).toEqual({ size: 3 });
    expectTypeOf<FnRet<"transformedReturn">>().toEqualTypeOf<{
      size: number;
    }>();
    expect(await t.query(testApi.defaultReturn)).toBe("default");
    expect(await t.query(testApi.nullReturn)).toBe(null);
    await expect(t.query(testApi.rejectedReturn)).rejects.toThrowError(
      /Expected string/,
    );
  });
  test("customCtx and customization with args plus onSuccess", async () => {
    expect(await t.query(testApi.ctxQuery, { name: "Bob" })).toBe("hello, Bob");
    type Ctx = vbt.VbCustomCtx<typeof ctxBuilder>;
    expectTypeOf<Ctx["greeting"]>().toEqualTypeOf<"hello">();
    expectTypeOf<FnArgs<"ctxQuery">>().toEqualTypeOf<{ name: string }>();
    expectTypeOf<FnRet<"ctxQuery">>().toEqualTypeOf<string>();
    const response = await t.mutation(testApi.customizedMutation, {
      token: "tok",
      name: "Alice",
    });
    expect(response).toEqual({
      message: "tok:Alice:injected",
      injected: "injected",
    });
    const users = await t.run((ctx) => ctx.db.query("users").collect());
    expect(users.map((u) => u.name)).toEqual(["tok|Alice|tok:Alice:injected"]);
  });
  test("vbCustomAction", async () => {
    expect(await t.action(testApi.testAction, { name: " Bob " })).toEqual({
      message: "hello, Bob",
      status: "sent",
    });
    await expectRejectIssue(t.action(testApi.testAction, { name: " B " }), {
      kind: "validation",
      type: "min_length",
      path: ["name"],
    });
    type Ctx = vbt.VbCustomCtx<typeof actionBuilder>;
    expectTypeOf<Ctx["greeting"]>().toEqualTypeOf<"hello">();
    expectTypeOf<Ctx["runAction"]>().toEqualTypeOf<
      srv.GenericActionCtx<DataModel>["runAction"]
    >();
    expectTypeOf<FnArgs<"testAction">>().toEqualTypeOf<{ name: string }>();
    expectTypeOf<FnRet<"testAction">>().toEqualTypeOf<{
      message: string;
      status: string;
    }>();
  });
  test("skipConvexValidation still runs Valibot", async () => {
    expect(
      await t.query(testApi.skippedValidation, {
        name: "ok",
        extraArg: "ignored",
      } as any),
    ).toEqual({ name: "ok" });
    await expectRejectIssue(
      t.query(testApi.skippedValidation, { name: 123 } as any),
      { kind: "schema", type: "string", path: ["name"] },
    );
    await expect(
      t.query(testApi.skippedValidation, {
        name: "ok",
        badReturn: true,
      } as any),
    ).rejects.toThrowError(/Expected string/);
  });
  test("unknown keys follow the object schema without Convex validation", async () => {
    const args = { name: "ok", extra: 1 };
    expect(await t.query(testApi.skippedLooseArgs, args)).toEqual(args);
    await expectRejectIssue(t.query(testApi.skippedStrictArgs, args as any), {
      kind: "schema",
      type: "strict_object",
      path: ["extra"],
    });
  });
  test("customization with args requires declaring args", () => {
    expect(() => customizedBuilder({ handler: async () => null })).toThrowError(
      /you must declare the arguments/,
    );
  });
  test("no-args functions", async () => {
    expect(await t.query(testApi.noArgsQuery)).toBe("no args");
    expect(await t.query(testApi.implicitNoArgsQuery, {})).toBe(
      "implicit no args",
    );
  });
  test("non-object schema as args throws", () => {
    expect(() =>
      vbQuery({
        args: vbString as any,
        handler: async () => null,
      }),
    ).toThrowError("Unsupported Valibot schema as args validator: string");
  });
  test("invalid args shape ValibotError data", async () => {
    const valid = { count: 5n, code: "abc", list: [] as { name: string }[] };
    expect(
      await t.query(testApi.validatedArgs, {
        ...valid,
        list: [{ name: "ok" }],
      }),
    ).toEqual({ ...valid, list: [{ name: "ok" }] });
    await expectValibotIssue(
      t.query(testApi.validatedArgs, { ...valid, count: 3n }),
      {
        kind: "validation",
        type: "min_value",
        message: "Invalid value: Expected >=5 but received 3",
        expected: ">=5",
        received: "3",
        path: ["count"],
      },
    );
    await expectValibotIssue(
      t.query(testApi.validatedArgs, { ...valid, code: "123" }),
      {
        kind: "validation",
        type: "regex",
        message: 'Invalid format: Expected /^[a-z]+$/ but received "123"',
        expected: "/^[a-z]+$/",
        received: '"123"',
        path: ["code"],
      },
    );
    await expectValibotIssue(
      t.query(testApi.validatedArgs, {
        ...valid,
        list: [{ name: "ok" }, { name: "a" }],
      }),
      {
        kind: "validation",
        type: "min_length",
        message: "Invalid length: Expected >=2 but received 1",
        expected: ">=2",
        received: "1",
        path: ["list", 1, "name"],
      },
    );
  });
});
