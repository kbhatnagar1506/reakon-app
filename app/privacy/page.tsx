import Link from "next/link"
import Image from "next/image"
import { ArrowLeft } from "lucide-react"

export const metadata = {
  title: "Privacy Policy — Reakon",
  description: "Reakon Privacy Policy — DPDP Act 2023 Compliant",
}

export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-white font-sans">
      <header className="sticky top-0 z-10 bg-white border-b border-gray-100 px-6 py-2 flex items-center gap-4">
        <Link href="/" className="flex items-center gap-2 text-sm text-gray-500 hover:text-black transition-colors">
          <ArrowLeft className="w-4 h-4" />
          Back to Login
        </Link>
        <div className="h-4 w-px bg-gray-200" />
        <Image src="/reakon-logo-black.png" alt="Reakon" width={110} height={32} className="object-contain" />
      </header>

      <main className="max-w-3xl mx-auto px-6 py-12">
        <div className="mb-10">
          <p className="text-xs font-semibold uppercase tracking-widest text-gray-400 mb-2">Legal</p>
          <h1 className="text-4xl font-semibold text-black mb-3">Privacy Policy</h1>
          <div className="flex flex-wrap gap-4 text-sm text-gray-500">
            <span>Version 1.0 — Pre-launch</span>
            <span>·</span>
            <span>DPDP Act 2023 + DPDP Rules 2025 Compliant</span>
            <span>·</span>
            <span>Compliance deadline: 13 May 2027</span>
          </div>
        </div>

        <div className="prose prose-gray max-w-none space-y-10 text-[15px] leading-relaxed text-gray-700">

          <Section num="1" title="Our Commitment">
            <p>
              Reakon is committed to protecting the privacy and security of your personal and business data. This
              Privacy Policy explains what data we collect, why we collect it, how we protect it, and what rights
              you have — in plain language.
            </p>
            <p>
              We operate as a Data Fiduciary under India's Digital Personal Data Protection Act, 2023 (DPDP Act)
              and the DPDP Rules, 2025 (notified 13 November 2025). We are committed to full compliance by the
              13 May 2027 regulatory deadline and are implementing all requirements ahead of schedule.
            </p>
          </Section>

          <Section num="2" title="What Data We Collect and Why">
            <p>We collect only what we genuinely need. Nothing more.</p>

            <DataTable rows={[
              {
                label: "A. Account and Identity Data",
                what: "Name, business name, email, WhatsApp number, GSTIN, business address, CA firm name (if applicable).",
                why: "Create and manage your account, verify identity, communicate service updates, connect to GST portal.",
                retention: "Duration of account + 3 years after termination, or as required by law.",
              },
              {
                label: "B. Invoice and Financial Data",
                what: "Purchase bill images/PDFs, extracted invoice fields (vendor name, GSTIN, invoice number, date, amounts, HSN codes, tax rates, place of supply).",
                why: "Build your purchase register, validate GST compliance, perform ITC reconciliation, surface money owed to you.",
                retention: "Duration of account + 7 years post-termination (required under CGST Act Section 36).",
              },
              {
                label: "C. GST Portal Data (via WhiteBooks)",
                what: "GSTR-2A (real-time vendor filing data), GSTR-2B (static ITC statement), GSTIN verification data for your vendors.",
                why: "Reconcile your purchases against government records, identify your ITC position.",
                retention: "Duration of account + 7 years (consistent with CGST Act requirements).",
              },
              {
                label: "D. Usage and Technical Data",
                what: "IP address, device type, browser, access logs, feature usage patterns, error logs.",
                why: "Maintain security, troubleshoot, improve the platform, detect fraudulent use.",
                retention: "12 months from collection.",
              },
              {
                label: "E. Communications Data",
                what: "Messages sent to and from our WhatsApp number, emails to our support team.",
                why: "Provide support, maintain conversation history for context, improve product.",
                retention: "3 years from collection.",
              },
              {
                label: "F. Customer Contact Data (Receivables Feature)",
                what: "Names and WhatsApp/phone numbers of your customers provided for payment reminders.",
                why: "Send payment reminders on your behalf.",
                retention: "Deleted within 30 days of your request or account termination, whichever is earlier.",
              },
            ]} />
          </Section>

          <Section num="3" title="Legal Basis for Processing">
            <p>Under the DPDP Act, 2023, we process your data on the following legal bases:</p>
            <div className="space-y-4 mt-2">
              <BasisCard title="Consent" description="For all data processing not strictly necessary to deliver core Services — including marketing communications, optional product features, and third-party integrations. You may withdraw consent at any time." />
              <BasisCard title="Contractual Necessity" description="Processing your invoice data, GST data, and account data is strictly necessary to deliver the Services you subscribed to. Without this processing, we cannot provide the Services." />
              <BasisCard title="Legitimate Use" description="For fraud prevention, security monitoring, and legal compliance, we may process certain data under the DPDP Act's legitimate use provisions where explicit consent is not required." />
            </div>
          </Section>

          <Section num="4" title="How We Use Your Data">
            <p>We use your data only for:</p>
            <ul>
              <li>Providing core Services: ITC reconciliation, receivables chasing, monthly money summaries, ITC-at-risk alerts.</li>
              <li>Communicating with you about your account, ITC position, deadlines, and important service alerts.</li>
              <li>Improving AI extraction accuracy using anonymised, aggregated, non-identifiable data only — never your identifiable data.</li>
              <li>Detecting and preventing fraud, abuse, and security incidents.</li>
              <li>Complying with legal obligations, including responding to lawful government requests.</li>
              <li>With your explicit additional consent: offering future features such as working-capital financing or credit scoring.</li>
            </ul>
            <Callout>We do not use your data for third-party advertising. We do not sell your data under any circumstances.</Callout>
          </Section>

          <Section num="5" title="WhiteBooks Integration — Data Flows">
            <p>
              We use WhiteBooks (operated by BVM IT Consulting Services India Private Limited) as our exclusive GSP for all GST portal
              connectivity. Here is exactly how data flows:
            </p>
            <div className="space-y-3 mt-3">
              <div className="bg-gray-50 rounded-lg p-4">
                <p className="font-medium text-gray-900 text-sm mb-1">Outbound (us → WhiteBooks)</p>
                <p className="text-sm">Your GSTIN and portal-authorised credentials to authenticate requests. Tax period for which GSTR-2A/2B is requested.</p>
              </div>
              <div className="bg-gray-50 rounded-lg p-4">
                <p className="font-medium text-gray-900 text-sm mb-1">Inbound (WhiteBooks → us)</p>
                <p className="text-sm">GSTR-2A, GSTR-2B, and taxpayer details for vendor GSTINs. This data is not used for any other purpose.</p>
              </div>
            </div>
          </Section>

          <Section num="6" title="How We Share Your Data">
            <Callout>We never sell your data. We never share it for advertising.</Callout>
            <div className="space-y-4 mt-3">
              {[
                {
                  party: "WhiteBooks / BVM IT Consulting Services India Private Limited",
                  purpose: "To fetch GSTR-2A, GSTR-2B, and taxpayer data from GSTN on your behalf. They are our licensed data processor for GST connectivity.",
                },
                {
                  party: "Twilio / Meta (WhatsApp)",
                  purpose: "Message content and phone numbers exchanged via our WhatsApp Business interface. We limit what we share to what is operationally necessary for message delivery.",
                },
                {
                  party: "Cloud Infrastructure",
                  purpose: "We host on [AWS Mumbai / GCP Mumbai Region]. All data is stored on servers physically in India.",
                },
                {
                  party: "AI Processing (Anthropic)",
                  purpose: "Invoice images/PDFs are sent to the Anthropic Claude API for field extraction. We do not send your GSTIN, business name, or personally identifying information in AI requests. Anthropic does not use your data to train their models.",
                },
                {
                  party: "Legal Requirements",
                  purpose: "We may disclose your data if required by a valid court order, applicable law, or a direction from a competent government authority. We will notify you to the extent the law allows.",
                },
              ].map((item) => (
                <div key={item.party} className="border border-gray-100 rounded-lg p-4">
                  <p className="font-medium text-gray-900 text-sm mb-1">{item.party}</p>
                  <p className="text-sm">{item.purpose}</p>
                </div>
              ))}
            </div>
          </Section>

          <Section num="7" title="Data Storage and Security">
            <SubSection title="Storage Location">
              All invoice data, GST data, and personal data is stored on servers physically located within India (Mumbai region).
              We do not transfer your financial or GST data outside India.
            </SubSection>
            <SubSection title="Technical Security Measures">
              <ul className="mt-2 space-y-1">
                <li>Encryption in transit: TLS 1.3 for all data transmissions.</li>
                <li>Encryption at rest: AES-256 for all stored invoice and financial data.</li>
                <li>Role-based access controls with minimum necessary access principle.</li>
                <li>Two-factor authentication required for all internal system access.</li>
                <li>Regular security audits and annual penetration testing by an independent firm.</li>
                <li>Data minimisation: we process only what is strictly necessary.</li>
              </ul>
            </SubSection>
            <SubSection title="Breach Notification">
              In the event of a personal data breach, we will notify the Data Protection Board of India and
              affected users within the timelines prescribed under the DPDP Rules, 2025.
            </SubSection>
          </Section>

          <Section num="8" title="GST Data — Special Confidentiality">
            <p>GST data carries specific legal confidentiality protections under the CGST Act, 2017. We:</p>
            <ul>
              <li>Access GSTR data exclusively to reconcile your input register and identify your ITC position — never for any other purpose.</li>
              <li>Do not share GSTR data with any financial institution, lender, credit bureau, or insurer without your explicit consent.</li>
              <li>Do not share GSTR data with your vendors, customers, or any other business entity.</li>
              <li>Do not use GSTR data for automated credit-scoring without a separate, explicit consent flow.</li>
            </ul>
          </Section>

          <Section num="9" title="Your Rights Under the DPDP Act, 2023">
            <div className="space-y-3">
              {[
                { right: "Right to Access", desc: "Request a summary of personal data we hold about you and how we process it. We respond within 15 business days." },
                { right: "Right to Correction", desc: "Correct inaccurate or incomplete personal data. Most account data can be updated directly in your account settings." },
                { right: "Right to Erasure", desc: "Request deletion of your personal data, subject to our legal obligation to retain GST and financial records for 7 years under the CGST Act." },
                { right: "Right to Withdraw Consent", desc: "Withdraw consent for any processing based on consent at any time. Withdrawing consent for core processing means we cannot provide the Services." },
                { right: "Right to Grievance Redressal", desc: "Raise a grievance with our Grievance Officer. Unresolved grievances may be escalated to the Data Protection Board of India." },
                { right: "Right to Nominate", desc: "Nominate another individual to exercise your rights in the event of your death or incapacity." },
              ].map((item) => (
                <div key={item.right} className="flex gap-3">
                  <div className="mt-0.5 w-1.5 h-1.5 rounded-full bg-black flex-shrink-0 mt-2" />
                  <div>
                    <span className="font-medium text-gray-900">{item.right}: </span>
                    <span>{item.desc}</span>
                  </div>
                </div>
              ))}
            </div>
            <p className="mt-4 text-sm">
              To exercise any of these rights, email{" "}
              <a href="mailto:krishna@reakon.in" className="text-black underline">krishna@reakon.in</a>{" "}
              with subject "Data Rights Request" and your registered GSTIN or email address.
            </p>
          </Section>

          <Section num="10" title="Contact and Grievance Officer">
            <InfoTable rows={[
              ["Privacy queries", "krishna@reakon.in"],
              ["Grievance Officer", "Krishna Bhatnagar"],
              ["Grievance email", "krishna@reakon.in"],
              ["Phone", "+91 98102 22569"],
              ["Address", "[REAKON ADDRESS], Gurgaon, Haryana"],
              ["Hours", "Monday–Friday, 10:00 AM – 6:00 PM IST"],
              ["Response SLA", "15 business days"],
            ]} />
          </Section>

        </div>

        <div className="mt-12 pt-8 border-t border-gray-100 flex items-center justify-between text-sm text-gray-400">
          <span>© 2025 Reakon. All rights reserved.</span>
          <Link href="/terms" className="hover:text-black transition-colors">Terms of Service →</Link>
        </div>
      </main>
    </div>
  )
}

