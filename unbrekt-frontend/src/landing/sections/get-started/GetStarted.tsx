import { useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { Copy, Check, ArrowRight, ShieldCheck, Lock, Database, AlertTriangle } from 'lucide-react';
import { siteConfig } from '../../../config/site';

/** Security & Privacy section showcasing read-only metadata storage and CLI sample output. */
export default function GetStarted() {
  const [copied, setCopied] = useState(false);
  const cliName = siteConfig.name.toLowerCase();
  const sampleCommand = `npx @unbrekt/cli scan https://mcp.example.com/mcp --fail-on-breaking`;

  const copyCommand = () => {
    navigator.clipboard.writeText(sampleCommand);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <section id="start" className="py-20 sm:py-24 bg-[#F3F1EA] border-b border-[#DCD8CB] scroll-mt-12">
      <div id="security" className="relative -top-24 pointer-events-none" />
      <div className="max-w-7xl mx-auto px-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          {/* Left Column: Security Heading and Trust Pillars */}
          <motion.div
            initial={{ opacity: 0, x: -20 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5 }}
            className="lg:col-span-6 space-y-6"
          >
            <div>
              {/* Category Pill */}
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white border border-[#DCD8CB] text-xs font-mono text-[#0D0D0C] shadow-2xs mb-4">
                <span className="w-2 h-2 rounded-full bg-[#1F5A3A]" />
                <span className="font-semibold">Security & Privacy</span>
              </div>

              <h2 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-[#0D0D0C] font-sans leading-[1.12]">
                Read-only by default. Opt-in everywhere else.
              </h2>
              <p className="text-sm sm:text-base md:text-lg text-[#6B675C] mt-3 sm:mt-4 leading-relaxed font-normal">
                {siteConfig.name} inspects tool schemas and contract metadata via remote HTTP/SSE or local CLI stdio—only scanning repository manifests or running guarded canary probes when you explicitly opt in.
              </p>
            </div>

            {/* 3 Structured Security Cards */}
            <div className="space-y-3.5 pt-1">
              <div className="flex items-start gap-3.5 p-3 sm:p-3.5 rounded-xl bg-white border border-[#DCD8CB] shadow-2xs">
                <div className="p-2 rounded-lg bg-[#E3EFE7] text-[#1F5A3A] shrink-0 mt-0.5">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="font-bold text-xs uppercase tracking-wider text-[#0D0D0C] font-mono">
                    Read-Only Scans &amp; Guarded Canaries
                  </h4>
                  <p className="text-xs text-[#6B675C] mt-0.5 leading-relaxed">
                    Default scans only inspect initialize + tools/list metadata (HTTP, SSE, or local CLI stdio). Optional read-only canary probes (tools/call) are off by default and auto-blocked prior to outbound requests if poisoning rules trigger.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3.5 p-3 sm:p-3.5 rounded-xl bg-white border border-[#DCD8CB] shadow-2xs">
                <div className="p-2 rounded-lg bg-[#E3EFE7] text-[#1F5A3A] shrink-0 mt-0.5">
                  <Database className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="font-bold text-xs uppercase tracking-wider text-[#0D0D0C] font-mono">
                    Contract Metadata First
                  </h4>
                  <p className="text-xs text-[#6B675C] mt-0.5 leading-relaxed">
                    Cloud monitoring stores tool names, descriptions, and parameter schemas—never customer payloads or user prompts. GitHub repo discovery and multi-file PRs run only when triggered per project.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3.5 p-3 sm:p-3.5 rounded-xl bg-white border border-[#DCD8CB] shadow-2xs">
                <div className="p-2 rounded-lg bg-[#E3EFE7] text-[#1F5A3A] shrink-0 mt-0.5">
                  <Lock className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="font-bold text-xs uppercase tracking-wider text-[#0D0D0C] font-mono">
                    Encrypted, Scoped, and Deletable
                  </h4>
                  <p className="text-xs text-[#6B675C] mt-0.5 leading-relaxed">
                    Bearer tokens, webhooks, and optional Project GitHub PATs use AES-256-GCM encryption; CLI API keys (ubk_) store SHA-256 hashes scoped strictly to snapshot pushes.
                  </p>
                </div>
              </div>
            </div>

            {/* Truthful Badges */}
            <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] font-mono text-[#6B675C]">
              <span className="px-2.5 py-1 rounded-md bg-white border border-[#DCD8CB] flex items-center gap-1.5 shadow-2xs">
                <span className="w-1.5 h-1.5 rounded-full bg-[#1F5A3A]" />
                <span>HTTPS in transit</span>
              </span>
              <span className="px-2.5 py-1 rounded-md bg-white border border-[#DCD8CB] flex items-center gap-1.5 shadow-2xs">
                <span className="w-1.5 h-1.5 rounded-full bg-[#1F5A3A]" />
                <span>No model training on your data</span>
              </span>
              <span className="px-2.5 py-1 rounded-md bg-white border border-[#DCD8CB] flex items-center gap-1.5 shadow-2xs">
                <span className="w-1.5 h-1.5 rounded-full bg-[#1F5A3A]" />
                <span>Self-hosted setup · Enterprise (on request)</span>
              </span>
            </div>
          </motion.div>

          {/* Right Column: Dark Terminal Simulator */}
          <motion.div
            initial={{ opacity: 0, x: 20 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5, delay: 0.1 }}
            className="lg:col-span-6"
          >
            <div className="rounded-xl bg-[#0D0D0C] border border-[#2A2B31] shadow-2xl overflow-hidden font-mono text-xs text-left">
              
              {/* Window Titlebar */}
              <div className="px-4 py-3 bg-[#161618] border-b border-[#2A2B31] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#FF5F56] shrink-0" />
                  <span className="w-2.5 h-2.5 rounded-full bg-[#FFBD2E] shrink-0" />
                  <span className="w-2.5 h-2.5 rounded-full bg-[#27C93F] shrink-0" />
                  <span className="text-[11px] text-[#77746A] ml-2 truncate">{cliName}-cli</span>
                </div>
                <span className="px-2 py-0.5 rounded bg-[#1C1D24] border border-[#2A2B31] text-[10px] text-[#A8A59A] uppercase tracking-wider shrink-0">
                  Sample Output
                </span>
              </div>

              {/* Command bar */}
              <div className="p-4 bg-[#111216] border-b border-[#2A2B31] flex flex-wrap sm:flex-nowrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs sm:text-sm text-[#F3F1EA] min-w-0">
                  <span className="text-[#C8F031] font-bold shrink-0">$</span>
                  <span className="font-semibold break-all sm:break-normal">{sampleCommand}</span>
                  {/* Blinking Terminal Cursor */}
                  <motion.span
                    animate={{ opacity: [1, 0, 1] }}
                    transition={{ repeat: Infinity, duration: 0.8, ease: 'linear' }}
                    className="inline-block w-2 h-4 bg-[#C8F031] ml-0.5 align-middle shrink-0"
                  />
                </div>

                <button
                  type="button"
                  onClick={copyCommand}
                  className="px-2.5 py-1 rounded bg-[#1C1D24] hover:bg-[#2A2B31] text-[#C9C6BA] text-xs flex items-center gap-1.5 transition-colors border border-[#2A2B31] cursor-pointer shrink-0"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-[#C8F031]" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>

              {/* Terminal Output Body with Honest Static Example */}
              <div className="p-5 text-[#C9C6BA] space-y-3 text-[12px] leading-relaxed">
                <div className="text-[#27C93F] flex items-center gap-2">
                  <span className="font-bold">✓</span>
                  <span>Connected to zendesk-mcp (SSE / Mcp-Session-Id · 18 tools)</span>
                </div>
                <div className="text-[#27C93F] flex items-center gap-2">
                  <span className="font-bold">✓</span>
                  <span>SHA-256 contract baseline saved (schemas &amp; descriptions only)</span>
                </div>

                <div className="pt-2">
                  <div className="text-[#FF7A66] font-semibold flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 text-[#FF5F56]" />
                    <span>! SECURITY + DRIFT DETECTED in zendesk-mcp</span>
                  </div>
                  <div className="pl-5 mt-1.5 text-[#A8A59A] space-y-1 border-l-2 border-[#D8341B]/40 ml-1 font-mono text-[11px]">
                    <div>Tool: &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; <span className="text-white font-medium">search_tickets</span></div>
                    <div>Finding: &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp;<span className="text-[#FF9A8A]">[SECURITY] unbrekt.sec.prompt_override at "description"</span></div>
                    <div>Risk: &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; <span className="text-[#FF7A66] font-bold">CRITICAL (98%)</span></div>
                    <div>Mapped agents hit: &nbsp; &nbsp;<span className="text-[#C8F031] font-semibold">support-triage-bot (exit 1)</span></div>
                  </div>
                </div>

                <div className="pt-3 border-t border-[#2A2B31] flex flex-wrap items-center justify-between gap-3">
                  <span className="text-[11px] text-[#77746A]">
                    Local stdio? Use <code className="text-[#C8F031]">--stdio &quot;cmd&quot; --push --api-key ubk_...</code>
                  </span>
                  <Link
                    to="/docs#cli"
                    className="text-[#A8A59A] hover:text-white hover:underline inline-flex items-center gap-1 text-xs cursor-pointer"
                  >
                    <span>Read CLI docs</span>
                    <ArrowRight className="w-3 h-3" />
                  </Link>
                </div>
              </div>

            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
}
