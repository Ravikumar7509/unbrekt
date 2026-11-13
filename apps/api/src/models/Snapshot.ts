import mongoose, { Schema, Document, Types } from 'mongoose';
import type { MCPTool } from '@unbrekt/core';

export interface ISnapshot extends Document {
  projectId?: Types.ObjectId;
  dependencyId: Types.ObjectId;
  hash: string;
  tools: MCPTool[];
  ruleVersion?: string;
  integrityHash?: string;
  commitState?: 'committed' | 'pending';
  isApprovedBaseline?: boolean;
  createdAt: Date;
}

const SnapshotSchema = new Schema<ISnapshot>(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', index: true },
    dependencyId: { type: Schema.Types.ObjectId, ref: 'Dependency', required: true, index: true },
    hash: { type: String, required: true },
    tools: { type: [Schema.Types.Mixed as any], default: [] },
    ruleVersion: { type: String, trim: true },
    integrityHash: { type: String, trim: true },
    commitState: {
      type: String,
      enum: ['committed', 'pending'],
      default: 'committed'
    },
    isApprovedBaseline: { type: Boolean, default: false }
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

SnapshotSchema.index({ dependencyId: 1, createdAt: -1 });
SnapshotSchema.index({ projectId: 1, dependencyId: 1, createdAt: -1 });

export const Snapshot = mongoose.model<ISnapshot>('Snapshot', SnapshotSchema);
