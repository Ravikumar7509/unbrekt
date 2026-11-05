import { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { scenarios, type Scenario } from './diffData';
import { ShieldAlert } from 'lucide-react';

/** Dual pane dark terminal diff viewer visualizing breaking parameter additions. */
export default function DiffViewer() {
  const [selected, setSelected] = useState<Scenario>(scenarios[0]);

  return (
    <div className="w-full max-w-5xl mx-auto">
      {/* 3 Tab Pills matching Pics 2, 3, 4 with smooth sliding indicator */}
      <div className="flex flex-wrap items-center justify-center gap-2.5 mb-8">
        {scenarios.map((s) => {
          const isSelected = selected.id === s.id;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => setSelected(s)}
              className="relative px-4 py-2 rounded-lg text-xs font-mono transition-colors cursor-pointer border border-[#DCD8CB]"
            >
              {isSelected && (
                <motion.span
                  layoutId="activeDiffTabIndicator"
                  transition={{ type: 'spring', bounce: 0.2, duration: 0.35 }}
                  className="absolute inset-0 bg-[#0D0D0C] rounded-lg shadow-sm z-0"
                />
              )}
              <span className={`relative z-10 transition-colors ${
                isSelected ? 'text-[#F3F1EA] font-semibold' : 'text-[#6B675C] hover:text-[#0D0D0C]'
              }`}>
                {s.name} ({s.tag})
              </span>
            </button>
          );
        })}
      </div>

      {/* Terminal Diff Window */}
      <div className="rounded-xl bg-[#0D0D0C] border border-[#2A2B31] shadow-2xl text-left overflow-hidden font-mono text-xs sm:text-sm">
        {/* Terminal Titlebar with macOS colored dots */}
        <div className="flex items-center justify-between px-4 py-3 bg-[#161618] border-b border-[#2A2B31]">
          <div className="flex items-center gap-2">
            <span className="w-3 h-3 rounded-full bg-[#FF5F56] border border-[#E0443E]" />
            <span className="w-3 h-3 rounded-full bg-[#FFBD2E] border border-[#DEA123]" />
            <span className="w-3 h-3 rounded-full bg-[#27C93F] border border-[#1AAB29]" />
            <span className="text-xs text-[#8E8E86] ml-2 font-mono">{selected.name}</span>
          </div>
          <div className="hidden sm:inline-block text-[11px] text-[#77746A] bg-[#222329] px-2.5 py-0.5 rounded border border-[#2D2E36]">
            {selected.version}
          </div>
        </div>

        {/* Terminal Command */}
        <div className="px-5 py-3 text-[#9A978B] border-b border-[#2A2B31]/60 text-xs bg-[#0D0D0C] flex items-center gap-2">
          <span className="text-[#C8F031] font-bold">$</span>
          <AnimatePresence mode="wait">
            <motion.span
              key={selected.cmd}
              initial={{ opacity: 0, x: -6 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 6 }}
              transition={{ duration: 0.2 }}
            >
              {selected.cmd.replace(/^\$\s*/, '')}
            </motion.span>
          </AnimatePresence>
          <motion.span
            animate={{ opacity: [1, 0, 1] }}
            transition={{ repeat: Infinity, duration: 0.8 }}
            className="inline-block w-1.5 h-3.5 bg-[#C8F031] align-middle"
          />
        </div>

        {/* Dual Panes Grid with Cross-fade on shift */}
        <AnimatePresence mode="wait">
          <motion.div
            key={selected.id}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.25 }}
            className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[#2A2B31] bg-[#0D0D0C]"
          >
            {/* Left Pane (Old Definition) */}
            <div className="p-4 sm:p-5 overflow-x-auto">
              <div className="flex justify-between text-[11px] font-mono uppercase tracking-wider mb-3">
                <span className="text-[#77746A] font-semibold">Old Definition</span>
                <span className="text-[#8E8E86]">Baseline</span>
              </div>
              <pre className="space-y-1 font-mono text-[12px] leading-relaxed text-[#C9C6BA]">
                {selected.oldLines.map((line, idx) => (
                  <motion.div
                    key={idx}
                    animate={
                      line.type === 'removed'
                        ? { backgroundColor: ['rgba(216, 52, 27, 0.24)', 'rgba(216, 52, 27, 0.14)', 'rgba(216, 52, 27, 0.24)'] }
                        : {}
                    }
                    transition={{ repeat: Infinity, duration: 2.5 }}
                    className={`flex items-start px-2 py-0.5 rounded transition-colors ${
                      line.type === 'removed'
                        ? 'text-[#FF9A8A] font-semibold border-l-2 border-[#D8341B]'
                        : ''
                    }`}
                  >
                    <span className="w-6 text-[#55565D] select-none shrink-0 text-right mr-3 font-mono">
                      {idx + 1}
                    </span>
                    <span className="whitespace-pre">{line.text}</span>
                  </motion.div>
                ))}
              </pre>
            </div>

            {/* Right Pane (New Definition) */}
            <div className="p-4 sm:p-5 overflow-x-auto">
              <div className="flex justify-between text-[11px] font-mono uppercase tracking-wider mb-3">
                <span className="text-[#77746A] font-semibold">New Definition</span>
                <span className="text-[#C8F031] font-bold">Detected Drift</span>
              </div>
              <pre className="space-y-1 font-mono text-[12px] leading-relaxed text-[#C9C6BA]">
                {selected.newLines.map((line, idx) => (
                  <motion.div
                    key={idx}
                    animate={
                      line.type === 'added'
                        ? { backgroundColor: ['rgba(200, 240, 49, 0.20)', 'rgba(200, 240, 49, 0.10)', 'rgba(200, 240, 49, 0.20)'] }
                        : {}
                    }
                    transition={{ repeat: Infinity, duration: 2.5 }}
                    className={`flex items-start px-2 py-0.5 rounded transition-colors ${
                      line.type === 'added'
                        ? 'text-[#C8F031] font-semibold border-l-2 border-[#C8F031]'
                        : ''
                    }`}
                  >
                    <span className="w-6 text-[#55565D] select-none shrink-0 text-right mr-3 font-mono">
                      {idx + 1}
                    </span>
                    <span className="whitespace-pre">{line.text}</span>
                  </motion.div>
                ))}
              </pre>
            </div>
          </motion.div>
        </AnimatePresence>

        {/* Alert Bar */}
        <AnimatePresence mode="wait">
          <motion.div
            key={selected.id}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.2 }}
            className="px-5 py-3.5 bg-[#0E0F12] border-t border-[#2A2B31] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
          >
            <div className="flex items-center gap-2.5">
              <ShieldAlert className="w-4 h-4 shrink-0 text-[#D8341B]" />
              <span className={`px-2 py-0.5 rounded font-bold text-[10px] tracking-wide font-mono uppercase ${
                selected.risk === 'CRITICAL'
                  ? 'bg-[#4A1512] text-[#FF5A45] border border-[#D8341B]/50'
                  : selected.risk === 'HIGH RISK'
                  ? 'bg-[#3A1A15] text-[#FF7A66] border border-[#D8341B]/40'
                  : 'bg-[#3D2C12] text-[#FBBF24] border border-[#F59E0B]/40'
              }`}>
                {selected.risk}
              </span>
              <span className="text-[#FF7A66] font-mono text-[12px]">{selected.reason}</span>
            </div>

            {/* Risk Score & Affected Agent */}
            <div className="flex items-center gap-3 text-[11px] text-[#8E8E86] font-mono">
              <div className="flex items-center gap-1.5">
                {[1, 2, 3, 4].map((bar) => (
                  <motion.span
                    key={bar}
                    initial={{ scaleY: 0 }}
                    animate={{ scaleY: 1 }}
                    transition={{ delay: bar * 0.08 }}
                    className={`w-3.5 h-1.5 rounded-sm origin-bottom ${
                      bar <= selected.meter
                        ? selected.risk === 'MEDIUM' ? 'bg-[#FBBF24]' : 'bg-[#FF7A66]'
                        : 'bg-[#33343A]'
                    }`}
                  />
                ))}
              </div>
              <span>confidence {selected.confidence}</span>
              <span className="text-[#55565D]">·</span>
              <span className="text-[#FF9A8A]">{selected.affectedAgent}</span>
            </div>
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}
