/**
 * App configuration management
 */

import { app } from 'electron';
import Store from 'electron-store';
import path from 'path';
import os from 'os';

export interface Config {
  syncFolderPath: string;
  autoStart: boolean;
  syncIntervalMs: number;
  lastSyncTime: string | null;
}

const DEFAULT_SYNC_FOLDER = path.join(os.homedir(), 'Documents', 'Plotta');

const configStore = new Store<Config>({
  name: 'config',
  defaults: {
    syncFolderPath: DEFAULT_SYNC_FOLDER,
    autoStart: false,
    syncIntervalMs: 5000, // 5 seconds debounce
    lastSyncTime: null,
  },
});

export function getConfig(): Config {
  return {
    syncFolderPath: configStore.get('syncFolderPath'),
    autoStart: configStore.get('autoStart'),
    syncIntervalMs: configStore.get('syncIntervalMs'),
    lastSyncTime: configStore.get('lastSyncTime'),
  };
}

export function setSyncFolderPath(folderPath: string): void {
  configStore.set('syncFolderPath', folderPath);
}

export function setAutoStart(enabled: boolean): void {
  configStore.set('autoStart', enabled);

  // Update system login items
  if (app.isPackaged) {
    app.setLoginItemSettings({
      openAtLogin: enabled,
      openAsHidden: true,
    });
  }
}

export function updateLastSyncTime(): void {
  configStore.set('lastSyncTime', new Date().toISOString());
}

export function getDefaultSyncFolder(): string {
  return DEFAULT_SYNC_FOLDER;
}

export { configStore };
