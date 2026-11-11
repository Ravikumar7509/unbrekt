import { motion } from 'motion/react';

const chainSteps = [
  { num: '01', label: 'What changed', title: 'MCP tool description poisoned or nested schema mutated', status: 'normal' },
  { num: '02', label: 'Dependency', title: 'github-mcp / zendesk-mcp SSE server', status: 'normal' },
  { num: '03', label: 'Affected agent', title: 'Issue Triage & Support Bot', status: 'hit' },
  { num: '04', label: 'Blast impact', title: 'Schema validation error or secret exfiltration risk', status: 'hit' },
  { num: '05', label: 'Remediation', title: 'Alert + multi-file GitHub PR remediation bundle generated.', status: 'fix' },
];

const questions = [
  { num: '1', q: 'What changed?', a: 'Recursive schema diffs (nested objects, enums, unions, arrays, outputSchema) plus MCP tool-poisoning detection.' },
  { num: '2', q: 'Do my agents depend on it?', a: 'The dependency graph maps every changed or flagged tool directly to the agents you configured or discovered from GitHub.' },
  { num: '3', q: 'What will break?', a: 'A deterministic severity level from low to critical with confidence scoring and security rule citations.' },
  { num: '4', q: 'What should I do?', a: 'Email and Slack alerts fire automatically, backed by multi-file contract diffs (.mcp.json, .d.ts, quarantine rules) and an optional GitHub PR.' },
];

/** Impact analysis chain and 4 core questions with animated left-to-right lime hover effect. */
export default function ImpactSection() {
  return (
    <section id="blast-radius" className="py-20 sm:py-24 bg-[#F3F1EA] border-b border-[#DCD8CB] scroll-mt-12">
      <div className="max-w-7xl mx-auto px-6">
        {/* Header */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5 }}
          className="mb-12"
        >
          <h2 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-[#0D0D0C] font-sans">
            From change to fix, in one chain.
          </h2>
        </motion.div>

        {/* 5-Step Horizontal Impact Chain */}
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.6, delay: 0.1 }}
          className="grid grid-cols-1 lg:grid-cols-5 rounded-xl border border-[#DCD8CB] bg-white divide-y lg:divide-y-0 lg:divide-x divide-[#DCD8CB] shadow-sm mb-16 overflow-hidden"
        >
          {chainSteps.map((step, idx) => {
            const isHit = step.status === 'hit';
            const isFix = step.status === 'fix';

            return (
              <motion.div
                key={idx}
                whileHover={{ y: -2 }}
                transition={{ duration: 0.2 }}
                className={`p-6 sm:p-7 relative transition-colors ${
                  isHit ? 'bg-[#FDE7E2]/40 hover:bg-[#FDE7E2]/70' : isFix ? 'bg-[#DDF2E8]/40 hover:bg-[#DDF2E8]/70' : 'bg-white hover:bg-[#F9F8F5]'
                }`}
              >
                <div className="flex items-center justify-between mb-4">
                  <span className="font-mono text-xs uppercase tracking-wider text-[#6B675C]">
                    {step.num} · {step.label}
                  </span>
                  {idx < chainSteps.length - 1 && (
                    <span className="hidden md:inline-block text-[#6B675C] font-mono text-xs">
                      →
                    </span>
                  )}
                </div>

                <p
                  className={`text-sm sm:text-base font-semibold leading-snug ${
                    isHit ? 'text-[#D8341B]' : isFix ? 'text-[#1F5A3A]' : 'text-[#0D0D0C]'
                  }`}
                >
                  {step.title}
                </p>
              </motion.div>
            );
          })}
        </motion.div>

        {/* The 4 Core Questions List with Left-to-Right Hover animation */}
        <div className="border-t border-[#DCD8CB]">
          {questions.map((q, idx) => (
            <motion.div
              key={idx}
              initial={{ opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.4, delay: idx * 0.08 }}
              className="group relative overflow-hidden flex flex-col lg:flex-row lg:items-center py-6 sm:py-7 px-4 sm:px-8 border-b border-[#DCD8CB] transition-colors cursor-default select-none"
            >
              {/* Lime slide-in hover effect from left to right */}
              <div className="absolute inset-0 bg-[#C8F031] -translate-x-full group-hover:translate-x-0 transition-transform duration-300 ease-out z-0 pointer-events-none" />

              {/* 1. Large Number */}
              <div className="relative z-10 w-16 sm:w-24 shrink-0 font-black text-4xl sm:text-6xl text-[#0D0D0C] tracking-tight leading-none mb-2 lg:mb-0">
                {q.num}
              </div>

              {/* 2. Question */}
              <div className="relative z-10 lg:w-96 shrink-0 font-bold text-lg sm:text-xl text-[#0D0D0C] leading-snug mb-2 lg:mb-0 pr-4">
                {q.q}
              </div>

              {/* 3. Answer */}
              <div className="relative z-10 grow text-sm sm:text-base text-[#524E43] group-hover:text-[#0D0D0C] transition-colors leading-relaxed">
                {q.a}
              </div>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}
