import { useScanTrace } from './useScanTrace';
import { Radio } from 'lucide-react';

const monitoredAgents = ['support-agent', 'billing-agent', 'search-agent', 'triage-bot'];

/** Full-width real-time scanner band with interactive waveform trace and agent chips. */
export default function LiveScan() {
  const { canvasRef, activeAlert } = useScanTrace();

  return (
    <section className="bg-[#0D0D0C] text-[#F3F1EA] py-10 border-b border-[#2A2B31] overflow-hidden select-none">
      <div className="max-w-7xl mx-auto px-6">
        {/* Header bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
          <div className="flex items-center gap-2.5 font-mono text-xs uppercase tracking-wider text-[#C8F031]">
            <Radio className="w-4 h-4 text-[#C8F031] animate-pulse" />
            <span className="font-bold">LIVE SCAN</span>
            <span className="text-[#6B675C]">/</span>
            <span className="text-[#A8A59A]">dependency drift monitor</span>
          </div>

          <div className="font-mono text-xs text-[#77746A]">
            Active poll rate: 5s · 4 agent fleets monitored
          </div>
        </div>

        {/* Oscilloscope Canvas & Alert Banner */}
        <div className="relative bg-[#161618] border border-[#2A2B31] rounded-xl p-4 overflow-hidden mb-6">
          <canvas ref={canvasRef} className="w-full h-24 block" />

          {/* Active Spike Flag */}
          {activeAlert && (
            <div className="absolute top-3 right-3 sm:top-4 sm:right-4 max-w-[calc(100%-1.5rem)] bg-[#3A1A15] border border-[#D8341B]/50 px-3 py-1.5 rounded-md flex items-center gap-2 font-mono text-xs text-[#FF7A66] animate-bounce truncate z-10">
              <span className="w-2 h-2 rounded-full bg-[#D8341B] animate-ping shrink-0" />
              <span className="font-bold uppercase shrink-0">[{activeAlert.severity}]</span>
              <span className="truncate">{activeAlert.tool}: {activeAlert.detail}</span>
            </div>
          )}
        </div>

        {/* Monitored Agent Chips */}
        <div className="flex items-center gap-2 flex-wrap font-mono text-xs">
          <span className="text-[#77746A] mr-2">Downstream agents:</span>
          {monitoredAgents.map((agent) => {
            const isHit = activeAlert?.affectedAgent === agent;
            return (
              <span
                key={agent}
                className={`px-3 py-1 rounded-md border transition-all duration-300 ${
                  isHit
                    ? 'bg-[#D8341B]/20 border-[#D8341B] text-[#FF9A8A] font-bold scale-105'
                    : 'bg-[#1C1D24] border-[#2A2B31] text-[#A8A59A]'
                }`}
              >
                {agent} {isHit && '⚡'}
              </span>
            );
          })}
        </div>
      </div>
    </section>
  );
}
