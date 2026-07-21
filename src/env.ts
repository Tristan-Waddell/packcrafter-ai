import { z } from 'zod';

/**
 * Environment variable schema with Zod validation
 *
 * This module centralizes all environment variable parsing and validation.
 * The launch-gated runtime needs only Neon. Legacy product credentials remain
 * optional so archived generation modules still compile without being mounted.
 */

const envSchema = z.object({
  // Server configuration
  NODE_ENV: z.enum(['development', 'production', 'test']).default('production'),
  PORT: z.string().default('3000'),
  APP_BASE_URL: z.string().default(''),

  // Neon Postgres (waitlist persistence)
  DATABASE_URL: z.string().url('DATABASE_URL must be a valid Neon Postgres URL'),

  // Legacy product services (disabled while the site is launch-gated)
  ANTHROPIC_API_KEY: z.string().default(''),

  SUPABASE_URL: z.string().default(''),
  SUPABASE_ANON_KEY: z.string().default(''),
  SUPABASE_SERVICE_ROLE_KEY: z.string().default(''),

  STRIPE_SECRET_KEY: z.string().default(''),
  STRIPE_WEBHOOK_SECRET: z.string().default(''),
  STRIPE_PRICE_ID: z.string().default(''),

  // Optional Modrinth API key (recommended for higher rate limits)
  MODRINTH_API_KEY: z.string().optional(),
  // Optional CurseForge API key (required for CurseForge catalog source)
  CURSEFORGE_API_KEY: z.string().optional(),

  ALLOWED_ORIGIN: z.string().default(''),
});

// Parse and validate environment variables
function parseEnv() {
  const result = envSchema.safeParse(process.env);

  if (!result.success) {
    console.error('❌ Environment variable validation failed:');
    console.error(result.error.format());

    throw new Error('Invalid environment variables');
  }

  return result.data;
}

// Export validated environment variables
export const env = parseEnv();

// Export typed environment interface
export type Env = z.infer<typeof envSchema>;

// Log successful validation (without secrets)
if (env.NODE_ENV !== 'test') {
  console.log('✅ Environment variables validated successfully');
  console.log(`   NODE_ENV: ${env.NODE_ENV}`);
  console.log(`   PORT: ${env.PORT}`);
  console.log('   DATABASE_URL: ✓ Set');
}
