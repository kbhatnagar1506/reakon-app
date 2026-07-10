export const runtime = "nodejs"

// Save the user's IMS Accept/Reject/Pending choices to the DB. This does NOT hit
// the portal — the twice-daily `gst-ims` cron pushes queued choices via /ims/save.
// Keeps the dashboard click fast and decouples the UI from the GSP round-trip.

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { stageImsActions, type ApplyActionInput } from "@/lib/gst/ims"
import type { ImsActionCode } from "@/lib/gst/types"
import { GstError } from "@/lib/gst/errors"
import { rateLimit } from "@/lib/ratelimit"

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const VALID_ACTIONS: ImsActionCode[] = ["A", "R", "P"]
const MAX_BATCH = 500

export async function POST(req: NextRequest) {
  try {
    const token = req.cookies.get("reakon_session")?.value
    if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    const session = await getSession(token)
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

    if (!rateLimit(`gst-ims-action:${session.user_id}`, 30, 5 * 60 * 1000)) {
      return NextResponse.json({ error: "Too many requests — please wait a few minutes and try again." }, { status: 429 })
    }

    const body = await req.json().catch(() => null)
    const rawActions = body?.actions
    if (!Array.isArray(rawActions) || rawActions.length === 0) {
      return NextResponse.json({ error: "No actions provided." }, { status: 400 })
    }
    if (rawActions.length > MAX_BATCH) {
      return NextResponse.json({ error: `Too many actions at once (max ${MAX_BATCH}).` }, { status: 400 })
    }

    const actions: ApplyActionInput[] = []
    for (const a of rawActions) {
      const invoiceId = typeof a?.invoiceId === "string" ? a.invoiceId : ""
      const action = a?.action as ImsActionCode
      if (!UUID_RE.test(invoiceId) || !VALID_ACTIONS.includes(action)) {
        return NextResponse.json({ error: "Invalid action payload." }, { status: 400 })
      }
      actions.push({ invoiceId, action })
    }

    const result = await stageImsActions(session.user_id, actions)
    return NextResponse.json({ ok: true, ...result })
  } catch (err) {
    if (err instanceof GstError) {
      const status = err.isAuth ? 409 : err.kind === "bad_request" ? 400 : 502
      return NextResponse.json({ error: err.message, kind: err.kind }, { status })
    }
    console.error("[gst/ims/action]", err)
    return NextResponse.json({ error: "Could not save IMS choices. Please try again." }, { status: 500 })
  }
}
