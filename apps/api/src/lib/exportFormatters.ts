function formatRawValue(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'string') return val;
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  try {
    return JSON.stringify(val);
  } catch {
    return String(val);
  }
}

/**
 * Neutralizes CSV / spreadsheet formula injection (`=`, `+`, `-`, `@`, tab, CR)
 * and safely RFC-4180 quotes values containing delimiters or quotes.
 */
export function sanitizeCsvCell(val: unknown): string {
  let str = formatRawValue(val).replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  if (str.length > 0 && /^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  } else if (str.trimStart().length > 0 && /^[=+\-@]/.test(str.trimStart())) {
    str = `'${str}`;
  }

  if (/[",\n']/.test(str) || str.startsWith("'")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/** Serializes header row + data rows into a sanitized CSV document. */
export function rowsToCsv(headers: string[], rows: unknown[][]): string {
  const headerLine = headers.map((h) => sanitizeCsvCell(h)).join(',');
  const dataLines = rows.map((row) => row.map((cell) => sanitizeCsvCell(cell)).join(','));
  return [headerLine, ...dataLines].join('\n');
}

function severityToSarifLevel(severity: string | undefined): 'error' | 'warning' | 'note' {
  if (severity === 'critical' || severity === 'high') return 'error';
  if (severity === 'medium') return 'warning';
  return 'note';
}

/** Converts persisted Unbrekt ChangeEvent records into an industry-standard SARIF v2.1.0 bundle. */
export function changeEventsToSarif(events: any[]): Record<string, any> {
  const rulesMap = new Map<string, any>();
  const results: any[] = [];

  for (const ev of events) {
    const projectName = ev?.projectId?.name || 'Workspace';
    const depName = ev?.dependencyId?.name || 'mcp-dependency';
    const depUrl = ev?.dependencyId?.url || `${projectName}/${depName}`;
    const findings = Array.isArray(ev?.changes) ? ev.changes : [];

    for (const ch of findings) {
      const prefix = ch?.category === 'security' ? 'unbrekt.sec' : 'unbrekt.drift';
      const ruleId = `${prefix}.${ch?.kind || 'schema_modified'}`;
      if (!rulesMap.has(ruleId)) {
        rulesMap.set(ruleId, {
          id: ruleId,
          name: ch?.kind || 'schema_modified',
          shortDescription: {
            text: `${ch?.category === 'security' ? 'MCP Security' : 'Schema Drift'}: ${ch?.kind || 'change'}`
          },
          defaultConfiguration: { level: severityToSarifLevel(ch?.severity) }
        });
      }

      results.push({
        ruleId,
        level: severityToSarifLevel(ch?.severity || ev?.risk),
        message: {
          text: `[${projectName} / ${depName}] [${ch?.tool || 'unknown'}] ${ch?.detail || 'Contract change detected'}`
        },
        locations: [
          {
            physicalLocation: {
              artifactLocation: { uri: depUrl },
              region: { startLine: 1 }
            },
            logicalLocations: [
              {
                name: ch?.tool || depName,
                fullyQualifiedName: ch?.path ? `${depName}.${ch.tool}.${ch.path}` : `${depName}.${ch?.tool || 'tool'}`,
                kind: 'function'
              }
            ]
          }
        ],
        properties: {
          eventId: ev?._id ? String(ev._id) : undefined,
          project: projectName,
          dependency: depName,
          status: ev?.status || 'open',
          risk: ev?.risk || ch?.severity || 'low',
          category: ch?.category || ev?.category || 'schema',
          createdAt: ev?.createdAt instanceof Date ? ev.createdAt.toISOString() : ev?.createdAt
        }
      });
    }
  }

  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'Unbrekt Cloud',
            semanticVersion: '2.1.0',
            informationUri: 'https://unbrekt.com',
            rules: Array.from(rulesMap.values())
          }
        },
        results
      }
    ]
  };
}
