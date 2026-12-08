import { Transformer } from 'markmap-lib';
import { Markmap } from 'markmap-view';
import { ProjectTask } from '../types';
import { LogseqService } from '../services/logseqService';
import { DashboardRenderer } from './dashboardRenderer';
import { DependencyModal } from './dependencyModal';
import { ICONS, escapeHtml } from './icons';
import { exportSvgToPng } from './exportUtils';

export type MindmapLayoutMode = 'TREE' | 'FLAT';

export function sanitizeMindmapText(str: string): string {
  return escapeHtml(str.replace(/\r?\n+/g, ' ').replace(/\s+/g, ' ').trim()).replace(
    /([\\*_`\[\]~])/g,
    '\\$1'
  );
}

export function buildMindmapMarkdown(
  displayTasks: ProjectTask[],
  allTasks: ProjectTask[] = displayTasks,
  layoutMode: MindmapLayoutMode = 'TREE'
): string {
  const projectMap = new Map<string, ProjectTask[]>();
  const titleMap = new Map<string, string>();
  const blockingMap = new Map<string, string[]>();

  for (const t of allTasks) {
    if (t.uuid) {
      titleMap.set(t.uuid.toLowerCase(), t.title);
    }
  }

  for (const t of allTasks) {
    if (Array.isArray(t.dependsOn)) {
      for (const pred of t.dependsOn) {
        const pUuid = String(pred).trim().toLowerCase();
        if (!blockingMap.has(pUuid)) {
          blockingMap.set(pUuid, []);
        }
        blockingMap.get(pUuid)!.push(t.title);
      }
    }
  }

  for (const t of displayTasks) {
    const proj = t.project && t.project !== 'General' ? t.project : 'General Tasks';
    if (!projectMap.has(proj)) {
      projectMap.set(proj, []);
    }
    projectMap.get(proj)!.push(t);
  }

  if (projectMap.size === 0) {
    return '# Projects & Tasks\n## No Tasks Found\n- Use Quick Task to add project tasks';
  }

  const renderTaskLine = (t: ProjectTask, omittedPredUuid?: string): string => {
    const isDone = t.status === 'DONE';
    const isCancelled = t.status === 'CANCELLED';
    const statusLower = t.status.toLowerCase();
    const safeTitle = sanitizeMindmapText(t.title || 'Untitled Task');
    const titleHtml = isCancelled ? `<del>${safeTitle}</del>` : safeTitle;

    const prio = t.priority ? ` <span class="ptf-mm-meta">#${sanitizeMindmapText(t.priority)}</span>` : '';
    const repIcon = t.repeating ? ` 🔁 ${sanitizeMindmapText(t.repeating)}` : '';
    const sched = t.scheduled
      ? ` <span class="ptf-mm-meta">[Scheduled: ${sanitizeMindmapText(t.scheduled)}${repIcon}]</span>`
      : '';
    const dead = t.deadline
      ? ` <span class="ptf-mm-meta">[Due: ${sanitizeMindmapText(t.deadline)}${!t.scheduled ? repIcon : ''}]</span>`
      : '';
    const standaloneRep =
      !t.scheduled && !t.deadline && t.repeating
        ? ` <span class="ptf-mm-meta">[🔁 ${sanitizeMindmapText(t.repeating)}]</span>`
        : '';
    const finished =
      isDone && t.completedAt
        ? ` <span class="ptf-mm-meta">[Completed: ${sanitizeMindmapText(t.completedAt)}]</span>`
        : '';

    const depUuids = (t.dependsOn || [])
      .map((u) => String(u).trim().toLowerCase())
      .filter(Boolean);
    const remainingDepTitles = depUuids
      .filter((u) => u !== omittedPredUuid)
      .map((u) => titleMap.get(u))
      .filter(Boolean) as string[];
    const blocksTitles = blockingMap.get((t.uuid || '').toLowerCase()) || [];

    let depBadge = '';
    if (remainingDepTitles.length > 0) {
      const label = isDone || isCancelled ? 'Depended' : 'Depends';
      depBadge += ` <span style="color: #dd6b20; font-size: 11px;">[↳ ${label}: ${sanitizeMindmapText(remainingDepTitles.join(', '))}]</span>`;
    }
    if (!isDone && !isCancelled && blocksTitles.length > 0) {
      depBadge += ` <span style="color: #3182ce; font-size: 11px;">[↳ Blocks: ${sanitizeMindmapText(blocksTitles.join(', '))}]</span>`;
    }

    const safeUuid = escapeHtml(t.uuid || '');
    const safeProject = escapeHtml(t.project || 'General');
    const safePage = escapeHtml(t.pageName || '');
    const safeStatus = escapeHtml(t.status);
    const depCount = depUuids.length;

    return (
      `<span class="ptf-mm-node" data-uuid="${safeUuid}">` +
      `<input type="checkbox" class="ptf-mm-check" data-uuid="${safeUuid}" data-status="${safeStatus}" ${isDone ? 'checked' : ''} />` +
      `<span class="ptf-badge ptf-badge-${statusLower}">${safeStatus}</span>` +
      `<a class="ptf-mm-title ${isDone || isCancelled ? 'ptf-task-done' : ''}" data-uuid="${safeUuid}" data-project="${safeProject}" data-page="${safePage}" title="Jump to block">${titleHtml}</a>` +
      `${prio}${sched}${dead}${standaloneRep}${finished}${depBadge}` +
      `<button type="button" class="ptf-mm-dep-btn" data-uuid="${safeUuid}" title="Edit dependencies">🔗${depCount > 0 ? ` ${depCount}` : ''}</button>` +
      `</span>`
    );
  };

  const lines: string[] = ['# Projects Overview'];

  for (const [proj, pTasks] of projectMap.entries()) {
    lines.push(`## ${sanitizeMindmapText(proj)}`);

    const activeTasks = pTasks.filter((t) => t.status !== 'DONE' && t.status !== 'CANCELLED');
    const pastTasks = pTasks.filter((t) => t.status === 'DONE' || t.status === 'CANCELLED');

    if (activeTasks.length > 0) {
      lines.push(`### Active Tasks (${activeTasks.length})`);

      if (layoutMode === 'TREE') {
        const activeMap = new Map<string, ProjectTask>();
        const childrenMap = new Map<string, string[]>();
        const inDegree = new Map<string, number>();
        const primaryPredMap = new Map<string, string>();

        for (const t of activeTasks) {
          const u = t.uuid.toLowerCase();
          activeMap.set(u, t);
          childrenMap.set(u, []);
          inDegree.set(u, 0);
        }

        for (const t of activeTasks) {
          const u = t.uuid.toLowerCase();
          const preds = (t.dependsOn || [])
            .map((p) => String(p).trim().toLowerCase())
            .filter((p) => p && p !== u && activeMap.has(p));
          if (preds.length > 0) {
            const primaryPred = preds[0];
            primaryPredMap.set(u, primaryPred);
            childrenMap.get(primaryPred)!.push(u);
            inDegree.set(u, (inDegree.get(u) || 0) + 1);
          }
        }

        let roots = activeTasks.filter((t) => (inDegree.get(t.uuid.toLowerCase()) || 0) === 0);
        if (roots.length === 0 && activeTasks.length > 0) {
          const minDeg = Math.min(...Array.from(inDegree.values()));
          roots = activeTasks.filter((t) => (inDegree.get(t.uuid.toLowerCase()) || 0) === minDeg);
        }

        const visited = new Set<string>();
        const dfs = (uuid: string, depth: number) => {
          if (visited.has(uuid)) return;
          visited.add(uuid);
          const task = activeMap.get(uuid);
          if (!task) return;
          const indent = '  '.repeat(depth);
          const omittedPred = depth > 0 ? primaryPredMap.get(uuid) : undefined;
          lines.push(`${indent}- ${renderTaskLine(task, omittedPred)}`);
          const children = childrenMap.get(uuid) || [];
          for (const childUuid of children) {
            dfs(childUuid, depth + 1);
          }
        };

        for (const r of roots) {
          dfs(r.uuid.toLowerCase(), 0);
        }
        for (const t of activeTasks) {
          const u = t.uuid.toLowerCase();
          if (!visited.has(u)) {
            dfs(u, 0);
          }
        }
      } else {
        for (const t of activeTasks) {
          lines.push(`- ${renderTaskLine(t)}`);
        }
      }
    }

    if (pastTasks.length > 0) {
      lines.push(`### Completed & Past (${pastTasks.length})`);
      for (const t of pastTasks) {
        lines.push(`- ${renderTaskLine(t)}`);
      }
    }

    if (activeTasks.length === 0 && pastTasks.length === 0) {
      lines.push('- *No tasks recorded*');
    }
  }

  return lines.join('\n');
}

function getMindmapNodeKey(node: any, depth: number): string {
  const content = typeof node?.content === 'string' ? node.content : '';
  const uuidMatch = content.match(/data-uuid="([^"]+)"/);
  if (uuidMatch) {
    return `uuid:${uuidMatch[1].toLowerCase()}`;
  }
  const plain = content
    .replace(/<[^>]*>/g, '')
    .replace(/\s*\(\d+\)\s*$/, '')
    .trim()
    .toLowerCase();
  return `${depth}:${plain}`;
}

export function foldCompletedBranches(node: any): void {
  if (!node) return;
  if (Array.isArray(node.children) && node.children.length > 0 && typeof node.content === 'string') {
    const text = node.content.replace(/<[^>]*>/g, '').trim().toLowerCase();
    if (/^completed\s*(?:&amp;|&)\s*past/.test(text)) {
      node.payload = { ...node.payload, fold: 1 };
    }
  }
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      foldCompletedBranches(child);
    }
  }
}

