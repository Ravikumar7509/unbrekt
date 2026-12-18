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

  const agentsCount = project.agents?.length || 0;

  return (
    <>
      <div className="group rounded-2xl border border-[#DCD8CB] bg-white p-6 hover:border-[#0D0D0C] hover:shadow-md transition-all duration-200 flex flex-col justify-between">
        <div>
          <div className="flex items-start justify-between gap-3 mb-2">
            <Link
              to={`/app/projects/${project._id}`}
              className="text-lg font-extrabold font-sans tracking-tight text-[#0D0D0C] group-hover:text-[#1F5A3A] transition-colors truncate flex-1"
              title={project.name}
            >
              {project.name}
            </Link>

            {!project.callerRole || project.callerRole === 'owner' ? (
              <button
                type="button"
                onClick={() => setConfirmOpen(true)}
                className="p-1.5 text-[#9A978B] hover:text-[#D8341B] rounded-lg hover:bg-[#FDE7E2]/60 transition-colors shrink-0 cursor-pointer"
                title="Delete project"
                aria-label={`Delete ${project.name}`}
              >
                <Trash2 className="w-4 h-4" />
              </button>
            ) : (
              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold capitalize bg-[#F3F1EA] text-[#0D0D0C] shrink-0">
                {project.callerRole}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-[#6B675C] mb-5">
            <span>Created</span>
            <TimeAgo date={project.createdAt} />
            {(project.membersCount ?? 0) > 0 && (
              <>
                <span className="text-[#DCD8CB]">·</span>
                <span className="inline-flex items-center gap-1 text-[#1F5A3A] font-medium">
                  <Users className="w-3.5 h-3.5" />
                  <span>{1 + (project.membersCount ?? 0)} members</span>
                </span>
              </>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 py-2.5 px-3.5 bg-[#FAF9F5] border border-[#DCD8CB]/70 rounded-xl text-xs text-[#6B675C]">
            <span className="inline-flex items-center gap-2 truncate">
              <Bot className="w-3.5 h-3.5 text-[#1F5A3A] shrink-0" />
              <span className="font-medium text-[#0D0D0C]">
                {agentsCount} mapped {agentsCount === 1 ? 'agent' : 'agents'}
              </span>
            </span>
            {project.githubRepo && (
              <span className="font-mono text-[11px] text-[#6B675C] truncate max-w-[120px]">
                {project.githubRepo}
              </span>
            )}
          </div>
        </div>

        <div className="mt-5 pt-4 border-t border-[#DCD8CB]/60 flex items-center justify-between gap-2">
          <span className="text-xs text-[#6B675C] truncate">
            Endpoints, changes &amp; alerts
          </span>
          <Link
            to={`/app/projects/${project._id}`}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0D0D0C] group-hover:text-[#1F5A3A] transition-colors whitespace-nowrap shrink-0"
          >
            <span>Open</span>
            <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
          </Link>
        </div>
      </div>

      <ConfirmDialog
        isOpen={confirmOpen}
        title="Delete Project?"
        message={`Delete "${project.name}" and all of its endpoints and change history?`}
        confirmLabel="Delete Project"
        confirmVariant="danger"
        loading={deleting}
        onConfirm={handleDelete}
        onCancel={() => setConfirmOpen(false)}
      />
    </>
  );
};
