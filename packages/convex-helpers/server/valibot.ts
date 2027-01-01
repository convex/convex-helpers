/**
 * Helpers for using Valibot (https://valibot.dev) with Convex.
 *
 * Use these if you already describe your data with Valibot, or want checks that
 * Convex validators don't have (e.g. `email()`, `minLength()`, transformations),
 * and want to reuse those schemas for function arguments and return values:
 *
 * ```ts
 * import * as vb from "valibot";
 * import { vbCustomQuery, vbid } from "convex-helpers/server/valibot";
 * import { NoOp } from "convex-helpers/server/customFunctions";
 * import { query } from "./_generated/server";
 *
 * const vbQuery = vbCustomQuery(query, NoOp);
 *
 * export const getUser = vbQuery({
 *   args: { userId: vbid("users"), email: vb.pipe(vb.string(), vb.email()) },
 *   handler: async (ctx, args) => {
 *     // args have been validated by Convex, then by Valibot
 *   },
 * });
 * ```
 *
 * The examples import Valibot as `vb` because `v` usually refers to the Convex
 * validators.
 */
import { ConvexError, v } from "convex/values";
import type {
  GenericId,
  GenericValidator,
  ObjectType,
  PropertyValidators,
  Validator,
  VAny,
  VArray,
  VBoolean,
  VBytes,
  VFloat64,
  VId,
  VInt64,
  VLiteral,
  VNull,
  VObject,
  VOptional,
  VRecord,
  VString,
  VUnion,
} from "convex/values";
import * as vb from "valibot";
import type {
  ActionBuilder,
  ArgsArrayToObject,
  DefaultFunctionArgs,
  FunctionVisibility,
  GenericActionCtx,
  GenericDataModel,
  GenericMutationCtx,
  GenericQueryCtx,
  MutationBuilder,
  QueryBuilder,
  TableNamesInDataModel,
} from "convex/server";
import { omit, pick, type Expand } from "../index.js";
import type { Customization, Registration } from "./customFunctions.js";
import { NoOp } from "./customFunctions.js";
import {
  addFieldsToValidator,
  vRequired,
  type VRequired,
} from "../validators.js";

/** Any Valibot schema, including the async ones. */
type AnySchema = vb.GenericSchema | vb.GenericSchemaAsync;

/** A bare object of Valibot schemas, as you'd pass to `vb.object()`. */
type ValibotFields = vb.ObjectEntriesAsync;

/** The schemas for objects, which can be used as the `args` of a function. */
type AnyObjectSchema = (
  | vb.GenericSchema<any, Record<string, any>>
  | vb.GenericSchemaAsync<any, Record<string, any>>
) & {
  readonly type: ObjectSchemaType;
  readonly entries: ValibotFields;
};

type ObjectSchemaType =
  "object" | "loose_object" | "strict_object" | "object_with_rest";

// #region Convex function definition with Valibot

/**
 * vbCustomQuery is like customQuery, but allows validation via Valibot.
 * You can define custom behavior on top of `query` or `internalQuery`
 * by passing a function that modifies the ctx and args. Or NoOp to do nothing.
 *
 * Example usage:
 * ```ts
 * const myQueryBuilder = vbCustomQuery(query, {
 *   args: { sessionId: v.id("sessions") },
 *   input: async (ctx, args) => {
 *     const user = await getUserOrNull(ctx);
 *     const session = await ctx.db.get(args.sessionId);
 *     const db = wrapDatabaseReader({ user }, ctx.db, rlsRules);
 *     return { ctx: { db, user, session }, args: {} };
 *   },
 * });
 *
 * // Using the custom builder
 * export const getSomeData = myQueryBuilder({
 *   args: { someArg: vb.pipe(vb.string(), vb.minLength(3)) },
 *   handler: async (ctx, args) => {
 *     const { db, user, session } = ctx;
 *     const { someArg } = args;
 *     // ...
 *   }
 * });
 * ```
 *
 * If the arguments don't match the Valibot schema, the function throws a
 * `ConvexError` whose data is `{ ValibotError: issues }`.
 *
 * @param query The query to be modified. Usually `query` or `internalQuery`
 *   from `_generated/server`.
 * @param customization The customization to be applied to the query, changing ctx and args.
 * @returns A new query builder using Valibot validation to define queries.
 */
export function vbCustomQuery<
  CustomArgsValidator extends PropertyValidators,
  CustomCtx extends Record<string, any>,
  CustomMadeArgs extends Record<string, any>,
  Visibility extends FunctionVisibility,
  DataModel extends GenericDataModel,
  ExtraArgs extends Record<string, any> = object,
>(
  query: QueryBuilder<DataModel, Visibility>,
  customization: Customization<
    GenericQueryCtx<DataModel>,
    CustomArgsValidator,
    CustomCtx,
    CustomMadeArgs,
    ExtraArgs
  >,
) {
  return customFnBuilder(query, customization) as CustomBuilder<
    "query",
    CustomArgsValidator,
    CustomCtx,
    CustomMadeArgs,
    GenericQueryCtx<DataModel>,
    Visibility,
    ExtraArgs
  >;
}

/**
 * vbCustomMutation is like customMutation, but allows validation via Valibot.
 * You can define custom behavior on top of `mutation` or `internalMutation`
 * by passing a function that modifies the ctx and args. Or NoOp to do nothing.
 *
 * See {@link vbCustomQuery} for examples.
 *
 * @param mutation The mutation to be modified. Usually `mutation` or `internalMutation`
 *   from `_generated/server`.
 * @param customization The customization to be applied to the mutation, changing ctx and args.
 * @returns A new mutation builder using Valibot validation to define mutations.
 */
