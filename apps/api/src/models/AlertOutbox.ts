import mongoose, { Schema, Document, Types } from 'mongoose';

export type AlertOutboxStatus = 'pending' | 'processing' | 'sent' | 'dead_letter';

export interface IAlertOutbox extends Document {
  projectId: Types.ObjectId;
  dependencyId: Types.ObjectId;
  changeEventId: Types.ObjectId;
  tenantUserId: Types.ObjectId;
  idempotencyKey: string;
  userEmail: string;
  payload: Record<string, any>;
  status: AlertOutboxStatus;
  attempts: number;
  maxAttempts: number;
  nextAttemptAt: Date;
  lockedUntil?: Date;
  lastError?: string;
  sentAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const AlertOutboxSchema = new Schema<IAlertOutbox>(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    dependencyId: { type: Schema.Types.ObjectId, ref: 'Dependency', required: true },
    changeEventId: { type: Schema.Types.ObjectId, ref: 'ChangeEvent', required: true },
    tenantUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    idempotencyKey: { type: String, required: true, unique: true },
    userEmail: { type: String, required: true, trim: true },
    payload: { type: Schema.Types.Mixed, required: true },
    status: {
      type: String,
      enum: ['pending', 'processing', 'sent', 'dead_letter'],
      default: 'pending',
      index: true
    },
    attempts: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 5 },
    nextAttemptAt: { type: Date, default: Date.now, index: true },
    lockedUntil: { type: Date },
    lastError: { type: String },
    sentAt: { type: Date }
  },
  { timestamps: true }
);

AlertOutboxSchema.index({ status: 1, nextAttemptAt: 1 });
AlertOutboxSchema.index(
  { sentAt: 1 },
  {
    expireAfterSeconds: 7 * 24 * 60 * 60,
    partialFilterExpression: { status: 'sent' }
  }
);

export const AlertOutbox = mongoose.model<IAlertOutbox>('AlertOutbox', AlertOutboxSchema);
