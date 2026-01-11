# 🚀 Plotta Sync - MVP Implementation Plan

> 4-week plan to build file-based sticky notes sync

## 📅 Timeline Overview

| Week | Focus | Deliverables |
|------|-------|--------------|
| **Week 1** | Setup & File Watching | Electron app + file watcher |
| **Week 2** | Sync Engine | Bidirectional sync working |
| **Week 3** | UI & Folders | System tray + folder management |
| **Week 4** | Polish & Launch | Conflict resolution + installer |

---

## Week 1: Setup & File Watching (Days 1-7)

### Goals
- ✅ Electron app running
- ✅ File watcher detecting changes
- ✅ Parse markdown files with frontmatter
- ✅ One-way sync: file → database

### Day 1-2: Project Setup

```bash
# Initialize project
mkdir plotta-sync
cd plotta-sync
npm init -y

# Install dependencies
npm install --save-dev \
  electron \
  electron-builder \
  typescript \
  @types/node \
  vite \
  vite-plugin-electron

npm install \
  react \
  react-dom \
  chokidar \
  gray-matter \
  @supabase/supabase-js \
  electron-store \
  crypto-js
```

**File Structure:**
```
plotta-sync/
├── src/
│   ├── main/              # Electron main process
│   │   ├── index.ts       # Main entry point
│   │   ├── fileWatcher.ts # File watching logic
│   │   └── syncEngine.ts  # Sync coordination
│   ├── renderer/          # React UI
│   │   ├── App.tsx
│   │   ├── components/
│   │   └── pages/
│   ├── shared/            # Shared code
│   │   ├── types.ts
│   │   └── utils.ts
│   └── preload/           # Preload scripts
│       └── index.ts
├── package.json
├── tsconfig.json
└── vite.config.ts
```

**Key Files to Create:**

`src/main/index.ts`:
```typescript
import { app, BrowserWindow, Tray, Menu } from 'electron';
import path from 'path';
import { FileWatcher } from './fileWatcher';
import { SyncEngine } from './syncEngine';

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let fileWatcher: FileWatcher;
let syncEngine: SyncEngine;

app.whenReady().then(() => {
  // Create system tray
  createTray();

  // Initialize sync engine
  syncEngine = new SyncEngine();

  // Initialize file watcher
  fileWatcher = new FileWatcher(syncEngine);

  // Optional: Create hidden window for preferences
  // createWindow();
});

function createTray() {
  tray = new Tray(path.join(__dirname, '../assets/tray-icon.png'));

  const contextMenu = Menu.buildFromTemplate([
    { label: 'Plotta Sync', enabled: false },
    { type: 'separator' },
    { label: 'Synced', enabled: false },
    { type: 'separator' },
    { label: 'Open Sync Folder', click: () => {} },
    { label: 'Open Web App', click: () => {} },
    { label: 'Preferences...', click: () => createWindow() },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]);

  tray.setContextMenu(contextMenu);
  tray.setToolTip('Plotta Sync');
}
```

### Day 3-4: File Watcher Implementation

`src/main/fileWatcher.ts`:
```typescript
import chokidar from 'chokidar';
import fs from 'fs/promises';
import path from 'path';
import { SyncEngine } from './syncEngine';

export class FileWatcher {
  private watcher: chokidar.FSWatcher | null = null;
  private syncEngine: SyncEngine;
  private watchPath: string;

  constructor(syncEngine: SyncEngine) {
    this.syncEngine = syncEngine;
    this.watchPath = this.getSyncFolderPath();
  }

  private getSyncFolderPath(): string {
    // Get from user settings or default
    const homeDir = process.env.HOME || process.env.USERPROFILE || '';
    return path.join(homeDir, 'Documents', 'Plotta');
  }

  async start() {
    // Ensure folder exists
    await fs.mkdir(this.watchPath, { recursive: true });

    this.watcher = chokidar.watch(this.watchPath, {
      ignored: /(^|[\/\\])\../, // ignore dotfiles
      persistent: true,
      ignoreInitial: false,
      depth: 5,
      awaitWriteFinish: {
        stabilityThreshold: 2000,
        pollInterval: 100
      }
    });

    this.watcher
      .on('add', (filePath) => this.handleFileAdded(filePath))
      .on('change', (filePath) => this.handleFileChanged(filePath))
      .on('unlink', (filePath) => this.handleFileDeleted(filePath))
      .on('addDir', (dirPath) => this.handleFolderAdded(dirPath))
      .on('unlinkDir', (dirPath) => this.handleFolderDeleted(dirPath))
      .on('error', (error) => console.error('File watcher error:', error));

    console.log(`👀 Watching: ${this.watchPath}`);
  }

  private async handleFileAdded(filePath: string) {
    if (!filePath.endsWith('.md')) return;

    console.log(`📄 File added: ${filePath}`);
    await this.syncEngine.syncFileToDatabase(filePath, 'create');
  }

  private async handleFileChanged(filePath: string) {
    if (!filePath.endsWith('.md')) return;

    console.log(`✏️  File changed: ${filePath}`);
    await this.syncEngine.syncFileToDatabase(filePath, 'update');
  }

  private async handleFileDeleted(filePath: string) {
    if (!filePath.endsWith('.md')) return;

    console.log(`🗑️  File deleted: ${filePath}`);
    await this.syncEngine.syncFileToDatabase(filePath, 'delete');
  }

  private async handleFolderAdded(dirPath: string) {
    console.log(`📁 Folder added: ${dirPath}`);
    await this.syncEngine.createProject(dirPath);
  }

  private async handleFolderDeleted(dirPath: string) {
    console.log(`📁 Folder deleted: ${dirPath}`);
    await this.syncEngine.deleteProject(dirPath);
  }

  stop() {
    if (this.watcher) {
      this.watcher.close();
    }
  }
}
```

