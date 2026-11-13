import mongoose, { Schema, Document, Types } from 'mongoose';

export type DependencyType = 'mcp' | 'openai' | 'api';
export type DependencyTransport = 'http' | 'stdio' | 'inline';
export type DependencySource = 'cloud' | 'cli' | 'dashboard';
export type CanaryStatus = 'never' | 'passed' | 'failed' | 'blocked_security' | 'skipped';
export type DependencyAuthType = 'none' | 'bearer' | 'oauth2';
export type McpOAuthStatus = 'disconnected' | 'connected' | 'expired' | 'error';
export type BaselineGovernanceStatus = 'unreviewed' | 'pending_approval' | 'approved' | 'drifted';

export interface IBaselineHistoryEntry {
  snapshotId: Types.ObjectId;
  hash: string;
  action: 'approved' | 'rollback';
  actorEmail: string;
  note?: string;
  at: Date;
}

export interface IMcpOAuthConfig {
  issuer?: string;
  authorizationEndpoint?: string;
  tokenEndpoint?: string;
  registrationEndpoint?: string;
  clientId?: string;
  encryptedClientSecret?: string;
  scopes?: string[];
}

export interface IDependency extends Document {
  projectId: Types.ObjectId;
  name: string;
  url: string;
  type: DependencyType;
  transport: DependencyTransport;
  source: DependencySource;
  protocolVersion?: string;
  authType?: DependencyAuthType;
  encryptedAuthToken?: string;
  oauthConfig?: IMcpOAuthConfig;
  encryptedOAuthAccessToken?: string;
  encryptedOAuthRefreshToken?: string;
  oauthTokenExpiresAt?: Date;
  oauthStatus?: McpOAuthStatus;
  oauthLastError?: string;
  canaryEnabled: boolean;
  canaryTool?: string;
  canaryArgsJson?: string;
  lastCanaryStatus?: CanaryStatus;
  lastCanaryTool?: string;
  lastCanaryLatencyMs?: number;
  lastCanaryError?: string;
  lastCanaryCheckedAt?: Date;
  lastScanStatus?: 'first_snapshot' | 'unchanged' | 'changed' | 'error';
  lastError?: string;
  lastErrorCode?: string;
  lastScannedAt?: Date;
  lastScanExecutionId?: string;
  lastAnalyzedRuleVersion?: string;
  allowInsecureHttp?: boolean;
  baselineStatus?: BaselineGovernanceStatus;
  approvedBaselineSnapshotId?: Types.ObjectId;
  latestSnapshotId?: Types.ObjectId;
  baselineApprovedBy?: string;
  baselineApprovedAt?: Date;
  baselineIntegrityHash?: string;
  baselineHistory?: IBaselineHistoryEntry[];
  createdAt: Date;
  updatedAt: Date;
}

const McpOAuthConfigSchema = new Schema<IMcpOAuthConfig>(
  {
    issuer: { type: String, trim: true },
    authorizationEndpoint: { type: String, trim: true },
    tokenEndpoint: { type: String, trim: true },
    registrationEndpoint: { type: String, trim: true },
    clientId: { type: String, trim: true },
    encryptedClientSecret: { type: String },
    scopes: { type: [String], default: [] }
  },
  { _id: false }
);

const DependencySchema = new Schema<IDependency>(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    name: { type: String, required: true, trim: true },
    url: { type: String, required: true, trim: true },
    type: {
      type: String,
      enum: ['mcp', 'openai', 'api'],
      default: 'mcp'
    },
    transport: {
      type: String,
      enum: ['http', 'stdio', 'inline'],
      default: 'http'
    },
    source: {
      type: String,
      enum: ['cloud', 'cli', 'dashboard'],
      default: 'cloud'
    },
    protocolVersion: { type: String, trim: true },
    authType: {
      type: String,
      enum: ['none', 'bearer', 'oauth2'],
      default: 'none'
    },
    encryptedAuthToken: { type: String },
    oauthConfig: { type: McpOAuthConfigSchema, default: undefined },
    encryptedOAuthAccessToken: { type: String },
    encryptedOAuthRefreshToken: { type: String },
    oauthTokenExpiresAt: { type: Date },
    oauthStatus: {
      type: String,
      enum: ['disconnected', 'connected', 'expired', 'error'],
      default: 'disconnected'
    },
    oauthLastError: { type: String },
    canaryEnabled: { type: Boolean, default: false },
    canaryTool: { type: String, trim: true },
    canaryArgsJson: { type: String, trim: true },
    lastCanaryStatus: {
      type: String,
      enum: ['never', 'passed', 'failed', 'blocked_security', 'skipped'],
      default: 'never'
    },
    lastCanaryTool: { type: String, trim: true },
    lastCanaryLatencyMs: { type: Number },
    lastCanaryError: { type: String },
    lastCanaryCheckedAt: { type: Date },
    lastScanStatus: {
      type: String,
      enum: ['first_snapshot', 'unchanged', 'changed', 'error'],
      default: 'first_snapshot'
    },
    lastError: { type: String },
    lastErrorCode: { type: String, trim: true },
    lastScannedAt: { type: Date },
    lastScanExecutionId: { type: String, trim: true },
    lastAnalyzedRuleVersion: { type: String, trim: true },
    allowInsecureHttp: { type: Boolean, default: false },
    baselineStatus: {
      type: String,
      enum: ['unreviewed', 'pending_approval', 'approved', 'drifted'],
      default: 'pending_approval',
      index: true
    },
    approvedBaselineSnapshotId: { type: Schema.Types.ObjectId, ref: 'Snapshot' },
    latestSnapshotId: { type: Schema.Types.ObjectId, ref: 'Snapshot' },
    baselineApprovedBy: { type: String, trim: true },
    baselineApprovedAt: { type: Date },
    baselineIntegrityHash: { type: String, trim: true },
    baselineHistory: {
      type: [
        {
          snapshotId: { type: Schema.Types.ObjectId, ref: 'Snapshot', required: true },
          hash: { type: String, required: true },
          action: { type: String, enum: ['approved', 'rollback'], required: true },
          actorEmail: { type: String, required: true },
          note: { type: String },
          at: { type: Date, required: true }
        }
      ],
      default: []
    }
  },
  { timestamps: true }
);

DependencySchema.index({ projectId: 1, createdAt: -1 });
DependencySchema.index({ projectId: 1, name: 1 });
DependencySchema.index({ transport: 1, lastScannedAt: 1 });

export const Dependency = mongoose.model<IDependency>('Dependency', DependencySchema);
