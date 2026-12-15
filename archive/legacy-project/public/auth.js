/**
 * PackCrafter AI - Shared Authentication Functions
 * Used by login.html and signup.html
 */

// Supabase client - will be exposed globally after initialization
let _supabaseClient = null;
const CONFIG_CACHE_KEY = 'packcrafter:supabase_config';
const CONFIG_CACHE_TTL_MS = 10 * 60 * 1000;

function getCachedConfig() {
  try {
    const raw = localStorage.getItem(CONFIG_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.value || !parsed.timestamp) return null;
    if (Date.now() - parsed.timestamp > CONFIG_CACHE_TTL_MS) return null;
    return parsed.value;
  } catch {
    return null;
  }
}

function setCachedConfig(config) {
  try {
    localStorage.setItem(CONFIG_CACHE_KEY, JSON.stringify({
      value: config,
      timestamp: Date.now()
    }));
  } catch {
    // Ignore cache write failures
  }
}

async function fetchConfigWithRetry(attempts = 2) {
  let lastError = null;
  for (let i = 0; i < attempts; i += 1) {
    try {
      const response = await fetch('/api/config');
      if (!response.ok) {
        lastError = new Error(`Config fetch failed: ${response.status}`);
      } else {
        return await response.json();
      }
    } catch (error) {
      lastError = error;
    }

    if (i < attempts - 1) {
      await new Promise(resolve => setTimeout(resolve, 300));
    }
  }
  throw lastError || new Error('Config fetch failed');
}

/**
 * Fetch config from server and initialize Supabase client
 * @returns {Promise<boolean>} True if initialization succeeded
 */
async function initializeSupabase() {
  try {
    console.log('[Auth] Fetching config from server...');
    const cachedConfig = getCachedConfig();
    const config = cachedConfig || await fetchConfigWithRetry();
    if (!cachedConfig) {
      setCachedConfig(config);
    }
    console.log('[Auth] Config received:', { url: config.supabaseUrl ? 'SET' : 'MISSING', key: config.supabaseAnonKey ? 'SET' : 'MISSING' });

    if (!config.supabaseUrl || !config.supabaseAnonKey) {
      console.error('[Auth] Supabase config incomplete - check server .env file');
      return false;
    }

    // Check if Supabase SDK is loaded
    if (!window.supabase || !window.supabase.createClient) {
      console.error('[Auth] Supabase SDK not loaded');
      return false;
    }

    _supabaseClient = window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey, {
      auth: {
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true,
        storage: window.localStorage
      }
    });

    // Expose globally for inline scripts
    window.supabaseClient = _supabaseClient;

    console.log('[Auth] Supabase client initialized successfully');
    return true;
  } catch (error) {
    console.error('[Auth] Failed to initialize Supabase:', error);
    return false;
  }
}

/**
 * Get the Supabase client instance
 * @returns {object|null} The Supabase client or null
 */
function getSupabaseClient() {
  return _supabaseClient;
}

/**
 * Get current session
 * @returns {Promise<object|null>} The session or null
 */
async function getSession() {
  if (!_supabaseClient) {
    console.warn('[Auth] getSession called but client not initialized');
    return null;
  }

  try {
    const { data: { session }, error } = await _supabaseClient.auth.getSession();
    if (error) {
      console.error('[Auth] Error getting session:', error);
      return null;
    }
    return session;
  } catch (error) {
    console.error('[Auth] Session check error:', error);
    return null;
  }
}

/**
 * Sign in with email and password
 * @param {string} email
 * @param {string} password
 * @returns {Promise<{data: object, error: object}>}
 */
async function signIn(email, password) {
  if (!_supabaseClient) {
    console.error('[Auth] signIn called but client not initialized');
    return { data: null, error: { message: 'Authentication service not available' } };
  }

  try {
    console.log('[Auth] Attempting sign in for:', email);
    const { data, error } = await _supabaseClient.auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      console.error('[Auth] Sign in error:', error.message);
    } else {
      console.log('[Auth] Sign in successful');
    }

    return { data, error };
  } catch (error) {
    console.error('[Auth] Sign in exception:', error);
    return { data: null, error: { message: 'An unexpected error occurred' } };
  }
}

/**
 * Sign up with email and password
 * @param {string} email
 * @param {string} password
 * @returns {Promise<{data: object, error: object}>}
 */
async function signUp(email, password) {
  if (!_supabaseClient) {
    console.error('[Auth] signUp called but client not initialized');
    return { data: null, error: { message: 'Authentication service not available' } };
  }

  try {
    console.log('[Auth] Attempting sign up for:', email);
    const { data, error } = await _supabaseClient.auth.signUp({
      email,
      password,
    });

    if (error) {
      console.error('[Auth] Sign up error:', error.message);
    } else {
      console.log('[Auth] Sign up response:', data.user ? 'User created' : 'No user', data.session ? 'Session created' : 'No session (email confirmation required)');
    }

    return { data, error };
  } catch (error) {
    console.error('[Auth] Sign up exception:', error);
    return { data: null, error: { message: 'An unexpected error occurred' } };
  }
}

/**
 * Sign out the current user
 */
async function signOut() {
  if (!_supabaseClient) return;

  try {
    console.log('[Auth] Signing out...');
    await _supabaseClient.auth.signOut();
    console.log('[Auth] Sign out successful');
  } catch (error) {
    console.error('[Auth] Sign out error:', error);
  }
}

/**
 * Set up auth state change listener
 * @param {function} callback - Called with (event, session) on auth state changes
 * @returns {object} Subscription object with unsubscribe method
 */
function onAuthStateChange(callback) {
  if (!_supabaseClient) {
    console.error('[Auth] onAuthStateChange called but client not initialized');
    return { data: { subscription: { unsubscribe: () => {} } } };
  }

  return _supabaseClient.auth.onAuthStateChange(callback);
}
