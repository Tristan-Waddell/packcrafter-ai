/**
 * PackCrafter AI - Frontend Application
 * Handles authentication state for landing page
 */

// ============================================================================
// Supabase Client Initialization
// ============================================================================

// Supabase client - initialized after fetching config from server
let supabaseClient = null;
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
 * Fetch public config from server and initialize Supabase
 */
async function initializeSupabase() {
  try {
    const cachedConfig = getCachedConfig();
    const config = cachedConfig || await fetchConfigWithRetry();
    if (!cachedConfig) {
      setCachedConfig(config);
    }

    if (!config.supabaseUrl || !config.supabaseAnonKey) {
      console.warn('Supabase config incomplete');
      return false;
    }

    supabaseClient = window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey, {
      auth: {
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true,
        storage: window.localStorage
      }
    });
    console.log('[Supabase] Client initialized for URL:', config.supabaseUrl);
    return true;
  } catch (error) {
    console.error('Failed to initialize Supabase:', error);
    return false;
  }
}

// ============================================================================
// State Management
// ============================================================================

let currentUser = null;
let accessToken = null;

// ============================================================================
// DOM Elements
// ============================================================================

const elements = {
  // Navigation
  navAuth: document.getElementById('nav-auth'),

  // CTA Button
  generateCtaBtn: document.getElementById('generate-cta-btn'),

  // Background
  bgGrid: document.querySelector('.bg-grid'),
};

// ============================================================================
// Initialization
// ============================================================================

document.addEventListener('DOMContentLoaded', async () => {
  console.log('PackCrafter AI Interface Loaded');

  // Setup background effect
  setupBackgroundEffect();

  // Setup CTA button - redirect based on auth state
  if (elements.generateCtaBtn) {
    elements.generateCtaBtn.addEventListener('click', () => {
      if (currentUser) {
        window.location.href = '/generate.html';
      } else {
        window.location.href = '/login.html';
      }
    });
  }

  // Debug: Check localStorage for Supabase data
  const supabaseKeys = Object.keys(localStorage).filter(k => k.includes('supabase') || k.includes('sb-'));
  console.log('[Debug] Supabase localStorage keys:', supabaseKeys);
  if (supabaseKeys.length > 0) {
    supabaseKeys.forEach(key => {
      const value = localStorage.getItem(key);
      console.log(`[Debug] ${key}:`, value ? value.substring(0, 100) + '...' : 'empty');
    });
  }

  // Fetch config from server and initialize Supabase
  const initialized = await initializeSupabase();

  if (!initialized) {
    console.warn('Supabase not configured on server');
    // Show login/signup buttons when Supabase not configured
    if (elements.navAuth) {
      elements.navAuth.innerHTML = `
        <a href="/login.html" class="btn-login">Login</a>
        <a href="/signup.html" class="btn-signup">Sign Up</a>
      `;
      elements.navAuth.classList.remove('auth-loading');
      elements.navAuth.classList.add('auth-ready');
    }
    showConfigWarning();
    return;
  }

  // Initialize auth
  await initializeAuth();
});

// ============================================================================
// Authentication
// ============================================================================

/**
 * Check if user has premium subscription
 */
