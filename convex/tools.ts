import { v, ConvexError } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { category, condition } from "./schema";
import { requireUser } from "./lib/auth";
import { cleanText, todayUtc } from "./lib/validate";

const MAX_LISTINGS_PER_USER = 50;

/** Public board: name and category only. No owner, no description, no availability. */
export const listPublic = query({
  args: {},
  handler: async (ctx) => {
    const tools = await ctx.db.query("tools").order("desc").take(100);
    return tools.map((t) => ({ _id: t._id, name: t.name, category: t.category }));
  },
});

export async function isOnLoan(ctx: QueryCtx, toolId: Id<"tools">, today = todayUtc()) {
  const loans = await ctx.db
    .query("loans")
    .withIndex("by_tool", (q) => q.eq("toolId", toolId))
    .collect();
  return loans.some((l) => l.status === "approved" && l.startDate <= today);
}

/** Signed-in board: every tool with availability and the lender's display name. */
export const list = query({
  args: { category: v.optional(category) },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    const tools = args.category
      ? await ctx.db
          .query("tools")
          .withIndex("by_category", (q) => q.eq("category", args.category!))
          .order("desc")
          .take(200)
      : await ctx.db.query("tools").order("desc").take(200);

    return Promise.all(
      tools.map(async (t) => {
        const owner = await ctx.db.get(t.ownerId);
        return {
          _id: t._id,
          name: t.name,
          category: t.category,
          condition: t.condition,
          description: t.description,
          ownerName: owner?.name ?? "Unknown",
          ownerTrusted: owner?.trustedLender ?? false,
          isMine: t.ownerId === me._id,
          onLoan: await isOnLoan(ctx, t._id),
        };
      }),
    );
  },
});

export const mine = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", me._id))
      .order("desc")
      .collect();
    return Promise.all(tools.map(async (t) => ({ ...t, onLoan: await isOnLoan(ctx, t._id) })));
  },
});

const toolFields = {
  name: v.string(),
  category,
  condition,
  description: v.string(),
};

function cleanFields(args: { name: string; description: string }) {
  return {
    name: cleanText(args.name, "Name", 80),
    description: cleanText(args.description, "Description", 500, 0),
  };
}

export const create = mutation({
  args: toolFields,
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    const count = (
      await ctx.db
        .query("tools")
        .withIndex("by_owner", (q) => q.eq("ownerId", me._id))
        .take(MAX_LISTINGS_PER_USER)
    ).length;
    if (count >= MAX_LISTINGS_PER_USER) throw new ConvexError("You've reached the listing limit");
    return ctx.db.insert("tools", {
      ownerId: me._id,
      category: args.category,
      condition: args.condition,
      ...cleanFields(args),
    });
  },
});

async function ownTool(ctx: MutationCtx, toolId: Id<"tools">, me: Doc<"users">) {
  const tool = await ctx.db.get(toolId);
  // Same error for "missing" and "not yours", so ids can't be probed.
  if (!tool || tool.ownerId !== me._id) throw new ConvexError("Tool not found");
  return tool;
}

export const update = mutation({
  args: { toolId: v.id("tools"), ...toolFields },
  handler: async (ctx, { toolId, ...args }) => {
    const me = await requireUser(ctx);
    await ownTool(ctx, toolId, me);
    await ctx.db.patch(toolId, { category: args.category, condition: args.condition, ...cleanFields(args) });
  },
});

/**
 * Deletes a tool and cancels its open requests and loans. The owner path refuses while a loan is
 * active; the admin (moderation) path uses this directly.
 */
export async function deleteToolAndLoans(ctx: MutationCtx, toolId: Id<"tools">) {
  const loans = await ctx.db
    .query("loans")
    .withIndex("by_tool", (q) => q.eq("toolId", toolId))
    .collect();
  for (const loan of loans) {
    if (loan.status === "pending" || loan.status === "approved") {
      await ctx.db.patch(loan._id, { status: "cancelled", decidedAt: Date.now() });
    }
  }
  await ctx.db.delete(toolId);
}

export const remove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    const me = await requireUser(ctx);
    await ownTool(ctx, toolId, me);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_tool", (q) => q.eq("toolId", toolId))
      .collect();
    if (loans.some((l) => l.status === "approved")) {
      throw new ConvexError("Mark the current loan as returned before deleting this tool");
    }
    await deleteToolAndLoans(ctx, toolId);
  },
});
