/**
 * History API Routes
 *
 * Handles user generation history viewing and editing.
 */

import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth';
import { requirePremium } from '../middleware/premium';
import { getJobsForUserInRange, getJobForEditing, createJob, updateJobStatus } from '../services/jobService';
import { applyModpackEdits } from '../services/llmEditor';

const router = Router();

// Query parameter validation schema
const HistoryQuerySchema = z.object({
  game: z.enum(['minecraft']).optional().default('minecraft'),
  days: z.coerce.number().min(1).max(90).optional().default(30),
});

/**
 * GET /api/history
 *
 * Fetches user's generation history filtered by game and date range.
 * Protected: Requires authentication and premium subscription.
 *
 * Query params:
 *  - game: "minecraft" (default, only supported game currently)
 *  - days: Number of days to look back (1-90, default 30)
 *
 * Returns:
 *  - history: Object keyed by game, containing arrays of job objects
 *  - totalCount: Total number of jobs returned
 */
router.get('/', requireAuth, requirePremium, async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;

    // Validate query parameters
    const validation = HistoryQuerySchema.safeParse(req.query);
    if (!validation.success) {
      res.status(400).json({
        success: false,
        error: 'Invalid query parameters',
        details: validation.error.errors,
      });
      return;
    }

    const { game, days } = validation.data;

    console.log(`[History] Fetching history for user ${userId}, game: ${game}, days: ${days}`);

    // Fetch completed jobs within date range
    const jobs = await getJobsForUserInRange(userId, days, 'completed');

    // Group by game (currently only minecraft, but structure for future expansion)
    const history: Record<string, any[]> = {
      minecraft: [],
    };

    // Transform job data for frontend
    jobs.forEach((job) => {
      // Extract filename from artifact_path (format: userId/filename.mrpack)
      const filename = job.artifact_path ? job.artifact_path.split('/')[1] : null;

      // Count mods from report_json
      let modCount = 0;
      if (job.report_json && typeof job.report_json === 'object') {
        const report = job.report_json as any;
        if (Array.isArray(report.mods)) {
          modCount = report.mods.length;
        }
      }

      // Build job summary
      const jobSummary = {
        id: job.id,
        theme: job.input_theme,
        mcVersion: job.input_version,
        loader: job.input_loader,
        createdAt: job.created_at,
        artifactPath: job.artifact_path,
        modCount,
        downloadUrl: filename ? `/api/download/${filename}` : null,
      };

      // Categorize by game (all are minecraft for now)
      history.minecraft.push(jobSummary);
    });

    res.json({
      success: true,
      history,
      totalCount: jobs.length,
    });
  } catch (error) {
    console.error('[History] Error fetching history:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch generation history',
    });
  }
});

// Request body validation schema for edit endpoint
const EditRequestSchema = z.object({
  editDescription: z.string().min(3).max(500),
});

/**
 * POST /api/history/:jobId/edit
 *
 * Applies LLM-powered edits to an existing modpack based on user description.
 * Protected: Requires authentication and premium subscription.
 *
 * Path params:
 *  - jobId: UUID of the original job to edit
 *
 * Body:
 *  - editDescription: Description of changes to make (3-500 chars)
 *
 * Returns:
 *  - newJobId: ID of the newly created job for the edited pack
 *  - downloadUrl: URL to download the edited pack (when ready)
 */
router.post('/:jobId/edit', requireAuth, requirePremium, async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const { jobId } = req.params;

    console.log(`[History] Edit request for job ${jobId} by user ${userId}`);

    // Validate request body
    const validation = EditRequestSchema.safeParse(req.body);
    if (!validation.success) {
      res.status(400).json({
        success: false,
        error: 'Invalid request body',
        details: validation.error.errors,
      });
      return;
    }

    const { editDescription } = validation.data;

    // Get the original job and verify ownership + editability
    const originalJob = await getJobForEditing(jobId, userId);
    if (!originalJob) {
      res.status(404).json({
        success: false,
        error: 'Job not found or not available for editing',
      });
      return;
    }

    console.log(`[History] Original job found: ${originalJob.input_theme}`);

    // Create a new job record for the edit (initially 'pending')
    const newJob = await createJob({
      user_id: userId,
      input_theme: `${originalJob.input_theme} (Edited: ${editDescription})`,
      input_version: originalJob.input_version,
      input_loader: originalJob.input_loader as 'fabric' | 'forge',
    });

    console.log(`[History] Created new job ${newJob.id} for edit`);

    // Start the edit process asynchronously
    applyModpackEdits(originalJob, editDescription, userId)
      .then(async (result) => {
        if (result.success && result.artifactPath && result.report) {
          // Update job with success
          await updateJobStatus(newJob.id, 'completed', {
            artifact_path: result.artifactPath,
            report_json: result.report,
          });
          console.log(`[History] Edit completed successfully for job ${newJob.id}`);
        } else {
          // Update job with failure (store error in report_json)
          await updateJobStatus(newJob.id, 'failed', {
            report_json: { error: result.error || 'Unknown error during edit' },
          });
          console.error(`[History] Edit failed for job ${newJob.id}: ${result.error}`);
        }
      })
      .catch(async (error) => {
        // Handle unexpected errors
        console.error(`[History] Unexpected error during edit for job ${newJob.id}:`, error);
        await updateJobStatus(newJob.id, 'failed', {
          report_json: { error: error instanceof Error ? error.message : 'Unexpected error' },
        });
      });

    // Return immediately with new job ID
    const filename = `edited-${Date.now()}.mrpack`; // Placeholder, will be updated when ready
    res.json({
      success: true,
      newJobId: newJob.id,
      downloadUrl: `/api/download/${filename}`,
      message: 'Edit request accepted, processing in background',
    });
  } catch (error) {
    console.error('[History] Error processing edit request:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to process edit request',
    });
  }
});

export default router;
