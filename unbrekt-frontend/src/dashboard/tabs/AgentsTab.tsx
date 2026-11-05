import { useState, useEffect } from 'react';
import { Button } from '../../shared/ui/Button';
import { api } from '../../shared/lib/api';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Bot, Plus, Trash2, X, Check, Save, AlertCircle } from 'lucide-react';

export interface AgentMapping {
  name: string;
  tools: string[];
}

interface AgentsTabProps {
  projectId: string;
  initialAgents?: AgentMapping[];
  onSaved?: () => void;
}

export default function AgentsTab({
  projectId,
  initialAgents = [],
  onSaved
}: AgentsTabProps) {
  const [agents, setAgents] = useState<AgentMapping[]>(initialAgents);
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [saveError, setSaveError] = useState('');

  // Per-agent tool input state
  const [toolInputs, setToolInputs] = useState<Record<number, string>>({});

  useEffect(() => {
    setAgents(initialAgents || []);
  }, [initialAgents]);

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

      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
      if (onSaved) onSaved();
    } catch (err: any) {
      setSaveError(err.message || 'Failed to save agent mappings.');
    } finally {
      setSaving(false);
    }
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

        <div className="flex flex-wrap items-center gap-2 sm:gap-3 shrink-0">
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
      </div>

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
