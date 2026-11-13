const MAX_SAMPLES = 500;

function pushBoundedSample(samples: number[], value: number): void {
  if (!Number.isFinite(value) || value < 0) return;
  samples.push(value);
  if (samples.length > MAX_SAMPLES) {
    samples.shift();
  }
}

function summarizeLatency(samples: number[]) {
  if (samples.length === 0) {
    return { count: 0, avgMs: 0, p50Ms: 0, p95Ms: 0, maxMs: 0 };
  }
  const sorted = [...samples].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const pct = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))];
  return {
    count: sorted.length,
    avgMs: Math.round((sum / sorted.length) * 100) / 100,
    p50Ms: Math.round(pct(0.5) * 100) / 100,
    p95Ms: Math.round(pct(0.95) * 100) / 100,
    maxMs: Math.round(sorted[sorted.length - 1] * 100) / 100
  };
}

const state = {
  startedAt: Date.now(),
  http: {
    total: 0,
    errors5xx: 0,
    errors4xx: 0,
    latenciesMs: [] as number[]
  },
  scans: {
    total: 0,
    succeeded: 0,
    failed: 0,
    timeouts: 0,
    unreachable: 0,
    driftDetected: 0,
    securityDetected: 0,
    latenciesMs: [] as number[],
    errorsByCode: {} as Record<string, number>
  },
  queue: {
    enqueued: 0,
    claimed: 0,
    completed: 0,
    retried: 0,
    deadLettered: 0,
    staleRecovered: 0,
    waitTimesMs: [] as number[]
  },
  alerts: {
    dispatched: 0,
    failed: 0,
    latenciesMs: [] as number[]
  }
};

export function recordHttpMetric(statusCode: number, durationMs: number): void {
  state.http.total += 1;
  if (statusCode >= 500) state.http.errors5xx += 1;
  else if (statusCode >= 400) state.http.errors4xx += 1;
  pushBoundedSample(state.http.latenciesMs, durationMs);
}

export function recordScanMetric(params: {
  ok: boolean;
  durationMs: number;
  errorCode?: string;
  driftDetected?: boolean;
  securityDetected?: boolean;
}): void {
  state.scans.total += 1;
  pushBoundedSample(state.scans.latenciesMs, params.durationMs);
  if (params.ok) {
    state.scans.succeeded += 1;
    if (params.driftDetected) state.scans.driftDetected += 1;
    if (params.securityDetected) state.scans.securityDetected += 1;
  } else {
    state.scans.failed += 1;
    const code = params.errorCode || 'UNKNOWN';
    state.scans.errorsByCode[code] = (state.scans.errorsByCode[code] || 0) + 1;
    if (code === 'TIMEOUT') state.scans.timeouts += 1;
    if (code === 'DNS_ERROR' || code === 'CONNECTION_REFUSED' || code === 'NETWORK_ERROR') {
      state.scans.unreachable += 1;
    }
  }
}

export function recordQueueMetric(
  event: 'enqueued' | 'claimed' | 'completed' | 'retried' | 'deadLettered' | 'staleRecovered',
  waitMs?: number
): void {
  state.queue[event] += 1;
  if (waitMs !== undefined) {
    pushBoundedSample(state.queue.waitTimesMs, waitMs);
  }
}

export function recordAlertMetric(ok: boolean, durationMs: number): void {
  if (ok) state.alerts.dispatched += 1;
  else state.alerts.failed += 1;
  pushBoundedSample(state.alerts.latenciesMs, durationMs);
}

export function getMetricsSnapshot() {
  const mem = process.memoryUsage();
  return {
    uptimeSeconds: Math.round((Date.now() - state.startedAt) / 1000),
    memory: {
      rssMb: Math.round((mem.rss / 1024 / 1024) * 100) / 100,
      heapUsedMb: Math.round((mem.heapUsed / 1024 / 1024) * 100) / 100,
      heapTotalMb: Math.round((mem.heapTotal / 1024 / 1024) * 100) / 100
    },
    http: {
      total: state.http.total,
      errors4xx: state.http.errors4xx,
      errors5xx: state.http.errors5xx,
      latency: summarizeLatency(state.http.latenciesMs)
    },
    scans: {
      total: state.scans.total,
      succeeded: state.scans.succeeded,
      failed: state.scans.failed,
      timeouts: state.scans.timeouts,
      unreachable: state.scans.unreachable,
      driftDetected: state.scans.driftDetected,
      securityDetected: state.scans.securityDetected,
      errorsByCode: { ...state.scans.errorsByCode },
      latency: summarizeLatency(state.scans.latenciesMs)
    },
    queue: {
      enqueued: state.queue.enqueued,
      claimed: state.queue.claimed,
      completed: state.queue.completed,
      retried: state.queue.retried,
      deadLettered: state.queue.deadLettered,
      staleRecovered: state.queue.staleRecovered,
      waitLatency: summarizeLatency(state.queue.waitTimesMs)
    },
    alerts: {
      dispatched: state.alerts.dispatched,
      failed: state.alerts.failed,
      latency: summarizeLatency(state.alerts.latenciesMs)
    }
  };
}

