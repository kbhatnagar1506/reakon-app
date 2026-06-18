import Link from "next/link"
import Image from "next/image"
import { ArrowLeft } from "lucide-react"

export const metadata = {
  title: "Terms of Service — Reakon",
  description: "Reakon Terms of Service",
}

export default function TermsPage() {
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
          <h1 className="text-4xl font-semibold text-black mb-3">Terms of Service</h1>
          <div className="flex flex-wrap gap-4 text-sm text-gray-500">
            <span>Version 1.0 — Pre-launch</span>
            <span>·</span>
            <span>Governing law: Laws of India</span>
            <span>·</span>
            <span>Jurisdiction: Courts at Gurgaon, Haryana</span>
          </div>
        </div>

        <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 mb-10 text-sm text-amber-800">
          <p className="font-semibold mb-1">Important — Read Before Use</p>
          <p>
            These documents are drafted based on Indian law as of June 2026. They do not constitute legal advice and
            must not be used as-is with paying customers. Before going live, have a qualified Indian tech/startup
            lawyer review: (1) GST data handling provisions, (2) WhiteBooks API integration clauses, (3) liability
            limitation sections, and (4) WhatsApp/Twilio data processing disclosures. All text in [SQUARE BRACKETS]
            must be replaced with your real registered details before publication.
          </p>
        </div>

        <div className="prose prose-gray max-w-none space-y-10 text-[15px] leading-relaxed text-gray-700">

          <Section num="1" title="About These Terms">
            <p>
              These Terms of Service ("Terms") constitute a legally binding agreement between you ("User," "you," or
              "your") and [REAKON REGISTERED ENTITY NAME, registered address, Gurgaon, Haryana] ("Reakon," "we," "us,"
              or "our") governing your access to and use of the Reakon platform, including our WhatsApp-based
              interface, web dashboard, APIs, and all related services (collectively, the "Services").
            </p>
            <p>
              By accessing or using the Services — including by sending a bill to our WhatsApp number, creating an
              account, or clicking "I Agree" on our login page — you confirm that you have read, understood, and agree
              to be bound by these Terms. If you do not agree, do not use the Services.
            </p>
            <p>
              If you are accessing the Services on behalf of a business, you represent that you have the authority to
              bind that business to these Terms, and "you" includes that business.
            </p>
          </Section>

          <Section num="2" title="What Reakon Is and Does">
            <p>
              Reakon is a technology platform that helps Indian businesses manage their GST input data, identify and
              protect eligible Input Tax Credit (ITC), and collect outstanding receivables. We do this by:
            </p>
            <ul>
              <li>Receiving purchase bills and documents via WhatsApp and other channels.</li>
              <li>Extracting, validating, and structuring invoice data using AI (powered by Anthropic Claude API).</li>
              <li>
                Connecting to the GST portal via WhiteBooks (BVM IT Consulting Services India Private Limited), our licensed GST Suvidha Provider
                (GSP), to fetch GSTR-2A, GSTR-2B, and taxpayer data.
              </li>
              <li>Reconciling your purchase data against your GSTR-2B and surfacing ITC at risk.</li>
              <li>Sending payment reminders to your customers on your behalf via WhatsApp (Twilio WhatsApp Business Platform).</li>
            </ul>
            <Callout>
              Reakon is a technology intermediary only. We are not a Chartered Accountant, tax advisor, or legal
              professional. We do not file any GST return, ITR, or any government submission on your behalf. Nothing
              in our Services constitutes tax advice or legal advice.
            </Callout>
          </Section>

          <Section num="3" title="Eligibility">
            <p>To use Reakon, you must:</p>
            <ul>
              <li>Be at least 18 years of age.</li>
              <li>Be a registered business or act as an authorised representative of a registered business.</li>
              <li>Have a valid GSTIN or act on behalf of a GSTIN holder.</li>
              <li>Comply with all applicable Indian laws including the CGST Act, 2017 and the DPDP Act, 2023.</li>
            </ul>
            <p>
              Reakon is not designed for and does not serve individual consumers in a personal capacity. Our Services
              are for GST-registered businesses only.
            </p>
          </Section>

          <Section num="4" title="Accounts and Access">
            <SubSection title="4.1 Registration">
              You must create an account to access the full Services. You agree to provide accurate, current, and
              complete information during registration and to keep it updated.
            </SubSection>
            <SubSection title="4.2 Account Security">
              You are responsible for maintaining the confidentiality of your login credentials and for all activity
              under your account. Notify us immediately at{" "}
              <a href="mailto:krishna@reakon.in" className="text-black underline">krishna@reakon.in</a>{" "}
              if you suspect unauthorised access. Reakon is not liable for losses arising from unauthorised use where
              you failed to maintain credential security.
            </SubSection>
            <SubSection title="4.3 WhatsApp Access">
              Our WhatsApp-based interface is provided through the Twilio WhatsApp Business Platform. When you use
              this interface, your account is linked to your registered WhatsApp number. You are responsible for
              ensuring only authorised persons use that number to interact with our Services.
            </SubSection>
            <SubSection title="4.4 CA and Firm Access">
              If you are a CA or accounting firm using Reakon on behalf of clients, you represent that: (a) you have
              obtained all necessary authorisations from each client; (b) you hold a valid Certificate of Practice
              from ICAI; and (c) your use complies with your professional obligations under ICAI.
            </SubSection>
          </Section>

          <Section num="5" title="GST Portal Access, WhiteBooks, and Consent">
            <SubSection title="5.1 Our GSP Partner">
              We access your GST data exclusively through WhiteBooks, operated by BVM IT Consulting Services India Private Limited, a licensed
              GSP empanelled by GSTN.
            </SubSection>
            <SubSection title="5.2 What We Access">
              Via WhiteBooks, we access: GSTR-2A (real-time vendor filing data, 1st–13th of each month), GSTR-2B
              (static ITC statement, generated on the 14th), and taxpayer/GSTIN verification data for your vendors.
            </SubSection>
            <SubSection title="5.3 Your Consent and Control">
              To enable GST data access, you must grant API access on the GST portal by selecting &quot;BVM IT Consulting Services India Private Limited&quot;
              as your authorised GSP (this is WhiteBooks&apos; registered GSP name on the government portal). You retain full control and may revoke this access at any time
              directly on gst.gov.in. We do not retain your GSTN login credentials.
            </SubSection>
            <SubSection title="5.4 Scope Limitation">
              We access your GST data solely to provide the Services. We do not use your GST data for advertising,
              sale to data brokers, or credit underwriting without your explicit additional consent.
            </SubSection>
            <SubSection title="5.5 GSTN Availability Disclaimer">
              Reakon is not responsible for delays or data unavailability caused by GSTN system downtime or WhiteBooks
              API outages — which are outside our control. The GSTN portal frequently experiences slowdowns around
              the 13th and 20th of each month.
            </SubSection>
          </Section>

          <Section num="6" title="WhatsApp and Messaging">
            <SubSection title="6.1 WhatsApp Business Platform">
              Our WhatsApp service operates on Meta's WhatsApp Business Platform via the Twilio API. By sending
              messages to our WhatsApp number, you consent to receiving automated responses, document extraction
              confirmations, ITC alerts, monthly money summaries, and document requests via WhatsApp.
            </SubSection>
            <SubSection title="6.2 Template Messages">
              We may send pre-approved WhatsApp Business template messages outside the 24-hour conversation window.
              You may opt out at any time by sending "STOP" to our WhatsApp number.
            </SubSection>
            <SubSection title="6.3 Media You Send">
              When you forward bills or invoices to our WhatsApp number: (a) you confirm these documents belong to
              your business; (b) images are subject to a 5MB size limit and documents to a 16MB limit; (c) do not
              send personal documents unrelated to your business.
            </SubSection>
            <SubSection title="6.4 Payment Reminders to Your Customers">
              By activating the receivables chasing feature, you confirm: (a) you have a legitimate outstanding
              invoice against each customer whose number you provide; (b) the phone numbers are obtained lawfully;
              and (c) you bear sole responsibility for any dispute arising from these reminders.
            </SubSection>
          </Section>

          <Section num="7" title="Your Data — Ownership, Accuracy, and Responsibility">
            <SubSection title="7.1 Your Data Is Yours">
              All invoice data, GST data, and business information you provide remains your property at all times.
              Reakon claims no ownership over your data.
            </SubSection>
            <SubSection title="7.2 Our Role Under DPDP Act, 2023">
              For personal data of your representatives: Reakon is the Data Fiduciary. For your business data
              processed on your instructions: Reakon acts as a Data Processor, and you are the Data Fiduciary
              responsible for the lawfulness of the underlying processing.
            </SubSection>
            <SubSection title="7.3 Accuracy">
              You are solely responsible for the accuracy and completeness of bills and data you submit. We are not
              liable for incorrect ITC calculations resulting from data you provided.
            </SubSection>
            <SubSection title="7.4 Data Export">
              You may request a complete export of all your data at any time by contacting{" "}
              <a href="mailto:krishna@reakon.in" className="text-black underline">krishna@reakon.in</a>.
              We will provide it in machine-readable format within 15 business days.
            </SubSection>
          </Section>

          <Section num="8" title="What Reakon Does Not Do — Critical Limitations">
            <Callout>Read these limitations carefully. They define the boundaries of our service.</Callout>
            <SubSection title="8.1 No Tax Advice">
              Our outputs are technology outputs for your reference and your CA's review — not legal, tax, or
              financial advice. Always have your CA verify before filing.
            </SubSection>
            <SubSection title="8.2 No Filing">
              Reakon does not file any GST return, ITR, or any government submission. Your CA or authorised
              signatory files all returns.
            </SubSection>
            <SubSection title="8.3 No Completeness Guarantee">
              We can only process data we can see. We cannot detect ITC leakages from cash purchases with no bank
              trace, bills never forwarded to us, or malformed government portal data.
            </SubSection>
            <SubSection title="8.4 No Financial Services">
              Reakon does not provide lending, credit, investment, or financial planning services. Future features
              involving financing will require separate consent flows and applicable RBI compliance.
            </SubSection>
            <SubSection title="8.5 AI Accuracy">
              Our AI extracts invoice fields with high accuracy but is not perfect. Handwritten invoices,
              poor-quality images, and unusual formats may produce extraction errors. Always verify extracted data.
            </SubSection>
          </Section>

          <Section num="9" title="Fees and Payment">
            <SubSection title="9.1 Subscription">
              Reakon is a paid subscription service. Current fees are listed on our pricing page. Fees are charged
              monthly in advance.
            </SubSection>
            <SubSection title="9.2 GST on Fees">
              Our fees are exclusive of GST. GST at the prevailing rate (currently 18%) will be added to your
              invoice. We will issue a valid GST invoice for each billing cycle.
            </SubSection>
            <SubSection title="9.3 Refund Policy">
              Fees are non-refundable except where required under applicable Indian consumer protection law. If you
              cancel, access continues until the end of the current billing period.
            </SubSection>
            <SubSection title="9.4 Late Payment">
              If payment remains outstanding after 7 days, we may suspend access. We reserve the right to charge
              interest on overdue amounts at 18% per annum from the due date.
            </SubSection>
            <SubSection title="9.5 Price Changes">
              We may change fees on 30 days' written notice by email. Continued use after the effective date
              constitutes acceptance.
            </SubSection>
          </Section>

          <Section num="10" title="Acceptable Use">
            <p>You agree not to:</p>
            <ul>
              <li>Use the Services for any unlawful purpose including tax evasion, money laundering, fraud, or fabrication of GST records.</li>
              <li>Upload documents that are forged, fabricated, or relate to transactions that did not occur.</li>
              <li>Attempt to gain unauthorised access to any other user's data or our backend systems.</li>
              <li>Reverse-engineer, decompile, or attempt to extract source code from our software.</li>
              <li>Use the Services to process data belonging to any third party without their explicit authorisation.</li>
              <li>Scrape or systematically extract data using automated tools beyond normal use.</li>
              <li>Circumvent, disable, or tamper with any security features.</li>
            </ul>
            <p>
              Violations may result in immediate suspension or termination without refund, and may be reported to
              GSTN, ICAI, or other relevant authorities.
            </p>
          </Section>

          <Section num="11" title="Intellectual Property">
            <SubSection title="11.1 Our IP">
              All software, AI models, design, content, brand elements, trademarks, and technology underlying
              Reakon are our intellectual property. Nothing in these Terms grants you any rights in our IP.
            </SubSection>
            <SubSection title="11.2 Your Licence to Us">
              By uploading bills and data, you grant Reakon a limited, non-exclusive, royalty-free licence to
              process, store, and use that data solely to provide the Services to you. We do not use your
              identifiable business data to train AI models without your explicit written consent.
            </SubSection>
          </Section>

          <Section num="12" title="Limitation of Liability">
            <SubSection title="12.1 No Consequential Damages">
              To the maximum extent permitted by applicable Indian law, Reakon is not liable for any indirect,
              incidental, consequential, special, or punitive damages — including lost profits, lost GST credit,
              missed ITC claims, or business interruption.
            </SubSection>
            <SubSection title="12.2 Cap on Liability">
              Our total aggregate liability shall not exceed the total fees paid by you in the three months
              immediately preceding the event giving rise to the claim.
            </SubSection>
            <SubSection title="12.3 GSTN and WhiteBooks Downtime">
              We are not liable for any loss of ITC or data inaccuracies caused by GSTN system unavailability or
              WhiteBooks API downtime.
            </SubSection>
          </Section>

          <Section num="13" title="Dispute Resolution and Governing Law">
            <SubSection title="13.1 Governing Law">
              These Terms are governed by and construed in accordance with the laws of India.
            </SubSection>
            <SubSection title="13.2 Jurisdiction">
              Any disputes arising from these Terms or the Services shall be subject to the exclusive jurisdiction
              of the courts at Gurgaon, Haryana, India.
            </SubSection>
            <SubSection title="13.3 Pre-Litigation Resolution">
              Before initiating legal proceedings, you agree to notify us in writing at{" "}
              <a href="mailto:krishna@reakon.in" className="text-black underline">krishna@reakon.in</a>{" "}
              describing the dispute in detail. We will attempt to resolve it in good faith within 30 days.
            </SubSection>
          </Section>

          <Section num="14" title="Contact and Grievance Officer">
            <InfoTable rows={[
              ["Registered name", "[REAKON ENTITY NAME]"],
              ["Registered address", "[ADDRESS], Gurgaon, Haryana — [PIN CODE]"],
              ["CIN", "[COMPANY IDENTIFICATION NUMBER]"],
              ["GSTIN", "[REAKON GSTIN]"],
              ["Support email", "krishna@reakon.in"],
              ["Phone", "+91 98102 22569"],
            ]} />
            <p className="mt-4 text-sm font-semibold text-gray-800">Grievance Officer</p>
            <InfoTable rows={[
              ["Name", "Krishna Bhatnagar"],
              ["Designation", "Grievance Officer"],
              ["Email", "krishna@reakon.in"],
              ["Phone", "+91 98102 22569"],
              ["Hours", "Monday to Friday, 10:00 AM – 6:00 PM IST"],
              ["Response time", "15 business days"],
            ]} />
          </Section>

        </div>

        <div className="mt-12 pt-8 border-t border-gray-100 flex items-center justify-between text-sm text-gray-400">
          <span>© 2025 Reakon. All rights reserved.</span>
          <Link href="/privacy" className="hover:text-black transition-colors">Privacy Policy →</Link>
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
      <p>{children}</p>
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
