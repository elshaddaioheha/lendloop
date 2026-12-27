"use client";

import Link from "next/link";
import { SignInButton } from "@clerk/nextjs";
import { Authenticated, Unauthenticated, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { CATEGORY_LABELS } from "@/lib/format";

export default function Home() {
  const tools = useQuery(api.tools.listPublic);
  return (
    <>
      <section className="hero">
        <h1>Borrow what you need. Lend what you don&apos;t.</h1>
        <p className="muted">LendLoop is a tool-lending board for neighbors.</p>
        <Unauthenticated>
          <SignInButton mode="modal">
            <button className="primary">Sign in to lend or borrow</button>
          </SignInButton>
        </Unauthenticated>
        <Authenticated>
          <Link href="/tools" className="button primary">
            Browse and borrow
          </Link>
        </Authenticated>
      </section>

      <section>
        <h2>On the board</h2>
        {tools === undefined ? (
          <p className="muted">Loading…</p>
        ) : tools.length === 0 ? (
          <p className="muted">No tools listed yet.</p>
        ) : (
          <ul className="grid">
            {tools.map((t) => (
              <li key={t._id} className="card">
                <strong>{t.name}</strong>
                <span className="muted">{CATEGORY_LABELS[t.category]}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
