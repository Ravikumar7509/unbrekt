#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import {
  analyzeToolsSecurity,
  calculateToolsHash,
  diffSnapshots,
  fetchApiTools,
  fetchMCPTools,
  fetchOpenAITools,
  fetchStdioMCPTools,
  parseStdioCommand
} from '@unbrekt/core';

// ANSI terminal colors
const c = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  red: '\x1b[31m',
  cyan: '\x1b[36m',
  lime: '\x1b[38;5;154m',
  bgRed: '\x1b[41m\x1b[37m'
};

const CLI_VERSION = '2.1.0';
const DEFAULT_API_URL = 'https://api.unbrekt.com';
const VALID_FORMATS = new Set(['pretty', 'json', 'sarif', 'markdown']);

const BANNER = `
${c.lime}${c.bold}  _   _ _   _ ____  ____  _____ _  _______ ${c.reset}
${c.lime}${c.bold} | | | | \\ | | __ )|  _ \\| ____| |/ /_   _|${c.reset}
${c.lime}${c.bold} | | | |  \\| |  _ \\| |_) |  _| | ' /  | |  ${c.reset}
${c.lime}${c.bold} | |_| | |\\  | |_) |  _ <| |___| . \\  | |  ${c.reset}
${c.lime}${c.bold}  \\___/|_| \\_|____/|_| \\_\\_____|_|\\_\\ |_|  ${c.reset}
${c.dim}  MCP Contract Drift & Poisoning Guard · v${CLI_VERSION}${c.reset}
`;

function printHelp() {
  console.log(BANNER);
  console.log(`
${c.bold}USAGE:${c.reset}
  $ unbrekt <command> [options]

${c.bold}COMMANDS:${c.reset}
  ${c.cyan}scan <url>${c.reset}               Scan an HTTP/SSE MCP server, local --stdio server, or OpenAI/API contract
  ${c.cyan}diff <file1> <file2>${c.reset}     Compare two JSON snapshot files (recursive schema diff + poisoning detection)
  ${c.cyan}snapshot <url>${c.reset}           Export the current normalized tool schema definitions to a JSON file
  ${c.cyan}version${c.reset}                  Print the CLI version
  ${c.cyan}help${c.reset}                     Display this help message

${c.bold}OPTIONS:${c.reset}
  --stdio "<cmd>"          Launch and inspect a local MCP stdio command safely (shell: false)
  --baseline <file>        Compare discovered tools against a baseline snapshot JSON file during scan
  --token <token>          Bearer authentication token for protected HTTP endpoints
  --type <mcp|openai|api>  Protocol type (default: mcp)
  --out <file>             Output file path for snapshots (default for snapshot: unbrekt-snapshot.json)
  --format <fmt>           Output format: pretty (default), json, sarif, or markdown
  --sarif <file>           Write a SARIF v2.1.0 report file (for GitHub Code Scanning / Security tab)
  --markdown <file>        Write a PR summary Markdown report file
  --push                   Push normalized tool snapshot to Unbrekt Cloud (/api/cli/push)
  --api-key <ubk_...>      Scoped Unbrekt API key (or set UNBREKT_API_KEY env var)
  --project <nameOrId>     Target Unbrekt project name or ID when pushing (default: current folder name)
  --dep <name>             Dependency name in Unbrekt when pushing (auto-derived if omitted)
  --api-url <url>          Override Unbrekt Cloud API URL (or set UNBREKT_API_URL env var)
  --fail-on-breaking       Exit with code 1 if breaking drift or tool-poisoning risks are detected (CI/CD mode)

${c.bold}EXAMPLES:${c.reset}
  $ unbrekt scan http://localhost:8000/sse
  $ unbrekt scan --stdio "npx -y @modelcontextprotocol/server-filesystem ." --baseline baseline.json --fail-on-breaking
  $ unbrekt scan https://mcp.example.com/mcp --format json --sarif unbrekt.sarif
  $ unbrekt scan --stdio "python mcp_server.py" --push --api-key ubk_... --project prod-agents --dep local-fs
  $ unbrekt snapshot --stdio "node server.js" --out baseline.json
  $ unbrekt diff baseline.json current.json --format markdown --fail-on-breaking
`);
}

