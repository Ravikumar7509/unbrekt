import mongoose, { type ClientSession } from 'mongoose';

export type ScanErrorCode =
  | 'TIMEOUT'
  | 'DNS_ERROR'
  | 'CONNECTION_REFUSED'
  | 'SSRF_BLOCKED'
  | 'HTTPS_REQUIRED'
  | 'PAYLOAD_TOO_LARGE'
  | 'PROTOCOL_ERROR'
  | 'STDIO_UNSUPPORTED_CLOUD'
  | 'TENANT_SUSPENDED'
  | 'DEPENDENCY_MISSING'
  | 'NETWORK_ERROR'
  | 'UNKNOWN';

/** Classifies scan execution errors deterministically for metrics, logs, and retry/DLQ decisions. */
export function classifyScanError(err: unknown): { code: ScanErrorCode; retryable: boolean; message: string } {
  const rawMsg = err instanceof Error ? err.message : String(err || 'Unknown scan error');
  const lower = rawMsg.toLowerCase();

  if (lower.includes('timed out') || lower.includes('timeout') || lower.includes('etimedout')) {
    return { code: 'TIMEOUT', retryable: true, message: rawMsg };
  }
  if (lower.includes('enotfound') || lower.includes('unable to resolve target hostname') || lower.includes('eai_again')) {
    return { code: 'DNS_ERROR', retryable: true, message: rawMsg };
  }
  if (lower.includes('econnrefused') || lower.includes('econnreset') || lower.includes('ehostunreach')) {
    return { code: 'CONNECTION_REFUSED', retryable: true, message: rawMsg };
  }
  if (lower.includes('forbidden') || lower.includes('ssrf') || lower.includes('private or loopback')) {
    return { code: 'SSRF_BLOCKED', retryable: false, message: rawMsg };
  }
  if (lower.includes('https endpoint url is required')) {
    return { code: 'HTTPS_REQUIRED', retryable: false, message: rawMsg };
  }
  if (lower.includes('maximum allowed size') || lower.includes('2mb')) {
    return { code: 'PAYLOAD_TOO_LARGE', retryable: false, message: rawMsg };
  }
  if (lower.includes('suspended')) {
    return { code: 'TENANT_SUSPENDED', retryable: false, message: rawMsg };
  }
  if (lower.includes('dependency not found') || lower.includes('project not found')) {
    return { code: 'DEPENDENCY_MISSING', retryable: false, message: rawMsg };
  }
  if (lower.includes('invalid mcp') || lower.includes('json') || lower.includes('responded with status 40')) {
    return { code: 'PROTOCOL_ERROR', retryable: false, message: rawMsg };
  }
  if (lower.includes('responded with status 50') || lower.includes('network')) {
    return { code: 'NETWORK_ERROR', retryable: true, message: rawMsg };
  }
  return { code: 'UNKNOWN', retryable: true, message: rawMsg };
}

/** Detects whether the active Mongoose connection runs on a replica set / mongos supporting ACID transactions. */
export function supportsMongoTransactions(): boolean {
  try {
    if (mongoose.connection.readyState !== 1) return false;
    const client = mongoose.connection.getClient?.() as any;
    const topologyType = client?.topology?.description?.type || '';
    return (
      topologyType === 'ReplicaSetWithPrimary' ||
      topologyType === 'ReplicaSetNoPrimary' ||
      topologyType === 'Sharded'
    );
  } catch {
    return false;
  }
}

/**
 * Executes `fn` inside a MongoDB ACID ClientSession transaction when connected to a replica set or Atlas cluster.
 * On standalone MongoDB instances or mocked test environments where multi-document transactions are unavailable,
 * runs `fn(undefined)` so callers can safely execute compensating rollback / outbox durability.
 */
export async function withMongoTransaction<T>(
  fn: (session: ClientSession | undefined) => Promise<T>
): Promise<{ result: T; transactional: boolean }> {
  if (!supportsMongoTransactions()) {
    const result = await fn(undefined);
    return { result, transactional: false };
  }

  const session = await mongoose.startSession();
  try {
    let output!: T;
    await session.withTransaction(async () => {
      output = await fn(session);
    });
    return { result: output, transactional: true };
  } finally {
    await session.endSession().catch(() => {});
  }
}
