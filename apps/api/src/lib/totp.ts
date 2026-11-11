import crypto from 'node:crypto';
import QRCode from 'qrcode';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const BACKUP_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Encodes raw bytes as unpadded RFC 4648 Base32 string for TOTP secrets. */
export function encodeBase32(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';

  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }

  return output;
}

/** Decodes an RFC 4648 Base32 secret (ignoring spaces, hyphens, and '=' padding) into a Buffer. */
export function decodeBase32(secret: string): Buffer {
  const clean = secret.toUpperCase().replace(/[\s\-=]+/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (const char of clean) {
    const idx = BASE32_ALPHABET.indexOf(char);
    if (idx === -1) {
      throw new Error('Invalid Base32 character in TOTP secret');
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  return Buffer.from(bytes);
}

/** Generates a 160-bit cryptographically random Base32 TOTP secret. */
export function generateTotpSecret(byteLength = 20): string {
  return encodeBase32(crypto.randomBytes(byteLength));
}

/** Computes a 6-digit RFC 6238 HMAC-SHA1 TOTP value for a given 30-second time step counter. */
export function computeTotpAtStep(secretBase32: string, stepCounter: number): string {
  const key = decodeBase32(secretBase32);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(stepCounter), 0);

  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binaryCode =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  return String(binaryCode % 1_000_000).padStart(6, '0');
}

export interface VerifyTotpOptions {
  /** Number of 30s steps before/after current step to accept (default 1 = +/- 30s). */
  window?: number;
  /** Last accepted time step stored on user record to reject replays within the same window. */
  lastAcceptedStep?: number | null;
  /** Epoch milliseconds override for deterministic testing. */
  nowMs?: number;
}

/**
 * Verifies a 6-digit TOTP code in constant time across the drift window and blocks code reuse
 * within the same 30-second interval when lastAcceptedStep is supplied.
 */
export function verifyTotpCode(
  secretBase32: string,
  code: string,
  options: VerifyTotpOptions = {}
): { valid: boolean; matchedStep?: number } {
  const normalizedCode = code.replace(/[\s-]+/g, '').trim();
  if (!/^\d{6}$/.test(normalizedCode)) {
    return { valid: false };
  }

  const window = options.window ?? 1;
  const nowMs = options.nowMs ?? Date.now();
  const currentStep = Math.floor(nowMs / 1000 / 30);
  const candidateBuf = Buffer.from(normalizedCode, 'utf8');

  let matchedStep: number | undefined;
  for (let delta = -window; delta <= window; delta++) {
    const step = currentStep + delta;
    if (step < 0) continue;
    const expected = computeTotpAtStep(secretBase32, step);
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (crypto.timingSafeEqual(candidateBuf, expectedBuf)) {
      if (
        options.lastAcceptedStep !== undefined &&
        options.lastAcceptedStep !== null &&
        step <= options.lastAcceptedStep
      ) {
        return { valid: false };
      }
      matchedStep = step;
    }
  }

  if (matchedStep !== undefined) {
    return { valid: true, matchedStep };
  }
  return { valid: false };
}

/** Builds a standard otpauth:// provisioning URI for Google Authenticator, 1Password, Authy, etc. */
export function buildOtpAuthUri(params: {
  issuer: string;
  email: string;
  secretBase32: string;
}): string {
  const label = `${params.issuer}:${params.email}`;
  const qs = new URLSearchParams({
    secret: params.secretBase32,
    issuer: params.issuer,
    algorithm: 'SHA1',
    digits: '6',
    period: '30'
  });
  return `otpauth://totp/${encodeURIComponent(label)}?${qs.toString()}`;
}

/** Generates an offline QR PNG Data URL (never sends secrets over external QR APIs). */
export async function generateTotpQrDataUrl(otpauthUrl: string): Promise<string> {
  return await QRCode.toDataURL(otpauthUrl, {
    width: 220,
    margin: 1,
    color: {
      dark: '#0D0D0C',
      light: '#FFFFFF'
    }
  });
}

/** Normalizes a user-entered backup recovery code for hashing/comparison. */
export function normalizeBackupCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** Computes a per-user SHA-256 digest of a normalized recovery backup code. */
export function hashBackupCode(rawCode: string, userId: string): string {
  const normalized = normalizeBackupCode(rawCode);
  return crypto.createHash('sha256').update(`${userId}:${normalized}`, 'utf8').digest('hex');
}

/** Generates one-time recovery backup codes (`XXXX-XXXX`) alongside their salted SHA-256 hashes. */
export function generateBackupCodes(
  userId: string,
  count = 8
): { plaintextCodes: string[]; hashedCodes: string[] } {
  const plaintextCodes: string[] = [];
  const hashedCodes: string[] = [];

  for (let i = 0; i < count; i++) {
    let raw = '';
    for (let j = 0; j < 8; j++) {
      raw += BACKUP_CODE_CHARS[crypto.randomInt(0, BACKUP_CODE_CHARS.length)];
    }
    const formatted = `${raw.slice(0, 4)}-${raw.slice(4)}`;
    plaintextCodes.push(formatted);
    hashedCodes.push(hashBackupCode(formatted, userId));
  }

  return { plaintextCodes, hashedCodes };
}

/** Constant-time verification and single-use consumption of a recovery backup code. */
export function consumeBackupCode(
  submitted: string,
  storedHashes: string[] | undefined,
  userId: string
): { valid: boolean; remainingHashes: string[] } {
  if (!storedHashes || storedHashes.length === 0) {
    return { valid: false, remainingHashes: storedHashes || [] };
  }

  const normalized = normalizeBackupCode(submitted);
  if (normalized.length < 6) {
    return { valid: false, remainingHashes: storedHashes };
  }

  const candidateBuf = Buffer.from(hashBackupCode(normalized, userId), 'hex');
  let matchIndex = -1;

  for (let i = 0; i < storedHashes.length; i++) {
    const hashHex = storedHashes[i];
    if (typeof hashHex !== 'string' || !/^[a-f0-9]{64}$/i.test(hashHex)) continue;
    const storedBuf = Buffer.from(hashHex, 'hex');
    if (
      storedBuf.length === candidateBuf.length &&
      crypto.timingSafeEqual(candidateBuf, storedBuf) &&
      matchIndex === -1
    ) {
      matchIndex = i;
    }
  }

  if (matchIndex === -1) {
    return { valid: false, remainingHashes: storedHashes };
  }

  const remainingHashes = storedHashes.filter((_, idx) => idx !== matchIndex);
  return { valid: true, remainingHashes };
}

/** Partially masks an email address during 2FA challenges (e.g. a***@company.com). */
export function maskEmailAddress(email: string): string {
  const clean = email.trim();
  const atIndex = clean.indexOf('@');
  if (atIndex <= 1) return clean;
  const local = clean.slice(0, atIndex);
  const domain = clean.slice(atIndex);
  return `${local[0]}${'*'.repeat(Math.min(Math.max(local.length - 1, 2), 5))}${domain}`;
}
