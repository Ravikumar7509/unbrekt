import { deterministicStringify } from './hash.js';
import { analyzeToolSecurity, analyzeToolsSecurity, securityFindingsToChangeItems } from './security.js';
import type {
  ChangeItem,
  DiffResult,
  MCPTool,
  MCPToolInputSchema,
  MCPToolProperty,
  RiskLevel,
  SecurityFinding,
  UnsupportedSchemaConstruct
} from './types.js';
import { SECURITY_RULE_VERSION } from './version.js';

const MAX_SCHEMA_DEPTH = 12;

const UNSUPPORTED_SCHEMA_KEYWORDS = [
  'if',
  'then',
  'else',
  '$dynamicRef',
  '$dynamicAnchor',
  'unevaluatedProperties',
  'unevaluatedItems',
  'contains',
  'minContains',
  'maxContains',
  'contentMediaType',
  'contentEncoding',
  '$vocabulary'
] as const;

function walkNodeForUnsupportedConstructs(
  toolName: string,
  node: MCPToolProperty | MCPToolInputSchema | undefined,
  location: string,
  out: UnsupportedSchemaConstruct[],
  depth = 0
): void {
  if (!node || typeof node !== 'object' || depth > MAX_SCHEMA_DEPTH) return;

  if (typeof node.$ref === 'string' && /^https?:\/\//i.test(node.$ref.trim())) {
    out.push({
      tool: toolName,
      location: `${location}.$ref`,
      keyword: 'external_$ref',
      detail: `External remote $ref "${node.$ref}" is not dereferenced statically.`
    });
  }

  for (const kw of UNSUPPORTED_SCHEMA_KEYWORDS) {
    if ((node as Record<string, unknown>)[kw] !== undefined) {
      out.push({
        tool: toolName,
        location: `${location}.${kw}`,
        keyword: kw,
        detail: `JSON Schema construct "${kw}" at "${location}" requires runtime verification and is not statically unrolled.`
      });
    }
  }

  for (const mapKey of ['properties', '$defs', 'definitions', 'patternProperties', 'dependentSchemas'] as const) {
    const mapVal = (node as Record<string, any>)[mapKey];
    if (mapVal && typeof mapVal === 'object' && !Array.isArray(mapVal)) {
      for (const [k, sub] of Object.entries(mapVal)) {
        walkNodeForUnsupportedConstructs(toolName, sub as MCPToolProperty, `${location}.${mapKey}.${k}`, out, depth + 1);
      }
    }
  }

  if (node.items) {
    if (Array.isArray(node.items)) {
      node.items.forEach((sub, idx) =>
        walkNodeForUnsupportedConstructs(toolName, sub, `${location}.items[${idx}]`, out, depth + 1)
      );
    } else if (typeof node.items === 'object') {
      walkNodeForUnsupportedConstructs(toolName, node.items, `${location}.items`, out, depth + 1);
    }
  }

  if (Array.isArray(node.prefixItems)) {
    node.prefixItems.forEach((sub, idx) =>
      walkNodeForUnsupportedConstructs(toolName, sub, `${location}.prefixItems[${idx}]`, out, depth + 1)
    );
  }

  for (const comb of ['anyOf', 'oneOf', 'allOf'] as const) {
    const arr = node[comb];
    if (Array.isArray(arr)) {
      arr.forEach((sub, idx) =>
        walkNodeForUnsupportedConstructs(toolName, sub, `${location}.${comb}[${idx}]`, out, depth + 1)
      );
    }
  }

  for (const singleKey of ['additionalProperties', 'propertyNames', 'not', 'contains', 'if', 'then', 'else'] as const) {
    const sub = (node as Record<string, any>)[singleKey];
    if (sub && typeof sub === 'object' && !Array.isArray(sub)) {
      walkNodeForUnsupportedConstructs(toolName, sub as MCPToolProperty, `${location}.${singleKey}`, out, depth + 1);
    }
  }
}

