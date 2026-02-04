-- PackCrafter AI: Jobs Table Migration
-- Run this in your Supabase SQL Editor or via supabase db push

-- Create jobs table to track modpack generation requests
CREATE TABLE IF NOT EXISTS public.jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  input_theme TEXT NOT NULL CHECK (char_length(input_theme) >= 3 AND char_length(input_theme) <= 200),
  input_version TEXT NOT NULL CHECK (input_version ~ '^\d+\.\d+(\.\d+)?$'),
  input_loader TEXT NOT NULL CHECK (input_loader IN ('fabric', 'forge')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'completed', 'failed')),
  artifact_path TEXT,
  report_json JSONB
);

-- Add comments for documentation
COMMENT ON TABLE public.jobs IS 'Tracks modpack generation jobs per user';
COMMENT ON COLUMN public.jobs.id IS 'Unique job identifier';
COMMENT ON COLUMN public.jobs.user_id IS 'User who created the job';
COMMENT ON COLUMN public.jobs.input_theme IS 'Theme description for the modpack';
COMMENT ON COLUMN public.jobs.input_version IS 'Minecraft version (e.g., 1.20.1)';
COMMENT ON COLUMN public.jobs.input_loader IS 'Mod loader: fabric or forge';
COMMENT ON COLUMN public.jobs.status IS 'Job status: pending, processing, completed, failed';
COMMENT ON COLUMN public.jobs.artifact_path IS 'Path to generated .mrpack file (userId/filename)';
COMMENT ON COLUMN public.jobs.report_json IS 'Generation report with mod details';

-- Create indexes for common queries
CREATE INDEX IF NOT EXISTS idx_jobs_user_id ON public.jobs(user_id);
CREATE INDEX IF NOT EXISTS idx_jobs_created_at ON public.jobs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_jobs_status ON public.jobs(status);
CREATE INDEX IF NOT EXISTS idx_jobs_artifact_path ON public.jobs(artifact_path) WHERE artifact_path IS NOT NULL;

-- Enable Row Level Security
ALTER TABLE public.jobs ENABLE ROW LEVEL SECURITY;

-- RLS Policies

-- Users can read their own jobs
CREATE POLICY "Users can read own jobs"
  ON public.jobs
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- Users can insert their own jobs
-- Note: In practice, the server uses service_role key, but this policy
-- provides an additional safety net
CREATE POLICY "Users can create own jobs"
  ON public.jobs
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

-- Only service_role can update jobs (status changes happen server-side)
-- No UPDATE policy for authenticated users - all updates go through backend

-- Grant permissions
GRANT SELECT, INSERT ON public.jobs TO authenticated;
GRANT ALL ON public.jobs TO service_role;
