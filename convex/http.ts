import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, verify } from "./lib/signing";

const MAX_BODY_BYTES = 10_000;
const KINDS = new Set(["request_notification", "overdue_reminder"]);
const STATUSES = new Set(["sent", "failed"]);

const json = (status: number, data: unknown) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });

/** Reads the raw body and checks the HMAC signature n8n sends. Returns null when the request isn't trusted. */
async function verifiedBody(req: Request): Promise<string | null> {
  const body = await req.text();
  if (body.length > MAX_BODY_BYTES) return null;
  const ok = await verify(
    process.env.N8N_TO_CONVEX_SECRET ?? "",
    req.headers.get(TIMESTAMP_HEADER),
    req.headers.get(SIGNATURE_HEADER),
    body,
  );
  return ok ? body : null;
}

const http = httpRouter();

// n8n's daily overdue workflow asks for the loans that still need a reminder today.
http.route({
  path: "/n8n/overdue-loans",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    if ((await verifiedBody(req)) === null) return json(401, { error: "invalid signature" });
    return json(200, await ctx.runQuery(internal.automation.overdueLoans, {}));
  }),
});

// n8n writes back what it did. Retries with the same idempotencyKey are no-ops.
http.route({
  path: "/n8n/automation-events",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    const body = await verifiedBody(req);
    if (body === null) return json(401, { error: "invalid signature" });

    let input: Record<string, unknown>;
    try {
      input = JSON.parse(body);
    } catch {
      return json(400, { error: "invalid JSON" });
    }
    const { loanId, kind, status, idempotencyKey, detail } = input;
    if (
      typeof loanId !== "string" ||
      typeof idempotencyKey !== "string" ||
      typeof kind !== "string" || !KINDS.has(kind) ||
      typeof status !== "string" || !STATUSES.has(status) ||
      (detail !== undefined && typeof detail !== "string")
    ) {
      return json(400, { error: "invalid fields" });
    }
    try {
      const result = await ctx.runMutation(internal.automation.recordEvent, {
        loanId,
        kind: kind as "request_notification" | "overdue_reminder",
        status: status as "sent" | "failed",
        idempotencyKey,
        detail: detail as string | undefined,
      });
      return json(200, { ok: true, ...result });
    } catch {
      return json(422, { error: "could not record event" });
    }
  }),
});

export default http;
