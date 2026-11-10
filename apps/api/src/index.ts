import express, { type Request, type Response, type NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import mongoose from 'mongoose';
import { config } from './config.js';
import authRouter from './routes/auth.js';
import projectsRouter from './routes/projects.js';
import overviewRouter from './routes/overview.js';
import changesRouter from './routes/changes.js';
import alertsRouter from './routes/alerts.js';
import planRouter from './routes/plan.js';
import adminRouter from './routes/admin.js';
import { billingRouter } from './routes/billing.js';
import { startScheduler } from './scheduler.js';

const app = express();

// Trust first reverse proxy (Cloudflare, NGINX, Render, Railway) for accurate IP rate-limiting
app.set('trust proxy', 1);
app.disable('x-powered-by');

// HTTP security headers
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' }
  })
);

// Strict CORS origin validation (production enforces HTTPS unbrekt.com domains)
const allowedOrigins = new Set<string>([
  config.APP_URL,
  'https://unbrekt.com',
  'https://www.unbrekt.com'
]);

if (config.NODE_ENV !== 'production') {
  allowedOrigins.add('http://unbrekt.com');
  allowedOrigins.add('http://www.unbrekt.com');
  allowedOrigins.add('http://localhost:7509');
  allowedOrigins.add('http://127.0.0.1:7509');
  allowedOrigins.add('http://localhost:5173');
  allowedOrigins.add('http://localhost:5174');
}

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.has(origin)) {
        callback(null, true);
      } else {
        callback(new Error('Origin not allowed by Unbrekt CORS policy'));
      }
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'x-admin-upgrade-secret']
  })
);

// Restrict JSON body size to prevent payload memory exhaustion DDoS
app.use(express.json({ limit: '100kb' }));

/** Recursively strips MongoDB operator keys ($ or .) to prevent NoSQL injection attacks. */
function sanitizeNoSqlPayload(obj: any): any {
  if (Array.isArray(obj)) {
    return obj.map(sanitizeNoSqlPayload);
  }
  if (obj !== null && typeof obj === 'object') {
    const cleaned: Record<string, any> = {};
    for (const [key, value] of Object.entries(obj)) {
      if (key.startsWith('$') || key.includes('.')) {
        continue;
      }
      cleaned[key] = sanitizeNoSqlPayload(value);
    }
    return cleaned;
  }
  return obj;
}

app.use((req: Request, _res: Response, next: NextFunction) => {
  if (req.body && typeof req.body === 'object') {
    req.body = sanitizeNoSqlPayload(req.body);
  }
  if (req.params && typeof req.params === 'object') {
    req.params = sanitizeNoSqlPayload(req.params);
  }
  next();
});

// Global API rate limiter against DDoS and automated scraping (400 req / 15 min per IP)
const globalApiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 400,
  standardHeaders: true,
  legacyHeaders: false,
  statusCode: 429,
  message: { error: 'Too many API requests from this IP. Please slow down and try again shortly.' }
});

app.use('/api', globalApiLimiter);

// Health check endpoint with real database readiness verification
app.get('/health', (_req: Request, res: Response) => {
  const isDbConnected = mongoose.connection.readyState === 1;
  if (!isDbConnected) {
    res.status(503).json({ ok: false, error: 'Database disconnected or connecting' });
    return;
  }
  res.status(200).json({
    ok: true,
    status: 'operational',
    database: 'connected',
    environment: config.NODE_ENV,
    domain: config.API_URL
  });
});

// Mount API routes
app.use('/api/auth', authRouter);
app.use('/api/projects', projectsRouter);
app.use('/api/overview', overviewRouter);
app.use('/api/changes', changesRouter);
app.use('/api/alerts', alertsRouter);
app.use('/api/plan', planRouter);
app.use('/api/admin', adminRouter);
app.use('/api/billing', billingRouter);

// 404 catch-all
app.use((_req: Request, res: Response) => {
  res.status(404).json({ error: 'Endpoint not found' });
});

// Global error handler preventing internal stack trace leaks in production
app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  if (err?.message?.includes('CORS')) {
    res.status(403).json({ error: 'Origin not allowed by Unbrekt CORS policy' });
    return;
  }
  const statusCode = typeof err?.status === 'number' ? err.status : 500;
  res.status(statusCode).json({
    error: config.NODE_ENV === 'production' ? 'Internal server error' : err?.message || 'Internal server error'
  });
});

/** Initializes MongoDB connection, starts Express server, and fires background scheduler. */
async function bootstrap(): Promise<void> {
  try {
    await mongoose.connect(config.MONGODB_URI, {
      serverSelectionTimeoutMS: 5000
    });
    console.log('MongoDB connected');
  } catch (err: any) {
    console.error('MongoDB connection failed:', err.message);
    console.warn(
      'Tip: Verify your MONGODB_URI in apps/api/.env or ensure your MongoDB service / Atlas IP is configured.'
    );
  }

  // Start HTTP server
  app.listen(config.PORT, () => {
    console.log(`API on :${config.PORT} (${config.NODE_ENV}) | APP_URL=${config.APP_URL} | API_URL=${config.API_URL}`);
    startScheduler();
  });
}

bootstrap().catch((err) => {
  console.error('Bootstrap error:', err);
});

export default app;
