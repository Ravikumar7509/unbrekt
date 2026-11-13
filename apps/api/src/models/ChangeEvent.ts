import mongoose, { Schema, Document, Types } from 'mongoose';
import type { ChangeCategory, ChangeItem, RiskLevel } from '@unbrekt/core';

export type ChangeEventCategory = ChangeCategory | 'mixed';

export interface IChangeEvent extends Document {
  projectId: Types.ObjectId;
  dependencyId: Types.ObjectId;
  fromSnapshotId?: Types.ObjectId;
  toSnapshotId?: Types.ObjectId;
  risk: RiskLevel;
  confidence: number;
  category?: ChangeEventCategory;
  changes: ChangeItem[];
  affectedAgents: string[];
  status: 'open' | 'acknowledged' | 'resolved' | 'muted';
  resolutionNote?: string;
  ruleVersion?: string;
  baselineSnapshotId?: Types.ObjectId;
  approvedChange?: boolean;
  createdAt: Date;
}

const ChangeEventSchema = new Schema<IChangeEvent>(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    dependencyId: { type: Schema.Types.ObjectId, ref: 'Dependency', required: true, index: true },
    fromSnapshotId: { type: Schema.Types.ObjectId, ref: 'Snapshot' },
    toSnapshotId: { type: Schema.Types.ObjectId, ref: 'Snapshot' },
    risk: {
      type: String,
      enum: ['none', 'low', 'medium', 'high', 'critical'],
      required: true
    },
    confidence: { type: Number, required: true },
    category: {
      type: String,
      enum: ['schema', 'security', 'mixed'],
      default: 'schema',
      index: true
    },
    changes: { type: [Schema.Types.Mixed as any], default: [] },
    affectedAgents: { type: [String], default: [] },
    status: {
      type: String,
      enum: ['open', 'acknowledged', 'resolved', 'muted'],
      default: 'open',
      index: true
    },
    resolutionNote: { type: String },
    ruleVersion: { type: String, trim: true },
    baselineSnapshotId: { type: Schema.Types.ObjectId, ref: 'Snapshot' },
    approvedChange: { type: Boolean, default: false }
  },
  { timestamps: { createdAt: true, updatedAt: true } }
);

ChangeEventSchema.index({ projectId: 1, createdAt: -1 });
ChangeEventSchema.index({ projectId: 1, status: 1, createdAt: -1 });
ChangeEventSchema.index({ projectId: 1, category: 1, createdAt: -1 });
ChangeEventSchema.index({ projectId: 1, risk: 1, createdAt: -1 });
ChangeEventSchema.index({ dependencyId: 1, createdAt: -1 });

export const ChangeEvent = mongoose.model<IChangeEvent>('ChangeEvent', ChangeEventSchema);
