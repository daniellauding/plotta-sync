/**
 * Sync Engine - Orchestrates bidirectional sync between files and database
 */

import fs from 'fs/promises';
import path from 'path';
import { EventEmitter } from 'events';
import { getSupabaseClient } from '../shared/supabase';
import { getConfig, updateLastSyncTime } from '../shared/config';
import { StickyRow, ProjectRow, SyncStatus, Conflict } from '../shared/types';
import { MarkdownConverter } from './markdownConverter';
import { SyncLock } from './syncLock';
import { FileWatcher, FileChangeEvent, FolderChangeEvent } from './fileWatcher';

export class SyncEngine extends EventEmitter {
  private converter: MarkdownConverter;
  private syncLock: SyncLock;
  private fileWatcher: FileWatcher;
  private userId: string | null = null;
  private projectCache = new Map<string, ProjectRow>(); // name -> project
  private conflicts: Conflict[] = [];
  private status: SyncStatus = 'idle';
  private realtimeChannels: any[] = [];

  constructor() {
    super();
    this.converter = new MarkdownConverter();
    this.syncLock = new SyncLock(1000);
    this.fileWatcher = new FileWatcher(getConfig().syncFolderPath, this.syncLock);

    // Set up file watcher event handlers
    this.fileWatcher.on('fileChange', (event: FileChangeEvent) => {
      this.handleFileChange(event);
    });

    this.fileWatcher.on('folderChange', (event: FolderChangeEvent) => {
      this.handleFolderChange(event);
    });

    this.fileWatcher.on('error', (error: Error) => {
      console.error('File watcher error:', error);
      this.setStatus('error');
    });
  }

  /**
   * Initialize sync engine with user ID
   */
  async initialize(userId: string): Promise<void> {
    this.userId = userId;
    console.log(`Initializing sync engine for user: ${userId}`);

    // Load user's projects
    await this.loadProjects();

    // Start file watcher
    await this.fileWatcher.start();

    // Perform initial sync
    await this.performInitialSync();

    // Set up real-time subscriptions
    this.setupRealtimeSubscriptions();

    this.setStatus('synced');
  }

  /**
   * Stop sync engine
   */
  async stop(): Promise<void> {
    // Stop file watcher
    await this.fileWatcher.stop();

    // Remove real-time subscriptions
    const supabase = getSupabaseClient();
    for (const channel of this.realtimeChannels) {
      supabase.removeChannel(channel);
    }
    this.realtimeChannels = [];

    // Clear locks
    this.syncLock.clear();

    this.setStatus('idle');
    console.log('Sync engine stopped');
  }

  /**
   * Load user's projects from database
   */
  private async loadProjects(): Promise<void> {
    const supabase = getSupabaseClient();

    // Get projects where user is owner or member
    const { data: ownedProjects } = await supabase
      .from('projects')
      .select('*')
      .eq('owner_id', this.userId);

    const { data: memberProjects } = await supabase
      .from('project_members')
      .select('project_id, projects(*)')
      .eq('user_id', this.userId);

    // Combine and deduplicate
    const allProjects = [
      ...(ownedProjects || []),
      ...(memberProjects || []).map((m: any) => m.projects).filter(Boolean),
    ];

    // Cache by name for folder matching
    this.projectCache.clear();
    for (const project of allProjects) {
      this.projectCache.set(project.name, project);
    }

    console.log(`Loaded ${this.projectCache.size} projects`);
  }

  /**
   * Perform initial sync - download all stickies to files
   */
  private async performInitialSync(): Promise<void> {
    this.setStatus('syncing');
    console.log('Starting initial sync...');

    const config = getConfig();
    const supabase = getSupabaseClient();

    for (const [projectName, project] of this.projectCache) {
      // Create project folder if it doesn't exist
      const projectPath = path.join(config.syncFolderPath, projectName);
      await fs.mkdir(projectPath, { recursive: true });

      // Create .plotta metadata folder
      const metadataPath = path.join(projectPath, '.plotta');
      await fs.mkdir(metadataPath, { recursive: true });

      // Load stickies for this project
      const { data: stickies, error } = await supabase
        .from('stickies')
        .select('*')
        .eq('project_id', project.id);

      if (error) {
        console.error(`Error loading stickies for ${projectName}:`, error);
        continue;
      }

      // Load tags for this project
      const { data: tags } = await supabase
        .from('tags')
        .select('*')
        .eq('project_id', project.id);

      // Save tags cache
      if (tags && tags.length > 0) {
        const tagsCache: Record<string, { name: string; color: string }> = {};
        for (const tag of tags) {
          tagsCache[tag.id] = { name: tag.name, color: tag.color };
        }
        await fs.writeFile(
          path.join(metadataPath, 'tags.json'),
          JSON.stringify({ projectId: project.id, lastUpdated: new Date().toISOString(), tags: tagsCache }, null, 2)
        );
      }

      // Load sticky_tags for all stickies
      const stickyIds = (stickies || []).map((s) => s.id);
      const { data: stickyTags } = stickyIds.length > 0
        ? await supabase.from('sticky_tags').select('*').in('sticky_id', stickyIds)
        : { data: [] };

      // Build map of sticky_id -> tag_ids
      const tagMap = new Map<string, string[]>();
      for (const st of stickyTags || []) {
        if (!tagMap.has(st.sticky_id)) {
          tagMap.set(st.sticky_id, []);
        }
        tagMap.get(st.sticky_id)!.push(st.tag_id);
      }

      // Write each sticky to a file
      for (const sticky of stickies || []) {
        const filePath = path.join(projectPath, `${sticky.id}.md`);
        const tagIds = tagMap.get(sticky.id) || [];

        this.syncLock.startWriting(filePath);
        try {
          const content = this.converter.stickyToFile(sticky, tagIds);
          await fs.writeFile(filePath, content, 'utf-8');
        } finally {
          this.syncLock.finishWriting(filePath);
        }
      }

      console.log(`Synced ${stickies?.length || 0} stickies to ${projectName}`);
    }

    updateLastSyncTime();
    console.log('Initial sync complete');
  }

