import fs from "fs";
import { expect, test } from "vitest";
import { generateOpenApiSpec } from "./openApiSpec.js";
import { execSync } from "child_process";
import { v } from "convex/values";
import { parse } from "yaml";
import { FUNCTIONS_JSON, OPEN_API_SPEC } from "./functions.test.js";

// If this test fails, it means you changed the generated OpenAPI spec. Confirm that these changes are
// intentional by looking at the diff and update the string we compare against.
test("openApiSpecMatches", () => {
  const apiSpec = generateOpenApiSpec(JSON.parse(FUNCTIONS_JSON), true);

  expect(
    apiSpec,
    "The generated spec has changed. Confirm that these changes are intentional\
         by looking at the diff and update the comparison string if necessary.",
  ).toEqual(OPEN_API_SPEC);
});

// If this test fails, it means the generated OpenAPI spec is no longer valid.
test("generateValidSpec", async () => {
  const apiSpec = generateOpenApiSpec(JSON.parse(FUNCTIONS_JSON), true);

  const testFileName = "openApiSpec.test.yaml";
  fs.writeFileSync(testFileName, apiSpec, "utf-8");

  const output = execSync(`npx redocly lint ${testFileName} --format='json'`);

  fs.unlinkSync(testFileName);

  expect(JSON.parse(output.toString())["totals"]).toHaveProperty("errors", 0);
}, 10000);

// Regression test: nullable fields with "any" type (empty schema {}) should produce valid YAML.
test("nullable any field generates valid spec", async () => {
  const functionsJson = JSON.stringify({
    url: "https://test-convex-url.convex.cloud",
    functions: [
      {
        args: {
          type: "object",
          value: {
            claimedAt: {
              fieldType: {
                type: "union",
                value: [{ type: "any" }, { type: "null" }],
              },
              optional: false,
            },
          },
        },
        functionType: "Query",
        identifier: "example.js:get",
        returns: { type: "any" },
        visibility: { kind: "public" },
      },
    ],
  });

  const apiSpec = generateOpenApiSpec(JSON.parse(functionsJson), true);

  const testFileName = "openApiSpec.nullable-any.test.yaml";
  fs.writeFileSync(testFileName, apiSpec, "utf-8");

  const output = execSync(`npx redocly lint ${testFileName} --format='json'`);

  fs.unlinkSync(testFileName);

  expect(JSON.parse(output.toString())["totals"]).toHaveProperty("errors", 0);
  // nullable any should produce {} (any schema already permits null)
  expect(apiSpec).toMatch(/claimedAt:\s*\n\s*\{\}/);
}, 10000);

// A Convex union accepts a value matching any member, and members can share a
// wire shape (an id is a string), so `oneOf` would reject valid values.
test("unions render as anyOf", async () => {
  const union = {
    type: "union",
    value: [{ type: "string" }, { type: "id", tableName: "users" }],
  };
  const functionsJson = JSON.stringify({
    url: "https://test-convex-url.convex.cloud",
    functions: [
      {
        args: {
          type: "object",
          value: { ref: { fieldType: union, optional: false } },
        },
        functionType: "Query",
        identifier: "example.js:get",
        returns: union,
        visibility: { kind: "public" },
      },
    ],
  });
  const apiSpec = generateOpenApiSpec(JSON.parse(functionsJson), true);
  const schemas = parse(apiSpec).components.schemas;

  expect(schemas["Request_example.get"].properties.args.properties.ref).toEqual(
    {
      anyOf: [{ type: "string" }, expect.objectContaining({ type: "string" })],
    },
  );
  expect(schemas["Response_example.get"].properties.value).toEqual({
    anyOf: [{ type: "string" }, expect.objectContaining({ type: "string" })],
  });
});

// Bytes go in as `{ "$bytes": "<base64>" }` and come back from the `json`
// output format as a bare base64 string, so the two sides get different
// schemas, and neither aborts spec generation.
test("bytes fields generate the wire shape for each side", async () => {
  const functionsJson = JSON.stringify({
    url: "https://test-convex-url.convex.cloud",
    functions: [
      {
        args: {
          type: "object",
          value: {
            payload: { fieldType: { type: "bytes" }, optional: false },
          },
        },
        functionType: "Mutation",
        identifier: "example.js:store",
        returns: { type: "bytes" },
        visibility: { kind: "public" },
      },
    ],
  });

  const apiSpec = generateOpenApiSpec(JSON.parse(functionsJson), true);

  const testFileName = "openApiSpec.bytes.test.yaml";
  fs.writeFileSync(testFileName, apiSpec, "utf-8");
  try {
    const output = execSync(`npx redocly lint ${testFileName} --format='json'`);
    expect(JSON.parse(output.toString())["totals"]).toHaveProperty("errors", 0);
  } finally {
    fs.unlinkSync(testFileName);
  }
  expect(apiSpec).toMatch(
    /payload:\n\s+type: object\n\s+required:\n\s+- \$bytes\n\s+properties:\n\s+\$bytes:\n\s+type: string\n\s+format: byte/,
  );
  expect(apiSpec).toMatch(/value:\n\s+type: string\n\s+format: byte\n/);
  expect(apiSpec.match(/\$bytes/g)).toHaveLength(2);
});

