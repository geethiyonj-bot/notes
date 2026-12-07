
import path from "path";
import JSZip from "jszip";
import mammoth from "mammoth";
import pdfParse from "pdf-parse";
import { supabaseAdmin, json } from "../lib/supabase.js";

const BUCKET = process.env.SUPABASE_BUCKET || "academic-pdfs";
const CHUNK_SIZE = 7000;

function decodeXml(value = "") {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([\da-f]+);/gi, (_, n) =>
      String.fromCodePoint(parseInt(n, 16))
    );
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
  const clean = String(text || "").replace(/\r/g, "").trim();

  if (!clean) return [];

  const paragraphs = clean
    .split(/\n{2,}/)
    .map(x => x.trim())
    .filter(Boolean);

  const chunks = [];
  let current = "";

  for (const paragraph of paragraphs) {
    if (paragraph.length > CHUNK_SIZE) {
      if (current) {
        chunks.push(current);
        current = "";
      }

      for (let i = 0; i < paragraph.length; i += CHUNK_SIZE) {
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

  if (current) chunks.push(current);

  return chunks.map((page_text, i) => ({
    page_number: i + 1,
    page_text
  }));
}

async function extractXlsx(buffer) {
  const zip = await JSZip.loadAsync(buffer);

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

  for (let i = 0; i < sheetNames.length; i++) {
    const xml = await zip.file(sheetNames[i]).async("string");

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
  }

  return output.join("\n\n");
}

async function extractContent(buffer, extension) {
  if (extension === "pdf") {
    const parsed = await pdfParse(buffer);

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
    const zip = await JSZip.loadAsync(buffer);

    const slideNames = Object.keys(zip.files)
      .filter(name => /^ppt\/slides\/slide\d+\.xml$/.test(name))
      .sort((a, b) =>
        Number(a.match(/slide(\d+)/)[1]) -
        Number(b.match(/slide(\d+)/)[1])
      );

    const pages = [];

    for (let i = 0; i < slideNames.length; i++) {
      const xml = await zip.file(slideNames[i]).async("string");
      const text = xmlText(xml);

      if (text) {
        pages.push({
          page_number: i + 1,
          page_text: text.slice(0, CHUNK_SIZE)
        });
      }
    }

    return { supported: true, pages };
  }

  if (extension === "xlsx") {
    return {
      supported: true,
      pages: chunksFromText(await extractXlsx(buffer))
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
    reason: "The file was stored, but automatic text extraction is not enabled for this format yet."
  };
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return json(res, 405, {
      error: "Method not allowed."
    });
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
      title,
      department,
      year,
      semester,
      unit,
      subject,
      subjectCode,
      resourceType,
      storagePath
    } = req.body || {};

    if (
      !filename ||
      !title ||
      !department ||
      !year ||
      !semester ||
      !subject ||
      !storagePath
    ) {
      return json(res, 400, {
        error: "Missing file or academic details."
      });
    }

    if (!String(storagePath).startsWith("uploads/")) {
      return json(res, 400, {
        error: "Invalid storage path."
      });
    }

    const db = supabaseAdmin();

    const { data: fileData, error: downloadError } =
      await db.storage
        .from(BUCKET)
        .download(storagePath);

    if (downloadError) throw downloadError;

    const buffer = Buffer.from(
      await fileData.arrayBuffer()
    );

    const extension = path.extname(filename)
      .slice(1)
      .toLowerCase();

    const extracted = await extractContent(
      buffer,
      extension
    );

    const resourceRecord = {
      title: String(title).trim(),
      department: String(department),
      academic_year: Number(year),
      semester: Number(semester),
      unit: unit === "" || unit == null
        ? null
        : Number(unit),
      subject: String(subject).trim(),
      subject_code: subjectCode
        ? String(subjectCode).trim()
        : null,
      resource_type: resourceType || "Study materials",
      original_filename: filename,
      storage_path: storagePath
    };

    const { data: resource, error: insertError } = await db
      .from("resources")
      .insert(resourceRecord)
      .select("id")
      .single();

    if (insertError) throw insertError;

    if (extracted.pages.length) {
      const pageRows = extracted.pages.map(page => ({
        resource_id: resource.id,
        page_number: page.page_number,
        page_text: page.page_text
      }));

      const { error: pagesError } = await db
        .from("resource_pages")
        .insert(pageRows);

      if (pagesError) throw pagesError;
    }

    return json(res, 200, {
      success: true,
      resourceId: resource.id,
      indexed: extracted.supported &&
        extracted.pages.length > 0,
      indexedPages: extracted.pages.length,
      message: extracted.reason ||
        (extracted.pages.length
          ? "File uploaded and text indexed."
          : "File stored, but no readable text was found.")
    });

  } catch (error) {
    console.error("Admin finalize/index error:", error);

    return json(res, 500, {
      error: error.message ||
        "Could not save and index this resource."
    });
  }
}
