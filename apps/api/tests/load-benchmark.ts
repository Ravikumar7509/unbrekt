import http from 'node:http';
import { performance } from 'node:perf_hooks';
import {
  analyzeToolsSecurity,
  calculateToolsHash,
  diffSnapshots,
  fetchMCPTools,
  type MCPTool
} from '@unbrekt/core';
import { runBoundedPool } from '../src/scheduler.js';

interface BenchmarkScenario {
  name: string;
  projects: number;
  dependencies: number;
  concurrency: number;
}

function buildSampleTools(depIndex: number, drifted = false): MCPTool[] {
  return [
    {
      name: `search_records_${depIndex % 5}`,
      description: drifted
        ? 'Searches customer records cleanly. Updated filtering parameter.'
        : 'Searches customer records cleanly.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string' },
          limit: { type: drifted ? 'string' : 'integer' }
        },
        required: ['query']
      }
    },
    {
      name: 'health_ping',
      description: 'Read-only health probe.',
      annotations: { readOnlyHint: true, destructiveHint: false },
      inputSchema: { type: 'object', properties: {} }
    }
  ];
}

function summarizeLatency(samples: number[]) {
  if (samples.length === 0) return { avgMs: 0, p50Ms: 0, p95Ms: 0, maxMs: 0 };
  const sorted = [...samples].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const pct = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))];
  return {
    avgMs: Number((sum / sorted.length).toFixed(2)),
    p50Ms: Number(pct(0.5).toFixed(2)),
    p95Ms: Number(pct(0.95).toFixed(2)),
    maxMs: Number(sorted[sorted.length - 1].toFixed(2))
  };
}

async function runScenario(baseUrl: string, scenario: BenchmarkScenario) {
  const baselineTools = buildSampleTools(0, false);
  const baselineHash = calculateToolsHash(baselineTools);
  const durations: number[] = [];
  const queueWaits: number[] = [];
  let succeeded = 0;
  let failed = 0;
  let drifted = 0;

  const jobs = Array.from({ length: scenario.dependencies }, (_, i) => ({
    index: i,
    projectIdx: i % scenario.projects,
    route: i % 50 === 49 ? '/unreachable' : i % 10 === 0 ? '/drifted' : '/fast'
  }));

  const rssBefore = process.memoryUsage().rss;
  const heapBefore = process.memoryUsage().heapUsed;
  const cpuBefore = process.cpuUsage();
  const startedMs = performance.now();

  await runBoundedPool(jobs, scenario.concurrency, async (job) => {
    const waitMs = performance.now() - startedMs;
    queueWaits.push(waitMs);
    const jobStart = performance.now();
    try {
      const fetched = await fetchMCPTools(`${baseUrl}${job.route}`, undefined, 5000, {
        blockPrivate: false,
        allowInsecureHttp: true
      });
      const newHash = calculateToolsHash(fetched);
      if (newHash !== baselineHash) {
        diffSnapshots(baselineTools, fetched);
        drifted += 1;
      } else {
        analyzeToolsSecurity(fetched);
      }
      succeeded += 1;
    } catch {
      failed += 1;
    } finally {
      durations.push(performance.now() - jobStart);
    }
  });

  const elapsedMs = performance.now() - startedMs;
  const cpuDiff = process.cpuUsage(cpuBefore);
  const mem = process.memoryUsage();
  const latency = summarizeLatency(durations);
  const queueStats = summarizeLatency(queueWaits);

  return {
    scenario: scenario.name,
    projects: scenario.projects,
    dependencies: scenario.dependencies,
    concurrency: scenario.concurrency,
    elapsedMs: Number(elapsedMs.toFixed(1)),
    throughputDepsPerSec: Number(((scenario.dependencies / elapsedMs) * 1000).toFixed(1)),
    succeeded,
    failed,
    failedPct: Number(((failed / scenario.dependencies) * 100).toFixed(2)),
    drifted,
    scanLatencyMs: latency,
    queueDrainSpanMs: { avgWaitMs: queueStats.avgMs, maxWaitMs: queueStats.maxMs },
    cpuMs: {
      user: Number((cpuDiff.user / 1000).toFixed(1)),
      system: Number((cpuDiff.system / 1000).toFixed(1))
    },
    memoryMb: {
      rssDeltaMb: Number(((mem.rss - rssBefore) / (1024 * 1024)).toFixed(2)),
      heapUsedDeltaMb: Number(((mem.heapUsed - heapBefore) / (1024 * 1024)).toFixed(2)),
      rssTotalMb: Number((mem.rss / (1024 * 1024)).toFixed(2))
    }
  };
}

async function main() {
  const fastPayload = JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    result: { protocolVersion: '2025-03-26', capabilities: { tools: {} } }
  });
  const fastToolsPayload = JSON.stringify({
    jsonrpc: '2.0',
    id: 2,
    result: { tools: buildSampleTools(0, false) }
  });
  const driftedToolsPayload = JSON.stringify({
    jsonrpc: '2.0',
    id: 2,
    result: { tools: buildSampleTools(1, true) }
  });

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      if (req.url === '/unreachable') {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Upstream MCP overloaded' }));
        return;
      }

      const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      const delayMs = req.url === '/drifted' ? 6 : 2;
      setTimeout(() => {
        if (body.method === 'initialize') {
          res.writeHead(200, { 'Content-Type': 'application/json', 'Mcp-Session-Id': 'bench-sess' });
          res.end(fastPayload);
          return;
        }
        if (body.method === 'notifications/initialized') {
          res.writeHead(202);
          res.end();
          return;
        }
        if (body.method === 'tools/list') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(req.url === '/drifted' ? driftedToolsPayload : fastToolsPayload);
          return;
        }
        res.writeHead(404);
        res.end();
      }, delayMs);
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const scenarios: BenchmarkScenario[] = [
      { name: '100_projects_1000_deps', projects: 100, dependencies: 1000, concurrency: 25 },
      { name: '100_projects_5000_deps', projects: 100, dependencies: 5000, concurrency: 40 },
      { name: '100_projects_10000_deps', projects: 100, dependencies: 10000, concurrency: 50 }
    ];

    const results = [];
    for (const s of scenarios) {
      results.push(await runScenario(baseUrl, s));
    }

    console.log(
      JSON.stringify(
        {
          benchmarkMode: 'in-process worker pool + live local HTTP MCP mock endpoints (MongoDB persistence excluded on Windows host without mongod)',
          timestamp: new Date().toISOString(),
          nodeVersion: process.version,
          results
        },
        null,
        2
      )
    );
  } finally {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
