/**
 * Preload Script - Exposes safe APIs to the renderer process
 */

import { contextBridge, ipcRenderer } from 'electron';

// Expose API to renderer
contextBridge.exposeInMainWorld('electronAPI', {
  // Auth
  signIn: (email: string) => ipcRenderer.invoke('auth:signIn', email),
  setCredentials: (url: string, anonKey: string) =>
    ipcRenderer.invoke('auth:setCredentials', url, anonKey),
  getSession: () => ipcRenderer.invoke('auth:getSession'),
  handleAuthCallback: (accessToken: string, refreshToken: string) =>
    ipcRenderer.invoke('auth:handleCallback', accessToken, refreshToken),

  // Config
  getConfig: () => ipcRenderer.invoke('config:get'),
  setSyncFolder: () => ipcRenderer.invoke('config:setSyncFolder'),
  setAutoStart: (enabled: boolean) => ipcRenderer.invoke('config:setAutoStart', enabled),

  // Sync
  getSyncStatus: () => ipcRenderer.invoke('sync:getStatus'),
  forceSync: () => ipcRenderer.invoke('sync:forceSync'),
  resolveConflict: (conflictId: string, resolution: 'local' | 'remote') =>
    ipcRenderer.invoke('sync:resolveConflict', conflictId, resolution),

  // Shell
  openPath: (path: string) => ipcRenderer.invoke('shell:openPath', path),
  openExternal: (url: string) => ipcRenderer.invoke('shell:openExternal', url),

  // Navigation events
  onNavigate: (callback: (route: string) => void) => {
    ipcRenderer.on('navigate', (_, route) => callback(route));
  },
});

// Type definitions for the exposed API
declare global {
  interface Window {
    electronAPI: {
      signIn: (email: string) => Promise<{ error: string | null }>;
      setCredentials: (url: string, anonKey: string) => Promise<{ success: boolean }>;
      getSession: () => Promise<{
        isAuthenticated: boolean;
        userId?: string;
        email?: string;
      }>;
      handleAuthCallback: (
        accessToken: string,
        refreshToken: string
      ) => Promise<{ success: boolean; error?: string }>;
      getConfig: () => Promise<{
        syncFolderPath: string;
        autoStart: boolean;
        syncIntervalMs: number;
        lastSyncTime: string | null;
      }>;
      setSyncFolder: () => Promise<{ path: string | null }>;
      setAutoStart: (enabled: boolean) => Promise<{ success: boolean }>;
      getSyncStatus: () => Promise<{
        status: string;
        conflicts: any[];
      }>;
      forceSync: () => Promise<{ success: boolean }>;
      resolveConflict: (
        conflictId: string,
        resolution: 'local' | 'remote'
      ) => Promise<{ success: boolean }>;
      openPath: (path: string) => Promise<void>;
      openExternal: (url: string) => Promise<void>;
      onNavigate: (callback: (route: string) => void) => void;
    };
  }
}
