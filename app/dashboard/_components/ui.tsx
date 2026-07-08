// ─────────────────────────────────────────────────────────────────────────────
// REAKON SHARED UI KIT
// The single canonical source for the surfaces, motion, and color language that
// every dashboard section imports — so every page reads as one app. Built from
// the exact tokens already live on the Overview (CoveredVerdict / NeedsYouList /
// LatestBills / ComplianceBanner) and the @keyframes in app/globals.css.
//
// Server components by default; only <CountUp> is "use client".
// Dependency-free: lucide-react + @/lib/format only.
// ─────────────────────────────────────────────────────────────────────────────

import { ArrowRight, type LucideIcon } from "lucide-react"
import Link from "next/link"
import { inr } from "@/lib/format"

// ── ELEVATION TOKENS ─────────────────────────────────────────────────────────
// Layered soft shadows so cards float on the #fafafa canvas. Static for display
// cards; the *_HOVER pair is applied via className on interactive (clickable) cards.

/** Static floating-card shadow — inline style string for `style={{boxShadow:...}}`. */
export const CARD_SHADOW =
  "0 1px 3px rgba(16,24,40,0.05), 0 10px 28px -10px rgba(16,24,40,0.12)"

/** Resting shadow for interactive cards (slightly lighter; lifts on hover). */
export const CARD_SHADOW_HOVER =
  "0 1px 3px rgba(16,24,40,0.04), 0 8px 24px -12px rgba(16,24,40,0.10)"

// Tailwind arbitrary-value shadow utilities for the interactive card (resting →
// hover). Kept as a constant so Card and any section using the pattern stay in sync.
const INTERACTIVE_SHADOW_CLASSES =
  "shadow-[0_1px_3px_rgba(16,24,40,0.04),0_8px_24px_-12px_rgba(16,24,40,0.10)] " +
  "transition-all duration-200 hover:-translate-y-0.5 " +
  "hover:shadow-[0_4px_14px_rgba(16,24,40,0.07),0_20px_40px_-14px_rgba(16,24,40,0.18)]"

/** Join class fragments, dropping falsy ones. */
function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ")
}

// ── REVEAL ───────────────────────────────────────────────────────────────────
// Server-safe entrance wrapper: the global .reveal keyframe + a staggered inline
// animationDelay. Reduced-motion is handled globally (animation:none, opacity:1).

export function Reveal({
  children,
  delay = 0,
  className,
}: {
  children: React.ReactNode
  delay?: number
  className?: string
}) {
  return (
    <div className={cx("reveal", className)} style={{ animationDelay: `${delay}ms` }}>
      {children}
    </div>
  )
}

// ── CARD ─────────────────────────────────────────────────────────────────────
// The floating white card. Static shadow by default; interactive=true switches
// to the resting→hover-lift shadow pattern. `as` lets a caller render a <Link>,
// <button>, etc. while keeping the canonical surface.

type CardProps<T extends React.ElementType> = {
  children: React.ReactNode
  className?: string
  interactive?: boolean
  as?: T
} & Omit<React.ComponentPropsWithoutRef<T>, "as" | "className" | "children">

export function Card<T extends React.ElementType = "div">({
  children,
  className,
  interactive = false,
  as,
  ...rest
}: CardProps<T>) {
  const Tag = (as ?? "div") as React.ElementType
  return (
    <Tag
      className={cx(
        "rounded-2xl bg-white border border-gray-100",
        interactive && INTERACTIVE_SHADOW_CLASSES,
        className,
      )}
      style={interactive ? undefined : { boxShadow: CARD_SHADOW }}
      {...rest}
    >
      {children}
    </Tag>
  )
}

// ── STAT TILE ────────────────────────────────────────────────────────────────
// The metric tile: uppercase muted label, big tabular value, optional sub line.
// tone tints only the value (rationed color); default is neutral gray-900.

type Tone = "emerald" | "red" | "blue" | "amber" | "gray"

const STAT_VALUE_TONE: Record<Tone, string> = {
  emerald: "text-emerald-700",
  red: "text-red-700",
  blue: "text-blue-700",
  amber: "text-amber-700",
  gray: "text-gray-900",
}

const STAT_ICON_TONE: Record<Tone, string> = {
  emerald: "text-emerald-500",
  red: "text-red-500",
  blue: "text-blue-500",
  amber: "text-amber-500",
  gray: "text-gray-400",
}

export function StatTile({
  label,
  value,
  sub,
  icon: Icon,
  tone = "gray",
}: {
  label: string
  value: React.ReactNode
  sub?: React.ReactNode
  icon?: LucideIcon
  tone?: Tone
}) {
  // Click-to-reference for the Reakon AI dock: when the value is plain text, the
  // whole tile becomes a data point the assistant can be asked about.
  const aiRef =
    typeof value === "string" || typeof value === "number"
      ? `${label}: ${value}${typeof sub === "string" ? ` (${sub})` : ""}`
      : undefined
  return (
    <div
      className="rounded-2xl bg-white border border-gray-100 px-4 py-4 sm:px-5"
      style={{ boxShadow: CARD_SHADOW }}
      {...(aiRef ? { "data-ai-ref": aiRef, title: "Click to reference in Reakon AI" } : {})}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium uppercase tracking-wide text-gray-500">{label}</p>
        {Icon ? <Icon className={cx("h-4 w-4 flex-shrink-0", STAT_ICON_TONE[tone])} /> : null}
      </div>
      <p className={cx("mt-1.5 text-2xl font-semibold tabular-nums", STAT_VALUE_TONE[tone])}>
        {value}
      </p>
      {sub != null ? <p className="mt-1 text-xs text-gray-400">{sub}</p> : null}
    </div>
  )
}

