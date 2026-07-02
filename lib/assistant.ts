// export const runtime = "nodejs" required in all consuming routes.
//
// Conversation history for the WhatsApp agent. The old routeQuestion→answerQuestion
// Q&A pipeline (and its ad-hoc, bug-prone table fetchers) has been replaced by the
// tool-using agent in lib/agent/loop.ts. Only the shared history reader remains.

import { createServerClient } from "@/lib/supabase/server"

// How many recent messages to include as conversation context.
const THREAD_DEPTH = 10

export interface ConversationMessage {
  role: "user" | "assistant"
  body: string
}

export async function fetchConversationHistory(
  userId: string
): Promise<ConversationMessage[]> {
  const supabase = createServerClient()
  const { data } = await supabase
    .from("whatsapp_messages")
    .select("direction, body")
    .eq("user_id", userId)
    .in("direction", ["inbound", "outbound"])
    .not("body", "is", null)
    .order("created_at", { ascending: false })
    .limit(THREAD_DEPTH)

  if (!data) return []
  // Reverse so oldest-first (natural conversation order for the model)
  return data
    .reverse()
    .map(m => ({
      role: m.direction === "inbound" ? "user" : "assistant",
      body: m.body as string,
    }))
}
