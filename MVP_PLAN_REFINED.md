# Plotta Sync - Refined MVP Plan

> A leaner, more realistic approach to building file-based sync

## Overview of Changes from Original Plan

| Aspect | Original | Refined |
|--------|----------|---------|
| Timeline | 4 weeks, feature-heavy | 3 weeks, core sync only |
| Sharing | Week 3 (complex) | Deferred to Phase 2 |
| Auth | Vague | OAuth + secure token storage |
| ID Strategy | Local IDs | UUID from DB, stored in frontmatter |
| File naming | Title-based | ID-based with title in frontmatter |
| Sync lock | None | Debounce + ignore self-changes |

---

## Critical Fixes Required

### 1. Correct Schema Types

```typescript
// src/shared/types.ts
export interface Sticky {
  id: string;                    // UUID from Supabase
  title: string;
  content: string | null;
  color: string;
  x: number;
  y: number;
  width: number;
  height: number;
  z_index: number;               // snake_case to match DB
  is_locked: boolean;
  is_hidden: boolean;
  is_pinned: boolean;
  project_id: string;
  user_id: string;               // Required!
  group_id: string | null;
  created_at: string;
  updated_at: string;
}

// Tags are separate - fetched via join
export interface Tag {
  id: string;
  name: string;
  color: string;
  project_id: string;
}

export interface StickyWithTags extends Sticky {
  tags: Tag[];
}
```

### 2. File Naming Strategy

**Use ID-based filenames to avoid collisions:**

```
~/Documents/Plotta/
├── My Project/
│   ├── a1b2c3d4-e5f6-7890.md    # UUID as filename
│   ├── b2c3d4e5-f6g7-8901.md
│   └── .plotta/
│       └── manifest.json         # Maps IDs to display titles
```

**Alternative (friendlier but riskier):**
```
~/Documents/Plotta/
├── My Project/
│   ├── Welcome Note [a1b2c3d4].md   # Title + short ID
│   ├── Ideas List [b2c3d4e5].md
```

### 3. Authentication Flow

```typescript
// src/main/auth.ts
import { supabase } from '../shared/supabase';
import { shell, BrowserWindow } from 'electron';
import Store from 'electron-store';

const store = new Store({ encryptionKey: 'your-encryption-key' });

export async function signIn(): Promise<boolean> {
  // Open OAuth in system browser
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google', // or email link
    options: {
      redirectTo: 'plotta-sync://auth/callback'
    }
  });

  if (error) throw error;

  // Handle via custom protocol or localhost callback
  return true;
}

export async function getSession() {
  // Try to restore from secure storage
  const tokens = store.get('auth_tokens') as {
    access_token: string;
    refresh_token: string
  } | null;

  if (tokens) {
    const { data, error } = await supabase.auth.setSession(tokens);
    if (!error) return data.session;
  }

  return null;
}

export async function saveSession(session: any) {
  store.set('auth_tokens', {
    access_token: session.access_token,
    refresh_token: session.refresh_token,
  });
}
```

### 4. Sync Lock Mechanism

```typescript
// src/main/syncLock.ts
export class SyncLock {
  private writingFiles = new Set<string>();
  private debounceTimers = new Map<string, NodeJS.Timeout>();
  private DEBOUNCE_MS = 1000;

  // Call before writing to a file from DB sync
  startWriting(filePath: string) {
    this.writingFiles.add(filePath);
  }

  // Call after writing completes
  finishWriting(filePath: string) {
    // Keep in set briefly to ignore the file watcher event
    setTimeout(() => {
      this.writingFiles.delete(filePath);
    }, 500);
  }

  // Check if we should ignore this file change (our own write)
  shouldIgnore(filePath: string): boolean {
    return this.writingFiles.has(filePath);
  }

  // Debounce rapid file changes
  debounce(filePath: string, callback: () => void) {
    const existing = this.debounceTimers.get(filePath);
    if (existing) clearTimeout(existing);

    const timer = setTimeout(() => {
      this.debounceTimers.delete(filePath);
      callback();
    }, this.DEBOUNCE_MS);

    this.debounceTimers.set(filePath, timer);
  }
}
```

---

## Refined Timeline

### Week 1: Foundation (Days 1-7)

