import fs from "fs";
import { Command, Option } from "commander";
import { jsonToConvex, type ValidatorJSON } from "convex/values";
import chalk from "chalk";
import type { AnalyzedFunction, FunctionSpec } from "./utils.js";
import { getFunctionSpec } from "./utils.js";
import prettier from "prettier";

export const openApiSpec = new Command("open-api-spec")
  .summary("Generate an OpenAPI spec from a Convex function definition.")
  .addOption(
    new Option(
      "--input-file <filename>",
      "The file name of the Convex function definition. If this argument is not provided, we will\n" +
        "retrieve the function spec from your configured Convex deployment.\n" +
        "The file name defaults to `convex-spec-{msSinceEpoch}`.",
    ),
  )
  .addOption(
    new Option(
      "--output-file <filename>",
      "Specify the output file name for your spec.",
    ).default(undefined),
  )
  .addOption(
    new Option(
      "--include-internal",
      "Include internal functions from your Convex deployment.",
    ).default(false),
  )
  .addOption(
    new Option(
      "--prod",
      "Get the function spec for your configured project's prod deployment.",
    ).default(undefined),
  )
  .action(async (options) => {
    const content = getFunctionSpec(options.prod, options.inputFile);
    const baseOutputPath =
      options.outputFile ?? `convex-spec-${Date.now().valueOf()}`;
    const outputPath =
      baseOutputPath.endsWith(".yaml") || baseOutputPath.endsWith(".yml")
        ? baseOutputPath
        : baseOutputPath + ".yaml";

    try {
      const apiSpec = generateOpenApiSpec(
        JSON.parse(content),
        options.includeInternal,
      );
      const formattedSpec = await prettier.format(apiSpec, { parser: "yaml" });
      fs.writeFileSync(outputPath, formattedSpec, "utf-8");
    } catch (e) {
      console.error("Failed to generate TypeScript API spec: ", e);
      process.exit(1);
    }

    console.log(chalk.green("Wrote OpenAPI spec to " + outputPath));
  });

// The HTTP API takes args in the shape `convexToJson` produces, where bytes are
// `{ "$bytes": "<base64>" }` and int64s are `{ "$integer": "<base64>" }`, but
// returns values in its `json` export format, where bytes are a plain base64
// string and int64s are a base 10 string.
type Side = "args" | "value";

function encodedArgSchema(key: string, literal?: string): string {
  return [
    "type: object",
    "required:",
    `  - ${key}`,
    "properties:",
    `  ${key}:`,
    "    type: string",
    "    format: byte",
    ...(literal === undefined
      ? []
      : ["    enum:", `      - ${yamlString(literal)}`]),
  ].join("\n");
}

function generateSchemaFromValidator(
  validatorJson: ValidatorJSON,
  side: Side,
): string {
  switch (validatorJson.type) {
    case "null":
      // Necessary because null only becomes explicitly supported in OpenAPI 3.1.0
      return "type: string\nnullable: true";
    case "number":
      return "type: number";
    case "bigint":
    case "commitTs":
      return side === "args"
        ? encodedArgSchema("$integer")
        : "type: string\nformat: int64";
    case "boolean":
      return "type: boolean";
    case "string":
      return "type: string";
    case "function":
      return "type: string\npattern: ^function://";
    case "bytes":
      return side === "args"
        ? encodedArgSchema("$bytes")
        : "type: string\nformat: byte";
    case "any":
      return "{}";
    case "literal": {
      const { value } = validatorJson;
      // Bigint and -0 literals are `{ "$integer" | "$float": "<base64>" }` here.
      if (side === "args" && typeof value === "object" && value !== null) {
        const [key, encoded] = Object.entries(value)[0]!;
        return encodedArgSchema(key, encoded as string);
      }
      const literal = jsonToConvex(value);
      if (typeof literal === "string") {
        return `type: string\nenum:\n  - ${yamlString(literal)}`;
      } else if (typeof literal === "boolean") {
        return `type: boolean\nenum:\n  - ${literal.toString()}`;
      } else if (typeof literal === "bigint") {
        return `type: string\nformat: int64\nenum:\n  - ${yamlString(literal.toString())}`;
      } else {
        return `type: number\nenum:\n  - ${literal!.toString()}`;
      }
    }
    case "id":
      return `type: string\ndescription: ID from table "${validatorJson.tableName}"`;
    case "array":
      return `type: array\nitems:\n${reindent(
        generateSchemaFromValidator(validatorJson.value, side),
        1,
      )}`;
    case "record":
      return "type: object";
    case "object": {
      const requiredProperties: string[] = [];
      const members: string[] = Object.entries(validatorJson.value).map(
        ([key, value]) => {
          if (!value.optional) {
            requiredProperties.push(key);
          }
          return `${yamlKey(key)}:\n${reindent(
            generateSchemaFromValidator(value.fieldType, side),
            1,
          )}`;
        },
      );
      const requiredPropertiesStr =
        requiredProperties.length === 0
          ? ""
          : `required:\n${reindent(
              requiredProperties.map((r) => `- ${yamlKey(r)}`).join("\n"),
              1,
            )}\n`;
      const propertiesStr =
        members.length === 0
          ? ""
          : `properties:\n${reindent(members.join("\n"), 1)}`;
      return `type: object\n${requiredPropertiesStr}${propertiesStr}`;
    }
    case "union": {
      const nullMember = validatorJson.value.find((v) => v.type === "null");
      const nonNullMembers = validatorJson.value.filter(
        (v) => v.type !== "null",
      );
      if (nonNullMembers.length === 1 && nullMember !== undefined) {
        const innerSchema = generateSchemaFromValidator(
          nonNullMembers[0]!,
          side,
        );
        if (innerSchema === "{}") {
          return "{}";
        }
        return `${innerSchema}\nnullable: true`;
      }
      const members: string[] = nonNullMembers.map((v) =>
        generateSchemaFromValidator(v, side),
      );
      return `${
        nullMember === undefined ? "" : "nullable: true\n"
      }anyOf:\n${members.map((m) => reindent(m, 1, true)).join("\n")}`;
    }
  }
}

