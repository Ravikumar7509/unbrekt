const tickerEvents = [
  { severity: 'CRITICAL', text: 'openai-v1.4: strict function calling enforced' },
  { severity: 'HIGH', text: 'create_issue: repository_id now required' },
  { severity: 'MEDIUM', text: 'stripe-api: enum value "all" removed' },
  { severity: 'HIGH', text: 'mailer-sdk: v4 drops send_batch()' },
  { severity: 'HIGH', text: 'postgres-mcp: run_query param renamed' },
  { severity: 'MEDIUM', text: 'slack-oauth: scope chat:write:bot migrated' },
  { severity: 'LOW', text: 'github-api: rate limit headers updated' },
  { severity: 'CRITICAL', text: 'auth0-mcp: token format changed to RS256' },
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