export function snapshotFoldStates(root: any, depth = 0, out = new Map<string, number>()): Map<string, number> {
  if (!root) return out;
  if (root.payload && typeof root.payload.fold === 'number') {
    out.set(getMindmapNodeKey(root, depth), root.payload.fold);
  }
  if (Array.isArray(root.children)) {
    for (const child of root.children) {
      snapshotFoldStates(child, depth + 1, out);
    }
  }
  return out;
}

export function applyFoldStates(root: any, saved: Map<string, number>, depth = 0): void {
  if (!root) return;
  const key = getMindmapNodeKey(root, depth);
  if (saved.has(key)) {
    root.payload = { ...root.payload, fold: saved.get(key) };
  }
  if (Array.isArray(root.children)) {
    for (const child of root.children) {
      applyFoldStates(child, saved, depth + 1);
    }
  }
}

export class MindmapViewer {
  private container: HTMLElement;
  private markmapInstance: Markmap | null = null;
  private transformer = new Transformer();
  private tasks: ProjectTask[] = [];
  private selectedProject: string = 'ALL';
  private layoutMode: MindmapLayoutMode = 'TREE';
  private isSkeletonRendered = false;
  private resizeObserver: ResizeObserver | null = null;
  private rafId: number | null = null;
  private resizeTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    container: HTMLElement,
    private onRefresh?: () => void,
    private onProjectChange?: (project: string) => void
  ) {
    this.container = container;
    try {
      const saved = localStorage.getItem('ptf_mindmap_mode');
      if (saved === 'TREE' || saved === 'FLAT') {
        this.layoutMode = saved;
      }
    } catch {}
  }

  private getHostWindow(): Window {
    return this.container.ownerDocument?.defaultView || window;
  }

  public setTasks(tasks: ProjectTask[]): void {
    this.tasks = tasks;
    this.render(false);
  }

  public setProjectFilter(project: string, silent = true): void {
    this.selectedProject = project;
    const projSelect = this.container.querySelector('.ptf-mm-project-select') as HTMLSelectElement | null;
    if (projSelect) {
      projSelect.value = project;
    }
    if (!silent) {
      this.onProjectChange?.(project);
    }
    this.render(true);
  }

  public refreshViewport(): void {
    const win = this.getHostWindow();
    if (this.rafId !== null) {
      win.cancelAnimationFrame(this.rafId);
    }
    this.rafId = win.requestAnimationFrame(() => {
      this.rafId = null;
      this.safeFit();
    });
  }

  private safeFit(): void {
    const svg = this.container.querySelector('.ptf-mindmap-svg') as SVGElement | null;
    if (svg && svg.clientWidth > 0 && svg.clientHeight > 0) {
      try {
        this.markmapInstance?.fit();
      } catch (e) {}
    }
  }

  private cancelPendingTimers(): void {
    const win = this.getHostWindow();
    if (this.rafId !== null) {
      win.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.resizeTimer !== null) {
      clearTimeout(this.resizeTimer);
      this.resizeTimer = null;
    }
  }

  private getProjects(): string[] {
    const projectSet = new Set<string>();
    for (const t of this.tasks) {
      if (t.project && t.project !== 'General') projectSet.add(t.project);
    }
    const projects = Array.from(projectSet).sort();
    if (this.tasks.some((t) => t.project === 'General')) {
      projects.push('General');
    }
    return projects;
  }

  private renderSkeleton(projects: string[]): void {
    this.container.innerHTML = `
      <div class="ptf-mindmap-view">
        <div class="ptf-mindmap-toolbar">
          <div style="display: flex; align-items: center; gap: 6px;">
            <select class="ptf-select-xs ptf-mm-project-select" title="Filter by project" style="padding: 3px 6px; font-size: 11px;">
              <option value="ALL" ${this.selectedProject === 'ALL' ? 'selected' : ''}>All Projects</option>
              ${projects.map((p) => `<option value="${escapeHtml(p)}" ${this.selectedProject === p ? 'selected' : ''}>📁 ${escapeHtml(p)}</option>`).join('')}
            </select>
            <div class="ptf-pills ptf-mm-mode-pills" style="margin-bottom: 0;">
              <button type="button" class="ptf-pill ptf-mm-mode-btn ${this.layoutMode === 'TREE' ? 'active' : ''}" data-mode="TREE" title="Nest dependent tasks under predecessors">Tree</button>
              <button type="button" class="ptf-pill ptf-mm-mode-btn ${this.layoutMode === 'FLAT' ? 'active' : ''}" data-mode="FLAT" title="Flat list grouped by status">Flat</button>
            </div>
            <button type="button" class="ptf-icon-btn ptf-mm-fit" title="Fit to View">${ICONS.fit} Fit</button>
            <button type="button" class="ptf-icon-btn ptf-mm-in" title="Zoom In">${ICONS.zoomIn}</button>
            <button type="button" class="ptf-icon-btn ptf-mm-out" title="Zoom Out">${ICONS.zoomOut}</button>
            <button type="button" class="ptf-icon-btn ptf-mm-export" title="Export Mindmap as PNG">📷 PNG</button>
          </div>
        </div>
        <svg class="ptf-mindmap-svg"></svg>
      </div>
    `;

    const projSelect = this.container.querySelector('.ptf-mm-project-select') as HTMLSelectElement | null;
    projSelect?.addEventListener('change', () => {
      this.selectedProject = projSelect.value;
      this.onProjectChange?.(this.selectedProject);
      this.render(true);
    });

    const modeBtns = this.container.querySelectorAll('.ptf-mm-mode-btn');
    modeBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = (btn as HTMLElement).dataset.mode as MindmapLayoutMode;
        if (mode && mode !== this.layoutMode) {
          this.layoutMode = mode;
          try {
            localStorage.setItem('ptf_mindmap_mode', mode);
          } catch {}
          modeBtns.forEach((b) => {
            if ((b as HTMLElement).dataset.mode === mode) b.classList.add('active');
            else b.classList.remove('active');
          });
          this.render(true);
        }
      });
    });

    this.container.querySelector('.ptf-mm-fit')?.addEventListener('click', () => {
      this.safeFit();
    });

    this.container.querySelector('.ptf-mm-in')?.addEventListener('click', () => {
      this.markmapInstance?.rescale(1.25);
    });

    this.container.querySelector('.ptf-mm-out')?.addEventListener('click', () => {
      this.markmapInstance?.rescale(0.8);
    });

    const svg = this.container.querySelector('.ptf-mindmap-svg') as SVGElement | null;
    this.container.querySelector('.ptf-mm-export')?.addEventListener('click', () => {
      if (svg) {
        const name = this.selectedProject === 'ALL' ? 'all-projects' : this.selectedProject.toLowerCase().replace(/\s+/g, '-');
        exportSvgToPng(svg, `mindmap-${name}.png`);
      }
    });

    if (svg) {
      svg.addEventListener('change', async (e) => {
        const target = e.target as HTMLInputElement;
        if (!target.classList.contains('ptf-mm-check')) return;
        e.stopPropagation();
        const uuid = target.dataset.uuid;
        const status = target.dataset.status as any;
        if (!uuid || !status) return;
        await LogseqService.getInstance().toggleTaskStatus(uuid, status);
        if (this.onRefresh) {
          this.onRefresh();
        } else {
          await DashboardRenderer.getInstance().refreshAllSlots();
        }
      });

      svg.addEventListener('click', async (e) => {
        const target = e.target as HTMLElement;
        const depBtn = target.closest('.ptf-mm-dep-btn') as HTMLElement | null;
        if (depBtn) {
          e.preventDefault();
          e.stopPropagation();
          const uuid = depBtn.dataset.uuid;
          const task = this.tasks.find((t) => t.uuid === uuid);
          if (task) {
            await DependencyModal.getInstance().open(task);
          }
          return;
        }

        const titleLink = target.closest('.ptf-mm-title') as HTMLElement | null;
        if (titleLink) {
          e.preventDefault();
          e.stopPropagation();
          const uuid = titleLink.dataset.uuid;
          if (uuid) {
            await LogseqService.getInstance().jumpToBlock({
              uuid,
              project: titleLink.dataset.project || '',
              pageName: titleLink.dataset.page || '',
            });
            DashboardRenderer.getInstance().closeModal();
          }
        }
      });
    }

    const win = this.getHostWindow();
    const RO = (win as any).ResizeObserver || window.ResizeObserver;
    if (!this.resizeObserver && RO) {
      const ro: ResizeObserver = new RO(() => {
        if (this.resizeTimer) clearTimeout(this.resizeTimer);
        this.resizeTimer = setTimeout(() => {
          this.resizeTimer = null;
          this.safeFit();
        }, 120);
      });
      this.resizeObserver = ro;
      ro.observe(this.container);
    }

    this.isSkeletonRendered = true;
  }

  private updateProjectDropdown(projects: string[]): void {
    const projSelect = this.container.querySelector('.ptf-mm-project-select') as HTMLSelectElement | null;
    if (!projSelect) return;
    projSelect.innerHTML = [
      `<option value="ALL" ${this.selectedProject === 'ALL' ? 'selected' : ''}>All Projects</option>`,
      ...projects.map(
        (p) =>
          `<option value="${escapeHtml(p)}" ${this.selectedProject === p ? 'selected' : ''}>📁 ${escapeHtml(p)}</option>`
      ),
    ].join('');
  }

  public render(shouldFit = true): void {
    this.cancelPendingTimers();

    const projects = this.getProjects();
    if (this.selectedProject !== 'ALL' && !projects.includes(this.selectedProject)) {
      this.selectedProject = 'ALL';
    }

    if (!this.isSkeletonRendered) {
      this.renderSkeleton(projects);
    } else {
      this.updateProjectDropdown(projects);
    }

    const displayTasks =
      this.selectedProject === 'ALL'
        ? this.tasks
        : this.tasks.filter((t) => (t.project || 'General') === this.selectedProject);

    const svg = this.container.querySelector('.ptf-mindmap-svg') as SVGElement | null;
    if (!svg) return;

    const win = this.getHostWindow();
    this.rafId = win.requestAnimationFrame(() => {
      this.rafId = null;
      try {
        const md = buildMindmapMarkdown(displayTasks, this.tasks, this.layoutMode);
        const { root } = this.transformer.transform(md);
        foldCompletedBranches(root);

        if (this.markmapInstance) {
          const prevData = (this.markmapInstance as any).state?.data;
          if (prevData) {
            const savedFolds = snapshotFoldStates(prevData);
            applyFoldStates(root, savedFolds);
          }
          this.markmapInstance.setData(root).then(() => {
            if (shouldFit) {
              this.safeFit();
            }
          });
        } else {
          this.markmapInstance = Markmap.create(
            svg,
            {
              autoFit: true,
              duration: 250,
            },
            root
          );
        }
      } catch (err) {
        console.error('[ProjectTaskFlow] Error rendering Markmap:', err);
        this.isSkeletonRendered = false;
        this.container.innerHTML = `<div class="ptf-empty-state">Unable to render mindmap: ${escapeHtml(String(err))}</div>`;
      }
    });
  }

  public destroy(): void {
    this.cancelPendingTimers();
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    if (this.markmapInstance) {
      try {
        this.markmapInstance.destroy();
      } catch (e) {}
      this.markmapInstance = null;
    }
    this.isSkeletonRendered = false;
  }
}
