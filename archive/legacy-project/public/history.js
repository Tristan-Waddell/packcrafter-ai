/**
 * PackCrafter AI - History Page
 * Displays user's past modpack generations with download and edit capabilities
 */

let currentUser = null;
let accessToken = null;
let historyData = [];
let currentGame = 'minecraft';

// Initialize page
async function initHistory() {
  console.log('[History] Initializing history page...');

  // Initialize Supabase first
  const initialized = await initializeSupabase();
  if (!initialized) {
    console.error('[History] Failed to initialize Supabase');
    showAuthRequired();
    return;
  }

  // Get the Supabase client
  const supabaseClient = getSupabaseClient();
  if (!supabaseClient) {
    console.error('[History] Supabase client not available');
    showAuthRequired();
    return;
  }

  const session = await getSession();
  if (!session?.user) {
    console.log('[History] No active session, showing auth required');
    showAuthRequired();
    return;
  }

  currentUser = session.user;
  accessToken = session.access_token;

  console.log('[History] User authenticated, loading history');

  // Update navigation to show user dropdown
  await updateNavigation();

  await loadHistory();

  // Set up game filter buttons
  document.querySelectorAll('.sidebar-game[data-game]').forEach(btn => {
    btn.addEventListener('click', () => {
      const game = btn.dataset.game;
      if (game && game !== currentGame) {
        currentGame = game;
        document.querySelectorAll('.sidebar-game').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        loadHistory();
      }
    });
  });
}

// Update navigation with user dropdown
async function updateNavigation() {
  const navAuth = document.getElementById('nav-auth');
  if (!navAuth || !currentUser) return;

  // Check premium status
  let isPremium = false;
  try {
    const response = await fetch('/api/me', {
      headers: { 'Authorization': `Bearer ${accessToken}` }
    });
    if (response.ok) {
      const data = await response.json();
      isPremium = data.premium_enabled || false;
    }
  } catch (error) {
    console.error('[History] Error checking premium status:', error);
  }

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
  navAuth.innerHTML = `
    <div class="user-menu">
      <button class="user-menu-trigger" id="user-menu-trigger">
        <span class="user-email">${escapeHtml(currentUser.email)}</span>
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

  // Show nav after content is updated
  navAuth.classList.remove('auth-loading');
  navAuth.classList.add('auth-ready');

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
        window.location.href = '/settings.html';
      });
    }
  }

  // Logout handler
  const logoutBtn = document.getElementById('logout-btn');
  if (logoutBtn) {
    logoutBtn.addEventListener('click', async () => {
      await signOut();
      window.location.href = '/';
    });
  }
}

// Load history from API
async function loadHistory() {
  console.log(`[History] Loading history for game: ${currentGame}`);
  showLoading();

  try {
    const response = await fetch(`/api/history?game=${currentGame}&days=30`, {
      headers: {
        'Authorization': `Bearer ${accessToken}`
      }
    });

    if (!response.ok) {
      if (response.status === 402) {
        // Premium required
        showPremiumRequired();
        return;
      }
      throw new Error(`Failed to load history: ${response.status}`);
    }

    const data = await response.json();
    historyData = data.history[currentGame] || [];

    console.log(`[History] Loaded ${historyData.length} jobs`);

    if (historyData.length === 0) {
      showEmpty();
    } else {
      renderHistory();
    }
  } catch (error) {
    console.error('[History] Error loading history:', error);
    showError('Failed to load history. Please try again.');
  }
}

// Render history cards
function renderHistory() {
  const container = document.getElementById('history-list');

  // Group by month
  const grouped = groupByMonth(historyData);

  container.innerHTML = Object.entries(grouped).map(([month, jobs]) => `
    <div class="history-month-group">
      <h3 class="history-month-title">${month}</h3>
      <div class="history-cards">
        ${jobs.map(job => createHistoryCard(job)).join('')}
      </div>
    </div>
  `).join('');

  // Show list, hide other states
  document.getElementById('auth-required').classList.add('hidden');
  document.getElementById('history-loading').classList.add('hidden');
  document.getElementById('history-empty').classList.add('hidden');
  container.classList.remove('hidden');

  // Attach event listeners
  document.querySelectorAll('.download-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const filename = e.currentTarget.dataset.filename;
      if (filename) {
        handleDownload(filename);
      }
    });
  });
}

// Create card HTML for single job
function createHistoryCard(job) {
  const date = new Date(job.createdAt);
  const formattedDate = date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });

  const filename = extractFilename(job.artifactPath);
  const downloadDisabled = !filename ? 'disabled' : '';

  return `
    <div class="auth-card history-card">
      <div style="display: flex; justify-content: space-between; align-items: start; margin-bottom: 1rem;">
        <div>
          <h3 style="font-size: 1.1rem; font-weight: 700; margin-bottom: 0.5rem; color: var(--text-primary);">${escapeHtml(job.theme)}</h3>
          <div style="display: flex; gap: 0.5rem; flex-wrap: wrap;">
            <span class="badge">${escapeHtml(job.mcVersion)}</span>
            <span class="badge">${escapeHtml(job.loader)}</span>
            <span class="badge">${job.modCount} mods</span>
          </div>
        </div>
        <span style="color: var(--text-secondary); font-size: 0.875rem; white-space: nowrap;">${formattedDate}</span>
      </div>

      <div style="display: flex; gap: 0.75rem; margin-top: 1rem;">
        <button class="btn-green download-btn" data-filename="${filename}" ${downloadDisabled}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
            <polyline points="7 10 12 15 17 10"></polyline>
            <line x1="12" y1="15" x2="12" y2="3"></line>
          </svg>
          Download
        </button>
      </div>
    </div>
  `;
}

// Handle download
async function handleDownload(filename) {
  console.log(`[History] Downloading: ${filename}`);

  try {
    const response = await fetch(`/api/download/${filename}`, {
      headers: {
        'Authorization': `Bearer ${accessToken}`
      }
    });

    if (!response.ok) {
      throw new Error(`Download failed: ${response.status}`);
    }

    const blob = await response.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    window.URL.revokeObjectURL(url);
    document.body.removeChild(a);

    console.log('[History] Download successful');
  } catch (error) {
    console.error('[History] Download error:', error);
    alert('Failed to download modpack. Please try again.');
  }
}

// Handle edit request (show modal)
function handleEditRequest(jobId) {
  const job = historyData.find(j => j.id === jobId);
  if (!job) {
    console.error('[History] Job not found:', jobId);
    return;
  }

  console.log('[History] Opening edit modal for job:', jobId);

  document.getElementById('edit-original-theme').textContent = job.theme;
  document.getElementById('edit-description').value = '';
  document.getElementById('edit-modal').classList.remove('hidden');

  // Set up form submission
  const form = document.getElementById('edit-form');
  form.onsubmit = (e) => submitEdit(e, jobId);
}

// Submit edit
async function submitEdit(e, jobId) {
  e.preventDefault();

  const editDescription = document.getElementById('edit-description').value.trim();

  if (editDescription.length < 3 || editDescription.length > 500) {
    alert('Edit description must be between 3 and 500 characters');
    return;
  }

  console.log(`[History] Submitting edit for job ${jobId}`);

  try {
    const response = await fetch(`/api/history/${jobId}/edit`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${accessToken}`
      },
      body: JSON.stringify({ editDescription })
    });

    const data = await response.json();

    if (!response.ok || !data.success) {
      throw new Error(data.error || 'Edit request failed');
    }

    console.log('[History] Edit request successful, redirecting to generate page');

    // Close modal and redirect to generation page to see progress
    document.getElementById('edit-modal').classList.add('hidden');
    window.location.href = `/generate.html?jobId=${data.newJobId}`;
  } catch (error) {
    console.error('[History] Edit submission error:', error);
    alert(error.message || 'Failed to submit edit request. Please try again.');
  }
}

