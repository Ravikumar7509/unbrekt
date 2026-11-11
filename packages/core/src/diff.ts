import { deterministicStringify } from './hash.js';
import { analyzeToolSecurity, analyzeToolsSecurity, securityFindingsToChangeItems } from './security.js';
import type {
  ChangeItem,
  DiffResult,
  MCPTool,
  MCPToolInputSchema,
  MCPToolProperty,
  RiskLevel,
  SecurityFinding
} from './types.js';

const MAX_SCHEMA_DEPTH = 12;

function clipText(val: string, maxLen = 140): string {
  const clean = val.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 3)}...`;
}

function formatTypeSet(node?: MCPToolProperty): string[] {
  if (!node) return [];
  const raw = Array.isArray(node.type)
    ? node.type.filter((t): t is string => typeof t === 'string')
    : typeof node.type === 'string'
    ? [node.type]
    : [];
  const set = new Set(raw);
  if (node.nullable === true) {
    set.add('null');
  }
  return Array.from(set).sort();
}

function sameStringArrays(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((v, i) => v === b[i]);
}

function formatNodeTypeLabel(types: string[]): string {
  if (types.length === 0) return 'unspecified';
  return types.length === 1 ? types[0] : types.join(' | ');
}

/** Recursively compares two JSON Schema nodes (inputSchema or outputSchema). */
function diffSchemaNodes(
  toolName: string,
  oldNode: MCPToolProperty | MCPToolInputSchema | undefined,
  newNode: MCPToolProperty | MCPToolInputSchema | undefined,
  pathPrefix: string,
  options: { isOutputSchema?: boolean } = {},
  depth = 0
): ChangeItem[] {
  if (depth > MAX_SCHEMA_DEPTH) return [];
  if (!oldNode && !newNode) return [];

  const changes: ChangeItem[] = [];
  const isOutput = Boolean(options.isOutputSchema);
  const pathLabel = pathPrefix || (isOutput ? 'outputSchema' : 'inputSchema');
  const itemPathPrefix = isOutput
    ? pathPrefix
      ? `outputSchema.${pathPrefix}`
      : 'outputSchema'
    : pathPrefix || undefined;

  // 1. Type & nullable / type-array union checks (meaningful on property/branch paths)
  if (pathPrefix) {
    const oldTypes = formatTypeSet(oldNode);
    const newTypes = formatTypeSet(newNode);
    if (oldTypes.length > 0 && newTypes.length > 0 && !sameStringArrays(oldTypes, newTypes)) {
      const removedTypes = oldTypes.filter((t) => !newTypes.includes(t));
      const involvesUnion =
        oldTypes.length > 1 ||
        newTypes.length > 1 ||
        Array.isArray(oldNode?.type) ||
        Array.isArray(newNode?.type) ||
        Boolean(oldNode?.nullable) ||
        Boolean(newNode?.nullable);

      if (involvesUnion) {
        changes.push({
          tool: toolName,
          kind: isOutput ? 'output_schema_changed' : 'union_changed',
          severity: removedTypes.length > 0 || isOutput ? 'high' : 'medium',
          category: 'schema',
          path: itemPathPrefix,
          detail: isOutput
            ? `Output field "${pathLabel}" type union changed from "${formatNodeTypeLabel(oldTypes)}" to "${formatNodeTypeLabel(newTypes)}".`
            : `Parameter "${pathLabel}" type union changed from "${formatNodeTypeLabel(oldTypes)}" to "${formatNodeTypeLabel(newTypes)}".`
        });
      } else {
        changes.push({
          tool: toolName,
          kind: isOutput ? 'output_schema_changed' : 'param_type_changed',
          severity: 'high',
          category: 'schema',
          path: itemPathPrefix,
          detail: isOutput
            ? `Output field "${pathLabel}" type changed from "${formatNodeTypeLabel(oldTypes)}" to "${formatNodeTypeLabel(newTypes)}".`
            : `Parameter "${pathLabel}" type changed from "${formatNodeTypeLabel(oldTypes)}" to "${formatNodeTypeLabel(newTypes)}".`
        });
      }
    }
  }

  // 2. Enum diffs
  const oldHasEnum = Array.isArray(oldNode?.enum);
  const newHasEnum = Array.isArray(newNode?.enum);
  if (oldHasEnum || newHasEnum) {
    if (oldHasEnum && newHasEnum) {
      const oldMap = new Map((oldNode!.enum || []).map((v: unknown) => [deterministicStringify(v), v]));
      const newMap = new Map((newNode!.enum || []).map((v: unknown) => [deterministicStringify(v), v]));
      const removed = Array.from(oldMap.entries())
        .filter(([k]) => !newMap.has(k))
        .map(([, v]) => JSON.stringify(v));
      const added = Array.from(newMap.entries())
        .filter(([k]) => !oldMap.has(k))
        .map(([, v]) => JSON.stringify(v));

      if (removed.length > 0) {
        changes.push({
          tool: toolName,
          kind: isOutput ? 'output_schema_changed' : 'enum_changed',
          severity: 'high',
          category: 'schema',
          path: itemPathPrefix,
          detail: `Allowed enum values removed on "${pathLabel}": ${removed.join(', ')}.`
        });
      }
      if (added.length > 0) {
        changes.push({
          tool: toolName,
          kind: isOutput ? 'output_schema_changed' : 'enum_changed',
          severity: isOutput ? 'medium' : 'low',
          category: 'schema',
          path: itemPathPrefix,
          detail: `Allowed enum values added on "${pathLabel}": ${added.join(', ')}.`
        });
      }
    } else if (!oldHasEnum && newHasEnum) {
      changes.push({
        tool: toolName,
        kind: isOutput ? 'output_schema_changed' : 'enum_changed',
        severity: isOutput ? 'low' : 'high',
        category: 'schema',
        path: itemPathPrefix,
        detail: `Enum constraint introduced on "${pathLabel}" (${(newNode!.enum || []).map((v: unknown) => JSON.stringify(v)).join(', ')}).`
      });
    } else if (oldHasEnum && !newHasEnum) {
      changes.push({
        tool: toolName,
        kind: isOutput ? 'output_schema_changed' : 'enum_changed',
        severity: isOutput ? 'medium' : 'low',
        category: 'schema',
        path: itemPathPrefix,
        detail: `Enum constraint removed from "${pathLabel}".`
      });
    }
  }

  // 3. Combinators: anyOf / oneOf / allOf
  for (const combinator of ['anyOf', 'oneOf', 'allOf'] as const) {
    const oldArr = Array.isArray(oldNode?.[combinator]) ? (oldNode![combinator] as MCPToolProperty[]) : undefined;
    const newArr = Array.isArray(newNode?.[combinator]) ? (newNode![combinator] as MCPToolProperty[]) : undefined;

    if (!oldArr && !newArr) continue;

    const combPath = pathPrefix ? `${pathPrefix}.${combinator}` : combinator;
    const fullCombPath = isOutput ? `outputSchema.${combPath}` : combPath;

    if (!oldArr || !newArr) {
      changes.push({
        tool: toolName,
        kind: isOutput ? 'output_schema_changed' : 'union_changed',
        severity: 'high',
        category: 'schema',
        path: fullCombPath,
        detail: oldArr
          ? `Union/combinator "${combPath}" was removed.`
          : `Union/combinator "${combPath}" was introduced.`
      });
      continue;
    }

    const oldSigs = new Set(oldArr.map((b) => deterministicStringify(b)));
    const newSigs = new Set(newArr.map((b) => deterministicStringify(b)));
    const removedCount = Array.from(oldSigs).filter((s) => !newSigs.has(s)).length;
    const addedCount = Array.from(newSigs).filter((s) => !oldSigs.has(s)).length;

    if (oldArr.length === newArr.length && (removedCount > 0 || addedCount > 0)) {
      let nestedItemsFound = 0;
      for (let i = 0; i < oldArr.length; i++) {
        if (deterministicStringify(oldArr[i]) !== deterministicStringify(newArr[i])) {
          const subChanges = diffSchemaNodes(
            toolName,
            oldArr[i],
            newArr[i],
            `${combPath}[${i}]`,
            options,
            depth + 1
          );
          nestedItemsFound += subChanges.length;
          changes.push(...subChanges);
        }
      }
      if (nestedItemsFound === 0) {
        changes.push({
          tool: toolName,
          kind: isOutput ? 'output_schema_changed' : 'union_changed',
          severity: removedCount > 0 ? 'high' : 'medium',
          category: 'schema',
          path: fullCombPath,
          detail: `Schema variants under "${combPath}" changed (${removedCount} replaced, ${addedCount} updated).`
        });
      }
    } else if (removedCount > 0 || addedCount > 0) {
      changes.push({
        tool: toolName,
        kind: isOutput ? 'output_schema_changed' : 'union_changed',
        severity: removedCount > 0 ? 'high' : 'medium',
        category: 'schema',
        path: fullCombPath,
        detail: `Schema variants under "${combPath}" changed (${oldArr.length} -> ${newArr.length} branches; -${removedCount}/+${addedCount}).`
      });
    }
  }

  // 4. additionalProperties checks
  if (oldNode?.additionalProperties !== undefined || newNode?.additionalProperties !== undefined) {
    const oldAp = oldNode?.additionalProperties;
    const newAp = newNode?.additionalProperties;
    if (
      typeof oldAp === 'object' &&
      oldAp !== null &&
      typeof newAp === 'object' &&
      newAp !== null
    ) {
      const apPrefix = pathPrefix ? `${pathPrefix}.*` : '*';
      changes.push(...diffSchemaNodes(toolName, oldAp, newAp, apPrefix, options, depth + 1));
    } else if (deterministicStringify(oldAp) !== deterministicStringify(newAp)) {
      const tightened = oldAp !== false && newAp === false;
      changes.push({
        tool: toolName,
        kind: isOutput ? 'output_schema_changed' : 'schema_modified',
        severity: tightened && !isOutput ? 'high' : 'low',
        category: 'schema',
        path: itemPathPrefix,
        detail: tightened
          ? `Strict additionalProperties=false enabled on "${pathLabel}".`
          : `Constraint additionalProperties on "${pathLabel}" changed from ${JSON.stringify(oldAp)} to ${JSON.stringify(newAp)}.`
      });
    }
  }

  // 5. Validation constraints (format, pattern, numeric/string bounds)
  const constraintKeys = ['format', 'pattern', 'minimum', 'maximum', 'minLength', 'maxLength'] as const;
  for (const ck of constraintKeys) {
    const oldVal = oldNode?.[ck];
    const newVal = newNode?.[ck];
    if (deterministicStringify(oldVal) !== deterministicStringify(newVal)) {
      changes.push({
        tool: toolName,
        kind: isOutput ? 'output_schema_changed' : 'schema_modified',
        severity: 'medium',
        category: 'schema',
        path: itemPathPrefix,
        detail: `Schema constraint "${ck}" on "${pathLabel}" changed (${JSON.stringify(oldVal ?? null)} -> ${JSON.stringify(newVal ?? null)}).`
      });
    }
  }

  // 6. Array items recursion
  if (oldNode?.items || newNode?.items) {
    const oldItems = oldNode?.items;
    const newItems = newNode?.items;
    if (
      oldItems &&
      newItems &&
      !Array.isArray(oldItems) &&
      !Array.isArray(newItems) &&
      typeof oldItems === 'object' &&
      typeof newItems === 'object'
    ) {
      const itemsPrefix = pathPrefix ? `${pathPrefix}[]` : '[]';
      changes.push(...diffSchemaNodes(toolName, oldItems, newItems, itemsPrefix, options, depth + 1));
    } else if (Array.isArray(oldItems) || Array.isArray(newItems)) {
      const oldTuple = Array.isArray(oldItems) ? oldItems : oldItems ? [oldItems] : [];
      const newTuple = Array.isArray(newItems) ? newItems : newItems ? [newItems] : [];
      const maxLen = Math.max(oldTuple.length, newTuple.length);
      for (let i = 0; i < maxLen; i++) {
        const tuplePrefix = pathPrefix ? `${pathPrefix}[${i}]` : `[${i}]`;
        if (!oldTuple[i]) {
          changes.push({
            tool: toolName,
            kind: isOutput ? 'output_schema_changed' : 'schema_modified',
            severity: 'low',
            category: 'schema',
            path: isOutput ? `outputSchema.${tuplePrefix}` : tuplePrefix,
            detail: `Tuple element schema "${tuplePrefix}" added.`
          });
        } else if (!newTuple[i]) {
          changes.push({
            tool: toolName,
            kind: isOutput ? 'output_schema_changed' : 'param_removed',
            severity: 'high',
            category: 'schema',
            path: isOutput ? `outputSchema.${tuplePrefix}` : tuplePrefix,
            detail: `Tuple element schema "${tuplePrefix}" removed.`
          });
        } else {
          changes.push(...diffSchemaNodes(toolName, oldTuple[i], newTuple[i], tuplePrefix, options, depth + 1));
        }
      }
    } else if (deterministicStringify(oldItems) !== deterministicStringify(newItems)) {
      changes.push({
        tool: toolName,
        kind: isOutput ? 'output_schema_changed' : 'schema_modified',
        severity: 'medium',
        category: 'schema',
        path: itemPathPrefix,
        detail: `Array items definition changed on "${pathLabel}".`
      });
    }
  }

  // 7. Object properties & required keys
  const oldProps = oldNode?.properties || {};
  const newProps = newNode?.properties || {};
  const oldRequired = new Set(oldNode?.required || []);
  const newRequired = new Set(newNode?.required || []);
  const allKeys = new Set([...Object.keys(oldProps), ...Object.keys(newProps)]);

  for (const key of allKeys) {
    const hasOld = key in oldProps;
    const hasNew = key in newProps;
    const fieldPath = pathPrefix ? `${pathPrefix}.${key}` : key;
    const fullFieldPath = isOutput ? `outputSchema.${fieldPath}` : fieldPath;

    if (hasOld && !hasNew) {
      changes.push({
        tool: toolName,
        kind: isOutput ? 'output_schema_changed' : 'param_removed',
        severity: isOutput ? 'high' : 'medium',
        category: 'schema',
        path: fullFieldPath,
        detail: isOutput
          ? `Output field "${fieldPath}" was removed from outputSchema.`
          : `Parameter "${fieldPath}" was removed from schema.`
      });
    } else if (!hasOld && hasNew) {
      const isRequired = newRequired.has(key);
      changes.push({
        tool: toolName,
        kind: isOutput
          ? 'output_schema_changed'
          : isRequired
          ? 'required_param_added'
          : 'schema_modified',
        severity: isOutput ? 'low' : isRequired ? 'high' : 'low',
        category: 'schema',
        path: fullFieldPath,
        detail: isOutput
          ? `New output field "${fieldPath}" added.`
          : isRequired
          ? `New required parameter "${fieldPath}" added.`
          : `New optional parameter "${fieldPath}" added.`
      });
    } else {
      const wasRequired = oldRequired.has(key);
      const isNowRequired = newRequired.has(key);

      if (!wasRequired && isNowRequired) {
        changes.push({
          tool: toolName,
          kind: isOutput ? 'output_schema_changed' : 'required_param_added',
          severity: isOutput ? 'low' : 'high',
          category: 'schema',
          path: fullFieldPath,
          detail: isOutput
            ? `Output field "${fieldPath}" is now marked required.`
            : `Existing parameter "${fieldPath}" is now required.`
        });
      } else if (wasRequired && !isNowRequired) {
        changes.push({
          tool: toolName,
          kind: isOutput ? 'output_schema_changed' : 'schema_modified',
          severity: isOutput ? 'medium' : 'low',
          category: 'schema',
          path: fullFieldPath,
          detail: isOutput
            ? `Output field "${fieldPath}" is no longer guaranteed required.`
            : `Parameter "${fieldPath}" is no longer required.`
        });
      }

      const oldDesc = oldProps[key]?.description ?? '';
      const newDesc = newProps[key]?.description ?? '';
      if (oldDesc !== newDesc) {
        changes.push({
          tool: toolName,
          kind: 'description_changed',
          severity: 'low',
          category: 'schema',
          path: fullFieldPath,
          detail: `Description on "${fieldPath}" changed: "${clipText(oldDesc)}" -> "${clipText(newDesc)}".`
        });
      }

      changes.push(...diffSchemaNodes(toolName, oldProps[key], newProps[key], fieldPath, options, depth + 1));
    }
  }

  return changes;
}

/** Public recursive schema helper comparing top-level and nested properties, unions, enums, and arrays. */
export function diffSchemas(
  toolName: string,
  oldSchema?: MCPToolInputSchema,
  newSchema?: MCPToolInputSchema
): ChangeItem[] {
  return diffSchemaNodes(toolName, oldSchema, newSchema, '', { isOutputSchema: false }, 0);
}

/** Compares two arrays of MCP tools to detect structural schema drift and tool-poisoning security risks. */
export function diffSnapshots(
  oldTools: MCPTool[],
  newTools: MCPTool[]
): DiffResult {
  const changes: ChangeItem[] = [];
  const allSecurityFindings: SecurityFinding[] = analyzeToolsSecurity(newTools);

  const oldMap = new Map(oldTools.map((t) => [t.name, t]));
  const newMap = new Map(newTools.map((t) => [t.name, t]));

  // Check removed tools
  for (const [name] of oldMap.entries()) {
    if (!newMap.has(name)) {
      changes.push({
        tool: name,
        kind: 'tool_removed',
        severity: 'critical',
        category: 'schema',
        detail: `Tool "${name}" was removed completely from MCP server.`
      });
    }
  }

  // Check added tools and modified tools
  for (const [name, newTool] of newMap.entries()) {
    const oldTool = oldMap.get(name);
    const newFindings = analyzeToolSecurity(newTool);

    if (!oldTool) {
      changes.push({
        tool: name,
        kind: 'tool_added',
        severity: 'low',
        category: 'schema',
        detail: `New tool "${name}" was introduced.`
      });
      if (newFindings.length > 0) {
        changes.push(...securityFindingsToChangeItems(newFindings));
      }
      continue;
    }

    const toolChangesStartIdx = changes.length;

    // 1. Top-level tool description checks (including empty <-> non-empty transitions)
    const oldDesc = oldTool.description ?? '';
    const newDesc = newTool.description ?? '';
    if (oldDesc !== newDesc) {
      changes.push({
        tool: name,
        kind: 'description_changed',
        severity: 'low',
        category: 'schema',
        path: 'description',
        detail: `Description changed: "${clipText(oldDesc)}" -> "${clipText(newDesc)}".`
      });
    }

    // 2. Recursive inputSchema changes
    changes.push(...diffSchemaNodes(name, oldTool.inputSchema, newTool.inputSchema, '', { isOutputSchema: false }, 0));

    // 3. outputSchema changes (MCP 2025-03-26)
    const oldOut = oldTool.outputSchema;
    const newOut = newTool.outputSchema;
    if (oldOut || newOut) {
      if (!oldOut && newOut) {
        changes.push({
          tool: name,
          kind: 'output_schema_changed',
          severity: 'low',
          category: 'schema',
          path: 'outputSchema',
          detail: `Output schema was added to tool "${name}".`
        });
      } else if (oldOut && !newOut) {
        changes.push({
          tool: name,
          kind: 'output_schema_changed',
          severity: 'medium',
          category: 'schema',
          path: 'outputSchema',
          detail: `Output schema was removed from tool "${name}".`
        });
      } else if (oldOut && newOut) {
        changes.push(...diffSchemaNodes(name, oldOut, newOut, '', { isOutputSchema: true }, 0));
      }
    }

    // 4. OpenAI Structured Outputs / strict mode transitions
    if (('strict' in oldTool || 'strict' in newTool) && Boolean(oldTool.strict) !== Boolean(newTool.strict)) {
      const enabledStrict = Boolean(newTool.strict);
      changes.push({
        tool: name,
        kind: 'strict_mode_changed',
        severity: enabledStrict ? 'high' : 'low',
        category: 'schema',
        path: 'strict',
        detail: enabledStrict
          ? `Structured strict mode enabled on tool "${name}".`
          : `Structured strict mode disabled on tool "${name}".`
      });
    }

    // 5. Newly introduced or mutated security poisoning findings on this tool
    if (newFindings.length > 0) {
      const oldFindings = analyzeToolSecurity(oldTool);
      const oldFindingSigs = new Set(
        oldFindings.map((f) => `${f.ruleId}::${f.location}::${f.evidence ?? ''}`)
      );
      const introducedFindings = newFindings.filter(
        (f) => !oldFindingSigs.has(`${f.ruleId}::${f.location}::${f.evidence ?? ''}`)
      );
      if (introducedFindings.length > 0) {
        changes.push(...securityFindingsToChangeItems(introducedFindings));
      }
    }

    // 6. Contract hash parity fallback: guarantee non-empty diff if canonical JSON differs
    if (
      changes.length === toolChangesStartIdx &&
      deterministicStringify(oldTool) !== deterministicStringify(newTool)
    ) {
      changes.push({
        tool: name,
        kind: 'schema_modified',
        severity: 'low',
        category: 'schema',
        detail: `Tool contract metadata changed on "${name}" (annotations or auxiliary schema attributes).`
      });
    }
  }

  if (changes.length === 0) {
    return {
      hasChanges: false,
      risk: 'none',
      confidence: 100,
      category: undefined,
      changes: [],
      ...(allSecurityFindings.length > 0 ? { securityFindings: allSecurityFindings } : {})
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

  const hasSecurityChanges = changes.some((c) => c.category === 'security');
  const hasSchemaChanges = changes.some((c) => c.category !== 'security');
  const category =
    hasSecurityChanges && hasSchemaChanges
      ? 'mixed'
      : hasSecurityChanges
      ? 'security'
      : 'schema';

  // Confidence is higher for deterministic structural or security rule matches than prose-only edits
  const confidence = changes.every((c) => c.kind === 'description_changed') ? 85 : 98;

  return {
    hasChanges: true,
    risk: highestRisk,
    confidence,
    category,
    changes,
    ...(allSecurityFindings.length > 0 ? { securityFindings: allSecurityFindings } : {})
  };
}
