import mongoose from 'mongoose';
import { config } from '../config.js';
import { logger } from './logger.js';

let listenersAttached = false;

function attachConnectionListeners(): void {
  if (listenersAttached) return;
  listenersAttached = true;

  mongoose.connection.on('connected', () => {
    logger.info('MongoDB connected', {
      maxPoolSize: config.MONGO_MAX_POOL_SIZE,
      minPoolSize: config.MONGO_MIN_POOL_SIZE
    });
  });

  mongoose.connection.on('reconnected', () => {
    logger.warn('MongoDB reconnected');
  });

  mongoose.connection.on('disconnected', () => {
    logger.warn('MongoDB disconnected');
  });

  mongoose.connection.on('error', (err) => {
    logger.error('MongoDB connection error', { error: err?.message || String(err) });
  });
}

/** Connects Mongoose with tuned production pool bounds, timeouts, and index synchronization behavior. */
export async function connectDb(): Promise<typeof mongoose> {
  attachConnectionListeners();

  return await mongoose.connect(config.MONGODB_URI, {
    maxPoolSize: config.MONGO_MAX_POOL_SIZE,
    minPoolSize: config.MONGO_MIN_POOL_SIZE,
    serverSelectionTimeoutMS: 8000,
    socketTimeoutMS: 45000,
    heartbeatFrequencyMS: 10000,
    retryWrites: true,
    autoIndex: config.MONGO_AUTO_INDEX
  });
}

/** Cleanly closes the active Mongoose connection pool during graceful shutdown. */
export async function disconnectDb(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

/** Verifies MongoDB connection state and live ping responsiveness for `/readyz`. */
export async function checkDbReadiness(): Promise<{ ok: boolean; latencyMs?: number; error?: string }> {
  if (mongoose.connection.readyState !== 1) {
    return { ok: false, error: `Mongoose state=${mongoose.connection.readyState}` };
  }
  const db = mongoose.connection.db;
  if (!db) {
    return { ok: false, error: 'Database handle not initialized' };
  }
  const startedAt = Date.now();
  try {
    await db.admin().command({ ping: 1 });
    return { ok: true, latencyMs: Date.now() - startedAt };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'MongoDB ping failed' };
  }
}
