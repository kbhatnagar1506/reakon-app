import type React from "react"
import type { Metadata } from "next"
import { Inter } from "next/font/google"
import "./globals.css"

const inter = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-inter",
})

export const metadata: Metadata = {
  title: {
    default: "Reakon — Protect your GST credit",
    template: "%s · Reakon",
  },
  description: "Reakon protects your GST input tax credit — reconciliation, IMS, deadlines and vendor recovery, right from WhatsApp.",
  applicationName: "Reakon",
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en">
      <head>
        <style>{`
html {
  font-family: ${inter.style.fontFamily};
  --font-sans: ${inter.variable};
}
        `}</style>
      </head>
      <body className={inter.variable}>{children}</body>
    </html>
  )
}
