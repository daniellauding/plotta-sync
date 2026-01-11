/**
 * Plotta Sync - Main Entry Point
 *
 * A Dropbox-like folder sync for Plotta sticky notes
 */

import { app, BrowserWindow, ipcMain, dialog, shell } from 'electron';
import path from 'path';
import { TrayManager } from './tray';
import { SyncEngine } from '../sync/syncEngine';
import {
  getSupabaseClient,
  restoreSession,
  saveSession,
  signInWithMagicLink,
  signOut,
  setSupabaseCredentials,
} from '../shared/supabase';
import { getConfig, setSyncFolderPath, setAutoStart } from '../shared/config';
import { SyncStatus } from '../shared/types';

// Keep references to prevent garbage collection
let trayManager: TrayManager | null = null;
let syncEngine: SyncEngine | null = null;
let mainWindow: BrowserWindow | null = null;
let authWindow: BrowserWindow | null = null;

// App state
let isAuthenticated = false;
let currentUserId: string | null = null;

/**
 * Create the main preferences window (hidden by default)
 */
function createMainWindow(): void {
  mainWindow = new BrowserWindow({
    width: 400,
    height: 500,
    show: false,
    resizable: false,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // Load the renderer
  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  }

  mainWindow.on('close', (event) => {
    // Hide instead of close
    event.preventDefault();
    mainWindow?.hide();
  });
}

/**
 * Create auth window for sign-in
 */
function createAuthWindow(): void {
  authWindow = new BrowserWindow({
    width: 400,
    height: 600,
    title: 'Sign in to Plotta Sync',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // Load auth page
  if (process.env.VITE_DEV_SERVER_URL) {
    authWindow.loadURL(`${process.env.VITE_DEV_SERVER_URL}#/auth`);
  } else {
    authWindow.loadFile(path.join(__dirname, '../renderer/index.html'), {
      hash: '/auth',
    });
  }

  authWindow.on('closed', () => {
    authWindow = null;
  });
}

/**
 * Initialize the app
 */
async function initialize(): Promise<void> {
  console.log('Initializing Plotta Sync...');

  // Create system tray
  trayManager = new TrayManager();
  trayManager.create();
  trayManager.setSyncFolderPath(getConfig().syncFolderPath);

  // Set up tray callbacks
  trayManager.setCallbacks({
    onSignOut: handleSignOut,
    onSyncNow: handleSyncNow,
    onShowConflicts: handleShowConflicts,
    onShowPreferences: handleShowPreferences,
  });

  // Create hidden main window
  createMainWindow();

  // Try to restore session
  const session = await restoreSession();

  if (session) {
    isAuthenticated = true;
    currentUserId = session.user.id;
    console.log('Session restored for user:', currentUserId);

    // Initialize sync engine
    await initializeSyncEngine();
  } else {
    console.log('No session found, showing auth window');
    createAuthWindow();
  }
}

/**
 * Initialize sync engine
 */
async function initializeSyncEngine(): Promise<void> {
  if (!currentUserId) return;

  syncEngine = new SyncEngine();

  // Listen to sync events
  syncEngine.on('statusChange', (status: SyncStatus) => {
    trayManager?.setStatus(status);
  });

  syncEngine.on('conflict', () => {
    trayManager?.setConflicts(syncEngine?.getConflicts() || []);
  });

  // Start sync
  await syncEngine.initialize(currentUserId);
  console.log('Sync engine initialized');
}

/**
 * Handle sign out
 */
async function handleSignOut(): Promise<void> {
  console.log('Signing out...');

  // Stop sync engine
  if (syncEngine) {
    await syncEngine.stop();
    syncEngine = null;
  }

  // Clear session
  await signOut();
  isAuthenticated = false;
  currentUserId = null;

  // Show auth window
  createAuthWindow();
}

/**
 * Handle sync now
 */
async function handleSyncNow(): Promise<void> {
  if (syncEngine) {
    await syncEngine.forceSync();
  }
}

/**
 * Handle show conflicts
 */
function handleShowConflicts(): void {
  if (mainWindow) {
    mainWindow.show();
    mainWindow.webContents.send('navigate', '/conflicts');
  }
}

/**
 * Handle show preferences
 */
function handleShowPreferences(): void {
  if (mainWindow) {
    mainWindow.show();
    mainWindow.webContents.send('navigate', '/preferences');
  }
}

// ==================== IPC Handlers ====================

// Auth handlers
ipcMain.handle('auth:signIn', async (_, email: string) => {
  const result = await signInWithMagicLink(email);
  return { error: result.error?.message || null };
});

ipcMain.handle('auth:setCredentials', async (_, url: string, anonKey: string) => {
  setSupabaseCredentials(url, anonKey);
  return { success: true };
});

ipcMain.handle('auth:getSession', async () => {
  const session = await restoreSession();
  return session
    ? {
        isAuthenticated: true,
        userId: session.user.id,
        email: session.user.email,
      }
    : { isAuthenticated: false };
});

ipcMain.handle('auth:handleCallback', async (_, accessToken: string, refreshToken: string) => {
  try {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken,
    });

    if (error) throw error;

    if (data.session) {
      saveSession(data.session);
      isAuthenticated = true;
      currentUserId = data.session.user.id;

      // Close auth window
      if (authWindow) {
        authWindow.close();
        authWindow = null;
      }

      // Initialize sync
      await initializeSyncEngine();

      return { success: true };
    }

    return { success: false, error: 'No session returned' };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
});

// Config handlers
ipcMain.handle('config:get', () => {
  return getConfig();
});

ipcMain.handle('config:setSyncFolder', async () => {
  const result = await dialog.showOpenDialog({
    properties: ['openDirectory', 'createDirectory'],
    title: 'Choose Sync Folder',
  });

  if (!result.canceled && result.filePaths.length > 0) {
    setSyncFolderPath(result.filePaths[0]);
    trayManager?.setSyncFolderPath(result.filePaths[0]);

    // Restart sync if running
    if (syncEngine && currentUserId) {
      await syncEngine.stop();
      await syncEngine.initialize(currentUserId);
    }

    return { path: result.filePaths[0] };
  }

  return { path: null };
});

ipcMain.handle('config:setAutoStart', async (_, enabled: boolean) => {
  setAutoStart(enabled);
  return { success: true };
});

// Sync handlers
ipcMain.handle('sync:getStatus', () => {
  return {
    status: syncEngine?.getStatus() || 'idle',
    conflicts: syncEngine?.getConflicts() || [],
  };
});

ipcMain.handle('sync:forceSync', async () => {
  if (syncEngine) {
    await syncEngine.forceSync();
  }
  return { success: true };
});

ipcMain.handle('sync:resolveConflict', async (_, conflictId: string, resolution: 'local' | 'remote') => {
  if (syncEngine) {
    if (resolution === 'local') {
      await syncEngine.resolveKeepLocal(conflictId);
    } else {
      await syncEngine.resolveKeepRemote(conflictId);
    }
    trayManager?.setConflicts(syncEngine.getConflicts());
  }
  return { success: true };
});

// Utility handlers
ipcMain.handle('shell:openPath', async (_, folderPath: string) => {
  await shell.openPath(folderPath);
});

ipcMain.handle('shell:openExternal', async (_, url: string) => {
  await shell.openExternal(url);
});

// ==================== App Lifecycle ====================

// Don't quit when all windows are closed (we're a tray app)
app.on('window-all-closed', (e: Event) => {
  e.preventDefault();
});

// Handle custom protocol for auth callback
app.setAsDefaultProtocolClient('plotta-sync');

app.on('open-url', async (event, url) => {
  event.preventDefault();

  // Parse the callback URL
  // Expected format: plotta-sync://auth/callback#access_token=...&refresh_token=...
  if (url.startsWith('plotta-sync://auth/callback')) {
    const hashParams = new URLSearchParams(url.split('#')[1] || '');
    const accessToken = hashParams.get('access_token');
    const refreshToken = hashParams.get('refresh_token');

    if (accessToken && refreshToken) {
      // Handle the auth callback
      const supabase = getSupabaseClient();
      const { data, error } = await supabase.auth.setSession({
        access_token: accessToken,
        refresh_token: refreshToken,
      });

      if (!error && data.session) {
        saveSession(data.session);
        isAuthenticated = true;
        currentUserId = data.session.user.id;

        // Close auth window
        if (authWindow) {
          authWindow.close();
          authWindow = null;
        }

        // Initialize sync
        await initializeSyncEngine();
      }
    }
  }
});

// Initialize when app is ready
app.whenReady().then(initialize);

// Handle app quit
app.on('before-quit', async () => {
  if (syncEngine) {
    await syncEngine.stop();
  }
  if (trayManager) {
    trayManager.destroy();
  }
});
