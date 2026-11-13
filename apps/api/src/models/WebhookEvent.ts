import mongoose, { Schema, Document } from 'mongoose';

export type WebhookProvider = 'razorpay' | 'stripe' | 'github';

export interface IWebhookEvent extends Document {
  provider: WebhookProvider;
  eventId: string;
  eventType: string;
  processedAt: Date;
}

const WebhookEventSchema = new Schema<IWebhookEvent>(
  {
    provider: {
      type: String,
      enum: ['razorpay', 'stripe', 'github'],
      required: true
    },
    eventId: { type: String, required: true, trim: true },
    eventType: { type: String, required: true, trim: true },
    processedAt: { type: Date, default: Date.now, index: { expires: '30d' } }
  },
  { timestamps: false }
);

WebhookEventSchema.index({ provider: 1, eventId: 1 }, { unique: true });

export const WebhookEvent = mongoose.model<IWebhookEvent>('WebhookEvent', WebhookEventSchema);
