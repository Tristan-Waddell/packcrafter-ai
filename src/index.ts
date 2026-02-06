import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import path from 'path';
import fs from 'fs';
import { env } from './env';
import apiRoutes from './api/routes';
import billingRoutes from './api/billing';
import userRoutes from './api/user';
import historyRoutes from './api/history';

const app = express();
const PORT = parseInt(env.PORT, 10);
const isProduction = env.NODE_ENV === 'production';

// Track server start time for health checks
const serverStartTime = Date.now();
export { serverStartTime };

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
          'https://cdn.jsdelivr.net', // Supabase SDK & Particles.js
        ],
        imgSrc: ["'self'", 'data:', 'https:'],
        connectSrc: ["'self'", 'https://*.supabase.co'], // Allow Supabase API calls
      },
    },
    crossOriginEmbedderPolicy: false,
  })
);

// CORS configuration
const allowedOrigins = (env.ALLOWED_ORIGIN || '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

const corsOptions = {
  origin: isProduction && allowedOrigins.length > 0 ? allowedOrigins : true,
  credentials: true,
};
app.use(cors(corsOptions));

// IMPORTANT: Stripe webhook needs raw body for signature verification
// Must be registered BEFORE express.json() middleware
app.use(
  '/api/billing/webhook',
  express.raw({ type: 'application/json' })
);

// JSON body parsing for all other routes
app.use(express.json());

// Rate limiting (more lenient in development)
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: isProduction ? 20 : 100, // 20 requests in production, 100 in development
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

app.use(express.static(publicRoot));

// API routes
app.use('/api/billing', billingRoutes);
app.use('/api/user', userRoutes);
app.use('/api/history', historyRoutes);
app.use('/api', apiRoutes);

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

// Start server - bind to 0.0.0.0 for Render
app.listen(PORT, '0.0.0.0', () => {
  console.log(`
==============================================================
 PackCrafter AI v1.0.0
==============================================================
 Status:            Server started successfully
 Environment:       ${env.NODE_ENV}
 Port:              ${PORT}
 Host:              0.0.0.0 (all interfaces)
 Base URL:          http://localhost:${PORT}
 API:               http://localhost:${PORT}/api
 Health check:      http://localhost:${PORT}/api/health
 Auth:              Supabase (Bearer token required)
 CORS:              ${isProduction ? `Restricted to: ${allowedOrigins.join(', ') || 'Not configured'}` : 'All origins (dev mode)'}
==============================================================
  `);
});

export default app;
