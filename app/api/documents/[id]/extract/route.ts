export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { createServerClient } from "@/lib/supabase/server"
// pdf-parse is imported lazily inside the handler to avoid pdfjs-dist running
// DOM-global checks at Next.js build time (DOMMatrix etc. not available in Node.js).
type PDFParseModule = typeof import("pdf-parse")

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const token = req.cookies.get("reakon_session")?.value
    if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

    const session = await getSession(token)
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

    const { id } = await params
    const supabase = createServerClient()

    // IDOR guard: verify ownership and get storage path
    const { data: doc, error } = await supabase
      .from("documents")
      .select("user_id, storage_path, mime_type, original_filename, storage_deleted_at")
      .eq("id", id)
      .single()

    if (error || !doc) return NextResponse.json({ error: "Document not found." }, { status: 404 })
    if (doc.user_id !== session.user_id) return NextResponse.json({ error: "Access denied." }, { status: 403 })
    if (doc.storage_deleted_at) return NextResponse.json({ error: "Document has been deleted." }, { status: 410 })

    // Fetch bytes via a short-lived signed URL so we don't need service-role storage access in a stream
    const { data: signed, error: urlErr } = await supabase.storage
      .from("bills")
      .createSignedUrl(doc.storage_path, 60)

    if (urlErr || !signed) return NextResponse.json({ error: "Could not access file." }, { status: 500 })

    const fileRes = await fetch(signed.signedUrl)
    if (!fileRes.ok) return NextResponse.json({ error: "Could not download file." }, { status: 500 })

    const bytes = Buffer.from(await fileRes.arrayBuffer())

    if (doc.mime_type === "application/pdf") {
      const { PDFParse } = await import("pdf-parse") as PDFParseModule
      const parser = new PDFParse({ data: bytes })
      const textResult = await parser.getText()
      await parser.destroy()

      const text = textResult.text.trim()
      return NextResponse.json({
        type: "pdf",
        pages: textResult.pages.length,
        filename: doc.original_filename ?? "document.pdf",
        text: text || "(no text layer found — this may be a scanned image PDF)",
      })
    }

    // Images: return as base64 data URL for inline display
    if (doc.mime_type.startsWith("image/")) {
      // GIF/BMP/TIFF are stored correctly but browsers may not render all inline.
      // We return the data URL regardless — the client <img> tag handles it.
      const base64 = bytes.toString("base64")
      return NextResponse.json({
        type: "image",
        filename: doc.original_filename ?? "image",
        mimeType: doc.mime_type,
        dataUrl: `data:${doc.mime_type};base64,${base64}`,
      })
    }

    // Office documents: file is saved; extraction requires a dedicated parser.
    // Return metadata so the UI can show a download link instead of blank.
    const OFFICE_LABELS: Record<string, string> = {
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "Word document (.docx)",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "Excel spreadsheet (.xlsx)",
      "application/vnd.openxmlformats-officedocument.presentationml.presentation": "PowerPoint presentation (.pptx)",
      "application/msword": "Word document (.doc)",
      "application/vnd.ms-excel": "Excel spreadsheet (.xls)",
    }
    if (OFFICE_LABELS[doc.mime_type]) {
      return NextResponse.json({
        type: "office",
        format: OFFICE_LABELS[doc.mime_type],
        filename: doc.original_filename ?? "document",
        mimeType: doc.mime_type,
      })
    }

    return NextResponse.json({ error: "Unsupported file type for extraction." }, { status: 422 })
  } catch (err) {
    console.error("[documents/extract]", err)
    return NextResponse.json({ error: "Extraction failed." }, { status: 500 })
  }
}