**Goal: Working one-way sync (file → database)**

#### Day 1-2: Project Setup + Auth

```bash
# Project structure
plotta-sync/
├── src/
│   ├── main/
│   │   ├── index.ts          # Electron main
│   │   ├── auth.ts           # OAuth flow
│   │   ├── tray.ts           # System tray
│   │   └── ipc.ts            # IPC handlers
│   ├── sync/
│   │   ├── fileWatcher.ts    # Chokidar wrapper
│   │   ├── syncEngine.ts     # Orchestration
│   │   ├── syncLock.ts       # Prevent echo
│   │   ├── markdownConverter.ts
│   │   └── conflictDetector.ts
│   ├── shared/
│   │   ├── types.ts          # Shared types
│   │   ├── supabase.ts       # Supabase client
│   │   └── config.ts         # App config
│   ├── renderer/             # React UI (minimal)
│   └── preload/
├── package.json
├── tsconfig.json
├── vite.config.ts
└── electron-builder.yml
```

**Deliverables:**
- [ ] Electron app launches with system tray
- [ ] OAuth sign-in working (opens browser, handles callback)
- [ ] Tokens stored securely with electron-store
- [ ] Basic tray menu (Syncing..., Quit)

#### Day 3-4: File Watcher + Markdown Parser

```typescript
// Improved markdown format
// File: a1b2c3d4-e5f6-7890-abcd-1234567890ab.md
---
id: a1b2c3d4-e5f6-7890-abcd-1234567890ab
title: Welcome Note
color: yellow
x: 100
y: 200
width: 300
height: 200
z_index: 0
is_locked: false
is_hidden: false
is_pinned: false
group_id: null
created_at: 2025-01-15T10:30:00Z
updated_at: 2025-01-15T14:20:00Z
---

This is the content of my sticky note.

Supports **markdown** formatting.
```

**Deliverables:**
- [ ] File watcher detects .md changes
- [ ] Markdown parser handles frontmatter correctly
- [ ] Snake_case fields match database schema
- [ ] SyncLock prevents echo loops

#### Day 5-7: One-Way Sync (File → DB)

```typescript
// src/sync/syncEngine.ts
export class SyncEngine {
  private lock: SyncLock;
  private converter: MarkdownConverter;
  private userId: string;

  async syncFileToDatabase(filePath: string, action: 'create' | 'update' | 'delete') {
    if (this.lock.shouldIgnore(filePath)) {
      console.log('Ignoring self-triggered change');
      return;
    }

    try {
      if (action === 'delete') {
        const stickyId = this.extractIdFromFilename(filePath);
        if (stickyId) {
          await supabase.from('stickies').delete().eq('id', stickyId);
        }
        return;
      }

      const content = await fs.readFile(filePath, 'utf-8');
      const sticky = this.converter.fileToSticky(content);

      // Ensure user_id is set
      sticky.user_id = this.userId;

      if (action === 'create') {
        // Check if ID exists in frontmatter
        if (!sticky.id) {
          // New file without ID - create in DB first
          const { data } = await supabase
            .from('stickies')
            .insert(sticky)
            .select()
            .single();

          // Rename file to include new ID
          await this.renameFileWithId(filePath, data.id);
        } else {
          await supabase.from('stickies').insert(sticky);
        }
      } else {
        await supabase
          .from('stickies')
          .update(sticky)
          .eq('id', sticky.id);
      }
    } catch (error) {
      console.error('Sync error:', error);
      // TODO: Queue for retry
    }
  }

  private extractIdFromFilename(filePath: string): string | null {
    // Extract UUID from filename like "a1b2c3d4-e5f6-7890-abcd-1234567890ab.md"
    const filename = path.basename(filePath, '.md');
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    return uuidRegex.test(filename) ? filename : null;
  }
}
```

**Deliverables:**
- [ ] New .md files create stickies in Supabase
- [ ] Edited files update existing stickies
- [ ] Deleted files remove stickies
- [ ] User ID properly attached to all operations
- [ ] Files renamed to include DB-generated UUID

---

### Week 2: Bidirectional Sync (Days 8-14)

**Goal: Database changes sync back to files**

#### Day 8-10: Real-time Subscription

