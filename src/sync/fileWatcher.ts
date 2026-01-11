/**
 * File Watcher - Monitors the sync folder for changes
 *
 * Uses chokidar to watch for file changes and triggers sync operations
 */

import chokidar, { FSWatcher } from 'chokidar';
import fs from 'fs/promises';
import path from 'path';
import { EventEmitter } from 'events';
import { SyncLock } from './syncLock';

export interface FileChangeEvent {
  type: 'add' | 'change' | 'unlink';
  filePath: string;
  projectFolder: string;
}

export interface FolderChangeEvent {
  type: 'addDir' | 'unlinkDir';
  folderPath: string;
  folderName: string;
}

export class FileWatcher extends EventEmitter {
  private watcher: FSWatcher | null = null;
  private syncFolderPath: string;
  private syncLock: SyncLock;
  private isStarted = false;

  constructor(syncFolderPath: string, syncLock: SyncLock) {
    super();
    this.syncFolderPath = syncFolderPath;
    this.syncLock = syncLock;
  }

  /**
   * Start watching the sync folder
   */
  async start(): Promise<void> {
    if (this.isStarted) {
      console.log('File watcher already started');
      return;
    }

    // Ensure sync folder exists
    await fs.mkdir(this.syncFolderPath, { recursive: true });

    console.log(`Starting file watcher on: ${this.syncFolderPath}`);

    this.watcher = chokidar.watch(this.syncFolderPath, {
      ignored: [
        /(^|[\/\\])\../, // Ignore dotfiles and .plotta folders
        /node_modules/,
        /\.plotta$/,
        /\.plotta\//,
      ],
      persistent: true,
      ignoreInitial: true, // Don't emit events for existing files on start
      depth: 2, // Only watch 2 levels deep (sync folder / project / files)
      awaitWriteFinish: {
        stabilityThreshold: 500,
        pollInterval: 100,
      },
    });

    this.watcher
      .on('add', (filePath) => this.handleFileAdd(filePath))
      .on('change', (filePath) => this.handleFileChange(filePath))
      .on('unlink', (filePath) => this.handleFileUnlink(filePath))
      .on('addDir', (dirPath) => this.handleDirAdd(dirPath))
      .on('unlinkDir', (dirPath) => this.handleDirUnlink(dirPath))
      .on('error', (error) => this.emit('error', error))
      .on('ready', () => {
        this.isStarted = true;
        this.emit('ready');
        console.log('File watcher ready');
      });
  }

  /**
   * Stop watching
   */
  async stop(): Promise<void> {
    if (this.watcher) {
      await this.watcher.close();
      this.watcher = null;
      this.isStarted = false;
      console.log('File watcher stopped');
    }
  }

  /**
   * Handle new file added
   */
  private handleFileAdd(filePath: string): void {
    if (!this.isMarkdownFile(filePath)) return;
    if (this.syncLock.shouldIgnore(filePath)) {
      console.log(`Ignoring self-triggered add: ${filePath}`);
      return;
    }

    const projectFolder = this.getProjectFolder(filePath);
    if (!projectFolder) return;

    console.log(`File added: ${filePath}`);

    // Debounce to handle rapid saves
    this.syncLock.debounce(filePath, () => {
      this.emit('fileChange', {
        type: 'add',
        filePath,
        projectFolder,
      } as FileChangeEvent);
    });
  }

  /**
   * Handle file modified
   */
  private handleFileChange(filePath: string): void {
    if (!this.isMarkdownFile(filePath)) return;
    if (this.syncLock.shouldIgnore(filePath)) {
      console.log(`Ignoring self-triggered change: ${filePath}`);
      return;
    }

    const projectFolder = this.getProjectFolder(filePath);
    if (!projectFolder) return;

    console.log(`File changed: ${filePath}`);

    // Debounce to handle rapid saves
    this.syncLock.debounce(filePath, () => {
      this.emit('fileChange', {
        type: 'change',
        filePath,
        projectFolder,
      } as FileChangeEvent);
    });
  }

  /**
   * Handle file deleted
   */
  private handleFileUnlink(filePath: string): void {
    if (!this.isMarkdownFile(filePath)) return;
    if (this.syncLock.shouldIgnore(filePath)) {
      console.log(`Ignoring self-triggered unlink: ${filePath}`);
      return;
    }

    const projectFolder = this.getProjectFolder(filePath);
    if (!projectFolder) return;

    console.log(`File deleted: ${filePath}`);

    // Cancel any pending debounce for this file
    this.syncLock.cancelDebounce(filePath);

    // Emit immediately for deletes
    this.emit('fileChange', {
      type: 'unlink',
      filePath,
      projectFolder,
    } as FileChangeEvent);
  }

  /**
   * Handle new directory added (new project)
   */
  private handleDirAdd(dirPath: string): void {
    // Only handle direct children of sync folder (project folders)
    const relativePath = path.relative(this.syncFolderPath, dirPath);
    if (relativePath.includes(path.sep)) return; // Nested folder, ignore
    if (relativePath.startsWith('.')) return; // Hidden folder

    const folderName = path.basename(dirPath);
    console.log(`Project folder added: ${folderName}`);

    this.emit('folderChange', {
      type: 'addDir',
      folderPath: dirPath,
      folderName,
    } as FolderChangeEvent);
  }

  /**
   * Handle directory deleted (project removed)
   */
  private handleDirUnlink(dirPath: string): void {
    // Only handle direct children of sync folder
    const relativePath = path.relative(this.syncFolderPath, dirPath);
    if (relativePath.includes(path.sep)) return;
    if (relativePath.startsWith('.')) return;

    const folderName = path.basename(dirPath);
    console.log(`Project folder deleted: ${folderName}`);

    this.emit('folderChange', {
      type: 'unlinkDir',
      folderPath: dirPath,
      folderName,
    } as FolderChangeEvent);
  }

  /**
   * Check if file is a markdown file
   */
  private isMarkdownFile(filePath: string): boolean {
    return path.extname(filePath).toLowerCase() === '.md';
  }

  /**
   * Get project folder name from file path
   */
  private getProjectFolder(filePath: string): string | null {
    const relativePath = path.relative(this.syncFolderPath, filePath);
    const parts = relativePath.split(path.sep);

    // File should be at least 2 levels deep (project/file.md)
    if (parts.length < 2) return null;

    return parts[0];
  }

  /**
   * Get list of all project folders
   */
  async getProjectFolders(): Promise<string[]> {
    try {
      const entries = await fs.readdir(this.syncFolderPath, { withFileTypes: true });
      return entries
        .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
        .map((entry) => entry.name);
    } catch (error) {
      console.error('Error reading project folders:', error);
      return [];
    }
  }

  /**
   * Get list of all markdown files in a project
   */
  async getProjectFiles(projectName: string): Promise<string[]> {
    const projectPath = path.join(this.syncFolderPath, projectName);
    try {
      const entries = await fs.readdir(projectPath, { withFileTypes: true });
      return entries
        .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
        .map((entry) => path.join(projectPath, entry.name));
    } catch (error) {
      console.error(`Error reading project files for ${projectName}:`, error);
      return [];
    }
  }
}
