import { convexTest } from "convex-test";
import { describe, expect, test, beforeEach, afterEach, vi } from "vitest";
import schema from "./schema";
import { api, internal } from "./_generated/api";
import { modules } from "./test.setup";
import { sign, verify, SIGNATURE_HEADER, TIMESTAMP_HEADER } from "./lib/signing";

const SECRET = "test-n8n-to-convex-secret";

function future(days: number) {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

async function setup() {
  const t = convexTest(schema, modules);
  const ada = t.withIdentity({ subject: "ada", name: "Ada", email: "ada@example.com" });
  const ben = t.withIdentity({ subject: "ben", name: "Ben", email: "ben@example.com" });
  const cy = t.withIdentity({ subject: "cy", name: "Cy", email: "cy@example.com" });
  for (const u of [ada, ben, cy]) await u.mutation(api.users.ensure, {});
  const drillId = await ada.mutation(api.tools.create, {
    name: "Cordless drill",
    category: "power_tools",
    condition: "good",
    description: "18V, two batteries",
  });
  return { t, ada, ben, cy, drillId };
}

async function signedPost(t: ReturnType<typeof convexTest>, path: string, payload: unknown, secret = SECRET, ts = String(Date.now())) {
  const body = JSON.stringify(payload);
  return t.fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json", [TIMESTAMP_HEADER]: ts, [SIGNATURE_HEADER]: await sign(secret, ts, body) },
    body,
  });
}

beforeEach(() => vi.stubEnv("N8N_TO_CONVEX_SECRET", SECRET));
afterEach(() => vi.unstubAllEnvs());

describe("listings", () => {
  test("public board shows only name and category", async () => {
    const { t } = await setup();
    const tools = await t.query(api.tools.listPublic, {});
    expect(tools).toHaveLength(1);
    expect(Object.keys(tools[0]).sort()).toEqual(["_id", "category", "name"]);
  });

  test("signed-out users can't use the full board", async () => {
    const { t } = await setup();
    await expect(t.query(api.tools.list, {})).rejects.toThrow(/Not signed in/);
  });

  test("users can't edit or delete someone else's tool", async () => {
    const { ben, drillId } = await setup();
    await expect(
      ben.mutation(api.tools.update, { toolId: drillId, name: "Mine now", category: "garden", condition: "worn", description: "" }),
    ).rejects.toThrow(/Tool not found/);
    await expect(ben.mutation(api.tools.remove, { toolId: drillId })).rejects.toThrow(/Tool not found/);
  });

  test("input is validated server-side", async () => {
    const { ada } = await setup();
    await expect(
      ada.mutation(api.tools.create, { name: "  ", category: "garden", condition: "good", description: "" }),
    ).rejects.toThrow(/Name is required/);
  });
});

describe("loans", () => {
  test("can't borrow your own tool", async () => {
    const { ada, drillId } = await setup();
    await expect(ada.mutation(api.loans.request, { toolId: drillId, startDate: future(1), endDate: future(3) })).rejects.toThrow(
      /own tool/,
    );
  });

  test("only the owner can approve, and overlapping approvals are refused", async () => {
    const { ada, ben, cy, drillId } = await setup();
    const benLoan = await ben.mutation(api.loans.request, { toolId: drillId, startDate: future(1), endDate: future(3) });
    const cyLoan = await cy.mutation(api.loans.request, { toolId: drillId, startDate: future(2), endDate: future(4) });

    await expect(cy.mutation(api.loans.decide, { loanId: benLoan, decision: "approve" })).rejects.toThrow(/Request not found/);
    await ada.mutation(api.loans.decide, { loanId: benLoan, decision: "approve" });
    await expect(ada.mutation(api.loans.decide, { loanId: cyLoan, decision: "approve" })).rejects.toThrow(/another loan/);

    const incoming = await ada.query(api.loans.incoming, {});
    expect(incoming.find((l) => l._id === benLoan)?.status).toBe("approved");
  });

  test("only the borrower can cancel, only the owner can mark returned", async () => {
    const { ada, ben, cy, drillId } = await setup();
    const loanId = await ben.mutation(api.loans.request, { toolId: drillId, startDate: future(1), endDate: future(2) });
    await expect(cy.mutation(api.loans.cancel, { loanId })).rejects.toThrow(/Request not found/);
    await ada.mutation(api.loans.decide, { loanId, decision: "approve" });
    await expect(ben.mutation(api.loans.markReturned, { loanId })).rejects.toThrow(/Request not found/);
    await ada.mutation(api.loans.markReturned, { loanId });
    expect((await ben.query(api.loans.myRequests, {}))[0].status).toBe("returned");
  });

  test("past dates are refused", async () => {
    const { ben, drillId } = await setup();
    await expect(ben.mutation(api.loans.request, { toolId: drillId, startDate: future(-2), endDate: future(1) })).rejects.toThrow(
      /past/,
    );
  });
});