export function vbCustomMutation<
  CustomArgsValidator extends PropertyValidators,
  CustomCtx extends Record<string, any>,
  CustomMadeArgs extends Record<string, any>,
  Visibility extends FunctionVisibility,
  DataModel extends GenericDataModel,
  ExtraArgs extends Record<string, any> = object,
>(
  mutation: MutationBuilder<DataModel, Visibility>,
  customization: Customization<
    GenericMutationCtx<DataModel>,
    CustomArgsValidator,
    CustomCtx,
    CustomMadeArgs,
    ExtraArgs
  >,
) {
  return customFnBuilder(mutation, customization) as CustomBuilder<
    "mutation",
    CustomArgsValidator,
    CustomCtx,
    CustomMadeArgs,
    GenericMutationCtx<DataModel>,
    Visibility,
    ExtraArgs
  >;
}

/**
 * vbCustomAction is like customAction, but allows validation via Valibot.
 * You can define custom behavior on top of `action` or `internalAction`
 * by passing a function that modifies the ctx and args. Or NoOp to do nothing.
 *
 * See {@link vbCustomQuery} for examples.
 *
 * @param action The action to be modified. Usually `action` or `internalAction`
 *   from `_generated/server`.
 * @param customization The customization to be applied to the action, changing ctx and args.
 * @returns A new action builder using Valibot validation to define actions.
 */
export function vbCustomAction<
  CustomArgsValidator extends PropertyValidators,
  CustomCtx extends Record<string, any>,
  CustomMadeArgs extends Record<string, any>,
  Visibility extends FunctionVisibility,
  DataModel extends GenericDataModel,
  ExtraArgs extends Record<string, any> = object,
>(
  action: ActionBuilder<DataModel, Visibility>,
  customization: Customization<
    GenericActionCtx<DataModel>,
    CustomArgsValidator,
    CustomCtx,
    CustomMadeArgs,
    ExtraArgs
  >,
) {
  return customFnBuilder(action, customization) as CustomBuilder<
    "action",
    CustomArgsValidator,
    CustomCtx,
    CustomMadeArgs,
    GenericActionCtx<DataModel>,
    Visibility,
    ExtraArgs
  >;
}

/**
 * Useful to get the input context type for a custom function using Valibot.
 */
export type VbCustomCtx<Builder> =
  Builder extends CustomBuilder<
    any,
    any,
    infer CustomCtx,
    any,
    infer InputCtx,
    any,
    any
  >
    ? Overwrite<InputCtx, CustomCtx>
    : never;

// #endregion

// #region Convex IDs

/** The type of the schemas returned by {@link vbid}. */
export type Vbid<TableName extends string> = vb.CustomSchema<
  GenericId<TableName>,
  undefined
> & { readonly tableName: TableName };

/**
 * Creates a Valibot schema for a Convex `Id`.
 *
 * - When **used within Valibot**, it will only check that the ID is a string.
 * - When **converted to a Convex validator** (e.g. through {@link valibotToConvex}),
 *   it will check that it's for the right table.
 *
 * @param tableName - The table that the `Id` references. i.e. `Id<tableName>`
 * @returns A Valibot schema representing a Convex `Id`
 */
export const vbid = <
  DataModel extends GenericDataModel,
  TableName extends TableNamesInDataModel<DataModel> =
    TableNamesInDataModel<DataModel>,
>(
  tableName: TableName,
): Vbid<TableName> =>
  Object.assign(
    vb.custom<GenericId<TableName>>((value) => typeof value === "string"),
    { tableName },
  );

/**
 * Valibot helper for adding Convex system fields to a record to return.
 *
 * ```ts
 * withSystemFields("users", {
 *   name: vb.string(),
 * })
 * // → {
 * //   name: vb.string(),
 * //   _id: vbid("users"),
 * //   _creationTime: vb.number(),
 * // }
 * ```
 *
 * @param tableName - The table where records are from, i.e. Doc<tableName>
 * @param fields - Schemas for the user-defined fields on the document.
 * @returns Entries for use with `vb.object(entries)` that include system fields.
 */
export function withSystemFields<
  Table extends string,
  Fields extends ValibotFields,
>(tableName: Table, fields: Fields) {
  return { ...fields, _id: vbid(tableName), _creationTime: vb.number() };
}

// #endregion

// #region Valibot → Convex

/**
 * Turns a Valibot schema into a Convex validator for its **input**.
 *
 * Use this when the Convex validator runs _before_ Valibot, e.g. for function
 * arguments. The Convex validator can be broader than the Valibot schema, since
 * Convex has no equivalent for most of the Valibot actions:
 *
 * ```ts
 * valibotToConvex(vb.pipe(vb.string(), vb.email())) // → v.string()
 *
 * valibotToConvex(vb.object({
 *   name: vb.optional(vb.string(), "Nicolas"),
 *   size: vb.pipe(vb.string(), vb.transform((s) => s.length)),
 * })) // → v.object({ name: v.optional(v.string()), size: v.string() })
 * ```
 *
 * Use {@link valibotOutputToConvex} when the Convex validator runs _after_
 * Valibot instead, e.g. for return values or before writing to the database.
 *
 * Some schemas don't have an exact equivalent:
 * - `vb.custom()`, `vb.intersect()`, `vb.lazyAsync()` and circular references
 *   become `v.any()`. Use {@link vbid} for Convex IDs.
 * - Objects become a `v.object()` with only the known keys. Convex rejects the
 *   other ones, even when Valibot would ignore them (`vb.object()`) or keep
 *   them (`vb.looseObject()` and `vb.objectWithRest()`).
 * - Tuples become an array of the union of their items.
 * - `vb.fallback()` is converted like the schema it wraps, so Convex rejects
 *   invalid values before Valibot can replace them.
 * - The getter of `vb.lazy()` is called without an input, so the schema it
 *   returns can't depend on it.
 *
 * @param schema A Valibot schema, e.g. `vb.string()` or `vb.object({ … })`
 * @returns Convex Validator (e.g. `v.string()` from "convex/values")
 * @throws If Convex can't store the value of the schema (e.g. `vb.date()`)
 */
