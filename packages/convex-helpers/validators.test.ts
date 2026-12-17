import { CommitTsPlaceholder, v } from "convex/values";
import { describe, expect, test, expectTypeOf } from "vitest";
import {
  vRequired,
  type VRequired,
  validate,
  parse,
  discriminatedUnion,
  addFieldsToValidator,
} from "./validators.js";
import type { Equals } from "./index.js";
import type { Infer, Validator } from "convex/values";

describe("validate with undefined values", () => {
  test("should skip validation for undefined values in records", () => {
    const recordValidator = v.record(v.string(), v.string());
    const valueWithUndefined = {
      validKey: "validValue",
      undefinedKey: undefined,
    };

    // Should not throw because undefined values get stripped
    expect(validate(recordValidator, valueWithUndefined, { throw: true })).toBe(
      true,
    );
  });

  test("should skip validation for undefined values in objects with and without allowUnknownFields", () => {
    const objectValidator = v.object({ knownField: v.string() });
    const valueWithUndefinedUnknown = {
      knownField: "value",
      unknownField: undefined,
    };

    // Should not throw because undefined values get stripped
    expect(
      validate(objectValidator, valueWithUndefinedUnknown, {
        throw: true,
        allowUnknownFields: true,
      }),
    ).toBe(true);
    expect(
      validate(objectValidator, valueWithUndefinedUnknown, {
        throw: true,
        allowUnknownFields: false,
      }),
    ).toBe(true);
  });

  test("should strip undefined values from records when using parse", () => {
    const recordValidator = v.record(v.string(), v.string());
    const valueWithUndefined = {
      validKey: "validValue",
      undefinedKey: undefined,
    };

    const result = parse(recordValidator, valueWithUndefined);
    expect(result).toEqual({ validKey: "validValue" });
    expect("undefinedKey" in result).toBe(false);
  });
});

describe("object keys that exist on Object.prototype", () => {
  const action = v.object({ type: v.literal("intent"), intent: v.number() });
  const inheritedKeys = ["constructor", "toString", "hasOwnProperty"];

  test.each(inheritedKeys)("validate refuses an extra %s key", (key) => {
    const value = JSON.parse(`{"type":"intent","intent":1,"${key}":0}`);
    expect(validate(action, value)).toBe(false);
    expect(() => validate(action, value, { throw: true })).toThrow();
  });

  test("validate refuses an extra __proto__ key", () => {
    const value = JSON.parse(
      '{"type":"intent","intent":1,"__proto__":{"isAdmin":true}}',
    );
    expect(Object.hasOwn(value, "__proto__")).toBe(true);
    expect(validate(action, value)).toBe(false);
  });

  test("validate refuses them in nested objects and unions", () => {
    const nested = v.object({ inner: action });
    const value = JSON.parse(
      '{"inner":{"type":"intent","intent":1,"constructor":0}}',
    );
    expect(validate(nested, value)).toBe(false);
    expect(validate(v.union(action, v.null()), value.inner)).toBe(false);
  });

  test("validate accepts them with allowUnknownFields", () => {
    const value = JSON.parse(
      '{"type":"intent","intent":1,"constructor":0,"__proto__":{"isAdmin":true}}',
    );
    expect(validate(action, value, { allowUnknownFields: true })).toBe(true);
  });

  test.each(inheritedKeys)("parse strips an extra %s key", (key) => {
    const value = JSON.parse(`{"type":"intent","intent":1,"${key}":0}`);
    const parsed = parse(action, value);
    expect(parsed).toEqual({ type: "intent", intent: 1 });
    expect(Object.hasOwn(parsed, key)).toBe(false);
  });

  test("parse strips an own __proto__ key and keeps Object.prototype", () => {
    const parsed = parse(
      action,
      JSON.parse('{"type":"intent","intent":1,"__proto__":{"isAdmin":true}}'),
    ) as Record<string, unknown>;
    expect(Object.getPrototypeOf(parsed)).toBe(Object.prototype);
    expect(parsed.isAdmin).toBeUndefined();
    expect(Object.keys(parsed)).toEqual(["type", "intent"]);
  });

  test("parse strips them in nested objects, arrays and unions", () => {
    const validator = v.object({
      inner: action,
      list: v.array(action),
      either: v.union(action, v.null()),
    });
    const extra = '"constructor":0,"__proto__":{"isAdmin":true}';
    const item = `{"type":"intent","intent":1,${extra}}`;
    const parsed = parse(
      validator,
      JSON.parse(`{"inner":${item},"list":[${item}],"either":${item}}`),
    );
    const expected = { type: "intent", intent: 1 };
    expect(parsed).toEqual({
      inner: expected,
      list: [expected],
      either: expected,
    });
    for (const nested of [parsed.inner, parsed.list[0], parsed.either]) {
      expect(Object.getPrototypeOf(nested)).toBe(Object.prototype);
      expect((nested as any).isAdmin).toBeUndefined();
    }
  });

  test("parse keeps a __proto__ record key as an own key", () => {
    const parsed = parse(
      v.record(v.string(), v.any()),
      JSON.parse('{"a":1,"__proto__":{"isAdmin":true}}'),
    ) as Record<string, unknown>;
    expect(Object.getPrototypeOf(parsed)).toBe(Object.prototype);
    expect(parsed.isAdmin).toBeUndefined();
    expect(Object.keys(parsed)).toEqual(["a", "__proto__"]);
    expect(Object.getOwnPropertyDescriptor(parsed, "__proto__")?.value).toEqual(
      { isAdmin: true },
    );
  });

  test("a required field named like a prototype member is not satisfied by it", () => {
    const validator = v.object({ constructor: v.any() });
    const empty = JSON.parse("{}");
    expect(validate(validator, empty)).toBe(false);
    expect(() => validate(validator, empty, { throw: true })).toThrow(
      "Validator error for constructor: Expected `any`, got `undefined`",
    );
    expect(() => parse(validator, empty)).toThrow(
      "Validator error for constructor: Expected `any`, got `undefined`",
    );
  });

  test("an optional field named like a prototype member may be missing", () => {
    const validator = v.object({ toString: v.optional(v.string()) });
    const empty = JSON.parse("{}");
    expect(validate(validator, empty)).toBe(true);
    expect(parse(validator, empty)).toEqual({});
    expect(Object.hasOwn(parse(validator, empty), "toString")).toBe(false);
  });

  test("own values for fields named like prototype members are validated and kept", () => {
    const validator = v.object({
      constructor: v.number(),
      toString: v.optional(v.string()),
    });
    const value = JSON.parse('{"constructor":1,"toString":"x"}');
    expect(validate(validator, value)).toBe(true);
    expect(parse(validator, value)).toEqual({ constructor: 1, toString: "x" });
    expect(validate(validator, { constructor: 1, toString: 2 })).toBe(false);
  });

  test("a declared __proto__ field is kept as an own key", () => {
    const validator = v.object({ ["__proto__"]: v.number() });
    const value = JSON.parse('{"__proto__":1}');
    expect(validate(validator, value)).toBe(true);
    const parsed = parse(validator, value);
    expect(Object.getPrototypeOf(parsed)).toBe(Object.prototype);
    expect(Object.getOwnPropertyDescriptor(parsed, "__proto__")?.value).toBe(1);
  });
});

