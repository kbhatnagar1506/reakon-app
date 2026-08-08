import { describe, it, expect } from "vitest"
import { fiscalYear, nov30EodIst, deadline164, is164Expired } from "@/lib/gst/fy"

describe("fiscalYear", () => {
  it("maps a Jan–Mar period to the FY that started the previous April", () => {
    expect(fiscalYear("012026")).toEqual({ fy: "2025-26", startYear: 2025, endYear: 2026 })
    expect(fiscalYear("032025")).toEqual({ fy: "2024-25", startYear: 2024, endYear: 2025 })
  })

  it("maps an Apr–Dec period to the FY that started that April", () => {
    expect(fiscalYear("042025")).toEqual({ fy: "2025-26", startYear: 2025, endYear: 2026 })
    expect(fiscalYear("122025")).toEqual({ fy: "2025-26", startYear: 2025, endYear: 2026 })
  })

  it("treats April as the first month of the FY (the boundary)", () => {
    expect(fiscalYear("032025").fy).toBe("2024-25") // last month of prior FY
    expect(fiscalYear("042025").fy).toBe("2025-26") // first month of next FY
  })
})

describe("nov30EodIst", () => {
  it("materializes 30 Nov at 23:59:59 IST (= 18:29:59 UTC), inclusive of the day", () => {
    expect(nov30EodIst(2026).toISOString()).toBe("2026-11-30T18:29:59.000Z")
  })
})

describe("deadline164", () => {
  it("is 30 Nov of the FY *following* the period's FY", () => {
    // FY 2025-26 (e.g. Apr-2025) → claimable until 30 Nov 2026
    expect(deadline164("042025").toISOString()).toBe("2026-11-30T18:29:59.000Z")
    // FY 2024-25 (e.g. Mar-2025) → claimable until 30 Nov 2025
    expect(deadline164("032025").toISOString()).toBe("2025-11-30T18:29:59.000Z")
  })
})

describe("is164Expired", () => {
  it("is false before, true after the 30-Nov EOD-IST cutoff", () => {
    // Apr-2025 invoice (FY 2025-26) → deadline 30 Nov 2026 23:59:59 IST
    expect(is164Expired("2025-06-10", new Date("2026-06-01T00:00:00Z"))).toBe(false)
    expect(is164Expired("2025-06-10", new Date("2026-12-01T00:00:00Z"))).toBe(true)
  })

  it("flips exactly at 18:29:59 UTC, not UTC midnight", () => {
    const inv = "2025-06-10" // deadline 2026-11-30T18:29:59Z
    expect(is164Expired(inv, new Date("2026-11-30T18:29:59.000Z"))).toBe(false) // the instant itself
    expect(is164Expired(inv, new Date("2026-11-30T18:30:00.000Z"))).toBe(true)  // one second later
  })

  it("uses the invoice's own FY (a Feb invoice belongs to the prior FY)", () => {
    // Feb-2025 (FY 2024-25) → deadline 30 Nov 2025, already gone by 2026
    expect(is164Expired("2025-02-10", new Date("2026-01-01T00:00:00Z"))).toBe(true)
    expect(is164Expired("2025-02-10", new Date("2025-06-01T00:00:00Z"))).toBe(false)
  })

  it("never expires on missing / unparseable dates (fail-open, don't forfeit)", () => {
    expect(is164Expired(null)).toBe(false)
    expect(is164Expired(undefined)).toBe(false)
    expect(is164Expired("not-a-date")).toBe(false)
  })
})
