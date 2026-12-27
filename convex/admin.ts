import { v, ConvexError } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { requireAdmin } from "./lib/auth";
import { deleteToolAndLoans } from "./tools";
import { activityFor } from "./loans";
import { todayUtc } from "./lib/validate";

export const allLoans = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const loans = await ctx.db.query("loans").order("desc").take(200);
    return Promise.all(
      loans.map(async (l) => {
        const [tool, owner, borrower] = await Promise.all([ctx.db.get(l.toolId), ctx.db.get(l.ownerId), ctx.db.get(l.borrowerId)]);
        return {
          _id: l._id,
          toolName: tool?.name ?? "Removed tool",
          ownerName: owner?.name ?? "Unknown",
          borrowerName: borrower?.name ?? "Unknown",
          startDate: l.startDate,
          endDate: l.endDate,
          status: l.status,
          overdue: l.status === "approved" && l.endDate < todayUtc(),
          activity: await activityFor(ctx, l._id),
        };
      }),
    );
  },
});

/** Lenders with at least one listing. Emails are not exposed, even to admins. */
export const lenders = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const tools = await ctx.db.query("tools").take(1000);
    const counts = new Map<Id<"users">, number>();
    for (const t of tools) counts.set(t.ownerId, (counts.get(t.ownerId) ?? 0) + 1);
    const rows = await Promise.all(
      [...counts.entries()].map(async ([id, listings]) => {
        const user = await ctx.db.get(id);
        return user ? { _id: user._id, name: user.name, trustedLender: user.trustedLender, listings } : null;
      }),
    );
    return rows.filter((r) => r !== null);
  },
});

export const removeTool = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    await requireAdmin(ctx);
    if (!(await ctx.db.get(toolId))) throw new ConvexError("Tool not found");
    await deleteToolAndLoans(ctx, toolId);
  },
});

export const setTrustedLender = mutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  handler: async (ctx, { userId, trusted }) => {
    await requireAdmin(ctx);
    if (!(await ctx.db.get(userId))) throw new ConvexError("User not found");
    await ctx.db.patch(userId, { trustedLender: trusted });
  },
});
