import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  CreditCard,
  RefreshCcw,
  CheckCircle2,
  Clock,
  ShieldCheck,
  Mail
} from 'lucide-react';
import { siteConfig } from '../../config/site';
import { BrandLogo } from '../../shared/ui/BrandLogo';

/** Refund, Cancellation & Billing Policy Page compliant with Razorpay, Stripe & RBI payment regulations. */
export default function RefundPolicyPage() {
  const lastUpdated = 'November 11, 2026';

  return (
    <div className="min-h-screen bg-[#FDFCF7] text-[#0D0D0C] selection:bg-[#C8F031] selection:text-[#0D0D0C]">
      {/* Top Navbar */}
      <header className="sticky top-0 z-40 bg-[#FDFCF7]/90 backdrop-blur-md border-b border-[#DCD8CB]">
        <div className="max-w-5xl mx-auto px-6 h-16 flex items-center justify-between">
          <Link to="/" className="inline-flex group">
            <BrandLogo size="sm" />
          </Link>
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-xs font-mono font-medium text-[#6B675C] hover:text-[#0D0D0C] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Return to App</span>
          </Link>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-4xl mx-auto px-6 py-12 lg:py-16">
        <div className="mb-10 pb-8 border-b border-[#DCD8CB]">
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded bg-[#F3F1EA] border border-[#DCD8CB] text-[11px] font-mono font-bold uppercase tracking-wider text-[#1F5A3A] mb-4">
            <CreditCard className="w-3.5 h-3.5" />
            <span>Billing & Merchant Compliance</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight font-sans text-[#0D0D0C] mb-3">
            Refund & Cancellation Policy
          </h1>
          <p className="text-xs font-mono text-[#6B675C]">
            Effective Date: {lastUpdated} · Applies to {siteConfig.company} ({siteConfig.url})
          </p>
        </div>

        <article className="prose prose-sm max-w-none space-y-8 font-sans text-[#3A3832] leading-relaxed">
          <section className="space-y-3">
            <h2 className="text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#1F5A3A]" />
              <span>1. Digital Service Delivery & Activation</span>
            </h2>
            <p className="text-sm">
              {siteConfig.name} is a cloud-based SaaS platform providing real-time MCP server schema drift monitoring and AI agent governance. No physical goods are shipped. Upon verified payment via Razorpay, Stripe, or manual UPI UTR verification, subscription tier upgrades (Developer, Team, Pro, or Enterprise) are activated digitally on your registered workspace account.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
              <RefreshCcw className="w-4 h-4 text-[#1F5A3A]" />
              <span>2. 7-Day Satisfaction & Refund Guarantee</span>
            </h2>
            <p className="text-sm">
              We offer a transparent <strong>7-day refund window</strong> on initial subscription upgrades:
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-xs font-mono">
              <li>
                <strong>First-Time Upgrades:</strong> If {siteConfig.name} does not meet your engineering team&apos;s requirements within 7 calendar days of your initial purchase, you may request a 100% full refund.
              </li>
              <li>
                <strong>Duplicate or Accidental Charges:</strong> Any accidental duplicate payment or double-debited UPI/Card transaction is eligible for an immediate 100% refund upon providing the transaction reference/UTR ID.
              </li>
              <li>
                <strong>Annual Plans:</strong> Annual subscriptions cancelled after the 7-day window are eligible for a pro-rated credit or remain active through the remainder of the paid billing cycle.
              </li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#1F5A3A]" />
              <span>3. Cancellation Policy</span>
            </h2>
            <p className="text-sm">
              You may cancel or downgrade your subscription at any time directly from your Workspace Settings or by emailing our billing desk. Upon cancellation, your account will retain access to paid tier capacities until the end of the current billing period, after which it automatically transitions to the Free tier without deleting your primary project baseline.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#1F5A3A]" />
              <span>4. Refund Processing Timeline</span>
            </h2>
            <p className="text-sm">
              Approved refunds are initiated within <strong>24–48 hours</strong> of verification and credited back to the original payment method (UPI VPA, Credit/Debit Card, or NetBanking) within <strong>5 to 7 business days</strong> depending on banking partner settlement schedules.
            </p>
          </section>

          <section className="space-y-3 pb-8 border-b border-[#DCD8CB]">
            <h2 className="text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
              <Mail className="w-4 h-4 text-[#1F5A3A]" />
              <span>5. Billing Support & Grievance Redressal Officer</span>
            </h2>
            <p className="text-sm">
              To request a refund, report an unauthorized charge, or verify a UPI UTR reference, contact our Billing & Grievance Officer with your registered email and Order ID (<code className="bg-[#F3F1EA] px-1 py-0.5 rounded font-mono text-xs">ORD_xxx</code>):
            </p>
            <div className="p-4 rounded-lg bg-[#F3F1EA] border border-[#DCD8CB] font-mono text-xs space-y-1">
              <div><strong>Entity:</strong> {siteConfig.company}</div>
              <div>
                <strong>Billing & Grievance Email:</strong>{' '}
                <a href={`mailto:${siteConfig.supportEmail}`} className="text-[#1F5A3A] underline">
                  {siteConfig.supportEmail}
                </a>
              </div>
              <div><strong>Resolution SLA:</strong> Within 24–48 Business Hours</div>
            </div>
          </section>
        </article>
      </main>
    </div>
  );
}
