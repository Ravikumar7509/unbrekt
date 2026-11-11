import mongoose, { Schema, Document, Types } from 'mongoose';
import type { ProjectMemberRole } from './Project.js';

export type ProjectInviteStatus = 'pending' | 'accepted' | 'revoked';

export interface IProjectInvite extends Document {
  projectId: Types.ObjectId;
  invitedByUserId: Types.ObjectId;
  invitedByEmail: string;
  email: string;
  role: ProjectMemberRole;
  tokenHash: string;
  status: ProjectInviteStatus;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const ProjectInviteSchema = new Schema<IProjectInvite>(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    invitedByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    invitedByEmail: { type: String, required: true, trim: true, lowercase: true },
    email: { type: String, required: true, trim: true, lowercase: true, index: true },
    role: {
      type: String,
      enum: ['admin', 'editor', 'viewer'],
      default: 'editor'
    },
    tokenHash: { type: String, required: true, unique: true },
    status: {
      type: String,
      enum: ['pending', 'accepted', 'revoked'],
      default: 'pending',
      index: true
    },
    expiresAt: {
      type: Date,
      required: true,
      default: () => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
    }
  },
  { timestamps: true }
);

ProjectInviteSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 });

export const ProjectInvite = mongoose.model<IProjectInvite>('ProjectInvite', ProjectInviteSchema);
