import mongoose, { Schema, Document, Types } from 'mongoose';

export type ScanJobStatus = 'queued' | 'running' | 'completed' | 'dead_letter';
export type ScanJobTrigger = 'scheduled' | 'manual' | 'oauth_callback' | 'rule_upgrade';

export interface IScanJob extends Document {
  dependencyId: Types.ObjectId;
  projectId: Types.ObjectId;
  tenantUserId: Types.ObjectId;
  trigger: ScanJobTrigger;
  priority: number;
  status: ScanJobStatus;
  attempts: number;
  maxAttempts: number;
  nextRunAt: Date;
  lockedUntil?: Date;
  workerId?: string;
  scanExecutionId?: string;
  lastError?: string;
  lastErrorCode?: string;
  startedAt?: Date;
  finishedAt?: Date;
  durationMs?: number;
  createdAt: Date;
  updatedAt: Date;
}

const ScanJobSchema = new Schema<IScanJob>(
  {
    dependencyId: { type: Schema.Types.ObjectId, ref: 'Dependency', required: true },
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    tenantUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    trigger: {
      type: String,
      enum: ['scheduled', 'manual', 'oauth_callback', 'rule_upgrade'],
      default: 'scheduled'
    },
    priority: { type: Number, default: 1, index: true },
    status: {
      type: String,
      enum: ['queued', 'running', 'completed', 'dead_letter'],
      default: 'queued',
      index: true
    },
    attempts: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 4 },
    nextRunAt: { type: Date, default: Date.now, index: true },
    lockedUntil: { type: Date, index: true },
    workerId: { type: String, trim: true },
    scanExecutionId: { type: String, trim: true },
    lastError: { type: String },
    lastErrorCode: { type: String, trim: true },
    startedAt: { type: Date },
    finishedAt: { type: Date },
    durationMs: { type: Number }
  },
  { timestamps: true }
);

// Enforces per-dependency locking and prevents duplicate queued/running jobs simultaneously
ScanJobSchema.index(
  { dependencyId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: { $in: ['queued', 'running'] }
    }
  }
);

// Primary priority dequeue scan index
ScanJobSchema.index({ status: 1, nextRunAt: 1, priority: -1, createdAt: 1 });
// Tenant concurrency & backpressure counting index
ScanJobSchema.index({ tenantUserId: 1, status: 1 });
// Auto-expire completed jobs after 7 days while keeping dead-letter jobs for operator inspection
ScanJobSchema.index(
  { finishedAt: 1 },
  {
    expireAfterSeconds: 7 * 24 * 60 * 60,
    partialFilterExpression: { status: 'completed' }
  }
);

export const ScanJob = mongoose.model<IScanJob>('ScanJob', ScanJobSchema);
