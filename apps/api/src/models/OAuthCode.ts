import mongoose, { Schema, Document } from 'mongoose';

export interface IOAuthCode extends Document {
  codeHash: string;
  userId: mongoose.Types.ObjectId;
  expiresAt: Date;
  createdAt: Date;
}

const OAuthCodeSchema = new Schema<IOAuthCode>(
  {
    codeHash: { type: String, required: true, unique: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    expiresAt: { type: Date, required: true, index: { expires: 0 } }
  },
  { timestamps: true }
);

export const OAuthCode = mongoose.model<IOAuthCode>('OAuthCode', OAuthCodeSchema);
