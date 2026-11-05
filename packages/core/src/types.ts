export type RiskLevel = 'none' | 'low' | 'medium' | 'high' | 'critical';

export type ChangeSeverity = 'low' | 'medium' | 'high' | 'critical';

export type ChangeKind =
  | 'tool_removed'
  | 'tool_added'
  | 'required_param_added'
  | 'param_removed'
  | 'param_type_changed'
  | 'description_changed'
  | 'schema_modified';

export interface MCPToolProperty {
  type?: string;
  description?: string;
  enum?: any[];
  [key: string]: any;
}

export interface MCPToolInputSchema {
  type: string;
  properties?: Record<string, MCPToolProperty>;
  required?: string[];
  [key: string]: any;
}

export interface MCPTool {
  name: string;
  description?: string;
  inputSchema?: MCPToolInputSchema;
  [key: string]: any;
}

export interface SnapshotData {
  tools: MCPTool[];
  hash: string;
}

export interface ChangeItem {
  severity: ChangeSeverity;
  tool: string;
  kind: ChangeKind;
  detail: string;
}

export interface DiffResult {
  hasChanges: boolean;
  risk: RiskLevel;
  confidence: number;
  changes: ChangeItem[];
}

export type ScanStatus = 'first_snapshot' | 'unchanged' | 'changed' | 'error';
