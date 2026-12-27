"use client";

import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { STATUS_LABELS } from "@/lib/format";
import { Activity } from "@/components/Activity";
import { Badge } from "@/components/Badge";
import { useAction } from "@/components/useAction";

function AdminPanel() {
  const loans = useQuery(api.admin.allLoans);
  const lenders = useQuery(api.admin.lenders);
  const tools = useQuery(api.tools.list, {});
  const removeTool = useMutation(api.admin.removeTool);
  const setTrusted = useMutation(api.admin.setTrustedLender);
  const { pending, error, run } = useAction();

  return (
    <>
      {error && <p className="error">{error}</p>}
      <h2>Lenders</h2>
      <ul className="list">
        {lenders?.map((u) => (
          <li key={u._id} className="card row between">
            <span>
              {u.name} · {u.listings} listing{u.listings === 1 ? "" : "s"} {u.trustedLender && <Badge tone="good">Trusted Lender</Badge>}
            </span>
            <button disabled={pending} onClick={() => run(() => setTrusted({ userId: u._id, trusted: !u.trustedLender }))}>
              {u.trustedLender ? "Remove Trusted Lender" : "Mark as Trusted Lender"}
            </button>
          </li>
        ))}
      </ul>

      <h2>Listings</h2>
      <ul className="list">
        {tools?.map((t) => (
          <li key={t._id} className="card row between">
            <span>
              {t.name} · lent by {t.ownerName}
            </span>
            <button
              className="danger"
              disabled={pending}
              onClick={() => {
                if (confirm(`Remove "${t.name}" from the board? Its open requests and loans will be cancelled.`)) {
                  void run(() => removeTool({ toolId: t._id }));
                }
              }}
            >
              Remove
            </button>
          </li>
        ))}
      </ul>

      <h2>All loans</h2>
      {loans && loans.length === 0 && <p className="muted">No loans yet.</p>}
      <table>
        <thead>
          <tr>
            <th>Tool</th>
            <th>Lender</th>
            <th>Borrower</th>
            <th>Dates</th>
            <th>Status</th>
            <th>Automation</th>
          </tr>
        </thead>
        <tbody>
          {loans?.map((l) => (
            <tr key={l._id}>
              <td>{l.toolName}</td>
              <td>{l.ownerName}</td>
              <td>{l.borrowerName}</td>
              <td>
                {l.startDate} to {l.endDate}
              </td>
              <td>
                {STATUS_LABELS[l.status]} {l.overdue && <Badge tone="bad">Overdue</Badge>}
              </td>
              <td>
                <Activity events={l.activity} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

export default function AdminPage() {
  const me = useQuery(api.users.me);
  return (
    <section>
      <h1>Admin</h1>
      {me === undefined ? (
        <p className="muted">Loading…</p>
      ) : me?.role !== "admin" ? (
        <p className="muted">This page is for admins.</p>
      ) : (
        <AdminPanel />
      )}
    </section>
  );
}
