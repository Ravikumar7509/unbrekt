import crypto from 'node:crypto';
import mongoose, { Schema } from 'mongoose';

interface IQuotaLockDoc {
  ownerId: string;
  token: string;
  expiresAt: Date;
}

const QuotaLockSchema = new Schema<IQuotaLockDoc>(
  {
    ownerId: { type: String, required: true, unique: true },
    token: { type: String, required: true },
    expiresAt: { type: Date, required: true }
  },
  { versionKey: false }
);

QuotaLockSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const QuotaLockModel =
  (mongoose.models.QuotaLock as mongoose.Model<IQuotaLockDoc> | undefined) ||
  mongoose.model<IQuotaLockDoc>('QuotaLock', QuotaLockSchema);

/** Shared in-process mutex set across dashboard (`projects.ts`) and CLI (`cli.ts`) quota mutations. */
const activeInProcessQuotaLocks = new Set<string>();

export interface AcquiredQuotaLock {
  acquired: boolean;
  release: () => Promise<void>;
}

/**
 * Acquires a shared per-owner quota mutation lock spanning dashboard & CLI routes.
 * Enforces an atomic distributed MongoDB lease when connected, while degrading safely in unit tests.
 */
export async function acquireQuotaLock(
  ownerUserId: string,
  ttlMs = 30_000
): Promise<AcquiredQuotaLock> {
  const key = String(ownerUserId || '').trim();
  if (!key || activeInProcessQuotaLocks.has(key)) {
    return { acquired: false, release: async () => {} };
  }

  activeInProcessQuotaLocks.add(key);
  const lockToken = crypto.randomBytes(12).toString('hex');
  let distributedAcquired = false;

  const mongoConnected = mongoose.connection?.readyState === 1;
  if (mongoConnected) {
    const now = new Date();
    const expiresAt = new Date(now.getTime() + ttlMs);
    try {
      const updated = await QuotaLockModel.findOneAndUpdate(
        { ownerId: key, expiresAt: { $lte: now } },
        { $set: { token: lockToken, expiresAt } },
        { new: true }
      );
      if (updated) {
        distributedAcquired = true;
      } else {
        await QuotaLockModel.create({ ownerId: key, token: lockToken, expiresAt });
        distributedAcquired = true;
      }
    } catch (err: any) {
      if (err?.code === 11000) {
        activeInProcessQuotaLocks.delete(key);
        return { acquired: false, release: async () => {} };
      }
      // Fall back to in-process lock on unexpected transient DB error
    }
  }

  return {
    acquired: true,
    release: async () => {
      activeInProcessQuotaLocks.delete(key);
      if (distributedAcquired && mongoose.connection?.readyState === 1) {
        await QuotaLockModel.deleteOne({ ownerId: key, token: lockToken }).catch(() => {});
      }
    }
  };
}
