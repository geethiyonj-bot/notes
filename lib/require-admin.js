
import { json, supabaseAdmin } from "./supabase.js";
import { requireUser } from "./require-user.js";

export async function requireAdmin(req, res) {
  const auth = await requireUser(req, res);

  if (!auth) {
    return null;
  }

  const adminDb = supabaseAdmin();

  const { data, error } = await adminDb
    .from("admin_users")
    .select("user_id, role")
    .eq("user_id", auth.user.id)
    .maybeSingle();

  if (error) {
    console.error("Admin verification failed:", error);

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