function severityToSarifLevel(severity) {
  if (severity === 'critical' || severity === 'high') return 'error';
  if (severity === 'medium') return 'warning';
  return 'note';
}

function escapeMdCell(value) {
  return String(value ?? '')
    .replace(/\|/g, '\\|')
    .replace(/\r?\n+/g, ' ')
    .trim();
}

function buildSarifReport({ targetDisplay, artifactUri, securityFindings = [], diff = null }) {
  const rulesMap = new Map();
  const results = [];

  const registerRule = (ruleId, name, shortDescription, severity) => {
    if (!rulesMap.has(ruleId)) {
      rulesMap.set(ruleId, {
        id: ruleId,
        name,
        shortDescription: { text: shortDescription },
        defaultConfiguration: { level: severityToSarifLevel(severity) }
      });
    }
  };

  for (const f of securityFindings) {
    registerRule(
      f.ruleId,
      f.ruleId,
      `MCP Security Firewall (${f.severity.toUpperCase()}): ${f.ruleId}`,
      f.severity
    );
    results.push({
      ruleId: f.ruleId,
      level: severityToSarifLevel(f.severity),
      message: {
        text: `[${f.tool}] ${f.detail}${f.evidence ? ` | Evidence: ${f.evidence}` : ''}`
      },
      locations: [
        {
          physicalLocation: {
            artifactLocation: { uri: artifactUri || targetDisplay || 'mcp-contract' },
            region: { startLine: 1 }
          },
          logicalLocations: [
            {
              name: f.tool,
              fullyQualifiedName: `${f.tool}.${f.location}`,
              kind: 'function'
            }
          ]
        }
      ],
      properties: {
        category: 'security',
        tool: f.tool,
        severity: f.severity,
        path: f.location
      }
    });
  }

  if (diff && Array.isArray(diff.changes)) {
    for (const ch of diff.changes) {
      if (ch.category === 'security') continue; // Already included from securityFindings if applicable, unless only in diff
      const ruleId = `unbrekt.drift.${ch.kind || 'schema_modified'}`;
      registerRule(
        ruleId,
        ch.kind || 'schema_modified',
        `MCP Contract Drift (${String(ch.severity || 'low').toUpperCase()}): ${ch.kind}`,
        ch.severity
      );
      results.push({
        ruleId,
        level: severityToSarifLevel(ch.severity),
        message: {
          text: `[${ch.tool}] ${ch.detail}`
        },
        locations: [
          {
            physicalLocation: {
              artifactLocation: { uri: artifactUri || targetDisplay || 'mcp-contract' },
              region: { startLine: 1 }
            },
            logicalLocations: [
              {
                name: ch.tool,
                fullyQualifiedName: ch.path ? `${ch.tool}.${ch.path}` : ch.tool,
                kind: 'function'
              }
            ]
          }
        ],
        properties: {
          category: ch.category || 'schema',
          tool: ch.tool,
          severity: ch.severity,
          kind: ch.kind,
          ...(ch.path ? { path: ch.path } : {})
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
            name: 'Unbrekt',
            semanticVersion: CLI_VERSION,
            informationUri: 'https://unbrekt.com',
            rules: Array.from(rulesMap.values())
          }
        },
        results
      }
    ]
  };
}

