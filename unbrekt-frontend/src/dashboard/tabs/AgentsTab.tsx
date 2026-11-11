import { useState } from 'react';
import { Button } from '../../shared/ui/Button';
import { api } from '../../shared/lib/api';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Bot, Plus, Trash2, X, Check, Save, AlertCircle, GitBranch, Search, Sparkles } from 'lucide-react';

export interface AgentMapping {
  name: string;
  tools: string[];
}

interface DiscoveredAgentCandidate {
  name: string;
  tools: string[];
  sourceFiles: string[];
  confidence: number;
  kind: 'mcp_config' | 'agent_code';
}

interface AgentsTabProps {
  projectId: string;
  initialAgents?: AgentMapping[];
  defaultGithubRepo?: string;
  callerRole?: 'owner' | 'admin' | 'editor' | 'viewer';
  onSaved?: () => void;
}

export default function AgentsTab({
  projectId,
  initialAgents = [],
  defaultGithubRepo = '',
  callerRole = 'owner',
  onSaved
}: AgentsTabProps) {
  const canEditAgents = callerRole !== 'viewer';
  const [agentsDraft, setAgentsDraft] = useState<AgentMapping[] | null>(null);
  const agents = agentsDraft ?? initialAgents;
  const setAgents = (next: AgentMapping[]) => setAgentsDraft(next);
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [saveError, setSaveError] = useState('');

  // Per-agent tool input state
  const [toolInputs, setToolInputs] = useState<Record<number, string>>({});

  // Opt-in GitHub Repo Discovery state
  const [discoveryOpen, setDiscoveryOpen] = useState(false);
  const [repoSlugDraft, setRepoSlugDraft] = useState<string | null>(null);
  const repoSlugInput = repoSlugDraft ?? defaultGithubRepo;
  const setRepoSlugInput = (val: string) => setRepoSlugDraft(val);
  const [discovering, setDiscovering] = useState(false);
  const [discoveryError, setDiscoveryError] = useState('');
  const [discoveryResult, setDiscoveryResult] = useState<{
    repo: string;
    defaultBranch: string;
    scannedFiles: string[];
    discoveredAgents: DiscoveredAgentCandidate[];
    rateLimited?: boolean;
    authRequired?: boolean;
    warning?: string;
  } | null>(null);
  const [selectedDiscovered, setSelectedDiscovered] = useState<Record<string, boolean>>({});
  const [importNotice, setImportNotice] = useState('');

  const [agentToRemoveIdx, setAgentToRemoveIdx] = useState<number | null>(null);

  const handleAddAgent = () => {
    setAgents([...agents, { name: '', tools: [] }]);
  };

  const handleRequestRemoveAgent = (idx: number) => {
    const agent = agents[idx];
    if (!agent?.name && (!agent?.tools || agent.tools.length === 0)) {
      handleRemoveAgent(idx);
    } else {
      setAgentToRemoveIdx(idx);
    }
  };

  const handleConfirmRemoveAgent = () => {
    if (agentToRemoveIdx !== null) {
      handleRemoveAgent(agentToRemoveIdx);
      setAgentToRemoveIdx(null);
    }
  };

  const handleRemoveAgent = (idx: number) => {
    setAgents(agents.filter((_, i) => i !== idx));
  };

  const handleAgentNameChange = (idx: number, name: string) => {
    const updated = [...agents];
    updated[idx].name = name;
    setAgents(updated);
  };

  const handleAddTool = (idx: number) => {
    const raw = (toolInputs[idx] || '').trim();
    if (!raw) return;

    const updated = [...agents];
    if (!updated[idx].tools.includes(raw)) {
      updated[idx].tools.push(raw);
    }
    setAgents(updated);
    setToolInputs({ ...toolInputs, [idx]: '' });
  };

  const handleRemoveTool = (agentIdx: number, toolName: string) => {
    const updated = [...agents];
    updated[agentIdx].tools = updated[agentIdx].tools.filter((t) => t !== toolName);
    setAgents(updated);
  };

  const handleSave = async () => {
    try {
      setSaving(true);
      setSaveError('');
      setSaveSuccess(false);

      // Clean empty agent names
      const validAgents = agents
        .filter((a) => a.name.trim().length > 0)
        .map((a) => ({
          name: a.name.trim(),
          tools: a.tools
        }));

      await api(`/projects/${projectId}/agents`, {
        method: 'PUT',
        body: { agents: validAgents }
      });

      setAgentsDraft(null);
      setSaveSuccess(true);
      setImportNotice('');
      setTimeout(() => setSaveSuccess(false), 3000);
      if (onSaved) onSaved();
    } catch (err: any) {
      setSaveError(err.message || 'Failed to save agent mappings.');
    } finally {
      setSaving(false);
    }
  };

  const handleDiscoverFromGithub = async () => {
    try {
      setDiscovering(true);
      setDiscoveryError('');
      setImportNotice('');
      const trimmedRepo = repoSlugInput.trim();
      const res = await api<{
        repo: string;
        defaultBranch: string;
        scannedFiles: string[];
        discoveredAgents: DiscoveredAgentCandidate[];
        rateLimited?: boolean;
        authRequired?: boolean;
        warning?: string;
      }>(`/projects/${projectId}/discover-agents`, {
        method: 'POST',
        body: trimmedRepo ? { githubRepo: trimmedRepo } : {}
      });
      setDiscoveryResult(res);
      const initialChecks: Record<string, boolean> = {};
      for (const cand of res.discoveredAgents || []) {
        initialChecks[cand.name] = true;
      }
      setSelectedDiscovered(initialChecks);
    } catch (err: any) {
      setDiscoveryError(err?.message || 'Failed to scan GitHub repository for agents.');
    } finally {
      setDiscovering(false);
    }
  };

  const handleImportDiscovered = () => {
    if (!discoveryResult?.discoveredAgents?.length) return;
    const chosen = discoveryResult.discoveredAgents.filter(
      (cand) => selectedDiscovered[cand.name] !== false
    );
    if (chosen.length === 0) return;

    const merged = agents.map((a) => ({ name: a.name, tools: [...a.tools] }));
    let importedCount = 0;

    for (const cand of chosen) {
      const existing = merged.find(
        (a) => a.name.trim().toLowerCase() === cand.name.trim().toLowerCase()
      );
      if (existing) {
        for (const tool of cand.tools) {
          if (!existing.tools.includes(tool)) {
            existing.tools.push(tool);
          }
        }
      } else {
        merged.push({ name: cand.name, tools: [...cand.tools] });
      }
      importedCount++;
    }

    setAgents(merged);
    setImportNotice(
      `Imported ${importedCount} discovered agent(s) into your draft mappings. Click "Save Mappings" to persist.`
    );
    setDiscoveryOpen(false);
  };

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold font-sans uppercase tracking-tight text-[#0D0D0C]">
            Agent & Workflow Mapping
          </h2>
          <p className="text-xs text-[#6B675C] font-mono mt-0.5">
            Define which AI agents call which tools to automatically compute blast radius when tools change.
          </p>
        </div>

        {canEditAgents && (
          <div className="flex flex-wrap items-center gap-2 sm:gap-3 shrink-0">
            <Button
              variant="outline"
              onClick={() => {
                setDiscoveryOpen((v) => !v);
                setDiscoveryError('');
              }}
              className="text-xs py-2 px-3.5 border-[#DCD8CB] hover:bg-[#F3F1EA] whitespace-nowrap"
            >
              <GitBranch className="w-3.5 h-3.5 mr-1.5 text-[#1F5A3A]" />
              <span>Discover from GitHub</span>
            </Button>

            <Button
              variant="outline"
              onClick={handleAddAgent}
              className="text-xs py-2 px-3.5 border-[#DCD8CB] hover:bg-[#F3F1EA] whitespace-nowrap"
            >
              <Plus className="w-4 h-4 mr-1.5" />
              <span>Add Agent</span>
            </Button>

            <Button
              variant="primary"
              loading={saving}
              onClick={handleSave}
              className="text-xs py-2 px-4 font-mono uppercase tracking-wider whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5 mr-1.5" />
              <span>Save Mappings</span>
            </Button>
          </div>
        )}
      </div>

      {/* Opt-In GitHub Auto-Discovery Panel */}
      {discoveryOpen && (
        <div className="rounded-xl border border-[#0D0D0C]/25 bg-white p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCD8CB] pb-3">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#1F5A3A]" />
              <h3 className="font-mono font-bold text-xs uppercase tracking-wider text-[#0D0D0C]">
                Opt-In GitHub Repository Agent Discovery
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setDiscoveryOpen(false)}
              className="p-1 text-[#6B675C] hover:text-[#0D0D0C] cursor-pointer"
              aria-label="Close discovery panel"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <p className="text-xs font-mono text-[#6B675C] leading-relaxed">
            Read-only AST &amp; MCP config scanner inspects <code className="text-[#0D0D0C]">mcp.json</code>,{' '}
            <code className="text-[#0D0D0C]">claude_desktop_config.json</code>, and agent source files using your configured Project PAT (if set in Integrations) or public GitHub read access.
          </p>

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={repoSlugInput}
              onChange={(e) => setRepoSlugInput(e.target.value)}
              placeholder="owner/repository (defaults to project repo in Integrations)"
              className="flex-1 px-3 py-2 rounded-lg border border-[#DCD8CB] bg-[#FAF9F5] font-mono text-xs text-[#0D0D0C] focus:outline-hidden focus:border-[#0D0D0C]"
            />
            <Button
              type="button"
              variant="primary"
              loading={discovering}
              onClick={handleDiscoverFromGithub}
              className="text-xs py-2 px-4 font-mono gap-1.5 shrink-0"
            >
              <Search className="w-3.5 h-3.5" />
              <span>{discovering ? 'Scanning Repo...' : 'Scan Repository'}</span>
            </Button>
          </div>

          {discoveryError && (
            <div className="p-3 rounded-lg bg-[#FDE7E2] border border-[#D8341B]/30 flex items-center gap-2 text-xs font-mono text-[#D8341B]">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{discoveryError}</span>
            </div>
          )}

          {discoveryResult && (
            <div className="space-y-3 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#6B675C] bg-[#F3F1EA] px-3 py-2 rounded-lg">
                <span>
                  Repo: <strong className="text-[#0D0D0C]">{discoveryResult.repo}</strong> ({discoveryResult.defaultBranch})
                </span>
                <span>
                  Inspected <strong className="text-[#0D0D0C]">{discoveryResult.scannedFiles.length}</strong> files · Found{' '}
                  <strong className="text-[#1F5A3A]">{discoveryResult.discoveredAgents.length}</strong> agent(s)
                </span>
              </div>

              {discoveryResult.warning && (
                <div className="p-3 rounded-lg bg-[#FFF8E1] border border-[#A66E00]/30 text-xs font-mono text-[#7A5200]">
                  {discoveryResult.warning}
                </div>
              )}

              {discoveryResult.discoveredAgents.length > 0 && (
                <div className="space-y-2.5">
                  {discoveryResult.discoveredAgents.map((cand) => {
                    const checked = selectedDiscovered[cand.name] !== false;
                    return (
                      <label
                        key={cand.name}
                        className="flex items-start gap-3 p-3.5 rounded-xl border border-[#DCD8CB] bg-[#FAF9F5] hover:border-[#0D0D0C]/40 cursor-pointer transition-colors"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setSelectedDiscovered({ ...selectedDiscovered, [cand.name]: e.target.checked })
                          }
                          className="mt-1 rounded border-[#DCD8CB] accent-[#0D0D0C]"
                        />
                        <div className="flex-1 min-w-0 space-y-1.5 font-mono">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-bold text-[#0D0D0C]">{cand.name}</span>
                            <div className="flex items-center gap-1.5">
                              <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-white border border-[#DCD8CB] text-[#1F5A3A]">
                                {cand.kind === 'mcp_config' ? 'MCP Config' : 'Agent Code'}
                              </span>
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-[#C8F031] text-[#0D0D0C]">
                                {cand.confidence}% confidence
                              </span>
                            </div>
                          </div>
                          {cand.sourceFiles.length > 0 && (
                            <div className="text-[10px] text-[#6B675C] truncate">
                              Sources: {cand.sourceFiles.join(', ')}
                            </div>
                          )}
                          <div className="flex flex-wrap gap-1.5">
                            {cand.tools.map((t) => (
                              <span
                                key={t}
                                className="px-2 py-0.5 rounded text-[10px] bg-white border border-[#DCD8CB] text-[#0D0D0C]"
                              >
                                {t}
                              </span>
                            ))}
                          </div>
                        </div>
                      </label>
                    );
                  })}

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <Button
                      type="button"
                      variant="primary"
                      onClick={handleImportDiscovered}
                      className="text-xs py-2 px-4 font-mono uppercase tracking-wider"
                    >
                      <Check className="w-3.5 h-3.5 mr-1.5" />
                      <span>Import Selected Agents</span>
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {importNotice && (
        <div className="p-3.5 rounded-xl bg-[#FFF8E1] border border-[#A66E00]/30 flex items-center justify-between gap-2.5 text-xs font-mono text-[#7A5200]">
          <span>{importNotice}</span>
          <button
            type="button"
            onClick={() => setImportNotice('')}
            className="p-0.5 hover:opacity-75 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Save Alerts */}
      {saveSuccess && (
        <div className="p-3.5 rounded-xl bg-[#E3EFE7] border border-[#1F5A3A]/30 flex items-center gap-2.5 text-xs text-[#1F5A3A] font-semibold animate-in fade-in duration-150">
          <Check className="w-4 h-4" />
          <span>Agent mappings saved successfully! Blast radius calculations are now active.</span>
        </div>
      )}

      {saveError && (
        <div className="p-3.5 rounded-xl bg-[#FDE7E2] border border-[#D8341B]/30 flex items-center gap-2.5 text-xs text-[#D8341B] animate-in fade-in duration-150">
          <AlertCircle className="w-4 h-4" />
          <span>{saveError}</span>
        </div>
      )}

      {/* Agents List */}
      {agents.length === 0 ? (
        <div className="rounded-xl border border-[#DCD8CB] bg-white p-10 text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-[#F3F1EA] text-[#1F5A3A] flex items-center justify-center mx-auto">
            <Bot className="w-6 h-6" />
          </div>
          <h3 className="text-base font-bold font-sans uppercase tracking-tight text-[#0D0D0C]">
            No Agents Configured
          </h3>
          <p className="text-xs text-[#6B675C] max-w-sm mx-auto font-mono leading-relaxed">
            Map agents (e.g. "billing-agent", "support-bot") to their dependent tool names to visualize blast radius during schema drift.
          </p>
          <Button variant="primary" onClick={handleAddAgent} className="text-xs py-2 px-4">
            <Plus className="w-4 h-4 mr-1.5" />
            <span>Add First Agent</span>
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          {agents.map((agent, idx) => (
            <div
              key={idx}
              className="rounded-xl border border-[#DCD8CB] bg-white p-5 sm:p-6 shadow-xs space-y-4"
            >
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-2 grow max-w-md">
                  <Bot className="w-4 h-4 text-[#1F5A3A] shrink-0" />
                  <input
                    type="text"
                    placeholder="Agent name (e.g. billing-agent, triage-bot)"
                    value={agent.name}
                    onChange={(e) => handleAgentNameChange(idx, e.target.value)}
                    className="w-full px-3 py-1.5 rounded-md border border-[#DCD8CB] bg-[#F3F1EA]/60 font-mono text-xs font-bold text-[#0D0D0C] focus:outline-none focus:border-[#1F5A3A]"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => handleRequestRemoveAgent(idx)}
                  className="p-1.5 text-[#9A978B] hover:text-[#D8341B] rounded hover:bg-[#FDE7E2]/50 transition-colors"
                  title="Remove agent"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              {/* Tools Input & Chips */}
              <div className="space-y-2">
                <label className="block text-[11px] font-mono uppercase tracking-wider text-[#6B675C]">
                  Consumed Tools & MCP Operations
                </label>

                {/* Chips */}
                <div className="flex flex-wrap items-center gap-2">
                  {agent.tools.map((t) => (
                    <span
                      key={t}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#F3F1EA] border border-[#DCD8CB] font-mono text-xs text-[#0D0D0C]"
                    >
                      <span>{t}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveTool(idx, t)}
                        className="text-[#9A978B] hover:text-[#D8341B]"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}

                  {/* Add Tool Input */}
                  <div className="flex items-center gap-1 w-full sm:w-auto">
                    <input
                      type="text"
                      placeholder="Add tool (e.g. create_issue) + Enter"
                      value={toolInputs[idx] || ''}
                      onChange={(e) =>
                        setToolInputs({ ...toolInputs, [idx]: e.target.value })
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddTool(idx);
                        }
                      }}
                      className="px-2.5 py-1 rounded border border-dashed border-[#DCD8CB] text-xs font-mono bg-white focus:outline-none focus:border-[#1F5A3A] w-full sm:w-64 max-w-full"
                    />
                    <button
                      type="button"
                      onClick={() => handleAddTool(idx)}
                      className="p-1 rounded bg-[#F3F1EA] hover:bg-[#EAE6D9] text-[#0D0D0C] text-xs font-mono font-bold shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Agent Removal Confirmation Modal */}
      <ConfirmDialog
        isOpen={agentToRemoveIdx !== null}
        title="Remove Agent Mapping"
        message={`Are you sure you want to remove agent "${
          agentToRemoveIdx !== null && agents[agentToRemoveIdx]?.name
            ? agents[agentToRemoveIdx].name
            : 'this agent'
        }"? Any mapped tools will be unlinked until saved.`}
        confirmLabel="Remove Agent"
        confirmVariant="danger"
        onConfirm={handleConfirmRemoveAgent}
        onCancel={() => setAgentToRemoveIdx(null)}
      />
    </div>
  );
}
