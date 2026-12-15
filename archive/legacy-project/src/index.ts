import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import path from 'path';
import fs from 'fs';
import { env } from './env';
import waitlistRoutes from './api/waitlist';

const app = express();
const PORT = parseInt(env.PORT, 10);
const isProduction = env.NODE_ENV === 'production';

// Track server start time for health checks
const serverStartTime = Date.now();
export { serverStartTime };

app.disable('x-powered-by');

if (isProduction) {
  app.set('trust proxy', 1);
}

// Security headers with Helmet
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        scriptSrc: [
          "'self'",
          "'unsafe-inline'",
        ],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
      },
    },
    crossOriginEmbedderPolicy: false,
  })
);

// This launch-gated site has no cross-origin API consumers. Keeping the API
// same-origin avoids brittle allowlists for Vercel's per-deployment preview URLs.
app.use(express.json({ limit: '10kb' }));

// Rate limiting (more lenient in development)
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: isProduction ? 10 : 100,
  message: { error: 'Too many requests, please try again later' },
  standardHeaders: true,
  legacyHeaders: false,
});

app.use('/api', limiter);

// Serve static files from public directory
const publicRootCandidate = path.resolve(__dirname, '..', 'public');
const publicRoot = fs.existsSync(publicRootCandidate)
  ? publicRootCandidate
  : path.resolve(__dirname, '..', '..', 'public');

// The product is temporarily launch-gated. Keep legacy pages inaccessible even
// when somebody follows an old bookmark or enters the URL directly.
const gatedPages = /^\/(?:about|faq|generate|history|install|login|settings|signup|subscription-cancel|subscription-success)\.html$/;
app.get(gatedPages, (_req, res) => {
  res.redirect(302, '/');
});

app.use(express.static(publicRoot));

// API routes
app.use('/api/waitlist', waitlistRoutes);
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'packcrafter-waitlist',
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor((Date.now() - serverStartTime) / 1000),
  });
});

// Legacy generation, account, history, and billing APIs are intentionally
// unavailable until the rebuilt product is ready for release.
app.use('/api', (_req, res) => {
  res.setHeader('Retry-After', '86400');
  res.status(503).json({
    success: false,
    error: 'PackCrafter is currently in development. Join the waitlist for launch updates.',
  });
});

// Root route serves the frontend
app.get('/', (_req, res) => {
  res.sendFile(path.join(publicRoot, 'index.html'));
});

// Error handling middleware
app.use(
  (
    err: Error,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction
  ) => {
    console.error('[Server] Unhandled error:', err);
    if (!isProduction) {
      console.error('[Server] Stack trace:', err.stack);
    }
    res.status(500).json({
      success: false,
      error: 'Internal server error',
    });
  }
);

// Vercel invokes the exported Express app as a Function. A listener is needed
// only for the traditional local `npm run dev` / `npm start` workflows.
if (!process.env.VERCEL) {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PackCrafter waitlist listening at http://localhost:${PORT}`);
  });
}

export default app;
