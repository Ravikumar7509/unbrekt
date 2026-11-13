import mongoose, { Schema, Document } from 'mongoose';

export interface IWorkerHeartbeat extends Document {
  workerId: string;
  hostname: string;
  pid: number;
  concurrency: number;
  activeJobs: number;
  processedCount: number;
  failedCount: number;
  status: 'online' | 'draining' | 'stopped';
  startedAt: Date;
  lastHeartbeatAt: Date;
}

const WorkerHeartbeatSchema = new Schema<IWorkerHeartbeat>(
  {
    workerId: { type: String, required: true, unique: true },
    hostname: { type: String, required: true },
    pid: { type: Number, required: true },
    concurrency: { type: Number, default: 5 },
    activeJobs: { type: Number, default: 0 },
    processedCount: { type: Number, default: 0 },
    failedCount: { type: Number, default: 0 },
    status: {
      type: String,
      enum: ['online', 'draining', 'stopped'],
      default: 'online',
      index: true
    },
    startedAt: { type: Date, default: Date.now },
    lastHeartbeatAt: { type: Date, default: Date.now, index: { expires: '24h' } }
  },
  { timestamps: false }
);

export const WorkerHeartbeat = mongoose.model<IWorkerHeartbeat>(
  'WorkerHeartbeat',
  WorkerHeartbeatSchema
);
