"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { CATEGORY_KEYS, CATEGORY_LABELS, CONDITION_LABELS, todayLocal } from "@/lib/format";
import { Badge } from "@/components/Badge";
import { useAction } from "@/components/useAction";

type Category = "power_tools" | "hand_tools" | "garden" | "kitchen" | "camping" | "other";

function RequestForm({ toolId, onDone }: { toolId: Id<"tools">; onDone: () => void }) {
  const request = useMutation(api.loans.request);
  const { pending, error, run } = useAction();
  const [start, setStart] = useState(todayLocal());
  const [end, setEnd] = useState(todayLocal());
  return (
    <form
      className="inline-form"
      onSubmit={async (e) => {
        e.preventDefault();
        const id = await run(() => request({ toolId, startDate: start, endDate: end }));
        if (id) onDone();
      }}
    >
      <label>
        From <input type="date" value={start} min={todayLocal()} onChange={(e) => setStart(e.target.value)} required />
      </label>
      <label>
        To <input type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} required />
      </label>
      <button className="primary" disabled={pending}>
        Send request
      </button>
      {error && <p className="error">{error}</p>}
    </form>
  );
}

export default function ToolsPage() {
  const [category, setCategory] = useState<Category | "">("");
  const tools = useQuery(api.tools.list, category ? { category } : {});
  const [openId, setOpenId] = useState<string | null>(null);
  const [sentId, setSentId] = useState<string | null>(null);

  return (
    <section>
      <div className="row between">
        <h1>All tools</h1>
        <label>
          Category{" "}
          <select value={category} onChange={(e) => setCategory(e.target.value as Category | "")}>
            <option value="">All</option>
            {CATEGORY_KEYS.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>
        </label>
      </div>
      {tools === undefined ? (
        <p className="muted">Loading…</p>
      ) : tools.length === 0 ? (
        <p className="muted">Nothing listed in this category yet.</p>
      ) : (
        <ul className="list">
          {tools.map((t) => (
            <li key={t._id} className="card">
              <div className="row between">
                <div>
                  <strong>{t.name}</strong>{" "}
                  {t.onLoan ? <Badge tone="warn">On loan</Badge> : <Badge tone="good">Available</Badge>}
                  <p className="muted">
                    {CATEGORY_LABELS[t.category]} · {CONDITION_LABELS[t.condition]} · lent by {t.ownerName}
                    {t.ownerTrusted && <> <Badge tone="good">Trusted Lender</Badge></>}
                  </p>
                  {t.description && <p>{t.description}</p>}
                </div>
                {!t.isMine && openId !== t._id && (
                  <button onClick={() => setOpenId(t._id)}>Request to borrow</button>
                )}
                {t.isMine && <span className="muted">Your listing</span>}
              </div>
              {openId === t._id && (
                <RequestForm
                  toolId={t._id}
                  onDone={() => {
                    setOpenId(null);
                    setSentId(t._id);
                  }}
                />
              )}
              {sentId === t._id && <p className="success">Request sent. You can follow it under My requests.</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
