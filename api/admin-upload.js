
import crypto from "node:crypto";
import path from "node:path";
import { supabaseAdmin, json } from "../lib/supabase.js";
import { requireUploadAccess } from "../lib/require-upload-access.js";

const MAX_SIZE = 30 * 1024 * 1024;
const BUCKET = process.env.SUPABASE_BUCKET || "academic-pdfs";
const TICKET_VALIDITY_MINUTES = 30;

const MIME_TYPES = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  csv: "text/csv",
  txt: "text/plain",
  rtf: "application/rtf"
};

const DEPARTMENTS = [
  "CSE", "IT", "AI & DS", "AI & ML",
  "ECE", "EEE", "Mechanical", "Civil"
];

const RESOURCE_TYPES = [
  "CIE question papers",
  "Semester question papers",
  "Lab practical questions",
  "Lab manuals",
  "Study materials"
];

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return json(res, 405, {
      error: "Method not allowed."
    });
  }

  try {
    // Verify the user has valid upload permission.
    const auth = await requireUploadAccess(req, res);
    if (!auth) return;

    const {
      filename,
      size,
      title,
      department,
      year,
      semester,
      unit,
      subject,
      subjectCode,
      resourceType
    } = req.body || {};

    // Validate required fields.
    if (
      typeof filename !== "string" ||
      typeof title !== "string" ||
      typeof subject !== "string" ||
      !filename.trim() ||
      !title.trim() ||
      !subject.trim()
    ) {
      return json(res, 400, {
        error: "Filename, title and subject are required."
      });
    }

    if (
      filename.length > 200 ||
      title.trim().length > 200 ||
      subject.trim().length > 150 ||
      String(subjectCode || "").length > 50
    ) {
      return json(res, 400, {
        error: "One or more fields are too long."
      });
    }

    // Validate file size.
    const fileSize = Number(size);

    if (
      !Number.isSafeInteger(fileSize) ||
      fileSize <= 0 ||
      fileSize > MAX_SIZE
    ) {
      return json(res, 413, {
        error: "File must be between 1 byte and 30 MB."
      });
    }

    // Validate department.
    if (!DEPARTMENTS.includes(department)) {
      return json(res, 400, {
        error: "Invalid department."
      });
    }

    // Validate year, semester and unit.
    const academicYear = Number(year);
    const academicSemester = Number(semester);
    const academicUnit =
      unit === "" || unit == null ? null : Number(unit);

    if (
      !Number.isInteger(academicYear) ||
      academicYear < 1 ||
      academicYear > 4
    ) {
      return json(res, 400, {
        error: "Invalid academic year."
      });
    }

    if (
      !Number.isInteger(academicSemester) ||
      academicSemester < 1 ||
      academicSemester > 8
    ) {
      return json(res, 400, {
        error: "Invalid semester."
      });
    }

    if (
      academicUnit !== null &&
      (
        !Number.isInteger(academicUnit) ||
        academicUnit < 1 ||
        academicUnit > 5
      )
    ) {
      return json(res, 400, {
        error: "Invalid unit."
      });
    }

    if (!RESOURCE_TYPES.includes(resourceType)) {
      return json(res, 400, {
        error: "Invalid resource type."
      });
    }

    // Validate file extension.
    const extension = path.extname(filename)
      .slice(1)
      .toLowerCase();

    const contentType = MIME_TYPES[extension];

    if (!contentType) {
      return json(res, 400, {
        error:
          "Unsupported file type. Upload PDF, DOCX, PPTX, XLSX, CSV, TXT or RTF."
      });
    }

    // Generate a unique storage path.
    const storagePath =
      `uploads/${crypto.randomUUID()}.${extension}`;

    const db = supabaseAdmin();

    // Create a signed upload URL.
    const { data, error } = await db.storage
      .from(BUCKET)
      .createSignedUploadUrl(storagePath);

    if (error || !data?.token) {
      console.error("Signed upload URL error:", error);

      return json(res, 500, {
        error: "Could not prepare the file upload."
      });
    }

    // Create a private ownership ticket.
    // This connects the uploaded file to the authenticated user.
    const ticketExpiresAt = new Date(
      Date.now() + TICKET_VALIDITY_MINUTES * 60 * 1000
    ).toISOString();

    const { data: ticket, error: ticketError } = await db
      .from("upload_file_tickets")
      .insert({
        user_id: auth.user.id,
        storage_path: storagePath,
        expires_at: ticketExpiresAt
      })
      .select("id")
      .single();

    if (ticketError || !ticket) {
      console.error("Upload ticket creation error:", ticketError);

      return json(res, 500, {
        error: "Could not create secure upload ownership record. Please try again."
      });
    }

    // Return upload details to the authenticated uploader.
    return json(res, 200, {
      success: true,
      bucket: BUCKET,
      storagePath,
      token: data.token,
      contentType,
      ticketId: ticket.id,
      ticketExpiresAt,
      permissionExpiresAt: auth.uploadAccess.expires_at
    });

  } catch (error) {
    console.error("Secure upload preparation error:", error);

    return json(res, 500, {
      error: "Could not prepare the academic file upload."
    });
  }
}