function buildMarkdownReport({
  command,
  targetDisplay,
  hash,
  toolCount,
  risk,
  category,
  securityFindings = [],
  diff = null,
  passed = true
}) {
  const statusIcon = passed ? '✅ PASSED' : '❌ FAILED';
  const rows = [];

  for (const f of securityFindings) {
    rows.push({
      kind: 'SECURITY',
      severity: String(f.severity || 'high').toUpperCase(),
      tool: f.tool,
      path: f.location || '-',
      detail: `${f.ruleId}: ${f.detail}`
    });
  }

  if (diff && Array.isArray(diff.changes)) {
    for (const ch of diff.changes) {
      if (ch.category === 'security' && securityFindings.length > 0) continue;
      rows.push({
        kind: ch.category === 'security' ? 'SECURITY' : 'DRIFT',
        severity: String(ch.severity || 'low').toUpperCase(),
        tool: ch.tool,
        path: ch.path || ch.kind || '-',
        detail: ch.detail
      });
    }
  }

  const lines = [
    '<!-- unbrekt-guard-report -->',
    `## 🛡️ Unbrekt MCP Security & Drift Guard — ${statusIcon}`,
    '',
    `- **Command:** \`${command}\``,
    `- **Target:** \`${escapeMdCell(targetDisplay)}\``,
    ...(hash ? [`- **Contract Hash:** \`${hash.slice(0, 16)}\``] : []),
    ...(typeof toolCount === 'number' ? [`- **Tools Discovered:** ${toolCount}`] : []),
    `- **Overall Risk:** **${String(risk || 'none').toUpperCase()}** · **Category:** \`${category || 'clean'}\``,
    ''
  ];

  if (rows.length === 0) {
    lines.push('No breaking contract drift or MCP tool-poisoning findings detected.');
  } else {
    lines.push('| Type | Severity | Tool | Location / Kind | Detail |');
    lines.push('| --- | --- | --- | --- | --- |');
    for (const r of rows.slice(0, 40)) {
      lines.push(
        `| ${escapeMdCell(r.kind)} | **${escapeMdCell(r.severity)}** | \`${escapeMdCell(r.tool)}\` | \`${escapeMdCell(r.path)}\` | ${escapeMdCell(r.detail)} |`
      );
    }
    if (rows.length > 40) {
      lines.push('', `_Showing first 40 of ${rows.length} findings._`);
    }
  }

  lines.push('', `<sub>Generated by [@unbrekt/cli v${CLI_VERSION}](https://unbrekt.com)</sub>`);
  return lines.join('\n');
}

function writeAuxiliaryReports(options, sarifReport, markdownReport, quietStdout) {
  if (options.sarif) {
    const outPath = path.resolve(options.sarif);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(sarifReport, null, 2));
    if (!quietStdout) {
      console.log(`\n${c.green}✔ SARIF report written to:${c.reset} ${options.sarif}`);
    }
  }
  if (options.markdown) {
    const outPath = path.resolve(options.markdown);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, markdownReport);
    if (!quietStdout) {
      console.log(`${c.green}✔ Markdown report written to:${c.reset} ${options.markdown}`);
    }
  }
}

function deriveDefaultDepName(target, options) {
  if (options.dep && options.dep.trim()) {
    return options.dep.trim().slice(0, 120);
  }
  if (options.stdio) {
    try {
      const { cmd, args } = parseStdioCommand(options.stdio);
      const meaningful =
        args.find((a) => !a.startsWith('-') && (a.includes('/') || a.includes('.') || a.length > 2)) ||
        cmd;
      const base = path.basename(meaningful).replace(/[^a-zA-Z0-9._@-]/g, '-');
      return `stdio-${base || 'mcp'}`.slice(0, 120);
    } catch {
      return 'stdio-mcp';
    }
  }
  try {
    const parsed = new URL(target);
    const cleaned = `${parsed.hostname}${parsed.pathname}`.replace(/\/+$/, '').replace(/[^a-zA-Z0-9._-]/g, '-');
    return (cleaned || parsed.hostname || 'mcp-dependency').slice(0, 120);
  } catch {
    return 'mcp-dependency';
  }
}

