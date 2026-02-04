import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import path from 'path';
import fs from 'fs';
import apiRoutes from './api/routes';

const app = express();
const PORT = process.env.PORT || 3000;
const nodeEnv = (process.env.NODE_ENV || 'production').toLowerCase();
const isProduction = nodeEnv === 'production';

if (isProduction) {
  app.set('trust proxy', 1);
}

// CORS configuration
const allowedOrigins = (process.env.ALLOWED_ORIGIN || '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

const corsOptions = {
  origin: isProduction ? allowedOrigins : true, // Allow all origins in development
  credentials: true,
};
app.use(cors(corsOptions));
app.use(express.json());

// Rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 20, // 20 requests per window per IP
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
    res.status(500).json({
      success: false,
      error: 'Internal server error',
    });
  }
);

// Startup validation
function validateEnvironment(): void {
  const required = [
    'ANTHROPIC_API_KEY',
    'SUPABASE_URL',
    'SUPABASE_ANON_KEY',
    'SUPABASE_SERVICE_ROLE_KEY',
  ];
  if (isProduction) {
    required.push('ALLOWED_ORIGIN');
  }
  const missing = required.filter((key) => !process.env[key]);

  if (missing.length > 0) {
    console.error(`[Server] Missing required environment variables: ${missing.join(', ')}`);
    console.error('[Server] Copy .env.example to .env and fill in the values');
    process.exit(1);
  }
}

// Start server
validateEnvironment();

app.listen(PORT, () => {
  console.log(`
==============================================================
 PackCrafter AI v1.0.0
==============================================================
 Server running at: http://localhost:${PORT}
 API endpoint:      http://localhost:${PORT}/api/generate
 Health check:      http://localhost:${PORT}/api/health
 Auth:              Supabase (Bearer token)
 Environment:       ${nodeEnv}
==============================================================
  `);
});

export default app;
