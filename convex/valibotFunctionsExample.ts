import { vbCustomQuery } from "convex-helpers/server/valibot";
import { NoOp } from "convex-helpers/server/customFunctions";
import * as vb from "valibot";
import { query } from "./_generated/server";

const valibotQuery = vbCustomQuery(query, NoOp);

export const withArgs = valibotQuery({
  args: {
    email: vb.pipe(vb.string(), vb.trim(), vb.toLowerCase(), vb.email()),
    date: vb.pipe(
      vb.string(),
      vb.isoTimestamp(),
      vb.transform((isoString) => new Date(isoString)),
    ),
    days: vb.optional(vb.pipe(vb.number(), vb.integer()), 1),
  },
  returns: {
    email: vb.string(),
    later: vb.pipe(
      vb.date(),
      vb.transform((date) => date.toISOString()),
      vb.string(),
    ),
  },
  handler: async (_ctx, args) => {
    return {
      email: args.email,
      later: new Date(args.date.getTime() + args.days * 24 * 60 * 60 * 1000),
    };
  },
});
