import crypto from 'node:crypto';
import { config } from '../config.js';
import { timingSafeCompareStrings } from './security.js';

function getSigningSecretBuffer(): Buffer {
  const raw = config.BASELINE_SIGNING_KEY?.trim();
  if (raw && raw.length >= 32) {
    return crypto.createHash('sha256').update(raw, 'utf8').digest();
  }
  return crypto
    .createHmac('sha256', config.JWT_SECRET)
    .update('unbrekt-baseline-integrity-v1', 'utf8')
    .digest();
}

/** Computes an HMAC-SHA256 integrity signature over a snapshot/baseline contract. */
export function signBaselineRecord(params: {
  dependencyId: string;
  snapshotId: string;
  hash: string;
  ruleVersion?: string;
}): string {
  const key = getSigningSecretBuffer();
  const payload = `${params.dependencyId}|${params.snapshotId}|${params.hash}|${params.ruleVersion || ''}`;
  return crypto.createHmac('sha256', key).update(payload, 'utf8').digest('hex');
}

/** Verifies stored baseline HMAC signature against snapshot metadata. */
export function verifyBaselineRecordSignature(params: {
  dependencyId: string;
  snapshotId: string;
  hash: string;
  ruleVersion?: string;
  signature?: string | null;
}): boolean {
  if (!params.signature) return false;
  const expected = signBaselineRecord(params);
  return timingSafeCompareStrings(expected, params.signature);
}
