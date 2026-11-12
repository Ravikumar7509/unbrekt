import { Link } from 'react-router-dom';
import { CreditCard, ShieldCheck, RefreshCcw } from 'lucide-react';
import { siteConfig } from '../../config/site';
import NavBar from '../components/NavBar';
import Footer from '../components/Footer';
import PricingSection from '../sections/pricing/PricingSection';

/** Standalone Pricing & Plans page for direct checkout transparency and compliance. */
export default function PricingPage() {
  return (
    <div className="min-h-screen bg-[#F3F1EA] text-[#0D0D0C] selection:bg-[#C8F031] selection:text-[#0D0D0C] flex flex-col">
      <NavBar />

      <main className="flex-1">
        {/* Interactive Pricing Table using H1 for standalone page hierarchy */}
        <PricingSection headingAs="h1" />

        {/* Digital SaaS Product & Billing Transparency Summary */}
        <section className="py-12 sm:py-16 bg-[#F3F1EA]">
          <div className="max-w-7xl mx-auto px-6">
            <div className="rounded-xl border border-[#DCD8CB] bg-white shadow-sm p-6 sm:p-8 space-y-6">
              <div className="border-b border-[#DCD8CB] pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg sm:text-xl font-extrabold tracking-tight font-sans text-[#0D0D0C]">
                    Service Delivery &amp; Billing Policy
                  </h2>
                  <p className="text-xs font-mono text-[#6B675C] mt-1">
                    Transparent subscription activation, payment modes, and cancellation terms for {siteConfig.name}
                  </p>
                </div>
                <Link
                  to="/contact"
                  className="inline-flex items-center justify-center px-4 py-2 rounded-md bg-[#F3F1EA] hover:bg-[#E7E3D5] border border-[#DCD8CB] text-[#0D0D0C] font-mono text-xs font-bold uppercase tracking-wider transition-colors self-start sm:self-auto whitespace-nowrap"
                >
                  Billing &amp; Enterprise Help
                </Link>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-sm text-[#6B675C]">
                <div className="space-y-2">
                  <div className="flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-wider text-[#1F5A3A]">
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                    <span>Instant Digital Delivery</span>
                  </div>
                  <p className="text-xs sm:text-sm leading-relaxed">
                    {siteConfig.name} provides 100% digital cloud SaaS access for AI agent and MCP schema monitoring. No physical goods are shipped; paid quotas activate digitally on your workspace account upon checkout verification.
                  </p>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-wider text-[#1F5A3A]">
                    <CreditCard className="w-4 h-4 shrink-0" />
                    <span>One-Time or Auto-Renew</span>
                  </div>
                  <p className="text-xs sm:text-sm leading-relaxed">
                    Choose between One-Time Period Passes (via Stripe, Razorpay, or verified UPI QR UTR with zero auto-renewal) or Opt-In Auto-Renewing Subscriptions (Stripe or Razorpay) with instant self-serve cancellation inside Settings.
                  </p>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-wider text-[#1F5A3A]">
                    <RefreshCcw className="w-4 h-4 shrink-0" />
                    <span>7-Day Refund Window</span>
                  </div>
                  <p className="text-xs sm:text-sm leading-relaxed">
                    First-time paid upgrades and duplicate charges are eligible for full refund review within 7 calendar days under our{' '}
                    <Link to="/refund-policy" className="text-[#1F5A3A] underline font-medium">
                      Refund &amp; Cancellation Policy
                    </Link>{' '}
                    and{' '}
                    <Link to="/terms" className="text-[#1F5A3A] underline font-medium">
                      Terms &amp; Conditions
                    </Link>
                    .
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}