describe("admin", () => {
  test("admin functions reject regular users", async () => {
    const { ben, drillId } = await setup();
    await expect(ben.query(api.admin.allLoans, {})).rejects.toThrow(/Admins only/);
    await expect(ben.mutation(api.admin.removeTool, { toolId: drillId })).rejects.toThrow(/Admins only/);
  });

  test("an admin can remove any listing and mark a trusted lender", async () => {
    const { t, cy, drillId } = await setup();
    await t.mutation(internal.users.setRole, { email: "cy@example.com", role: "admin" });
    const [lender] = await cy.query(api.admin.lenders, {});
    expect(lender).not.toHaveProperty("email");
    await cy.mutation(api.admin.setTrustedLender, { userId: lender._id, trusted: true });
    await cy.mutation(api.admin.removeTool, { toolId: drillId });
    expect(await t.query(api.tools.listPublic, {})).toHaveLength(0);
  });
});

describe("n8n endpoints", () => {
  async function overdueLoan() {
    const s = await setup();
    const loanId = await s.ben.mutation(api.loans.request, { toolId: s.drillId, startDate: future(1), endDate: future(2) });
    await s.ada.mutation(api.loans.decide, { loanId, decision: "approve" });
    // Move the loan into the past directly, as if time had passed.
    await s.t.run(async (ctx) => ctx.db.patch(loanId, { startDate: future(-5), endDate: future(-2) }));
    return { ...s, loanId };
  }

  test("unsigned or wrongly signed requests are rejected", async () => {
    const { t } = await overdueLoan();
    expect((await t.fetch("/n8n/overdue-loans", { method: "POST", body: "{}" })).status).toBe(401);
    expect((await signedPost(t, "/n8n/overdue-loans", {}, "wrong-secret")).status).toBe(401);
    const stale = String(Date.now() - 10 * 60 * 1000);
    expect((await signedPost(t, "/n8n/overdue-loans", {}, SECRET, stale)).status).toBe(401);
  });

  test("overdue loans come back with only the fields the reminder needs", async () => {
    const { t, loanId } = await overdueLoan();
    const res = await signedPost(t, "/n8n/overdue-loans", {});
    expect(res.status).toBe(200);
    const { loans } = await res.json();
    expect(loans).toHaveLength(1);
    expect(loans[0]).toMatchObject({ loanId, toolName: "Cordless drill", borrower: { name: "Ben", email: "ben@example.com" } });
    expect(loans[0].daysOverdue).toBe(2);
  });

  test("write-backs are idempotent and stop a second reminder the same day", async () => {
    const { t, ben, loanId } = await overdueLoan();
    const [{ idempotencyKey }] = (await (await signedPost(t, "/n8n/overdue-loans", {})).json()).loans;
    const event = { loanId, kind: "overdue_reminder", status: "sent", idempotencyKey };

    const first = await (await signedPost(t, "/n8n/automation-events", event)).json();
    const retry = await (await signedPost(t, "/n8n/automation-events", event)).json();
    expect(first.duplicate).toBe(false);
    expect(retry.duplicate).toBe(true);

    const [mine] = await ben.query(api.loans.myRequests, {});
    expect(mine.activity).toHaveLength(1);
    expect((await (await signedPost(t, "/n8n/overdue-loans", {})).json()).loans).toHaveLength(0);
  });

  test("bad write-back fields are refused", async () => {
    const { t, loanId } = await overdueLoan();
    expect((await signedPost(t, "/n8n/automation-events", { loanId, kind: "delete_everything", status: "sent", idempotencyKey: "x" })).status).toBe(400);
    expect((await signedPost(t, "/n8n/automation-events", { loanId: "nope", kind: "overdue_reminder", status: "sent", idempotencyKey: "y" })).status).toBe(422);
  });
});

describe("signing", () => {
  test("verify accepts a fresh signature and rejects tampering", async () => {
    const ts = String(Date.now());
    const sig = await sign("s3cret", ts, '{"a":1}');
    expect(await verify("s3cret", ts, sig, '{"a":1}')).toBe(true);
    expect(await verify("s3cret", ts, sig, '{"a":2}')).toBe(false);
    expect(await verify("", ts, sig, '{"a":1}')).toBe(false);
  });
});