describe("vRequired", () => {
  test("returns required validator unchanged", () => {
    testVRequired(v.string(), v.string());
  });

  test("converts optional string to required", () => {
    testVRequired(v.optional(v.string()), v.string());
  });

  test("converts optional number to required", () => {
    testVRequired(v.optional(v.float64()), v.float64());
  });

  test("converts optional boolean to required", () => {
    testVRequired(v.optional(v.boolean()), v.boolean());
  });

  test("converts optional int64 to required", () => {
    testVRequired(v.optional(v.int64()), v.int64());
  });

  test("preserves function signature and metadata", () => {
    const signature = v.function({
      fnType: "mutation",
      args: { count: v.number() },
      returns: v.string(),
    });
    testVRequired(v.optional(signature), signature);
    testVRequired(v.optional(v.function()), v.function());
    expect(vRequired(signature)).toBe(signature);
    const required = vRequired(v.optional(signature));
    expect(required.args).toBe(signature.args);
    expect(required.returns).toBe(signature.returns);
  });

  test("converts optional commitTs to required", () => {
    testVRequired(v.optional(v.commitTs()), v.commitTs());
  });

  test("converts optional null to required", () => {
    testVRequired(v.optional(v.null()), v.null());
  });

  test("converts optional any to required", () => {
    testVRequired(v.optional(v.any()), v.any());
  });

  test("converts optional literal to required", () => {
    testVRequired(v.optional(v.literal("test")), v.literal("test"));
  });

  test("converts optional bytes to required", () => {
    testVRequired(v.optional(v.bytes()), v.bytes());
  });

  test("converts optional object to required", () => {
    testVRequired(
      v.optional(v.object({ name: v.string() })),
      v.object({ name: v.string() }),
    );
  });

  test("converts optional array to required", () => {
    testVRequired(v.optional(v.array(v.string())), v.array(v.string()));
  });

  test("converts optional record to required", () => {
    testVRequired(
      v.optional(v.record(v.string(), v.number())),
      v.record(v.string(), v.number()),
    );
  });

  test("converts optional union to required", () => {
    testVRequired(
      v.optional(v.union(v.string(), v.number())),
      v.union(v.string(), v.number()),
    );
  });

  test("converts optional id to required", () => {
    testVRequired(v.optional(v.id("users")), v.id("users"));
  });
});

function testVRequired<
  T extends Validator<any, any, any>,
  Expected extends Validator<any, "required", any>,
>(
  input: T,
  expected: Expected &
    (Equals<Expected, VRequired<T>> extends true
      ? // eslint-disable-next-line @typescript-eslint/no-empty-object-type
        {}
      : "Expected type must match VRequired<Input>"),
) {
  const result = vRequired(input);
  expect(result).toEqual(expected);
  expect(result.isOptional).toBe("required");
  // This is redundant with the type check in the argument, but good for sanity
  expectTypeOf(result).toEqualTypeOf(expected as any);
}