```typescript
// src/sync/realtimeSync.ts
export class RealtimeSync {
  private channel: any;
  private syncEngine: SyncEngine;
  private syncLock: SyncLock;

  start(userId: string) {
    this.channel = supabase
      .channel('user-stickies')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'stickies',
          filter: `user_id=eq.${userId}`
        },
        async (payload) => {
          await this.handleChange(payload);
        }
      )
      .subscribe();
  }

  private async handleChange(payload: any) {
    const { eventType, old: oldData, new: newData } = payload;

    switch (eventType) {
      case 'INSERT':
        await this.syncEngine.syncDatabaseToFile(newData);
        break;
      case 'UPDATE':
        // Check if this was our own change
        if (this.isLocalChange(newData)) return;
        await this.handleUpdate(oldData, newData);
        break;
      case 'DELETE':
        await this.syncEngine.deleteLocalFile(oldData.id);
        break;
    }
  }

  private isLocalChange(data: any): boolean {
    // Compare with last known sync timestamp
    // Or use a client_id in metadata
    return false;
  }

  private async handleUpdate(oldData: any, newData: any) {
    const filePath = this.syncEngine.getFilePathForSticky(newData.id);

    // Check for conflict
    const hasConflict = await this.checkConflict(filePath, newData);

    if (hasConflict) {
      this.syncEngine.markConflict(filePath, oldData, newData);
    } else {
      await this.syncEngine.syncDatabaseToFile(newData);
    }
  }
}
```

#### Day 11-12: Database → File Sync

```typescript
// Addition to SyncEngine
async syncDatabaseToFile(sticky: Sticky) {
  const projectFolder = await this.getProjectFolder(sticky.project_id);
  const filePath = path.join(projectFolder, `${sticky.id}.md`);

  // Mark as our write to prevent echo
  this.lock.startWriting(filePath);

  try {
    const markdown = this.converter.stickyToFile(sticky);
    await fs.writeFile(filePath, markdown, 'utf-8');
    console.log(`Synced to file: ${filePath}`);
  } finally {
    this.lock.finishWriting(filePath);
  }
}

async deleteLocalFile(stickyId: string) {
  const filePath = await this.findFileById(stickyId);
  if (filePath && await fs.pathExists(filePath)) {
    this.lock.startWriting(filePath);
    await fs.unlink(filePath);
    this.lock.finishWriting(filePath);
  }
}
```

#### Day 13-14: Conflict Detection + Simple Resolution

```typescript
// src/sync/conflictDetector.ts
export interface Conflict {
  id: string;
  filePath: string;
  localSticky: Sticky;
  remoteSticky: Sticky;
  detectedAt: Date;
}

export class ConflictDetector {
  private conflicts: Map<string, Conflict> = new Map();

  async detectConflict(filePath: string, remoteSticky: Sticky): Promise<boolean> {
    const fileContent = await fs.readFile(filePath, 'utf-8');
    const localSticky = this.converter.fileToSticky(fileContent);

    const localUpdated = new Date(localSticky.updated_at);
    const remoteUpdated = new Date(remoteSticky.updated_at);

    // If local file was modified after the remote update arrived
    const fileStat = await fs.stat(filePath);
    const fileModified = fileStat.mtime;

    if (fileModified > remoteUpdated && localUpdated > remoteUpdated) {
      // Both changed since last sync - conflict!
      this.addConflict({
        id: remoteSticky.id,
        filePath,
        localSticky,
        remoteSticky,
        detectedAt: new Date(),
      });
      return true;
    }

    return false;
  }

  // Simple resolution strategies
  async resolveKeepLocal(conflictId: string) {
    const conflict = this.conflicts.get(conflictId);
    if (!conflict) return;

    // Push local version to database
    await supabase
      .from('stickies')
      .update(conflict.localSticky)
      .eq('id', conflictId);

    this.conflicts.delete(conflictId);
  }

  async resolveKeepRemote(conflictId: string) {
    const conflict = this.conflicts.get(conflictId);
    if (!conflict) return;

    // Write remote version to file
    const markdown = this.converter.stickyToFile(conflict.remoteSticky);
    await fs.writeFile(conflict.filePath, markdown);

    this.conflicts.delete(conflictId);
  }
}
```

