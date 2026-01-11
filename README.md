# 📁 Plotta Sync - File-Based Sticky Notes Sync

> Dropbox-like folder sync for Plotta sticky notes

[![React](https://img.shields.io/badge/React-18-blue.svg)](https://reactjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-blue.svg)](https://www.typescriptlang.org/)
[![Electron](https://img.shields.io/badge/Electron-28-blue.svg)](https://www.electronjs.org/)

## 🎯 What is This?

Plotta Sync is a file-based sync system that stores sticky notes as Markdown files in a local folder on your Mac or Windows computer. The folder structure acts as projects, and files within are automatically synced to the Plotta cloud database.

Think of it like:
- **Obsidian** - Markdown files in folders
- **Dropbox** - Auto-sync to cloud
- **Plotta** - Collaborative sticky notes

## ✨ Key Features

### File-Based Storage
- 📝 Each sticky note = one `.md` file
- 📁 Folders = Plotta projects
- 🔄 Two-way sync (file ↔ database)
- 📤 Share folders with other users
- 💾 Works offline, syncs when online

### Sync Capabilities
- ⚡ Real-time file watching
- 🔄 Bidirectional sync
- 🚫 Conflict resolution
- 📊 Sync status indicators
- 🔒 Secure encrypted sync

### Multi-Platform
- 🍎 macOS support
- 🪟 Windows support
- 🐧 Linux support (future)

## 🚀 Quick Start

### Installation

```bash
# Clone the repository
git clone https://github.com/daniellauding/plotta-sync.git
cd plotta-sync

# Install dependencies
npm install

# Start in development mode
npm run dev

# Build for production
npm run build
```

### First Time Setup

1. **Launch Plotta Sync** - Opens system tray app
2. **Sign in** - Use your Plotta account
3. **Choose sync folder** - Select/create a folder (e.g., `~/Documents/Plotta`)
4. **Start syncing** - Files will appear in the folder!

## 📖 How It Works

### File Structure

```
~/Documents/Plotta/                    # Your sync folder
├── My First Project/                  # = Plotta project
│   ├── Welcome Note.md                # = Sticky note
│   ├── Ideas List.md                  # = Sticky note
│   └── .plotta/                       # Metadata
│       └── config.json                # Project settings
├── Work Notes/                        # = Another project
│   ├── Meeting Notes.md
│   └── Todo.md
└── .plotta-sync/                      # App config
    ├── auth.json                      # Encrypted credentials
    └── sync-state.json                # Sync status
```

### Markdown File Format

Each sticky note is a markdown file with frontmatter:

```markdown
---
id: abc123
color: yellow
x: 100
y: 200
width: 300
height: 200
tags: ["idea", "important"]
created: 2025-01-15T10:30:00Z
updated: 2025-01-15T14:20:00Z
---

# Welcome Note

This is my first sticky note!

- It supports markdown
- Lists, **bold**, *italic*
- [Links](https://example.com)

```

### Sync Flow

```
┌─────────────────┐         ┌──────────────────┐         ┌─────────────────┐
│  Local Files    │ ◄─────► │  Plotta Sync     │ ◄─────► │  Supabase DB    │
│  (.md files)    │         │  (Electron App)  │         │  (Cloud)        │
└─────────────────┘         └──────────────────┘         └─────────────────┘
      ▲                              ▲                            ▲
      │                              │                            │
   File Watch                    Sync Engine                  Real-time
   (chokidar)                  (Conflict Res)              (Supabase RT)
```

1. **File Created** - You create `Note.md` in folder
2. **Sync Detects** - File watcher sees new file
3. **Parse & Upload** - Converts to sticky note, uploads to DB
4. **Other Devices** - Real-time update appears on web/mobile
5. **Bidirectional** - Changes from web → sync back to file

## 🔧 Technical Architecture

### Tech Stack

| Component | Technology |
|-----------|------------|
| Desktop App | Electron 28 |
| UI Framework | React 18 |
| Language | TypeScript |
| File Watching | chokidar |
| Markdown Parser | gray-matter + remark |
| Database | Supabase (PostgreSQL) |
| Real-time | Supabase Realtime |
| File Encryption | crypto-js |
| System Tray | electron-tray |

### Core Modules

```typescript
// File watcher
class FileWatcher {
  watch(folderPath: string)
  onFileCreated(callback)
  onFileModified(callback)
  onFileDeleted(callback)
}

// Sync engine
class SyncEngine {
  syncFileToDb(filePath: string)
  syncDbToFile(stickyId: string)
  resolveConflict(local, remote)
  getConflicts(): Conflict[]
}

// Markdown converter
class MarkdownConverter {
  fileToSticky(mdContent: string): Sticky
  stickyToFile(sticky: Sticky): string
  parseFrontmatter(content: string): Metadata
}

// Folder structure
class FolderManager {
  getFolders(): Project[]
  createProject(name: string)
  deleteProject(id: string)
  shareFolder(projectId: string, emails: string[])
}
```

## 📋 MVP Features (Week 1-4)

### Week 1: Core File Sync
- [x] Project planning
- [ ] Electron app setup
- [ ] File watcher implementation
- [ ] Basic MD file parsing
- [ ] One-way sync (file → DB)

### Week 2: Bidirectional Sync
- [ ] DB → file sync
- [ ] Real-time updates from Supabase
- [ ] Conflict detection
- [ ] Sync status UI

### Week 3: Folder Management
- [ ] Folder = project mapping
- [ ] Create/delete folders
- [ ] Frontmatter metadata
- [ ] File organization

### Week 4: Polish & Launch
- [ ] Conflict resolution UI
- [ ] System tray app
- [ ] Auto-launch on startup
- [ ] Error handling & logging
- [ ] Installer creation

## 🔄 Sync Strategies

### Conflict Resolution

When the same note is edited in both places:

1. **Last Write Wins** (default)
   - Most recent change wins
   - Simple, but can lose data

2. **Manual Resolution** (recommended)
   - Show both versions
   - User chooses which to keep
   - Can merge manually

3. **Auto-Merge** (future)
   - CRDTs or operational transform
   - Intelligent merging

### Offline Support

- All files available offline
- Changes queued when offline
- Sync when connection restored
- Visual indicators for sync status

## 🔐 Security

- **Encrypted credentials** - Auth tokens stored securely
- **File permissions** - Respects OS file permissions
- **HTTPS only** - All API calls encrypted
- **No file scanning** - Only watches specified folder
- **User consent** - Explicit folder selection required

## 🎨 User Interface

### System Tray Menu

```
┌──────────────────────────┐
│ ⚙️  Plotta Sync          │
├──────────────────────────┤
│ ✅ Synced (2 seconds ago)│
│ 📊 3 projects, 47 notes  │
├──────────────────────────┤
│ 📁 Open Sync Folder      │
│ 🌐 Open Web App          │
│ ⚙️  Preferences...       │
│ 🔄 Sync Now              │
│ 📋 View Conflicts (0)    │
├──────────────────────────┤
│ 🚪 Sign Out              │
│ ❌ Quit                  │
└──────────────────────────┘
```

### Preferences Window

- Sync folder location
- Auto-start on login
- Sync interval
- Conflict resolution strategy
- Ignored file patterns
- Bandwidth limits

## 📊 Sync Status

### File Status Icons (macOS Finder)

- ✅ Synced
- 🔄 Syncing
- ⚠️ Conflict
- ❌ Error
- 📴 Offline

### Status Bar

```
┌────────────────────────────────────┐
│ Plotta Sync - Last synced 2m ago   │
│ ▓▓▓▓▓░░░░░ Uploading (50%)        │
└────────────────────────────────────┘
```

## 🧪 Testing Strategy

### Unit Tests
- File parsing/generation
- Conflict detection logic
- Metadata extraction

### Integration Tests
- File watcher events
- Database sync operations
- Real-time updates

### E2E Tests
- Create file → appears in DB
- Edit on web → updates file
- Conflict scenarios

## 📦 Distribution

### macOS
- DMG installer
- Code signed
- Notarized for Gatekeeper
- Auto-updates via Squirrel

### Windows
- NSIS installer
- Code signed
- Auto-updates

### Linux (future)
- AppImage
- Snap package
- Debian package

## 🚧 Known Limitations

1. **Large Files** - Max 10MB per file
2. **File Count** - Optimal < 10,000 files
3. **Real-time** - 1-2 second delay
4. **Sync Conflicts** - Manual resolution required
5. **Offline Changes** - Max 7 days buffering

## 🔮 Future Enhancements

### Phase 2
- [ ] Mobile file access (iOS Files app)
- [ ] Version history per file
- [ ] File attachments (images, PDFs)
- [ ] Advanced search in files
- [ ] Git integration

### Phase 3
- [ ] Multi-folder support
- [ ] Selective sync
- [ ] Shared folders with permissions
- [ ] Web-based file browser
- [ ] API for developers

## 🆘 Troubleshooting

### Sync Not Working

1. Check internet connection
2. Verify folder permissions
3. Check logs: `~/Library/Logs/Plotta Sync/`
4. Restart app from system tray

### Files Not Appearing

1. Check frontmatter format
2. Ensure `.md` extension
3. Check for file name conflicts
4. Verify project folder structure

### Conflicts

1. Open Conflicts window
2. Review both versions
3. Choose version or merge
4. Save resolution

## 📞 Support

- 📧 Email: support@plotta.io
- 💬 Discord: [Join our community](#)
- 🐛 Issues: [GitHub Issues](https://github.com/daniellauding/plotta-sync/issues)
- 📖 Docs: [Full Documentation](#)

## 🤝 Contributing

We welcome contributions!

1. Fork the repository
2. Create feature branch
3. Make your changes
4. Add tests
5. Submit pull request

## 📄 License

MIT License - See LICENSE file

---

**Made with ❤️ by the Plotta team**

## Quick Links

- 🌐 [Web App](https://www.plotta.io)
- 🖥️ [Desktop App](https://github.com/daniellauding/plotta-desktop)
- 📱 [Mobile App](https://github.com/daniellauding/plotta-mob)
- 📁 [Sync Client](https://github.com/daniellauding/plotta-sync) (this repo)
