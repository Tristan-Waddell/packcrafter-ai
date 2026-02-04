import { z } from 'zod';

/**
 * Environment variable schema with Zod validation
 *
 * This module centralizes all environment variable parsing and validation.
 * It fails fast on startup if required variables are missing in production,
 * but allows local dev defaults where appropriate.
 */

const envSchema = z.object({
  // Server configuration
  NODE_ENV: z.enum(['development', 'production', 'test']).default('production'),
  PORT: z.string().default('3000'),

  // Required API keys
  ANTHROPIC_API_KEY: z.string().min(1, 'ANTHROPIC_API_KEY is required'),

  // Supabase configuration (all required)
  SUPABASE_URL: z.string().url('SUPABASE_URL must be a valid URL'),
  SUPABASE_ANON_KEY: z.string().min(1, 'SUPABASE_ANON_KEY is required'),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1, 'SUPABASE_SERVICE_ROLE_KEY is required'),

  // Optional Modrinth API key (recommended for higher rate limits)
  MODRINTH_API_KEY: z.string().optional(),

  // CORS configuration - required in production
  ALLOWED_ORIGIN: z.string().optional(),
});

// Parse and validate environment variables
function parseEnv() {
  const result = envSchema.safeParse(process.env);

  if (!result.success) {
    console.error('❌ Environment variable validation failed:');
    console.error(result.error.format());

    // In production, fail fast
    if (process.env.NODE_ENV === 'production') {
      console.error('\n💡 Set all required environment variables before starting the server.');
      console.error('   See .env.example for a complete list.');
      process.exit(1);
    }

    throw new Error('Invalid environment variables');
  }

  // Additional production checks
  const env = result.data;
  if (env.NODE_ENV === 'production' && !env.ALLOWED_ORIGIN) {
    console.error('❌ ALLOWED_ORIGIN must be set in production for CORS security');
    process.exit(1);
  }

  return env;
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
  console.log(`   SUPABASE_URL: ${env.SUPABASE_URL}`);
  console.log(`   MODRINTH_API_KEY: ${env.MODRINTH_API_KEY ? '✓ Set' : '✗ Not set (optional)'}`);
}
