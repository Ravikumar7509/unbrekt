import React, { useState } from 'react';
import { useApi } from '../hooks/useApi';
import { ErrorBox } from '../components/ErrorBox';
import { Spinner } from '../components/Spinner';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Button } from '../../shared/ui/Button';
import { Input } from '../../shared/ui/Input';
import { TimeAgo } from '../components/TimeAgo';
import { api } from '../../shared/lib/api';
import { useAuth } from '../../auth/AuthContext';
import {
  Users,
  UserPlus,
  Crown,
  Trash2,
  Copy,
  Check,
  AlertCircle,
  CheckCircle2,
  Clock,
  ShieldCheck,
  LogOut
} from 'lucide-react';

type MemberRole = 'admin' | 'editor' | 'viewer';

interface TeamMemberItem {
  userId: string;
  email: string;
  role: MemberRole;
  addedAt?: string;
}

interface PendingInviteItem {
  _id: string;
  email: string;
  role: MemberRole;
  invitedByEmail: string;
  expiresAt: string;
  createdAt: string;
}

interface TeamMembersResponse {
  callerRole: 'owner' | MemberRole;
  owner: {
    userId: string;
    email: string;
    name?: string;
    role: 'owner';
  };
  members: TeamMemberItem[];
  invites: PendingInviteItem[];
  limits: {
    ownerPlan: string;
    maxMembers: number;
    usedSeats: number;
  };
}

interface TeamTabProps {
  projectId: string;
  onUpdated?: () => void;
}

