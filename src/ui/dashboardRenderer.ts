import { LogseqService } from '../services/logseqService';
import { TaskWatcher } from '../services/taskWatcher';
import { ProjectTask } from '../types';
import { MindmapViewer } from './mindmap';
import { SummaryTable } from './summaryTable';
import { GanttChart } from './ganttChart';
import { QuickCaptureModal } from './quickCaptureModal';
import { ICONS } from './icons';

export type DashboardLayoutMode = 'TABS' | 'STACKED';
export type DashboardTab = 'TABLE' | 'MINDMAP' | 'GANTT';

const getHostDoc = (): Document | null => {
  try {
    return window.parent?.document || document;
  } catch {
    return null;
  }
};

const getDocEl = <T extends Element>(id: string): T | null =>
  (getHostDoc()?.getElementById(id) as T | null) ?? null;

export class DashboardRenderer {
  private static instance: DashboardRenderer;
  private logseqService = LogseqService.getInstance();
  private container: HTMLElement | null = null;
  private summaryTable: SummaryTable | null = null;
  private mindmapViewer: MindmapViewer | null = null;
  private ganttChart: GanttChart | null = null;
  private modalKeyHandler: ((e: KeyboardEvent) => void) | null = null;
  private tasks: ProjectTask[] = [];
  private activeSlots = new Set<string>();
  private slotIntervals = new Map<string, ReturnType<typeof setInterval>>();

  private layoutMode: DashboardLayoutMode = 'TABS';
  private modalTab: DashboardTab = 'TABLE';
  private modalProject: string = 'ALL';
  private slotTabs = new Map<string, DashboardTab>();
  private slotProjects = new Map<string, string>();

  private macroSummaryTables = new Map<string, SummaryTable>();
  private macroMindmapViewers = new Map<string, MindmapViewer>();
  private macroGanttCharts = new Map<string, GanttChart>();

  private constructor() {
    try {
      const saved = localStorage.getItem('ptf_dashboard_layout');
      if (saved === 'TABS' || saved === 'STACKED') {
        this.layoutMode = saved;
      }
    } catch {}
  }

  public static getInstance(): DashboardRenderer {
    if (!DashboardRenderer.instance) {
      DashboardRenderer.instance = new DashboardRenderer();
    }
    return DashboardRenderer.instance;
  }

  private setLayoutMode(mode: DashboardLayoutMode): void {
    this.layoutMode = mode;
    try {
      localStorage.setItem('ptf_dashboard_layout', mode);
    } catch {}
  }

  public recordSlot(slot: string): void {
    this.activeSlots.add(slot);
  }

  public async refreshAllSlots(preloadedTasks?: ProjectTask[]): Promise<void> {
    TaskWatcher.getInstance().cancelPendingRefresh();
    if (this.activeSlots.size === 0 && !this.summaryTable) return;

    this.tasks = preloadedTasks ?? (await this.logseqService.fetchTasksForDashboard());
    const doc = getHostDoc();

    if (doc) {
      for (const slot of Array.from(this.activeSlots)) {
        const slotEl = doc.getElementById(slot) || doc.querySelector(`[data-slot-id="${slot}"]`) || doc.querySelector(`[id*="${slot}"]`);
        if (!slotEl) {
          const prevInterval = this.slotIntervals.get(slot);
          if (prevInterval) {
            clearInterval(prevInterval);
            this.slotIntervals.delete(slot);
          }
          this.activeSlots.delete(slot);
          this.macroMindmapViewers.get(slot)?.destroy();
          this.macroGanttCharts.get(slot)?.destroy();
          this.macroSummaryTables.delete(slot);
          this.macroMindmapViewers.delete(slot);
          this.macroGanttCharts.delete(slot);
          this.slotTabs.delete(slot);
          this.slotProjects.delete(slot);
          continue;
        }

        const table = this.macroSummaryTables.get(slot);
        const mm = this.macroMindmapViewers.get(slot);
        const gantt = this.macroGanttCharts.get(slot);

        if (table) table.setTasks(this.tasks);
        if (mm) mm.setTasks(this.tasks);
        if (gantt) gantt.setTasks(this.tasks);

        const countEl = doc.getElementById(`ptf-macro-count-${slot}`);
        if (countEl) countEl.textContent = `${this.tasks.length} tasks`;

        if (!table && !mm && !gantt && !this.slotIntervals.has(slot)) {
          await this.renderMacroSlot(slot);
        }
      }
    }

    if (this.container && this.summaryTable && this.mindmapViewer) {
      this.summaryTable.setTasks(this.tasks);
      this.mindmapViewer.setTasks(this.tasks);
      if (this.ganttChart) {
        this.ganttChart.setTasks(this.tasks);
      }
      const countEl = this.container.querySelector('#ptf-modal-task-count');
      if (countEl) {
        countEl.textContent = `${this.tasks.length} tasks`;
      }
    }
  }

