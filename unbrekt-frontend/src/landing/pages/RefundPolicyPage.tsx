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
import Footer from '../components/Footer';

/** Refund, Cancellation & Billing Policy Page compliant with Razorpay, Stripe & RBI payment regulations. */
export default function RefundPolicyPage() {
  const lastUpdated = 'November 11, 2026';

  return (
    <div className="min-h-screen bg-[#F3F1EA] text-[#0D0D0C] selection:bg-[#C8F031] selection:text-[#0D0D0C] flex flex-col">
      {/* Top Navbar */}
      <header className="sticky top-0 z-40 bg-[#F3F1EA]/85 backdrop-blur-md border-b border-[#DCD8CB]">
        <div className="max-w-7xl mx-auto px-6 h-[62px] flex items-center justify-between">
          <Link to="/" className="inline-flex group">
            <BrandLogo size="md" />
          </Link>
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-[#6B675C] hover:text-[#0D0D0C] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back</span>
          </Link>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-10 lg:py-14">
        <div className="rounded-xl border border-[#DCD8CB] bg-white shadow-sm p-6 sm:p-10">
          <div className="mb-8 pb-6 border-b border-[#DCD8CB]">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-[#E3EFE7] border border-[#1F5A3A]/20 text-[11px] font-mono font-bold uppercase tracking-wider text-[#1F5A3A] mb-4">
              <CreditCard className="w-3.5 h-3.5" />
              <span>Billing &amp; Merchant Compliance</span>
            </div>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight font-sans text-[#0D0D0C] mb-2">
              Refund &amp; Cancellation Policy
            </h1>
            <p className="text-xs font-mono text-[#6B675C]">
              Effective Date: {lastUpdated} · Version 2.1 · Applies to {siteConfig.company} ({siteConfig.url.replace(/^https?:\/\//, '')})
            </p>
          </div>

          <article className="space-y-8 font-sans text-[#3A3832] leading-relaxed">
            <section className="space-y-3">
              <h2 className="text-base sm:text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#1F5A3A]" />
                <span>1. Digital Service Delivery &amp; Activation</span>
              </h2>
              <p className="text-sm text-[#6B675C]">
                {siteConfig.name} is a cloud-based SaaS platform providing automated MCP schema drift detection, CLI snapshot ingestion, deterministic tool-poisoning inspection, and AI agent governance. No physical goods are shipped. Upon verified one-time checkout, opt-in recurring subscription activation (Stripe or Razorpay), or approved UPI UTR verification, tier upgrades (Developer, Team, Pro, or Enterprise) activate digitally on your registered workspace account.
              </p>
            </section>

            <section className="space-y-3">
              <h2 className="text-base sm:text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
                <RefreshCcw className="w-4 h-4 text-[#1F5A3A]" />
                <span>2. 7-Day Satisfaction &amp; Refund Guarantee</span>
              </h2>
              <p className="text-sm text-[#6B675C]">
                We offer a transparent <strong className="text-[#0D0D0C]">7-day refund window</strong> on initial subscription upgrades:
              </p>
              <ul className="list-disc pl-5 space-y-1.5 text-xs font-mono text-[#3A3832]">
                <li>
                  <strong className="text-[#0D0D0C]">First-Time Upgrades:</strong> If {siteConfig.name} does not meet your engineering team&apos;s requirements within 7 calendar days of your initial purchase or first recurring cycle, you may request a 100% full refund.
                </li>
                <li>
                  <strong className="text-[#0D0D0C]">Duplicate or Accidental Charges:</strong> Any accidental duplicate payment or double-debited UPI/Card transaction is eligible for an immediate 100% refund upon providing the transaction reference/UTR ID.
                </li>
                <li>
                  <strong className="text-[#0D0D0C]">Annual Plans:</strong> Annual plans cancelled after the 7-day window remain active through the remainder of the paid billing cycle with zero subsequent renewal charges.
                </li>
              </ul>
            </section>

            <section className="space-y-3">
              <h2 className="text-base sm:text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#1F5A3A]" />
                <span>3. Cancellation &amp; Auto-Renewal Policy</span>
              </h2>
              <p className="text-sm text-[#6B675C]">
                {siteConfig.name} supports two explicit checkout modes: <strong className="text-[#0D0D0C]">One-Time Period Passes</strong> (including all UPI QR purchases), which never renew automatically, and <strong className="text-[#0D0D0C]">Opt-In Auto-Renewing Subscriptions</strong> via Stripe or Razorpay when selected at checkout. If you enable recurring billing, you can click <strong className="text-[#0D0D0C]">Cancel Auto-Renew</strong> anytime inside Account Settings to halt future charges immediately while retaining paid workspace access until the current period ends. You may also contact support with your account email and Order ID (<code className="font-mono text-xs text-[#0D0D0C]">ORD_xxx</code>) for refund reviews within 7 days. Upon expiration or cancellation at period end, workspaces return to the Free tier.
              </p>
            </section>

            <section className="space-y-3">
              <h2 className="text-base sm:text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#1F5A3A]" />
                <span>4. Refund Processing Timeline</span>
              </h2>
              <p className="text-sm text-[#6B675C]">
                Approved refunds are initiated within <strong className="text-[#0D0D0C]">24–48 hours</strong> of verification and credited back to the original payment method (UPI VPA, Credit/Debit Card, or NetBanking) within <strong className="text-[#0D0D0C]">5 to 7 business days</strong> depending on banking partner settlement schedules.
              </p>
            </section>

            <section className="space-y-3 pt-2">
              <h2 className="text-base sm:text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
                <Mail className="w-4 h-4 text-[#1F5A3A]" />
                <span>5. Billing Support &amp; Grievance Redressal Officer</span>
              </h2>
              <p className="text-sm text-[#6B675C]">
                To request a refund, report an unauthorized charge, or verify a UPI UTR reference, contact our Billing &amp; Grievance Officer with your registered email and Order ID (<code className="bg-[#F3F1EA] border border-[#DCD8CB] px-1.5 py-0.5 rounded font-mono text-xs text-[#0D0D0C]">ORD_xxx</code>):
              </p>
              <div className="p-4 rounded-lg bg-[#F3F1EA] border border-[#DCD8CB] font-mono text-xs space-y-1 text-[#0D0D0C]">
                <div><strong>Entity:</strong> {siteConfig.company}</div>
                <div>
                  <strong>Billing &amp; Grievance Email:</strong>{' '}
                  <a href={`mailto:${siteConfig.supportEmail}`} className="text-[#1F5A3A] underline">
                    {siteConfig.supportEmail}
                  </a>
                </div>
                <div><strong>Resolution SLA:</strong> Within 24–48 Business Hours</div>
              </div>
            </section>
          </article>
        </div>
      </main>

      <Footer />
    </div>
  );
}