export default function TeamTab({ projectId, onUpdated }: TeamTabProps) {
  const { user } = useAuth();
  const { data, error, loading, reload } = useApi<TeamMembersResponse>(
    `/projects/${projectId}/members`
  );

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<MemberRole>('editor');
  const [inviting, setInviting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [lastInviteUrl, setLastInviteUrl] = useState('');
  const [copiedInviteUrl, setCopiedInviteUrl] = useState(false);

  const [updatingMemberId, setUpdatingMemberId] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<TeamMemberItem | null>(null);
  const [removing, setRemoving] = useState(false);
  const [revokingInviteId, setRevokingInviteId] = useState<string | null>(null);

  const callerRole = data?.callerRole || 'viewer';
  const canManageTeam = callerRole === 'owner' || callerRole === 'admin';
  const maxMembers = data?.limits?.maxMembers ?? 1;
  const usedSeats = data?.limits?.usedSeats ?? 1;
  const seatsFull = usedSeats >= maxMembers;

  const handleSendInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim() || !canManageTeam) return;

    try {
      setInviting(true);
      setFeedback(null);
      setLastInviteUrl('');

      const res = await api<{
        invite: PendingInviteItem;
        inviteUrl: string;
      }>(`/projects/${projectId}/members/invite`, {
        method: 'POST',
        body: {
          email: inviteEmail.trim(),
          role: inviteRole
        }
      });

      setInviteEmail('');
      setLastInviteUrl(res.inviteUrl || '');
      setFeedback({
        type: 'success',
        message: `Invitation dispatched to ${res.invite?.email || 'collaborator'} (${inviteRole.toUpperCase()}).`
      });
      await reload();
      if (onUpdated) onUpdated();
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Failed to create workspace invitation.'
      });
    } finally {
      setInviting(false);
    }
  };

  const handleChangeRole = async (memberId: string, role: MemberRole) => {
    try {
      setUpdatingMemberId(memberId);
      setFeedback(null);
      await api(`/projects/${projectId}/members/${memberId}`, {
        method: 'PATCH',
        body: { role }
      });
      setFeedback({ type: 'success', message: `Member role updated to ${role.toUpperCase()}.` });
      await reload();
      if (onUpdated) onUpdated();
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'Failed to update member role.' });
    } finally {
      setUpdatingMemberId(null);
    }
  };

  const handleConfirmRemove = async () => {
    if (!removeTarget) return;
    try {
      setRemoving(true);
      setFeedback(null);
      await api(`/projects/${projectId}/members/${removeTarget.userId}`, {
        method: 'DELETE'
      });
      setRemoveTarget(null);
      await reload();
      if (onUpdated) onUpdated();
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'Failed to remove workspace member.' });
      setRemoveTarget(null);
    } finally {
      setRemoving(false);
    }
  };

  const handleRevokeInvite = async (inviteId: string) => {
    try {
      setRevokingInviteId(inviteId);
      setFeedback(null);
      await api(`/projects/${projectId}/invites/${inviteId}`, {
        method: 'DELETE'
      });
      await reload();
      if (onUpdated) onUpdated();
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'Failed to revoke invitation.' });
    } finally {
      setRevokingInviteId(null);
    }
  };

  const handleCopyInviteLink = () => {
    if (!lastInviteUrl) return;
    navigator.clipboard.writeText(lastInviteUrl);
    setCopiedInviteUrl(true);
    setTimeout(() => setCopiedInviteUrl(false), 2000);
  };

  if (loading && !data) {
    return <Spinner label="Loading workspace team access..." />;
  }

  if (error || !data) {
    return <ErrorBox message={error || 'Failed to load workspace members.'} onRetry={reload} />;
  }

  return (
    <div className="space-y-6">
      {/* Header + Seat Quota Meter */}
      <div className="rounded-2xl border border-[#DCD8CB] bg-white p-5 sm:p-6 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-[#1F5A3A]" />
            <h2 className="text-lg font-extrabold font-sans uppercase tracking-tight text-[#0D0D0C]">
              Team Access &amp; Workspace RBAC
            </h2>
            <span className="px-2 py-0.5 rounded font-mono text-[10px] font-bold uppercase bg-[#ECE9DF] text-[#0D0D0C]">
              Your role: {callerRole}
            </span>
          </div>
          <p className="text-xs font-mono text-[#6B675C]">
            Invite engineers to collaborate with granular RBAC: <strong>Admin</strong> (integrations &amp; invites),{' '}
            <strong>Editor</strong> (scans, MCP OAuth, PRs &amp; CLI pushes), <strong>Viewer</strong> (read-only).
          </p>
        </div>

        <div className="min-w-[200px] space-y-1.5 font-mono">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#6B675C] uppercase">
              Seats ({data.limits.ownerPlan.toUpperCase()})
            </span>
            <span className="font-bold text-[#0D0D0C]">
              {usedSeats} / {maxMembers >= 1000 ? 'Unlimited' : maxMembers}
            </span>
          </div>
          <div className="w-full h-2 rounded-full bg-[#F3F1EA] border border-[#DCD8CB] overflow-hidden">
            <div
              className={`h-full transition-all ${
                seatsFull ? 'bg-[#D8341B]' : 'bg-[#1F5A3A]'
              }`}
              style={{
                width: `${maxMembers >= 1000 ? 15 : Math.min(100, Math.round((usedSeats / maxMembers) * 100))}%`
              }}
            />
          </div>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-mono flex items-center gap-2.5 ${
            feedback.type === 'success'
              ? 'bg-[#E3EFE7] border-[#1F5A3A]/30 text-[#1F5A3A]'
              : 'bg-[#FDE7E2] border-[#D8341B]/30 text-[#D8341B]'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {lastInviteUrl && (
        <div className="p-4 rounded-xl border border-[#C8F031] bg-[#FAF9F5] space-y-2 font-mono text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-[#0D0D0C] uppercase">
              Shareable One-Time Invite Link
            </span>
            <button
              type="button"
              onClick={handleCopyInviteLink}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#0D0D0C] text-[#C8F031] text-[11px] font-bold cursor-pointer"
            >
              {copiedInviteUrl ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
              <span>{copiedInviteUrl ? 'Copied' : 'Copy Link'}</span>
            </button>
          </div>
          <p className="text-[11px] text-[#6B675C] break-all">{lastInviteUrl}</p>
        </div>
      )}

      {/* Invite Collaborator Form */}
      {canManageTeam ? (
        <form
          onSubmit={handleSendInvite}
          className="rounded-2xl border border-[#DCD8CB] bg-white p-5 sm:p-6 shadow-xs space-y-4"
        >
          <div className="flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-[#1F5A3A]" />
            <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-[#0D0D0C]">
              Invite Team Collaborator
            </h3>
          </div>

          {seatsFull ? (
            <div className="p-3.5 rounded-xl bg-[#FFF8E1] border border-[#A66E00]/30 text-xs font-mono text-[#7A5200] flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>
                All {maxMembers} workspace seat(s) are currently occupied on the{' '}
                <strong>{data.limits.ownerPlan.toUpperCase()}</strong> tier. Upgrade to Team (5 seats) or Pro (15 seats) to invite collaborators.
              </span>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-[1fr_180px_auto] gap-3 items-end">
              <Input
                label="Teammate Email"
                type="email"
                required
                placeholder="engineer@company.com"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
              />

              <div className="space-y-1.5">
                <label className="block text-xs font-mono uppercase tracking-wider text-[#6B675C]">
                  Workspace Role
                </label>
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as MemberRole)}
                  className="w-full px-3 py-2.5 rounded-lg border border-[#DCD8CB] bg-white font-mono text-xs text-[#0D0D0C] focus:outline-hidden focus:border-[#0D0D0C]"
                >
                  <option value="editor">Editor</option>
                  <option value="admin">Admin</option>
                  <option value="viewer">Viewer (Read-Only)</option>
                </select>
              </div>

              <Button
                type="submit"
                variant="primary"
                loading={inviting}
                className="font-mono text-xs uppercase tracking-wider py-2.5 px-5"
              >
                <UserPlus className="w-3.5 h-3.5 mr-1.5" />
                <span>Send Invite</span>
              </Button>
            </div>
          )}
        </form>
      ) : (
        <div className="p-4 rounded-xl border border-[#DCD8CB] bg-[#FAF9F5] text-xs font-mono text-[#6B675C]">
          You have <strong>{callerRole.toUpperCase()}</strong> access on this workspace. Only project owners or admins can invite or manage teammates.
        </div>
      )}

      {/* Active Members List */}
      <div className="rounded-2xl border border-[#DCD8CB] bg-white overflow-hidden shadow-xs">
        <div className="px-5 py-3.5 bg-[#F3F1EA]/70 border-b border-[#DCD8CB] flex items-center justify-between">
          <span className="font-mono text-xs font-bold uppercase tracking-wider text-[#0D0D0C]">
            Active Workspace Members ({1 + data.members.length})
          </span>
        </div>

        <div className="divide-y divide-[#DCD8CB]">
          {/* Owner Row */}
          <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-[#0D0D0C] text-[#C8F031] flex items-center justify-center shrink-0">
                <Crown className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="font-mono text-xs font-bold text-[#0D0D0C] truncate">
                  {data.owner.email}
                </div>
                <div className="font-mono text-[11px] text-[#6B675C]">
                  {data.owner.name || 'Workspace Creator'} · Full billing &amp; deletion rights
                </div>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded font-mono text-[10px] font-bold uppercase bg-[#C8F031] text-[#0D0D0C] self-start sm:self-auto shrink-0">
              Owner
            </span>
          </div>

          {data.members.map((m) => {
            const isSelf = user?.id === m.userId;
            return (
              <div
                key={m.userId}
                className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-[#0D0D0C] truncate">
                      {m.email}
                    </span>
                    {isSelf && (
                      <span className="px-1.5 py-0.2 rounded bg-[#E3EFE7] text-[#1F5A3A] font-mono text-[10px] font-bold">
                        You
                      </span>
                    )}
                  </div>
                  {m.addedAt && (
                    <div className="font-mono text-[11px] text-[#9A978B] flex items-center gap-1">
                      <span>Joined</span>
                      <TimeAgo date={m.addedAt} />
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {canManageTeam ? (
                    <select
                      disabled={updatingMemberId === m.userId}
                      value={m.role}
                      onChange={(e) => handleChangeRole(m.userId, e.target.value as MemberRole)}
                      className="px-2.5 py-1.5 rounded-lg border border-[#DCD8CB] bg-[#FAF9F5] font-mono text-xs text-[#0D0D0C]"
                    >
                      <option value="admin">Admin</option>
                      <option value="editor">Editor</option>
                      <option value="viewer">Viewer</option>
                    </select>
                  ) : (
                    <span className="px-2.5 py-1 rounded font-mono text-[10px] font-bold uppercase bg-[#ECE9DF] text-[#0D0D0C]">
                      {m.role}
                    </span>
                  )}

                  {(canManageTeam || isSelf) && (
                    <button
                      type="button"
                      onClick={() => setRemoveTarget(m)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#DCD8CB] hover:border-[#D8341B]/40 hover:bg-[#FDE7E2]/60 text-xs font-mono text-[#6B675C] hover:text-[#D8341B] transition-colors cursor-pointer"
                      title={isSelf ? 'Leave Workspace' : 'Remove Member'}
                    >
                      {isSelf ? (
                        <>
                          <LogOut className="w-3.5 h-3.5" />
                          <span>Leave</span>
                        </>
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Pending Invitations */}
      {data.invites.length > 0 && (
        <div className="rounded-2xl border border-[#DCD8CB] bg-white overflow-hidden shadow-xs">
          <div className="px-5 py-3.5 bg-[#FAF9F5] border-b border-[#DCD8CB] flex items-center gap-2">
            <Clock className="w-3.5 h-3.5 text-[#A66E00]" />
            <span className="font-mono text-xs font-bold uppercase tracking-wider text-[#0D0D0C]">
              Pending Invitations ({data.invites.length})
            </span>
          </div>
          <div className="divide-y divide-[#DCD8CB]">
            {data.invites.map((inv) => (
              <div
                key={inv._id}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-0.5 font-mono">
                  <div className="text-xs font-bold text-[#0D0D0C]">{inv.email}</div>
                  <div className="text-[11px] text-[#6B675C]">
                    Invited by {inv.invitedByEmail} · Role:{' '}
                    <strong className="uppercase">{inv.role}</strong> · Expires{' '}
                    <TimeAgo date={inv.expiresAt} />
                  </div>
                </div>
                {canManageTeam && (
                  <button
                    type="button"
                    disabled={revokingInviteId === inv._id}
                    onClick={() => handleRevokeInvite(inv._id)}
                    className="px-3 py-1.5 rounded-lg border border-[#DCD8CB] text-xs font-mono font-semibold text-[#D8341B] hover:bg-[#FDE7E2]/60 transition-colors cursor-pointer self-start sm:self-auto"
                  >
                    {revokingInviteId === inv._id ? 'Revoking...' : 'Revoke'}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(removeTarget)}
        title={user?.id === removeTarget?.userId ? 'Leave Workspace' : 'Remove Collaborator'}
        message={
          user?.id === removeTarget?.userId
            ? 'Are you sure you want to leave this shared workspace project?'
            : `Remove "${removeTarget?.email}" from this workspace? They will immediately lose access.`
        }
        confirmLabel={user?.id === removeTarget?.userId ? 'Leave Workspace' : 'Remove Member'}
        confirmVariant="danger"
        loading={removing}
        onConfirm={handleConfirmRemove}
        onCancel={() => setRemoveTarget(null)}
      />
    </div>
  );
}
