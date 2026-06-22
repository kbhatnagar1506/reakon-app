// GST connector composition root. Callers import only from here.
//
//   import { getProvider } from "@/lib/gst"
//   const gst = getProvider()
//   const r = await gst.searchGstin("29AAAAA0000A1Z5")
//
// Server-only: never import this from a "use client" module. All consuming routes
// must pin `export const runtime = "nodejs"` (undici ProxyAgent + node:crypto).

import type { GstProvider } from "@/lib/gst/types"
import { WhiteBooksProvider, deriveStateCd } from "@/lib/gst/whitebooks"

let _provider: GstProvider | null = null

export function getProvider(): GstProvider {
  if (_provider) return _provider
  const name = process.env.GST_PROVIDER ?? "whitebooks"
  switch (name) {
    case "whitebooks":
      _provider = new WhiteBooksProvider()
      return _provider
    default:
      throw new Error(`Unknown GST_PROVIDER: ${name}`)
  }
}

export { deriveStateCd }
export { GstError } from "@/lib/gst/errors"
export type {
  GstProvider,
  TaxpayerContext,
  TaxpayerSearchResult,
  GstinStatus,
  AuthRequestResult,
  AuthSession,
  Gstr2bPage,
  Gen2bHandle,
  Gen2bStatus,
  Gstr2aSection,
  Gstr1Section,
  ImsSection,
  ImsInvoiceList,
  ImsCount,
  ImsSaveRecord,
  ImsSaveHandle,
  ImsStatusResult,
  ImsActionCode,
} from "@/lib/gst/types"
export { IMS_SECTIONS } from "@/lib/gst/types"
