import type { CanvasSnapshot } from '@/core/domain/canvas';
import {
  indexNodeForSearch,
  type DashboardProjectSummary,
} from '@/features/dashboard/dashboardSearch';
import { demoIds } from '@/infrastructure/database/dexie/demo-data';
import { openNexoraRepository } from '@/infrastructure/database/dexie/dexie-repository';
import { buildCanvasTrail } from './workspace-tree';

const demoKey = 'nexora.demo.lastCanvas';
const personalKey = 'nexora.personal.recent';

type Visit = { workspaceId: string; canvasId: string };

function visits(): Visit[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(personalKey) ?? '[]');
    return Array.isArray(value) ? value.filter(item =>
      typeof item?.workspaceId === 'string' && typeof item?.canvasId === 'string') : [];
  } catch {
    return [];
  }
}

export function rememberCanvas(workspaceId: string, canvasId: string) {
  try {
    if (workspaceId === demoIds.workspace) {
      localStorage.setItem(demoKey, canvasId);
    } else {
      const others = visits().filter(v => v.workspaceId !== workspaceId);
      localStorage.setItem(personalKey, JSON.stringify([{ workspaceId, canvasId }, ...others]));
    }
  } catch {
    // Preferences are optional. Project data stays in the repository.
  }
}

export function canvasUrl(workspaceId: string, canvasId: string) {
  return '/workspaces/' + encodeURIComponent(workspaceId) + '/canvases/' + encodeURIComponent(canvasId);
}

export async function createProject(name: string, canvasName: string) {
  const repo = await openNexoraRepository();
  try {
    const { workspace, canvas } = await repo.createWorkspace(name, canvasName);
    return canvasUrl(workspace.id, canvas.id);
  } finally {
    repo.close();
  }
}

export async function loadDashboard(demo: boolean) {
  const repo = await openNexoraRepository({ demo });
  try {
    const order = demo ? [] : visits();
    if (demo) {
      let canvasId: string = demoIds.port;
      try { canvasId = localStorage.getItem(demoKey) || demoIds.port; } catch { /* First visit */ }
      order.push({ workspaceId: demoIds.workspace, canvasId });
    }
    const workspaces = (await repo.listWorkspaces()).filter(w => (w.id === demoIds.workspace) === demo);
    const ranks = new Map(order.map((v, i) => [v.workspaceId, i]));
    const rank = (id: string) => ranks.get(id) ?? order.length;
    workspaces.sort((a, b) => rank(a.id) - rank(b.id) || b.updatedAt - a.updatedAt);

    const snapshotsByCanvasId = new Map<string, CanvasSnapshot>();

    const projects: DashboardProjectSummary[] = await Promise.all(workspaces.map(async workspace => {
      const canvases = await repo.listCanvases(workspace.id);
      const wanted = order.find(v => v.workspaceId === workspace.id)?.canvasId;
      const current = canvases.find(c => c.id === wanted)
        ?? (demo ? canvases.find(c => c.id === demoIds.port) : undefined)
        ?? canvases.find(c => c.parentCanvasId === null);
      if (!current) throw new Error('Projeto sem canvas disponível.');
      const parentNames = buildCanvasTrail(canvases, current.id).slice(0, -1).map(c => c.name);
      const tags = Array.isArray(workspace.tags)
        ? workspace.tags.map(tag => ({ id: tag.id, name: tag.name, color: tag.color }))
        : [];

      const indexedCanvases = await Promise.all(canvases.map(async canvas => {
        const snapshot = await repo.getCanvas(canvas.id);
        if (snapshot) snapshotsByCanvasId.set(canvas.id, snapshot);
        return {
          id: canvas.id,
          name: canvas.name,
          url: canvasUrl(workspace.id, canvas.id),
          tagIds: Array.isArray(canvas.tagIds) ? [...canvas.tagIds] : [],
          elements: snapshot ? snapshot.nodes.map(indexNodeForSearch) : [],
        };
      }));

      return {
        id: workspace.id,
        name: workspace.name,
        canvas: current.name,
        canvasId: current.id,
        path: [workspace.name, ...parentNames].join(' / '),
        url: canvasUrl(workspace.id, current.id),
        tags,
        canvases: indexedCanvases,
      };
    }));
    const latest = projects[0];
    if (!latest) return { projects, recent: null };
    const snapshot = snapshotsByCanvasId.get(latest.canvasId) ?? await repo.getCanvas(latest.canvasId);
    if (!snapshot || snapshot.canvas.workspaceId !== latest.id) throw new Error('Canvas indisponível.');
    return { projects, recent: { ...latest, snapshot } };
  } finally {
    repo.close();
  }
}
