"use client"

// The ONE hero figure per page: eases 0 → value over ~700ms (ease-out cubic),
// tabular-nums, respects prefers-reduced-motion by jumping straight to the value.
// Isolated in its own "use client" module so ui.tsx stays server-default.

import { useEffect, useState } from "react"
import { inr } from "@/lib/format"

export function CountUp({
  value,
  format,
}: {
  value: number
  format?: (n: number) => string
}) {
  const [val, setVal] = useState(0)
  const ms = 700

  useEffect(() => {
    if (
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ) {
      setVal(value)
      return
    }
    let raf = 0
    const start = performance.now()
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / ms)
      const eased = 1 - Math.pow(1 - t, 3) // ease-out cubic
      setVal(value * eased)
      if (t < 1) raf = requestAnimationFrame(step)
      else setVal(value)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [value])

  const fmt = format ?? ((n: number) => inr(Math.round(n)))
  return <span className="tabular-nums">{fmt(val)}</span>
}
