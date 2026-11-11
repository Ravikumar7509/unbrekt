import mongoose, { Schema, Document, Types } from 'mongoose';

export type ProjectMemberRole = 'admin' | 'editor' | 'viewer';
export type WorkspaceRole = ProjectMemberRole | 'owner';

export interface IProjectMember {
  userId: Types.ObjectId;
  email: string;
  role: ProjectMemberRole;
  addedAt: Date;
  addedBy?: Types.ObjectId;
}

export interface IAgentMapping {
  name: string;
  tools: string[];
}

export interface IProject extends Document {
  name: string;
  userId: Types.ObjectId;
  members?: IProjectMember[];
  agents: IAgentMapping[];
  slackWebhookUrl?: string;
  githubRepo?: string;
  encryptedGithubToken?: string;
  githubAuthMode?: 'pat' | 'app';
  githubInstallationId?: number;
  createdAt: Date;
  updatedAt: Date;
}

const AgentMappingSchema = new Schema<IAgentMapping>(
  {
    name: { type: String, required: true },
    tools: { type: [String], default: [] }
  },
  { _id: false }
);

const ProjectMemberSchema = new Schema<IProjectMember>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    email: { type: String, required: true, trim: true, lowercase: true },
    role: {
      type: String,
      enum: ['admin', 'editor', 'viewer'],
      default: 'editor'
    },
    addedAt: { type: Date, default: Date.now },
    addedBy: { type: Schema.Types.ObjectId, ref: 'User' }
  },
  { _id: false }
);

const ProjectSchema = new Schema<IProject>(
  {
    name: { type: String, required: true, trim: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    members: { type: [ProjectMemberSchema], default: [] },
    agents: { type: [AgentMappingSchema], default: [] },
    slackWebhookUrl: { type: String, trim: true, default: '' },
    githubRepo: { type: String, trim: true, default: '' },
    encryptedGithubToken: { type: String, default: '' },
    githubAuthMode: {
      type: String,
      enum: ['pat', 'app'],
      default: 'pat'
    },
    githubInstallationId: { type: Number }
  },
  { timestamps: true }
);

ProjectSchema.index({ 'members.userId': 1 });

export const Project = mongoose.model<IProject>('Project', ProjectSchema);
