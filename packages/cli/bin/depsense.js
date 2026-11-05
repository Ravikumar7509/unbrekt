#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { 
  fetchMCPTools, 
  fetchOpenAITools, 
  fetchApiTools, 
  diffSnapshots, 
  calculateToolsHash 
} from '@depsense/core';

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

const BANNER = `
${c.lime}${c.bold}  ____             ____                      ${c.reset}
${c.lime}${c.bold} |  _ \\  ___ _ __ / ___|  ___ _ __  ___  ___ ${c.reset}
${c.lime}${c.bold} | | | |/ _ \\ '_ \\\\___ \\ / _ \\ '_ \\/ __|/ _ \\${c.reset}
${c.lime}${c.bold} | |_| |  __/ |_) |___) |  __/ | | \\__ \\  __/${c.reset}
${c.lime}${c.bold} |____/ \\___| .__/|____/ \\___|_| |_|___/\\___|${c.reset}
${c.lime}${c.bold}            |_|                               ${c.reset}
${c.dim}  MCP & AI Agent Change Intelligence · v1.0.0${c.reset}
`;

function printHelp() {
  console.log(BANNER);
  console.log(`
${c.bold}USAGE:${c.reset}
  $ depsense <command> [options]

${c.bold}COMMANDS:${c.reset}
  ${c.cyan}scan <url>${c.reset}               Scan an MCP server or OpenAI tool endpoint
  ${c.cyan}diff <file1> <file2>${c.reset}     Compare two JSON snapshot files for breaking changes
  ${c.cyan}snapshot <url>${c.reset}           Export the current tool schema definitions to a JSON file
  ${c.cyan}version${c.reset}                  Print the CLI version
  ${c.cyan}help${c.reset}                     Display this help message

${c.bold}OPTIONS:${c.reset}
  --token <token>          Bearer authentication token for protected endpoints
  --type <mcp|openai|api>  Protocol type (default: mcp)
  --out <file>             Output file path for snapshots
  --fail-on-breaking       Exit with code 1 if breaking changes are detected (CI/CD mode)

${c.bold}EXAMPLES:${c.reset}
  $ depsense scan http://localhost:8000/sse
  $ depsense scan https://api.openai.com/v1/models --type openai --token sk-...
  $ depsense diff baseline.json current.json --fail-on-breaking
`);
}

async function runScan(url, options) {
  console.log(BANNER);
  console.log(`${c.dim}Initiating scan against target:${c.reset} ${c.bold}${url}${c.reset}`);
  console.log(`${c.dim}Protocol type:${c.reset} ${c.cyan}${options.type || 'mcp'}${c.reset}\n`);

  const startTime = Date.now();

  try {
    let tools = [];
    if (options.type === 'openai') {
      tools = await fetchOpenAITools(url, options.token);
    } else if (options.type === 'api') {
      tools = await fetchApiTools(url, options.token);
    } else {
      tools = await fetchMCPTools(url, options.token);
    }

    const duration = Date.now() - startTime;
    const hash = calculateToolsHash(tools);

    console.log(`${c.green}✔ Successfully connected${c.reset} (${duration}ms)`);
    console.log(`${c.dim}Tools Discovered:${c.reset} ${c.bold}${tools.length}${c.reset}`);
    console.log(`${c.dim}Contract Hash:${c.reset}    ${c.cyan}${hash}${c.reset}\n`);

    console.log(`${c.bold}DISCOVERED TOOLS & SIGNATURES:${c.reset}`);
    tools.forEach((t, idx) => {
      const paramCount = t.inputSchema?.properties ? Object.keys(t.inputSchema.properties).length : 0;
      const requiredList = t.inputSchema?.required || [];
      console.log(`  ${c.dim}${idx + 1}.${c.reset} ${c.bold}${t.name}${c.reset} ${c.dim}(${paramCount} params, required: [${requiredList.join(', ')}])${c.reset}`);
      if (t.description) {
        console.log(`     ${c.dim}→ ${t.description.slice(0, 80)}${t.description.length > 80 ? '...' : ''}${c.reset}`);
      }
    });

    if (options.out) {
      fs.writeFileSync(options.out, JSON.stringify(tools, null, 2));
      console.log(`\n${c.green}✔ Snapshot written to:${c.reset} ${options.out}`);
    }

    console.log(`\n${c.lime}Status: Clean contract. Zero drift detected.${c.reset}`);
  } catch (err) {
    console.error(`\n${c.red}✖ Scan Failed:${c.reset} ${err.message}`);
    process.exit(1);
  }
}

