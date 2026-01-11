/**
 * Markdown Converter - Converts between markdown files and Sticky objects
 *
 * File format:
 * - Filename: {uuid}.md
 * - Content: YAML frontmatter + markdown body
 */

import matter from 'gray-matter';
import path from 'path';
import { StickyRow, StickyFrontmatter } from '../shared/types';

export class MarkdownConverter {
  /**
   * Convert markdown file content to a StickyRow object
   */
  fileToSticky(fileContent: string, filePath: string): StickyRow | null {
    try {
      const { data, content } = matter(fileContent);
      const frontmatter = data as Partial<StickyFrontmatter>;

      // Extract ID from filename if not in frontmatter
      const filename = path.basename(filePath, '.md');
      const id = frontmatter.id || this.extractUuidFromFilename(filename);

      if (!id) {
        console.error('No valid ID found for file:', filePath);
        return null;
      }

      // Build sticky object with defaults
      const sticky: StickyRow = {
        id,
        title: frontmatter.title || filename,
        content: content.trim() || null,
        color: frontmatter.color || '#fef08a', // Default yellow
        x: frontmatter.x ?? 100,
        y: frontmatter.y ?? 100,
        width: frontmatter.width ?? 300,
        height: frontmatter.height ?? 200,
        z_index: frontmatter.z_index ?? 0,
        is_locked: frontmatter.is_locked ?? false,
        is_hidden: frontmatter.is_hidden ?? false,
        is_pinned: frontmatter.is_pinned ?? false,
        project_id: frontmatter.project_id || '',
        user_id: frontmatter.user_id || '',
        group_id: frontmatter.group_id || null,
        created_at: frontmatter.created_at || new Date().toISOString(),
        updated_at: new Date().toISOString(), // Always update on file change
        priority: this.validatePriority(frontmatter.priority),
        due_date: frontmatter.due_date || null,
        status: this.validateStatus(frontmatter.status),
        assignees: frontmatter.assignees || null,
        impact: frontmatter.impact || null,
        duration: frontmatter.duration || null,
        created_by: frontmatter.created_by || null,
      };

      return sticky;
    } catch (error) {
      console.error('Error parsing markdown file:', filePath, error);
      return null;
    }
  }

  /**
   * Convert a StickyRow object to markdown file content
   */
  stickyToFile(sticky: StickyRow, tagIds: string[] = []): string {
    const frontmatter: StickyFrontmatter = {
      id: sticky.id,
      title: sticky.title,
      color: sticky.color,
      x: sticky.x,
      y: sticky.y,
      width: sticky.width,
      height: sticky.height,
      z_index: sticky.z_index,
      is_locked: sticky.is_locked,
      is_hidden: sticky.is_hidden,
      is_pinned: sticky.is_pinned,
      project_id: sticky.project_id,
      user_id: sticky.user_id,
      group_id: sticky.group_id,
      priority: sticky.priority,
      due_date: sticky.due_date,
      status: sticky.status,
      assignees: sticky.assignees,
      impact: sticky.impact,
      duration: sticky.duration,
      created_by: sticky.created_by,
      created_at: sticky.created_at,
      updated_at: sticky.updated_at,
      tags: tagIds,
    };

    // Use gray-matter to stringify
    const markdown = matter.stringify(sticky.content || '', frontmatter);
    return markdown;
  }

  /**
   * Extract UUID from filename
   * Expected format: xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx.md
   */
  extractUuidFromFilename(filename: string): string | null {
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const cleanName = filename.replace('.md', '');
    return uuidRegex.test(cleanName) ? cleanName : null;
  }

  /**
   * Generate filename for a sticky
   */
  getFilename(sticky: StickyRow): string {
    return `${sticky.id}.md`;
  }

  /**
   * Validate priority value
   */
  private validatePriority(value: unknown): StickyRow['priority'] {
    const valid = ['low', 'medium', 'high', 'critical'];
    if (typeof value === 'string' && valid.includes(value)) {
      return value as StickyRow['priority'];
    }
    return null;
  }

  /**
   * Validate status value
   */
  private validateStatus(value: unknown): StickyRow['status'] {
    const valid = ['todo', 'in_progress', 'in_review', 'done', 'blocked', 'on_hold'];
    if (typeof value === 'string' && valid.includes(value)) {
      return value as StickyRow['status'];
    }
    return null;
  }
}
