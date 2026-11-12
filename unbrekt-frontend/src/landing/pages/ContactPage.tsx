import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Mail, Building2, ShieldCheck, Send } from 'lucide-react';
import { siteConfig } from '../../config/site';
import { api } from '../../shared/lib/api';
import { BrandLogo } from '../../shared/ui/BrandLogo';
import { Button } from '../../shared/ui/Button';
import { TurnstileWidget } from '../../shared/ui/TurnstileWidget';
import { usePublicConfig } from '../../shared/hooks/usePublicConfig';
import { useToast } from '../../shared/ui/useToast';
import Footer from '../components/Footer';

/** Standalone public Contact Us page matching editorial Privacy & Legal page layout. */
export default function ContactPage() {
  const { publicConfig } = usePublicConfig();
  const toast = useToast();
  const supportEmail = publicConfig.supportEmail || siteConfig.supportEmail;
  const domain = siteConfig.url.replace(/^https?:\/\//, '');

  const [submitting, setSubmitting] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);

  const turnstileRequired =
    publicConfig.turnstileEnabled &&
    Boolean(publicConfig.turnstileSiteKey || siteConfig.auth.turnstileSiteKey);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();

    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    const trimmedMessage = message.trim();

    if (!trimmedName) {
      toast.error('Please enter your name.');
      return;
    }
    if (!trimmedEmail) {
      toast.error('Please enter a valid email address.');
      return;
    }
    if (trimmedMessage.length < 5) {
      toast.error('Please enter at least 5 characters in your message.');
      return;
    }
    if (turnstileRequired && !turnstileToken) {
      toast.error('Please complete the Cloudflare security check before sending your message.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api<{ success?: boolean; emailDelivered?: boolean; message?: string }>(
        '/auth/contact',
        {
          method: 'POST',
          body: {
            name: trimmedName,
            email: trimmedEmail,
            message: trimmedMessage,
            ...(turnstileToken ? { turnstileToken } : {})
          }
        }
      );
      toast.success(
        res?.emailDelivered === false
          ? 'Message received and saved for our team to review.'
          : 'Message sent! Our team will respond shortly.'
      );
      setName('');
      setEmail('');
      setMessage('');
      if (turnstileRequired) {
        setTurnstileToken(null);
        setTurnstileResetKey((k) => k + 1);
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to send message. Please email us directly.');
      if (turnstileRequired) {
        setTurnstileToken(null);
        setTurnstileResetKey((k) => k + 1);
      }
    } finally {
      setSubmitting(false);
    }
  };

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
              <Mail className="w-3.5 h-3.5" />
              <span>Official Contact &amp; Inquiries</span>
            </div>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight font-sans text-[#0D0D0C] mb-2">
              Contact Us
            </h1>
            <p className="text-xs font-mono text-[#6B675C]">
              Support, Billing, Security &amp; Enterprise Inquiries · {domain}
            </p>
          </div>

          <article className="space-y-8 font-sans text-[#3A3832] leading-relaxed">
            {/* Section 1: Official Details */}
            <section className="space-y-3">
              <h2 className="text-base sm:text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
                <Building2 className="w-4 h-4 text-[#1F5A3A]" />
                <span>1. Business &amp; Official Contact Information</span>
              </h2>
              <p className="text-sm text-[#6B675C]">
                For account assistance, subscription billing verification, refund grievances, or enterprise onboarding with {siteConfig.name}, please reach our administrative and support office using the verified details below:
              </p>
              <div className="p-4 sm:p-5 rounded-lg bg-[#F3F1EA] border border-[#DCD8CB] font-mono text-xs space-y-1.5 text-[#0D0D0C]">
                <p><strong>Operating Entity:</strong> {siteConfig.company}</p>
                <p>
                  <strong>Support, Billing &amp; Grievance Email:</strong>{' '}
                  <a href={`mailto:${supportEmail}`} className="text-[#1F5A3A] underline">
                    {supportEmail}
                  </a>
                </p>
                {siteConfig.business.phone && (
                  <p>
                    <strong>Telephone:</strong>{' '}
                    <a href={`tel:${siteConfig.business.phone}`} className="text-[#1F5A3A] underline">
                      {siteConfig.business.phone}
                    </a>
                  </p>
                )}
                <p>
                  <strong>Operating Location:</strong>{' '}
                  {siteConfig.business.address || `Online SaaS Operations · ${siteConfig.business.jurisdiction}`}
                </p>
                <p><strong>Support Hours:</strong> Monday – Saturday · 10:00 AM – 7:00 PM IST</p>
                <p><strong>Response SLA:</strong> Within 1–2 business days (24–48 business hours for billing &amp; refund reviews)</p>
              </div>
            </section>

            {/* Section 2: Compliance & Inquiry Guidelines */}
            <section className="space-y-3">
              <h2 className="text-base sm:text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#1F5A3A]" />
                <span>2. How to Route Your Inquiry</span>
              </h2>
              <ul className="list-disc pl-5 space-y-1.5 text-xs font-mono text-[#3A3832]">
                <li>
                  <strong className="text-[#0D0D0C]">Billing, Invoices &amp; Refunds:</strong> Include your registered email address, Order ID (<code className="text-[#0D0D0C]">ORD_xxx</code>), or UPI UTR reference when writing about payments under our{' '}
                  <Link to="/refund-policy" className="text-[#1F5A3A] underline">
                    Refund &amp; Cancellation Policy
                  </Link>.
                </li>
                <li>
                  <strong className="text-[#0D0D0C]">Privacy &amp; Data Deletion:</strong> For GDPR/CCPA export questions or account removal requests, refer to our{' '}
                  <Link to="/privacy" className="text-[#1F5A3A] underline">
                    Privacy Policy
                  </Link>{' '}
                  or email <code className="text-[#0D0D0C]">{supportEmail}</code>.
                </li>
                <li>
                  <strong className="text-[#0D0D0C]">Enterprise &amp; Technical Setup:</strong> Share your organization name, expected MCP endpoints, and whether you prefer cloud monitoring or self-hosted deployment.
                </li>
              </ul>
            </section>

            {/* Section 3: Editorial Message Form */}
            <section className="space-y-3 pt-2">
              <h2 className="text-base sm:text-lg font-bold font-sans text-[#0D0D0C] uppercase tracking-tight flex items-center gap-2">
                <Send className="w-4 h-4 text-[#1F5A3A]" />
                <span>3. Send a Direct Message</span>
              </h2>
              <p className="text-sm text-[#6B675C]">
                Prefer sending a message online? Submit your inquiry below and our team will reply to your email address.
              </p>

              <form
                onSubmit={handleSubmit}
                className="p-5 sm:p-6 rounded-lg border border-[#DCD8CB] bg-[#FAF9F5] space-y-4"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="public-contact-name"
                      className="block text-xs font-mono uppercase tracking-wider text-[#6B675C] mb-1.5"
                    >
                      Name
                    </label>
                    <input
                      id="public-contact-name"
                      required
                      type="text"
                      maxLength={100}
                      placeholder="Your Name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-md border border-[#DCD8CB] bg-white text-sm text-[#0D0D0C] focus:outline-none focus:border-[#1F5A3A]"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="public-contact-email"
                      className="block text-xs font-mono uppercase tracking-wider text-[#6B675C] mb-1.5"
                    >
                      Email
                    </label>
                    <input
                      id="public-contact-email"
                      required
                      type="email"
                      maxLength={254}
                      placeholder="name@company.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-md border border-[#DCD8CB] bg-white text-sm text-[#0D0D0C] focus:outline-none focus:border-[#1F5A3A]"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="public-contact-message"
                    className="block text-xs font-mono uppercase tracking-wider text-[#6B675C] mb-1.5"
                  >
                    Message
                  </label>
                  <textarea
                    id="public-contact-message"
                    required
                    rows={4}
                    maxLength={2000}
                    placeholder="Share your question, billing Order ID, or enterprise request..."
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-md border border-[#DCD8CB] bg-white text-sm text-[#0D0D0C] focus:outline-none focus:border-[#1F5A3A] resize-y"
                  />
                </div>

                <TurnstileWidget
                  onTokenChange={setTurnstileToken}
                  resetKey={turnstileResetKey}
                />

                <div className="pt-1 flex flex-wrap items-center justify-between gap-3">
                  <Button
                    type="submit"
                    variant="primary"
                    loading={submitting}
                    className="font-mono text-xs uppercase tracking-wider py-2.5 px-5 whitespace-nowrap shrink-0"
                  >
                    <Send className="w-3.5 h-3.5 mr-2" />
                    <span>{submitting ? 'Sending...' : 'Send Message'}</span>
                  </Button>

                  <span className="text-[11px] font-mono text-[#6B675C]">
                    Or email{' '}
                    <a href={`mailto:${supportEmail}`} className="text-[#1F5A3A] underline font-semibold">
                      {supportEmail}
                    </a>
                  </span>
                </div>
              </form>
            </section>
          </article>
        </div>
      </main>

      <Footer />
    </div>
  );
}
