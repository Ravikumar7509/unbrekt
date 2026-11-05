import mongoose, { Schema, Document, Types } from 'mongoose';

export type DependencyType = 'mcp' | 'openai' | 'api';

export interface IDependency extends Document {
  projectId: Types.ObjectId;
  name: string;
  url: string;
  type: DependencyType;
  protocolVersion?: string;
  encryptedAuthToken?: string;
  lastScanStatus?: 'first_snapshot' | 'unchanged' | 'changed' | 'error';
  lastError?: string;
  lastScannedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const DependencySchema = new Schema<IDependency>(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    name: { type: String, required: true, trim: true },
    url: { type: String, required: true, trim: true },
    type: {
      type: String,
      enum: ['mcp', 'openai', 'api'],
      default: 'mcp'
    },
    protocolVersion: { type: String, trim: true },
    encryptedAuthToken: { type: String },
    lastScanStatus: {
      type: String,
      enum: ['first_snapshot', 'unchanged', 'changed', 'error'],
      default: 'first_snapshot'
    },
    lastError: { type: String },
    lastScannedAt: { type: Date }
  },
  { timestamps: true }
);

export const Dependency = mongoose.model<IDependency>('Dependency', DependencySchema);
