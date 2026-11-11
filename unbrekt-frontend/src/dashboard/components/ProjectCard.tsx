import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Bot, Trash2, Users } from 'lucide-react';
import { TimeAgo } from './TimeAgo';
import { ConfirmDialog } from './ConfirmDialog';

export interface ProjectData {
  _id: string;
  name: string;
  userId: string;
  callerRole?: 'owner' | 'admin' | 'editor' | 'viewer';
  membersCount?: number;
  githubAuthMode?: 'pat' | 'app';
  githubInstallationId?: number;
  agents?: { name: string; tools: string[] }[];
  slackWebhookUrl?: string;
  hasSlackWebhook?: boolean;
  githubRepo?: string;
  githubToken?: string;
  hasGithubToken?: boolean;
  createdAt: string;
  updatedAt: string;
}

interface ProjectCardProps {
  project: ProjectData;
  onDelete: (id: string) => Promise<void>;
}

export const ProjectCard: React.FC<ProjectCardProps> = ({ project, onDelete }) => {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const handleDelete = async () => {
    try {
      setDeleting(true);
      await onDelete(project._id);
    } finally {
      setDeleting(false);
      setConfirmOpen(false);
    }
  };

  return (
    <>
      <div className="group rounded-xl border border-[#DCD8CB] bg-white p-6 hover:border-[#1F5A3A] transition-all duration-200 shadow-xs flex flex-col justify-between">
        <div>
          {/* Header & Delete */}
          <div className="flex items-start justify-between gap-3 mb-3">
            <Link
              to={`/app/projects/${project._id}`}
              className="text-lg font-bold font-sans uppercase tracking-tight text-[#0D0D0C] hover:text-[#1F5A3A] transition-colors truncate flex-1"
              title={project.name}
            >
              {project.name}
            </Link>

            {(!project.callerRole || project.callerRole === 'owner') ? (
              <button
                type="button"
                onClick={() => setConfirmOpen(true)}
                className="p-1.5 text-[#9A978B] hover:text-[#D8341B] rounded hover:bg-[#FDE7E2]/50 transition-colors shrink-0 cursor-pointer"
                title="Delete Project"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            ) : (
              <span className="px-2 py-0.5 rounded font-mono text-[10px] font-bold uppercase tracking-wider bg-[#ECE9DF] text-[#0D0D0C] shrink-0">
                {project.callerRole}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-[#6B675C] mb-4">
            <span>Created</span>
            <TimeAgo date={project.createdAt} />
            {(project.membersCount ?? 0) > 0 && (
              <>
                <span className="text-[#DCD8CB]">·</span>
                <span className="inline-flex items-center gap-1 text-[#1F5A3A] font-semibold">
                  <Users className="w-3 h-3" />
                  <span>{1 + (project.membersCount ?? 0)} seats</span>
                </span>
              </>
            )}
          </div>

          {/* Stats Bar */}
          <div className="flex items-center gap-2 py-2 px-3 bg-[#F3F1EA] rounded-md text-xs font-mono text-[#6B675C]">
            <Bot className="w-3.5 h-3.5 text-[#1F5A3A] shrink-0" />
            <span className="truncate">
              {project.agents?.length || 0} mapped{' '}
              {project.agents?.length === 1 ? 'agent' : 'agents'}
            </span>
          </div>
        </div>

        {/* Footer Link */}
        <div className="mt-6 pt-4 border-t border-[#DCD8CB]/60 flex items-center justify-between gap-2">
          <span className="font-mono text-[11px] text-[#9A978B] uppercase tracking-wider truncate">
            Dependencies & changes
          </span>
          <Link
            to={`/app/projects/${project._id}`}
            className="inline-flex items-center gap-1 font-mono text-xs font-bold uppercase tracking-wider text-[#0D0D0C] group-hover:text-[#1F5A3A] transition-colors whitespace-nowrap shrink-0"
          >
            <span>Open</span>
            <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
          </Link>
        </div>
      </div>

      <ConfirmDialog
        isOpen={confirmOpen}
        title="Delete Project"
        message={`Are you sure you want to delete "${project.name}"? All registered MCP dependencies, schema snapshots, and change history will be permanently deleted.`}
        confirmLabel="Delete Project"
        loading={deleting}
        onConfirm={handleDelete}
        onCancel={() => setConfirmOpen(false)}
      />
    </>
  );
};
