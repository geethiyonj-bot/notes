
import { json, supabaseAdmin } from "../lib/supabase.js";
import { requireUser } from "../lib/require-user.js";

const BUCKET = process.env.SUPABASE_BUCKET || "academic-pdfs";
const SIGNED_URL_SECONDS = 600;

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return json(res, 405, { error: "Method not allowed." });
  }

  try {
    const auth = await requireUser(req, res);
    if (!auth) return;

    const db = supabaseAdmin();
    const userId = auth.user.id;

    const q = String(req.query.q || "").trim();
    const department = String(req.query.department || "").trim();
    const yearValue = req.query.year;
    const semesterValue = req.query.semester;
    const type = String(req.query.type || "").trim();

    if (q.length < 2 || q.length > 160) {
      return json(res, 400, {
        error: "Search must contain between 2 and 160 characters."
      });
    }

    const year = yearValue ? Number(yearValue) : null;
    const semester = semesterValue ? Number(semesterValue) : null;

    if (year !== null && (!Number.isInteger(year) || year < 1 || year > 4)) {
      return json(res, 400, { error: "Invalid academic year." });
    }

    if (
      semester !== null &&
      (!Number.isInteger(semester) || semester < 1 || semester > 8)
    ) {
      return json(res, 400, { error: "Invalid semester." });
    }

    const allowedDepartments = [
      "CSE", "IT", "AI & DS", "AI & ML",
      "ECE", "EEE", "Mechanical", "Civil"
    ];

    const allowedTypes = [
      "All resources",
      "CIE question papers",
      "Semester question papers",
      "Lab practical questions",
      "Lab manuals",
      "Study materials"
    ];

    if (department && !allowedDepartments.includes(department)) {
      return json(res, 400, { error: "Invalid department." });
    }

    if (type && !allowedTypes.includes(type)) {
      return json(res, 400, { error: "Invalid resource type." });
    }

    // Count every new search centrally in the database.
    const { data: accessRows, error: accessError } = await db.rpc(
      "consume_search_access_v2",
      { p_user_id: userId }
    );

    if (accessError) {
      console.error("Search access error:", accessError);
      return json(res, 500, {
        error: "Could not verify your search access."
      });
    }

    const access = accessRows?.[0];

    if (!access) {
      return json(res, 500, {
        error: "Could not verify your search access."
      });
    }

    if (!access.allowed) {
      return json(res, 402, {
        error: "Your 10 free searches have been used. Please wait until your 24-hour limit resets or purchase the monthly unlimited pass.",
        code: "SEARCH_LIMIT_REACHED",
        isPremium: false,
        remaining: 0,
        resetAt: access.reset_at
      });
    }

    // Search only after access has been granted.
    const { data: results, error: searchError } = await db.rpc(
      "search_academic_pages",
      {
        search_text: q,
        filter_department: department || null,
        filter_year: year,
        filter_semester: semester,
        filter_type: !type || type === "All resources" ? null : type
      }
    );

    if (searchError) {
      console.error("Academic search error:", searchError);
      return json(res, 500, {
        error: "Academic search failed. Please try again."
      });
    }

    const safeResults = await Promise.all(
      (results || []).map(async (item) => {
        const { data: signed, error: signedError } = await db.storage
          .from(BUCKET)
          .createSignedUrl(item.storage_path, SIGNED_URL_SECONDS, {
            download: false
          });

        if (signedError) {
          console.error("Signed URL error:", signedError);
        }

        const fileUrl = signedError ? null : signed?.signedUrl || null;

        return {
          ...item,
          fileUrl,
          pdfUrl: String(item.original_filename || "")
            .toLowerCase()
            .endsWith(".pdf")
            ? fileUrl
            : null
        };
      })
    );

    return json(res, 200, {
      success: true,
      results: safeResults,
      count: safeResults.length,
      isPremium: Boolean(access.is_premium),
      remaining: access.is_premium ? null : access.remaining,
      resetAt: access.reset_at || null,
      expiresAt: access.expires_at || null
    });
  } catch (error) {
    console.error("Search API error:", error);
    return json(res, 500, {
      error: "An unexpected error occurred during search."
    });
  }
}
