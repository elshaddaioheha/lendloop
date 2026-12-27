"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { CATEGORY_KEYS, CATEGORY_LABELS, CONDITION_KEYS, CONDITION_LABELS } from "@/lib/format";
import { Badge } from "@/components/Badge";
import { useAction } from "@/components/useAction";

type Fields = Pick<Doc<"tools">, "name" | "category" | "condition" | "description">;
const EMPTY: Fields = { name: "", category: "power_tools", condition: "good", description: "" };

function ToolForm({ initial, submitLabel, onSubmit, onCancel }: {
  initial: Fields;
  submitLabel: string;
  onSubmit: (f: Fields) => Promise<unknown>;
  onCancel?: () => void;
}) {
  const [f, setF] = useState(initial);
  const { pending, error, run } = useAction();
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault();
        const ok = await run(async () => {
          await onSubmit(f);
          return true;
        });
        if (ok && !onCancel) setF(EMPTY);
      }}
    >
      <label>
        Name
        <input value={f.name} maxLength={80} onChange={(e) => setF({ ...f, name: e.target.value })} required />
      </label>
      <div className="row">
        <label>
          Category
          <select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value as Fields["category"] })}>
            {CATEGORY_KEYS.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Condition
          <select value={f.condition} onChange={(e) => setF({ ...f, condition: e.target.value as Fields["condition"] })}>
            {CONDITION_KEYS.map((c) => (
              <option key={c} value={c}>
                {CONDITION_LABELS[c]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label>
        Short description
        <textarea value={f.description} maxLength={500} rows={2} onChange={(e) => setF({ ...f, description: e.target.value })} />
      </label>
      <div className="row">
        <button className="primary" disabled={pending}>
          {submitLabel}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
      {error && <p className="error">{error}</p>}
    </form>
  );
}

export default function MyListings() {
  const tools = useQuery(api.tools.mine);
  const create = useMutation(api.tools.create);
  const update = useMutation(api.tools.update);
  const remove = useMutation(api.tools.remove);
  const [editing, setEditing] = useState<string | null>(null);
  const del = useAction();

  return (
    <section>
      <h1>My listings</h1>
      <div className="card">
        <h2>List a tool</h2>
        <ToolForm initial={EMPTY} submitLabel="Add listing" onSubmit={(f) => create(f)} />
      </div>
      {del.error && <p className="error">{del.error}</p>}
      {tools === undefined ? (
        <p className="muted">Loading…</p>
      ) : tools.length === 0 ? (
        <p className="muted">You haven&apos;t listed anything yet.</p>
      ) : (
        <ul className="list">
          {tools.map((t) => (
            <li key={t._id} className="card">
              {editing === t._id ? (
                <ToolForm
                  initial={t}
                  submitLabel="Save"
                  onSubmit={async (f) => {
                    await update({ toolId: t._id, ...f });
                    setEditing(null);
                  }}
                  onCancel={() => setEditing(null)}
                />
              ) : (
                <div className="row between">
                  <div>
                    <strong>{t.name}</strong> {t.onLoan ? <Badge tone="warn">On loan</Badge> : <Badge tone="good">Available</Badge>}
                    <p className="muted">
                      {CATEGORY_LABELS[t.category]} · {CONDITION_LABELS[t.condition]}
                    </p>
                    {t.description && <p>{t.description}</p>}
                  </div>
                  <div className="row">
                    <button onClick={() => setEditing(t._id)}>Edit</button>
                    <button
                      className="danger"
                      disabled={del.pending}
                      onClick={() => {
                        if (confirm(`Delete "${t.name}"? Open requests for it will be cancelled.`)) {
                          void del.run(() => remove({ toolId: t._id }));
                        }
                      }}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
