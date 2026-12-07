
import crypto from "crypto";
import path from "path";
import { supabaseAdmin, json } from "../lib/supabase.js";

const MAX_SIZE = 30 * 1024 * 1024;
const BUCKET = process.env.SUPABASE_BUCKET || "academic-pdfs";

const MIME_TYPES = {
  pdf: "application/pdf",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  csv: "text/csv",
  txt: "text/plain",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  rtf: "application/rtf",
  odt: "application/vnd.oasis.opendocument.text",
  ods: "application/vnd.oasis.opendocument.spreadsheet",
  odp: "application/vnd.oasis.opendocument.presentation"
};

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return json(res, 405, { error: "Method not allowed." });
  }

  try {
    const adminKey = req.headers["x-admin-key"];

    if (
      !process.env.ADMIN_API_KEY ||
      adminKey !== process.env.ADMIN_API_KEY
    ) {
      return json(res, 401, {
        error: "Admin authentication failed."
      });
    }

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

    if (
      !filename ||
      !title ||
      !department ||
      !year ||
      !semester ||
      !subject ||
      size === undefined
    ) {
      return json(res, 400, {
        error: "Please provide the file and all required academic details."
      });
    }

    if (
      !Number.isFinite(Number(size)) ||
      Number(size) <= 0 ||
      Number(size) > MAX_SIZE
    ) {
      return json(res, 413, {
        error: "Each file must be between 1 byte and 30 MB."
      });
    }

    const extension = path.extname(filename).slice(1).toLowerCase();
    const contentType = MIME_TYPES[extension];

    if (!contentType) {
      return json(res, 400, {
        error: "This file format is not supported."
      });
    }

    const storagePath = `uploads/${crypto.randomUUID()}.${extension}`;

    const db = supabaseAdmin();

    const { data, error } = await db.storage
      .from(BUCKET)
      .createSignedUploadUrl(storagePath);

    if (error) throw error;

    return json(res, 200, {
      success: true,
      bucket: BUCKET,
      storagePath: data.path || storagePath,
      token: data.token,
      contentType
    });

  } catch (error) {
    console.error("Admin signed upload error:", error);

    return json(res, 500, {
      error: error.message || "Could not create secure upload link."
    });
  }
}
