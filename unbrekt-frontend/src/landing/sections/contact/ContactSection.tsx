import { useState, type FormEvent } from 'react';
import { Mail, Send } from 'lucide-react';
import { Button } from '../../../shared/ui/Button';
import { api } from '../../../shared/lib/api';
import { siteConfig } from '../../../config/site';
import { TurnstileWidget } from '../../../shared/ui/TurnstileWidget';
import { usePublicConfig } from '../../../shared/hooks/usePublicConfig';
import { useToast } from '../../../shared/ui/useToast';

/** Contact section with direct email link and server-side inquiry form. */
export default function ContactSection() {
  const [submitting, setSubmitting] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const toast = useToast();

  const { publicConfig } = usePublicConfig();
  const supportEmail = publicConfig.supportEmail || siteConfig.supportEmail;
  const turnstileRequired =
    publicConfig.turnstileEnabled &&
    Boolean(publicConfig.turnstileSiteKey || siteConfig.auth.turnstileSiteKey);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();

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
            name: name.trim(),
            email: email.trim(),
            message: message.trim(),
            ...(turnstileToken ? { turnstileToken } : {})
          }
        }
      );
      toast.success(
        res?.emailDelivered === false
          ? 'Saved for team review (email relay unavailable).'
          : "Sent! We'll reply shortly."
      );
      setName('');
      setEmail('');
      setMessage('');
      if (turnstileRequired) {
        setTurnstileToken(null);
        setTurnstileResetKey((k) => k + 1);
      }
    } catch (err: any) {
      toast.error(err.message || 'Failed to send message. Please try again.');
      if (turnstileRequired) {
        setTurnstileToken(null);
        setTurnstileResetKey((k) => k + 1);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section id="contact" className="py-20 sm:py-24 bg-[#F3F1EA] border-b border-[#DCD8CB] scroll-mt-12">
      <div className="max-w-7xl mx-auto px-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
          {/* Left Column */}
          <div className="lg:col-span-5 space-y-4">
            <h2 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-[#0D0D0C] font-sans">
              Questions? <br />
              Talk to us.
            </h2>
            <p className="text-base text-[#6B675C] leading-relaxed">
              Early access inquiries, custom enterprise setups, or MCP integrations. We read every message and aim to respond within 1–2 business days.
            </p>

            <div className="pt-4">
              <a
                href={`mailto:${supportEmail}`}
                className="inline-flex items-center gap-2 font-mono text-sm text-[#0D0D0C] border-b border-[#1F5A3A] pb-0.5 hover:text-[#1F5A3A] transition-colors"
              >
                <Mail className="w-4 h-4" />
                <span>{supportEmail}</span>
              </a>
            </div>
          </div>

          {/* Right Column: Inquiry Form */}
          <div className="lg:col-span-7">
            <form
              onSubmit={handleSubmit}
              className="p-6 sm:p-8 rounded-xl border border-[#DCD8CB] bg-white shadow-sm space-y-4"
            >
              <div>
                <label htmlFor="contact-name" className="block text-xs font-mono uppercase tracking-wider text-[#6B675C] mb-1.5">
                  Name
                </label>
                <input
                  id="contact-name"
                  required
                  type="text"
                  placeholder="Your Name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-md border border-[#DCD8CB] bg-[#F3F1EA] text-sm text-[#0D0D0C] focus:outline-none focus:border-[#1F5A3A]"
                />
              </div>

              <div>
                <label htmlFor="contact-email" className="block text-xs font-mono uppercase tracking-wider text-[#6B675C] mb-1.5">
                  Email
                </label>
                <input
                  id="contact-email"
                  required
                  type="email"
                  placeholder="name@company.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-md border border-[#DCD8CB] bg-[#F3F1EA] text-sm text-[#0D0D0C] focus:outline-none focus:border-[#1F5A3A]"
                />
              </div>

              <div>
                <label htmlFor="contact-message" className="block text-xs font-mono uppercase tracking-wider text-[#6B675C] mb-1.5">
                  Message
                </label>
                <textarea
                  id="contact-message"
                  required
                  rows={4}
                  placeholder="Tell us about your AI agents stack and what dependencies you are monitoring..."
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-md border border-[#DCD8CB] bg-[#F3F1EA] text-sm text-[#0D0D0C] focus:outline-none focus:border-[#1F5A3A] resize-y"
                />
              </div>

              <TurnstileWidget
                onTokenChange={setTurnstileToken}
                resetKey={turnstileResetKey}
              />

              <div className="pt-2 flex items-center justify-end sm:justify-start">
                <Button
                  type="submit"
                  variant="primary"
                  loading={submitting}
                  className="font-mono text-xs uppercase tracking-wider py-2.5 px-5 whitespace-nowrap shrink-0"
                >
                  <Send className="w-3.5 h-3.5 mr-2" />
                  <span>{submitting ? 'Sending...' : 'Send Message'}</span>
                </Button>
              </div>
            </form>
          </div>
        </div>
      </div>
    </section>
  );
}