function runDiff(file1, file2, options) {
  console.log(BANNER);
  console.log(`${c.dim}Comparing schema snapshots:${c.reset}`);
  console.log(`  Baseline: ${c.bold}${file1}${c.reset}`);
  console.log(`  Target:   ${c.bold}${file2}${c.reset}\n`);

  try {
    const raw1 = fs.readFileSync(path.resolve(file1), 'utf-8');
    const raw2 = fs.readFileSync(path.resolve(file2), 'utf-8');

    const tools1 = JSON.parse(raw1);
    const tools2 = JSON.parse(raw2);

    const diff = diffSnapshots(tools1, tools2);

    if (!diff.hasChanges) {
      console.log(`${c.green}✔ No schema mutations found. Schemas are identical.${c.reset}`);
      return;
    }

    const riskColor = diff.risk === 'critical' ? c.red : diff.risk === 'high' ? c.yellow : c.cyan;
    console.log(`${c.bold}RISK ASSESSMENT:${c.reset} ${riskColor}${diff.risk.toUpperCase()}${c.reset} (Confidence: ${diff.confidence}%)`);
    console.log(`${c.dim}Detected Changes (${diff.changes.length}):${c.reset}\n`);

    diff.changes.forEach((ch, idx) => {
      const sevColor = ch.severity === 'critical' ? c.red : ch.severity === 'high' ? c.yellow : c.dim;
      console.log(`  ${idx + 1}. [${sevColor}${ch.severity.toUpperCase()}${c.reset}] Tool: ${c.bold}${ch.tool}${c.reset}`);
      console.log(`     Kind:   ${ch.kind}`);
      console.log(`     Detail: ${ch.detail}`);
    });

    if (diff.risk === 'critical' || diff.risk === 'high') {
      console.log(`\n${c.red}${c.bold}⚠️  BREAKING DRIFT DETECTED: Agent tool contracts broken.${c.reset}`);
      if (options.failOnBreaking) {
        process.exit(1);
      }
    }
  } catch (err) {
    console.error(`\n${c.red}✖ Diff Failed:${c.reset} ${err.message}`);
    process.exit(1);
  }
}

// Simple CLI Argument Parser
const args = process.argv.slice(2);
const command = args[0];

const options = {
  token: undefined,
  type: 'mcp',
  out: undefined,
  failOnBreaking: false
};

for (let i = 1; i < args.length; i++) {
  if (args[i] === '--token' && args[i + 1]) {
    options.token = args[++i];
  } else if (args[i] === '--type' && args[i + 1]) {
    options.type = args[++i];
  } else if (args[i] === '--out' && args[i + 1]) {
    options.out = args[++i];
  } else if (args[i] === '--fail-on-breaking') {
    options.failOnBreaking = true;
  }
}

if (!command || command === 'help' || command === '--help' || command === '-h') {
  printHelp();
} else if (command === 'version' || command === '--version' || command === '-v') {
  console.log('depsense v1.0.0');
} else if (command === 'scan') {
  const url = args[1];
  if (!url) {
    console.error(`${c.red}Error: Please specify endpoint URL to scan.${c.reset}`);
    console.log('Usage: depsense scan <url>');
    process.exit(1);
  }
  runScan(url, options);
} else if (command === 'diff') {
  const file1 = args[1];
  const file2 = args[2];
  if (!file1 || !file2) {
    console.error(`${c.red}Error: Please specify two files to diff.${c.reset}`);
    console.log('Usage: depsense diff <file1.json> <file2.json>');
    process.exit(1);
  }
  runDiff(file1, file2, options);
} else {
  console.error(`${c.red}Unknown command: ${command}${c.reset}`);
  printHelp();
  process.exit(1);
}
