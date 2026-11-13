import mongoose, { Schema, Document } from 'mongoose';

export interface IPaymentTransaction extends Document {
  userId: mongoose.Types.ObjectId;
  userEmail: string;
  orderId: string;
  plan: 'developer' | 'team' | 'pro' | 'enterprise';
  billingCycle: 'monthly' | 'annual';
  billingMode?: 'one_time' | 'recurring';
  amount: number;
  currency: string;
  isTrial?: boolean;
  trialDays?: number;
  recurringAmount?: number;
  provider: 'upi_qr' | 'razorpay' | 'stripe' | 'manual';
  paymentId?: string; // Razorpay payment ID, Stripe Session/Payment ID, or UPI transaction UTR
  providerOrderId?: string; // External Razorpay order_... ID
  providerSessionId?: string; // External Stripe cs_... session ID
  providerSubscriptionId?: string; // External Stripe sub_... or Razorpay sub_... ID
  status: 'pending' | 'pending_approval' | 'completed' | 'failed' | 'refunded';
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

const PaymentTransactionSchema = new Schema<IPaymentTransaction>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    userEmail: { type: String, required: true, lowercase: true, trim: true },
    orderId: { type: String, required: true, unique: true, index: true },
    plan: {
      type: String,
      enum: ['developer', 'team', 'pro', 'enterprise'],
      required: true
    },
    billingCycle: {
      type: String,
      enum: ['monthly', 'annual'],
      default: 'monthly'
    },
    billingMode: {
      type: String,
      enum: ['one_time', 'recurring'],
      default: 'one_time'
    },
    amount: { type: Number, required: true },
    currency: { type: String, uppercase: true, default: 'INR' },
    isTrial: { type: Boolean, default: false },
    trialDays: { type: Number, default: 0 },
    recurringAmount: { type: Number, default: 0 },
    provider: {
      type: String,
      enum: ['upi_qr', 'razorpay', 'stripe', 'manual'],
      default: 'upi_qr'
    },
    paymentId: { type: String, trim: true },
    providerOrderId: { type: String, trim: true, index: true },
    providerSessionId: { type: String, trim: true, index: true },
    providerSubscriptionId: { type: String, trim: true, index: true },
    status: {
      type: String,
      enum: ['pending', 'pending_approval', 'completed', 'failed', 'refunded'],
      default: 'pending',
      index: true
    },
    notes: { type: String, trim: true }
  },
  { timestamps: true }
);

// Prevent replay or race-condition double-spend of the same external payment/UTR reference
PaymentTransactionSchema.index(
  { provider: 1, paymentId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      paymentId: { $type: 'string', $gt: '' },
      status: { $in: ['completed', 'pending_approval'] }
    }
  }
);
PaymentTransactionSchema.index({ userId: 1, createdAt: -1 });
PaymentTransactionSchema.index({ status: 1, createdAt: -1 });

export const PaymentTransaction = mongoose.model<IPaymentTransaction>(
  'PaymentTransaction',
  PaymentTransactionSchema
);
