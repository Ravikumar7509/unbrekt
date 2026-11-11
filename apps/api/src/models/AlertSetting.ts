import mongoose, { Schema, Document, Types } from 'mongoose';

export interface IAlertSetting extends Document {
  userId: Types.ObjectId;
  minRiskLevel: 'low' | 'medium' | 'high' | 'critical';
  alwaysAlertOnSecurity: boolean;
  emailEnabled: boolean;
  emailRecipient?: string;
  slackEnabled: boolean;
  slackWebhookUrl?: string;
  createdAt: Date;
  updatedAt: Date;
}

const AlertSettingSchema = new Schema<IAlertSetting>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
    minRiskLevel: {
      type: String,
      enum: ['low', 'medium', 'high', 'critical'],
      default: 'high'
    },
    alwaysAlertOnSecurity: { type: Boolean, default: true },
    emailEnabled: { type: Boolean, default: true },
    emailRecipient: { type: String, trim: true },
    slackEnabled: { type: Boolean, default: false },
    slackWebhookUrl: { type: String, trim: true }
  },
  { timestamps: true }
);

export const AlertSetting = mongoose.model<IAlertSetting>('AlertSetting', AlertSettingSchema);
