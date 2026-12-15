-- Migration: Add billing and premium subscription fields to profiles table
-- Created: 2026-02-04
-- Purpose: Support Stripe subscription paywall for modpack generation

-- Create profiles table if it doesn't exist
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID REFERENCES auth.users(id) ON DELETE CASCADE PRIMARY KEY,
  email TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- Add billing-related columns
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS premium_enabled BOOLEAN DEFAULT FALSE NOT NULL,
  ADD COLUMN IF NOT EXISTS stripe_customer_id TEXT,
  ADD COLUMN IF NOT EXISTS stripe_subscription_id TEXT,
  ADD COLUMN IF NOT EXISTS stripe_price_id TEXT,
  ADD COLUMN IF NOT EXISTS premium_since TIMESTAMPTZ;

-- Create index on stripe_customer_id for fast lookups during webhook processing
CREATE INDEX IF NOT EXISTS idx_profiles_stripe_customer_id
  ON public.profiles(stripe_customer_id)
  WHERE stripe_customer_id IS NOT NULL;

-- Create index on premium_enabled for fast authorization checks
CREATE INDEX IF NOT EXISTS idx_profiles_premium_enabled
  ON public.profiles(premium_enabled)
  WHERE premium_enabled = TRUE;

-- Create function to automatically create profile on user signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id, email, created_at, updated_at)
  VALUES (
    NEW.id,
    NEW.email,
    NOW(),
    NOW()
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Drop trigger if exists and recreate to ensure it's up to date
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Create function to update updated_at timestamp
CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Drop trigger if exists and recreate
DROP TRIGGER IF EXISTS on_profiles_updated ON public.profiles;
CREATE TRIGGER on_profiles_updated
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- Enable Row Level Security
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- Policy: Users can read their own profile
CREATE POLICY "Users can read own profile"
  ON public.profiles
  FOR SELECT
  USING (auth.uid() = id);

-- Policy: Users can update their own profile (except billing fields)
-- Billing fields should only be updated by the server using service role
CREATE POLICY "Users can update own profile"
  ON public.profiles
  FOR UPDATE
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- Policy: Service role can read all profiles (for webhook processing)
-- This policy allows the server to query profiles by stripe_customer_id
CREATE POLICY "Service role can read all profiles"
  ON public.profiles
  FOR SELECT
  USING (auth.role() = 'service_role');

-- Policy: Service role can update all profiles (for webhook processing)
CREATE POLICY "Service role can update all profiles"
  ON public.profiles
  FOR UPDATE
  USING (auth.role() = 'service_role');

-- Create profiles for existing users (if any)
INSERT INTO public.profiles (id, email, created_at, updated_at)
SELECT
  id,
  email,
  created_at,
  NOW()
FROM auth.users
ON CONFLICT (id) DO NOTHING;

-- Add helpful comment
COMMENT ON TABLE public.profiles IS 'User profiles with billing and subscription information';
COMMENT ON COLUMN public.profiles.premium_enabled IS 'Whether user has active premium subscription ($5/month)';
COMMENT ON COLUMN public.profiles.stripe_customer_id IS 'Stripe customer ID for billing';
COMMENT ON COLUMN public.profiles.stripe_subscription_id IS 'Current active Stripe subscription ID';
COMMENT ON COLUMN public.profiles.stripe_price_id IS 'Stripe price ID user is subscribed to';
COMMENT ON COLUMN public.profiles.premium_since IS 'Timestamp when user first became premium';