  /**
   * Set up real-time subscriptions for all projects
   */
  private setupRealtimeSubscriptions(): void {
    const supabase = getSupabaseClient();

    for (const [projectName, project] of this.projectCache) {
      const channel = supabase
        .channel(`sync-stickies-${project.id}`)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'stickies',
            filter: `project_id=eq.${project.id}`,
          },
          (payload) => {
            this.handleRealtimeChange(projectName, project.id, payload);
          }
        )
        .subscribe();

      this.realtimeChannels.push(channel);
    }

    console.log(`Set up ${this.realtimeChannels.length} real-time subscriptions`);
  }

  /**
   * Handle real-time change from database
   */
  private async handleRealtimeChange(
    projectName: string,
    projectId: string,
    payload: any
  ): Promise<void> {
    const config = getConfig();
    const projectPath = path.join(config.syncFolderPath, projectName);

    if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
      const sticky = payload.new as StickyRow;
      const filePath = path.join(projectPath, `${sticky.id}.md`);

      // Check for conflict
      if (payload.eventType === 'UPDATE') {
        const hasConflict = await this.checkConflict(filePath, sticky);
        if (hasConflict) {
          console.log(`Conflict detected for ${sticky.id}`);
          return; // Don't overwrite, conflict is stored
        }
      }

      // Write to file
      this.syncLock.startWriting(filePath);
      try {
        // TODO: Fetch tags for this sticky
        const content = this.converter.stickyToFile(sticky, []);
        await fs.writeFile(filePath, content, 'utf-8');
        console.log(`Real-time: wrote ${sticky.id} to file`);
      } catch (error) {
        console.error('Error writing file from real-time:', error);
      } finally {
        this.syncLock.finishWriting(filePath);
      }
    } else if (payload.eventType === 'DELETE') {
      const oldSticky = payload.old as StickyRow;
      const filePath = path.join(projectPath, `${oldSticky.id}.md`);

      this.syncLock.startWriting(filePath);
      try {
        await fs.unlink(filePath);
        console.log(`Real-time: deleted ${oldSticky.id}`);
      } catch (error) {
        // File might not exist, that's ok
      } finally {
        this.syncLock.finishWriting(filePath);
      }
    }
  }

  /**
   * Handle file change from file watcher
   */
  private async handleFileChange(event: FileChangeEvent): Promise<void> {
    const { type, filePath, projectFolder } = event;

    // Get project from cache
    const project = this.projectCache.get(projectFolder);
    if (!project) {
      console.log(`Unknown project folder: ${projectFolder}, skipping sync`);
      return;
    }

    this.setStatus('syncing');

    try {
      if (type === 'unlink') {
        await this.syncDeleteToDatabase(filePath);
      } else {
        await this.syncFileToDatabase(filePath, project.id, type === 'add');
      }
      this.setStatus('synced');
    } catch (error) {
      console.error('Error syncing file change:', error);
      this.setStatus('error');
    }
  }

  /**
   * Sync a file to the database
   */
  private async syncFileToDatabase(
    filePath: string,
    projectId: string,
    isNew: boolean
  ): Promise<void> {
    const supabase = getSupabaseClient();

    // Read file content
    const content = await fs.readFile(filePath, 'utf-8');
    const sticky = this.converter.fileToSticky(content, filePath);

    if (!sticky) {
      console.error('Failed to parse sticky from file:', filePath);
      return;
    }

    // Ensure required fields
    sticky.project_id = projectId;
    sticky.user_id = this.userId!;
    sticky.updated_at = new Date().toISOString();

    if (isNew && !sticky.created_at) {
      sticky.created_at = new Date().toISOString();
    }

    // Check if sticky exists in database
    const { data: existing } = await supabase
      .from('stickies')
      .select('id')
      .eq('id', sticky.id)
      .single();

    if (existing) {
      // Update existing
      const { error } = await supabase
        .from('stickies')
        .update(sticky)
        .eq('id', sticky.id);

      if (error) throw error;
      console.log(`Updated sticky in DB: ${sticky.id}`);
    } else {
      // Insert new
      const { error } = await supabase.from('stickies').insert(sticky);

      if (error) throw error;
      console.log(`Created sticky in DB: ${sticky.id}`);
    }

    updateLastSyncTime();
  }

  /**
   * Sync file deletion to database
   */
  private async syncDeleteToDatabase(filePath: string): Promise<void> {
    const filename = path.basename(filePath, '.md');
    const stickyId = this.converter.extractUuidFromFilename(filename);

    if (!stickyId) {
      console.log('Cannot extract sticky ID from filename:', filename);
      return;
    }

    const supabase = getSupabaseClient();
    const { error } = await supabase.from('stickies').delete().eq('id', stickyId);

    if (error) throw error;
    console.log(`Deleted sticky from DB: ${stickyId}`);

    updateLastSyncTime();
  }

  /**
   * Handle folder change (project added/removed)
   */
  private async handleFolderChange(event: FolderChangeEvent): Promise<void> {
    const { type, folderPath, folderName } = event;

    if (type === 'addDir') {
      // Check if this folder matches an existing project
      const existingProject = this.projectCache.get(folderName);
      if (existingProject) {
        console.log(`Folder ${folderName} matches existing project`);
        return;
      }

      // Create new project in database
      const supabase = getSupabaseClient();
      const { data: newProject, error } = await supabase
        .from('projects')
        .insert({
          name: folderName,
          owner_id: this.userId,
          visibility: 'private',
        })
        .select()
        .single();

      if (error) {
        console.error('Error creating project:', error);
        return;
      }

      // Add to cache
      this.projectCache.set(folderName, newProject);
      console.log(`Created new project: ${folderName}`);

      // Set up real-time for new project
      const channel = getSupabaseClient()
        .channel(`sync-stickies-${newProject.id}`)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'stickies',
            filter: `project_id=eq.${newProject.id}`,
          },
          (payload) => {
            this.handleRealtimeChange(folderName, newProject.id, payload);
          }
        )
        .subscribe();

      this.realtimeChannels.push(channel);
    }

    // Note: We don't delete projects when folders are removed
    // That could be too destructive - just stop syncing
  }

  /**
   * Check for conflict between local file and remote sticky
   */
  private async checkConflict(filePath: string, remoteSticky: StickyRow): Promise<boolean> {
    try {
      const content = await fs.readFile(filePath, 'utf-8');
      const localSticky = this.converter.fileToSticky(content, filePath);

      if (!localSticky) return false;

      // Compare timestamps
      const localUpdated = new Date(localSticky.updated_at);
      const remoteUpdated = new Date(remoteSticky.updated_at);

      // Get file modification time
      const stats = await fs.stat(filePath);
      const fileModified = stats.mtime;

      // If file was modified after remote update, it's a conflict
      if (fileModified > remoteUpdated && localUpdated > remoteUpdated) {
        // Store conflict
        this.conflicts.push({
          id: remoteSticky.id,
          filePath,
          localSticky,
          remoteSticky,
          detectedAt: new Date(),
        });

        this.setStatus('conflict');
        this.emit('conflict', this.conflicts[this.conflicts.length - 1]);
        return true;
      }

      return false;
    } catch (error) {
      // File might not exist, no conflict
      return false;
    }
  }

  /**
   * Resolve conflict by keeping local version
   */
  async resolveKeepLocal(conflictId: string): Promise<void> {
    const conflict = this.conflicts.find((c) => c.id === conflictId);
    if (!conflict) return;

    const supabase = getSupabaseClient();
    await supabase.from('stickies').update(conflict.localSticky).eq('id', conflictId);

    this.conflicts = this.conflicts.filter((c) => c.id !== conflictId);
    if (this.conflicts.length === 0) {
      this.setStatus('synced');
    }
  }

  /**
   * Resolve conflict by keeping remote version
   */
  async resolveKeepRemote(conflictId: string): Promise<void> {
    const conflict = this.conflicts.find((c) => c.id === conflictId);
    if (!conflict) return;

    // Write remote version to file
    this.syncLock.startWriting(conflict.filePath);
    try {
      const content = this.converter.stickyToFile(conflict.remoteSticky, []);
      await fs.writeFile(conflict.filePath, content, 'utf-8');
    } finally {
      this.syncLock.finishWriting(conflict.filePath);
    }

    this.conflicts = this.conflicts.filter((c) => c.id !== conflictId);
    if (this.conflicts.length === 0) {
      this.setStatus('synced');
    }
  }

  /**
   * Get current conflicts
   */
  getConflicts(): Conflict[] {
    return [...this.conflicts];
  }

  /**
   * Get current sync status
   */
  getStatus(): SyncStatus {
    return this.status;
  }

  /**
   * Set sync status and emit event
   */
  private setStatus(status: SyncStatus): void {
    this.status = status;
    this.emit('statusChange', status);
  }

  /**
   * Force a full re-sync
   */
  async forceSync(): Promise<void> {
    await this.performInitialSync();
  }

  /**
   * Get sync folder path
   */
  getSyncFolderPath(): string {
    return getConfig().syncFolderPath;
  }
}
