import { motion } from 'motion/react';
import { siteConfig } from '../../../config/site';

/** Section contrasting generic vendor alerts with agent-specific impact analysis. */
export default function GapSection() {
  return (
    <section id="features" className="py-20 sm:py-24 bg-[#F3F1EA] border-b border-[#DCD8CB] scroll-mt-12">
      <div id="gap" className="relative -top-24 pointer-events-none" />
      <div className="max-w-7xl mx-auto px-6">
        {/* Header */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5 }}
          className="mb-12"
        >
          <h2 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-[#0D0D0C] font-sans leading-tight">
            Vendors say it changed. <br />
            We say if it hit you.
          </h2>
        </motion.div>

        {/* Comparison Module */}
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.6, delay: 0.1 }}
          className="grid grid-cols-1 lg:grid-cols-2 rounded-xl border border-[#DCD8CB] overflow-hidden bg-white shadow-sm"
        >
          {/* Vendor Alert Card */}
          <div className="p-8 sm:p-12 bg-[repeating-linear-gradient(135deg,transparent_0_10px,rgba(13,13,12,0.035)_10px_11px)] border-b lg:border-b-0 lg:border-r border-[#DCD8CB] flex flex-col justify-between transition-colors hover:bg-white/80">
            <div>
              <span className="font-mono text-xs uppercase tracking-wider text-[#6B675C] font-semibold block mb-4">
                The vendor alert
              </span>
              <p className="text-2xl sm:text-3xl font-semibold text-[#0D0D0C] leading-snug mb-4">
                MCP server v1.5 pushed an update.
              </p>
              <p className="text-[#6B675C] text-sm sm:text-base leading-relaxed">
                Release notes rarely tell you which nested parameter became required, which union dropped nullability, or whether a tool description was silently poisoned.
              </p>
            </div>
            <div className="mt-8 pt-4 border-t border-[#DCD8CB] font-mono text-xs text-[#6B675C]">
              Generic changelogs, with zero awareness of your mapped agents.
            </div>
          </div>

          {/* Unbrekt Alert Card */}
          <div className="p-8 sm:p-12 bg-[#0D0D0C] text-[#F3F1EA] flex flex-col justify-between relative overflow-hidden group">
            <div className="absolute top-0 right-0 w-64 h-64 bg-[#C8F031]/5 rounded-full blur-3xl pointer-events-none group-hover:bg-[#C8F031]/10 transition-colors duration-500" />
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <span className="font-mono text-xs uppercase tracking-wider text-[#A8A59A] font-semibold">
                  The {siteConfig.name} alert
                </span>
                <span className="bg-[#C8F031] text-[#0D0D0C] font-mono text-[10px] font-bold px-2 py-0.5 rounded uppercase shadow-sm whitespace-nowrap shrink-0">
                  CRITICAL · CONFIDENCE 98%
                </span>
              </div>
              <p className="text-2xl sm:text-3xl font-semibold text-white leading-snug mb-4">
                Triage Agent hits nested required field customer.taxId — or Security Shield blocks poisoned description.
              </p>
              <p className="text-[#A8A59A] text-sm sm:text-base leading-relaxed">
                {siteConfig.name} diffs recursive contracts across snapshots, scans for prompt-injection rug pulls, and pinpoints every mapped agent affected.
              </p>
            </div>
            <div className="mt-8 pt-4 border-t border-[#2A2B31] font-mono text-xs text-[#C8F031] flex items-center justify-between">
              <span>Snapshot unified patch included.</span>
              <span className="text-[#A8A59A]">Example</span>
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
