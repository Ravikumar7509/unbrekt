import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import { useAuth } from '../auth/AuthContext';
import { useApi } from './hooks/useApi';
import { api } from '../shared/lib/api';
import { Button } from '../shared/ui/Button';
import { siteConfig } from '../config/site';
import { usePublicConfig } from '../shared/hooks/usePublicConfig';
import { TurnstileWidget } from '../shared/ui/TurnstileWidget';
import { openCookieSettingsModal } from '../shared/ui/cookieConsentEvents';
import {
  LifeBuoy,
  Send,
  Check,
  AlertCircle,
  Mail,
  BookOpen,
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  HelpCircle,
  Layers,
  User
} from 'lucide-react';

interface PlanResponse {
  plan: string;
  limits: {
    maxProjects: number;
    maxDependencies: number;
    scanIntervalMinutes: number;
  };
  usage: {
    projects: number;
    dependencies: number;
  };
}

const SUPPORT_TOPICS = [
  'General Support',
  'MCP Server Setup',
  'Billing & Plan Upgrade',
  'Bug Report',
  'Account & Security',
  'Feature Request'
] as const;

const TOPIC_PLACEHOLDERS: Record<(typeof SUPPORT_TOPICS)[number], string> = {
  'General Support': 'Describe your question, MCP server URL issue, or billing order ID...',
  'MCP Server Setup':
    'Share your MCP Streamable HTTP / SSE URL, OpenAPI JSON URL, or scan error...',
  'Billing & Plan Upgrade':
    'Share your order ID, UPI UTR reference, or plan upgrade question...',
  'Bug Report': 'Describe what happened, expected behavior, and steps to reproduce...',
  'Account & Security': 'Describe your workspace access, login, or security question...',
  'Feature Request': 'Tell us the workflow or integration you want Unbrekt to support...'
};

const FAQ_ITEMS = [
  {
    question: 'Why did my MCP endpoint scan fail or time out?',
    answer:
      'Ensure your endpoint uses public HTTPS and responds to MCP Streamable HTTP (`application/json` or `text/event-stream`), legacy HTTP+SSE (`/sse`), OpenAI JSON tool arrays, or exposes a valid OpenAPI 3.0 JSON spec. If your server requires authentication, add the bearer token in your dependency settings.',
    link: { label: 'View Supported Protocols', to: '/docs#protocols' }
  },
  {
    question: 'What happens when Unbrekt flags an MCP tool-poisoning alert?',
    answer:
      'Unbrekt runs deterministic security checks across tool descriptions, parameter defaults, and annotations to surface hidden prompt injections or covert exfiltration directives. Flagged tools are highlighted immediately in Changes & Drift and queued into remediation PR patches.',
    link: { label: 'Inspect Risk & Security Rules', to: '/docs#risk-engine' }
  },
  {
    question: 'Does Unbrekt execute tools or call third-party LLMs during scans?',
    answer:
      'By default, Unbrekt performs strictly read-only schema inspection (tools/list) and never invokes tools/call or forwards schemas to external AI models. Local stdio commands run only on your machine via @unbrekt/cli. Live read-only Canary probes (tools/call) execute only when explicitly opted in per dependency after static poisoning checks pass.',
    link: { label: 'Read Security Boundaries', to: '/docs#security-scope' }
  },
  {
    question: 'How often does automatic drift scanning run?',
    answer:
      'Automated scan cadence scales with your plan: Free scans every 24 hours, Developer every 60 minutes, Team every 15 minutes, and Pro/Enterprise every 5 minutes. You can also trigger manual scans or push CI snapshots via CLI anytime.',
    link: { label: 'See Cadence & Alerts', to: '/docs#alerts' }
  },
  {
    question: 'How do upgrades, auto-renew cancellations, or refunds work?',
    answer:
      'You can upgrade or manage plan limits inside Account & Plan Settings. Paid plans support either one-time period passes or opt-in auto-renewing subscriptions (Stripe / Razorpay) with self-serve cancellation anytime and a 7-day refund request window under our Refund Policy.',
    link: { label: 'Read Refund Policy', to: '/refund-policy' }
  }
];