// JSON strings are YAML double-quoted scalars, but YAML 1.1 parsers (e.g.
// PyYAML) treat NEL, LS and PS as line breaks and reject DEL and other C1
// control characters, so those are escaped as well.
function yamlString(value: string): string {
  return JSON.stringify(value).replace(
    /[\u007f-\u009f\u2028\u2029]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

// Convex field names can be any non-control ASCII, which includes YAML
// indicators (`#`, `:`, `- `, quotes) and YAML 1.1 booleans and nulls.
function yamlKey(key: string): string {
  return /^[A-Za-z_][\w.-]*$/.test(key) &&
    !/^(y|n|yes|no|on|off|true|false|null)$/i.test(key)
    ? key
    : yamlString(key);
}

function reindent(
  linesStr: string,
  indentation: number,
  firstLineList: boolean = false,
) {
  const lines = linesStr.split("\n");
  return lines
    .map((l, index) => {
      if (index === 0 && firstLineList) {
        return `- ${"  ".repeat(indentation - 1)}${l}`;
      }
      return `${"  ".repeat(indentation)}${l}`;
    })
    .join("\n");
}

function formatName(name: string) {
  const [modulePath, functionName] = name.split(":");
  const withoutExtension = modulePath?.slice(0, modulePath.length - 3);
  const pathParts = withoutExtension?.split("/");
  const shortName = `${pathParts?.join(".")}.${functionName}`;
  const urlPathName = `${pathParts?.join("/")}/${functionName}`;
  return {
    original: name,
    shortName,
    urlPathName,
  };
}

function generateEndpointDef(func: AnalyzedFunction) {
  const { urlPathName, shortName } = formatName(func.identifier);
  return `
    /api/run/${urlPathName}:
      post:
        summary: Calls a ${func.functionType.toLowerCase()} at the path ${func.identifier}
        tags:
          - ${func.functionType.toLowerCase()}
        requestBody:
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Request_${shortName}'
          required: true
        responses:
          '200':
            description: Convex executed your request and returned a result
            content:
              application/json:
                schema:
                  $ref: '#/components/schemas/Response_${shortName}'
          '400':
            description: Failed operation
            content:
              application/json:
                schema:
                  $ref: '#/components/schemas/FailedResponse'
          '500':
            description: Convex Internal Error
            content:
              application/json:
                schema:
                  $ref: '#/components/schemas/FailedResponse'\n`;
}

function generateEndpointSchemas(func: AnalyzedFunction) {
  const { shortName } = formatName(func.identifier);
  return `
    Request_${shortName}:
      type: object
      required:
        - args
      properties:
        args:\n${reindent(
          generateSchemaFromValidator(func.args ?? { type: "any" }, "args"),
          5,
        )}\n
    Response_${shortName}:
      type: object
      required:
        - status
      properties:
        status:
          type: string
          enum:
            - "success"
            - "error"
        errorMessage:
          type: string
        errorData:
          type: object
        value:\n${reindent(
          generateSchemaFromValidator(func.returns ?? { type: "any" }, "value"),
          5,
        )}\n`;
}

export function generateOpenApiSpec(
  functionSpec: FunctionSpec,
  includeInternal: boolean,
) {
  if (functionSpec.functions === undefined || functionSpec.url === undefined) {
    console.error(
      chalk.red(
        "Incorrect function spec provided. Confirm that you have Convex 1.15.0 or greater installed.",
      ),
    );
    process.exit(1);
  }

  return `
openapi: 3.0.3
info:
    title: Convex App - OpenAPI 3.0
    version: 0.0.0
servers:
    - url: ${functionSpec.url}
security:
  - bearerAuth: []
tags:
    - name: query
      description: Functions that read data
    - name: mutation
      description: Functions that write/update/delete data
    - name: action
      description: Functions that can make calls to external APIs
paths:
${reindent(
  // Skip http actions because they go to a different url and we don't have argument/return types
  functionSpec.functions
    .filter((f) => f.functionType !== "HttpAction")
    .filter((f) => includeInternal || f.visibility.kind === "public")
    .map((f) => generateEndpointDef(f))
    .join("\n"),
  1,
)}
components:
  securitySchemes:
    bearerAuth:
      type: http
      scheme: bearer
      description: Token of the format "Bearer {token}" for normal authentication and "Convex {token}" for admin tokens.
  schemas:
${reindent(
  functionSpec.functions
    .filter((f) => f.functionType !== "HttpAction")
    .filter((f) => includeInternal || f.visibility.kind === "public")
    .map((f) => generateEndpointSchemas(f))
    .join("\n"),
  1,
)}
      FailedResponse:
        type: object
        properties: {}
`;
}
