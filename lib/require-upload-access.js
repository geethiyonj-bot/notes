
import { json, supabaseAdmin } from "./supabase.js";
import { requireUser } from "./require-user.js";

export async function requireUploadAccess(req, res) {
  const auth = await requireUser(req, res);

  if (!auth) {
    return null;
  }

  const adminDb = supabaseAdmin();

  const { data, error } = await adminDb
    .from("upload_access_requests")
    .select("id, status, expires_at")
    .eq("user_id", auth.user.id)
    .eq("status", "approved")
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();

  if (error) {
    console.error("Upload permission check failed:", error);

    json(res, 500, {
      error: "Could not verify upload permission."
    });

    return null;
  }

  if (!data) {
    json(res, 403, {
      error: "Upload access is not approved or has expired. Request access from the administrator."
    });

    return null;
  }

  return {
    ...auth,
    uploadAccess: data
  };
}