export function valibotToConvex<S extends AnySchema>(
  schema: S,
): ConvexValidatorFromValibot<S> {
  // `as any` because ConvexValidatorFromValibot is defined from the behavior of
  // schemaToConvex. We assume the type is correct.
  return schemaToConvex(schema, "input", new Set()) as any;
}

/**
 * Turns a Valibot schema into a Convex validator for its **output**.
 *
 * Use this when the Convex validator runs _after_ Valibot, e.g. for return values
 * or before writing to the database:
 *
 * ```ts
 * valibotOutputToConvex(vb.object({
 *   name: vb.optional(vb.string(), "Nicolas"),
 *   size: vb.pipe(vb.string(), vb.transform((s) => s.length), vb.number()),
 * })) // → v.object({ name: v.string(), size: v.number() })
 * ```
 *
 * The output type of `vb.transform()` isn't known at runtime, so it becomes
 * `v.any()` unless it is followed by a schema, like in the example above. Note
 * that `v.any()` doesn't accept `undefined`. Likewise, default values that are
 * functions aren't called, and are expected to return neither `null` nor
 * `undefined`.
 *
 * See {@link valibotToConvex} for the conversion of each schema.
 *
 * @param schema A Valibot schema, e.g. `vb.string()` or `vb.object({ … })`
 * @returns Convex Validator (e.g. `v.string()` from "convex/values")
 * @throws If Convex can't store the value of the schema (e.g. `vb.date()`)
 */
export function valibotOutputToConvex<S extends AnySchema>(
  schema: S,
): ConvexValidatorFromValibotOutput<S> {
  // `as any` because ConvexValidatorFromValibotOutput is defined from the
  // behavior of schemaToConvex. We assume the type is correct.
  return schemaToConvex(schema, "output", new Set()) as any;
}

/**
 * Like {@link valibotToConvex}, but it takes in a bare object, as expected by
 * Convex function arguments, or the argument to {@link defineTable}.
 *
 * ```ts
 * valibotToConvexFields({
 *   name: vb.optional(vb.string(), "Nicolas"),
 * }) // → { name: v.optional(v.string()) }
 * ```
 *
 * @param fields Object with string keys and Valibot schemas as values
 * @returns Object with the same keys, but with Convex validators as values
 */
export function valibotToConvexFields<Fields extends ValibotFields>(
  fields: Fields,
) {
  return Object.fromEntries(
    Object.entries(fields).map(([k, schema]) => [k, valibotToConvex(schema)]),
  ) as { [K in keyof Fields]: ConvexValidatorFromValibot<Fields[K]> };
}

/**
 * Like {@link valibotOutputToConvex}, but it takes in a bare object, as expected
 * by Convex function arguments, or the argument to {@link defineTable}.
 *
 * ```ts
 * valibotOutputToConvexFields({
 *   name: vb.optional(vb.string(), "Nicolas"),
 * }) // → { name: v.string() }
 * ```
 *
 * @param fields Object with string keys and Valibot schemas as values
 * @returns Object with the same keys, but with Convex validators as values
 */
export function valibotOutputToConvexFields<Fields extends ValibotFields>(
  fields: Fields,
) {
  return Object.fromEntries(
    Object.entries(fields).map(([k, schema]) => [
      k,
      valibotOutputToConvex(schema),
    ]),
  ) as { [K in keyof Fields]: ConvexValidatorFromValibotOutput<Fields[K]> };
}

// #endregion

// #region Implementation: Convex function definition with Valibot

/**
 * A builder that customizes a Convex function, whether or not it validates
 * arguments. If the customization requires arguments, however, the resulting
 * builder will require argument validation too.
 */
export type CustomBuilder<
  FuncType extends "query" | "mutation" | "action",
  CustomArgsValidator extends PropertyValidators,
  CustomCtx extends Record<string, any>,
  CustomMadeArgs extends Record<string, any>,
  InputCtx,
  Visibility extends FunctionVisibility,
  ExtraArgs extends Record<string, any>,
> = {
  <
    ArgsSchema extends ValibotFields | AnyObjectSchema | void,
    ReturnsSchema extends AnySchema | ValibotFields | void = void,
    ReturnValue extends ReturnValueInput<ReturnsSchema> = any,
  >(
    func:
      | ({
          /**
           * Specify the arguments to the function as Valibot schemas: either a
           * bare object of schemas, or an object schema.
           */
          args?: ArgsSchema;
          handler: (
            ctx: Overwrite<InputCtx, CustomCtx>,
            ...args: ArgsForHandlerType<ArgsOutput<ArgsSchema>, CustomMadeArgs>
          ) => ReturnValue;
          /**
           * Validates the value returned by the function.
           */
          returns?: ReturnsSchema;
          /**
           * If true, the function will not be validated by Convex,
           * in case you're seeing performance issues with validating twice.
           */
          skipConvexValidation?: boolean;
        } & {
          [
            key in keyof ExtraArgs as key extends
              "args" | "handler" | "skipConvexValidation" | "returns"
              ? never
              : key
          ]: ExtraArgs[key];
        })
      | {
          (
            ctx: Overwrite<InputCtx, CustomCtx>,
            ...args: ArgsForHandlerType<ArgsOutput<ArgsSchema>, CustomMadeArgs>
          ): ReturnValue;
        },
  ): Registration<
    FuncType,
    Visibility,
    ArgsArrayToObject<
      CustomArgsValidator extends Record<string, never>
        ? ArgsInput<ArgsSchema>
        : ArgsInput<ArgsSchema> extends [infer A]
          ? [Expand<A & ObjectType<CustomArgsValidator>>]
          : [ObjectType<CustomArgsValidator>]
    >,
    ReturnsSchema extends void ? ReturnValue : ReturnValueOutput<ReturnsSchema>
  >;
};

