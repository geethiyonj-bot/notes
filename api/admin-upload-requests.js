
import { supabaseAdmin, json } from "../lib/supabase.js";
import { requireAdmin } from "../lib/require-admin.js";

export default async function handler(req, res) {
  if (!["GET", "POST"].includes(req.method)) {
    res.setHeader("Allow", "GET, POST");
    return json(res, 405, {
      error: "Method not allowed."
    });
  }

  try {
    // Only an authenticated administrator can use this API.
    const auth = await requireAdmin(req, res);
    if (!auth) return;

    const adminDb = supabaseAdmin();

    // ADMIN: View all upload requests.
    if (req.method === "GET") {
      const { data, error } = await adminDb
        .from("upload_access_requests")
        .select(
          "id, user_id, email, status, requested_at, reviewed_at, expires_at"
        )
        .order("requested_at", { ascending: false });

      if (error) {
        console.error("Admin request list error:", error);
        return json(res, 500, {
          error: "Could not load upload requests."
        });
      }

      return json(res, 200, {
        success: true,
        requests: data || []
      });
    }

    // ADMIN: Approve or reject a request.
    const { requestId, action } = req.body || {};

    if (
      typeof requestId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)
    ) {
      return json(res, 400, {
        error: "Invalid request ID."
      });
    }

    if (!["approve", "reject"].includes(action)) {
      return json(res, 400, {
        error: "Action must be approve or reject."
      });
    }

    const now = new Date();
    const expiresAt = new Date(
      now.getTime() + 10 * 24 * 60 * 60 * 1000
    ).toISOString();

    const updateData = {
      status: action === "approve" ? "approved" : "rejected",
      reviewed_at: now.toISOString(),
      reviewed_by: auth.user.id,
      expires_at: action === "approve" ? expiresAt : null
    };

    // Update only a pending request. This prevents reviewing it twice.
    const { data: updated, error: updateError } = await adminDb
      .from("upload_access_requests")
      .update(updateData)
      .eq("id", requestId)
      .eq("status", "pending")
      .select(
        "id, user_id, email, status, requested_at, reviewed_at, expires_at"
      )
      .maybeSingle();

    if (updateError) {
      console.error("Admin request review error:", updateError);
      return json(res, 500, {
        error: "Could not update the upload request."
      });
    }

    if (!updated) {
      return json(res, 409, {
        error: "Request not found or it has already been reviewed."
      });
    }

    return json(res, 200, {
      success: true,
      message: action === "approve"
        ? "Upload permission approved for 10 days."
        : "Upload request rejected.",
      request: updated
    });

  } catch (error) {
    console.error("Admin upload requests API error:", error);

    return json(res, 500, {
      error: "Could not process the administrator request."
    });
  }
}