**Week 2 Deliverables:**
- [ ] Real-time subscription to user's stickies
- [ ] DB changes create/update/delete local files
- [ ] SyncLock prevents infinite loops
- [ ] Basic conflict detection
- [ ] "Keep Local" / "Keep Remote" resolution

---

### Week 3: Polish + Minimal UI (Days 15-21)

**Goal: Usable product with essential features**

#### Day 15-16: Enhanced System Tray

```typescript
// src/main/tray.ts
export class TrayManager {
  private tray: Tray;
  private syncStatus: SyncStatus = 'idle';
  private conflictCount = 0;

  constructor() {
    this.tray = new Tray(this.getIcon());
    this.updateMenu();
  }

  private getIcon(): string {
    const icons = {
      idle: 'tray-idle.png',
      syncing: 'tray-syncing.png',
      synced: 'tray-synced.png',
      conflict: 'tray-conflict.png',
      error: 'tray-error.png',
    };
    return path.join(__dirname, '../../assets', icons[this.syncStatus]);
  }

  updateMenu() {
    const template: MenuItemConstructorOptions[] = [
      { label: 'Plotta Sync', enabled: false },
      { type: 'separator' },
      { label: this.getStatusLabel(), enabled: false },
      { type: 'separator' },
      {
        label: 'Open Sync Folder',
        click: () => shell.openPath(config.syncFolderPath),
      },
      {
        label: 'Open Plotta Web',
        click: () => shell.openExternal('https://plotta.netlify.app'),
      },
      { type: 'separator' },
      {
        label: `Conflicts (${this.conflictCount})`,
        enabled: this.conflictCount > 0,
        click: () => this.showConflictsWindow(),
      },
      { label: 'Preferences...', click: () => this.showPreferences() },
      { type: 'separator' },
      { label: 'Sign Out', click: () => this.signOut() },
      { label: 'Quit', click: () => app.quit() },
    ];

    this.tray.setContextMenu(Menu.buildFromTemplate(template));
    this.tray.setImage(this.getIcon());
  }

  private getStatusLabel(): string {
    const labels = {
      idle: 'Ready',
      syncing: 'Syncing...',
      synced: 'All synced',
      conflict: `${this.conflictCount} conflict(s)`,
      error: 'Sync error',
    };
    return labels[this.syncStatus];
  }
}
```

#### Day 17-18: Simple Preferences Window

```tsx
// Minimal preferences - just the essentials
export const Preferences = () => {
  const [syncFolder, setSyncFolder] = useState('');
  const [autoStart, setAutoStart] = useState(false);

  return (
    <div className="p-6 space-y-6 max-w-md">
      <h1 className="text-xl font-bold">Plotta Sync Preferences</h1>

      <div>
        <label className="block text-sm font-medium mb-2">
          Sync Folder
        </label>
        <div className="flex gap-2">
          <input
            type="text"
            value={syncFolder}
            readOnly
            className="flex-1 px-3 py-2 border rounded bg-gray-50"
          />
          <button
            onClick={handleChooseFolder}
            className="px-4 py-2 bg-blue-500 text-white rounded"
          >
            Change
          </button>
        </div>
      </div>

      <div className="flex items-center justify-between">
        <label className="text-sm font-medium">
          Start on login
        </label>
        <input
          type="checkbox"
          checked={autoStart}
          onChange={(e) => setAutoStart(e.target.checked)}
        />
      </div>

      <button
        onClick={handleSave}
        className="w-full py-2 bg-green-500 text-white rounded"
      >
        Save
      </button>
    </div>
  );
};
```

#### Day 19-20: Conflicts UI

