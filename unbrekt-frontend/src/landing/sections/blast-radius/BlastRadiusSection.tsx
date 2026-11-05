import { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Sparkles, Check, Loader2 } from 'lucide-react';

interface Scenario {
  id: string;
  title: string;
  badge: string;
  subtitle: string;
  risk: string;
  confidence: string;
  affectedAgent: string;
  affectedWorkflow: string;
  dependencyChain: string[];
  oldSchema: string;
  newSchema: string;
  changeDetail: string;
  remediation: string;
}

const scenarios: Scenario[] = [
  {
    id: 'mcp-github',
    title: 'GitHub MCP Drift',
    badge: 'MCP Protocol',
    subtitle: 'GitHub MCP :: create_issue schema change',
    risk: 'HIGH RISK',
    confidence: '96%',
    affectedAgent: 'Issue Triage Agent',
    affectedWorkflow: 'Automated Bug Filing',
    dependencyChain: ['GitHub MCP', 'mcp-client-py', 'triage-service', 'Triage Agent', 'Bug Filing Flow'],
    oldSchema: `{
  "name": "create_issue",
  "input": {
    "title": "string",
    "body": "string"
  }
}`,
    newSchema: `{
  "name": "create_issue",
  "input": {
    "title": "string",
    "body": "string",
    "repository_id": "string" // NOW REQUIRED
  }
}`,
    changeDetail: "Parameter 'repository_id' is now strictly required by the updated GitHub MCP manifest.",
    remediation: `// patch: triage_agent/handlers.py
- await mcp.call_tool("create_issue", { title, body })
+ await mcp.call_tool("create_issue", { 
+   title, 
+   body, 
+   repository_id: context.repo_id 
+ })`
  },
  {
    id: 'openai-model',
    title: 'OpenAI Strict Drift',
    badge: 'LLM Provider',
    subtitle: 'OpenAI API :: Strict Function Calling Deprecation',
    risk: 'CRITICAL',
    confidence: '99%',
    affectedAgent: 'Customer Support Agent',
    affectedWorkflow: 'Account Retrieval Flow',
    dependencyChain: ['OpenAI API v1.4', 'openai-node v4.1', 'support-worker', 'Support Agent', 'Account Verification'],
    oldSchema: `{
  "tools": [{
    "type": "function",
    "function": {
      "name": "lookup_user",
      "parameters": { "user_id": "string" }
    }
  }]
}`,
    newSchema: `{
  "tools": [{
    "type": "function",
    "function": {
      "name": "lookup_user",
      "strict": true,
      "parameters": { 
        "user_id": { "type": "string" },
        "additionalProperties": false // STRICT
      }
    }
  }]
}`,
    changeDetail: "Target model now strictly enforces structured tool definitions without dynamic schema fallback.",
    remediation: `// patch: support_agent/tools.json
- "parameters": { "user_id": "string" }
+ "parameters": {
+   "type": "object",
+   "properties": { "user_id": { "type": "string" } },
+   "required": ["user_id"],
+   "additionalProperties": false
+ }`
  },
  {
    id: 'stripe-api',
    title: 'Stripe SaaS Shift',
    badge: 'External API',
    subtitle: 'Stripe API :: customer.subscription.updated',
    risk: 'MEDIUM',
    confidence: '88%',
    affectedAgent: 'Revenue Recovery Agent',
    affectedWorkflow: 'Dunning & Invoice Retries',
    dependencyChain: ['Stripe REST API', 'stripe-python', 'dunning-service', 'Billing Agent', 'Cancel Sub Flow'],
    oldSchema: `{
  "event": "customer.subscription.updated",
  "data": {
    "object": {
      "plan": { "id": "price_123", "interval": "month" }
    }
  }
}`,
    newSchema: `{
  "event": "customer.subscription.updated",
  "data": {
    "object": {
      "items": { "data": [{ "price": { "id": "price_123" } }] }
      // field 'plan' is deprecated
    }
  }
}`,
    changeDetail: "Field 'plan' is soft-deprecated in favor of 'items.data[0].price'. Workflow will fail on next cycle.",
    remediation: `// patch: agents/recovery.py
- plan_id = event["data"]["object"]["plan"]["id"]
+ items = event["data"]["object"]["items"]["data"]
+ plan_id = items[0]["price"]["id"]`
  }
];

