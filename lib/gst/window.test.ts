import { describe, it, expect } from "vitest"
import { currentWindow, claimWindow, inWindow } from "@/lib/gst/window"

describe("currentWindow (rolling 12-month picture)", () => {
  const now = new Date("2026-07-15T12:00:00Z") // current IST month = Jul 2026

  it("is the 12 most recent completed months, newest first", () => {
    const w = currentWindow(now)
    expect(w).toHaveLength(12)
    expect(w[0]).toBe("062026")  // previous completed month
    expect(w[11]).toBe("072025") // 12 months back
  })

  it("excludes the current (in-progress) month — its return isn't generated yet", () => {
    expect(inWindow("072026", now)).toBe(false)
  })

  it("excludes anything older than 12 months", () => {
    expect(inWindow("062026", now)).toBe(true)
    expect(inWindow("062025", now)).toBe(false)
  })
})

describe("claimWindow (§16(4) reach)", () => {
  it("before 30 Nov reaches back to April of the still-claimable prior FY", () => {
    // Jul 2026: FY 2025-26's 30-Nov-2026 deadline is still ahead, so Apr-2025 is
    // still claimable → the window extends past 12 months, back to 042025.
    const w = claimWindow(new Date("2026-07-15T12:00:00Z"))
    expect(w[0]).toBe("062026")
    expect(w[w.length - 1]).toBe("042025")
    expect(w.length).toBeGreaterThan(12) // reaches further back than the current window
  })

  it("after that FY's 30 Nov deadline, drops it — the credit is forfeit, not 'recoverable'", () => {
    // Dec 2026: 30-Nov-2026 has passed, so FY 2025-26 (starting Apr-2025) falls out;
    // the window now starts at April 2026.
    const w = claimWindow(new Date("2026-12-15T12:00:00Z"))
    expect(w[w.length - 1]).toBe("042026")
    expect(w).not.toContain("042025")
  })

  it("always ends (newest) at the previous completed month, like the current window", () => {
    const now = new Date("2026-07-15T12:00:00Z")
    expect(claimWindow(now)[0]).toBe(currentWindow(now)[0])
  })
})