### Day 5-6: Markdown Parser

`src/main/markdownConverter.ts`:
```typescript
import matter from 'gray-matter';
import { Sticky } from '../shared/types';

export class MarkdownConverter {
  /**
   * Convert markdown file content to Sticky object
   */
  fileToSticky(filePath: string, content: string, projectId: string): Sticky {
    const { data: frontmatter, content: body } = matter(content);

    // Extract title from filename
    const fileName = path.basename(filePath, '.md');

    return {
      id: frontmatter.id || this.generateId(),
      title: frontmatter.title || fileName,
      content: body.trim(),
      color: frontmatter.color || 'default',
      x: frontmatter.x || 0,
      y: frontmatter.y || 0,
      width: frontmatter.width || 300,
      height: frontmatter.height || 200,
      zIndex: frontmatter.zIndex || 0,
      isLocked: frontmatter.isLocked || false,
      isHidden: frontmatter.isHidden || false,
      isPinned: frontmatter.isPinned || false,
      tags: frontmatter.tags || [],
      projectId,
      createdAt: frontmatter.created || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  }

  /**
   * Convert Sticky object to markdown file content
   */
  stickyToFile(sticky: Sticky): string {
    const frontmatter = {
      id: sticky.id,
      title: sticky.title,
      color: sticky.color,
      x: sticky.x,
      y: sticky.y,
      width: sticky.width,
      height: sticky.height,
      zIndex: sticky.zIndex,
      isLocked: sticky.isLocked,
      isHidden: sticky.isHidden,
      isPinned: sticky.isPinned,
      tags: sticky.tags,
      created: sticky.createdAt,
      updated: sticky.updatedAt,
    };

    const markdown = matter.stringify(sticky.content, frontmatter);
    return markdown;
  }

  private generateId(): string {
    return `sticky-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  }
}
```

### Day 7: One-Way Sync (File → DB)

`src/main/syncEngine.ts`:
```typescript
import { supabase } from '../shared/supabase';
import { MarkdownConverter } from './markdownConverter';
import fs from 'fs/promises';
import path from 'path';

export class SyncEngine {
  private converter: MarkdownConverter;
  private syncFolderPath: string;

  constructor() {
    this.converter = new MarkdownConverter();
    this.syncFolderPath = this.getSyncFolderPath();
  }

  async syncFileToDatabase(
    filePath: string,
    action: 'create' | 'update' | 'delete'
  ) {
    try {
      if (action === 'delete') {
        // Extract ID from file path or metadata
        const fileId = this.getFileId(filePath);
        await this.deleteStickyFromDb(fileId);
        return;
      }

      // Read file content
      const content = await fs.readFile(filePath, 'utf-8');

      // Get project ID from folder name
      const projectId = await this.getProjectIdFromPath(filePath);

      // Convert to sticky
      const sticky = this.converter.fileToSticky(filePath, content, projectId);

      if (action === 'create') {
        await this.createStickyInDb(sticky);
      } else {
        await this.updateStickyInDb(sticky);
      }

      console.log(`✅ Synced to database: ${path.basename(filePath)}`);
    } catch (error) {
      console.error('❌ Sync error:', error);
    }
  }

