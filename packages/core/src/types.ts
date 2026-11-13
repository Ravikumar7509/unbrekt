export type RiskLevel = 'none' | 'low' | 'medium' | 'high' | 'critical';

export type ChangeSeverity = 'low' | 'medium' | 'high' | 'critical';

export type ChangeCategory = 'schema' | 'security';

export type ChangeKind =
  | 'tool_removed'
  | 'tool_added'
  | 'required_param_added'
  | 'param_removed'
  | 'param_type_changed'
  | 'description_changed'
  | 'schema_modified'
  | 'enum_changed'
  | 'union_changed'
  | 'output_schema_changed'
  | 'strict_mode_changed'
  | 'permission_changed'
  | 'unsupported_schema_construct'
  | 'tool_poisoning_suspected';

export interface MCPToolProperty {
  type?: string | string[];
  description?: string;
  enum?: any[];
  properties?: Record<string, MCPToolProperty>;
  required?: string[];
  items?: MCPToolProperty | MCPToolProperty[] | boolean;
  prefixItems?: MCPToolProperty[];
  $defs?: Record<string, MCPToolProperty>;
  definitions?: Record<string, MCPToolProperty>;
  patternProperties?: Record<string, MCPToolProperty>;
  propertyNames?: MCPToolProperty;
  dependentSchemas?: Record<string, MCPToolProperty>;
  anyOf?: MCPToolProperty[];
  oneOf?: MCPToolProperty[];
  allOf?: MCPToolProperty[];
  not?: MCPToolProperty;
  $ref?: string;
  additionalProperties?: boolean | MCPToolProperty;
  default?: any;
  format?: string;
  pattern?: string;
  nullable?: boolean;
  [key: string]: any;
}

export interface MCPToolInputSchema {
  type?: string | string[];
  properties?: Record<string, MCPToolProperty>;
  required?: string[];
  items?: MCPToolProperty | MCPToolProperty[] | boolean;
  prefixItems?: MCPToolProperty[];
  $defs?: Record<string, MCPToolProperty>;
  definitions?: Record<string, MCPToolProperty>;
  patternProperties?: Record<string, MCPToolProperty>;
  propertyNames?: MCPToolProperty;
  dependentSchemas?: Record<string, MCPToolProperty>;
  anyOf?: MCPToolProperty[];
  oneOf?: MCPToolProperty[];
  allOf?: MCPToolProperty[];
  not?: MCPToolProperty;
  $ref?: string;
  additionalProperties?: boolean | MCPToolProperty;
  [key: string]: any;
}

export interface UnsupportedSchemaConstruct {
  tool: string;
  location: string;
  keyword: string;
  detail: string;
}

export interface MCPTool {
  name: string;
  description?: string;
  inputSchema?: MCPToolInputSchema;
  outputSchema?: MCPToolInputSchema;
  annotations?: Record<string, any>;
  strict?: boolean;
  [key: string]: any;
}

export interface SnapshotData {
  tools: MCPTool[];
  hash: string;
}

export interface SecurityFinding {
  tool: string;
  severity: ChangeSeverity;
  ruleId: string;
  location: string;
  detail: string;
  evidence?: string;
}

export interface ChangeItem {
  severity: ChangeSeverity;
  tool: string;
  kind: ChangeKind;
  detail: string;
  category?: ChangeCategory;
  path?: string;
  evidence?: string[];
}

export interface DiffResult {
  hasChanges: boolean;
  risk: RiskLevel;
  confidence: number;
  category?: ChangeCategory | 'mixed';
  changes: ChangeItem[];
  securityFindings?: SecurityFinding[];
  unsupportedConstructs?: UnsupportedSchemaConstruct[];
  ruleVersion?: string;
}

export type ScanStatus = 'first_snapshot' | 'unchanged' | 'changed' | 'error';

export type DependencyTransport = 'http' | 'stdio' | 'inline';

export type CanaryStatus = 'never' | 'passed' | 'failed' | 'blocked_security' | 'skipped';

export interface StdioCommandOptions {
  command: string;
  timeoutMs?: number;
  cwd?: string;
  env?: Record<string, string | undefined>;
  maxOutputBytes?: number;
}

export interface CanaryExecutionOptions {
  url: string;
  tools: MCPTool[];
  authToken?: string;
  canaryTool?: string;
  canaryArgsJson?: string;
  timeoutMs?: number;
  blockPrivate?: boolean;
  allowInsecureHttp?: boolean;
  allowedTools?: string[];
  requireExplicitAllowlist?: boolean;
}

export interface CanaryExecutionResult {
  status: Exclude<CanaryStatus, 'never'>;
  tool?: string;
  latencyMs?: number;
  checkedAt: string;
  error?: string;
  outputSchemaValid?: boolean;
}
