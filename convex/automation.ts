import { v, ConvexError } from "convex/values";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { internal } from "./_generated/api";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, sign } from "./lib/signing";
import { todayUtc } from "./lib/validate";

const MAX_ATTEMPTS = 5;
const loanEvent = v.union(
  v.literal("request_created"),
  v.literal("request_approved"),
  v.literal("request_declined"),
  v.literal("request_cancelled"),
  v.literal("loan_returned"),
);

/**
 * Builds the smallest payload the notification workflow needs: who to tell, and what about.
 * The lender hears about new or cancelled requests; the borrower hears about decisions and returns.
 */
export const loanEventPayload = internalQuery({
  args: { loanId: v.id("loans"), event: loanEvent },
  handler: async (ctx, { loanId, event }) => {
    const loan = await ctx.db.get(loanId);
    if (!loan) return null;
    const tool = await ctx.db.get(loan.toolId);
    const toOwner = event === "request_created" || event === "request_cancelled";
    const recipient = await ctx.db.get(toOwner ? loan.ownerId : loan.borrowerId);
    if (!recipient) return null;
    return {
      eventId: `${event}:${loanId}`,
      event,
      loanId,
      toolName: tool?.name ?? "a tool",
      startDate: loan.startDate,
      endDate: loan.endDate,
      recipient: { name: recipient.name, email: recipient.email },
    };
  },
});

/** Delivers a loan event to the n8n webhook, signed, with backoff retries. */
export const sendLoanEvent = internalAction({
  args: { loanId: v.id("loans"), event: loanEvent, attempt: v.number() },
  handler: async (ctx, { loanId, event, attempt }) => {
    const url = process.env.N8N_REQUEST_WEBHOOK_URL;
    const secret = process.env.CONVEX_TO_N8N_SECRET;
    if (!url || !secret) {
      console.warn("n8n webhook not configured; skipping", { event, loanId });
      return;
    }
    const payload = await ctx.runQuery(internal.automation.loanEventPayload, { loanId, event });
    if (!payload) return;

    const body = JSON.stringify(payload);
    const timestamp = String(Date.now());
    let failure: string | null = null;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          [TIMESTAMP_HEADER]: timestamp,
          [SIGNATURE_HEADER]: await sign(secret, timestamp, body),
        },
        body,
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) failure = `HTTP ${res.status}`;
    } catch (err) {
      failure = err instanceof Error ? err.message : String(err);
    }
    if (!failure) return;

    if (attempt < MAX_ATTEMPTS) {
      const delayMs = 30_000 * 2 ** (attempt - 1); // 30s, 1m, 2m, 4m
      console.warn(`n8n delivery failed (${failure}); retry ${attempt + 1} in ${delayMs}ms`, { event, loanId });
      await ctx.scheduler.runAfter(delayMs, internal.automation.sendLoanEvent, { loanId, event, attempt: attempt + 1 });
      return;
    }
    // Out of retries: make the failure visible on the loan instead of dropping it.
    console.error(`n8n delivery failed after ${MAX_ATTEMPTS} attempts: ${failure}`, { event, loanId });
    await ctx.runMutation(internal.automation.recordEvent, {
      loanId,
      kind: "webhook_delivery_failed",
      status: "failed",
      idempotencyKey: `delivery_failed:${payload.eventId}`,
      detail: failure.slice(0, 200),
    });
  },
});

/**
 * Records one automation outcome. Idempotent on `idempotencyKey`: a retried write-back returns
 * `duplicate: true` and changes nothing.
 */
export const recordEvent = internalMutation({
  args: {
    loanId: v.string(),
    kind: v.union(v.literal("request_notification"), v.literal("overdue_reminder"), v.literal("webhook_delivery_failed")),
    status: v.union(v.literal("sent"), v.literal("failed")),
    idempotencyKey: v.string(),
    detail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const loanId = ctx.db.normalizeId("loans", args.loanId);
    if (!loanId || !(await ctx.db.get(loanId))) throw new ConvexError("Unknown loan");
    if (args.idempotencyKey.length > 200) throw new ConvexError("Key too long");

    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_key", (q) => q.eq("idempotencyKey", args.idempotencyKey))
      .first();
    if (existing) return { duplicate: true };

    await ctx.db.insert("automationEvents", {
      loanId,
      kind: args.kind,
      status: args.status,
      idempotencyKey: args.idempotencyKey,
      detail: args.detail?.slice(0, 200),
      at: Date.now(),
    });
    return { duplicate: false };
  },
});

export function reminderKey(loanId: string, day: string) {
  return `overdue_reminder:${loanId}:${day}`;
}

/** Approved loans past their end date that haven't had today's reminder recorded yet. */
export const overdueLoans = internalQuery({
  args: {},
  handler: async (ctx) => {
    const today = todayUtc();
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_status_end", (q) => q.eq("status", "approved").lt("endDate", today))
      .take(500);

    const out = [];
    for (const loan of loans) {
      const key = reminderKey(loan._id, today);
      const already = await ctx.db
        .query("automationEvents")
        .withIndex("by_key", (q) => q.eq("idempotencyKey", key))
        .first();
      if (already?.status === "sent") continue;
      const [tool, borrower] = await Promise.all([ctx.db.get(loan.toolId), ctx.db.get(loan.borrowerId)]);
      if (!borrower) continue;
      out.push({
        loanId: loan._id,
        idempotencyKey: key,
        toolName: tool?.name ?? "a tool",
        endDate: loan.endDate,
        daysOverdue: Math.round((Date.parse(today) - Date.parse(loan.endDate)) / 86_400_000),
        borrower: { name: borrower.name, email: borrower.email },
      });
    }
    return { asOf: today, loans: out };
  },
});