  private async createStickyInDb(sticky: any) {
    const { data, error } = await supabase
      .from('stickies')
      .insert(sticky)
      .select()
      .single();

    if (error) throw error;
    return data;
  }

  private async updateStickyInDb(sticky: any) {
    const { data, error } = await supabase
      .from('stickies')
      .update(sticky)
      .eq('id', sticky.id)
      .select()
      .single();

    if (error) throw error;
    return data;
  }

  private async deleteStickyFromDb(id: string) {
    const { error } = await supabase
      .from('stickies')
      .delete()
      .eq('id', id);

    if (error) throw error;
  }

  private async getProjectIdFromPath(filePath: string): Promise<string> {
    // Extract folder name as project name
    const relativePath = path.relative(this.syncFolderPath, filePath);
    const folderName = relativePath.split(path.sep)[0];

    // Find or create project in database
    let { data: project } = await supabase
      .from('projects')
      .select('id')
      .eq('name', folderName)
      .single();

    if (!project) {
      const { data: newProject } = await supabase
        .from('projects')
        .insert({ name: folderName })
        .select()
        .single();

      project = newProject;
    }

    return project.id;
  }

  private getFileId(filePath: string): string {
    // TODO: Implement ID extraction from metadata or filename
    return '';
  }

  private getSyncFolderPath(): string {
    const homeDir = process.env.HOME || process.env.USERPROFILE || '';
    return path.join(homeDir, 'Documents', 'Plotta');
  }
}
```

### Week 1 Deliverables ✅
- [x] Electron app starts and shows system tray icon
- [x] File watcher detects .md file changes in sync folder
- [x] Markdown files parsed with frontmatter
- [x] New/edited files sync to Supabase database
- [x] Folders create projects in database

---

## Week 2: Bidirectional Sync (Days 8-14)

### Goals
- ✅ Database → file sync
- ✅ Real-time updates from Supabase
- ✅ Basic conflict detection
- ✅ Sync status tracking

### Day 8-9: Database → File Sync

Add to `syncEngine.ts`:
```typescript
export class SyncEngine {
  // ... previous code ...

  async syncDatabaseToFile(sticky: Sticky) {
    try {
      // Get project folder
      const { data: project } = await supabase
        .from('projects')
        .select('name')
        .eq('id', sticky.projectId)
        .single();

      if (!project) throw new Error('Project not found');

      // Build file path
      const projectFolder = path.join(this.syncFolderPath, project.name);
      await fs.mkdir(projectFolder, { recursive: true });

      const filePath = path.join(projectFolder, `${sticky.title}.md`);

      // Convert sticky to markdown
      const markdown = this.converter.stickyToFile(sticky);

      // Write to file
      await fs.writeFile(filePath, markdown, 'utf-8');

      console.log(`💾 Synced to file: ${filePath}`);
    } catch (error) {
      console.error('❌ DB→File sync error:', error);
    }
  }

  async syncDeletedFromDatabase(stickyId: string) {
    // Find and delete the file
    const filePath = await this.findFileBySticky(stickyId);
    if (filePath) {
      await fs.unlink(filePath);
      console.log(`🗑️  Deleted file: ${filePath}`);
    }
  }

  private async findFileBySticky(stickyId: string): Promise<string | null> {
    // Search all .md files for matching ID in frontmatter
    // TODO: Implement file search
    return null;
  }
}
```

### Day 10-11: Real-Time Sync

`src/main/realtimeSync.ts`:
```typescript
import { supabase } from '../shared/supabase';
import { SyncEngine } from './syncEngine';

export class RealtimeSync {
  private syncEngine: SyncEngine;
  private subscription: any;

  constructor(syncEngine: SyncEngine) {
    this.syncEngine = syncEngine;
  }

