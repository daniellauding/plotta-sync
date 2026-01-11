/**
 * Renderer - Simple vanilla TypeScript UI
 * Keeps dependencies minimal for MVP
 */

// State
let currentRoute = '/';
let isAuthenticated = false;
let config: any = null;
let syncStatus: any = null;

// DOM helpers
function $(selector: string): HTMLElement | null {
  return document.querySelector(selector);
}

function html(template: string): void {
  const content = $('#content');
  if (content) {
    content.innerHTML = template;
  }
}

// Initialize
async function init() {
  // Check hash for route
  currentRoute = window.location.hash.replace('#', '') || '/';

  // Check auth status
  const session = await window.electronAPI.getSession();
  isAuthenticated = session.isAuthenticated;

  // Get config
  config = await window.electronAPI.getConfig();

  // Listen for navigation events from main process
  window.electronAPI.onNavigate((route) => {
    currentRoute = route;
    render();
  });

  render();
}

// Render based on route
function render() {
  if (!isAuthenticated) {
    renderAuth();
    return;
  }

  switch (currentRoute) {
    case '/conflicts':
      renderConflicts();
      break;
    case '/preferences':
      renderPreferences();
      break;
    default:
      renderPreferences(); // Default to preferences when authenticated
  }
}

// Auth page
function renderAuth() {
  html(`
    <div class="card">
      <label for="email">Email Address</label>
      <input type="email" id="email" placeholder="you@example.com" />
      <button id="signInBtn">Send Magic Link</button>
      <p id="authStatus" class="status" style="margin-top: 12px;"></p>
    </div>
    <div class="card">
      <p class="status">
        Check your email for a magic link to sign in.
        <br><br>
        Your notes will sync to ~/Documents/Plotta
      </p>
    </div>
    <div class="card" style="border-top: 2px dashed #ddd; margin-top: 20px;">
      <p style="font-size: 12px; color: #666; margin-bottom: 8px;">
        <strong>Dev Mode:</strong> Paste callback URL from email link
      </p>
      <input type="text" id="callbackUrl" placeholder="plotta-sync://auth/callback#access_token=..." style="font-size: 11px;" />
      <button id="devLoginBtn" style="background: #6c757d; margin-top: 8px;">Dev Login</button>
    </div>
  `);

  // Bind events
  const signInBtn = $('#signInBtn') as HTMLButtonElement;
  const emailInput = $('#email') as HTMLInputElement;
  const statusEl = $('#authStatus') as HTMLElement;

  signInBtn?.addEventListener('click', async () => {
    const email = emailInput?.value?.trim();
    if (!email) {
      statusEl.textContent = 'Please enter your email';
      statusEl.className = 'status error';
      return;
    }

    signInBtn.disabled = true;
    signInBtn.textContent = 'Sending...';

    const result = await window.electronAPI.signIn(email);

    if (result.error) {
      statusEl.textContent = result.error;
      statusEl.className = 'status error';
      signInBtn.disabled = false;
      signInBtn.textContent = 'Send Magic Link';
    } else {
      statusEl.textContent = 'Check your email for the magic link!';
      statusEl.className = 'status success';
      signInBtn.textContent = 'Email Sent';
    }
  });

  emailInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      signInBtn?.click();
    }
  });

  // Dev login handler
  const devLoginBtn = $('#devLoginBtn') as HTMLButtonElement;
  const callbackInput = $('#callbackUrl') as HTMLInputElement;

  devLoginBtn?.addEventListener('click', async () => {
    const url = callbackInput?.value?.trim();
    if (!url) {
      statusEl.textContent = 'Please paste the callback URL';
      statusEl.className = 'status error';
      return;
    }

    // Parse tokens from URL
    // Format: plotta-sync://auth/callback#access_token=...&refresh_token=...
    try {
      const hashParams = new URLSearchParams(url.split('#')[1] || '');
      const accessToken = hashParams.get('access_token');
      const refreshToken = hashParams.get('refresh_token');

      if (!accessToken || !refreshToken) {
        statusEl.textContent = 'Invalid URL - missing tokens';
        statusEl.className = 'status error';
        return;
      }

      devLoginBtn.disabled = true;
      devLoginBtn.textContent = 'Signing in...';

      const result = await window.electronAPI.handleAuthCallback(accessToken, refreshToken);

      if (result.success) {
        statusEl.textContent = 'Signed in! Reloading...';
        statusEl.className = 'status success';
        // Reload to show preferences
        setTimeout(() => {
          isAuthenticated = true;
          render();
        }, 500);
      } else {
        statusEl.textContent = result.error || 'Login failed';
        statusEl.className = 'status error';
        devLoginBtn.disabled = false;
        devLoginBtn.textContent = 'Dev Login';
      }
    } catch (error: any) {
      statusEl.textContent = error.message || 'Parse error';
      statusEl.className = 'status error';
    }
  });
}

