from pathlib import Path

code = r'''import path from "node:path";
import JSZip from "jszip";
import mammoth from "mammoth";
import pdfParse from "pdf-parse";
import { supabaseAdmin, json } from "../lib/supabase.js";
import { requireUploadAccess } from "../lib/require-upload-access.js";

const BUCKET = process.env.SUPABASE_BUCKET || "academic-pdfs";

const MAX_FILE_SIZE = 30 * 1024 * 1024;
const MAX_UNCOMPRESSED_SIZE = 120 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 1000;
const MAX_ENTRY_SIZE = 30 * 1024 * 1024;
const MAX_EXTRACTED_TEXT = 5 * 1024 * 1024;
const MAX_PAGES = 500;
const CHUNK_SIZE = 7000;

const ALLOWED_EXTENSIONS = [
  "pdf", "docx", "pptx", "xlsx", "csv", "txt", "rtf"
];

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

function decodeXml(value = "") {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => {
      const code = Number(n);
      return code >= 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : "";
    })
    .replace(/&#x([\da-f]+);/gi, (_, n) => {
      const code = parseInt(n, 16);
      return code >= 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : "";
    });
}

function xmlText(xml) {
  return decodeXml(
    xml
      .replace(/<a:br\b[^>]*\/?\s*>/g, "\n")
      .replace(/<\/a:p>/g, "\n")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/[\t ]+/g, " ")
    .replace(/\n\s+/g, "\n")
    .trim();
}

function chunksFromText(text) {
  const clean = String(text || "")
    .replace(/\r/g, "")
    .slice(0, MAX_EXTRACTED_TEXT)
    .trim();

  if (!clean) return [];

  const paragraphs = clean
    .split(/\n{2,}/)
    .map(x => x.trim())
    .filter(Boolean);

  const chunks = [];
  let current = "";

  for (const paragraph of paragraphs) {
    if (chunks.length >= MAX_PAGES) break;

    if (paragraph.length > CHUNK_SIZE) {
      if (current) {
        chunks.push(current);
        current = "";
      }

      for (
        let i = 0;
        i < paragraph.length && chunks.length < MAX_PAGES;
        i += CHUNK_SIZE
      ) {
        chunks.push(paragraph.slice(i, i + CHUNK_SIZE));
      }
    } else if (!current) {
      current = paragraph;
    } else if (current.length + paragraph.length + 2 <= CHUNK_SIZE) {
      current += "\n\n" + paragraph;
    } else {
      chunks.push(current);
      current = paragraph;
    }
  }

  if (current && chunks.length < MAX_PAGES) {
    chunks.push(current);
  }

  return chunks.map((page_text, i) => ({
    page_number: i + 1,
    page_text
  }));
}

async function inspectZip(buffer, extension) {
  const zip = await JSZip.loadAsync(buffer, {
    checkCRC32: false,
    createFolders: false
  });

  const entries = Object.values(zip.files)
    .filter(entry => !entry.dir);

  if (entries.length === 0 || entries.length > MAX_ZIP_ENTRIES) {
    throw new Error("Invalid or excessively large Office document.");
  }

  let totalSize = 0;

  for (const entry of entries) {
    // JSZip's _data is an internal property. This is a supplementary
    // limit only, not a complete ZIP-bomb or malware defense.
    const size = Number(entry._data?.uncompressedSize);

    if (
      !Number.isFinite(size) ||
      size < 0 ||
      size > MAX_ENTRY_SIZE
    ) {
      throw new Error("Document contains an oversized or invalid archive entry.");
    }

    totalSize += size;

    if (totalSize > MAX_UNCOMPRESSED_SIZE) {
      throw new Error("Document expands beyond the permitted size.");
    }

    const normalizedName = entry.name.replace(/\\/g, "/");

    if (
      normalizedName.startsWith("/") ||
      normalizedName.split("/").includes("..") ||
      normalizedName.includes("\0")
    ) {
      throw new Error("Invalid document archive structure.");
    }
  }

  const names = new Set(entries.map(entry => entry.name));

  if (extension === "docx" && !names.has("word/document.xml")) {
    throw new Error("The uploaded file is not a valid DOCX document.");
  }

  if (
    extension === "pptx" &&
    !names.has("ppt/presentation.xml")
  ) {
    throw new Error("The uploaded file is not a valid PPTX presentation.");
  }

  if (
    extension === "xlsx" &&
    !names.has("xl/workbook.xml")
  ) {
    throw new Error("The uploaded file is not a valid XLSX workbook.");
  }

  return zip;
}

function validateFileSignature(buffer, extension) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error("The uploaded file is empty.");
  }

  if (extension === "pdf") {
    const header = buffer.subarray(0, 1024).toString("latin1");

    if (!header.includes("%PDF-")) {
      throw new Error("The uploaded file is not a valid PDF.");
    }

    return;
  }

  if (["docx", "pptx", "xlsx"].includes(extension)) {
    if (
      buffer.length < 4 ||
      buffer[0] !== 0x50 ||
      buffer[1] !== 0x4b
    ) {
      throw new Error("Invalid Office document file signature.");
    }

    return;
  }

  if (extension === "rtf") {
    const header = buffer.subarray(0, 20).toString("ascii");

    if (!header.startsWith("{\\rtf")) {
      throw new Error("The uploaded file is not a valid RTF document.");
    }

    return;
  }

  if (extension === "txt" || extension === "csv") {
    if (buffer.includes(0)) {
      throw new Error("Invalid text file content.");
    }

    try {
      new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    } catch {
      throw new Error("Text file must use valid UTF-8 encoding.");
    }

    return;
  }

  throw new Error("Unsupported file format.");
}

async function extractXlsx(zip) {
  const sharedFile = zip.file("xl/sharedStrings.xml");
  let shared = [];

  if (sharedFile) {
    const xml = await sharedFile.async("string");

    shared = [...xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)]
      .map(m => xmlText(m[1]));
  }

  const sheetNames = Object.keys(zip.files)
    .filter(name => /^xl\/worksheets\/sheet\d+\.xml$/.test(name))
    .sort((a, b) =>
      Number(a.match(/sheet(\d+)/)[1]) -
      Number(b.match(/sheet(\d+)/)[1])
    );

  const output = [];

  for (let i = 0; i < Math.min(sheetNames.length, MAX_PAGES); i++) {
    const sheetFile = zip.file(sheetNames[i]);
    if (!sheetFile) continue;

    const xml = await sheetFile.async("string");

    const rows = [
      ...xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)
    ].map(row => {
      const cells = [
        ...row[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)
      ].map(cell => {
        const type = (cell[1].match(/\bt="([^"]+)"/) || [])[1];
        const value = (cell[2].match(/<v>([\s\S]*?)<\/v>/) || [])[1];

        if (type === "s" && value !== undefined) {
          return shared[Number(value)] || "";
        }

        if (type === "inlineStr") {
          return xmlText(cell[2]);
        }

        return value === undefined
          ? xmlText(cell[2])
          : decodeXml(value);
      });

      return cells.join(" | ");
    }).filter(Boolean);

    if (rows.length) {
      output.push(`Sheet ${i + 1}\n${rows.join("\n")}`);
    }

    if (output.join("\n").length >= MAX_EXTRACTED_TEXT) break;
  }

  return output.join("\n\n").slice(0, MAX_EXTRACTED_TEXT);
}

async function extractContent(buffer, extension, zip) {
  if (extension === "pdf") {
    const parsed = await pdfParse(buffer, {
      max: 1000
    });

    return {
      supported: true,
      pages: chunksFromText(parsed.text || "")
    };
  }

  if (extension === "docx") {
    const parsed = await mammoth.extractRawText({ buffer });

    return {
      supported: true,
      pages: chunksFromText(parsed.value || "")
    };
  }

  if (extension === "pptx") {
    const slideNames = Object.keys(zip.files)
      .filter(name => /^ppt\/slides\/slide\d+\.xml$/.test(name))
      .sort((a, b) =>
        Number(a.match(/slide(\d+)/)[1]) -
        Number(b.match(/slide(\d+)/)[1])
      );

    const pages = [];

    for (let i = 0; i < Math.min(slideNames.length, MAX_PAGES); i++) {
      const slideFile = zip.file(slideNames[i]);
      if (!slideFile) continue;

      const xml = await slideFile.async("string");
      const text = xmlText(xml).slice(0, CHUNK_SIZE);

      if (text) {
        pages.push({
          page_number: i + 1,
          page_text: text
        });
      }
    }

    return { supported: true, pages };
  }

  if (extension === "xlsx") {
    return {
      supported: true,
      pages: chunksFromText(await extractXlsx(zip))
    };
  }

  if (extension === "csv" || extension === "txt") {
    return {
      supported: true,
      pages: chunksFromText(buffer.toString("utf8"))
    };
  }

  if (extension === "rtf") {
    const raw = buffer.toString("utf8");

    const text = raw
      .replace(/\\'[\da-f]{2}/gi, " ")
      .replace(/\\[a-z]+-?\d* ?/gi, " ")
      .replace(/[{}]/g, " ");

    return {
      supported: true,
      pages: chunksFromText(text)
    };
  }

  return {
    supported: false,
    pages: [],
    reason: "Automatic text extraction is not enabled for this format."
  };
}

function validateMetadata(body) {
  const {
    filename,
    title,
    department,
    year,
    semester,
    unit,
    subject,
    subjectCode,
    resourceType,
    storagePath,
    ticketId
  } = body;

  if (
    typeof filename !== "string" ||
    typeof title !== "string" ||
    typeof subject !== "string" ||
    typeof storagePath !== "string" ||
    typeof ticketId !== "string" ||
    !filename.trim() ||
    !title.trim() ||
    !subject.trim()
  ) {
    throw new Error("Missing file, upload ticket or academic details.");
  }

  if (
    filename.length > 200 ||
    title.trim().length > 200 ||
    subject.trim().length > 150 ||
    String(subjectCode || "").length > 50
  ) {
    throw new Error("One or more academic fields are too long.");
  }

  if (!DEPARTMENTS.includes(department)) {
    throw new Error("Invalid department.");
  }

  const academicYear = Number(year);
  const academicSemester = Number(semester);
  const academicUnit = unit === "" || unit == null ? null : Number(unit);

  if (!Number.isInteger(academicYear) || academicYear < 1 || academicYear > 4) {
    throw new Error("Invalid academic year.");
  }

  if (
    !Number.isInteger(academicSemester) ||
    academicSemester < 1 ||
    academicSemester > 8
  ) {
    throw new Error("Invalid semester.");
  }

  if (
    academicUnit !== null &&
    (!Number.isInteger(academicUnit) || academicUnit < 1 || academicUnit > 5)
  ) {
    throw new Error("Invalid unit.");
  }

  if (!RESOURCE_TYPES.includes(resourceType)) {
    throw new Error("Invalid resource type.");
  }

  if (
    subjectCode != null &&
    typeof subjectCode !== "string"
  ) {
    throw new Error("Invalid subject code.");
  }

  const extension = path.extname(filename).slice(1).toLowerCase();

  if (!ALLOWED_EXTENSIONS.includes(extension)) {
    throw new Error("Unsupported file extension.");
  }

  const expectedPath = /^uploads\/[0-9a-f-]{36}\.(pdf|docx|pptx|xlsx|csv|txt|rtf)$/i;

  if (!expectedPath.test(storagePath)) {
    throw new Error("Invalid storage path.");
  }

  if (!storagePath.toLowerCase().endsWith(`.${extension}`)) {
    throw new Error("Filename and storage extension do not match.");
  }

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(ticketId)) {
    throw new Error("Invalid upload ticket.");
  }

  return {
    extension,
    ticketId,
    resourceRecord: {
      title: title.trim(),
      department,
      academic_year: academicYear,
      semester: academicSemester,
      unit: academicUnit,
      subject: subject.trim(),
      subject_code: subjectCode ? subjectCode.trim() : null,
      resource_type: resourceType,
      original_filename: path.basename(filename),
      storage_path: storagePath
    }
  };
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");

    return json(res, 405, {
      error: "Method not allowed."
    });
  }

  let db = null;
  let adminDb = null;
  let cleanupPath = null;
  let keepFile = false;
  let insertedResourceId = null;

  try {
    // Verify login and the active 10-day upload permission.
    const auth = await requireUploadAccess(req, res);
    if (!auth) return;

    // User-scoped client is used for academic database inserts.
    db = auth.db;

    // Service-role client is used only for private ticket and storage
    // operations because authenticated users have no direct table access.
    adminDb = supabaseAdmin();

    const {
      extension,
      ticketId,
      resourceRecord
    } = validateMetadata(req.body || {});

    // Atomically claim this ticket once. These filters ensure that it
    // belongs to the current user, matches this exact file, has not
    // expired, and has never been consumed.
    const now = new Date().toISOString();

    const { data: ticket, error: ticketError } = await adminDb
      .from("upload_file_tickets")
      .update({
        consumed_at: now
      })
      .eq("id", ticketId)
      .eq("user_id", auth.user.id)
      .eq("storage_path", resourceRecord.storage_path)
      .is("consumed_at", null)
      .gt("expires_at", now)
      .select("id")
      .maybeSingle();

    if (ticketError) {
      console.error("Upload ticket verification error:", ticketError);

      return json(res, 500, {
        error: "Could not verify the upload ticket."
      });
    }

    if (!ticket) {
      return json(res, 403, {
        error: "Upload ticket is invalid, expired, already used, or does not belong to this account. Please upload the file again."
      });
    }

    // Set cleanupPath only after successfully claiming the user's ticket.
    cleanupPath = resourceRecord.storage_path;

    // Use the service-role client for storage access. The storage path
    // has already been verified against the authenticated user's ticket.
    const { data: fileData, error: downloadError } = await adminDb.storage
      .from(BUCKET)
      .download(cleanupPath);

    if (downloadError || !fileData) {
      console.error("Storage download error:", downloadError);
      throw new Error("Could not retrieve the uploaded file. Please upload it again.");
    }

    const buffer = Buffer.from(await fileData.arrayBuffer());

    if (buffer.length === 0 || buffer.length > MAX_FILE_SIZE) {
      throw new Error("Actual file size exceeds the 30 MB limit or is empty.");
    }

    validateFileSignature(buffer, extension);

    let zip = null;

    if (["docx", "pptx", "xlsx"].includes(extension)) {
      zip = await inspectZip(buffer, extension);
    }

    const extracted = await extractContent(buffer, extension, zip);

    const { data: resource, error: insertError } = await db
      .from("resources")
      .insert(resourceRecord)
      .select("id")
      .single();

    if (insertError || !resource?.id) {
      console.error("Resource insert error:", insertError);
      throw new Error("Could not save the academic resource.");
    }

    insertedResourceId = resource.id;

    if (extracted.pages.length > 0) {
      const pageRows = extracted.pages.map(page => ({
        resource_id: resource.id,
        page_number: page.page_number,
        page_text: page.page_text
      }));

      const { error: pagesError } = await db
        .from("resource_pages")
        .insert(pageRows);

      if (pagesError) {
        console.error("Resource page insert error:", pagesError);
        throw new Error("Could not index the academic document.");
      }
    }

    keepFile = true;

    return json(res, 200, {
      success: true,
      resourceId: resource.id,
      indexed: extracted.supported && extracted.pages.length > 0,
      indexedPages: extracted.pages.length,
      permissionExpiresAt: auth.uploadAccess.expires_at,
      message: extracted.reason ||
        (extracted.pages.length
          ? "File uploaded and text indexed."
          : "File stored, but no readable text was found.")
    });

  } catch (error) {
    console.error("Secure finalize/index error:", error);

    if (db && insertedResourceId) {
      const { error: deletePagesError } = await db
        .from("resource_pages")
        .delete()
        .eq("resource_id", insertedResourceId);

      if (deletePagesError) {
        console.error("Resource page cleanup error:", deletePagesError);
      }

      const { error: deleteResourceError } = await db
        .from("resources")
        .delete()
        .eq("id", insertedResourceId);

      if (deleteResourceError) {
        console.error("Resource cleanup error:", deleteResourceError);
      }
    }

    return json(res, 400, {
      error: error.message || "Could not save and index this resource."
    });

  } finally {
    if (adminDb && cleanupPath && !keepFile) {
      const { error: cleanupError } = await adminDb.storage
        .from(BUCKET)
        .remove([cleanupPath]);

      if (cleanupError) {
        console.error("Uploaded file cleanup error:", cleanupError);
      }
    }
  }
}
'''

out = Path("/mnt/data/admin-finalize.js")
out.write_text(code, encoding="utf-8")
print(f"Created {out} ({len(code.splitlines())} lines, {out.stat().st_size} bytes)")
