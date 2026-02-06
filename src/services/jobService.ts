import { getAdminClient, Job, JobInsert, JobUpdate } from '../lib/supabase';
import { z } from 'zod';

/**
 * Zod schema for job creation input validation
 */
export const CreateJobSchema = z.object({
  user_id: z.string().uuid(),
  input_theme: z.string().min(3).max(200),
  input_version: z.string().regex(/^\d+\.\d+(\.\d+)?$/),
  input_loader: z.enum(['fabric', 'forge']),
});

export type CreateJobInput = z.infer<typeof CreateJobSchema>;

/**
 * Create a new job record
 * @param input - Job creation parameters
 * @returns The created job record
 */
export async function createJob(input: CreateJobInput): Promise<Job> {
  const validation = CreateJobSchema.safeParse(input);
  if (!validation.success) {
    throw new Error(`[JobService] Invalid job input: ${validation.error.message}`);
  }

  const supabase = getAdminClient();

  const jobData: JobInsert = {
    user_id: input.user_id,
    input_theme: input.input_theme,
    input_version: input.input_version,
    input_loader: input.input_loader,
    status: 'pending',
  };

  const { data, error } = await supabase
    .from('jobs')
    .insert(jobData)
    .select()
    .single();

  if (error) {
    console.error('[JobService] Failed to create job:', error);
    throw new Error('Failed to create job record');
  }

  console.log(`[JobService] Created job: ${data.id} for user: ${input.user_id}`);
  return data;
}

/**
 * Update job status and optionally artifact path/report
 * @param jobId - Job ID to update
 * @param status - New status
 * @param updates - Optional additional fields to update
 */
export async function updateJobStatus(
  jobId: string,
  status: Job['status'],
  updates?: { artifact_path?: string; report_json?: Record<string, unknown> }
): Promise<void> {
  const supabase = getAdminClient();

  const updateData: JobUpdate = {
    status,
    ...updates,
  };

  const { error } = await supabase
    .from('jobs')
    .update(updateData)
    .eq('id', jobId);

  if (error) {
    console.error(`[JobService] Failed to update job ${jobId}:`, error);
    throw new Error('Failed to update job status');
  }

  console.log(`[JobService] Updated job ${jobId} to status: ${status}`);
}

/**
 * Get a job by ID with ownership verification
 * @param jobId - Job ID to retrieve
 * @param userId - User ID to verify ownership
 * @returns The job if found and owned by user, null otherwise
 */
export async function getJobForUser(jobId: string, userId: string): Promise<Job | null> {
  const supabase = getAdminClient();

  const { data, error } = await supabase
    .from('jobs')
    .select('*')
    .eq('id', jobId)
    .single();

  if (error || !data) {
    console.warn(`[JobService] Job ${jobId} not found`);
    return null;
  }

  // Ownership check
  if (data.user_id !== userId) {
    console.warn(
      `[JobService] User ${userId} attempted to access job ${jobId} owned by ${data.user_id}`
    );
    return null;
  }

  return data;
}

/**
 * Get a job by artifact path with ownership verification
 * Used for download endpoint to verify user can access the file
 * @param artifactPath - The artifact path to look up
 * @param userId - User ID to verify ownership
 * @returns The job if found and owned by user, null otherwise
 */
export async function getJobByArtifactPath(
  artifactPath: string,
  userId: string
): Promise<Job | null> {
  const supabase = getAdminClient();

  const { data, error } = await supabase
    .from('jobs')
    .select('*')
    .eq('artifact_path', artifactPath)
    .single();

  if (error || !data) {
    return null;
  }

  // Ownership check
  if (data.user_id !== userId) {
    console.warn(
      `[JobService] User ${userId} attempted to access artifact owned by ${data.user_id}`
    );
    return null;
  }

  return data;
}

/**
 * Get all jobs for a user, ordered by creation date
 * @param userId - User ID to get jobs for
 * @param limit - Maximum number of jobs to return
 * @returns Array of jobs
 */
export async function getJobsForUser(userId: string, limit = 20): Promise<Job[]> {
  const supabase = getAdminClient();

  const { data, error } = await supabase
    .from('jobs')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) {
    console.error(`[JobService] Failed to get jobs for user ${userId}:`, error);
    return [];
  }

  return data || [];
}

/**
 * Get job by filename (extracts from artifact_path)
 * Used when we only have the filename from the download URL
 * @param filename - The filename to search for
 * @param userId - User ID to verify ownership
 * @returns The job if found and owned by user, null otherwise
 */
export async function getJobByFilename(
  filename: string,
  userId: string
): Promise<Job | null> {
  const supabase = getAdminClient();

  // Search for artifact_path that ends with the filename
  // Pattern: userId/filename
  const expectedPath = `${userId}/${filename}`;

  const { data, error } = await supabase
    .from('jobs')
    .select('*')
    .eq('artifact_path', expectedPath)
    .single();

  if (error || !data) {
    return null;
  }

  // Double-check ownership (should always match due to path construction)
  if (data.user_id !== userId) {
    return null;
  }

  return data;
}

/**
 * Get jobs for user within a date range
 * @param userId - User ID to get jobs for
 * @param daysBack - Number of days to look back (default 30)
 * @param status - Job status to filter by (default 'completed')
 * @returns Array of jobs within the date range
 */
export async function getJobsForUserInRange(
  userId: string,
  daysBack: number = 30,
  status: Job['status'] = 'completed'
): Promise<Job[]> {
  const supabase = getAdminClient();

  // Calculate cutoff date
  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - daysBack);

  const { data, error } = await supabase
    .from('jobs')
    .select('*')
    .eq('user_id', userId)
    .eq('status', status)
    .gte('created_at', cutoffDate.toISOString())
    .order('created_at', { ascending: false });

  if (error) {
    console.error(`[JobService] Failed to get jobs for user ${userId} in range:`, error);
    return [];
  }

  return data || [];
}

/**
 * Get a single job for editing (with ownership and completeness check)
 * @param jobId - Job ID to retrieve
 * @param userId - User ID to verify ownership
 * @returns The job if found, owned by user, completed, and has report data, null otherwise
 */
export async function getJobForEditing(
  jobId: string,
  userId: string
): Promise<Job | null> {
  const job = await getJobForUser(jobId, userId);

  if (!job || job.status !== 'completed' || !job.report_json) {
    console.warn(
      `[JobService] Job ${jobId} is not available for editing (status: ${job?.status}, has report: ${!!job?.report_json})`
    );
    return null;
  }

  return job;
}

// Re-export Job type for convenience
export type { Job };
