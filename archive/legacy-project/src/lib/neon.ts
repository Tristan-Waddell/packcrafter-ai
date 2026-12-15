import { neon } from '@neondatabase/serverless';
import { env } from '../env';

// Neon's HTTP driver is a good fit for the waitlist's single-statement writes:
// it avoids holding database connections open in the web process.
export const waitlistDb = neon(env.DATABASE_URL);
