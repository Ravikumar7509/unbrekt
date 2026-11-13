import mongoose, { Schema, Document, Types } from 'mongoose';

export interface IAlertLog extends Document {
  userId: Types.ObjectId;
  projectId?: Types.ObjectId;
  projectName?: string;
  dependencyName?: string;
  channel: 'email' | 'slack';
  recipient: string;
  subject: string;
  risk: string;
  status: 'sent' | 'failed';
  error?: string;
  createdAt: Date;
}

const AlertLogSchema = new Schema<IAlertLog>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    projectId: { type: Schema.Types.ObjectId, ref: 'Project' },
    projectName: { type: String, default: '' },
    dependencyName: { type: String, default: '' },
    channel: { type: String, enum: ['email', 'slack'], required: true },
    recipient: { type: String, required: true },
    subject: { type: String, required: true },
    risk: { type: String, default: 'high' },
    status: { type: String, enum: ['sent', 'failed'], default: 'sent' },
    error: { type: String }
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

AlertLogSchema.index({ userId: 1, createdAt: -1 });
AlertLogSchema.index({ createdAt: -1 });

export const AlertLog = mongoose.model<IAlertLog>('AlertLog', AlertLogSchema);