  start(userId: string) {
    // Subscribe to changes in user's stickies
    this.subscription = supabase
      .channel('sticky-changes')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'stickies',
          filter: `user_id=eq.${userId}`
        },
        async (payload) => {
          console.log('📡 Database change:', payload);

          if (payload.eventType === 'INSERT') {
            await this.syncEngine.syncDatabaseToFile(payload.new);
          } else if (payload.eventType === 'UPDATE') {
            await this.handleUpdate(payload.old, payload.new);
          } else if (payload.eventType === 'DELETE') {
            await this.syncEngine.syncDeletedFromDatabase(payload.old.id);
          }
        }
      )
      .subscribe();

    console.log('🔔 Real-time sync started');
  }

  private async handleUpdate(oldData: any, newData: any) {
    // Check if change came from this client
    if (this.isLocalChange(newData)) {
      console.log('⏭️  Skipping local change');
      return;
    }

    // Check for conflicts
    const hasConflict = await this.checkConflict(oldData, newData);

    if (hasConflict) {
      console.log('⚠️  Conflict detected');
      await this.handleConflict(oldData, newData);
    } else {
      await this.syncEngine.syncDatabaseToFile(newData);
    }
  }

  private isLocalChange(data: any): boolean {
    // Check if this change originated from this client
    // Could use a session ID or timestamp
    return false; // TODO: Implement
  }

  private async checkConflict(oldData: any, newData: any): Promise<boolean> {
    // Read current file content
    // Compare timestamps
    // Return true if file was modified more recently than DB
    return false; // TODO: Implement
  }

  private async handleConflict(oldData: any, newData: any) {
    // Store conflict for user resolution
    // TODO: Implement conflict storage
  }

  stop() {
    if (this.subscription) {
      supabase.removeChannel(this.subscription);
    }
  }
}
```

### Day 12-13: Conflict Detection

`src/main/conflictDetector.ts`:
```typescript
import fs from 'fs/promises';
import matter from 'gray-matter';
import crypto from 'crypto';

export interface Conflict {
  stickyId: string;
  filePath: string;
  localVersion: any;
  remoteVersion: any;
  detectedAt: Date;
}

export class ConflictDetector {
  private conflicts: Conflict[] = [];

  async detectConflict(
    filePath: string,
    remoteSticky: any
  ): Promise<boolean> {
    try {
      // Read local file
      const fileContent = await fs.readFile(filePath, 'utf-8');
      const { data: localFrontmatter, content: localContent } = matter(fileContent);

      // Compare timestamps
      const localUpdated = new Date(localFrontmatter.updated);
      const remoteUpdated = new Date(remoteSticky.updatedAt);

      // If local is newer, it's a conflict
      if (localUpdated > remoteUpdated) {
        this.addConflict({
          stickyId: remoteSticky.id,
          filePath,
          localVersion: { frontmatter: localFrontmatter, content: localContent },
          remoteVersion: remoteSticky,
          detectedAt: new Date(),
        });
        return true;
      }

      // Compare content hashes
      const localHash = this.hashContent(localContent);
      const remoteHash = this.hashContent(remoteSticky.content);

      if (localHash !== remoteHash && localUpdated.getTime() === remoteUpdated.getTime()) {
        // Same timestamp but different content = conflict
        this.addConflict({
          stickyId: remoteSticky.id,
          filePath,
          localVersion: { frontmatter: localFrontmatter, content: localContent },
          remoteVersion: remoteSticky,
          detectedAt: new Date(),
        });
        return true;
      }

      return false;
    } catch (error) {
      console.error('Conflict detection error:', error);
      return false;
    }
  }

  private hashContent(content: string): string {
    return crypto.createHash('md5').update(content).digest('hex');
  }

  private addConflict(conflict: Conflict) {
    this.conflicts.push(conflict);
    console.log(`⚠️  Conflict added: ${conflict.filePath}`);
  }

  getConflicts(): Conflict[] {
    return this.conflicts;
  }

  clearConflict(stickyId: string) {
    this.conflicts = this.conflicts.filter(c => c.stickyId !== stickyId);
  }
}
```

### Day 14: Sync Status Tracking

`src/main/syncStatus.ts`:
```typescript
export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'error' | 'conflict';

export interface FileStatus {
  filePath: string;
  status: SyncStatus;
  lastSynced?: Date;
  error?: string;
}

export class SyncStatusTracker {
  private fileStatuses = new Map<string, FileStatus>();
  private globalStatus: SyncStatus = 'idle';

  setFileStatus(filePath: string, status: SyncStatus, error?: string) {
    this.fileStatuses.set(filePath, {
      filePath,
      status,
      lastSynced: status === 'synced' ? new Date() : undefined,
      error,
    });

    this.updateGlobalStatus();
  }

  getFileStatus(filePath: string): FileStatus | undefined {
    return this.fileStatuses.get(filePath);
  }

  getGlobalStatus(): SyncStatus {
    return this.globalStatus;
  }

  private updateGlobalStatus() {
    const statuses = Array.from(this.fileStatuses.values());

    if (statuses.some(s => s.status === 'conflict')) {
      this.globalStatus = 'conflict';
    } else if (statuses.some(s => s.status === 'error')) {
      this.globalStatus = 'error';
    } else if (statuses.some(s => s.status === 'syncing')) {
      this.globalStatus = 'syncing';
    } else if (statuses.every(s => s.status === 'synced')) {
      this.globalStatus = 'synced';
    } else {
      this.globalStatus = 'idle';
    }
  }

