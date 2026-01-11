/**
 * Shared types for Plotta Sync
 * These match the actual Supabase database schema from Plotta web app
 */

// Database row types (snake_case to match Supabase)
export interface StickyRow {
  id: string;
  title: string;
  content: string | null;
  color: string;
  x: number;
  y: number;
  width: number;
  height: number;
  z_index: number;
  is_locked: boolean;
  is_hidden: boolean;
  is_pinned: boolean;
  project_id: string;
  user_id: string;
  group_id: string | null;
  created_at: string;
  updated_at: string;
  // Extended fields
  priority: 'low' | 'medium' | 'high' | 'critical' | null;
  due_date: string | null;
  status: 'todo' | 'in_progress' | 'in_review' | 'done' | 'blocked' | 'on_hold' | null;
  assignees: string[] | null;
  impact: number | null;
  duration: number | null;
  created_by: string | null;
}

export interface ProjectRow {
  id: string;
  name: string;
  owner_id: string;
  visibility: string;
  theme_color: string | null;
  background_url: string | null;
  logo_url: string | null;
  password_hash: string | null;
  created_at: string;
  updated_at: string;
}

export interface TagRow {
  id: string;
  name: string;
  color: string;
  project_id: string;
  created_at: string;
}

export interface StickyTagRow {
  sticky_id: string;
  tag_id: string;
}

// Frontmatter type for markdown files
export interface StickyFrontmatter {
  id: string;
  title: string;
  color: string;
  x: number;
  y: number;
  width: number;
  height: number;
  z_index: number;
  is_locked: boolean;
  is_hidden: boolean;
  is_pinned: boolean;
  project_id: string;
  user_id: string;
  group_id: string | null;
  priority: string | null;
  due_date: string | null;
  status: string | null;
  assignees: string[] | null;
  impact: number | null;
  duration: number | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  tags: string[]; // Tag IDs
}

// Sync status types
export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'error' | 'conflict' | 'offline';

export interface FileStatus {
  filePath: string;
  stickyId: string;
  status: SyncStatus;
  lastSynced?: Date;
  error?: string;
}

export interface Conflict {
  id: string;
  filePath: string;
  localSticky: StickyRow;
  remoteSticky: StickyRow;
  detectedAt: Date;
}

// App configuration
export interface AppConfig {
  syncFolderPath: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  autoStart: boolean;
  syncIntervalMs: number;
}

// Auth state
export interface AuthState {
  isAuthenticated: boolean;
  userId: string | null;
  email: string | null;
  accessToken: string | null;
  refreshToken: string | null;
}

// Project manifest (stored in .plotta/manifest.json)
export interface ProjectManifest {
  projectId: string;
  projectName: string;
  lastSynced: string;
  files: {
    [stickyId: string]: {
      filename: string;
      title: string;
      updatedAt: string;
    };
  };
}

// Tags cache (stored in .plotta/tags.json)
export interface TagsCache {
  projectId: string;
  lastUpdated: string;
  tags: {
    [tagId: string]: {
      name: string;
      color: string;
    };
  };
}
