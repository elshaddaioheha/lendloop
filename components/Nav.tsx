"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { SignInButton, UserButton } from "@clerk/nextjs";
import { Authenticated, Unauthenticated, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";

const LINKS = [
  { href: "/tools", label: "All tools" },
  { href: "/my/listings", label: "My listings" },
  { href: "/my/requests", label: "My requests" },
  { href: "/my/incoming", label: "Incoming requests" },
];

function SignedInLinks() {
  const me = useQuery(api.users.me);
  const path = usePathname();
  const links = me?.role === "admin" ? [...LINKS, { href: "/admin", label: "Admin" }] : LINKS;
  return (
    <>
      <nav className="links">
        {links.map((l) => (
          <Link key={l.href} href={l.href} className={path === l.href ? "active" : undefined}>
            {l.label}
          </Link>
        ))}
      </nav>
      <UserButton />
    </>
  );
}

export function Nav() {
  return (
    <header className="topbar">
      <Link href="/" className="brand">
        LendLoop
      </Link>
      <Authenticated>
        <SignedInLinks />
      </Authenticated>
      <Unauthenticated>
        <SignInButton mode="modal">
          <button className="primary">Sign in to lend or borrow</button>
        </SignInButton>
      </Unauthenticated>
    </header>
  );
}
