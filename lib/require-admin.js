
import { json } from "./supabase.js";
import { requireUser } from "./require-user.js";

export async function requireAdmin(req, res) {
  // First verify the user's Supabase login.
  const auth = await requireUser(req, res);

  if (!auth) return null;

  // Then check the user's administrator role in the database.
  const { data, error } = await auth.db
    .from("admin_users")
    .select("user_id, role")
    .eq("user_id", auth.user.id)
    .maybeSingle();

  if (error) {
    console.error("Admin authorization error:", error);

    json(res, 500, {
      error: "Could not verify administrator access."
    });

    return null;
  }

  if (!data || data.role !== "admin") {
    json(res, 403, {
      error: "Administrator access required."
    });

    return null;
  }

  return auth;
}