  /**
   * Constrain host Logseq block containers to prevent overflowing on the right
   */
  private constrainHostSlot(slot: string): void {
    const doc = getHostDoc();
    if (!doc) return;
    const slotEl =
      doc.getElementById(slot) ||
      (doc.querySelector(`[data-slot-id="${slot}"]`) as HTMLElement | null) ||
      (doc.querySelector(`[id*="${slot}"]`) as HTMLElement | null);
    if (!slotEl) return;

    slotEl.style.setProperty('display', 'block', 'important');
    slotEl.style.setProperty('width', '100%', 'important');
    slotEl.style.setProperty('max-width', '100%', 'important');
    slotEl.style.setProperty('min-width', '0', 'important');
    slotEl.style.setProperty('overflow', 'hidden', 'important');
    slotEl.style.setProperty('box-sizing', 'border-box', 'important');

    let p = slotEl.parentElement;
    while (p && !p.classList.contains('page') && !p.classList.contains('cp__sidebar-main-content')) {
      p.style.setProperty('min-width', '0', 'important');
      p.style.setProperty('max-width', '100%', 'important');
      p.style.setProperty('box-sizing', 'border-box', 'important');

      if (p.classList.contains('block-content-wrapper')) {
        p.style.setProperty('flex', '1 1 0%', 'important');
        p.style.setProperty('min-width', '0', 'important');
        p.style.setProperty('width', '100%', 'important');
        p.style.setProperty('overflow', 'hidden', 'important');
      } else if (p.classList.contains('macro') || p.classList.contains('block-content') || p.classList.contains('macro-renderer')) {
        p.style.setProperty('display', 'block', 'important');
        p.style.setProperty('width', '100%', 'important');
        p.style.setProperty('overflow', 'hidden', 'important');
      } else if (p.classList.contains('ls-block')) {
        p.style.setProperty('overflow', 'hidden', 'important');
        break;
      }
      p = p.parentElement;
    }
  }

  private applyLayoutVisibility(
    rootEl: ParentNode,
    tableMount: HTMLElement | null,
    mmMount: HTMLElement | null,
    ganttMount: HTMLElement | null,
    activeTab: DashboardTab
  ): void {
    const isTabs = this.layoutMode === 'TABS';
    const tabsBar = rootEl.querySelector('.ptf-tabs-bar') as HTMLElement | null;
    if (tabsBar) tabsBar.style.display = isTabs ? 'flex' : 'none';

    rootEl.querySelectorAll('.ptf-section-divider').forEach((div) => {
      (div as HTMLElement).style.display = isTabs ? 'none' : 'flex';
    });

    if (tableMount) {
      tableMount.style.display = !isTabs || activeTab === 'TABLE' ? 'block' : 'none';
    }
    if (mmMount) {
      mmMount.style.display = !isTabs || activeTab === 'MINDMAP' ? 'block' : 'none';
    }
    if (ganttMount) {
      ganttMount.style.display = !isTabs || activeTab === 'GANTT' ? 'block' : 'none';
    }

    rootEl.querySelectorAll('.ptf-tab-btn').forEach((btn) => {
      const t = (btn as HTMLElement).dataset.tab as DashboardTab;
      if (t === activeTab) btn.classList.add('active');
      else btn.classList.remove('active');
    });

    const toggleBtn = rootEl.querySelector('.ptf-layout-toggle') as HTMLElement | null;
    if (toggleBtn) {
      toggleBtn.textContent = isTabs ? 'Stacked View' : 'Tabbed View';
      toggleBtn.title = isTabs ? 'Show all sections stacked vertically' : 'Switch to tabbed view';
    }
  }