function sanitizeStdioDescriptor(commandStr) {
  try {
    const { cmd, args } = parseStdioCommand(commandStr);
    const safeCmd = path.basename(cmd);
    const firstArg = args.find((a) => !a.startsWith('-'));
    const label = firstArg ? `${safeCmd} ${path.basename(firstArg)}` : safeCmd;
    return `stdio://${label}`.slice(0, 240);
  } catch {
    return 'stdio://local-command';
  }
}

async function pushSnapshotToCloud(tools, targetLabel, options, quietStdout = false) {
  const apiKey = (options.apiKey || process.env.UNBREKT_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('Pushing to Unbrekt Cloud requires --api-key <ubk_...> or UNBREKT_API_KEY.');
  }

  const baseApiUrl = (options.apiUrl || process.env.UNBREKT_API_URL || DEFAULT_API_URL).replace(/\/+$/, '');
  const projectNameOrId = (options.project || path.basename(process.cwd()) || 'CLI Workspace').trim();
  const depName = deriveDefaultDepName(targetLabel, options);
  const transport = options.stdio ? 'stdio' : 'http';
  const storedUrl = options.stdio ? sanitizeStdioDescriptor(options.stdio) : targetLabel;

  if (!quietStdout) {
    console.log(`\n${c.dim}Pushing snapshot to Unbrekt Cloud:${c.reset} ${baseApiUrl}/api/cli/push`);
  }

  const response = await fetch(`${baseApiUrl}/api/cli/push`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
      'User-Agent': `unbrekt-cli/${CLI_VERSION}`
    },
    body: JSON.stringify({
      project: projectNameOrId,
      dep: depName,
      url: storedUrl,
      transport,
      type: transport === 'stdio' ? 'mcp' : options.type || 'mcp',
      tools
    }),
    signal: AbortSignal.timeout(20000)
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data?.error || `Cloud push failed with HTTP ${response.status}`);
  }

  if (!quietStdout) {
    console.log(
      `${c.green}✔ Synced with Unbrekt Cloud${c.reset} · Project: ${c.bold}${data.projectName || projectNameOrId}${c.reset} · Dependency: ${c.bold}${data.dependencyName || depName}${c.reset}`
    );
    console.log(
      `  Status: ${c.cyan}${data.status}${c.reset}${data.risk ? ` · Risk: ${c.bold}${String(data.risk).toUpperCase()}${c.reset}` : ''}${typeof data.changesCount === 'number' ? ` · Findings: ${data.changesCount}` : ''}`
    );

    if (Array.isArray(data.affectedAgents) && data.affectedAgents.length > 0) {
      console.log(`  Affected Agents: ${c.yellow}${data.affectedAgents.join(', ')}${c.reset}`);
    }
    if (data.changeUrl) {
      console.log(`  Review Diff: ${c.cyan}${data.changeUrl}${c.reset}`);
    }
  }

  return data;
}

function highestRiskFromScan(securityFindings, diff, pushResult) {
  const rank = { none: 0, low: 1, medium: 2, high: 3, critical: 4 };
  let best = 'none';
  for (const f of securityFindings) {
    if ((rank[f.severity] || 0) > rank[best]) best = f.severity;
  }
  if (diff?.risk && (rank[diff.risk] || 0) > rank[best]) {
    best = diff.risk;
  }
  if (pushResult?.risk && (rank[pushResult.risk] || 0) > rank[best]) {
    best = pushResult.risk;
  }
  return best;
}

