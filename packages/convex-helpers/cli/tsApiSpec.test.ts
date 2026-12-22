import { v } from "convex/values";
import * as ts from "typescript";
import { expect, test } from "vitest";
import { FUNCTIONS_JSON, JS_API } from "./functions.test.js";
import { generateApiSpec } from "./tsApiSpec.js";

// If this test fails, it means the generated code changed. Confirm that these changes are
// intentional by looking at the diff and update the string we compare against.
test("generatedCodeMatches", () => {
  const tsCode = generateApiSpec(JSON.parse(FUNCTIONS_JSON), false);
  expect(
    tsCode,
    "The generated code has changed. Confirm that these changes are intentional\
         by looking at the diff and update the comparison string if necessary.",
  ).toEqual(JS_API);
});

// If this test fails, you made the generated code invalid typescript.
test("generatedCodeIsValid", () => {
  const tsCode = generateApiSpec(JSON.parse(FUNCTIONS_JSON), false);
  const result = ts.transpileModule(tsCode, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ESNext,
    },
  });

  const jsCode = result.outputText;

  // Asserts that the generated code is valid typescript. This will fail if
  // the generated code is invalid.
  eval(jsCode);
});

test("function handles retain signatures in generated types", () => {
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
  const code = generateApiSpec(spec, false);
  expect(code).toContain(
    'callback?: import("convex/server").FunctionHandle_future<"mutation", { count: number, }, string>',
  );
  expect(code).toContain(
    'Array<import("convex/server").FunctionHandle_future<any, any, any>>',
  );
});

test("string literals keep their exact value in generated types", () => {
  const spec = JSON.parse(
    JSON.stringify({
      url: "https://test-convex-url.convex.cloud",
      functions: [
        {
          functionType: "Query",
          identifier: "records.js:add",
          visibility: { kind: "public" },
          args: {
            type: "object",
            value: {
              format: {
                optional: false,
                fieldType: { type: "literal", value: '12" vinyl' },
              },
              path: {
                optional: true,
                fieldType: { type: "literal", value: "C:\\temp" },
              },
            },
          },
          returns: { type: "literal", value: "line one\nline two" },
        },
      ],
    }),
  );
  const code = generateApiSpec(spec, false);
  expect(code).toContain('format: "12\\" vinyl"');
  expect(code).toContain('path?: "C:\\\\temp"');
  expect(code).toContain('"line one\\nline two"');
});

test("bigint literals are bigints in generated types", () => {
  const validator = v.object({
    version: v.union(v.literal(2n), v.literal(-1n)),
  });
  const { json } = validator as unknown as { json: unknown };
  const spec = JSON.parse(
    JSON.stringify({
      url: "https://test-convex-url.convex.cloud",
      functions: [
        {
          functionType: "Mutation",
          identifier: "orders.js:refund",
          visibility: { kind: "public" },
          args: json,
          returns: { type: "null" },
        },
      ],
    }),
  );
  const code = generateApiSpec(spec, false);
  expect(code).toContain("version: 2n | -1n");
  const result = ts.transpileModule(code, {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
    reportDiagnostics: true,
  });
  expect(result.diagnostics).toEqual([]);
});

test("field and module names that aren't identifiers are quoted", () => {
  const spec = JSON.parse(
    JSON.stringify({
      url: "https://test-convex-url.convex.cloud",
      functions: [
        {
          functionType: "Query",
          identifier: "my-module.js:get",
          visibility: { kind: "public" },
          args: {
            type: "object",
            value: {
              "my-field": { optional: false, fieldType: { type: "string" } },
              "a b": { optional: true, fieldType: { type: "number" } },
            },
          },
          returns: { type: "null" },
        },
      ],
    }),
  );
  const code = generateApiSpec(spec, false);
  expect(code).toContain('"my-module": {');
  expect(code).toContain('"my-field": string');
  expect(code).toContain('"a b"?: number');
  const result = ts.transpileModule(code, {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
    reportDiagnostics: true,
  });
  expect(result.diagnostics).toEqual([]);
});