function Section({ num, title, children }: { num: string; title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="text-lg font-semibold text-black mb-3">
        <span className="text-gray-400 mr-2">{num}.</span>{title}
      </h2>
      <div className="space-y-3">{children}</div>
    </section>
  )
}

function SubSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="font-medium text-gray-900 mb-1">{title}</p>
      <div>{children}</div>
    </div>
  )
}

function Callout({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-gray-50 border-l-2 border-black px-4 py-3 text-sm text-gray-700 rounded-r-lg my-3">
      {children}
    </div>
  )
}

function BasisCard({ title, description }: { title: string; description: string }) {
  return (
    <div className="border border-gray-100 rounded-lg p-4">
      <p className="font-medium text-gray-900 text-sm mb-1">{title}</p>
      <p className="text-sm">{description}</p>
    </div>
  )
}

function InfoTable({ rows }: { rows: [string, string][] }) {
  return (
    <table className="w-full text-sm border-collapse mt-2">
      <tbody>
        {rows.map(([label, value]) => (
          <tr key={label} className="border-b border-gray-100">
            <td className="py-2 pr-4 text-gray-500 font-medium w-40">{label}</td>
            <td className="py-2 text-gray-800">{value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function DataTable({ rows }: { rows: { label: string; what: string; why: string; retention: string }[] }) {
  return (
    <div className="space-y-4 mt-2">
      {rows.map((row) => (
        <div key={row.label} className="border border-gray-100 rounded-lg p-4">
          <p className="font-semibold text-gray-900 text-sm mb-2">{row.label}</p>
          <div className="space-y-1 text-sm">
            <p><span className="text-gray-500 font-medium">What: </span>{row.what}</p>
            <p><span className="text-gray-500 font-medium">Why: </span>{row.why}</p>
            <p><span className="text-gray-500 font-medium">Retention: </span>{row.retention}</p>
          </div>
        </div>
      ))}
    </div>
  )
}