async function runScan(url, options, subcommand = 'scan') {
  const isStdio = Boolean(options.stdio);
  const targetDisplay = isStdio ? `stdio: ${options.stdio}` : url;
  const quietStdout = options.format !== 'pretty';

  if (!quietStdout) {
    console.log(BANNER);
    console.log(`${c.dim}Initiating scan against target:${c.reset} ${c.bold}${targetDisplay}${c.reset}`);
    console.log(
      `${c.dim}Transport:${c.reset} ${c.cyan}${isStdio ? 'stdio (local subprocess)' : options.type || 'mcp'}${c.reset}\n`
    );
  }

  const startTime = Date.now();

  try {
    let tools = [];
    if (isStdio) {
      tools = await fetchStdioMCPTools(options.stdio);
    } else if (options.type === 'openai') {
      tools = await fetchOpenAITools(url, options.token);
    } else if (options.type === 'api') {
      tools = await fetchApiTools(url, options.token);
    } else {
      tools = await fetchMCPTools(url, options.token);
    }

    const duration = Date.now() - startTime;
    const hash = calculateToolsHash(tools);
    const securityFindings = analyzeToolsSecurity(tools);

    let baselineDiff = null;
    if (options.baseline) {
      const rawBaseline = fs.readFileSync(path.resolve(options.baseline), 'utf-8');
      const parsedBaseline = JSON.parse(rawBaseline);
      const baselineTools = Array.isArray(parsedBaseline) ? parsedBaseline : parsedBaseline?.tools || [];
      baselineDiff = diffSnapshots(baselineTools, tools);
    }

    if (!quietStdout) {
      console.log(`${c.green}✔ Successfully connected${c.reset} (${duration}ms)`);
      console.log(`${c.dim}Tools Discovered:${c.reset} ${c.bold}${tools.length}${c.reset}`);
      console.log(`${c.dim}Contract Hash:${c.reset}    ${c.cyan}${hash}${c.reset}\n`);

      console.log(`${c.bold}DISCOVERED TOOLS & SIGNATURES:${c.reset}`);
      tools.forEach((t, idx) => {
        const paramCount = t.inputSchema?.properties ? Object.keys(t.inputSchema.properties).length : 0;
        const requiredList = t.inputSchema?.required || [];
        console.log(
          `  ${c.dim}${idx + 1}.${c.reset} ${c.bold}${t.name}${c.reset} ${c.dim}(${paramCount} params, required: [${requiredList.join(', ')}])${c.reset}`
        );
        if (t.description) {
          const cleanDesc = t.description.replace(/\s+/g, ' ').trim();
          console.log(
            `     ${c.dim}→ ${cleanDesc.slice(0, 80)}${cleanDesc.length > 80 ? '...' : ''}${c.reset}`
          );
        }
      });
    }

    if (options.out) {
      fs.writeFileSync(options.out, JSON.stringify(tools, null, 2));
      if (!quietStdout) {
        console.log(`\n${c.green}✔ Snapshot written to:${c.reset} ${options.out}`);
      }
    }

    let pushResult = null;
    if (options.push) {
      pushResult = await pushSnapshotToCloud(tools, isStdio ? options.stdio : url, options, quietStdout);
    }

    let shouldFail = false;
    if (securityFindings.some((f) => f.severity === 'critical' || f.severity === 'high')) {
      shouldFail = true;
    }
    if (baselineDiff && (baselineDiff.risk === 'critical' || baselineDiff.risk === 'high')) {
      shouldFail = true;
    }
    if (pushResult && (pushResult.risk === 'critical' || pushResult.risk === 'high')) {
      shouldFail = true;
    }

    const overallRisk = highestRiskFromScan(securityFindings, baselineDiff, pushResult);
    const hasSecurity = securityFindings.length > 0 || baselineDiff?.category === 'security' || baselineDiff?.category === 'mixed';
    const hasSchema = Boolean(baselineDiff && baselineDiff.changes.some((ch) => ch.category !== 'security'));
    const overallCategory = hasSecurity && hasSchema ? 'mixed' : hasSecurity ? 'security' : hasSchema ? 'schema' : 'clean';

    const sarifReport = buildSarifReport({
      targetDisplay,
      artifactUri: options.baseline || 'mcp-contract.json',
      securityFindings,
      diff: baselineDiff
    });
    const markdownReport = buildMarkdownReport({
      command: subcommand,
      targetDisplay,
      hash,
      toolCount: tools.length,
      risk: overallRisk,
      category: overallCategory,
      securityFindings,
      diff: baselineDiff,
      passed: !shouldFail
    });

    writeAuxiliaryReports(options, sarifReport, markdownReport, quietStdout);

    if (options.format === 'json') {
      console.log(
        JSON.stringify(
          {
            ok: !shouldFail,
            command: subcommand,
            target: targetDisplay,
            transport: isStdio ? 'stdio' : options.type || 'mcp',
            durationMs: duration,
            hash,
            toolCount: tools.length,
            risk: overallRisk,
            category: overallCategory,
            securityFindings,
            ...(baselineDiff ? { diff: baselineDiff } : {}),
            ...(pushResult ? { pushResult } : {})
          },
          null,
          2
        )
      );
    } else if (options.format === 'sarif') {
      console.log(JSON.stringify(sarifReport, null, 2));
    } else if (options.format === 'markdown') {
      console.log(markdownReport);
    } else {
      if (baselineDiff && baselineDiff.hasChanges) {
        console.log(`\n${c.bold}BASELINE DRIFT VS ${options.baseline}:${c.reset} ${baselineDiff.risk.toUpperCase()} (${baselineDiff.changes.length} changes)`);
        baselineDiff.changes
          .filter((ch) => ch.category !== 'security')
          .forEach((ch, idx) => {
            console.log(`  ${idx + 1}. [${String(ch.severity).toUpperCase()}] ${ch.tool}: ${ch.detail}`);
          });
      }

      if (securityFindings.length > 0) {
        console.log(`\n${c.red}${c.bold}🛡️  SECURITY FINDINGS (${securityFindings.length}):${c.reset}`);
        securityFindings.forEach((f, idx) => {
          const sevColor = f.severity === 'critical' ? c.red : c.yellow;
          console.log(
            `  ${idx + 1}. [${sevColor}${f.severity.toUpperCase()}${c.reset}] Tool: ${c.bold}${f.tool}${c.reset} (${f.ruleId})`
          );
          console.log(`     Location: ${f.location}`);
          console.log(`     Detail:   ${f.detail}`);
          if (f.evidence) {
            console.log(`     Evidence: ${c.dim}${f.evidence}${c.reset}`);
          }
        });
      } else {
        console.log(`\n${c.lime}Status: Clean contract. Zero poisoning risks detected.${c.reset}`);
      }
    }

    if (shouldFail && options.failOnBreaking) {
      process.exit(1);
    }
  } catch (err) {
    if (options.format === 'json') {
      console.log(JSON.stringify({ ok: false, command: subcommand, error: err.message }, null, 2));
    } else {
      console.error(`\n${c.red}✖ Scan Failed:${c.reset} ${err.message}`);
    }
    process.exit(1);
  }
}

