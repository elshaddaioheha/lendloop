"use client";

import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { LoanCard } from "@/components/LoanCard";
import { useAction } from "@/components/useAction";

export default function Incoming() {
  const loans = useQuery(api.loans.incoming);
  const decide = useMutation(api.loans.decide);
  const markReturned = useMutation(api.loans.markReturned);
  const { pending, error, run } = useAction();
  return (
    <section>
      <h1>Incoming requests</h1>
      {error && <p className="error">{error}</p>}
      {loans === undefined ? (
        <p className="muted">Loading…</p>
      ) : loans.length === 0 ? (
        <p className="muted">No one has asked to borrow your tools yet.</p>
      ) : (
        <ul className="list">
          {loans.map((l) => (
            <LoanCard
              key={l._id}
              loan={l}
              otherLabel="borrower:"
              actions={
                l.status === "pending" ? (
                  <>
                    <button className="primary" disabled={pending} onClick={() => run(() => decide({ loanId: l._id, decision: "approve" }))}>
                      Approve
                    </button>
                    <button disabled={pending} onClick={() => run(() => decide({ loanId: l._id, decision: "decline" }))}>
                      Decline
                    </button>
                  </>
                ) : l.status === "approved" ? (
                  <button disabled={pending} onClick={() => run(() => markReturned({ loanId: l._id }))}>
                    Mark returned
                  </button>
                ) : null
              }
            />
          ))}
        </ul>
      )}
    </section>
  );
}
