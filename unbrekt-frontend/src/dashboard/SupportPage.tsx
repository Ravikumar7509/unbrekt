import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { api } from '../shared/lib/api';
import { Button } from '../shared/ui/Button';
import { siteConfig } from '../config/site';
import { openCookieSettingsModal } from '../shared/ui/CookieConsentBanner';
import {
  LifeBuoy,
  Send,
  Check,
  AlertCircle,
  Mail,
  Terminal,
  Bell,
  CreditCard,
  ShieldCheck,
  BookOpen
} from 'lucide-react';

const SUPPORT_TOPICS = [
  'General Support',
  'MCP Server Setup',
  'Billing & Plan Upgrade',
  'Bug Report',
  'Account & Security',
  'Feature Request'
] as const;

/** Authenticated Dashboard Help, Documentation & Direct Support Inquiry page. */
export default function SupportPage() {
  const { user } = useAuth();

  const defaultName =
    user?.name?.trim() || user?.email?.split('@')[0] || 'Developer';

  const [name, setName] = useState(defaultName);
  const [email, setEmail] = useState(user?.email || '');
  const [topic, setTopic] = useState<(typeof SUPPORT_TOPICS)[number]>('General Support');
  const [message, setMessage] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitted(false);

    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    const trimmedMessage = message.trim();

    if (!trimmedName) {
      setErrorMsg('Please enter your name.');
      return;
    }
    if (!trimmedEmail) {
      setErrorMsg('Please enter a valid contact email.');
      return;
    }
    if (trimmedMessage.length < 5) {
      setErrorMsg('Please enter at least 5 characters describing your question or issue.');
      return;
    }

    const formattedMessage = `[${topic}] ${trimmedMessage}`.slice(0, 2000);

    try {
      setSubmitting(true);
      await api('/auth/contact', {
        method: 'POST',
        body: {
          name: trimmedName,
          email: trimmedEmail,
          message: formattedMessage
        }
      });
      setSubmitted(true);
      setMessage('');
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to send support request. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-8 max-w-4xl animate-in fade-in duration-200">
      {/* Title Bar */}
      <div className="pb-2 border-b border-[#DCD8CB]/70">
        <h1 className="text-2xl sm:text-3xl font-extrabold uppercase tracking-tight text-[#0D0D0C] font-sans">
          Help &amp; Support
        </h1>
        <p className="text-xs sm:text-sm text-[#6B675C] mt-1 font-mono">
          Need assistance with MCP monitoring, billing, or alerts? Contact our engineering team directly.
        </p>
      </div>

      {/* Main Support Grid: Contact Form + Quick Guides */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: In-App Support Inquiry Form */}
        <div className="lg:col-span-7 bg-white border border-[#DCD8CB] rounded-xl p-6 shadow-xs space-y-5">
          <div className="flex items-center justify-between border-b border-[#DCD8CB] pb-3">
            <div className="flex items-center gap-2">
              <LifeBuoy className="w-4 h-4 text-[#1F5A3A]" />
              <h2 className="font-mono font-bold text-sm uppercase tracking-wider text-[#0D0D0C]">
                Send Support Request
              </h2>
            </div>
            <span className="text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded bg-[#E3EFE7] text-[#1F5A3A] border border-[#1F5A3A]/20">
              &lt; 24h Response
            </span>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-[11px] font-mono text-[#6B675C] uppercase mb-1">
                  Your Name
                </label>
                <input
                  required
                  type="text"
                  maxLength={100}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your Name"
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-[#DCD8CB] bg-[#F3F1EA]/50 text-[#0D0D0C] focus:outline-hidden focus:border-[#0D0D0C]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-mono text-[#6B675C] uppercase mb-1">
                  Reply Email
                </label>
                <input
                  required
                  type="email"
                  maxLength={254}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@company.com"
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-[#DCD8CB] bg-[#F3F1EA]/50 text-[#0D0D0C] focus:outline-hidden focus:border-[#0D0D0C]"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-mono text-[#6B675C] uppercase mb-1">
                Topic
              </label>
              <select
                value={topic}
                onChange={(e) =>
                  setTopic(e.target.value as (typeof SUPPORT_TOPICS)[number])
                }
                className="w-full px-3 py-2 text-xs font-mono font-semibold rounded-lg border border-[#DCD8CB] bg-[#F3F1EA]/50 text-[#0D0D0C] focus:outline-hidden focus:border-[#0D0D0C] cursor-pointer"
              >
                {SUPPORT_TOPICS.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-[11px] font-mono text-[#6B675C] uppercase">
                  Message
                </label>
                <span className="text-[10px] font-mono text-[#9A978B]">
                  {message.length} / 1900
                </span>
              </div>
              <textarea
                required
                rows={5}
                maxLength={1900}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Describe your question, MCP server URL issue, or billing reference..."
                className="w-full px-3 py-2.5 text-xs font-mono rounded-lg border border-[#DCD8CB] bg-[#F3F1EA]/50 text-[#0D0D0C] focus:outline-hidden focus:border-[#0D0D0C] resize-y"
              />
            </div>

            {errorMsg && (
              <div className="p-3 rounded-lg bg-[#FDE7E2] border border-[#D8341B]/30 flex items-center gap-2 text-xs font-mono text-[#D8341B]">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {submitted && (
              <div className="p-3 rounded-lg bg-[#E3EFE7] border border-[#1F5A3A]/20 flex items-center gap-2 text-xs font-mono font-semibold text-[#1F5A3A]">
                <Check className="w-4 h-4 shrink-0" />
                <span>Support message received! Our team will reply to {email} shortly.</span>
              </div>
            )}

            <div className="pt-1 flex flex-wrap items-center justify-between gap-3">
              <Button
                type="submit"
                variant="primary"
                loading={submitting}
                className="px-5 py-2.5 text-xs font-mono uppercase tracking-wider gap-2"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{submitting ? 'Sending...' : 'Send Message'}</span>
              </Button>

              <a
                href={`mailto:${siteConfig.supportEmail}`}
                className="inline-flex items-center gap-1.5 text-xs font-mono text-[#6B675C] hover:text-[#1F5A3A] transition-colors"
              >
                <Mail className="w-3.5 h-3.5" />
                <span>{siteConfig.supportEmail}</span>
              </a>
            </div>
          </form>
        </div>

        {/* Right: Quick Help & Self-Service Guides */}
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-white border border-[#DCD8CB] rounded-xl p-5 shadow-xs space-y-4">
            <div className="flex items-center gap-2 border-b border-[#DCD8CB] pb-3">
              <BookOpen className="w-4 h-4 text-[#0D0D0C]" />
              <h2 className="font-mono font-bold text-xs uppercase tracking-wider text-[#0D0D0C]">
                Quick Troubleshooting
              </h2>
            </div>

            <div className="space-y-3 text-xs font-mono">
              <div className="p-3 rounded-lg bg-[#F3F1EA]/60 border border-[#DCD8CB] space-y-1">
                <div className="font-bold text-[#0D0D0C] flex items-center gap-1.5">
                  <Terminal className="w-3.5 h-3.5 text-[#1F5A3A]" />
                  <span>1. Connect an MCP Server</span>
                </div>
                <p className="text-[11px] text-[#6B675C] leading-relaxed font-sans">
                  Open <Link to="/app/projects" className="text-[#1F5A3A] font-semibold underline underline-offset-2">Projects</Link>, create or pick a workspace, and add your MCP or OpenAPI URL to lock a baseline snapshot.
                </p>
              </div>

              <div className="p-3 rounded-lg bg-[#F3F1EA]/60 border border-[#DCD8CB] space-y-1">
                <div className="font-bold text-[#0D0D0C] flex items-center gap-1.5">
                  <Bell className="w-3.5 h-3.5 text-[#1F5A3A]" />
                  <span>2. Configure Drift Alerts</span>
                </div>
                <p className="text-[11px] text-[#6B675C] leading-relaxed font-sans">
                  Visit <Link to="/app/alerts" className="text-[#1F5A3A] font-semibold underline underline-offset-2">Alert Channels</Link> to route high-severity schema breaks to Email or your Slack webhook.
                </p>
              </div>

              <div className="p-3 rounded-lg bg-[#F3F1EA]/60 border border-[#DCD8CB] space-y-1">
                <div className="font-bold text-[#0D0D0C] flex items-center gap-1.5">
                  <CreditCard className="w-3.5 h-3.5 text-[#1F5A3A]" />
                  <span>3. Plan &amp; UPI Verification</span>
                </div>
                <p className="text-[11px] text-[#6B675C] leading-relaxed font-sans">
                  Check your quota or submit a UPI UTR upgrade inside <Link to="/app/settings" className="text-[#1F5A3A] font-semibold underline underline-offset-2">Settings</Link>. Include your UTR number here if you need expedited review.
                </p>
              </div>
            </div>
          </div>

          {/* Policies & Documentation Links */}
          <div className="bg-white border border-[#DCD8CB] rounded-xl p-5 shadow-xs space-y-3">
            <div className="flex items-center gap-2 border-b border-[#DCD8CB] pb-2.5">
              <ShieldCheck className="w-4 h-4 text-[#1F5A3A]" />
              <h2 className="font-mono font-bold text-xs uppercase tracking-wider text-[#0D0D0C]">
                Docs &amp; Governance
              </h2>
            </div>

            <div className="flex flex-wrap gap-2 text-[11px] font-mono">
              <Link
                to={siteConfig.links.docs}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#DCD8CB] bg-[#F3F1EA]/60 hover:bg-[#ECE9DF] text-[#0D0D0C] transition-colors"
              >
                <BookOpen className="w-3 h-3" />
                <span>Documentation</span>
              </Link>
              <Link
                to="/privacy"
                className="px-2.5 py-1.5 rounded-md border border-[#DCD8CB] bg-white hover:bg-[#F3F1EA] text-[#6B675C] hover:text-[#0D0D0C] transition-colors"
              >
                Privacy
              </Link>
              <Link
                to="/terms"
                className="px-2.5 py-1.5 rounded-md border border-[#DCD8CB] bg-white hover:bg-[#F3F1EA] text-[#6B675C] hover:text-[#0D0D0C] transition-colors"
              >
                Terms
              </Link>
              <Link
                to="/refund-policy"
                className="px-2.5 py-1.5 rounded-md border border-[#DCD8CB] bg-white hover:bg-[#F3F1EA] text-[#6B675C] hover:text-[#0D0D0C] transition-colors"
              >
                Refunds
              </Link>
              <Link
                to="/cookie-policy"
                className="px-2.5 py-1.5 rounded-md border border-[#DCD8CB] bg-white hover:bg-[#F3F1EA] text-[#6B675C] hover:text-[#0D0D0C] transition-colors"
              >
                Cookies
              </Link>
              <Link
                to="/docs#security-scope"
                className="px-2.5 py-1.5 rounded-md border border-[#DCD8CB] bg-white hover:bg-[#F3F1EA] text-[#6B675C] hover:text-[#0D0D0C] transition-colors"
              >
                Security
              </Link>
              <button
                type="button"
                onClick={openCookieSettingsModal}
                className="px-2.5 py-1.5 rounded-md border border-[#DCD8CB] bg-white hover:bg-[#F3F1EA] text-[#6B675C] hover:text-[#0D0D0C] transition-colors cursor-pointer"
              >
                Cookie Settings
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