export default function BlastRadiusSection() {
  const [selectedScenario, setSelectedScenario] = useState<Scenario>(scenarios[0]);
  const [viewTab, setViewTab] = useState<'graph' | 'diff' | 'remediation'>('graph');
  const [isPatchGenerating, setIsPatchGenerating] = useState(false);
  const [isPatchApplied, setIsPatchApplied] = useState(false);

  const handleScenarioChange = (s: Scenario) => {
    setSelectedScenario(s);
    setIsPatchApplied(false);
    setIsPatchGenerating(false);
  };

  const handleGeneratePR = () => {
    if (isPatchApplied) return;
    setIsPatchGenerating(true);
    setTimeout(() => {
      setIsPatchGenerating(false);
      setIsPatchApplied(true);
    }, 900);
  };

  return (
    <section id="blast-radius" className="py-20 sm:py-28 bg-[#F3F1EA] border-b border-[#DCD8CB]">
      <div className="max-w-7xl mx-auto px-6">
        
        {/* Header */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5 }}
          className="mb-8"
        >
          <h2 className="text-3xl sm:text-5xl font-extrabold uppercase tracking-tight text-[#0D0D0C] font-sans">
            Interactive blast radius simulation
          </h2>
          <p className="text-base text-[#6B675C] mt-2 max-w-2xl font-sans">
            Pick a real incident below to inspect the full signal chain, schema diff, and automated pull request patch.
          </p>
        </motion.div>

        {/* Scenario Switcher Tabs with smooth sliding shift animation */}
        <div className="flex flex-wrap gap-2.5 mb-6">
          {scenarios.map((s) => {
            const isActive = selectedScenario.id === s.id;
            return (
              <button
                key={s.id}
                onClick={() => handleScenarioChange(s)}
                className="relative px-4 py-2 rounded-lg font-mono text-xs transition-colors border cursor-pointer border-[#DCD8CB]"
              >
                {isActive && (
                  <motion.span
                    layoutId="activeBlastScenario"
                    transition={{ type: 'spring', bounce: 0.2, duration: 0.35 }}
                    className="absolute inset-0 bg-[#0D0D0C] rounded-lg shadow-sm z-0"
                  />
                )}
                <span className={`relative z-10 font-semibold transition-colors ${
                  isActive ? 'text-white' : 'text-[#6B675C] hover:text-[#0D0D0C]'
                }`}>
                  {s.title}
                </span>
                <span className={`relative z-10 ml-2 transition-colors ${
                  isActive ? 'text-white/60' : 'text-[#8E8E86]'
                }`}>
                  [{s.badge}]
                </span>
              </button>
            );
          })}
        </div>

        {/* Main Canvas Card */}
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.6, delay: 0.1 }}
          className="rounded-xl border border-[#DCD8CB] bg-white overflow-hidden shadow-sm"
        >
          {/* Top Bar with animated text on shift */}
          <div className="px-5 sm:px-6 py-4 bg-[#F3F1EA]/60 border-b border-[#DCD8CB] flex flex-wrap items-center justify-between gap-3">
            <AnimatePresence mode="wait">
              <motion.div
                key={selectedScenario.id}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.2 }}
              >
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-[#0D0D0C]">{selectedScenario.subtitle}</span>
                  <motion.span
                    animate={{ scale: [1, 1.05, 1] }}
                    transition={{ repeat: Infinity, duration: 2 }}
                    className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-[#D8341B]/15 text-[#D8341B]"
                  >
                    {selectedScenario.risk}
                  </motion.span>
                </div>
                <p className="text-xs text-[#6B675C] mt-0.5 font-mono">{selectedScenario.changeDetail}</p>
              </motion.div>
            </AnimatePresence>

            {/* View Mode Tabs with smooth sliding indicator */}
            <div className="flex items-center rounded-lg border border-[#DCD8CB] bg-white p-0.5 text-xs font-mono relative overflow-x-auto max-w-full shrink-0">
              {(['graph', 'diff', 'remediation'] as const).map((mode) => {
                const isCurrent = viewTab === mode;
                const label = mode === 'graph' ? 'Dependency Graph' : mode === 'diff' ? 'Schema Diff' : 'PR Patch';
                return (
                  <button
                    key={mode}
                    onClick={() => setViewTab(mode)}
                    className="relative px-3 py-1 rounded transition-colors cursor-pointer text-xs whitespace-nowrap shrink-0"
                  >
                    {isCurrent && (
                      <motion.span
                        layoutId="activeBlastMode"
                        transition={{ type: 'spring', bounce: 0.2, duration: 0.35 }}
                        className="absolute inset-0 bg-[#0D0D0C] rounded z-0"
                      />
                    )}
                    <span className={`relative z-10 transition-colors ${
                      isCurrent ? 'text-white font-medium' : 'text-[#6B675C] hover:text-[#0D0D0C]'
                    }`}>
                      {label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Body */}
          <div className="p-5 sm:p-7">
            <AnimatePresence mode="wait">
              {/* TAB 1: DEPENDENCY GRAPH */}
              {viewTab === 'graph' && (
                <motion.div
                  key={`graph-${selectedScenario.id}`}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.25 }}
                  className="py-4"
                >
                  <div className="text-xs font-mono text-[#6B675C] mb-8 text-center">
                    Signal propagation path: External Provider → Internal Service → Agent → Workflow
                  </div>

                  <div className="flex flex-col md:flex-row items-center justify-between gap-2.5 max-w-4xl mx-auto">
                    {selectedScenario.dependencyChain.map((node, idx) => {
                      const isLast = idx === selectedScenario.dependencyChain.length - 1;
                      const isFirst = idx === 0;

                      return (
                        <div key={idx} className="flex flex-col md:flex-row items-center w-full md:w-auto gap-2.5">
                          <motion.div
                            initial={{ opacity: 0, scale: 0.92, y: 10 }}
                            animate={{ 
                              opacity: 1, 
                              scale: 1, 
                              y: 0,
                              ...(isLast ? { boxShadow: ['0 0 0 0 rgba(216, 52, 27, 0.4)', '0 0 0 8px rgba(216, 52, 27, 0)'] } : {})
                            }}
                            transition={{ 
                              duration: 0.35, 
                              delay: idx * 0.08,
                              ...(isLast ? { boxShadow: { repeat: Infinity, duration: 2 } } : {})
                            }}
                            className={`w-full md:w-auto min-w-[130px] p-3 rounded-lg border text-center transition-colors ${
                              isLast
                                ? 'bg-[#FDE7E2] border-[#D8341B] text-[#D8341B] font-bold shadow-xs'
                                : isFirst
                                ? 'bg-[#F3F1EA] border-[#0D0D0C] text-[#0D0D0C] font-semibold'
                                : 'bg-white border-[#DCD8CB] text-[#0D0D0C]'
                            }`}
                          >
                            <div className="text-[9px] font-mono text-[#6B675C] uppercase tracking-wider mb-0.5">
                              {idx === 0 ? 'SOURCE' : idx === 1 ? 'SDK' : idx === 2 ? 'SERVICE' : idx === 3 ? 'AGENT' : 'WORKFLOW'}
                            </div>
                            <div className="text-xs font-mono truncate">{node}</div>
                          </motion.div>
                          {!isLast && (
                            <div className="text-[#6B675C] font-mono text-sm hidden md:flex items-center justify-center relative w-6">
                              <span>→</span>
                              <motion.span
                                animate={{ x: [-8, 8], opacity: [0, 1, 0] }}
                                transition={{ repeat: Infinity, duration: 1.4, delay: idx * 0.22, ease: 'easeInOut' }}
                                className="absolute w-1.5 h-1.5 rounded-full bg-[#C8F031] pointer-events-none"
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </motion.div>
              )}

              {/* TAB 2: SCHEMA DIFF */}
              {viewTab === 'diff' && (
                <motion.div
                  key={`diff-${selectedScenario.id}`}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.25 }}
                  className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs font-mono"
                >
                  <div className="rounded-lg bg-[#0D0D0C] text-[#C9C6BA] p-4">
                    <div className="text-[11px] text-[#77746A] uppercase mb-2">Old Definition (Baseline)</div>
                    <pre className="overflow-x-auto leading-relaxed">
                      <code>{selectedScenario.oldSchema}</code>
                    </pre>
                  </div>

                  <div className="rounded-lg bg-[#0D0D0C] text-[#C9C6BA] p-4 border border-[#D8341B]/40">
                    <div className="text-[11px] text-[#C8F031] uppercase mb-2">New Definition (Detected Drift)</div>
                    <pre className="overflow-x-auto leading-relaxed">
                      <code>{selectedScenario.newSchema}</code>
                    </pre>
                  </div>
                </motion.div>
              )}

              {/* TAB 3: REMEDIATION PATCH */}
              {viewTab === 'remediation' && (
                <motion.div
                  key={`rem-${selectedScenario.id}`}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.25 }}
                  className="space-y-3 text-xs"
                >
                  <div className="flex items-center justify-between text-xs text-[#6B675C]">
                    <span className="font-mono">Automated GitHub Pull Request Patch</span>
                    <button
                      onClick={handleGeneratePR}
                      disabled={isPatchGenerating}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0D0D0C] text-white font-mono text-xs transition-colors hover:bg-[#202127] cursor-pointer"
                    >
                      {isPatchGenerating ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C8F031]" />
                          <span>Generating PR...</span>
                        </>
                      ) : isPatchApplied ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[#C8F031]" />
                          <span>PR #104 Ready on GitHub</span>
                        </>
                      ) : (
                        <>
                          <Sparkles className="w-3.5 h-3.5 text-[#C8F031]" />
                          <span>Generate Automated PR</span>
                        </>
                      )}
                    </button>
                  </div>
                  <pre className="p-4 rounded-lg bg-[#0D0D0C] text-[#C9C6BA] font-mono overflow-x-auto leading-relaxed">
                    <code>{selectedScenario.remediation}</code>
                  </pre>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Impact Metric Bar with animated text change on shift */}
            <AnimatePresence mode="wait">
              <motion.div
                key={selectedScenario.id}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.22 }}
                className="mt-6 pt-5 border-t border-[#DCD8CB] grid grid-cols-2 md:grid-cols-4 gap-3 text-xs font-mono"
              >
                <div className="p-3 rounded-lg bg-[#F3F1EA] border border-[#DCD8CB] hover:border-[#1F5A3A] transition-colors">
                  <span className="text-[#6B675C] block text-[10px] mb-0.5">AFFECTED AGENT</span>
                  <span className="text-[#0D0D0C] font-semibold">{selectedScenario.affectedAgent}</span>
                </div>
                <div className="p-3 rounded-lg bg-[#F3F1EA] border border-[#DCD8CB] hover:border-[#D8341B] transition-colors">
                  <span className="text-[#6B675C] block text-[10px] mb-0.5">AFFECTED WORKFLOW</span>
                  <span className="text-[#D8341B] font-semibold">{selectedScenario.affectedWorkflow}</span>
                </div>
                <div className="p-3 rounded-lg bg-[#F3F1EA] border border-[#DCD8CB] hover:border-[#1F5A3A] transition-colors">
                  <span className="text-[#6B675C] block text-[10px] mb-0.5">IMPACT CONFIDENCE</span>
                  <span className="text-[#1F5A3A] font-semibold">{selectedScenario.confidence}</span>
                </div>
                <div className="p-3 rounded-lg bg-[#F3F1EA] border border-[#DCD8CB] transition-colors">
                  <span className="text-[#6B675C] block text-[10px] mb-0.5">ACTION REQUIRED</span>
                  <span className="text-[#0D0D0C] font-semibold">Update Tool Call Payload</span>
                </div>
              </motion.div>
            </AnimatePresence>

          </div>
        </motion.div>

      </div>
    </section>
  );
}
