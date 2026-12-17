import { motion } from 'motion/react';
import { Check, X } from 'lucide-react';
import { siteConfig } from '../../../config/site';

const manualAiRows = [
  'You only catch a break if someone remembers to paste the schema',
  'Easy to miss a nested field or a quiet enum removal',
  'Costs tokens and time every single time you re-check',
  'Has no idea which agents or workflows depend on that tool',
  'Cannot fail a CI build or keep a timeline of what changed'
];

const unbrektRows = [
  'Watches your HTTP, SSE, and local STDIO MCP servers around the clock',
  'Exact SHA-256 & schema diff—no guesswork, no missed fields',
  'Runs in milliseconds locally or in CI without spending LLM tokens',
  'Spots suspicious description changes and tool poisoning early',
  'Shows which agents are affected and blocks broken deploys automatically'
];

/** Comparison section contrasting manual AI schema checks with always-on Unbrekt monitoring. */
export default function ScopeSection() {
  return (
    <section id="why-unbrekt" className="py-16 sm:py-20 bg-[#F3F1EA] border-b border-[#DCD8CB] scroll-mt-12">
      <div className="max-w-7xl mx-auto px-6">
        {/* Header */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5 }}
          className="mb-10 max-w-3xl"
        >
          <span className="font-mono text-xs uppercase tracking-wider text-[#6B675C] font-semibold block mb-3">
            Why not just ask ChatGPT or Claude?
          </span>
          <h2 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight text-[#0D0D0C] font-sans leading-tight mb-4">
            AI helps you fix things. <br />
            It doesn&apos;t stay up watching them.
          </h2>
          <p className="text-[#6B675C] text-sm sm:text-base leading-relaxed">
            Pasting schemas into an AI chat works once in a while. {siteConfig.name} runs quietly in the background—catching silent tool changes and hidden prompt risks before your agents ever trip on them.
          </p>
        </motion.div>

        {/* Split Comparison Card */}
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.6, delay: 0.1 }}
          className="grid grid-cols-1 lg:grid-cols-2 rounded-xl border border-[#DCD8CB] overflow-hidden bg-white shadow-sm"
        >
          {/* Left: Asking AI manually */}
          <div className="p-7 sm:p-10 bg-[repeating-linear-gradient(135deg,transparent_0_10px,rgba(13,13,12,0.03)_10px_11px)] border-b lg:border-b-0 lg:border-r border-[#DCD8CB] flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-2 mb-6">
                <span className="font-mono text-xs uppercase tracking-wider text-[#6B675C] font-semibold">
                  Asking AI manually
                </span>
                <span className="font-mono text-[10px] uppercase tracking-wider px-2 py-0.5 rounded border border-[#DCD8CB] text-[#6B675C] bg-white">
                  When you remember
                </span>
              </div>

              <ul className="space-y-3.5">
                {manualAiRows.map((item) => (
                  <li key={item} className="flex items-start gap-3 text-sm text-[#33312C]">
                    <span className="mt-0.5 w-5 h-5 rounded-full bg-[#D8341B]/10 text-[#D8341B] flex items-center justify-center shrink-0">
                      <X className="w-3 h-3" />
                    </span>
                    <span className="leading-relaxed">{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-8 pt-4 border-t border-[#DCD8CB] font-mono text-xs text-[#6B675C]">
              Great for writing the fix—once you already know something broke.
            </div>
          </div>

          {/* Right: Using Unbrekt */}
          <div className="p-7 sm:p-10 bg-[#0D0D0C] text-[#F3F1EA] flex flex-col justify-between relative overflow-hidden">
            <div className="absolute top-0 right-0 w-64 h-64 bg-[#C8F031]/5 rounded-full blur-3xl pointer-events-none" />
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-6">
                <span className="font-mono text-xs uppercase tracking-wider text-[#A8A59A] font-semibold">
                  Using {siteConfig.name}
                </span>
                <span className="bg-[#C8F031] text-[#0D0D0C] font-mono text-[10px] font-bold px-2.5 py-0.5 rounded uppercase shadow-sm">
                  Always watching
                </span>
              </div>

              <ul className="space-y-3.5">
                {unbrektRows.map((item) => (
                  <li key={item} className="flex items-start gap-3 text-sm text-[#E0DDD5]">
                    <span className="mt-0.5 w-5 h-5 rounded-full bg-[#C8F031]/15 text-[#C8F031] flex items-center justify-center shrink-0">
                      <Check className="w-3 h-3" />
                    </span>
                    <span className="leading-relaxed">{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-8 pt-4 border-t border-[#2A2B31] font-mono text-xs text-[#C8F031] flex flex-wrap items-center justify-between gap-2">
              <span>{siteConfig.name} catches the drift early.</span>
              <span className="text-[#A8A59A]">Then let AI help you ship the fix.</span>
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
