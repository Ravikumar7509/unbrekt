import mongoose, { Schema, Document, Types } from 'mongoose';

export interface IAgentMapping {
  name: string;
  tools: string[];
}

export interface IProject extends Document {
  name: string;
  userId: Types.ObjectId;
  agents: IAgentMapping[];
  slackWebhookUrl?: string;
  githubRepo?: string;
  createdAt: Date;
  updatedAt: Date;
}

const AgentMappingSchema = new Schema<IAgentMapping>(
  {
    name: { type: String, required: true },
    tools: { type: [String], default: [] }
  },
  { _id: false }
);

const ProjectSchema = new Schema<IProject>(
  {
    name: { type: String, required: true, trim: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    agents: { type: [AgentMappingSchema], default: [] },
    slackWebhookUrl: { type: String, trim: true, default: '' },
    githubRepo: { type: String, trim: true, default: '' }
  },
  { timestamps: true }
);

export const Project = mongoose.model<IProject>('Project', ProjectSchema);
