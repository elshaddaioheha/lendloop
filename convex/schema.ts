import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const CATEGORIES = ["power_tools", "hand_tools", "garden", "kitchen", "camping", "other"] as const;
export const CONDITIONS = ["new", "good", "fair", "worn"] as const;
export const LOAN_STATUSES = ["pending", "approved", "declined", "cancelled", "returned"] as const;

export const category = v.union(...CATEGORIES.map((c) => v.literal(c)));
export const condition = v.union(...CONDITIONS.map((c) => v.literal(c)));
export const loanStatus = v.union(...LOAN_STATUSES.map((s) => v.literal(s)));

export default defineSchema({
  // Only what the app needs: a display name for the UI and an email for notifications.
  users: defineTable({
    tokenIdentifier: v.string(),
    name: v.string(),
    email: v.string(),
    role: v.union(v.literal("user"), v.literal("admin")),
    trustedLender: v.boolean(),
  })
    .index("by_token", ["tokenIdentifier"])
    .index("by_email", ["email"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category,
    condition,
    description: v.string(),
  })
    .index("by_owner", ["ownerId"])
    .index("by_category", ["category"]),

  loans: defineTable({
    toolId: v.id("tools"),
    ownerId: v.id("users"),
    borrowerId: v.id("users"),
    startDate: v.string(), // YYYY-MM-DD
    endDate: v.string(), // YYYY-MM-DD, inclusive
    status: loanStatus,
    decidedAt: v.optional(v.number()),
    returnedAt: v.optional(v.number()),
  })
    .index("by_tool", ["toolId"])
    .index("by_owner", ["ownerId"])
    .index("by_borrower", ["borrowerId"])
    .index("by_status_end", ["status", "endDate"]),

  // One row per automation side effect. The unique idempotency key makes
  // n8n retries safe: the same reminder or notification is recorded once.
  automationEvents: defineTable({
    loanId: v.id("loans"),
    kind: v.union(
      v.literal("request_notification"),
      v.literal("overdue_reminder"),
      v.literal("webhook_delivery_failed"),
    ),
    status: v.union(v.literal("sent"), v.literal("failed")),
    idempotencyKey: v.string(),
    detail: v.optional(v.string()),
    at: v.number(),
  })
    .index("by_key", ["idempotencyKey"])
    .index("by_loan", ["loanId"]),
});
