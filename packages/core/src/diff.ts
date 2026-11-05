import type {
  ChangeItem,
  ChangeKind,
  ChangeSeverity,
  DiffResult,
  MCPTool,
  MCPToolInputSchema,
  RiskLevel
} from './types.js';

/** Inspects inputSchema properties and required fields to detect added, removed, or modified parameters. */
function diffSchemas(
  toolName: string,
  oldSchema?: MCPToolInputSchema,
  newSchema?: MCPToolInputSchema
): ChangeItem[] {
  const changes: ChangeItem[] = [];

  const oldProps = oldSchema?.properties || {};
  const newProps = newSchema?.properties || {};
  const oldRequired = new Set(oldSchema?.required || []);
  const newRequired = new Set(newSchema?.required || []);

  const allKeys = new Set([...Object.keys(oldProps), ...Object.keys(newProps)]);

  for (const key of allKeys) {
    const hasOld = key in oldProps;
    const hasNew = key in newProps;

    if (hasOld && !hasNew) {
      changes.push({
        tool: toolName,
        kind: 'param_removed',
        severity: 'medium',
        detail: `Parameter "${key}" was removed from schema.`
      });
    } else if (!hasOld && hasNew) {
      const isRequired = newRequired.has(key);
      changes.push({
        tool: toolName,
        kind: isRequired ? 'required_param_added' : 'schema_modified',
        severity: isRequired ? 'high' : 'low',
        detail: isRequired
          ? `New required parameter "${key}" added.`
          : `New optional parameter "${key}" added.`
      });
    } else {
      // Both exist: check type differences
      const oldType = oldProps[key]?.type;
      const newType = newProps[key]?.type;
      if (oldType && newType && oldType !== newType) {
        changes.push({
          tool: toolName,
          kind: 'param_type_changed',
          severity: 'high',
          detail: `Parameter "${key}" type changed from "${oldType}" to "${newType}".`
        });
      }

      // Check if existing param was made required
      const wasRequired = oldRequired.has(key);
      const isNowRequired = newRequired.has(key);
      if (!wasRequired && isNowRequired) {
        changes.push({
          tool: toolName,
          kind: 'required_param_added',
          severity: 'high',
          detail: `Existing parameter "${key}" is now required.`
        });
      }
    }
  }

  return changes;
}

/** Compares two arrays of MCP tools to detect tool-level and schema-level changes and calculate overall risk and confidence. */
export function diffSnapshots(
  oldTools: MCPTool[],
  newTools: MCPTool[]
): DiffResult {
  const changes: ChangeItem[] = [];

  const oldMap = new Map(oldTools.map((t) => [t.name, t]));
  const newMap = new Map(newTools.map((t) => [t.name, t]));

  // Check removed tools
  for (const [name, oldTool] of oldMap.entries()) {
    if (!newMap.has(name)) {
      changes.push({
        tool: name,
        kind: 'tool_removed',
        severity: 'critical',
        detail: `Tool "${name}" was removed completely from MCP server.`
      });
    }
  }

  // Check added tools and modified tools
  for (const [name, newTool] of newMap.entries()) {
    const oldTool = oldMap.get(name);
    if (!oldTool) {
      changes.push({
        tool: name,
        kind: 'tool_added',
        severity: 'low',
        detail: `New tool "${name}" was introduced.`
      });
      continue;
    }

    // Check description changes
    if (oldTool.description && newTool.description && oldTool.description !== newTool.description) {
      changes.push({
        tool: name,
        kind: 'description_changed',
        severity: 'low',
        detail: `Description changed: "${oldTool.description}" -> "${newTool.description}".`
      });
    }

    // Check schema changes
    const schemaChanges = diffSchemas(name, oldTool.inputSchema, newTool.inputSchema);
    changes.push(...schemaChanges);
  }

  if (changes.length === 0) {
    return {
      hasChanges: false,
      risk: 'none',
      confidence: 100,
      changes: []
    };
  }

  // Compute maximum risk level
  let highestRisk: RiskLevel = 'low';
  if (changes.some((c) => c.severity === 'critical')) {
    highestRisk = 'critical';
  } else if (changes.some((c) => c.severity === 'high')) {
    highestRisk = 'high';
  } else if (changes.some((c) => c.severity === 'medium')) {
    highestRisk = 'medium';
  }

  // Confidence is high for deterministic schema diffs
  const confidence = changes.every((c) => c.kind === 'description_changed') ? 85 : 98;

  return {
    hasChanges: true,
    risk: highestRisk,
    confidence,
    changes
  };
}