function customFnBuilder(
  builder: (args: any) => any,
  customization: Customization<any, any, any, any, any>,
) {
  // Most of the code in here is identical to customFnBuilder in zod4.ts.
  // If making changes, please keep zod4.ts in sync.

  const customInput: Customization<any, any, any, any, any>["input"] =
    customization.input ?? NoOp.input;
  const inputArgs = customization.args ?? NoOp.args;
  return function customBuilder(fn: any): any {
    const {
      args,
      handler = fn,
      skipConvexValidation = false,
      returns: maybeObject,
      ...extra
    } = fn;

    const returns: AnySchema | undefined =
      maybeObject && !isSchema(maybeObject)
        ? vb.objectAsync(maybeObject)
        : maybeObject;
    const returnValidator =
      returns && !skipConvexValidation
        ? { returns: valibotOutputToConvex(returns) }
        : null;

    // We don't catch the error here. It's a developer error and we
    // don't want to risk exposing the unexpected value to the client.
    const parseReturns = async (ret: unknown) =>
      returns
        ? await vb.parseAsync(
            returns,
            ret === undefined && !hasDefaultForUndefined(returns) ? null : ret,
          )
        : ret;

    if (args) {
      // When given an object schema, parse with it rather than a new object
      // built from its entries, so actions on the object itself still run.
      const argsSchema: AnySchema = isSchema(args)
        ? args
        : vb.objectAsync(args);
      if (!isObjectSchema(argsSchema)) {
        throw new Error(
          `Unsupported Valibot schema as args validator: ${argsSchema.type}`,
        );
      }
      const argsFields = argsSchema.entries;
      // Everything else goes through the schema, which decides what to do with
      // unknown keys. Convex rejects them first, unless its validation is skipped.
      const customOnlyArgs = Object.keys(inputArgs).filter(
        (key) => !(key in argsFields),
      );
      return builder({
        args: skipConvexValidation
          ? undefined
          : addFieldsToValidator(valibotToConvexFields(argsFields), inputArgs),
        ...returnValidator,
        handler: async (ctx: any, allArgs: any) => {
          const added = await customInput(
            ctx,
            pick(allArgs, Object.keys(inputArgs)) as any,
            extra,
          );
          const rawArgs = omit(allArgs, customOnlyArgs);
          const parsed = await vb.safeParseAsync(argsSchema, rawArgs);
          if (!parsed.success) {
            throw new ConvexError({
              ValibotError: parsed.issues.map(issueToConvex),
            });
          }
          const args = parsed.output;
          const finalCtx = { ...ctx, ...added.ctx };
          const finalArgs = { ...args, ...added.args };
          const result = await parseReturns(await handler(finalCtx, finalArgs));
          if (added.onSuccess) {
            await added.onSuccess({ ctx, args, result });
          }
          return result;
        },
      });
    }
    if (Object.keys(inputArgs).length > 0) {
      throw new Error(
        "If you're using a custom function with arguments for the input " +
          "customization, you must declare the arguments for the function too.",
      );
    }
    return builder({
      ...returnValidator,
      handler: async (ctx: any, args: any) => {
        const added = await customInput(ctx, args, extra);
        const finalCtx = { ...ctx, ...added.ctx };
        const finalArgs = { ...args, ...added.args };
        const result = await parseReturns(await handler(finalCtx, finalArgs));
        if (added.onSuccess) {
          await added.onSuccess({ ctx, args, result });
        }
        return result;
      },
    });
  };
}

function isSchema(value: any): value is AnySchema {
  // `kind` could also be the name of a field, whose value would be a schema.
  return value.kind === "schema";
}

function hasDefaultForUndefined(schema: AnySchema) {
  return (
    (schema.type === "optional" || schema.type === "undefinedable") &&
    (schema as SchemaNode).default !== undefined
  );
}

function isObjectSchema(schema: AnySchema): schema is AnyObjectSchema {
  return (
    schema.type === "object" ||
    schema.type === "loose_object" ||
    schema.type === "strict_object" ||
    schema.type === "object_with_rest"
  );
}

/**
 * Keeps the parts of a Valibot issue that are useful to the client and that are
 * always valid Convex values. Issues also contain the raw input and the
 * requirement (e.g. a `RegExp`), which might not be.
 */
function issueToConvex(issue: vb.BaseIssue<unknown>) {
  return {
    kind: issue.kind,
    type: issue.type,
    message: issue.message,
    expected: issue.expected,
    received: issue.received,
    path: (issue.path ?? []).map(({ key }) =>
      typeof key === "number" ? key : String(key),
    ),
  };
}

type ArgsForHandlerType<
  OneOrZeroArgs extends [] | [Record<string, any>],
  CustomMadeArgs extends Record<string, any>,