async function checkPremiumStatus(token) {
  if (!token) return false;
  try {
    const response = await fetch('/api/me', {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    if (!response.ok) return false;
    const data = await response.json();
    return data.premium_enabled || false;
  } catch (error) {
    console.error('[Auth] Error checking premium status:', error);
    return false;
  }
}

async function initializeAuth() {
  console.log('[Auth] Initializing auth...');

  try {
    // Get current session
    console.log('[Auth] Checking for existing session...');
    const { data: { session }, error } = await supabaseClient.auth.getSession();

    if (error) {
      console.error('[Auth] Error getting session:', error);
      updateUIForAuthState(false);
      return;
    }

    console.log('[Auth] Session check result:', session ? `Found session for ${session.user.email}` : 'No session');

    if (session?.user) {
      currentUser = session.user;
      accessToken = session.access_token;
      console.log('[Auth] User logged in:', currentUser.email);

      // Check premium status
      const isPremium = await checkPremiumStatus(accessToken);
      updateUIForAuthState(true, isPremium);
    } else {
      console.log('[Auth] No active session, showing login/signup');
      updateUIForAuthState(false);
    }

    // Listen for auth state changes
    supabaseClient.auth.onAuthStateChange(async (event, session) => {
      console.log('[Auth] Auth state changed:', event, session?.user?.email || 'no user');

      if (session?.user) {
        currentUser = session.user;
        accessToken = session.access_token;

        // Check premium status
        const isPremium = await checkPremiumStatus(accessToken);
        updateUIForAuthState(true, isPremium);
      } else {
        currentUser = null;
        accessToken = null;
        updateUIForAuthState(false);
      }
    });
  } catch (error) {
    console.error('[Auth] Auth initialization error:', error);
    updateUIForAuthState(false);
  }
}

function updateUIForAuthState(isLoggedIn, isPremium = false) {
  console.log('[Auth] Updating UI for auth state:', isLoggedIn ? 'logged in' : 'logged out', isPremium ? '(premium)' : '(free)');

  if (!elements.navAuth) {
    console.error('[Auth] navAuth element not found!');
    return;
  }

  if (isLoggedIn && currentUser) {
    console.log('[Auth] Showing user email in nav:', currentUser.email);

    // Render subscription menu item based on premium status
    const subscriptionMenuItem = isPremium
      ? `<div class="user-menu-item" style="cursor: default; opacity: 0.7;">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#22c55e" stroke-width="2">
            <path d="M12 2L2 7l10 5 10-5-10-5z"></path>
            <path d="M2 17l10 5 10-5M2 12l10 5 10-5"></path>
          </svg>
          <span style="color: #22c55e;">● Premium Account</span>
        </div>`
      : `<button class="user-menu-item" id="subscription-menu-btn">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M12 2L2 7l10 5 10-5-10-5z"></path>
            <path d="M2 17l10 5 10-5M2 12l10 5 10-5"></path>
          </svg>
          Subscription
        </button>`;

    // Show user dropdown menu in nav
    elements.navAuth.innerHTML = `
      <div class="user-menu">
        <button class="user-menu-trigger" id="user-menu-trigger">
          <span class="user-email">${currentUser.email}</span>
          <svg class="user-menu-arrow" width="12" height="12" viewBox="0 0 12 12" fill="currentColor">
            <path d="M2.5 4.5L6 8L9.5 4.5" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </button>
        <div class="user-menu-dropdown" id="user-menu-dropdown">
          <a href="/generate.html" class="user-menu-item">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M12 5v14M5 12h14"></path>
            </svg>
            Generate Modpack
          </a>
          <a href="/history.html" class="user-menu-item">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="12" cy="12" r="10"></circle>
              <polyline points="12 6 12 12 16 14"></polyline>
            </svg>
            History
          </a>
          <div class="user-menu-divider"></div>
          ${subscriptionMenuItem}
          <a href="/settings.html" class="user-menu-item">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="12" cy="12" r="3"></circle>
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c0 .67.39 1.27 1 1.51H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
            </svg>
            Settings
          </a>
          <div class="user-menu-divider"></div>
          <button class="user-menu-item" id="logout-btn">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path>
              <polyline points="16 17 21 12 16 7"></polyline>
              <line x1="21" y1="12" x2="9" y2="12"></line>
            </svg>
            Log Out
          </button>
        </div>
      </div>
    `;

    // Setup dropdown toggle
    const menuTrigger = document.getElementById('user-menu-trigger');
    const menuDropdown = document.getElementById('user-menu-dropdown');

    menuTrigger.addEventListener('click', (e) => {
      e.stopPropagation();
      menuDropdown.classList.toggle('open');
      menuTrigger.classList.toggle('open');
    });

    // Close dropdown when clicking outside
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.user-menu')) {
        menuDropdown.classList.remove('open');
        menuTrigger.classList.remove('open');
      }
    });

    // Subscription handler (only if not premium)
    if (!isPremium) {
      const subscriptionBtn = document.getElementById('subscription-menu-btn');
      if (subscriptionBtn) {
        subscriptionBtn.addEventListener('click', () => {
          // Close dropdown
          menuDropdown.classList.remove('open');
          menuTrigger.classList.remove('open');

          // Redirect to generate page for subscription
          window.location.href = '/generate.html';
        });
      }
    }

    // Add logout listener
    document.getElementById('logout-btn').addEventListener('click', handleLogout);

    // Update CTA button text
    if (elements.generateCtaBtn) {
      elements.generateCtaBtn.textContent = 'Generate Pack';
    }
  } else {
    // Show login and sign up links in nav
    elements.navAuth.innerHTML = `
      <a href="/login.html" class="btn-login">Login</a>
      <a href="/signup.html" class="btn-signup">Sign Up</a>
    `;

    // Update CTA button text
    if (elements.generateCtaBtn) {
      elements.generateCtaBtn.textContent = 'Get Started';
    }
  }

  // Show nav after content is updated (prevents flash of wrong content)
  elements.navAuth.classList.remove('auth-loading');
  elements.navAuth.classList.add('auth-ready');
}

