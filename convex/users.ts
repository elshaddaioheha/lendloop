import { v, ConvexError } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";

/** Creates or refreshes the caller's user row from their Clerk identity. Called once after sign-in. */
export const ensure = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError("Not signed in");
    const name = (identity.name ?? identity.givenName ?? "Neighbor").slice(0, 80);
    const email = identity.email;
    if (!email) throw new ConvexError("Your account needs an email address");

    const existing = await ctx.db
      .query("users")
      .withIndex("by_token", (q) => q.eq("tokenIdentifier", identity.tokenIdentifier))
      .unique();
    if (existing) {
      if (existing.name !== name || existing.email !== email) {
        await ctx.db.patch(existing._id, { name, email });
      }
      return existing._id;
    }
    return await ctx.db.insert("users", {
      tokenIdentifier: identity.tokenIdentifier,
      name,
      email,
      role: "user",
      trustedLender: false,
    });
  },
});

/** What the UI needs about the current user. Never returns the email or token. */
export const me = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const user = await ctx.db
      .query("users")
      .withIndex("by_token", (q) => q.eq("tokenIdentifier", identity.tokenIdentifier))
      .unique();
    if (!user) return null;
    return { _id: user._id, name: user.name, role: user.role, trustedLender: user.trustedLender };
  },
});

/**
 * Grants or removes the admin role. Internal: callable only from the Convex dashboard or CLI
 * (`npx convex run users:setRole '{"email":"you@example.com","role":"admin"}'`), never from a browser.
 */
export const setRole = internalMutation({
  args: { email: v.string(), role: v.union(v.literal("user"), v.literal("admin")) },
  handler: async (ctx, { email, role }) => {
    const user = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", email))
      .unique();
    if (!user) throw new ConvexError("No user with that email has signed in yet");
    await ctx.db.patch(user._id, { role });
    return user._id;
  },
});