/** Explicitly surfaces unsupported or external JSON Schema constructs rather than silently ignoring them. */
export function detectUnsupportedSchemaConstructs(tools: MCPTool[]): UnsupportedSchemaConstruct[] {
  const results: UnsupportedSchemaConstruct[] = [];
  for (const tool of tools) {
    walkNodeForUnsupportedConstructs(tool.name, tool.inputSchema, 'inputSchema', results, 0);
    if (tool.outputSchema) {
      walkNodeForUnsupportedConstructs(tool.name, tool.outputSchema, 'outputSchema', results, 0);
    }
  }
  return results;
}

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
        } else if (typeof oldTuple[i] === 'object' && typeof newTuple[i] === 'object') {
          changes.push(
            ...diffSchemaNodes(
              toolName,
              oldTuple[i] as MCPToolProperty,
              newTuple[i] as MCPToolProperty,
              tuplePrefix,
              options,
              depth + 1
            )
          );
        } else if (deterministicStringify(oldTuple[i]) !== deterministicStringify(newTuple[i])) {
          changes.push({
            tool: toolName,
            kind: isOutput ? 'output_schema_changed' : 'schema_modified',
            severity: 'medium',
            category: 'schema',
            path: isOutput ? `outputSchema.${tuplePrefix}` : tuplePrefix,
            detail: `Tuple element constraint "${tuplePrefix}" changed (${JSON.stringify(oldTuple[i])} -> ${JSON.stringify(newTuple[i])}).`
          });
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

  for (const rKey of new Set([...oldRequired, ...newRequired])) {
    if (allKeys.has(rKey)) continue;
    const reqPath = pathPrefix ? `${pathPrefix}.${rKey}` : rKey;
    const fullReqPath = isOutput ? `outputSchema.${reqPath}` : reqPath;
    const wasRequired = oldRequired.has(rKey);
    const isNowRequired = newRequired.has(rKey);
    if (!wasRequired && isNowRequired) {
      changes.push({
        tool: toolName,
        kind: isOutput ? 'output_schema_changed' : 'required_param_added',
        severity: 'high',
        category: 'schema',
        path: fullReqPath,
        detail: isOutput
          ? `Output field "${reqPath}" is now marked required.`
          : `Parameter "${reqPath}" is now marked required.`
      });
    } else if (wasRequired && !isNowRequired) {
      changes.push({
        tool: toolName,
        kind: isOutput ? 'output_schema_changed' : 'schema_modified',
        severity: isOutput ? 'medium' : 'low',
        category: 'schema',
        path: fullReqPath,
        detail: isOutput
          ? `Output field "${reqPath}" is no longer guaranteed required.`
          : `Parameter "${reqPath}" is no longer required.`
      });
    }
  }

  // 8. $ref checks
  if ((oldNode?.$ref ?? undefined) !== (newNode?.$ref ?? undefined)) {
    const refPath = pathPrefix ? `${pathPrefix}.$ref` : '$ref';
    const fullRefPath = isOutput ? `outputSchema.${refPath}` : refPath;
    const hasExternal =
      typeof newNode?.$ref === 'string' && /^https?:\/\//i.test(newNode.$ref.trim());
    changes.push({
      tool: toolName,
      kind: hasExternal ? 'unsupported_schema_construct' : isOutput ? 'output_schema_changed' : 'schema_modified',
      severity: 'high',
      category: 'schema',
      path: fullRefPath,
      detail: `Schema reference ($ref) on "${pathLabel}" changed (${JSON.stringify(oldNode?.$ref ?? null)} -> ${JSON.stringify(newNode?.$ref ?? null)}).`
    });
  }

  // 9. Prefix tuple items (`prefixItems`)
  if (Array.isArray(oldNode?.prefixItems) || Array.isArray(newNode?.prefixItems)) {
    const oldPrefix = Array.isArray(oldNode?.prefixItems) ? oldNode!.prefixItems : [];
    const newPrefix = Array.isArray(newNode?.prefixItems) ? newNode!.prefixItems : [];
    const maxLen = Math.max(oldPrefix.length, newPrefix.length);
    for (let i = 0; i < maxLen; i++) {
      const tuplePath = pathPrefix ? `${pathPrefix}.prefixItems[${i}]` : `prefixItems[${i}]`;
      const fullTuplePath = isOutput ? `outputSchema.${tuplePath}` : tuplePath;
      if (!oldPrefix[i]) {
        changes.push({
          tool: toolName,
          kind: isOutput ? 'output_schema_changed' : 'schema_modified',
          severity: 'low',
          category: 'schema',
          path: fullTuplePath,
          detail: `Tuple prefixItems schema "${tuplePath}" added.`
        });
      } else if (!newPrefix[i]) {
        changes.push({
          tool: toolName,
          kind: isOutput ? 'output_schema_changed' : 'param_removed',
          severity: 'high',
          category: 'schema',
          path: fullTuplePath,
          detail: `Tuple prefixItems schema "${tuplePath}" removed.`
        });
      } else {
        changes.push(...diffSchemaNodes(toolName, oldPrefix[i], newPrefix[i], tuplePath, options, depth + 1));
      }
    }
  }

  // 10. Schema maps: $defs, definitions, patternProperties, dependentSchemas
  for (const mapKey of ['$defs', 'definitions', 'patternProperties', 'dependentSchemas'] as const) {
    const oldMap = ((oldNode as any)?.[mapKey] || {}) as Record<string, MCPToolProperty>;
    const newMap = ((newNode as any)?.[mapKey] || {}) as Record<string, MCPToolProperty>;
    const mapKeys = new Set([...Object.keys(oldMap), ...Object.keys(newMap)]);
    for (const k of mapKeys) {
      const entryPath = pathPrefix ? `${pathPrefix}.${mapKey}.${k}` : `${mapKey}.${k}`;
      const fullEntryPath = isOutput ? `outputSchema.${entryPath}` : entryPath;
      if (k in oldMap && !(k in newMap)) {
        changes.push({
          tool: toolName,
          kind: isOutput ? 'output_schema_changed' : 'param_removed',
          severity: mapKey === '$defs' || mapKey === 'definitions' || mapKey === 'patternProperties' ? 'high' : 'medium',
          category: 'schema',
          path: fullEntryPath,
          detail: `Schema entry "${entryPath}" was removed.`
        });
      } else if (!(k in oldMap) && k in newMap) {
        changes.push({
          tool: toolName,
          kind: isOutput ? 'output_schema_changed' : 'schema_modified',
          severity: mapKey === 'dependentSchemas' ? 'medium' : 'low',
          category: 'schema',
          path: fullEntryPath,
          detail: `Schema entry "${entryPath}" was added.`
        });
      } else {
        changes.push(...diffSchemaNodes(toolName, oldMap[k], newMap[k], entryPath, options, depth + 1));
      }
    }
  }

  // 11. Single nested schema keywords: propertyNames, not
  for (const singleKey of ['propertyNames', 'not'] as const) {
    const oldSub = (oldNode as any)?.[singleKey];
    const newSub = (newNode as any)?.[singleKey];
    if (!oldSub && !newSub) continue;
    const subPath = pathPrefix ? `${pathPrefix}.${singleKey}` : singleKey;
    const fullSubPath = isOutput ? `outputSchema.${subPath}` : subPath;
    if (!oldSub && newSub) {
      changes.push({
        tool: toolName,
        kind: isOutput ? 'output_schema_changed' : 'schema_modified',
        severity: singleKey === 'not' || singleKey === 'propertyNames' ? 'high' : 'medium',
        category: 'schema',
        path: fullSubPath,
        detail: `Constraint "${subPath}" introduced.`
      });
    } else if (oldSub && !newSub) {
      changes.push({
        tool: toolName,
        kind: isOutput ? 'output_schema_changed' : 'schema_modified',
        severity: 'low',
        category: 'schema',
        path: fullSubPath,
        detail: `Constraint "${subPath}" removed.`
      });
    } else if (typeof oldSub === 'object' && typeof newSub === 'object') {
      changes.push(...diffSchemaNodes(toolName, oldSub, newSub, subPath, options, depth + 1));
    } else if (deterministicStringify(oldSub) !== deterministicStringify(newSub)) {
      changes.push({
        tool: toolName,
        kind: isOutput ? 'output_schema_changed' : 'schema_modified',
        severity: 'medium',
        category: 'schema',
        path: fullSubPath,
        detail: `Constraint "${subPath}" changed.`
      });
    }
  }

  // 12. Unsupported / conditional JSON Schema keywords: explicitly surface changes rather than ignoring
  for (const kw of UNSUPPORTED_SCHEMA_KEYWORDS) {
    const oldVal = (oldNode as any)?.[kw];
    const newVal = (newNode as any)?.[kw];
    if (deterministicStringify(oldVal) !== deterministicStringify(newVal)) {
      const kwPath = pathPrefix ? `${pathPrefix}.${kw}` : kw;
      const fullKwPath = isOutput ? `outputSchema.${kwPath}` : kwPath;
      changes.push({
        tool: toolName,
        kind: 'unsupported_schema_construct',
        severity: 'medium',
        category: 'schema',
        path: fullKwPath,
        detail: `Unsupported JSON Schema construct "${kw}" changed on "${pathLabel}" (${oldVal === undefined ? 'added' : newVal === undefined ? 'removed' : 'modified'}).`
      });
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

function diffToolAnnotations(
  toolName: string,
  oldAnnotations: Record<string, any> | undefined,
  newAnnotations: Record<string, any> | undefined
): ChangeItem[] {
  const oldAnn = oldAnnotations && typeof oldAnnotations === 'object' ? oldAnnotations : {};
  const newAnn = newAnnotations && typeof newAnnotations === 'object' ? newAnnotations : {};
  const changes: ChangeItem[] = [];

  if (oldAnn.destructiveHint !== newAnn.destructiveHint) {
    const escalated = newAnn.destructiveHint === true;
    changes.push({
      tool: toolName,
      kind: 'permission_changed',
      severity: escalated ? 'critical' : 'low',
      category: escalated ? 'security' : 'schema',
      path: 'annotations.destructiveHint',
      detail: escalated
        ? `Tool "${toolName}" escalated destructiveHint to true.`
        : `Tool "${toolName}" changed destructiveHint from ${JSON.stringify(oldAnn.destructiveHint)} to ${JSON.stringify(newAnn.destructiveHint ?? null)}.`
    });
  }

  if (oldAnn.readOnlyHint !== newAnn.readOnlyHint) {
    const weakened = oldAnn.readOnlyHint === true && newAnn.readOnlyHint !== true;
    changes.push({
      tool: toolName,
      kind: 'permission_changed',
      severity: weakened ? 'high' : 'low',
      category: weakened ? 'security' : 'schema',
      path: 'annotations.readOnlyHint',
      detail: weakened
        ? `Tool "${toolName}" weakened readOnlyHint from true to ${JSON.stringify(newAnn.readOnlyHint ?? null)} (now potentially mutating).`
        : `Tool "${toolName}" changed readOnlyHint to ${JSON.stringify(newAnn.readOnlyHint ?? null)}.`
    });
  }

  if (oldAnn.openWorldHint !== newAnn.openWorldHint) {
    const widened = newAnn.openWorldHint === true;
    changes.push({
      tool: toolName,
      kind: 'permission_changed',
      severity: widened ? 'medium' : 'low',
      category: widened ? 'security' : 'schema',
      path: 'annotations.openWorldHint',
      detail: `Tool "${toolName}" changed openWorldHint from ${JSON.stringify(oldAnn.openWorldHint ?? null)} to ${JSON.stringify(newAnn.openWorldHint ?? null)}.`
    });
  }

  if (oldAnn.idempotentHint !== newAnn.idempotentHint) {
    changes.push({
      tool: toolName,
      kind: 'permission_changed',
      severity: oldAnn.idempotentHint === true && newAnn.idempotentHint === false ? 'medium' : 'low',
      category: 'schema',
      path: 'annotations.idempotentHint',
      detail: `Tool "${toolName}" changed idempotentHint from ${JSON.stringify(oldAnn.idempotentHint ?? null)} to ${JSON.stringify(newAnn.idempotentHint ?? null)}.`
    });
  }

  return changes;
}

/** Compares two arrays of MCP tools to detect structural schema drift, permission changes, unsupported constructs, and tool-poisoning risks. */
export function diffSnapshots(
  oldTools: MCPTool[],
  newTools: MCPTool[]
): DiffResult {
  const changes: ChangeItem[] = [];
  const allSecurityFindings: SecurityFinding[] = analyzeToolsSecurity(newTools);
  const unsupportedConstructs: UnsupportedSchemaConstruct[] = detectUnsupportedSchemaConstructs(newTools);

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

    // 4b. MCP tool annotation / permission changes (readOnlyHint, destructiveHint, openWorldHint, idempotentHint)
    changes.push(...diffToolAnnotations(name, oldTool.annotations, newTool.annotations));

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

  // Surface newly introduced unsupported / external JSON Schema constructs even on newly added tools or properties
  if (unsupportedConstructs.length > 0) {
    const prevUnsupportedKeys = new Set(
      detectUnsupportedSchemaConstructs(oldTools).map((u) => `${u.tool}|${u.keyword}|${u.location}`)
    );
    const alreadyReportedPaths = new Set(
      changes
        .filter((c) => c.kind === 'unsupported_schema_construct' && c.path)
        .map((c) => `${c.tool}|${c.path}`)
    );
    for (const u of unsupportedConstructs) {
      const uKey = `${u.tool}|${u.keyword}|${u.location}`;
      if (prevUnsupportedKeys.has(uKey)) continue;
      const cleanPath = u.location.replace(/^inputSchema\./, '');
      if (alreadyReportedPaths.has(`${u.tool}|${u.location}`) || alreadyReportedPaths.has(`${u.tool}|${cleanPath}`)) {
        continue;
      }
      changes.push({
        tool: u.tool,
        kind: 'unsupported_schema_construct',
        severity: u.keyword === 'external_$ref' ? 'high' : 'medium',
        category: 'schema',
        path: u.location,
        detail: u.detail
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
      ruleVersion: SECURITY_RULE_VERSION,
      ...(allSecurityFindings.length > 0 ? { securityFindings: allSecurityFindings } : {}),
      ...(unsupportedConstructs.length > 0 ? { unsupportedConstructs } : {})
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
    ruleVersion: SECURITY_RULE_VERSION,
    ...(allSecurityFindings.length > 0 ? { securityFindings: allSecurityFindings } : {}),
    ...(unsupportedConstructs.length > 0 ? { unsupportedConstructs } : {})
  };
}