describe("record validators only accept plain objects", () => {
  const record = v.record(v.string(), v.string());

  test("validate rejects an array", () => {
    expect(validate(record, ["a", "b"])).toBe(false);
    expect(() => validate(record, ["a", "b"], { throw: true })).toThrow(
      "Expected `record`, got `Array`",
    );
  });

  test("validate rejects class instances", () => {
    expect(validate(v.record(v.string(), v.any()), new Date())).toBe(false);
    expect(validate(v.record(v.string(), v.any()), new Map())).toBe(false);
  });

  test("validate rejects an array nested in an object field", () => {
    const obj = v.object({ tags: record });
    expect(() => validate(obj, { tags: ["a"] }, { throw: true })).toThrow(
      "Validator error for tags: Expected `record`, got `Array`",
    );
  });

  test("parse does not turn an array into an object", () => {
    expect(() => parse(record, ["a", "b"])).toThrow();
  });

  test("validate still accepts plain and null-prototype objects", () => {
    expect(validate(record, { a: "x" })).toBe(true);
    const nullProto = Object.create(null);
    nullProto.a = "x";
    expect(validate(record, nullProto)).toBe(true);
  });
});

describe("commit timestamp validation", () => {
  const validator = v.commitTs();

  test("accepts committed timestamps and pending placeholders", () => {
    const pending = new CommitTsPlaceholder();
    expect(parse(validator, 123n)).toBe(123n);
    expect(parse(validator, pending)).toBe(pending);
  });

  test.each([123, null, {}])("rejects %j", (value) => {
    expect(validate(validator, value)).toBe(false);
  });

  test("reports the path of an invalid nested timestamp", () => {
    const event = v.object({ committedAt: validator });
    expect(() => parse(event, { committedAt: "yesterday" })).toThrow(
      "Validator error for committedAt: Expected `commitTs`, got `string`",
    );
  });
});

describe("function handle validation", () => {
  const validator = v.function({ fnType: "query", returns: v.number() });
  const handle = "function://test-handle#tasks:run";

  test("accepts handles and parses nested optional handles", () => {
    expect(validate(validator, handle)).toBe(true);
    expect(parse(validator, handle)).toBe(handle);
    expectTypeOf(parse(validator, handle)).toEqualTypeOf<
      typeof validator.type
    >();
    const nested = v.object({ callback: v.optional(validator) });
    expect(parse(nested, {})).toEqual({});
    expect(parse(nested, { callback: handle })).toEqual({ callback: handle });
  });

  test.each([undefined, null, 42, {}, () => {}, "tasks:run", ""])(
    "rejects values that are not handle strings: %s",
    (value) => {
      expect(validate(validator, value)).toBe(false);
      expect(() => validate(validator, value, { throw: true })).toThrow(
        "Expected `function handle`",
      );
      expect(() => parse(validator, value)).toThrow(
        "Expected `function handle`",
      );
    },
  );

  test("reports the path of an invalid nested handle", () => {
    expect(() =>
      parse(v.object({ callback: validator }), { callback: "invalid" }),
    ).toThrow("callback");
    expect(validate(v.optional(validator), undefined)).toBe(true);
    expect(validate(v.union(v.null(), validator), null)).toBe(true);
    expect(validate(v.union(v.null(), validator), "invalid")).toBe(false);
  });
});

describe("discriminatedUnion", () => {
  const state = discriminatedUnion("kind", {
    waiting: { startBy: v.number() },
    ready: { readyAt: v.number(), note: v.optional(v.string()) },
    cold: {},
  });
  const handWritten = v.union(
    v.object({ kind: v.literal("waiting"), startBy: v.number() }),
    v.object({
      kind: v.literal("ready"),
      readyAt: v.number(),
      note: v.optional(v.string()),
    }),
    v.object({ kind: v.literal("cold") }),
  );

  test("matches the hand-written union", () => {
    expect((state as any).json).toEqual((handWritten as any).json);
  });

  test("infers the same type and field paths", () => {
    expectTypeOf<Infer<typeof state>>().toEqualTypeOf<
      Infer<typeof handWritten>
    >();
    expectTypeOf<(typeof state)["fieldPaths"]>().toEqualTypeOf<
      (typeof handWritten)["fieldPaths"]
    >();
  });

  test("works with helpers that take a union", () => {
    const withId = addFieldsToValidator(state, { id: v.string() });
    expectTypeOf<Infer<typeof withId>["id"]>().toEqualTypeOf<string>();
    expect(validate(withId, { kind: "cold", id: "a" })).toBe(true);
  });

  test("accepts another tag name", () => {
    const shape = discriminatedUnion("type", { dot: {} });
    expectTypeOf<Infer<typeof shape>>().toEqualTypeOf<{ type: "dot" }>();
    expect(validate(shape, { type: "dot" })).toBe(true);
    expect(validate(shape, { type: "line" })).toBe(false);
  });

  test("rejects a variant that defines the tag field", () => {
    expect(() =>
      // @ts-expect-error "kind" is reserved for the variant name
      discriminatedUnion("kind", { cold: { kind: v.string() } }),
    ).toThrow('may not define the "kind" field');
  });
});
