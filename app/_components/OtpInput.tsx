"use client"

// Segmented one-time-code input: N single-digit boxes that behave as one field.
// - Autofill: each box carries autoComplete="one-time-code", so the browser/OS can
//   drop the code straight in (it lands in the first box as a multi-char value, which
//   we spread across the boxes below).
// - Paste: pasting the whole code anywhere fills every box (copy from WhatsApp → paste).
// - Keyboard: typing advances, Backspace clears + steps back, arrows move between boxes.

import { useEffect, useRef } from "react"

type Props = {
  value: string
  onChange: (v: string) => void
  length?: number
  disabled?: boolean
  autoFocus?: boolean
  onComplete?: (v: string) => void
}

export default function OtpInput({ value, onChange, length = 6, disabled, autoFocus, onComplete }: Props) {
  const refs = useRef<Array<HTMLInputElement | null>>([])
  const chars = Array.from({ length }, (_, i) => value[i] ?? "")

  useEffect(() => {
    if (autoFocus) refs.current[0]?.focus()
  }, [autoFocus])

  function commit(next: string[]) {
    const v = next.join("").replace(/\D/g, "").slice(0, length)
    onChange(v)
    if (v.length === length) onComplete?.(v)
  }

  function focusAt(i: number) {
    const el = refs.current[Math.max(0, Math.min(i, length - 1))]
    el?.focus()
    el?.select()
  }

  function handleInput(i: number, raw: string) {
    const clean = raw.replace(/\D/g, "")
    if (!clean) {
      const next = [...chars]
      next[i] = ""
      commit(next)
      return
    }
    // Multi-char in one box = autofill or paste of the whole/partial code → distribute.
    if (clean.length > 1) {
      const next = [...chars]
      const incoming = clean.slice(0, length).split("")
      for (let k = 0; k < incoming.length && i + k < length; k++) next[i + k] = incoming[k]
      commit(next)
      focusAt(i + incoming.length)
      return
    }
    const next = [...chars]
    next[i] = clean
    commit(next)
    if (i < length - 1) focusAt(i + 1)
  }

  function handleKeyDown(i: number, e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Backspace") {
      e.preventDefault()
      const next = [...chars]
      if (next[i]) {
        next[i] = ""
        commit(next)
      } else if (i > 0) {
        next[i - 1] = ""
        commit(next)
        focusAt(i - 1)
      }
    } else if (e.key === "ArrowLeft") {
      e.preventDefault()
      focusAt(i - 1)
    } else if (e.key === "ArrowRight") {
      e.preventDefault()
      focusAt(i + 1)
    }
  }

  function handlePaste(e: React.ClipboardEvent) {
    e.preventDefault()
    const text = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, length)
    if (!text) return
    commit(Array.from({ length }, (_, k) => text[k] ?? ""))
    focusAt(text.length)
  }

  return (
    <div className="flex gap-2 sm:gap-2.5" onPaste={handlePaste}>
      {chars.map((c, i) => (
        <input
          key={i}
          ref={(el) => { refs.current[i] = el }}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          aria-label={`Digit ${i + 1}`}
          maxLength={i === 0 ? length : 1}
          value={c}
          disabled={disabled}
          onChange={(e) => handleInput(i, e.target.value)}
          onKeyDown={(e) => handleKeyDown(i, e)}
          onFocus={(e) => e.target.select()}
          className="h-14 w-full min-w-0 rounded-lg border border-gray-200 bg-white text-center text-xl font-semibold text-gray-900 caret-[#4f6bed] outline-none transition-all focus:border-[#4f6bed] focus:ring-2 focus:ring-[#4f6bed]/25 disabled:bg-gray-50 disabled:text-gray-400"
        />
      ))}
    </div>
  )
}
