import mongoose, { Schema, Document } from 'mongoose';

export interface IPaymentTransaction extends Document {
  userId: mongoose.Types.ObjectId;
  userEmail: string;
  orderId: string;
  plan: 'developer' | 'team' | 'pro' | 'enterprise';
  billingCycle: 'monthly' | 'annual';
  amount: number;
  currency: string;
  provider: 'upi_qr' | 'razorpay' | 'stripe' | 'manual';
  paymentId?: string; // Razorpay payment ID or UPI transaction UTR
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
    amount: { type: Number, required: true },
    currency: { type: String, uppercase: true, default: 'INR' },
    provider: {
      type: String,
      enum: ['upi_qr', 'razorpay', 'stripe', 'manual'],
      default: 'upi_qr'
    },
    paymentId: { type: String, trim: true },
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

export const PaymentTransaction = mongoose.model<IPaymentTransaction>(
  'PaymentTransaction',
  PaymentTransactionSchema
);