  /**
   * Render the in-page macro renderer slot for {{renderer :project-dashboard}}
   */
  public async renderMacroSlot(slot: string): Promise<void> {
    this.recordSlot(slot);
    this.macroMindmapViewers.get(slot)?.destroy();
    this.macroGanttCharts.get(slot)?.destroy();
    this.macroSummaryTables.delete(slot);
    this.macroMindmapViewers.delete(slot);
    this.macroGanttCharts.delete(slot);

    this.tasks = await this.logseqService.fetchTasksForDashboard();
    const activeTab = this.slotTabs.get(slot) || 'TABLE';

    const template = `
      <div class="ptf-dashboard-card" id="ptf-macro-card-${slot}">
        <!-- Dashboard Header -->
        <div class="ptf-dashboard-header">
          <div class="ptf-dashboard-title">
            <span class="ptf-header-icon" style="color: var(--ptf-primary);">${ICONS.kanban}</span>
            <span>Interactive Project Flow & Mindmap</span>
            <span class="ptf-task-count" id="ptf-macro-count-${slot}">${this.tasks.length} tasks</span>
          </div>
          <div class="ptf-dashboard-actions">
            <button type="button" class="ptf-btn ptf-btn-secondary ptf-btn-sm ptf-layout-toggle" title="Toggle Tabbed or Stacked layout">
              ${this.layoutMode === 'TABS' ? 'Stacked View' : 'Tabbed View'}
            </button>
            <button class="ptf-btn ptf-btn-primary ptf-btn-sm" data-on-click="openQuickCapture" title="Capture a new task">
              ${ICONS.plus} Quick Task
            </button>
            <button class="ptf-btn ptf-btn-secondary ptf-btn-sm" data-on-click="openDashboardModal" title="Open Fullscreen Interactive Mindmap & Modal">
              ${ICONS.maximize} Modal View
            </button>
            <button class="ptf-btn ptf-btn-secondary ptf-btn-sm" data-on-click="refreshMacroDashboard" data-slot="${slot}" title="Reload tasks and redraw dashboard">
              ${ICONS.refresh} Refresh
            </button>
          </div>
        </div>

        <div class="ptf-tabs-bar" style="display: ${this.layoutMode === 'TABS' ? 'flex' : 'none'};">
          <button type="button" class="ptf-tab-btn ${activeTab === 'TABLE' ? 'active' : ''}" data-tab="TABLE">Summary Table</button>
          <button type="button" class="ptf-tab-btn ${activeTab === 'MINDMAP' ? 'active' : ''}" data-tab="MINDMAP">${ICONS.sitemap} Mindmap</button>
          <button type="button" class="ptf-tab-btn ${activeTab === 'GANTT' ? 'active' : ''}" data-tab="GANTT">${ICONS.calendar} Gantt Schedule</button>
        </div>

        <div style="display: flex; flex-direction: column; background: var(--ptf-bg);">
          <!-- Summary Table Section -->
          <div id="ptf-macro-table-${slot}" style="width: 100%; max-width: 100%; min-width: 0; flex-shrink: 0; box-sizing: border-box;"></div>

          <!-- Mindmap Divider -->
          <div class="ptf-section-divider">
            <div class="ptf-section-title">
              <span class="ptf-header-icon" style="color: var(--ptf-primary);">${ICONS.sitemap}</span>
              <span>Interactive Mindmap View (Zoom, Pan & Collapse Nodes)</span>
            </div>
          </div>

          <!-- Mindmap Section -->
          <div id="ptf-macro-mindmap-${slot}" style="height: 480px; min-height: 400px; flex-shrink: 0; width: 100%; max-width: 100%; min-width: 0; position: relative; overflow: hidden; box-sizing: border-box;"></div>

          <!-- Gantt Divider -->
          <div class="ptf-section-divider">
            <div class="ptf-section-title">
              <span class="ptf-header-icon" style="color: var(--ptf-primary);">${ICONS.calendar}</span>
              <span>Project Schedule & Dependencies (Gantt Chart)</span>
            </div>
          </div>

          <!-- Gantt Section -->
          <div id="ptf-macro-gantt-${slot}" style="min-height: 440px; flex-shrink: 0; width: 100%; max-width: 100%; min-width: 0; position: relative; padding: 12px 16px; overflow: hidden; box-sizing: border-box;"></div>
        </div>
      </div>
    `;

    logseq.provideUI({
      key: `ptf-macro-${slot}`,
      slot,
      template,
      reset: true,
    });
    if (!getHostDoc()) return;
    this.constrainHostSlot(slot);

    const existingInterval = this.slotIntervals.get(slot);
    if (existingInterval) {
      clearInterval(existingInterval);
      this.slotIntervals.delete(slot);
    }

    let attempts = 0;
    const interval = setInterval(() => {
      this.constrainHostSlot(slot);
      const cardEl = getDocEl<HTMLElement>(`ptf-macro-card-${slot}`);
      const tableMount = getDocEl<HTMLElement>(`ptf-macro-table-${slot}`);
      const mmMount = getDocEl<HTMLElement>(`ptf-macro-mindmap-${slot}`);
      const ganttMount = getDocEl<HTMLElement>(`ptf-macro-gantt-${slot}`);

      if ((cardEl && tableMount && mmMount && ganttMount) || ++attempts >= 25) {
        clearInterval(interval);
        this.slotIntervals.delete(slot);
        if (!cardEl) return;

        const savedProj = this.slotProjects.get(slot) || 'ALL';
        const syncProject = (source: 'TABLE' | 'MINDMAP' | 'GANTT', project: string) => {
          this.slotProjects.set(slot, project);
          if (source !== 'TABLE') this.macroSummaryTables.get(slot)?.setProjectFilter(project, true);
          if (source !== 'MINDMAP') this.macroMindmapViewers.get(slot)?.setProjectFilter(project, true);
          if (source !== 'GANTT') this.macroGanttCharts.get(slot)?.setProjectFilter(project, true);
        };

        if (tableMount) {
          const table = new SummaryTable(
            tableMount,
            () => this.refreshAllSlots(),
            (proj) => syncProject('TABLE', proj)
          );
          if (savedProj !== 'ALL') table.setProjectFilter(savedProj, true);
          table.setTasks(this.tasks);
          this.macroSummaryTables.set(slot, table);
        }
        if (mmMount) {
          this.macroMindmapViewers.get(slot)?.destroy();
          const mm = new MindmapViewer(
            mmMount,
            () => this.refreshAllSlots(),
            (proj) => syncProject('MINDMAP', proj)
          );
          if (savedProj !== 'ALL') mm.setProjectFilter(savedProj, true);
          mm.setTasks(this.tasks);
          this.macroMindmapViewers.set(slot, mm);
        }
        if (ganttMount) {
          this.macroGanttCharts.get(slot)?.destroy();
          const gantt = new GanttChart(ganttMount, (proj) => syncProject('GANTT', proj));
          if (savedProj !== 'ALL') gantt.setProjectFilter(savedProj, true);
          gantt.setTasks(this.tasks);
          this.macroGanttCharts.set(slot, gantt);
        }

        const currentTab = this.slotTabs.get(slot) || 'TABLE';
        this.applyLayoutVisibility(cardEl, tableMount, mmMount, ganttMount, currentTab);

        cardEl.querySelectorAll('.ptf-tab-btn').forEach((btn) => {
          btn.addEventListener('click', () => {
            const tab = (btn as HTMLElement).dataset.tab as DashboardTab;
            if (!tab) return;
            this.slotTabs.set(slot, tab);
            this.applyLayoutVisibility(cardEl, tableMount, mmMount, ganttMount, tab);
            if (tab === 'MINDMAP') this.macroMindmapViewers.get(slot)?.refreshViewport();
            if (tab === 'GANTT') this.macroGanttCharts.get(slot)?.render();
          });
        });

        cardEl.querySelector('.ptf-layout-toggle')?.addEventListener('click', () => {
          const nextMode: DashboardLayoutMode = this.layoutMode === 'TABS' ? 'STACKED' : 'TABS';
          this.setLayoutMode(nextMode);
          const tab = this.slotTabs.get(slot) || 'TABLE';
          this.applyLayoutVisibility(cardEl, tableMount, mmMount, ganttMount, tab);
          if (nextMode === 'STACKED' || tab === 'MINDMAP') {
            this.macroMindmapViewers.get(slot)?.refreshViewport();
          }
          if (nextMode === 'STACKED' || tab === 'GANTT') {
            this.macroGanttCharts.get(slot)?.render();
          }
        });
      }
    }, 40);
    this.slotIntervals.set(slot, interval);
  }

