import { DashboardRenderer } from '../ui/dashboardRenderer';
import { LogseqService, cleanTaskTitle, extractProjectName } from './logseqService';

export class TaskWatcher {
  private static instance: TaskWatcher;
  private blockStatusCache = new Map<string, string>();
  private isInitialized = false;
  private isSyncing = false;
  private logseqService = LogseqService.getInstance();
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;

  public static getInstance(): TaskWatcher {
    if (!TaskWatcher.instance) {
      TaskWatcher.instance = new TaskWatcher();
    }
    return TaskWatcher.instance;
  }

  public cancelPendingRefresh(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
  }

  public async init(): Promise<void> {
    if (this.isInitialized) return;
    this.isInitialized = true;

    logseq.DB.onChanged(async ({ blocks }: { blocks: any[] }) => {
      if (!blocks || !Array.isArray(blocks)) return;

      let hasRelevantChange = false;

      for (const block of blocks) {
        if (!block || !block.uuid) continue;
        const uuid = typeof block.uuid === 'string' ? block.uuid : String(block.uuid?.$uuid$ || block.uuid || '');
        if (!uuid) continue;

        const prevMarker = this.blockStatusCache.get(uuid);
        const currentMarker = block.marker;

        if (currentMarker) {
          this.blockStatusCache.set(uuid, currentMarker);
          hasRelevantChange = true;
        } else if (prevMarker) {
          this.blockStatusCache.delete(uuid);
          hasRelevantChange = true;
        }

        if (currentMarker === 'DONE' && prevMarker && prevMarker !== 'DONE') {
          await this.handleTaskCompleted({ ...block, uuid }, prevMarker);
        }
      }

      // Automatically refresh in-page dashboard when tasks change
      if (hasRelevantChange) {
        if (this.debounceTimer) clearTimeout(this.debounceTimer);
        this.debounceTimer = setTimeout(async () => {
          if (this.isSyncing) return;
          this.isSyncing = true;
          try {
            await DashboardRenderer.getInstance().refreshAllSlots();
          } finally {
            this.isSyncing = false;
          }
        }, 400);
      }
    });

    try {
      const initialTasks = await this.logseqService.fetchTasksForDashboard();
      for (const t of initialTasks) {
        if (t.uuid && t.status) {
          this.blockStatusCache.set(t.uuid, t.status);
        }
      }
    } catch (err) {
      console.warn('[ProjectTaskFlow] Error pre-populating task watcher cache:', err);
    }

    console.log('[ProjectTaskFlow] TaskWatcher active.');
  }

  private recentlyCompleted = new Set<string>();

  private async handleTaskCompleted(block: any, prevMarker: string): Promise<void> {
    if (this.recentlyCompleted.has(block.uuid) || this.logseqService.isTaskRecentlyHandled(block.uuid)) return;
    this.recentlyCompleted.add(block.uuid);
    this.logseqService.markTaskHandled(block.uuid);
    setTimeout(() => this.recentlyCompleted.delete(block.uuid), 3000);

    const timestamp = this.logseqService.getTimestamp();

    try {
      await logseq.Editor.upsertBlockProperty(block.uuid, 'completed-at', timestamp);
    } catch (e) {
      console.warn('[ProjectTaskFlow] Failed to set completed-at property on block:', e);
    }

    const priorityCats = this.logseqService.getPriorityCategories();
    const project = extractProjectName(block, priorityCats);
    const title = cleanTaskTitle(block.content || '', priorityCats) || 'Untitled Task';

    if (project !== 'General') {
      await this.logseqService.appendProjectLog(project, {
        timestamp,
        taskTitle: title,
        action: 'COMPLETED',
        details: `Status transitioned from ${prevMarker} to DONE`,
      });
      logseq.UI.showMsg(`Task "${title}" completed and logged in [[${project}]]`, 'success');
    }
  }
}