async function handleLogout() {
  try {
    await supabaseClient.auth.signOut();
    console.log('Logged out');
    // Auth state change listener will handle UI update
  } catch (error) {
    console.error('Logout error:', error);
  }
}

// ============================================================================
// UI Effects
// ============================================================================

function setupBackgroundEffect() {
  const grid = elements.bgGrid;
  if (!grid) return;

  // Show grid once JS is loaded
  grid.classList.add('active');

  document.addEventListener('mousemove', (e) => {
    const x = e.clientX;
    const y = e.clientY;

    // Create a circle of invisibility around the mouse
    const gradient = `radial-gradient(circle at ${x}px ${y}px, transparent 0%, black 300px)`;

    grid.style.webkitMaskImage = gradient;
    grid.style.maskImage = gradient;
  });
}

function showConfigWarning() {
  // Show a warning that Supabase is not configured
  const warning = document.createElement('div');
  warning.className = 'config-warning';
  warning.innerHTML = `
    <p><strong>Supabase not configured.</strong></p>
    <p>Set <code>SUPABASE_URL</code> and <code>SUPABASE_ANON_KEY</code> in your server's <code>.env</code> file.</p>
  `;
  document.body.appendChild(warning);
}

// ============================================================================
// Debug Utilities (available in browser console)
// ============================================================================

window.packCrafterDebug = {
  // Check current auth state
  checkAuth: async function() {
    if (!supabaseClient) {
      console.log('[Debug] Supabase not initialized');
      return;
    }
    const { data: { session }, error } = await supabaseClient.auth.getSession();
    if (error) {
      console.log('[Debug] Error:', error);
    } else if (session) {
      console.log('[Debug] Logged in as:', session.user.email);
      console.log('[Debug] Session expires:', new Date(session.expires_at * 1000));
    } else {
      console.log('[Debug] No active session');
    }
  },

  // Force sign out
  signOut: async function() {
    if (!supabaseClient) {
      console.log('[Debug] Supabase not initialized');
      return;
    }
    await supabaseClient.auth.signOut();
    console.log('[Debug] Signed out');
    location.reload();
  },

  // Clear all Supabase data from localStorage
  clearStorage: function() {
    const keys = Object.keys(localStorage).filter(k => k.includes('supabase') || k.includes('sb-'));
    keys.forEach(k => localStorage.removeItem(k));
    console.log('[Debug] Cleared', keys.length, 'Supabase keys from localStorage');
    location.reload();
  },

  // Show current state
  state: function() {
    console.log('[Debug] Current user:', currentUser?.email || 'none');
    console.log('[Debug] Access token:', accessToken ? 'present' : 'none');
    console.log('[Debug] Supabase client:', supabaseClient ? 'initialized' : 'not initialized');
  }
};