test("function handles use strings in argument and return schemas", () => {
  const spec = JSON.parse(
    JSON.stringify({
      url: "https://test-convex-url.convex.cloud",
      functions: [
        {
          functionType: "Mutation",
          identifier: "example.js:run",
          visibility: { kind: "public" },
          args: {
            type: "object",
            value: {
              callback: {
                optional: true,
                fieldType: {
                  type: "function",
                  fnType: "mutation",
                  args: {
                    type: "object",
                    value: {
                      count: { optional: false, fieldType: { type: "number" } },
                    },
                  },
                  returns: { type: "string" },
                },
              },
            },
          },
          returns: { type: "array", value: { type: "function" } },
        },
      ],
    }),
  );
  const schemas = parse(generateOpenApiSpec(spec, false)).components.schemas;
  const args = schemas["Request_example.run"].properties.args;
  expect(args.properties.callback).toEqual({
    type: "string",
    pattern: "^function://",
  });
  expect(args.required ?? []).not.toContain("callback");
  expect(schemas["Response_example.run"].properties.value).toEqual({
    type: "array",
    items: { type: "string", pattern: "^function://" },
  });
});

test("string literals keep their exact value", () => {
  const functionsJson = JSON.stringify({
    url: "https://test-convex-url.convex.cloud",
    functions: [
      {
        args: {
          type: "object",
          value: {
            format: {
              fieldType: { type: "literal", value: '12" vinyl' },
              optional: false,
            },
          },
        },
        functionType: "Query",
        identifier: "products.js:list",
        returns: { type: "literal", value: "C:\\temp" },
        visibility: { kind: "public" },
      },
    ],
  });
  const apiSpec = generateOpenApiSpec(JSON.parse(functionsJson), true);
  const schemas = parse(apiSpec).components.schemas;

  expect(
    schemas["Request_products.list"].properties.args.properties.format.enum,
  ).toEqual(['12" vinyl']);
  expect(schemas["Response_products.list"].properties.value.enum).toEqual([
    "C:\\temp",
  ]);
});

test("field names that aren't plain YAML scalars are quoted", () => {
  // Integer-like keys come first because JS objects order them first.
  const keys = [
    "123",
    "my-field",
    "x: y",
    "#tag",
    "- x",
    '"q"',
    "@at",
    "yes",
    "null",
  ];
  const spec = JSON.parse(
    JSON.stringify({
      url: "https://test-convex-url.convex.cloud",
      functions: [
        {
          functionType: "Query",
          identifier: "fields.js:get",
          visibility: { kind: "public" },
          args: {
            type: "object",
            value: Object.fromEntries(
              keys.map((k) => [
                k,
                { optional: false, fieldType: { type: "string" } },
              ]),
            ),
          },
          returns: { type: "null" },
        },
      ],
    }),
  );
  // YAML 1.1 reads unquoted `yes`, `null` and `123` as a boolean, null and a
  // number, so parsing with it checks that those keys are quoted.
  const schemas = parse(generateOpenApiSpec(spec, false), {
    version: "1.1",
  }).components.schemas;
  const args = schemas["Request_fields.get"].properties.args;
  expect(Object.keys(args.properties)).toEqual(keys);
  expect(args.required).toEqual(keys);
});

// Int64s go in as `{ "$integer": "<base64>" }` and come back from the `json`
// output format as a base 10 string. A -0 literal goes in as `{ "$float": ... }`.
test("int64 fields and literals generate the wire shape for each side", () => {
  const validator = v.object({
    cents: v.int64(),
    version: v.literal(2n),
    updatedAt: v.commitTs(),
    zero: v.literal(-0),
  });
  const { json } = validator as unknown as { json: unknown };
  const functionsJson = JSON.stringify({
    url: "https://test-convex-url.convex.cloud",
    functions: [
      {
        args: json,
        functionType: "Mutation",
        identifier: "orders.js:refund",
        returns: json,
        visibility: { kind: "public" },
      },
    ],
  });
  const apiSpec = generateOpenApiSpec(JSON.parse(functionsJson), true);
  const schemas = parse(apiSpec).components.schemas;

  const encodedInt64 = {
    type: "object",
    required: ["$integer"],
    properties: { $integer: { type: "string", format: "byte" } },
  };
  expect(schemas["Request_orders.refund"].properties.args.properties).toEqual({
    cents: encodedInt64,
    version: {
      ...encodedInt64,
      properties: {
        $integer: { type: "string", format: "byte", enum: ["AgAAAAAAAAA="] },
      },
    },
    updatedAt: encodedInt64,
    zero: {
      type: "object",
      required: ["$float"],
      properties: {
        $float: { type: "string", format: "byte", enum: ["AAAAAAAAAIA="] },
      },
    },
  });
  expect(schemas["Response_orders.refund"].properties.value.properties).toEqual(
    {
      cents: { type: "string", format: "int64" },
      version: { type: "string", format: "int64", enum: ["2"] },
      updatedAt: { type: "string", format: "int64" },
      zero: { type: "number", enum: [0] },
    },
  );

  const testFileName = "openApiSpec.int64.test.yaml";
  fs.writeFileSync(testFileName, apiSpec, "utf-8");
  try {
    const output = execSync(`npx redocly lint ${testFileName} --format='json'`);
    expect(JSON.parse(output.toString())["totals"]).toHaveProperty("errors", 0);
  } finally {
    fs.unlinkSync(testFileName);
  }
}, 10000);