  public closeModal(hideUI = true): void {
    if (this.modalKeyHandler) {
      window.removeEventListener('keydown', this.modalKeyHandler);
      this.modalKeyHandler = null;
    }
    this.mindmapViewer?.destroy();
    this.mindmapViewer = null;
    this.ganttChart?.destroy();
    this.ganttChart = null;
    this.summaryTable = null;
    if (this.container) {
      this.container.innerHTML = '';
    }
    if (hideUI) {
      logseq.hideMainUI();
    }
  }

  /**
   * Mount and show the interactive modal dashboard with zoom, pan, and collapsible tree
   */
  public async openFullDashboard(container: HTMLElement): Promise<void> {
    this.closeModal(false);
    this.container = container;
    this.tasks = await this.logseqService.fetchTasksForDashboard();

    this.container.innerHTML = `
      <div class="ptf-modal-overlay" id="ptf-dashboard-overlay">
        <div class="ptf-modal-card" style="max-width: 980px; width: 94vw; max-height: 92vh; display: flex; flex-direction: column;">
          <div class="ptf-modal-header">
            <div style="display: flex; align-items: center; gap: 10px;">
              <span class="ptf-header-icon" style="color: var(--ptf-primary);">${ICONS.kanban}</span>
              <h3>Interactive Project Flow & Mindmap</h3>
              <span class="ptf-task-count" id="ptf-modal-task-count">${this.tasks.length} tasks</span>
            </div>
            <div style="display: flex; align-items: center; gap: 8px;">
              <button type="button" class="ptf-btn ptf-btn-secondary ptf-btn-sm ptf-layout-toggle" title="Toggle Tabbed or Stacked layout">
                ${this.layoutMode === 'TABS' ? 'Stacked View' : 'Tabbed View'}
              </button>
              <button type="button" class="ptf-btn ptf-btn-primary ptf-btn-sm" id="ptf-btn-quick-task-modal">${ICONS.plus} Quick Task</button>
              <button class="ptf-btn ptf-btn-secondary ptf-btn-sm" id="ptf-btn-refresh-modal">${ICONS.refresh} Refresh</button>
              <button class="ptf-modal-close" id="ptf-btn-close-dash" title="Close">&times;</button>
            </div>
          </div>

          <div class="ptf-tabs-bar" style="display: ${this.layoutMode === 'TABS' ? 'flex' : 'none'};">
            <button type="button" class="ptf-tab-btn ${this.modalTab === 'TABLE' ? 'active' : ''}" data-tab="TABLE">Summary Table</button>
            <button type="button" class="ptf-tab-btn ${this.modalTab === 'MINDMAP' ? 'active' : ''}" data-tab="MINDMAP">${ICONS.sitemap} Mindmap</button>
            <button type="button" class="ptf-tab-btn ${this.modalTab === 'GANTT' ? 'active' : ''}" data-tab="GANTT">${ICONS.calendar} Gantt Schedule</button>
          </div>

          <div style="flex: 1; overflow-y: auto; display: flex; flex-direction: column; background: var(--ptf-bg);" id="ptf-dashboard-content">
            <!-- Summary Table Section -->
            <div id="ptf-modal-table-mount" style="width: 100%; max-width: 100%; min-width: 0; flex-shrink: 0; box-sizing: border-box;"></div>

            <!-- Mindmap Divider -->
            <div class="ptf-section-divider">
              <div class="ptf-section-title">
                <span class="ptf-header-icon" style="color: var(--ptf-primary);">${ICONS.sitemap}</span>
                <span>Interactive Mindmap View (Zoom, Pan & Collapse Nodes)</span>
              </div>
            </div>

            <!-- Mindmap Section -->
            <div id="ptf-modal-mindmap-mount" style="height: 480px; min-height: 400px; flex-shrink: 0; width: 100%; max-width: 100%; min-width: 0; position: relative; overflow: hidden; box-sizing: border-box;"></div>

            <!-- Gantt Divider -->
            <div class="ptf-section-divider">
              <div class="ptf-section-title">
                <span class="ptf-header-icon" style="color: var(--ptf-primary);">${ICONS.calendar}</span>
                <span>Project Schedule & Dependencies (Gantt Chart)</span>
              </div>
            </div>

            <!-- Gantt Section -->
            <div id="ptf-modal-gantt-mount" style="min-height: 440px; flex-shrink: 0; width: 100%; max-width: 100%; min-width: 0; position: relative; padding: 12px 16px; overflow: hidden; box-sizing: border-box;"></div>
          </div>
        </div>
      </div>
    `;

    logseq.setMainUIInlineStyle({
      position: 'fixed',
      zIndex: 9999,
      inset: '0',
      width: '100vw',
      height: '100vh',
      border: 'none',
      background: 'transparent',
    });
    logseq.showMainUI();

    const overlay = this.container.querySelector('#ptf-dashboard-overlay') as HTMLElement;
    const closeBtn = this.container.querySelector('#ptf-btn-close-dash') as HTMLElement;
    const tableMount = this.container.querySelector('#ptf-modal-table-mount') as HTMLElement;
    const mindmapMount = this.container.querySelector('#ptf-modal-mindmap-mount') as HTMLElement;
    const ganttMount = this.container.querySelector('#ptf-modal-gantt-mount') as HTMLElement;
    const refreshBtn = this.container.querySelector('#ptf-btn-refresh-modal') as HTMLElement;
    const quickTaskBtn = this.container.querySelector('#ptf-btn-quick-task-modal') as HTMLElement;

    const syncModalProject = (source: 'TABLE' | 'MINDMAP' | 'GANTT', project: string) => {
      this.modalProject = project;
      if (source !== 'TABLE') this.summaryTable?.setProjectFilter(project, true);
      if (source !== 'MINDMAP') this.mindmapViewer?.setProjectFilter(project, true);
      if (source !== 'GANTT') this.ganttChart?.setProjectFilter(project, true);
    };

    this.summaryTable = new SummaryTable(
      tableMount,
      () => this.refreshAllSlots(),
      (proj) => syncModalProject('TABLE', proj)
    );
    if (this.modalProject !== 'ALL') this.summaryTable.setProjectFilter(this.modalProject, true);
    this.summaryTable.setTasks(this.tasks);

    this.mindmapViewer = new MindmapViewer(
      mindmapMount,
      () => this.refreshAllSlots(),
      (proj) => syncModalProject('MINDMAP', proj)
    );
    if (this.modalProject !== 'ALL') this.mindmapViewer.setProjectFilter(this.modalProject, true);
    this.mindmapViewer.setTasks(this.tasks);

    if (ganttMount) {
      this.ganttChart = new GanttChart(ganttMount, (proj) => syncModalProject('GANTT', proj));
      if (this.modalProject !== 'ALL') this.ganttChart.setProjectFilter(this.modalProject, true);
      this.ganttChart.setTasks(this.tasks);
    }

    this.applyLayoutVisibility(overlay, tableMount, mindmapMount, ganttMount, this.modalTab);

    overlay.querySelectorAll('.ptf-tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = (btn as HTMLElement).dataset.tab as DashboardTab;
        if (!tab) return;
        this.modalTab = tab;
        this.applyLayoutVisibility(overlay, tableMount, mindmapMount, ganttMount, tab);
        if (tab === 'MINDMAP') this.mindmapViewer?.refreshViewport();
        if (tab === 'GANTT') this.ganttChart?.render();
      });
    });

    overlay.querySelector('.ptf-layout-toggle')?.addEventListener('click', () => {
      const nextMode: DashboardLayoutMode = this.layoutMode === 'TABS' ? 'STACKED' : 'TABS';
      this.setLayoutMode(nextMode);
      this.applyLayoutVisibility(overlay, tableMount, mindmapMount, ganttMount, this.modalTab);
      if (nextMode === 'STACKED' || this.modalTab === 'MINDMAP') {
        this.mindmapViewer?.refreshViewport();
      }
      if (nextMode === 'STACKED' || this.modalTab === 'GANTT') {
        this.ganttChart?.render();
      }
    });

    quickTaskBtn?.addEventListener('click', async () => {
      await new QuickCaptureModal(container).open();
    });

    const close = () => this.closeModal(true);

    this.modalKeyHandler = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.getElementById('ptf-dependency-modal-overlay')) {
        close();
      }
    };

    closeBtn?.addEventListener('click', close);
    overlay?.addEventListener('click', (e) => {
      if (e.target === overlay) close();
    });

    window.addEventListener('keydown', this.modalKeyHandler);

    refreshBtn?.addEventListener('click', async () => {
      await this.refreshAllSlots();
      logseq.UI.showMsg('Dashboard refreshed', 'success');
    });
  }
}
