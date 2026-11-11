import mongoose, { Schema, Document, Types } from 'mongoose';

export interface IMcpOAuthState extends Document {
  stateHash: string;
  projectId: Types.ObjectId;
  dependencyId: Types.ObjectId;
  userId: Types.ObjectId;
  codeVerifierEncrypted: string;
  issuer?: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  registrationEndpoint?: string;
  clientId: string;
  clientSecretEncrypted?: string;
  redirectUri: string;
  scopes: string[];
  expiresAt: Date;
  createdAt: Date;
}

const McpOAuthStateSchema = new Schema<IMcpOAuthState>(
  {
    stateHash: { type: String, required: true, unique: true },
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
    dependencyId: { type: Schema.Types.ObjectId, ref: 'Dependency', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    codeVerifierEncrypted: { type: String, required: true },
    issuer: { type: String, trim: true },
    authorizationEndpoint: { type: String, required: true, trim: true },
    tokenEndpoint: { type: String, required: true, trim: true },
    registrationEndpoint: { type: String, trim: true },
    clientId: { type: String, required: true, trim: true },
    clientSecretEncrypted: { type: String },
    redirectUri: { type: String, required: true, trim: true },
    scopes: { type: [String], default: [] },
    expiresAt: {
      type: Date,
      required: true,
      default: () => new Date(Date.now() + 15 * 60 * 1000)
    }
  },
  { timestamps: true }
);

McpOAuthStateSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 60 });

export const McpOAuthState = mongoose.model<IMcpOAuthState>('McpOAuthState', McpOAuthStateSchema);
