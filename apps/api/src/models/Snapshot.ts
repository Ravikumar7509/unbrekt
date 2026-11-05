import mongoose, { Schema, Document, Types } from 'mongoose';
import type { MCPTool } from '@depsense/core';

export interface ISnapshot extends Document {
  dependencyId: Types.ObjectId;
  hash: string;
  tools: MCPTool[];
  createdAt: Date;
}

const SnapshotSchema = new Schema<ISnapshot>(
  {
    dependencyId: { type: Schema.Types.ObjectId, ref: 'Dependency', required: true, index: true },
    hash: { type: String, required: true },
    tools: { type: [Schema.Types.Mixed as any], default: [] }
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

export const Snapshot = mongoose.model<ISnapshot>('Snapshot', SnapshotSchema);