function runDiff(file1, file2, options) {
  const quietStdout = options.format !== 'pretty';

  if (!quietStdout) {
    console.log(BANNER);
    console.log(`${c.dim}Comparing schema snapshots:${c.reset}`);
    console.log(`  Baseline: ${c.bold}${file1}${c.reset}`);
    console.log(`  Target:   ${c.bold}${file2}${c.reset}\n`);
  }

  try {
    const raw1 = fs.readFileSync(path.resolve(file1), 'utf-8');
    const raw2 = fs.readFileSync(path.resolve(file2), 'utf-8');

    const parsed1 = JSON.parse(raw1);
    const parsed2 = JSON.parse(raw2);
    const tools1 = Array.isArray(parsed1) ? parsed1 : parsed1?.tools || [];
    const tools2 = Array.isArray(parsed2) ? parsed2 : parsed2?.tools || [];

    const diff = diffSnapshots(tools1, tools2);
    const hash = calculateToolsHash(tools2);
    const securityFindings = diff.securityFindings || analyzeToolsSecurity(tools2);
    const shouldFail =
      diff.risk === 'critical' ||
      diff.risk === 'high' ||
      securityFindings.some((f) => f.severity === 'critical' || f.severity === 'high');

    const sarifReport = buildSarifReport({
      targetDisplay: file2,
      artifactUri: file2,
      securityFindings,
      diff
    });
    const markdownReport = buildMarkdownReport({
      command: 'diff',
      targetDisplay: `${file1} -> ${file2}`,
      hash,
      toolCount: tools2.length,
      risk: diff.risk,
      category: diff.category || 'clean',
      securityFindings,
      diff,
      passed: !shouldFail
    });

    writeAuxiliaryReports(options, sarifReport, markdownReport, quietStdout);

    if (options.format === 'json') {
      console.log(
        JSON.stringify(
          {
            ok: !shouldFail,
            command: 'diff',
            baseline: file1,
            target: file2,
            hash,
            toolCount: tools2.length,
            risk: diff.risk,
            category: diff.category || 'clean',
            securityFindings,
            diff
          },
          null,
          2
        )
      );
      if (shouldFail && options.failOnBreaking) {
        process.exit(1);
      }
      return;
    }

    if (options.format === 'sarif') {
      console.log(JSON.stringify(sarifReport, null, 2));
      if (shouldFail && options.failOnBreaking) {
        process.exit(1);
      }
      return;
    }

    if (options.format === 'markdown') {
      console.log(markdownReport);
      if (shouldFail && options.failOnBreaking) {
        process.exit(1);
      }
      return;
    }

    if (!diff.hasChanges) {
      console.log(`${c.green}✔ No contract or security mutations found. Schemas are identical.${c.reset}`);
      return;
    }

    const riskColor = diff.risk === 'critical' ? c.red : diff.risk === 'high' ? c.yellow : c.cyan;
    const categoryLabel = (diff.category || 'schema').toUpperCase();
    console.log(
      `${c.bold}RISK ASSESSMENT:${c.reset} ${riskColor}${diff.risk.toUpperCase()}${c.reset} · Category: ${c.cyan}${categoryLabel}${c.reset} (Confidence: ${diff.confidence}%)`
    );
    console.log(`${c.dim}Detected Changes (${diff.changes.length}):${c.reset}\n`);

    diff.changes.forEach((ch, idx) => {
      const sevColor = ch.severity === 'critical' ? c.red : ch.severity === 'high' ? c.yellow : c.dim;
      const catTag = ch.category === 'security' ? `${c.red}[SECURITY]${c.reset}` : `${c.dim}[SCHEMA]${c.reset}`;
      console.log(`  ${idx + 1}. ${catTag} [${sevColor}${ch.severity.toUpperCase()}${c.reset}] Tool: ${c.bold}${ch.tool}${c.reset}`);
      console.log(`     Kind:   ${ch.kind}`);
      if (ch.path) {
        console.log(`     Path:   ${ch.path}`);
      }
      console.log(`     Detail: ${ch.detail}`);
      if (ch.evidence && ch.evidence.length > 0) {
        console.log(`     Evidence: ${c.dim}${ch.evidence.join(' | ')}${c.reset}`);
      }
    });

    if (diff.risk === 'critical' || diff.risk === 'high') {
      const alertBanner =
        diff.category === 'security' || diff.category === 'mixed'
          ? '⚠️  BREAKING DRIFT / TOOL POISONING DETECTED: Agent contract verification failed.'
          : '⚠️  BREAKING DRIFT DETECTED: Agent tool contracts broken.';
      console.log(`\n${c.red}${c.bold}${alertBanner}${c.reset}`);
      if (options.failOnBreaking) {
        process.exit(1);
      }
    }
  } catch (err) {
    if (options.format === 'json') {
      console.log(JSON.stringify({ ok: false, command: 'diff', error: err.message }, null, 2));
    } else {
      console.error(`\n${c.red}✖ Diff Failed:${c.reset} ${err.message}`);
    }
    process.exit(1);
  }
}

