import { ConvexError } from "convex/values";

export const CATEGORY_LABELS: Record<string, string> = {
  power_tools: "Power tools",
  hand_tools: "Hand tools",
  garden: "Garden",
  kitchen: "Kitchen",
  camping: "Camping",
  other: "Other",
};
export const CONDITION_LABELS: Record<string, string> = { new: "New", good: "Good", fair: "Fair", worn: "Worn" };
export const CATEGORY_KEYS = Object.keys(CATEGORY_LABELS) as (keyof typeof CATEGORY_LABELS)[];
export const CONDITION_KEYS = Object.keys(CONDITION_LABELS);

export const STATUS_LABELS: Record<string, string> = {
  pending: "Waiting for the lender",
  approved: "On loan",
  declined: "Declined",
  cancelled: "Cancelled",
  returned: "Returned",
};

const EVENT_LABELS: Record<string, string> = {
  request_notification: "Notification sent",
  overdue_reminder: "Overdue reminder sent",
  webhook_delivery_failed: "Notification failed",
};

export function errorMessage(err: unknown): string {
  if (err instanceof ConvexError) return typeof err.data === "string" ? err.data : "Something went wrong";
  return "Something went wrong. Please try again.";
}

export function timeAgo(ms: number, now = Date.now()): string {
  const mins = Math.round((now - ms) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

export function describeEvent(e: { kind: string; status: string; at: number }): string {
  const label = e.status === "failed" && e.kind !== "webhook_delivery_failed" ? `${EVENT_LABELS[e.kind]} (failed)` : EVENT_LABELS[e.kind];
  return `${label ?? e.kind} ${timeAgo(e.at)}`;
}

export function todayLocal(): string {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}