// ── PILL ─────────────────────────────────────────────────────────────────────
// The CTA pill with a sliding ArrowRight. Renders as a <Link> (href), <button>
// (onClick), or a plain <span> (e.g. inside a parent that is itself the link —
// the arrow still slides via the parent's `group` hover).

const PILL_TONE: Record<Tone, string> = {
  gray: "border-gray-200 bg-white text-gray-700 group-hover:border-gray-300 group-hover:bg-gray-50 group-hover:text-gray-900 hover:border-gray-300 hover:bg-gray-50 hover:text-gray-900",
  emerald:
    "border-emerald-200 bg-white text-emerald-700 group-hover:border-emerald-300 group-hover:bg-emerald-50 group-hover:text-emerald-800 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800",
  red: "border-red-200 bg-white text-red-700 group-hover:border-red-300 group-hover:bg-red-50 group-hover:text-red-800 hover:border-red-300 hover:bg-red-50 hover:text-red-800",
  blue: "border-blue-200 bg-white text-blue-700 group-hover:border-blue-300 group-hover:bg-blue-50 group-hover:text-blue-800 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-800",
  amber:
    "border-amber-200 bg-white text-amber-700 group-hover:border-amber-300 group-hover:bg-amber-50 group-hover:text-amber-800 hover:border-amber-300 hover:bg-amber-50 hover:text-amber-800",
}

export function Pill({
  children,
  href,
  onClick,
  tone = "gray",
}: {
  children: React.ReactNode
  href?: string
  onClick?: () => void
  tone?: Tone
}) {
  const cls = cx(
    "inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-sm font-medium whitespace-nowrap transition-all duration-200",
    PILL_TONE[tone],
  )
  const inner = (
    <>
      {children}
      <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
    </>
  )
  if (href) {
    return (
      <Link href={href} className={cls}>
        {inner}
      </Link>
    )
  }
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={cls}>
        {inner}
      </button>
    )
  }
  return <span className={cls}>{inner}</span>
}

// ── SECTION HEAD ─────────────────────────────────────────────────────────────
// Section header row: title + optional count pill on the left, right-aligned
// action, optional one-line subtitle beneath.

export function SectionHead({
  title,
  count,
  action,
  subtitle,
}: {
  title: string
  count?: number
  action?: React.ReactNode
  subtitle?: string
}) {
  return (
    <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
      <div className="min-w-0">
        <div className="flex items-center gap-2.5">
          <h2 className="text-lg font-semibold text-gray-900">{title}</h2>
          {count != null ? (
            <span className="inline-flex h-6 min-w-[1.5rem] items-center justify-center rounded-full bg-gray-900 px-2 text-xs font-semibold text-white">
              {count}
            </span>
          ) : null}
        </div>
        {subtitle ? <p className="mt-1 text-sm text-gray-500">{subtitle}</p> : null}
      </div>
      {action ? <div className="flex-shrink-0">{action}</div> : null}
    </div>
  )
}

// ── GRADIENT PANEL ───────────────────────────────────────────────────────────
// The gradient hero surface: tinted br-gradient, soft corner glow, ringed icon
// tile. The single headline element of a page. `tone` rations the color.

type PanelTone = "emerald" | "red" | "blue" | "amber"

const PANEL_TONE: Record<
  PanelTone,
  { border: string; from: string; via: string; glow: string; tile: string; ring: string; icon: string }
> = {
  emerald: {
    border: "border-emerald-100",
    from: "from-emerald-50",
    via: "via-emerald-50/50",
    glow: "bg-emerald-300/20",
    tile: "bg-emerald-100",
    ring: "ring-emerald-200/60",
    icon: "text-emerald-600",
  },
  red: {
    border: "border-red-100",
    from: "from-red-50",
    via: "via-red-50/50",
    glow: "bg-red-300/15",
    tile: "bg-red-100",
    ring: "ring-red-200/60",
    icon: "text-red-600",
  },
  blue: {
    border: "border-blue-100",
    from: "from-blue-50",
    via: "via-blue-50/50",
    glow: "bg-blue-300/20",
    tile: "bg-blue-100",
    ring: "ring-blue-200/60",
    icon: "text-blue-600",
  },
  amber: {
    border: "border-amber-100",
    from: "from-amber-50",
    via: "via-amber-50/50",
    glow: "bg-amber-300/20",
    tile: "bg-amber-100",
    ring: "ring-amber-200/60",
    icon: "text-amber-600",
  },
}

export function GradientPanel({
  tone,
  icon: Icon,
  children,
  className,
}: {
  tone: PanelTone
  icon: LucideIcon
  children: React.ReactNode
  className?: string
}) {
  const t = PANEL_TONE[tone]
  return (
    <div
      className={cx(
        "relative overflow-hidden rounded-3xl border bg-gradient-to-br to-white px-5 py-5 sm:px-7 sm:py-6",
        t.border,
        t.from,
        t.via,
        className,
      )}
      style={{ boxShadow: CARD_SHADOW }}
    >
      <span
        className={cx(
          "pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full blur-3xl",
          t.glow,
        )}
        aria-hidden="true"
      />
      <div className="relative flex items-start gap-3 sm:gap-4">
        <span
          className={cx(
            "flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-2xl ring-1",
            t.tile,
            t.ring,
          )}
        >
          <Icon className={cx("h-6 w-6", t.icon)} />
        </span>
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  )
}

// ── COUNT UP ─────────────────────────────────────────────────────────────────
// The ONE hero figure per page eases 0 → value over ~700ms (ease-out cubic),
// tabular-nums, respects prefers-reduced-motion by jumping straight to value.
// "use client" lives in CountUp.tsx so this module stays server-default.

export { CountUp } from "./CountUp"