```tsx
// Simple conflicts resolution
export const Conflicts = () => {
  const [conflicts, setConflicts] = useState<Conflict[]>([]);

  if (conflicts.length === 0) {
    return (
      <div className="p-6 text-center">
        <p className="text-gray-500">No conflicts</p>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-4">
      <h1 className="text-xl font-bold">
        Resolve Conflicts ({conflicts.length})
      </h1>

      {conflicts.map((conflict) => (
        <div key={conflict.id} className="border rounded p-4">
          <h3 className="font-medium">{conflict.localSticky.title}</h3>
          <p className="text-sm text-gray-500 mb-4">{conflict.filePath}</p>

          <div className="grid grid-cols-2 gap-4 mb-4">
            <div>
              <h4 className="font-medium text-sm mb-1">Local</h4>
              <pre className="text-xs bg-gray-100 p-2 rounded max-h-32 overflow-auto">
                {conflict.localSticky.content}
              </pre>
            </div>
            <div>
              <h4 className="font-medium text-sm mb-1">Remote</h4>
              <pre className="text-xs bg-gray-100 p-2 rounded max-h-32 overflow-auto">
                {conflict.remoteSticky.content}
              </pre>
            </div>
          </div>

          <div className="flex gap-2">
            <button
              onClick={() => resolveKeepLocal(conflict.id)}
              className="px-3 py-1 border rounded text-sm"
            >
              Keep Local
            </button>
            <button
              onClick={() => resolveKeepRemote(conflict.id)}
              className="px-3 py-1 border rounded text-sm"
            >
              Keep Remote
            </button>
          </div>
        </div>
      ))}
    </div>
  );
};
```

#### Day 21: Build + Test

```bash
# Build for macOS
npm run build:mac

# Test scenarios:
# 1. Fresh install - sign in - initial sync
# 2. Create file locally - appears in web
# 3. Create note in web - appears locally
# 4. Edit in both - conflict detected
# 5. Delete locally - removed from web
# 6. Delete in web - removed locally
# 7. Offline editing - syncs when online
```

**Week 3 Deliverables:**
- [ ] System tray with dynamic status
- [ ] Simple preferences window
- [ ] Conflicts window with Keep Local/Remote
- [ ] Auto-start on login option
- [ ] macOS DMG installer working
- [ ] All critical sync scenarios tested

---

## Deferred to Phase 2

These features are **out of scope** for MVP:

1. **Folder sharing** - Complex permissions, email invites
2. **Windows build** - Test on macOS first
3. **Version history** - Requires additional infrastructure
4. **Advanced merge** - CRDTs are complex
5. **File attachments** - Images, PDFs in stickies
6. **Selective sync** - Choose which projects to sync
7. **Offline queue** - Robust queue with persistence

---

## Success Criteria for MVP

### Must Work

- [ ] Sign in with existing Plotta account
- [ ] Initial sync pulls all user's stickies to files
- [ ] New local files create stickies in web app
- [ ] Edits sync both directions within 3 seconds
- [ ] Deletes sync both directions
- [ ] Conflicts are detected and can be resolved
- [ ] App runs in background with system tray
- [ ] Tokens persist after app restart

### Performance Targets

- CPU idle: < 3%
- Memory: < 150MB
- Initial sync (100 notes): < 10 seconds
- Change propagation: < 3 seconds

### Acceptable Limitations

- macOS only for MVP
- Manual conflict resolution only
- No offline queue (changes lost if offline)
- No version history
- No shared folders

---

## Risk Mitigation

### Risk: Auth complexity
**Mitigation:** Use Supabase magic link (email) instead of OAuth initially. Simpler flow, no provider setup.

### Risk: Real-time not working
**Mitigation:** Fall back to polling every 30 seconds. Real-time is enhancement, not critical.

### Risk: File watching unreliable
**Mitigation:** Add "Sync Now" button for manual trigger. Implement polling backup.

### Risk: Conflicts too frequent
**Mitigation:** Default to "last write wins" for MVP. Manual resolution optional.

---

## Decision Points for You

Before coding begins, you should decide:

1. **File naming**: UUID-based (`a1b2c3.md`) or title-based with ID suffix (`Welcome Note [a1b2c3].md`)?

2. **Auth method**: OAuth (Google/GitHub) or magic link (email)?

3. **Initial sync**: Should first install create files for ALL existing stickies, or only sync new ones from that point?

4. **Conflict default**: Last-write-wins (simpler, risk of data loss) or always-prompt (safer, more friction)?

5. **Project scope**: Single project MVP or multi-project from start?

---

## Next Steps

1. Confirm decisions above
2. Set up project structure
3. Implement auth flow
4. Build Week 1 deliverables
5. Test thoroughly before Week 2

---

*This refined plan prioritizes a working sync over feature completeness. Ship something that works reliably, then iterate.*