> =
  CustomMadeArgs extends Record<string, never>
    ? OneOrZeroArgs
    : OneOrZeroArgs extends [infer A]
      ? [Expand<A & CustomMadeArgs>]
      : [CustomMadeArgs];

// Copied from convex/src/server/api.ts since they aren't exported
type NullToUndefinedOrNull<T> = T extends null ? T | undefined | void : T;
type Returns<T> = Promise<NullToUndefinedOrNull<T>> | NullToUndefinedOrNull<T>;

// The return value before it's been validated: returned by the handler
type ReturnValueInput<ReturnsSchema extends AnySchema | ValibotFields | void> =
  [ReturnsSchema] extends [AnySchema]
    ? Returns<vb.InferInput<ReturnsSchema>>
    : [ReturnsSchema] extends [ValibotFields]
      ? Returns<vb.InferInput<vb.ObjectSchemaAsync<ReturnsSchema, undefined>>>
      : any;

// The return value after it's been validated: returned to the client
type ReturnValueOutput<ReturnsSchema extends AnySchema | ValibotFields | void> =
  [ReturnsSchema] extends [AnySchema]
    ? Returns<vb.InferOutput<ReturnsSchema>>
    : [ReturnsSchema] extends [ValibotFields]
      ? Returns<vb.InferOutput<vb.ObjectSchemaAsync<ReturnsSchema, undefined>>>
      : any;

// The args before they've been validated: passed from the client
type ArgsInput<ArgsSchema extends ValibotFields | AnyObjectSchema | void> = [
  ArgsSchema,
] extends [AnyObjectSchema]
  ? [vb.InferInput<ArgsSchema>]
  : [ArgsSchema] extends [ValibotFields]
    ? [vb.InferInput<vb.ObjectSchemaAsync<ArgsSchema, undefined>>]
    : OneArgArray;

// The args after they've been validated: passed to the handler
type ArgsOutput<ArgsSchema extends ValibotFields | AnyObjectSchema | void> = [
  ArgsSchema,
] extends [AnyObjectSchema]
  ? [vb.InferOutput<ArgsSchema>]
  : [ArgsSchema] extends [ValibotFields]
    ? [vb.InferOutput<vb.ObjectSchemaAsync<ArgsSchema, undefined>>]
    : OneArgArray;

type Overwrite<T, U> = Omit<T, keyof U> & U;
type OneArgArray<ArgsObject extends DefaultFunctionArgs = DefaultFunctionArgs> =
  [ArgsObject];

// #endregion

// #region Implementation: Valibot → Convex

/** Which side of the schema we're converting: what it accepts or returns. */
type Side = "input" | "output";

/** The properties we read from the different types of schemas. */
type SchemaNode = AnySchema & {
  readonly pipe?: readonly [SchemaNode, ...PipeItem[]];
  readonly tableName?: string;
  readonly wrapped: SchemaNode;
  readonly default?: unknown;
  readonly item: SchemaNode;
  readonly items: readonly SchemaNode[];
  readonly rest: SchemaNode;
  readonly entries: Record<string, SchemaNode>;
  readonly options: readonly unknown[];
  readonly literal: unknown;
  readonly key: SchemaNode;
  readonly value: SchemaNode;
  readonly class: unknown;
  readonly getter: (input: unknown) => SchemaNode;
};
type PipeItem =
  | SchemaNode
  | {
      readonly kind: "validation" | "transformation" | "metadata";
      readonly type: string;
    };

function schemaToConvex(
  schema: AnySchema,
  side: Side,
  parents: Set<AnySchema>,
): GenericValidator {
  // Circular definitions are not supported by Convex validators,
  // so we use v.any() when there is a cycle.
  if (parents.has(schema)) {
    return v.any();
  }
  parents.add(schema);
  const node = schema as SchemaNode;
  const toConvex = (child: AnySchema) => schemaToConvex(child, side, parents);
  const result = node.pipe
    ? pipeToConvex(node, node.pipe, side, toConvex)
    : nodeToConvex(node, side, toConvex);
  // We only want to detect circular types, not cases where a schema is reused
  // (e.g. `vb.object({ field1: mySchema, field2: mySchema })`).
  parents.delete(schema);
  return result;
}

function pipeToConvex(
  node: SchemaNode,
  pipe: NonNullable<SchemaNode["pipe"]>,
  side: Side,
  toConvex: (schema: AnySchema) => GenericValidator,
): GenericValidator {
  if (side === "input") {
    return toConvex(pipe[0]);
  }
  const output = pipeOutputToConvex(pipe, toConvex);
  // Valibot doesn't run the pipe when the field of an object is missing.
  return isOptionalEntry(node) && node.default === undefined
    ? v.optional(output)
    : output;
}

// The output is determined by the last item that can change the type.
function pipeOutputToConvex(
  pipe: readonly PipeItem[],
  toConvex: (schema: AnySchema) => GenericValidator,
): GenericValidator {
  for (const item of [...pipe].reverse()) {
    if (item.kind === "schema") {
      return toConvex(item);
    }
    if (item.kind !== "transformation") {
      continue;
    }
    // Keep in sync with TransformationOutputs
    switch (item.type) {
      case "brand":
      case "filter_items":
      case "flavor":
      case "guard":
      case "readonly":
      case "sort_items":
      case "to_max_value":
      case "to_min_value":
        continue;
      case "normalize":
      case "stringify_json":
      case "to_camel_case":
      case "to_kebab_case":
      case "to_lower_case":
      case "to_pascal_case":
      case "to_snake_case":
      case "to_string":
      case "to_upper_case":
      case "trim":
      case "trim_end":
      case "trim_start":
        return v.string();
      case "to_number":
        return v.number();
      case "to_bigint":
        return v.int64();
      case "parse_boolean":
      case "to_boolean":
        return v.boolean();
      case "to_date":
        throw new Error(
          "The output of Valibot action to_date is not supported in Convex",
        );
      default:
        return v.any();
    }
  }
  return v.any();
}

