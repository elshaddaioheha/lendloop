import { ConvexError } from "convex/values";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function cleanText(value: string, field: string, max: number, min = 1): string {
  const trimmed = value.trim();
  if (trimmed.length < min) throw new ConvexError(`${field} is required`);
  if (trimmed.length > max) throw new ConvexError(`${field} must be ${max} characters or fewer`);
  return trimmed;
}

export function isIsoDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Today's date in UTC as YYYY-MM-DD. Loans are date-based, so UTC keeps server checks consistent. */
export function todayUtc(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

export function validateRange(startDate: string, endDate: string, today = todayUtc()) {
  if (!isIsoDate(startDate) || !isIsoDate(endDate)) throw new ConvexError("Dates must be YYYY-MM-DD");
  if (startDate < today) throw new ConvexError("Start date can't be in the past");
  if (endDate < startDate) throw new ConvexError("End date must be on or after the start date");
  const days = (Date.parse(endDate) - Date.parse(startDate)) / 86_400_000;
  if (days > 30) throw new ConvexError("Loans are limited to 30 days");
}

export function rangesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return aStart <= bEnd && bStart <= aEnd;
}
