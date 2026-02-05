import { Router, Request, Response } from 'express';
import { z } from 'zod';
import * as path from 'path';
import * as fs from 'fs';
import { buildCandidatePool } from '../services/candidateBuilder';
import { selectMods, fallbackSelection } from '../services/llmSelector';
import { buildPack } from '../services/packBuilder';
import { ModLoader, LLMSelectionResult } from '../types';
import { defaultPipelineConfig } from '../config/pipeline';
import { requireAuth } from '../middleware/auth';
import { requirePremium } from '../middleware/premium';
import { getUserProfile } from '../lib/supabase';
import {
  createJob,
  updateJobStatus,
  getJobByFilename,
} from '../services/jobService';

const router = Router();

// Request validation schema
const GenerateRequestSchema = z.object({
  theme: z.string().min(3).max(200),
  mcVersion: z.string().regex(/^\d+\.\d+(\.\d+)?$/),
  loader: z.enum(['fabric', 'forge']),
});

// Health check endpoint (public)
router.get('/health', (_req: Request, res: Response) => {
  // Import server start time from index
  const { serverStartTime } = require('../index');
  const uptimeMs = Date.now() - serverStartTime;

  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    version: '1.0.0',
    uptime: {
      ms: uptimeMs,
      seconds: Math.floor(uptimeMs / 1000),
      minutes: Math.floor(uptimeMs / 60000),
    },
  });
});

// Public config endpoint - serves only public/safe values
router.get('/config', (_req: Request, res: Response) => {
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseAnonKey = process.env.SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    res.status(503).json({
      error: 'Supabase not configured',
    });
    return;
  }

  res.json({
    supabaseUrl,
    supabaseAnonKey,
  });
});

// Get current user profile and premium status (protected)
router.get('/me', requireAuth, async (req: Request, res: Response) => {
  try {
    // User is guaranteed to exist due to requireAuth middleware
    const userId = req.user!.id;
    const userEmail = req.user!.email || null;

    // Fetch user profile with premium status
    const profile = await getUserProfile(userId);

    if (!profile) {
      res.status(404).json({
        success: false,
        error: 'User profile not found',
      });
      return;
    }

    res.json({
      success: true,
      user: {
        id: userId,
        email: userEmail,
      },
      premium_enabled: profile.premium_enabled,
      premium_since: profile.premium_since,
    });
  } catch (error) {
    console.error('[API] Error fetching user profile:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch user profile',
    });
  }
});

