const tickerEvents = [
  { severity: 'CRITICAL', text: 'fetch_secret: hidden prompt override detected [SECURITY]' },
  { severity: 'HIGH', text: 'create_issue: repository_id now required' },
  { severity: 'MEDIUM', text: 'stripe-api: nested enum value "all" removed' },
  { severity: 'CRITICAL', text: 'export_audit: covert curl exfiltration pattern flagged [SECURITY]' },
  { severity: 'HIGH', text: 'postgres-mcp: execute_query outputSchema mutated' },
  { severity: 'HIGH', text: 'openai-tools: strict function parameter type changed' },
  { severity: 'MEDIUM', text: 'github-mcp: tool annotation destructiveHint flipped to true' },
  { severity: 'CRITICAL', text: 'auth0-mcp: bearer token parameter type narrowed' },
];

/** Scrolling dark alert marquee showing live detected dependency changes. */
export default function Ticker() {
  return (
    <div
      aria-label="Recent breaking changes feed"
      className="bg-[#0D0D0C] text-[#C9C6BA] font-mono text-[12px] overflow-hidden whitespace-nowrap border-b border-[#2A2B31] select-none py-2"
    >
      <div className="inline-flex animate-marquee hover:[animation-play-state:paused]">
        {/* Render twice for seamless continuous loop */}
        {[...tickerEvents, ...tickerEvents].map((evt, idx) => (
          <span key={idx} className="inline-flex items-center mx-6">
            <span
              className={`px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider mr-2 text-white ${
                evt.severity === 'CRITICAL'
                  ? 'bg-[#D8341B]'
                  : evt.severity === 'HIGH'
                  ? 'bg-[#C2570C]'
                  : evt.severity === 'MEDIUM'
                  ? 'bg-[#8A6D00]'
                  : 'bg-[#55606B]'
              }`}
            >
              {evt.severity}
            </span>
            <span className="text-[#C9C6BA]">{evt.text}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
