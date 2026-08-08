import { describe, it, expect } from "vitest"
import {
  istParts, startOfIstMonth, istDateKey, istDaysUntil, istPeriod, lastNPeriodsIst,
} from "@/lib/ist"

// IST is UTC+5:30 with no DST — a constant offset, so this math is exact and
// deterministic. Every case below pins the +5:30 shift at a boundary where a
// naive UTC reading would land on the wrong day/month.

describe("istParts", () => {
  it("reads IST calendar fields, not UTC", () => {
    expect(istParts(new Date("2026-07-15T12:00:00Z"))).toEqual({ year: 2026, month0: 6, day: 15 })
  })

  it("rolls into the next IST day/month when UTC is still on the previous one", () => {
    // 20:00 UTC on 30 Jun is already 01:30 IST on 1 Jul
    expect(istParts(new Date("2026-06-30T20:00:00Z"))).toEqual({ year: 2026, month0: 6, day: 1 })
  })
})

describe("startOfIstMonth", () => {
  it("returns 00:00 IST on the 1st, expressed back in UTC (previous day 18:30Z)", () => {
    expect(startOfIstMonth(new Date("2026-07-15T12:00:00Z")).toISOString())
      .toBe("2026-06-30T18:30:00.000Z")
  })
})

describe("istDateKey", () => {
  it("keys by the IST calendar day", () => {
    expect(istDateKey("2026-07-04T10:00:00Z")).toBe("2026-07-04") // 15:30 IST, same day
    expect(istDateKey("2026-07-04T20:00:00Z")).toBe("2026-07-05") // 01:30 IST, next day
  })
})

describe("istPeriod (MMYYYY)", () => {
  it("returns the current IST month, and offsets months correctly", () => {
    const now = new Date("2026-07-15T12:00:00Z")
    expect(istPeriod(now, 0)).toBe("072026")
    expect(istPeriod(now, -1)).toBe("062026")
  })

  it("follows the IST month rollover at the UTC boundary", () => {
    // 20:00 UTC on 31 Jul is 01:30 IST on 1 Aug → current period is Aug
    expect(istPeriod(new Date("2026-07-31T20:00:00Z"), 0)).toBe("082026")
  })

  it("underflows across the year boundary", () => {
    expect(istPeriod(new Date("2026-01-15T12:00:00Z"), -1)).toBe("122025")
  })
})

describe("lastNPeriodsIst", () => {
  it("returns the last n COMPLETED months, newest first (excludes the current month)", () => {
    const now = new Date("2026-07-15T12:00:00Z") // current IST month = Jul 2026
    expect(lastNPeriodsIst(3, now)).toEqual(["062026", "052026", "042026"])
  })

  it("crosses the year boundary", () => {
    expect(lastNPeriodsIst(2, new Date("2026-01-15T12:00:00Z"))).toEqual(["122025", "112025"])
  })

  it("returns exactly n periods", () => {
    expect(lastNPeriodsIst(12, new Date("2026-07-15T12:00:00Z"))).toHaveLength(12)
  })
})

describe("istDaysUntil", () => {
  const now = new Date("2026-07-15T12:00:00Z")
  it("counts whole IST calendar days", () => {
    expect(istDaysUntil("2026-07-20T18:29:59Z", now)).toBe(5)
  })
  it("calls a deadline later the same IST day 'today' (0), not 1", () => {
    expect(istDaysUntil("2026-07-15T18:29:59Z", new Date("2026-07-15T06:00:00Z"))).toBe(0)
  })
  it("is negative once overdue", () => {
    expect(istDaysUntil("2026-07-14T18:29:59Z", now)).toBe(-1)
  })
})
