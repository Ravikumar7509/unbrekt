import mongoose, { Schema, Document, Types } from 'mongoose';

export interface IApiKey extends Document {
  userId: Types.ObjectId;
  name: string;
  keyPrefix: string;
  keyHash: string;
  lastUsedAt?: Date;
  expiresAt?: Date | null;
  revokedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const ApiKeySchema = new Schema<IApiKey>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    keyPrefix: { type: String, required: true, trim: true },
    keyHash: { type: String, required: true, unique: true, index: true },
    lastUsedAt: { type: Date },
    expiresAt: { type: Date, default: null },
    revokedAt: { type: Date, default: null, index: true }
  },
  { timestamps: true }
);

export const ApiKey = mongoose.model<IApiKey>('ApiKey', ApiKeySchema);
