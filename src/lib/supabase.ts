import { createClient, SupabaseClient, User } from '@supabase/supabase-js';

/**
 * Database types for Supabase tables
 * This matches the schema expected by @supabase/supabase-js v2
 */
export type Database = {
  public: {
    Tables: {
      jobs: {
        Row: {
          id: string;
          user_id: string;
          created_at: string;
          input_theme: string;
          input_version: string;
          input_loader: 'fabric' | 'forge';
          status: 'pending' | 'processing' | 'completed' | 'failed';
          artifact_path: string | null;
          report_json: Record<string, unknown> | null;
        };
        Insert: {
          id?: string;
          user_id: string;
          created_at?: string;
          input_theme: string;
          input_version: string;
          input_loader: 'fabric' | 'forge';
          status?: 'pending' | 'processing' | 'completed' | 'failed';
          artifact_path?: string | null;
          report_json?: Record<string, unknown> | null;
        };
        Update: {
          id?: string;
          user_id?: string;
          created_at?: string;
          input_theme?: string;
          input_version?: string;
          input_loader?: 'fabric' | 'forge';
          status?: 'pending' | 'processing' | 'completed' | 'failed';
          artifact_path?: string | null;
          report_json?: Record<string, unknown> | null;
        };
        Relationships: [];
      };
      profiles: {
        Row: {
          id: string;
          email: string | null;
          premium_enabled: boolean;
          stripe_customer_id: string | null;
          stripe_subscription_id: string | null;
          stripe_price_id: string | null;
          premium_since: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          email?: string | null;
          premium_enabled?: boolean;
          stripe_customer_id?: string | null;
          stripe_subscription_id?: string | null;
          stripe_price_id?: string | null;
          premium_since?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          email?: string | null;
          premium_enabled?: boolean;
          stripe_customer_id?: string | null;
          stripe_subscription_id?: string | null;
          stripe_price_id?: string | null;
          premium_since?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      [_ in never]: never;
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

export type Job = Database['public']['Tables']['jobs']['Row'];
export type JobInsert = Database['public']['Tables']['jobs']['Insert'];
export type JobUpdate = Database['public']['Tables']['jobs']['Update'];

export type Profile = Database['public']['Tables']['profiles']['Row'];
export type ProfileInsert = Database['public']['Tables']['profiles']['Insert'];
export type ProfileUpdate = Database['public']['Tables']['profiles']['Update'];

/**
 * Validate that required Supabase environment variables are set
 */
function validateSupabaseEnv(): { url: string; anonKey: string; serviceKey: string } {
  const url = process.env.SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url) {
    throw new Error('[Supabase] SUPABASE_URL environment variable is not set');
  }
  if (!anonKey) {
    throw new Error('[Supabase] SUPABASE_ANON_KEY environment variable is not set');
  }
  if (!serviceKey) {
    throw new Error('[Supabase] SUPABASE_SERVICE_ROLE_KEY environment variable is not set');
  }

  return { url, anonKey, serviceKey };
}

// Singleton clients
let anonClient: SupabaseClient<Database> | null = null;
let adminClient: SupabaseClient<Database> | null = null;

/**
 * Get the anon client for token validation
 * Uses SUPABASE_ANON_KEY - safe for operations that respect RLS
 */
export function getAnonClient(): SupabaseClient<Database> {
  if (!anonClient) {
    const { url, anonKey } = validateSupabaseEnv();
    anonClient = createClient<Database>(url, anonKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
    console.log('[Supabase] Anon client initialized');
  }
  return anonClient;
}

/**
 * Get the admin client for server-side operations
 * Uses SUPABASE_SERVICE_ROLE_KEY - bypasses RLS, use only server-side
 * NEVER expose this to the client
 */
export function getAdminClient(): SupabaseClient<Database> {
  if (!adminClient) {
    const { url, serviceKey } = validateSupabaseEnv();
    adminClient = createClient<Database>(url, serviceKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
    console.log('[Supabase] Admin client initialized');
  }
  return adminClient;
}

/**
 * Verify a JWT token and return the user if valid
 * @param token - The JWT access token from Authorization header
 * @returns The user object if valid, null otherwise
 */
export async function verifyToken(token: string): Promise<User | null> {
  const supabase = getAnonClient();

  try {
    const { data: { user }, error } = await supabase.auth.getUser(token);

    if (error) {
      console.warn('[Supabase] Token verification failed:', error.message);
      return null;
    }

    return user;
  } catch (error) {
    console.error('[Supabase] Token verification error:', error);
    return null;
  }
}

/**
 * Check if a user has premium access
 * @param userId - The user's ID
 * @returns True if user has premium access, false otherwise
 */
export async function checkPremiumStatus(userId: string): Promise<boolean> {
  const supabase = getAdminClient();

  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('premium_enabled')
      .eq('id', userId)
      .single();

    if (error) {
      console.error('[Supabase] Error checking premium status:', error.message);
      return false;
    }

    return data?.premium_enabled || false;
  } catch (error) {
    console.error('[Supabase] Premium status check error:', error);
    return false;
  }
}

/**
 * Get user profile with billing information
 * @param userId - The user's ID
 * @returns Profile or null
 */
export async function getUserProfile(userId: string): Promise<Profile | null> {
  const supabase = getAdminClient();

  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .single();

    if (error) {
      console.error('[Supabase] Error fetching profile:', error.message);
      return null;
    }

    return data;
  } catch (error) {
    console.error('[Supabase] Profile fetch error:', error);
    return null;
  }
}

export { User };