// CLI Argument Parser (supports --flag val and --flag=val)
const args = process.argv.slice(2);
const command = args[0];

const options = {
  token: undefined,
  type: 'mcp',
  out: undefined,
  baseline: undefined,
  stdio: undefined,
  format: 'pretty',
  sarif: undefined,
  markdown: undefined,
  push: false,
  apiKey: undefined,
  project: undefined,
  dep: undefined,
  apiUrl: undefined,
  failOnBreaking: false
};

const positional = [];
for (let i = 1; i < args.length; i++) {
  const arg = args[i];
  const eqIdx = arg.indexOf('=');
  const flagName = eqIdx !== -1 ? arg.slice(0, eqIdx) : arg;
  const inlineVal = eqIdx !== -1 ? arg.slice(eqIdx + 1) : undefined;

  const consumeValue = () => {
    if (inlineVal !== undefined) return inlineVal;
    if (i + 1 < args.length) return args[++i];
    return undefined;
  };

  if (flagName === '--token') {
    options.token = consumeValue();
  } else if (flagName === '--type') {
    options.type = consumeValue() || 'mcp';
  } else if (flagName === '--out') {
    options.out = consumeValue();
  } else if (flagName === '--baseline') {
    options.baseline = consumeValue();
  } else if (flagName === '--stdio') {
    options.stdio = consumeValue();
  } else if (flagName === '--format') {
    const fmt = (consumeValue() || 'pretty').toLowerCase();
    options.format = VALID_FORMATS.has(fmt) ? fmt : 'pretty';
  } else if (flagName === '--sarif') {
    options.sarif = consumeValue();
  } else if (flagName === '--markdown') {
    options.markdown = consumeValue();
  } else if (flagName === '--push') {
    options.push = true;
  } else if (flagName === '--api-key') {
    options.apiKey = consumeValue();
  } else if (flagName === '--project') {
    options.project = consumeValue();
  } else if (flagName === '--dep') {
    options.dep = consumeValue();
  } else if (flagName === '--api-url') {
    options.apiUrl = consumeValue();
  } else if (flagName === '--fail-on-breaking') {
    options.failOnBreaking = true;
  } else if (!arg.startsWith('--')) {
    positional.push(arg);
  }
}