function nodeToConvex(
  node: SchemaNode,
  side: Side,
  toConvex: (schema: AnySchema) => GenericValidator,
): GenericValidator {
  const unionOf = (schemas: readonly AnySchema[]) =>
    v.union(...schemas.map((schema) => vRequired(toConvex(schema))));
  const { type } = node;
  switch (type) {
    case "string":
      return v.string();
    case "number":
    case "nan":
      return v.number();
    case "bigint":
      return v.int64();
    case "boolean":
      return v.boolean();
    case "null":
      return v.null();
    case "any":
    case "unknown":
      return v.any();
    case "intersect":
      // We could compute the validator that results from the intersection.
      // For now, we simply use v.any()
      return v.any();
    case "never":
      return v.union();
    case "custom":
      return node.tableName === undefined ? v.any() : v.id(node.tableName);
    case "literal":
      return literalToConvex(node.literal);
    case "picklist":
    case "enum":
      return v.union(...node.options.map(literalToConvex));
    case "union":
    case "variant":
      return unionOf(node.options as readonly AnySchema[]);
    case "array": {
      const element = toConvex(node.item);
      if (element.isOptional === "optional") {
        throw new Error("Arrays of optional values are not supported");
      }
      return v.array(element);
    }
    case "tuple":
    case "strict_tuple":
      return v.array(unionOf(node.items));
    case "loose_tuple":
      return v.array(v.any());
    case "tuple_with_rest":
      return v.array(unionOf([...node.items, node.rest]));
    case "object":
    case "loose_object":
    case "strict_object":
    case "object_with_rest":
      return v.object(
        Object.fromEntries(
          Object.entries(node.entries).map(([k, entry]) => [
            k,
            toConvex(entry),
          ]),
        ),
      );
    case "record":
      return recordToConvex(toConvex(node.key), toConvex(node.value));
    case "exact_optional": {
      const inner = toConvex(node.wrapped);
      // The default is only for missing keys: `undefined` goes to the inner schema
      return side === "output" && node.default !== undefined
        ? inner
        : v.optional(inner);
    }
    case "optional":
    case "undefinedable": {
      const inner = toConvex(node.wrapped);
      return side === "output" && node.default !== undefined
        ? vRequired(inner)
        : v.optional(inner);
    }
    case "nullable": {
      const inner = toConvex(node.wrapped);
      return side === "output" && (node.default ?? null) !== null
        ? inner
        : orNull(inner);
    }
    case "nullish": {
      const inner = toConvex(node.wrapped);
      if (side === "input" || node.default === undefined) {
        return v.optional(orNull(inner));
      }
      return vRequired(node.default === null ? orNull(inner) : inner);
    }
    case "non_optional":
      return vRequired(toConvex(node.wrapped));
    case "non_nullable":
      return withoutNull(toConvex(node.wrapped));
    case "non_nullish":
      return vRequired(withoutNull(toConvex(node.wrapped)));
    case "lazy":
      // The getter of vb.lazyAsync() can return a promise
      return node.async ? v.any() : toConvex(node.getter(undefined));
    case "instance":
      if (node.class === ArrayBuffer) {
        return v.bytes();
      }
      break;
    case "blob":
    case "date":
    case "file":
    case "function":
    case "map":
    case "promise":
    case "set":
    case "symbol":
    case "undefined":
    case "void":
      break;
    default:
      // Schemas added in later versions of Valibot
      return v.any();
  }
  throw new Error(`Valibot schema ${type} is not supported in Convex`);
}

function isOptionalEntry({ type }: AnySchema) {
  return type === "exact_optional" || type === "optional" || type === "nullish";
}

function literalToConvex(literal: unknown): GenericValidator {
  if (typeof literal === "symbol") {
    throw new Error("Symbols are not supported in Convex");
  }
  return v.literal(literal as string | number | bigint | boolean);
}

function orNull(validator: GenericValidator): GenericValidator {
  const union = v.union(vRequired(validator), v.null());
  return validator.isOptional === "optional" ? v.optional(union) : union;
}

function withoutNull(validator: GenericValidator): GenericValidator {
  if (validator.kind !== "null" && validator.kind !== "union") {
    return validator;
  }
  const members =
    validator.kind === "union"
      ? (validator as VUnion<any, GenericRequired[], any>).members
      : [];
  const union = v.union(...members.filter(({ kind }) => kind !== "null"));
  return validator.isOptional === "optional" ? v.optional(union) : union;
}

function recordToConvex(
  key: GenericValidator,
  value: GenericValidator,
): GenericValidator {
  // v.record() doesn't support literals as keys → use v.object() instead.
  // Valibot doesn't require the keys to be there, hence the v.optional().
  const literals = stringLiterals(key);
  if (literals !== null && literals.length > 0) {
    return v.object(
      Object.fromEntries(
        literals.map((literal) => [literal, v.optional(value)]),
      ),
    );
  }
  return v.record(isRecordKey(key) ? key : v.string(), vRequired(value));
}

function stringLiterals(validator: GenericValidator): string[] | null {
  if (validator.kind === "literal") {
    const { value } = validator as VLiteral<unknown>;
    return typeof value === "string" ? [value] : null;
  }
  if (validator.kind !== "union") {
    return null;
  }
  const members = (
    validator as VUnion<any, GenericRequired[], any>
  ).members.map(stringLiterals);
  return members.includes(null) ? null : (members as string[][]).flat();
}