// Main pack generation endpoint (protected - requires premium)
router.post('/generate', requireAuth, requirePremium, async (req: Request, res: Response) => {
  const startTime = Date.now();
  let jobId: string | null = null;

  try {
    // User is guaranteed to exist due to requireAuth middleware
    const userId = req.user!.id;
    const userEmail = req.user!.email || 'unknown';

    // Validate request
    const validation = GenerateRequestSchema.safeParse(req.body);
    if (!validation.success) {
      res.status(400).json({
        success: false,
        error: 'Invalid request',
        details: validation.error.errors,
      });
      return;
    }

    const { theme, mcVersion, loader } = validation.data;

    console.log(
      `[API] Generate request from user ${userId} (${userEmail}): theme="${theme}", mc=${mcVersion}, loader=${loader}`
    );

    // Create job record
    const job = await createJob({
      user_id: userId,
      input_theme: theme,
      input_version: mcVersion,
      input_loader: loader as 'fabric' | 'forge',
    });
    jobId = job.id;

    // Update to processing
    await updateJobStatus(jobId, 'processing');

    // Step 1: Build candidate pool
    console.log('[API] Step 1/4: Building candidate pool...');
    const pool = await buildCandidatePool(theme, mcVersion, loader as ModLoader);

    if (pool.candidates.length === 0) {
      await updateJobStatus(jobId, 'failed');
      res.status(400).json({
        success: false,
        error: 'No compatible mods found for the specified version and loader',
      });
      return;
    }

    // Step 2: LLM selection (with fallback)
    console.log('[API] Step 2/4: Running LLM selection...');
    let selection: LLMSelectionResult;
    let usedFallback = false;

    try {
      selection = await selectMods(theme, mcVersion, loader as ModLoader, pool);
    } catch (llmError) {
      console.warn('[API] LLM selection failed, using fallback:', llmError);
      selection = fallbackSelection(pool, defaultPipelineConfig.selection.targetPrimaryMods);
      usedFallback = true;
    }

    // Step 3: Build pack
    console.log('[API] Step 3/4: Building pack...');
    // Store output in user-specific directory
    const outputDir = path.join(process.cwd(), 'output', userId);

    // Ensure output directory exists
    if (!fs.existsSync(outputDir)) {
      fs.mkdirSync(outputDir, { recursive: true });
    }

    const result = await buildPack(
      theme,
      mcVersion,
      loader as ModLoader,
      pool,
      selection,
      outputDir
    );

    // Get the filename from the path
    const artifactFilename = path.basename(result.mrpackPath);
    const artifactPath = `${userId}/${artifactFilename}`;

    // Update job with artifact path and report
    await updateJobStatus(jobId, 'completed', {
      artifact_path: artifactPath,
      report_json: result.report as unknown as Record<string, unknown>,
    });

    // Step 4: Send response
    console.log('[API] Step 4/4: Sending response...');
    const duration = Date.now() - startTime;

    res.json({
      success: true,
      packName: result.report.packName,
      downloadUrl: `/api/download/${artifactFilename}`,
      jobId: jobId,
      report: result.report,
      metadata: {
        candidatesFound: pool.candidates.length,
        modsSelected: result.report.mods.length,
        conflictsDetected: result.report.conflicts.length,
        generationTimeMs: duration,
        usedFallbackSelection: usedFallback,
      },
    });
  } catch (error) {
    console.error('[API] Generation error:', error);

    // Mark job as failed if we have one
    if (jobId) {
      await updateJobStatus(jobId, 'failed').catch((e) => {
        console.error('[API] Failed to update job status:', e);
      });
    }

    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Internal server error',
    });
  }
});

// Download endpoint for generated packs (protected - requires premium + ownership check)
router.get('/download/:filename', requireAuth, requirePremium, async (req: Request, res: Response) => {
  const filename = req.params.filename;
  const userId = req.user!.id;

  // Sanitize filename to prevent path traversal
  if (filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
    res.status(400).json({
      success: false,
      error: 'Invalid filename',
    });
    return;
  }

  // Verify job ownership via database lookup
  const job = await getJobByFilename(filename, userId);

  if (!job) {
    res.status(404).json({
      success: false,
      error: 'File not found or access denied',
    });
    return;
  }

  // Construct the file path using user-specific directory
  const filePath = path.join(process.cwd(), 'output', userId, filename);

  if (!fs.existsSync(filePath)) {
    res.status(404).json({
      success: false,
      error: 'File not found',
    });
    return;
  }

  console.log(`[API] Download: user ${userId} downloading ${filename}`);

  // Explicitly set the filename to avoid Content-Disposition issues
  res.download(filePath, filename, (err) => {
    if (err) {
      console.error(`[API] Download error for ${filename}:`, err);
      if (!res.headersSent) {
        res.status(500).json({
          success: false,
          error: 'Download failed',
        });
      }
    }
  });
});

// List available Minecraft versions (public helper endpoint)
router.get('/versions', (_req: Request, res: Response) => {
  // Common recent versions that typically have good mod support
  res.json({
    versions: [
      { id: '1.21.1', name: '1.21.1', stable: true },
      { id: '1.21', name: '1.21', stable: true },
      { id: '1.20.6', name: '1.20.6', stable: true },
      { id: '1.20.4', name: '1.20.4', stable: true },
      { id: '1.20.1', name: '1.20.1 (Most mods)', stable: true },
      { id: '1.19.4', name: '1.19.4', stable: true },
      { id: '1.19.2', name: '1.19.2', stable: true },
      { id: '1.18.2', name: '1.18.2', stable: true },
    ],
  });
});

export default router;