if (!command || command === 'help' || command === '--help' || command === '-h') {
  printHelp();
} else if (command === 'version' || command === '--version' || command === '-v') {
  console.log(`unbrekt v${CLI_VERSION}`);
} else if (command === 'scan') {
  const url = positional[0];
  if (!url && !options.stdio) {
    console.error(`${c.red}Error: Please specify endpoint URL or --stdio command to scan.${c.reset}`);
    console.log('Usage: unbrekt scan <url>  OR  unbrekt scan --stdio "<command>"');
    process.exit(1);
  }
  runScan(url || '', options, 'scan');
} else if (command === 'snapshot') {
  const url = positional[0];
  if (!url && !options.stdio) {
    console.error(`${c.red}Error: Please specify endpoint URL or --stdio command to snapshot.${c.reset}`);
    console.log('Usage: unbrekt snapshot <url> --out baseline.json');
    process.exit(1);
  }
  if (!options.out) {
    options.out = 'unbrekt-snapshot.json';
  }
  runScan(url || '', options, 'snapshot');
} else if (command === 'diff') {
  const file1 = positional[0];
  const file2 = positional[1];
  if (!file1 || !file2) {
    console.error(`${c.red}Error: Please specify two files to diff.${c.reset}`);
    console.log('Usage: unbrekt diff <file1.json> <file2.json>');
    process.exit(1);
  }
  runDiff(file1, file2, options);
} else {
  console.error(`${c.red}Unknown command: ${command}${c.reset}`);
  printHelp();
  process.exit(1);
}
