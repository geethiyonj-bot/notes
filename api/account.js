
import { json } from "../lib/supabase.js";
import { requireUser } from "../lib/require-user.js";

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return json(res, 405, { error: "Method not allowed." });
  }

  try {
    const auth = await requireUser(req, res);
    if (!auth) return;

    const { db, user } = auth;

    // Check the student's current membership.
    const { data: membership, error: membershipError } = await db
      .from("memberships")
      .select("expires_at")
      .eq("user_id", user.id)
      .maybeSingle();

    if (membershipError) {
      console.error("Membership lookup error:", membershipError);
      return json(res, 500, {
        error: "Could not load membership information."
      });
    }

    const now = Date.now();
    const expiresAt = membership?.expires_at || null;

    const isPremium = Boolean(
      expiresAt && new Date(expiresAt).getTime() > now
    );

    // Read the rolling 24-hour search counter.
    const { data: usage, error: usageError } = await db
      .from("search_usage_windows")
      .select("window_started_at, searches")
      .eq("user_id", user.id)
      .maybeSingle();

    if (usageError) {
      console.error("Search usage lookup error:", usageError);
      return json(res, 500, {
        error: "Could not load search usage information."
      });
    }

    let used = 0;
    let remaining = 10;
    let resetAt = null;

    if (usage?.window_started_at) {
      const startedAt = new Date(usage.window_started_at).getTime();
      const resetTime = startedAt + 24 * 60 * 60 * 1000;

      if (now < resetTime) {
        used = Number(usage.searches || 0);
        remaining = Math.max(0, 10 - used);
        resetAt = new Date(resetTime).toISOString();
      }
    }

    return json(res, 200, {
      email: user.email,
      isPremium,
      expiresAt: isPremium ? expiresAt : null,
      freeLimit: 10,
      used: isPremium ? null : used,
      remaining: isPremium ? null : remaining,
      resetAt: isPremium ? null : resetAt
    });
  } catch (error) {
    console.error("Account API error:", error);
    return json(res, 500, {
      error: "Could not load account details."
    });
  }
}
