/**
 * System Tray Manager
 */

import { Tray, Menu, MenuItemConstructorOptions, shell, nativeImage, app } from 'electron';
import path from 'path';
import { SyncStatus, Conflict } from '../shared/types';

export class TrayManager {
  private tray: Tray | null = null;
  private status: SyncStatus = 'idle';
  private conflicts: Conflict[] = [];
  private syncFolderPath: string = '';
  private lastSyncTime: Date | null = null;

  // Callbacks
  private onSignOut: (() => void) | null = null;
  private onSyncNow: (() => void) | null = null;
  private onShowConflicts: (() => void) | null = null;
  private onShowPreferences: (() => void) | null = null;

  constructor() {
    // Will be created after app is ready
  }

  /**
   * Create the system tray
   */
  create(): void {
    // Create a simple tray icon (16x16 or 22x22 for macOS)
    const iconPath = this.getIconPath();

    // Create a template image for macOS (will be tinted by the OS)
    let icon = nativeImage.createFromPath(iconPath);

    // If icon doesn't exist, create a simple one
    if (icon.isEmpty()) {
      // Create a simple 16x16 icon programmatically
      icon = nativeImage.createEmpty();
    }

    // Set as template for macOS
    if (process.platform === 'darwin') {
      icon.setTemplateImage(true);
    }

    this.tray = new Tray(icon);
    this.tray.setToolTip('Plotta Sync');
    this.updateMenu();
  }

  /**
   * Get icon path based on status
   */
  private getIconPath(): string {
    const iconName = this.getIconName();
    // Try to load from assets folder
    return path.join(__dirname, '../../assets', iconName);
  }

  /**
   * Get icon filename based on status
   */
  private getIconName(): string {
    switch (this.status) {
      case 'syncing':
        return 'tray-syncing.png';
      case 'conflict':
        return 'tray-conflict.png';
      case 'error':
        return 'tray-error.png';
      case 'offline':
        return 'tray-offline.png';
      case 'synced':
        return 'tray-synced.png';
      default:
        return 'tray-icon.png';
    }
  }

  /**
   * Update the tray menu
   */
  updateMenu(): void {
    if (!this.tray) return;

    const template: MenuItemConstructorOptions[] = [
      {
        label: 'Plotta Sync',
        enabled: false,
      },
      { type: 'separator' },
      {
        label: this.getStatusLabel(),
        enabled: false,
      },
      { type: 'separator' },
      {
        label: 'Open Sync Folder',
        click: () => {
          if (this.syncFolderPath) {
            shell.openPath(this.syncFolderPath);
          }
        },
      },
      {
        label: 'Open Plotta Web',
        click: () => {
          shell.openExternal('https://plotta.netlify.app');
        },
      },
      { type: 'separator' },
      {
        label: 'Sync Now',
        click: () => {
          if (this.onSyncNow) this.onSyncNow();
        },
      },
      {
        label: `Conflicts (${this.conflicts.length})`,
        enabled: this.conflicts.length > 0,
        click: () => {
          if (this.onShowConflicts) this.onShowConflicts();
        },
      },
      { type: 'separator' },
      {
        label: 'Preferences...',
        click: () => {
          if (this.onShowPreferences) this.onShowPreferences();
        },
      },
      {
        label: 'Sign Out',
        click: () => {
          if (this.onSignOut) this.onSignOut();
        },
      },
      { type: 'separator' },
      {
        label: 'Quit',
        click: () => {
          app.quit();
        },
      },
    ];

    const menu = Menu.buildFromTemplate(template);
    this.tray.setContextMenu(menu);

    // Update tooltip
    this.tray.setToolTip(`Plotta Sync - ${this.getStatusLabel()}`);
  }

  /**
   * Get human-readable status label
   */
  private getStatusLabel(): string {
    if (this.conflicts.length > 0) {
      return `${this.conflicts.length} conflict${this.conflicts.length > 1 ? 's' : ''}`;
    }

    switch (this.status) {
      case 'syncing':
        return 'Syncing...';
      case 'synced':
        if (this.lastSyncTime) {
          const ago = this.getTimeAgo(this.lastSyncTime);
          return `Synced ${ago}`;
        }
        return 'Synced';
      case 'error':
        return 'Sync error';
      case 'offline':
        return 'Offline';
      default:
        return 'Ready';
    }
  }

  /**
   * Get human-readable time ago
   */
  private getTimeAgo(date: Date): string {
    const seconds = Math.floor((Date.now() - date.getTime()) / 1000);

    if (seconds < 60) return 'just now';
    if (seconds < 120) return '1 minute ago';
    if (seconds < 3600) return `${Math.floor(seconds / 60)} minutes ago`;
    if (seconds < 7200) return '1 hour ago';
    if (seconds < 86400) return `${Math.floor(seconds / 3600)} hours ago`;
    return `${Math.floor(seconds / 86400)} days ago`;
  }

  /**
   * Update sync status
   */
  setStatus(status: SyncStatus): void {
    this.status = status;
    if (status === 'synced') {
      this.lastSyncTime = new Date();
    }
    this.updateMenu();
  }

  /**
   * Update conflicts list
   */
  setConflicts(conflicts: Conflict[]): void {
    this.conflicts = conflicts;
    this.updateMenu();
  }

  /**
   * Set sync folder path
   */
  setSyncFolderPath(folderPath: string): void {
    this.syncFolderPath = folderPath;
    this.updateMenu();
  }

  /**
   * Set callbacks
   */
  setCallbacks(callbacks: {
    onSignOut?: () => void;
    onSyncNow?: () => void;
    onShowConflicts?: () => void;
    onShowPreferences?: () => void;
  }): void {
    if (callbacks.onSignOut) this.onSignOut = callbacks.onSignOut;
    if (callbacks.onSyncNow) this.onSyncNow = callbacks.onSyncNow;
    if (callbacks.onShowConflicts) this.onShowConflicts = callbacks.onShowConflicts;
    if (callbacks.onShowPreferences) this.onShowPreferences = callbacks.onShowPreferences;
  }

  /**
   * Destroy tray
   */
  destroy(): void {
    if (this.tray) {
      this.tray.destroy();
      this.tray = null;
    }
  }
}