  getSyncSummary(): { total: number; synced: number; errors: number; conflicts: number } {
    const statuses = Array.from(this.fileStatuses.values());
    return {
      total: statuses.length,
      synced: statuses.filter(s => s.status === 'synced').length,
      errors: statuses.filter(s => s.status === 'error').length,
      conflicts: statuses.filter(s => s.status === 'conflict').length,
    };
  }
}
```

### Week 2 Deliverables ✅
- [x] Changes in database sync to local files
- [x] Real-time updates via Supabase Realtime
- [x] Conflict detection working
- [x] Sync status tracked per file
- [x] System tray shows sync status

---

## Week 3: UI & Folder Management (Days 15-21)

### Goals
- ✅ System tray UI with status
- ✅ Preferences window
- ✅ Folder = Project mapping
- ✅ Create/delete folders
- ✅ Share folder setup

### Day 15-16: System Tray Enhancement

Update `src/main/index.ts`:
```typescript
import { SyncStatusTracker } from './syncStatus';

let statusTracker: SyncStatusTracker;

function createTray() {
  tray = new Tray(getTrayIcon());
  updateTrayMenu();

  // Update menu every 5 seconds
  setInterval(() => updateTrayMenu(), 5000);
}

function getTrayIcon(): string {
  const status = statusTracker.getGlobalStatus();

  switch (status) {
    case 'syncing':
      return path.join(__dirname, '../assets/tray-syncing.png');
    case 'conflict':
      return path.join(__dirname, '../assets/tray-conflict.png');
    case 'error':
      return path.join(__dirname, '../assets/tray-error.png');
    default:
      return path.join(__dirname, '../assets/tray-icon.png');
  }
}

function updateTrayMenu() {
  const summary = statusTracker.getSyncSummary();
  const conflicts = conflictDetector.getConflicts();

  const menu = Menu.buildFromTemplate([
    { label: '⚙️ Plotta Sync', enabled: false },
    { type: 'separator' },
    {
      label: getStatusLabel(),
      enabled: false
    },
    {
      label: `📊 ${summary.total} notes across projects`,
      enabled: false
    },
    { type: 'separator' },
    {
      label: '📁 Open Sync Folder',
      click: () => shell.openPath(syncEngine.getSyncFolderPath())
    },
    {
      label: '🌐 Open Web App',
      click: () => shell.openExternal('https://www.plotta.io')
    },
    { label: '⚙️ Preferences...', click: () => createWindow() },
    { label: '🔄 Sync Now', click: () => syncEngine.syncAll() },
    {
      label: `📋 View Conflicts (${conflicts.length})`,
      enabled: conflicts.length > 0,
      click: () => showConflictsWindow()
    },
    { type: 'separator' },
    { label: '🚪 Sign Out', click: () => handleSignOut() },
    { label: '❌ Quit', click: () => app.quit() },
  ]);

  tray.setContextMenu(menu);
  tray.setImage(getTrayIcon());
}