export function formatPrometheusMetrics(queueDepth: {
  queued?: number;
  running?: number;
  deadLetter?: number;
  pendingAlerts?: number;
} = {}): string {
  const snap = getMetricsSnapshot();
  const lines = [
    `# HELP unbrekt_uptime_seconds Process uptime in seconds`,
    `# TYPE unbrekt_uptime_seconds gauge`,
    `unbrekt_uptime_seconds ${snap.uptimeSeconds}`,
    `# HELP unbrekt_memory_rss_bytes Resident set size in bytes`,
    `# TYPE unbrekt_memory_rss_bytes gauge`,
    `unbrekt_memory_rss_bytes ${process.memoryUsage().rss}`,
    `# HELP unbrekt_http_requests_total Total HTTP requests handled`,
    `# TYPE unbrekt_http_requests_total counter`,
    `unbrekt_http_requests_total ${snap.http.total}`,
    `unbrekt_http_errors_5xx_total ${snap.http.errors5xx}`,
    `unbrekt_http_latency_p95_ms ${snap.http.latency.p95Ms}`,
    `# HELP unbrekt_scans_total Total MCP dependency scans executed`,
    `# TYPE unbrekt_scans_total counter`,
    `unbrekt_scans_total{status="succeeded"} ${snap.scans.succeeded}`,
    `unbrekt_scans_total{status="failed"} ${snap.scans.failed}`,
    `unbrekt_scan_latency_p95_ms ${snap.scans.latency.p95Ms}`,
    `# HELP unbrekt_queue_jobs_total Durable queue job transitions`,
    `# TYPE unbrekt_queue_jobs_total counter`,
    `unbrekt_queue_jobs_total{event="enqueued"} ${snap.queue.enqueued}`,
    `unbrekt_queue_jobs_total{event="claimed"} ${snap.queue.claimed}`,
    `unbrekt_queue_jobs_total{event="completed"} ${snap.queue.completed}`,
    `unbrekt_queue_jobs_total{event="retried"} ${snap.queue.retried}`,
    `unbrekt_queue_jobs_total{event="dead_lettered"} ${snap.queue.deadLettered}`,
    `unbrekt_queue_jobs_total{event="stale_recovered"} ${snap.queue.staleRecovered}`,
    `unbrekt_queue_depth{state="queued"} ${queueDepth.queued ?? 0}`,
    `unbrekt_queue_depth{state="running"} ${queueDepth.running ?? 0}`,
    `unbrekt_queue_depth{state="dead_letter"} ${queueDepth.deadLetter ?? 0}`,
    `unbrekt_alert_outbox_pending ${queueDepth.pendingAlerts ?? 0}`,
    `unbrekt_alerts_total{status="dispatched"} ${snap.alerts.dispatched}`,
    `unbrekt_alerts_total{status="failed"} ${snap.alerts.failed}`
  ];
  return lines.join('\n') + '\n';
}

export function resetMetricsForTests(): void {
  state.http = { total: 0, errors5xx: 0, errors4xx: 0, latenciesMs: [] };
  state.scans = {
    total: 0,
    succeeded: 0,
    failed: 0,
    timeouts: 0,
    unreachable: 0,
    driftDetected: 0,
    securityDetected: 0,
    latenciesMs: [],
    errorsByCode: {}
  };
  state.queue = {
    enqueued: 0,
    claimed: 0,
    completed: 0,
    retried: 0,
    deadLettered: 0,
    staleRecovered: 0,
    waitTimesMs: []
  };
  state.alerts = { dispatched: 0, failed: 0, latenciesMs: [] };
}
