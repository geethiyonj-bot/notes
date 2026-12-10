
import { supabaseAdmin, json } from "../lib/supabase.js";
import { requireUser } from "../lib/require-user.js";

function sendStatus(res, request) {
  return json(res, 200, {
    success: true,
    request: request
      ? {
          id: request.id,
          status: request.status,
          requested_at: request.requested_at,
          reviewed_at: request.reviewed_at,
          expires_at: request.expires_at
        }
      : null
  });
}

export default async function handler(req, res) {
  if (!["GET", "POST"].includes(req.method)) {
    res.setHeader("Allow", "GET, POST");
    return json(res, 405, { error: "Method not allowed." });
  }

  try {
    const auth = await requireUser(req, res);
    if (!auth) return;

    const userId = auth.user.id;
    const email = auth.user.email;

    if (!email) {
      return json(res, 400, {
        error: "Your account does not have an email address. Please contact the administrator."
      });
    }

    const adminDb = supabaseAdmin();

    const { data: existing, error: lookupError } = await adminDb
      .from("upload_access_requests")
      .select("id, status, requested_at, reviewed_at, expires_at")
      .eq("user_id", userId)
      .maybeSingle();

    if (lookupError) {
      console.error("Upload access request lookup failed:", lookupError);
      return json(res, 500, {
        error: "Could not check your upload permission status."
      });
    }

    if (req.method === "GET") {
      return sendStatus(res, existing);
    }

    const now = new Date();

    if (existing?.status === "pending") {
      return sendStatus(res, existing);
    }

    if (
      existing?.status === "approved" &&
      existing.expires_at &&
      new Date(existing.expires_at).getTime() > now.getTime()
    ) {
      return sendStatus(res, existing);
    }

    let savedRequest;
    let saveError;

    if (existing) {
      const result = await adminDb
        .from("upload_access_requests")
        .update({
          email,
          status: "pending",
          requested_at: now.toISOString(),
          reviewed_at: null,
          reviewed_by: null,
          expires_at: null
        })
        .eq("id", existing.id)
        .eq("user_id", userId)
        .select("id, status, requested_at, reviewed_at, expires_at")
        .single();

      savedRequest = result.data;
      saveError = result.error;
    } else {
      const result = await adminDb
        .from("upload_access_requests")
        .insert({
          user_id: userId,
          email,
          status: "pending",
          requested_at: now.toISOString()
        })
        .select("id, status, requested_at, reviewed_at, expires_at")
        .single();

      savedRequest = result.data;
      saveError = result.error;
    }

    if (saveError || !savedRequest) {
      console.error("Upload access request save failed:", saveError);

      if (saveError?.code === "23505") {
        const { data: latest, error: latestError } = await adminDb
          .from("upload_access_requests")
          .select("id, status, requested_at, reviewed_at, expires_at")
          .eq("user_id", userId)
          .maybeSingle();

        if (!latestError && latest) {
          return sendStatus(res, latest);
        }
      }

      return json(res, 500, {
        error: "Could not submit your upload access request. Please try again."
      });
    }

    return json(res, 200, {
      success: true,
      message: "Your upload access request has been submitted.",
      request: {
        id: savedRequest.id,
        status: savedRequest.status,
        requested_at: savedRequest.requested_at,
        reviewed_at: savedRequest.reviewed_at,
        expires_at: savedRequest.expires_at
      }
    });

  } catch (error) {
    console.error("Upload access request API error:", error);
    return json(res, 500, {
      error: "Could not process your upload access request."
    });
  }
}
