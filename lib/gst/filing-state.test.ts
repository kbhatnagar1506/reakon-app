import { describe, it, expect } from "vitest"
import { buildFilingStates } from "@/lib/gst/filing-state"

// The model that killed the "Apr-2025 phantom" (audit RC-1): a ₹5.57L 2B with no
// 3B row that predated our 3B coverage was being booked as recoverable credit.
// The fix distinguishes a genuine backlog (pending) from a data gap (not_synced).

describe("buildFilingStates", () => {
  it("marks a period with a filed 3B as 'filed'", () => {
    const fs = buildFilingStates([{ retperiod: "062025", filed: true }])
    expect(fs.stateOf("062025")).toBe("filed")
    expect(fs.lastFiled).toBe("062025")
  })

  it("marks a period AFTER the last filed 3B as 'pending' (a real backlog)", () => {
    const fs = buildFilingStates([
      { retperiod: "062025", filed: true },
      { retperiod: "072025", filed: true },
    ])
    expect(fs.lastFiled).toBe("072025")
    expect(fs.stateOf("082025")).toBe("pending") // owed, not yet filed
  })

  it("marks a period at/before coverage with no 3B row as 'not_synced' — NOT recoverable", () => {
    // 3B coverage starts Jun-2025; Apr-2025 has no 3B row and sits before it.
    const fs = buildFilingStates([{ retperiod: "062025", filed: true }])
    expect(fs.stateOf("042025")).toBe("not_synced") // the phantom — must not be booked as unclaimed
  })

  it("honours an explicit filed=false row as 'pending' even before the boundary", () => {
    const fs = buildFilingStates([
      { retperiod: "062025", filed: true },
      { retperiod: "052025", filed: false }, // explicitly known-unfiled
    ])
    expect(fs.stateOf("052025")).toBe("pending")
  })

  it("treats everything as 'not_synced' when there is no filed 3B at all (no boundary)", () => {
    const fs = buildFilingStates([])
    expect(fs.lastFiled).toBeNull()
    expect(fs.stateOf("062025")).toBe("not_synced")
  })
})
