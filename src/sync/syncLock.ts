/**
 * Sync Lock - Prevents echo loops and manages write states
 *
 * When we write a file from DB sync, we don't want the file watcher
 * to pick it up and try to sync it back to the DB.
 */

export class SyncLock {
  private writingFiles = new Set<string>();
  private debounceTimers = new Map<string, NodeJS.Timeout>();
  private readonly DEBOUNCE_MS: number;
  private readonly WRITE_IGNORE_MS = 500; // Time to ignore file after we write it

  constructor(debounceMs = 1000) {
    this.DEBOUNCE_MS = debounceMs;
  }

  /**
   * Mark a file as being written by us (DB → file sync)
   * File watcher should ignore changes to this file temporarily
   */
  startWriting(filePath: string): void {
    this.writingFiles.add(filePath);
  }

  /**
   * Mark file write as complete
   * Keep ignoring for a short period to avoid race conditions
   */
  finishWriting(filePath: string): void {
    setTimeout(() => {
      this.writingFiles.delete(filePath);
    }, this.WRITE_IGNORE_MS);
  }

  /**
   * Check if we should ignore this file change
   * Returns true if the change was triggered by our own write
   */
  shouldIgnore(filePath: string): boolean {
    return this.writingFiles.has(filePath);
  }

  /**
   * Debounce rapid file changes
   * Only triggers callback after changes stop for DEBOUNCE_MS
   */
  debounce(filePath: string, callback: () => void): void {
    // Clear existing timer for this file
    const existing = this.debounceTimers.get(filePath);
    if (existing) {
      clearTimeout(existing);
    }

    // Set new timer
    const timer = setTimeout(() => {
      this.debounceTimers.delete(filePath);
      callback();
    }, this.DEBOUNCE_MS);

    this.debounceTimers.set(filePath, timer);
  }

  /**
   * Cancel pending debounce for a file
   */
  cancelDebounce(filePath: string): void {
    const timer = this.debounceTimers.get(filePath);
    if (timer) {
      clearTimeout(timer);
      this.debounceTimers.delete(filePath);
    }
  }

  /**
   * Clear all pending operations
   */
  clear(): void {
    this.writingFiles.clear();
    for (const timer of this.debounceTimers.values()) {
      clearTimeout(timer);
    }
    this.debounceTimers.clear();
  }

  /**
   * Get count of files currently being written
   */
  getWritingCount(): number {
    return this.writingFiles.size;
  }

  /**
   * Get count of pending debounced operations
   */
  getPendingCount(): number {
    return this.debounceTimers.size;
  }
}