function getStatusLabel(): string {
  const status = statusTracker.getGlobalStatus();
  const summary = statusTracker.getSyncSummary();

  if (summary.conflicts > 0) {
    return `⚠️ ${summary.conflicts} conflict${summary.conflicts > 1 ? 's' : ''}`;
  }

  if (summary.errors > 0) {
    return `❌ ${summary.errors} error${summary.errors > 1 ? 's' : ''}`;
  }

  if (status === 'syncing') {
    return '🔄 Syncing...';
  }

  if (status === 'synced') {
    return '✅ All synced';
  }

  return '💤 Idle';
}
```

### Day 17-18: Preferences Window

`src/renderer/pages/Preferences.tsx`:
```tsx
import React, { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';

export const Preferences = () => {
  const [syncFolder, setSyncFolder] = useState('');
  const [autoStart, setAutoStart] = useState(false);
  const [syncInterval, setSyncInterval] = useState(5);
  const [conflictStrategy, setConflictStrategy] = useState('manual');

  useEffect(() => {
    // Load settings from electron-store
    window.electron.getSettings().then(settings => {
      setSyncFolder(settings.syncFolder);
      setAutoStart(settings.autoStart);
      setSyncInterval(settings.syncInterval);
      setConflictStrategy(settings.conflictStrategy);
    });
  }, []);

  const handleChooseFolder = async () => {
    const result = await window.electron.chooseSyncFolder();
    if (result) {
      setSyncFolder(result);
    }
  };

  const handleSave = async () => {
    await window.electron.saveSettings({
      syncFolder,
      autoStart,
      syncInterval,
      conflictStrategy,
    });
  };

  return (
    <div className="p-6 space-y-6">
      <h1 className="text-2xl font-bold">Preferences</h1>

      <div className="space-y-4">
        <div>
          <Label>Sync Folder Location</Label>
          <div className="flex gap-2 mt-2">
            <Input value={syncFolder} readOnly />
            <Button onClick={handleChooseFolder}>Choose...</Button>
          </div>
        </div>

        <div className="flex items-center justify-between">
          <Label>Start on Login</Label>
          <Switch checked={autoStart} onCheckedChange={setAutoStart} />
        </div>

        <div>
          <Label>Sync Interval (seconds)</Label>
          <Input
            type="number"
            value={syncInterval}
            onChange={(e) => setSyncInterval(Number(e.target.value))}
            className="mt-2"
          />
        </div>

        <div>
          <Label>Conflict Resolution</Label>
          <select
            value={conflictStrategy}
            onChange={(e) => setConflictStrategy(e.target.value)}
            className="mt-2 w-full p-2 border rounded"
          >
            <option value="manual">Manual Resolution</option>
            <option value="local-wins">Local Version Wins</option>
            <option value="remote-wins">Remote Version Wins</option>
            <option value="last-write-wins">Last Write Wins</option>
          </select>
        </div>
      </div>

      <Button onClick={handleSave} className="w-full">
        Save Settings
      </Button>
    </div>
  );
};
```

### Day 19-20: Folder Management

`src/main/folderManager.ts`:
```typescript
import fs from 'fs/promises';
import path from 'path';
import { supabase } from '../shared/supabase';

export class FolderManager {
  private syncFolderPath: string;

  constructor(syncFolderPath: string) {
    this.syncFolderPath = syncFolderPath;
  }

  async createProject(projectName: string) {
    try {
      // Create folder
      const projectFolder = path.join(this.syncFolderPath, projectName);
      await fs.mkdir(projectFolder, { recursive: true });

      // Create .plotta metadata folder
      const metadataFolder = path.join(projectFolder, '.plotta');
      await fs.mkdir(metadataFolder, { recursive: true });

      // Create config.json
      const config = {
        name: projectName,
        created: new Date().toISOString(),
        visibility: 'private',
      };
      await fs.writeFile(
        path.join(metadataFolder, 'config.json'),
        JSON.stringify(config, null, 2)
      );

      // Create in database
      const { data, error } = await supabase
        .from('projects')
        .insert({ name: projectName })
        .select()
        .single();

      if (error) throw error;

      console.log(`📁 Created project: ${projectName}`);
      return data;
    } catch (error) {
      console.error('Error creating project:', error);
      throw error;
    }
  }

  async deleteProject(projectId: string) {
    try {
      // Get project name
      const { data: project } = await supabase
        .from('projects')
        .select('name')
        .eq('id', projectId)
        .single();

      if (!project) throw new Error('Project not found');

      // Delete folder
      const projectFolder = path.join(this.syncFolderPath, project.name);
      await fs.rm(projectFolder, { recursive: true, force: true });

      // Delete from database
      await supabase.from('projects').delete().eq('id', projectId);

      console.log(`🗑️ Deleted project: ${project.name}`);
    } catch (error) {
      console.error('Error deleting project:', error);
      throw error;
    }
  }

  async listProjects() {
    try {
      // Read folders in sync directory
      const entries = await fs.readdir(this.syncFolderPath, { withFileTypes: true });

      const folders = entries
        .filter(entry => entry.isDirectory() && !entry.name.startsWith('.'))
        .map(entry => entry.name);

      // Get project data from database
      const { data: projects } = await supabase
        .from('projects')
        .select('*')
        .in('name', folders);

      return projects || [];
    } catch (error) {
      console.error('Error listing projects:', error);
      return [];
    }
  }

  async shareProject(projectId: string, emails: string[], role: 'viewer' | 'editor') {
    try {
      const invites = emails.map(email => ({
        project_id: projectId,
        email,
        role,
        expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      }));

      const { error } = await supabase
        .from('project_invites')
        .insert(invites);

      if (error) throw error;

      console.log(`📧 Shared project with ${emails.length} users`);
    } catch (error) {
      console.error('Error sharing project:', error);
      throw error;
    }
  }
}
```

### Day 21: Testing & Bug Fixes

- Test all sync scenarios
- Fix edge cases
- Improve error handling
- Add logging

### Week 3 Deliverables ✅
- [x] System tray with dynamic status
- [x] Preferences window functional
- [x] Create/delete project folders
- [x] Project metadata in .plotta folder
- [x] Share folder invitation system

---

## Week 4: Polish & Launch (Days 22-28)

### Goals
- ✅ Conflict resolution UI
- ✅ Auto-launch on startup
- ✅ Error handling
- ✅ Build installers
- ✅ Documentation

### Day 22-23: Conflict Resolution UI

`src/renderer/pages/Conflicts.tsx`:
```tsx
import React, { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

export const Conflicts = () => {
  const [conflicts, setConflicts] = useState([]);

  useEffect(() => {
    loadConflicts();
  }, []);

  const loadConflicts = async () => {
    const data = await window.electron.getConflicts();
    setConflicts(data);
  };

  const resolveConflict = async (conflictId: string, resolution: 'local' | 'remote' | 'merge') => {
    await window.electron.resolveConflict(conflictId, resolution);
    loadConflicts();
  };

  if (conflicts.length === 0) {
    return (
      <div className="p-6 text-center">
        <h1 className="text-2xl font-bold mb-4">No Conflicts</h1>
        <p className="text-muted-foreground">All files are in sync!</p>
      </div>
    );
  }

  return (
    <div className="p-6">
      <h1 className="text-2xl font-bold mb-6">
        Resolve Conflicts ({conflicts.length})
      </h1>

      <div className="space-y-4">
        {conflicts.map((conflict) => (
          <Card key={conflict.stickyId} className="p-4">
            <div className="flex items-start justify-between mb-4">
              <div>
                <h3 className="font-semibold">{conflict.localVersion.frontmatter.title}</h3>
                <p className="text-sm text-muted-foreground">{conflict.filePath}</p>
              </div>
              <Badge variant="destructive">Conflict</Badge>
            </div>

            <div className="grid grid-cols-2 gap-4 mb-4">
              <div>
                <h4 className="font-medium mb-2">Local Version</h4>
                <div className="p-3 bg-muted rounded text-sm">
                  <pre>{conflict.localVersion.content}</pre>
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  Modified: {new Date(conflict.localVersion.frontmatter.updated).toLocaleString()}
                </p>
              </div>

              <div>
                <h4 className="font-medium mb-2">Remote Version</h4>
                <div className="p-3 bg-muted rounded text-sm">
                  <pre>{conflict.remoteVersion.content}</pre>
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  Modified: {new Date(conflict.remoteVersion.updatedAt).toLocaleString()}
                </p>
              </div>
            </div>

            <div className="flex gap-2">
              <Button
                variant="outline"
                onClick={() => resolveConflict(conflict.stickyId, 'local')}
              >
                Keep Local
              </Button>
              <Button
                variant="outline"
                onClick={() => resolveConflict(conflict.stickyId, 'remote')}
              >
                Keep Remote
              </Button>
              <Button
                onClick={() => resolveConflict(conflict.stickyId, 'merge')}
              >
                Merge Manually
              </Button>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
};
```

### Day 24: Auto-Launch

`src/main/index.ts`:
```typescript
import { app } from 'electron';

// Auto-launch setup
const autoLauncher = {
  enable: () => {
    app.setLoginItemSettings({
      openAtLogin: true,
      openAsHidden: true,
    });
  },
  disable: () => {
    app.setLoginItemSettings({
      openAtLogin: false,
    });
  },
  isEnabled: () => {
    return app.getLoginItemSettings().openAtLogin;
  },
};

// IPC handler for preferences
ipcMain.handle('set-auto-launch', async (event, enabled: boolean) => {
  if (enabled) {
    autoLauncher.enable();
  } else {
    autoLauncher.disable();
  }
  return autoLauncher.isEnabled();
});
```

### Day 25: Error Handling & Logging

`src/main/logger.ts`:
```typescript
import fs from 'fs';
import path from 'path';
import { app } from 'electron';

class Logger {
  private logPath: string;
  private logStream: fs.WriteStream;

  constructor() {
    const logsDir = path.join(app.getPath('userData'), 'logs');
    if (!fs.existsSync(logsDir)) {
      fs.mkdirSync(logsDir, { recursive: true });
    }

    const logFile = path.join(logsDir, `plotta-sync-${Date.now()}.log`);
    this.logPath = logFile;
    this.logStream = fs.createWriteStream(logFile, { flags: 'a' });
  }

  private write(level: string, message: string, data?: any) {
    const timestamp = new Date().toISOString();
    const logEntry = `[${timestamp}] [${level}] ${message}`;
    const fullEntry = data ? `${logEntry} ${JSON.stringify(data)}` : logEntry;

    this.logStream.write(fullEntry + '\n');
    console.log(fullEntry);
  }

  info(message: string, data?: any) {
    this.write('INFO', message, data);
  }

  error(message: string, data?: any) {
    this.write('ERROR', message, data);
  }

  warn(message: string, data?: any) {
    this.write('WARN', message, data);
  }

  debug(message: string, data?: any) {
    this.write('DEBUG', message, data);
  }

  close() {
    this.logStream.end();
  }
}

export const logger = new Logger();
```

### Day 26-27: Build & Package

`package.json`:
```json
{
  "scripts": {
    "dev": "vite",
    "build": "tsc && vite build",
    "package:mac": "electron-builder --mac",
    "package:win": "electron-builder --win",
    "package:linux": "electron-builder --linux"
  },
  "build": {
    "appId": "com.plotta.sync",
    "productName": "Plotta Sync",
    "directories": {
      "output": "dist"
    },
    "files": [
      "out/**/*",
      "package.json"
    ],
    "mac": {
      "category": "public.app-category.productivity",
      "target": ["dmg", "zip"],
      "icon": "assets/icon.icns",
      "hardenedRuntime": true,
      "gatekeeperAssess": false,
      "entitlements": "entitlements.mac.plist",
      "entitlementsInherit": "entitlements.mac.plist"
    },
    "dmg": {
      "contents": [
        {
          "x": 130,
          "y": 220
        },
        {
          "x": 410,
          "y": 220,
          "type": "link",
          "path": "/Applications"
        }
      ]
    },
    "win": {
      "target": ["nsis"],
      "icon": "assets/icon.ico"
    },
    "nsis": {
      "oneClick": false,
      "allowToChangeInstallationDirectory": true
    },
    "publish": {
      "provider": "github",
      "owner": "daniellauding",
      "repo": "plotta-sync"
    }
  }
}
```

### Day 28: Documentation & Launch

Create documentation:
- README.md ✅
- GETTING_STARTED.md
- TROUBLESHOOTING.md
- API.md (for developers)

Test on:
- macOS Sonoma
- macOS Ventura
- Windows 11
- Windows 10

### Week 4 Deliverables ✅
- [x] Conflict resolution UI
- [x] Auto-launch on startup
- [x] Comprehensive error logging
- [x] macOS DMG installer
- [x] Windows NSIS installer
- [x] Complete documentation

---

## 🎯 Success Metrics

### Functionality
- ✅ File changes sync to DB in < 2 seconds
- ✅ DB changes sync to files in < 2 seconds
- ✅ Handles 1000+ files without lag
- ✅ Conflict detection accuracy > 99%
- ✅ Zero data loss during sync

### Performance
- ✅ CPU usage < 5% when idle
- ✅ Memory usage < 200MB
- ✅ Startup time < 3 seconds
- ✅ File watch latency < 100ms

### User Experience
- ✅ System tray always shows current status
- ✅ Clear visual feedback for all actions
- ✅ Conflicts easy to resolve
- ✅ No user action required for normal sync
- ✅ Works seamlessly with web/mobile

---

## 🚀 Post-MVP Enhancements

### Phase 2 (Weeks 5-6)
- [ ] Selective sync (choose which projects)
- [ ] File version history
- [ ] Undo/redo sync operations
- [ ] Bandwidth throttling
- [ ] Network status handling

### Phase 3 (Weeks 7-8)
- [ ] Multi-folder support
- [ ] Advanced merge strategies
- [ ] Git integration
- [ ] Backup & restore
- [ ] Sync analytics

### Phase 4 (Future)
- [ ] iOS Files app integration
- [ ] Android file picker integration
- [ ] WebDAV server mode
- [ ] CLI tool for power users
- [ ] Developer API

---

## 📞 Support Plan

### Documentation
- Quick start guide
- Video tutorials
- FAQ section
- API reference

### User Support
- Email support
- Discord community
- GitHub issues
- Feature requests

### Monitoring
- Error tracking (Sentry)
- Usage analytics
- Performance metrics
- Crash reporting

---

**Ready to build! 🚀**
