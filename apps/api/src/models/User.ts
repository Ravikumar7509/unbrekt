import mongoose, { Schema, Document } from 'mongoose';

export interface IUser extends Document {
  name?: string;
  email: string;
  passwordHash?: string;
  avatar?: string;
  providers?: ('password' | 'google' | 'github')[];
  plan: 'free' | 'developer' | 'team' | 'pro' | 'enterprise';
  role: 'user' | 'admin';
  status: 'active' | 'suspended';
  tokenVersion: number;
  failedLoginAttempts: number;
  lockUntil?: Date;
  resetTokenHash?: string;
  resetTokenExpires?: Date;
  twoFactorEnabled: boolean;
  encryptedTwoFactorSecret?: string;
  encryptedPendingTwoFactorSecret?: string;
  twoFactorBackupCodeHashes?: string[];
  twoFactorLastStep?: number;
  failed2faAttempts: number;
  subscriptionProvider?: 'stripe' | 'razorpay' | 'upi_qr' | 'manual' | null;
  subscriptionId?: string;
  subscriptionCustomerId?: string;
  subscriptionStatus?:
    | 'none'
    | 'active'
    | 'trialing'
    | 'authenticated'
    | 'past_due'
    | 'canceled'
    | 'halted'
    | 'completed';
  subscriptionBillingCycle?: 'monthly' | 'annual' | null;
  subscriptionCurrentPeriodEnd?: Date | null;
  cancelAtPeriodEnd?: boolean;
  hasUsedTrial?: boolean;
  trialStartedAt?: Date | null;
  trialEndsAt?: Date | null;
  trialPlan?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const UserSchema = new Schema<IUser>(
  {
    name: { type: String, trim: true, default: '' },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String },
    avatar: { type: String, trim: true },
    providers: { type: [String], default: ['password'] },
    plan: {
      type: String,
      enum: ['free', 'developer', 'team', 'pro', 'enterprise'],
      default: 'free'
    },
    role: {
      type: String,
      enum: ['user', 'admin'],
      default: 'user'
    },
    status: {
      type: String,
      enum: ['active', 'suspended'],
      default: 'active'
    },
    tokenVersion: { type: Number, default: 0 },
    failedLoginAttempts: { type: Number, default: 0 },
    lockUntil: { type: Date },
    resetTokenHash: { type: String },
    resetTokenExpires: { type: Date },
    twoFactorEnabled: { type: Boolean, default: false },
    encryptedTwoFactorSecret: { type: String },
    encryptedPendingTwoFactorSecret: { type: String },
    twoFactorBackupCodeHashes: { type: [String], default: [] },
    twoFactorLastStep: { type: Number },
    failed2faAttempts: { type: Number, default: 0 },
    subscriptionProvider: {
      type: String,
      enum: ['stripe', 'razorpay', 'upi_qr', 'manual'],
      default: null
    },
    subscriptionId: { type: String, trim: true, index: true },
    subscriptionCustomerId: { type: String, trim: true },
    subscriptionStatus: {
      type: String,
      enum: ['none', 'active', 'trialing', 'authenticated', 'past_due', 'canceled', 'halted', 'completed'],
      default: 'none'
    },
    subscriptionBillingCycle: {
      type: String,
      enum: ['monthly', 'annual'],
      default: null
    },
    subscriptionCurrentPeriodEnd: { type: Date, default: null },
    cancelAtPeriodEnd: { type: Boolean, default: false },
    hasUsedTrial: { type: Boolean, default: false, index: true },
    trialStartedAt: { type: Date, default: null },
    trialEndsAt: { type: Date, default: null },
    trialPlan: { type: String, default: null }
  },
  { timestamps: true }
);

export const User = mongoose.model<IUser>('User', UserSchema);
