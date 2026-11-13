import mongoose, { Schema, Document, Types } from 'mongoose';

export interface IAdminAuditLog extends Document {
  adminId: Types.ObjectId;
  adminEmail: string;
  action: string;
  targetType?: string;
  targetId?: string;
  details?: string;
  ip?: string;
  createdAt: Date;
}

const AdminAuditLogSchema = new Schema<IAdminAuditLog>(
  {
    adminId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    adminEmail: { type: String, required: true, lowercase: true, trim: true },
    action: { type: String, required: true, index: true },
    targetType: { type: String, trim: true },
    targetId: { type: String, trim: true },
    details: { type: String, trim: true },
    ip: { type: String, trim: true },
    createdAt: { type: Date, default: Date.now, index: { expires: '180d' } }
  },
  { timestamps: false }
);

AdminAuditLogSchema.index({ createdAt: -1 });
AdminAuditLogSchema.index({ action: 1, createdAt: -1 });

export const AdminAuditLog = mongoose.model<IAdminAuditLog>('AdminAuditLog', AdminAuditLogSchema);