function isRecordKey(validator: GenericValidator): boolean {
  return (
    validator.kind === "string" ||
    validator.kind === "id" ||
    (validator.kind === "union" &&
      (validator as VUnion<any, GenericRequired[], any>).members.every(
        isRecordKey,
      ))
  );
}

type GenericRequired = Validator<any, "required", any>;

/** Return type of {@link valibotToConvex}. */
export type ConvexValidatorFromValibot<S> = FromSchema<S, "input">;

/** Return type of {@link valibotOutputToConvex}. */
export type ConvexValidatorFromValibotOutput<S> = FromSchema<S, "output">;

// Schemas are matched by their `type` rather than with e.g. `vb.StringSchema`,
// so that it works for the async schemas and the ones returned by `vb.pipe()`.
type FromSchema<S, IO extends Side> = 0 extends 1 & S
  ? GenericValidator // any
  : S extends { readonly pipe: infer Items extends readonly unknown[] }
    ? IO extends "input"
      ? FromSchema<Items[0], "input">
      : S extends {
            readonly type: "exact_optional" | "optional" | "nullish";
            readonly default: undefined;
          }
        ? VOptional<FromPipeOutput<Items, S>>
        : FromPipeOutput<Items, S>
    : FromNode<S, IO>;

type FromPipeOutput<
  Items extends readonly unknown[],
  S,
> = Items extends readonly [...infer Previous, infer Last]
  ? Last extends { readonly kind: "schema" }
    ? WithOutput<FromSchema<Last, "output">, S>
    : Last extends {
          readonly kind: "transformation";
          readonly type: infer Type;
        }
      ? Type extends keyof TransformationOutputs
        ? WithOutput<TransformationOutputs[Type], S>
        : Type extends PreservingTransformation
          ? FromPipeOutput<Previous, S>
          : VAny
      : FromPipeOutput<Previous, S>
  : GenericValidator;

// Keep in sync with pipeOutputToConvex
type PreservingTransformation =
  | "brand"
  | "filter_items"
  | "flavor"
  | "guard"
  | "readonly"
  | "sort_items"
  | "to_max_value"
  | "to_min_value";
type TransformationOutputs = {
  normalize: VString;
  stringify_json: VString;
  to_camel_case: VString;
  to_kebab_case: VString;
  to_lower_case: VString;
  to_pascal_case: VString;
  to_snake_case: VString;
  to_string: VString;
  to_upper_case: VString;
  trim: VString;
  trim_end: VString;
  trim_start: VString;
  to_number: VFloat64;
  to_bigint: VInt64;
  parse_boolean: VBoolean;
  to_boolean: VBoolean;
  to_date: never;
};

// Applies what the pipe does to the type only, like `vb.brand()`
type WithOutput<V, S> = S extends AnySchema
  ? V extends VString<any, infer IsOptional>
    ? VString<vb.InferOutput<S>, IsOptional>
    : V extends VFloat64<any, infer IsOptional>
      ? VFloat64<vb.InferOutput<S>, IsOptional>
      : V extends VInt64<any, infer IsOptional>
        ? VInt64<vb.InferOutput<S>, IsOptional>
        : V extends VObject<infer Type, infer Fields, infer IsOptional>
          ? vb.InferOutput<S> extends vb.Brand<infer Name>
            ? VObject<Type & vb.Brand<Name>, Fields, IsOptional>
            : V
          : V
  : never;

type SimpleNodes = {
  string: VString;
  number: VFloat64;
  nan: VFloat64;
  bigint: VInt64;
  boolean: VBoolean;
  null: VNull;
  any: VAny;
  unknown: VAny;
  intersect: VAny;
  never: VUnion<never, []>;
  loose_tuple: VArray<any[], VAny>;
  blob: never;
  date: never;
  file: never;
  function: never;
  map: never;
  promise: never;
  set: never;
  symbol: never;
  undefined: never;
  void: never;
};

type FromNode<S, IO extends Side> = S extends {
  readonly type: infer Type extends keyof SimpleNodes;
}
  ? SimpleNodes[Type]
  : S extends { readonly type: "custom" }
    ? S extends { readonly tableName: infer TableName extends string }
      ? VId<GenericId<TableName>>
      : VAny
    : S extends { readonly type: "instance"; readonly class: infer Class }
      ? Class extends ArrayBufferConstructor
        ? VBytes
        : never
      : S extends { readonly type: "literal"; readonly literal: infer Literal }
        ? FromLiteral<Literal>
        : S extends {
              readonly type: "picklist";
              readonly options: infer Options extends readonly unknown[];
            }
          ? VUnion<Options[number], FromPicklist<Options>>
          : S extends { readonly type: "enum"; readonly enum: infer Enum }
            ? VUnion<
                Enum[keyof Enum],
                { [K in keyof Enum]: VLiteral<Enum[K]> }[keyof Enum][]
              >
            : S extends {
                  readonly type: "union" | "variant";
                  readonly options: infer Options extends readonly unknown[];
                }
              ? FromUnion<Options, IO>
              : S extends {
                    readonly type: "array";
                    readonly item: infer Item;
                  }
                ? ArrayOf<FromSchema<Item, IO>>
                : S extends {
                      readonly type: "tuple" | "strict_tuple";
                      readonly items: infer Items extends readonly unknown[];
                    }
                  ? ArrayOf<FromUnion<Items, IO>>
                  : S extends {
                        readonly type: "tuple_with_rest";
                        readonly items: infer Items extends readonly unknown[];
                        readonly rest: infer Rest;
                      }
                    ? ArrayOf<FromUnion<readonly [...Items, Rest], IO>>
                    : S extends {
                          readonly type: ObjectSchemaType;
                          readonly entries: infer Entries;
                        }
                      ? ObjectOf<{
                          -readonly [K in keyof Entries]: FromSchema<
                            Entries[K],
                            IO
                          >;
                        }>
                      : S extends {
                            readonly type: "record";
                            readonly key: infer Key;
                            readonly value: infer Value;
                          }
                        ? RecordOf<FromSchema<Key, IO>, FromSchema<Value, IO>>
                        : S extends { readonly wrapped: infer Wrapped }
                          ? FromWrapper<S, FromSchema<Wrapped, IO>, IO>
                          : S extends {
                                readonly type: "lazy";
                                readonly async: infer IsAsync;
                                readonly getter: (input: any) => infer Inner;
                              }
                            ? IsAsync extends true
                              ? VAny
                              : FromSchema<Inner, IO>
                            : // Schemas whose exact type isn't known at compile
                              // time (e.g. `vb.GenericSchema<string>`)
                              GenericValidator;

