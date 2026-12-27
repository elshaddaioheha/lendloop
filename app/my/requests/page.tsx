"use client";

import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { LoanCard } from "@/components/LoanCard";
import { useAction } from "@/components/useAction";

export default function MyRequests() {
  const loans = useQuery(api.loans.myRequests);
  const cancel = useMutation(api.loans.cancel);
  const { pending, error, run } = useAction();
  return (
    <section>
      <h1>My requests</h1>
      {error && <p className="error">{error}</p>}
      {loans === undefined ? (
        <p className="muted">Loading…</p>
      ) : loans.length === 0 ? (
        <p className="muted">You haven&apos;t asked to borrow anything yet.</p>
      ) : (
        <ul className="list">
          {loans.map((l) => (
            <LoanCard
              key={l._id}
              loan={l}
              otherLabel="from"
              actions={
                l.status === "pending" && (
                  <button disabled={pending} onClick={() => run(() => cancel({ loanId: l._id }))}>
                    Cancel request
                  </button>
                )
              }
            />
          ))}
        </ul>
      )}
    </section>
  );
}