// Preferences page
function renderPreferences() {
  html(`
    <div class="card">
      <label>Sync Folder</label>
      <div class="folder-row">
        <input type="text" id="syncFolder" value="${config?.syncFolderPath || ''}" readonly />
        <button id="changeFolderBtn">Change</button>
      </div>
      <button id="openFolderBtn" style="background: #6c757d;">Open Folder</button>
    </div>

    <div class="card">
      <div class="toggle-row">
        <label style="margin: 0;">Start on Login</label>
        <input type="checkbox" id="autoStart" ${config?.autoStart ? 'checked' : ''} />
      </div>
    </div>

    <div class="card">
      <button id="syncNowBtn">Sync Now</button>
      <p id="syncStatus" class="status" style="margin-top: 12px;">
        ${getSyncStatusText()}
      </p>
    </div>
  `);

  // Bind events
  $('#changeFolderBtn')?.addEventListener('click', async () => {
    const result = await window.electronAPI.setSyncFolder();
    if (result.path) {
      (document.getElementById('syncFolder') as HTMLInputElement).value = result.path;
      config.syncFolderPath = result.path;
    }
  });

  $('#openFolderBtn')?.addEventListener('click', () => {
    window.electronAPI.openPath(config.syncFolderPath);
  });

  $('#autoStart')?.addEventListener('change', async (e) => {
    const checked = (e.target as HTMLInputElement).checked;
    await window.electronAPI.setAutoStart(checked);
    config.autoStart = checked;
  });

  $('#syncNowBtn')?.addEventListener('click', async () => {
    const btn = $('#syncNowBtn') as HTMLButtonElement;
    const status = $('#syncStatus') as HTMLElement;

    btn.disabled = true;
    btn.textContent = 'Syncing...';
    status.textContent = 'Syncing...';

    await window.electronAPI.forceSync();

    // Refresh status
    syncStatus = await window.electronAPI.getSyncStatus();

    btn.disabled = false;
    btn.textContent = 'Sync Now';
    status.textContent = getSyncStatusText();
    status.className = 'status success';
  });

  // Load current sync status
  loadSyncStatus();
}

// Conflicts page
async function renderConflicts() {
  syncStatus = await window.electronAPI.getSyncStatus();
  const conflicts = syncStatus?.conflicts || [];

  if (conflicts.length === 0) {
    html(`
      <div class="card">
        <p class="status success">No conflicts! All files are synced.</p>
      </div>
      <div class="card">
        <button id="backBtn">Back to Preferences</button>
      </div>
    `);

    $('#backBtn')?.addEventListener('click', () => {
      currentRoute = '/preferences';
      render();
    });
    return;
  }

  let conflictsHtml = `<h2 style="margin-bottom: 16px;">Resolve Conflicts (${conflicts.length})</h2>`;

  for (const conflict of conflicts) {
    conflictsHtml += `
      <div class="card conflict-card">
        <h3 style="margin-bottom: 8px;">${conflict.localSticky?.title || 'Untitled'}</h3>
        <p style="font-size: 12px; color: #666; margin-bottom: 8px;">
          ${conflict.filePath}
        </p>
        <p style="font-size: 12px; margin-bottom: 4px;">
          <strong>Local:</strong> ${new Date(conflict.localSticky?.updated_at).toLocaleString()}
        </p>
        <p style="font-size: 12px;">
          <strong>Remote:</strong> ${new Date(conflict.remoteSticky?.updated_at).toLocaleString()}
        </p>
        <div class="conflict-actions">
          <button data-id="${conflict.id}" data-action="local">Keep Local</button>
          <button data-id="${conflict.id}" data-action="remote">Keep Remote</button>
        </div>
      </div>
    `;
  }

  html(conflictsHtml);

  // Bind conflict resolution buttons
  document.querySelectorAll('.conflict-actions button').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      const target = e.target as HTMLButtonElement;
      const id = target.dataset.id;
      const action = target.dataset.action as 'local' | 'remote';

      if (id && action) {
        target.disabled = true;
        target.textContent = 'Resolving...';

        await window.electronAPI.resolveConflict(id, action);

        // Re-render
        renderConflicts();
      }
    });
  });
}

// Helper to get sync status text
function getSyncStatusText(): string {
  if (!syncStatus) return 'Loading...';

  const status = syncStatus.status;
  const conflicts = syncStatus.conflicts?.length || 0;

  if (conflicts > 0) {
    return `${conflicts} conflict${conflicts > 1 ? 's' : ''} need resolution`;
  }

  switch (status) {
    case 'syncing':
      return 'Syncing...';
    case 'synced':
      return 'All synced';
    case 'error':
      return 'Sync error';
    case 'offline':
      return 'Offline';
    default:
      return 'Ready';
  }
}

// Load sync status
async function loadSyncStatus() {
  syncStatus = await window.electronAPI.getSyncStatus();
  const statusEl = $('#syncStatus');
  if (statusEl) {
    statusEl.textContent = getSyncStatusText();
  }
}

// Start the app
init();