type FromWrapper<S, V, IO extends Side> = V extends GenericValidator
  ? S extends { readonly type: "exact_optional" | "optional" | "undefinedable" }
    ? HasDefault<S, IO> extends true
      ? S extends { readonly type: "exact_optional" }
        ? V
        : VRequired<V>
      : VOptional<V>
    : S extends { readonly type: "nullable" }
      ? HasDefault<S, IO> extends true
        ? null extends DefaultOf<S>
          ? OrNull<V>
          : V
        : OrNull<V>
      : S extends { readonly type: "nullish" }
        ? HasDefault<S, IO> extends true
          ? null extends DefaultOf<S>
            ? VRequired<OrNull<V>>
            : VRequired<V>
          : VOptional<OrNull<V>>
        : S extends { readonly type: "non_optional" }
          ? VRequired<V>
          : S extends { readonly type: "non_nullable" }
            ? WithoutNull<V>
            : S extends { readonly type: "non_nullish" }
              ? VRequired<WithoutNull<V>>
              : GenericValidator
  : never;

type DefaultOf<S> = S extends { readonly default: infer Default }
  ? Default
  : undefined;

// Defaults only matter for the output: the input can always be omitted.
type HasDefault<S, IO extends Side> = IO extends "input"
  ? false
  : undefined extends DefaultOf<S>
    ? false
    : true;

type OrNull<V extends GenericValidator> =
  V extends Validator<any, "optional", any>
    ? VUnion<V["type"] | null, [VRequired<V>, VNull], "optional">
    : VUnion<V["type"] | null, [VRequired<V>, VNull]>;

type WithoutNull<V extends GenericValidator> =
  V extends VNull<any, infer IsOptional>
    ? VUnion<Exclude<V["type"], null>, [], IsOptional>
    : V extends VUnion<infer Type, infer Members, infer IsOptional, any>
      ? VUnion<Exclude<Type, null>, NonNullMembers<Members>, IsOptional>
      : V;

type NonNullMembers<Members extends GenericRequired[]> = Members extends [
  infer Head extends GenericRequired,
  ...infer Tail extends GenericRequired[],
]
  ? Head extends VNull<any, any>
    ? NonNullMembers<Tail>
    : [Head, ...NonNullMembers<Tail>]
  : Members;

type FromLiteral<Literal> = Literal extends symbol ? never : VLiteral<Literal>;

type FromPicklist<Options extends readonly unknown[]> =
  Options extends readonly [infer Head, ...infer Tail]
    ? [VLiteral<Head>, ...FromPicklist<Tail>]
    : Options extends readonly []
      ? []
      : VLiteral<Options[number]>[];

type FromUnion<Options extends readonly unknown[], IO extends Side> =
  UnionMembers<Options, IO> extends infer Members extends GenericRequired[]
    ? VUnion<Members[number]["type"], Members>
    : never;

type UnionMembers<
  Options extends readonly unknown[],
  IO extends Side,
> = Options extends readonly [infer Head, ...infer Tail]
  ? FromSchema<Head, IO> extends infer V extends GenericValidator
    ? [VRequired<V>, ...UnionMembers<Tail, IO>]
    : never
  : Options extends readonly []
    ? []
    : GenericRequired[];

type ArrayOf<V> = V extends GenericRequired ? VArray<V["type"][], V> : never;

type ObjectOf<Fields> =
  Fields extends Record<string, GenericValidator>
    ? VObject<ObjectType<Fields>, Fields>
    : never;

type RecordOf<Key, Value> = Key extends GenericValidator
  ? Value extends GenericValidator
    ? IsLiteral<Key["type"]> extends true
      ? ObjectOf<{ [K in Key["type"]]: VOptional<Value> }>
      : Key extends
            VString<any> | VId<any> | VUnion<any, (VString<any> | VId<any>)[]>
        ? VRecord<
            Record<Key["type"], VRequired<Value>["type"]>,
            Key,
            VRequired<Value>
          >
        : VRecord<
            Record<string, VRequired<Value>["type"]>,
            VString,
            VRequired<Value>
          >
    : never
  : never;

// `true` for "a" | "b", but not for `string`, `Id<"table">` or branded strings
type IsLiteral<T> = [T] extends [string]
  ? // eslint-disable-next-line @typescript-eslint/no-empty-object-type
    {} extends Record<T, 1>
    ? false
    : true
  : false;

// #endregion