// Helper: Group jobs by month
function groupByMonth(jobs) {
  const groups = {};
  jobs.forEach(job => {
    const date = new Date(job.createdAt);
    const monthKey = date.toLocaleDateString('en-US', {
      month: 'long',
      year: 'numeric'
    });
    if (!groups[monthKey]) {
      groups[monthKey] = [];
    }
    groups[monthKey].push(job);
  });
  return groups;
}

// Helper: Extract filename from artifact path
function extractFilename(artifactPath) {
  if (!artifactPath) return null;
  const parts = artifactPath.split('/');
  return parts[parts.length - 1];
}

// Helper: Escape HTML to prevent XSS
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// UI State Functions
function showAuthRequired() {
  document.getElementById('auth-required').classList.remove('hidden');
  document.getElementById('history-loading').classList.add('hidden');
  document.getElementById('history-empty').classList.add('hidden');
  document.getElementById('history-list').classList.add('hidden');
}

function showLoading() {
  document.getElementById('auth-required').classList.add('hidden');
  document.getElementById('history-loading').classList.remove('hidden');
  document.getElementById('history-empty').classList.add('hidden');
  document.getElementById('history-list').classList.add('hidden');
}

function showEmpty() {
  document.getElementById('auth-required').classList.add('hidden');
  document.getElementById('history-loading').classList.add('hidden');
  document.getElementById('history-empty').classList.remove('hidden');
  document.getElementById('history-list').classList.add('hidden');
}

function showPremiumRequired() {
  const container = document.getElementById('history-list');
  container.innerHTML = `
    <div class="auth-card">
      <h2 style="font-size: 1.25rem; font-weight: 700; margin-bottom: 0.75rem;">Premium Required</h2>
      <p style="color: var(--text-secondary); margin-bottom: 1.5rem;">The History feature is available to premium subscribers.</p>
      <a href="/settings.html" class="btn-primary">Upgrade to Premium</a>
    </div>
  `;
  document.getElementById('auth-required').classList.add('hidden');
  document.getElementById('history-loading').classList.add('hidden');
  document.getElementById('history-empty').classList.add('hidden');
  container.classList.remove('hidden');
}

function showError(message) {
  const container = document.getElementById('history-list');
  container.innerHTML = `
    <div class="auth-card">
      <h2 style="font-size: 1.25rem; font-weight: 700; margin-bottom: 0.75rem; color: #ef4444;">Error</h2>
      <p style="color: var(--text-secondary);">${escapeHtml(message)}</p>
    </div>
  `;
  document.getElementById('auth-required').classList.add('hidden');
  document.getElementById('history-loading').classList.add('hidden');
  document.getElementById('history-empty').classList.add('hidden');
  container.classList.remove('hidden');
}

// Cancel edit button handler
document.addEventListener('DOMContentLoaded', () => {
  const cancelBtn = document.getElementById('cancel-edit-btn');
  if (cancelBtn) {
    cancelBtn.addEventListener('click', () => {
      document.getElementById('edit-modal').classList.add('hidden');
    });
  }

  // Close modal on background click
  const modal = document.getElementById('edit-modal');
  if (modal) {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) {
        modal.classList.add('hidden');
      }
    });
  }

  // Initialize on page load
  initHistory();
});
