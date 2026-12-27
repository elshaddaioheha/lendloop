import { v, ConvexError } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { requireUser } from "./lib/auth";
import { rangesOverlap, todayUtc, validateRange } from "./lib/validate";

export type LoanEvent = "request_created" | "request_approved" | "request_declined" | "request_cancelled" | "loan_returned";

/** Queues the n8n notification after the transaction commits. Never blocks the user's action. */
async function notify(ctx: MutationCtx, loanId: Id<"loans">, event: LoanEvent) {
  await ctx.scheduler.runAfter(0, internal.automation.sendLoanEvent, { loanId, event, attempt: 1 });
}

async function hasApprovedOverlap(ctx: MutationCtx, loan: Pick<Doc<"loans">, "toolId" | "startDate" | "endDate">, ignore?: Id<"loans">) {
  const others = await ctx.db
    .query("loans")
    .withIndex("by_tool", (q) => q.eq("toolId", loan.toolId))
    .collect();
  return others.some(
    (o) => o._id !== ignore && o.status === "approved" && rangesOverlap(o.startDate, o.endDate, loan.startDate, loan.endDate),
  );
}

export const request = mutation({
  args: { toolId: v.id("tools"), startDate: v.string(), endDate: v.string() },
  handler: async (ctx, { toolId, startDate, endDate }) => {
    const me = await requireUser(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool) throw new ConvexError("Tool not found");
    if (tool.ownerId === me._id) throw new ConvexError("You can't borrow your own tool");
    validateRange(startDate, endDate);

    const existing = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", me._id))
      .collect();
    if (existing.some((l) => l.toolId === toolId && l.status === "pending")) {
      throw new ConvexError("You already have a pending request for this tool");
    }
    if (existing.filter((l) => l.status === "pending").length >= 10) {
      throw new ConvexError("You have too many pending requests");
    }
    if (await hasApprovedOverlap(ctx, { toolId, startDate, endDate })) {
      throw new ConvexError("The tool is already lent out for some of those dates");
    }

    const loanId = await ctx.db.insert("loans", {
      toolId,
      ownerId: tool.ownerId,
      borrowerId: me._id,
      startDate,
      endDate,
      status: "pending",
    });
    await notify(ctx, loanId, "request_created");
    return loanId;
  },
});

/** Loads a loan and checks the caller's side of it. Same error for missing and forbidden. */
async function loanFor(ctx: MutationCtx, loanId: Id<"loans">, me: Doc<"users">, side: "owner" | "borrower") {
  const loan = await ctx.db.get(loanId);
  const allowed = loan && (side === "owner" ? loan.ownerId === me._id : loan.borrowerId === me._id);
  if (!loan || !allowed) throw new ConvexError("Request not found");
  return loan;
}

export const decide = mutation({
  args: { loanId: v.id("loans"), decision: v.union(v.literal("approve"), v.literal("decline")) },
  handler: async (ctx, { loanId, decision }) => {
    const me = await requireUser(ctx);
    const loan = await loanFor(ctx, loanId, me, "owner");
    if (loan.status !== "pending") throw new ConvexError("This request has already been answered");

    if (decision === "approve") {
      if (loan.endDate < todayUtc()) throw new ConvexError("These dates have already passed");
      if (await hasApprovedOverlap(ctx, loan, loan._id)) {
        throw new ConvexError("You've already approved another loan for these dates");
      }
    }
    await ctx.db.patch(loanId, { status: decision === "approve" ? "approved" : "declined", decidedAt: Date.now() });
    await notify(ctx, loanId, decision === "approve" ? "request_approved" : "request_declined");
  },
});

export const cancel = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const me = await requireUser(ctx);
    const loan = await loanFor(ctx, loanId, me, "borrower");
    if (loan.status !== "pending") throw new ConvexError("Only pending requests can be cancelled");
    await ctx.db.patch(loanId, { status: "cancelled", decidedAt: Date.now() });
    await notify(ctx, loanId, "request_cancelled");
  },
});

/** The lender confirms the tool came back. */
export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const me = await requireUser(ctx);
    const loan = await loanFor(ctx, loanId, me, "owner");
    if (loan.status !== "approved") throw new ConvexError("Only active loans can be marked returned");
    await ctx.db.patch(loanId, { status: "returned", returnedAt: Date.now() });
    await notify(ctx, loanId, "loan_returned");
  },
});

export async function activityFor(ctx: QueryCtx, loanId: Id<"loans">) {
  const events = await ctx.db
    .query("automationEvents")
    .withIndex("by_loan", (q) => q.eq("loanId", loanId))
    .order("desc")
    .take(5);
  return events.map((e) => ({ kind: e.kind, status: e.status, at: e.at }));
}

export async function describeLoan(ctx: QueryCtx, loan: Doc<"loans">, counterpart: "owner" | "borrower") {
  const tool = await ctx.db.get(loan.toolId);
  const other = await ctx.db.get(counterpart === "owner" ? loan.ownerId : loan.borrowerId);
  return {
    _id: loan._id,
    toolName: tool?.name ?? "Removed tool",
    otherName: other?.name ?? "Unknown",
    startDate: loan.startDate,
    endDate: loan.endDate,
    status: loan.status,
    overdue: loan.status === "approved" && loan.endDate < todayUtc(),
    activity: await activityFor(ctx, loan._id),
  };
}

export const myRequests = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", me._id))
      .order("desc")
      .take(100);
    return Promise.all(loans.map((l) => describeLoan(ctx, l, "owner")));
  },
});

export const incoming = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_owner", (q) => q.eq("ownerId", me._id))
      .order("desc")
      .take(100);
    return Promise.all(loans.map((l) => describeLoan(ctx, l, "borrower")));
  },
});