/** Authenticated Dashboard Help, Documentation, FAQ & Direct Support Inquiry page. */
export default function SupportPage() {
  const { user } = useAuth();
  const { publicConfig } = usePublicConfig();
  const { data: planData } = useApi<PlanResponse>('/plan');
  const supportEmail = publicConfig.supportEmail || siteConfig.supportEmail;

  const defaultName =
    user?.name?.trim() || user?.email?.split('@')[0] || 'Developer';

  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [emailDraft, setEmailDraft] = useState<string | null>(null);
  const name = nameDraft ?? defaultName;
  const email = emailDraft ?? (user?.email || '');
  const [topic, setTopic] = useState<(typeof SUPPORT_TOPICS)[number]>('General Support');
  const [message, setMessage] = useState('');
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);

  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [submittedNote, setSubmittedNote] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const turnstileRequired =
    publicConfig.turnstileEnabled &&
    Boolean(publicConfig.turnstileSiteKey || siteConfig.auth.turnstileSiteKey);

  const activePlan = (planData?.plan || user?.plan || 'free').toUpperCase();
  const scanMinutes = planData?.limits.scanIntervalMinutes;
  const formattedCadence = !scanMinutes
    ? '—'
    : scanMinutes >= 60 && scanMinutes % 60 === 0
      ? `Every ${scanMinutes / 60}h`
      : `Every ${scanMinutes}m`;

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
    if (turnstileRequired && !turnstileToken) {
      setErrorMsg('Please complete the Cloudflare security check before sending your request.');
      return;
    }

    const formattedMessage = `[${topic} · ${activePlan} Plan] ${trimmedMessage}`.slice(0, 2000);

    try {
      setSubmitting(true);
      const res = await api<{ success?: boolean; emailDelivered?: boolean; message?: string }>(
        '/auth/contact',
        {
          method: 'POST',
          body: {
            name: trimmedName,
            email: trimmedEmail,
            message: formattedMessage,
            ...(turnstileToken ? { turnstileToken } : {})
          }
        }
      );
      setSubmittedNote(
        res?.emailDelivered === false
          ? 'Support request saved for engineering team review (automated email relay unavailable).'
          : `Support message received! Our team will reply to ${trimmedEmail} shortly.`
      );
      setSubmitted(true);
      setMessage('');
      if (turnstileRequired) {
        setTurnstileToken(null);
        setTurnstileResetKey((k) => k + 1);
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to send support request. Please try again.');
      if (turnstileRequired) {
        setTurnstileToken(null);
        setTurnstileResetKey((k) => k + 1);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-8 max-w-5xl animate-in fade-in duration-200">
      {/* Title Bar */}
      <div className="pb-3 border-b border-[#DCD8CB]/70">
        <h1 className="text-2xl sm:text-3xl font-extrabold uppercase tracking-tight text-[#0D0D0C] font-sans">
          Help &amp; Support
        </h1>
        <p className="text-xs sm:text-sm text-[#6B675C] mt-1 font-mono">
          Contact our engineering team directly, explore docs, or review common setup questions.
        </p>
      </div>

      {/* Main Support Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: In-App Support Inquiry Form */}
        <div className="lg:col-span-7 bg-white border border-[#DCD8CB] rounded-2xl shadow-xs overflow-hidden">
          {/* Card Header Band */}
          <div className="px-6 py-4 bg-[#F3F1EA]/75 border-b border-[#DCD8CB] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-[#0D0D0C] text-[#C8F031] flex items-center justify-center shrink-0 shadow-2xs">
                <LifeBuoy className="w-4 h-4" />
              </div>
              <div>
                <h2 className="font-mono font-bold text-sm uppercase tracking-wider text-[#0D0D0C]">
                  Send Support Request
                </h2>
                <p className="text-[11px] font-mono text-[#6B675C]">
                  Engineering support · Auto-tagged with {activePlan} workspace tier
                </p>
              </div>
            </div>

            <span className="inline-flex items-center gap-1.5 text-[10px] font-mono font-bold uppercase px-2.5 py-1 rounded-full bg-[#E3EFE7] text-[#1F5A3A] border border-[#1F5A3A]/20 shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-[#1F5A3A]" />
              <span>24–48h Response</span>
            </span>
          </div>

          <form onSubmit={handleSubmit} className="p-6 space-y-5">
            {/* Topic Pill Selector */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="block text-[11px] font-mono font-semibold text-[#6B675C] uppercase tracking-wide">
                  Topic
                </label>
                <span className="text-[10px] font-mono text-[#1F5A3A] font-semibold">
                  {topic}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {SUPPORT_TOPICS.map((item) => {
                  const isActive = topic === item;
                  return (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setTopic(item)}
                      className={`px-3 py-1.5 rounded-lg border text-xs font-mono transition-all cursor-pointer ${
                        isActive
                          ? 'bg-[#0D0D0C] text-[#C8F031] border-[#0D0D0C] font-bold shadow-2xs'
                          : 'bg-[#FAF9F6] text-[#5C594F] border-[#DCD8CB] hover:border-[#0D0D0C]/40 hover:text-[#0D0D0C] hover:bg-[#F3F1EA]'
                      }`}
                    >
                      {item}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Identity Fields */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-[11px] font-mono font-semibold text-[#6B675C] uppercase tracking-wide mb-1.5">
                  Your Name
                </label>
                <div className="relative">
                  <User className="w-3.5 h-3.5 text-[#8E8B80] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    required
                    type="text"
                    maxLength={100}
                    value={name}
                    onChange={(e) => setNameDraft(e.target.value)}
                    placeholder="Your Name"
                    className="w-full pl-9 pr-3 py-2.5 text-xs font-mono rounded-xl border border-[#DCD8CB] bg-[#FAF9F6] text-[#0D0D0C] focus:bg-white focus:outline-hidden focus:border-[#0D0D0C] focus:ring-2 focus:ring-[#0D0D0C]/10 transition-all"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-mono font-semibold text-[#6B675C] uppercase tracking-wide mb-1.5">
                  Reply Email
                </label>
                <div className="relative">
                  <Mail className="w-3.5 h-3.5 text-[#8E8B80] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    required
                    type="email"
                    maxLength={254}
                    value={email}
                    onChange={(e) => setEmailDraft(e.target.value)}
                    placeholder="you@company.com"
                    className="w-full pl-9 pr-3 py-2.5 text-xs font-mono rounded-xl border border-[#DCD8CB] bg-[#FAF9F6] text-[#0D0D0C] focus:bg-white focus:outline-hidden focus:border-[#0D0D0C] focus:ring-2 focus:ring-[#0D0D0C]/10 transition-all"
                  />
                </div>
              </div>
            </div>

            {/* Message Input */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-[11px] font-mono font-semibold text-[#6B675C] uppercase tracking-wide">
                  Message
                </label>
                <span className="text-[10px] font-mono text-[#9A978B]">
                  {message.length} / 1850
                </span>
              </div>
              <textarea
                required
                rows={5}
                maxLength={1850}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder={TOPIC_PLACEHOLDERS[topic]}
                className="w-full px-3.5 py-2.5 text-xs font-mono rounded-xl border border-[#DCD8CB] bg-[#FAF9F6] text-[#0D0D0C] focus:bg-white focus:outline-hidden focus:border-[#0D0D0C] focus:ring-2 focus:ring-[#0D0D0C]/10 resize-y transition-all leading-relaxed"
              />
            </div>

            <TurnstileWidget
              onTokenChange={setTurnstileToken}
              resetKey={turnstileResetKey}
            />

            {errorMsg && (
              <div className="p-3 rounded-xl bg-[#FDE7E2] border border-[#D8341B]/30 flex items-center gap-2 text-xs font-mono text-[#D8341B]">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {submitted && (
              <div className="p-3 rounded-xl bg-[#E3EFE7] border border-[#1F5A3A]/20 flex items-center gap-2 text-xs font-mono font-semibold text-[#1F5A3A]">
                <Check className="w-4 h-4 shrink-0" />
                <span>{submittedNote}</span>
              </div>
            )}

            {/* Action & Direct Mail Footer */}
            <div className="pt-4 border-t border-[#DCD8CB]/75 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <Button
                type="submit"
                variant="primary"
                loading={submitting}
                className="px-5 py-2.5 text-xs font-mono uppercase tracking-wider gap-2 shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{submitting ? 'Sending...' : 'Send Message'}</span>
              </Button>

              <a
                href={`mailto:${supportEmail}`}
                className="group inline-flex items-center gap-2.5 px-3 py-2 rounded-xl border border-[#DCD8CB] bg-[#F3F1EA]/70 hover:bg-[#F3F1EA] hover:border-[#0D0D0C]/40 transition-all"
              >
                <span className="w-7 h-7 rounded-lg bg-white border border-[#DCD8CB] flex items-center justify-center text-[#1F5A3A] shrink-0">
                  <Mail className="w-3.5 h-3.5" />
                </span>
                <span className="flex flex-col text-left leading-tight min-w-0">
                  <span className="text-[9px] font-mono font-bold uppercase tracking-wider text-[#6B675C]">
                    Direct Mail
                  </span>
                  <span className="text-xs font-mono font-semibold text-[#0D0D0C] group-hover:text-[#1F5A3A] transition-colors truncate">
                    {supportEmail}
                  </span>
                </span>
                <ArrowUpRight className="w-3.5 h-3.5 text-[#6B675C] group-hover:text-[#0D0D0C] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all shrink-0" />
              </a>
            </div>
          </form>
        </div>

        {/* Right Column: Docs + Workspace Context + Collapsible FAQ */}
        <div className="lg:col-span-5 space-y-5">
          {/* Card 1: Documentation & Workspace Diagnostics */}
          <div className="bg-white border border-[#DCD8CB] rounded-xl p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-[#DCD8CB] pb-2.5">
              <div className="flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-[#1F5A3A]" />
                <h2 className="font-mono font-bold text-xs uppercase tracking-wider text-[#0D0D0C]">
                  Documentation &amp; Account
                </h2>
              </div>
              <span className="font-mono text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-[#C8F031] text-[#0D0D0C]">
                {activePlan} TIER
              </span>
            </div>

            {/* Featured Documentation Link */}
            <Link
              to={siteConfig.links.docs}
              className="group flex items-center justify-between gap-3 p-3.5 rounded-lg border border-[#DCD8CB] bg-[#F3F1EA]/70 hover:bg-[#ECE9DF] hover:border-[#0D0D0C]/40 transition-colors"
            >
              <div className="space-y-0.5 min-w-0">
                <div className="text-xs font-mono font-bold text-[#0D0D0C] uppercase tracking-wide">
                  Open Developer Docs
                </div>
                <p className="text-[11px] text-[#6B675C] font-sans">
                  Quickstart, CLI scanner commands, and schema drift rules.
                </p>
              </div>
              <ArrowRight className="w-4 h-4 text-[#1F5A3A] shrink-0 group-hover:translate-x-0.5 transition-transform" />
            </Link>

            {/* Quick Section Jump Links */}
            <div className="flex flex-wrap gap-1.5 text-[11px] font-mono">
              <Link
                to={`${siteConfig.links.docs}#quickstart`}
                className="px-2.5 py-1 rounded-md border border-[#DCD8CB] bg-white hover:bg-[#F3F1EA] text-[#6B675C] hover:text-[#0D0D0C] transition-colors"
              >
                Quickstart
              </Link>
              <Link
                to={`${siteConfig.links.docs}#cli`}
                className="px-2.5 py-1 rounded-md border border-[#DCD8CB] bg-white hover:bg-[#F3F1EA] text-[#6B675C] hover:text-[#0D0D0C] transition-colors"
              >
                CLI Scanner
              </Link>
              <Link
                to={`${siteConfig.links.docs}#protocols`}
                className="px-2.5 py-1 rounded-md border border-[#DCD8CB] bg-white hover:bg-[#F3F1EA] text-[#6B675C] hover:text-[#0D0D0C] transition-colors"
              >
                Protocols
              </Link>
              <Link
                to={`${siteConfig.links.docs}#risk-engine`}
                className="px-2.5 py-1 rounded-md border border-[#DCD8CB] bg-white hover:bg-[#F3F1EA] text-[#6B675C] hover:text-[#0D0D0C] transition-colors"
              >
                Drift Rules
              </Link>
            </div>

            {/* Live Workspace Quota Summary */}
            <div className="p-3 rounded-lg bg-[#F3F1EA]/50 border border-[#DCD8CB] flex items-center justify-between gap-3 text-[11px] font-mono">
              <div className="flex items-center gap-1.5 text-[#6B675C]">
                <Layers className="w-3.5 h-3.5 text-[#1F5A3A] shrink-0" />
                <span>
                  {planData
                    ? `${planData.usage.dependencies} / ${planData.limits.maxDependencies} Endpoints`
                    : 'Loading workspace quota...'}
                </span>
              </div>
              <span className="font-semibold text-[#0D0D0C] shrink-0">
                {formattedCadence}
              </span>
            </div>
          </div>

          {/* Card 2: Collapsible FAQ Accordion */}
          <div className="bg-white border border-[#DCD8CB] rounded-xl p-5 shadow-xs space-y-3">
            <div className="flex items-center gap-2 border-b border-[#DCD8CB] pb-2.5">
              <HelpCircle className="w-4 h-4 text-[#1F5A3A]" />
              <h2 className="font-mono font-bold text-xs uppercase tracking-wider text-[#0D0D0C]">
                Common Questions
              </h2>
            </div>

            <div className="divide-y divide-[#DCD8CB]/70">
              {FAQ_ITEMS.map((item, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div key={item.question} className="py-2.5 first:pt-1 last:pb-0">
                    <button
                      type="button"
                      onClick={() => setOpenFaq(isOpen ? null : idx)}
                      aria-expanded={isOpen}
                      className="w-full flex items-start justify-between gap-2 text-left cursor-pointer group"
                    >
                      <span className="text-xs font-sans font-bold text-[#0D0D0C] group-hover:text-[#1F5A3A] transition-colors leading-snug">
                        {item.question}
                      </span>
                      <ChevronDown
                        className={`w-4 h-4 text-[#6B675C] shrink-0 mt-0.5 transition-transform duration-200 ${
                          isOpen ? 'rotate-180 text-[#0D0D0C]' : ''
                        }`}
                      />
                    </button>

                    <AnimatePresence initial={false}>
                      {isOpen && (
                        <motion.div
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={{ opacity: 0, height: 0 }}
                          transition={{ duration: 0.18, ease: 'easeOut' }}
                          className="overflow-hidden"
                        >
                          <div className="pt-2 space-y-1.5">
                            <p className="text-xs text-[#6B675C] leading-relaxed font-sans">
                              {item.answer}
                            </p>
                            <Link
                              to={item.link.to}
                              className="inline-flex items-center gap-1 text-[11px] font-mono font-semibold text-[#1F5A3A] hover:text-[#0D0D0C] underline underline-offset-2 transition-colors"
                            >
                              <span>{item.link.label}</span>
                              <ArrowRight className="w-3 h-3" />
                            </Link>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Minimal 1-Line Legal & Privacy Footer Strip */}
      <div className="pt-4 border-t border-[#DCD8CB]/70 flex flex-wrap items-center justify-between gap-3 text-[11px] font-mono text-[#6B675C]">
        <span>{siteConfig.company}</span>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <Link to="/privacy" className="hover:text-[#0D0D0C] transition-colors">
            Privacy Policy
          </Link>
          <Link to="/terms" className="hover:text-[#0D0D0C] transition-colors">
            Terms of Service
          </Link>
          <Link to="/refund-policy" className="hover:text-[#0D0D0C] transition-colors">
            Refund Policy
          </Link>
          <Link to="/cookie-policy" className="hover:text-[#0D0D0C] transition-colors">
            Cookie Policy
          </Link>
          <button
            type="button"
            onClick={openCookieSettingsModal}
            className="hover:text-[#0D0D0C] underline underline-offset-2 transition-colors cursor-pointer"
          >
            Cookie Settings
          </button>
        </div>
      </div>
    </div>
  );
}
