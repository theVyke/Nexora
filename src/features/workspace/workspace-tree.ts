import type { CanvasRecord } from '@/core/domain/canvas';

export interface CanvasTreeNode {
  canvas: CanvasRecord;
  children: CanvasTreeNode[];
}

export interface CanvasChoiceItem {
  id: string;
  name: string;
  path: string;
}

export function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function filterCanvasTree(
  nodes: readonly CanvasTreeNode[],
  query: string,
): CanvasTreeNode[] {
  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery) {
    return [...nodes];
  }

  const filterBranch = (branch: readonly CanvasTreeNode[]): CanvasTreeNode[] => {
    const result: CanvasTreeNode[] = [];

    for (const node of branch) {
      const filteredChildren = filterBranch(node.children);
      const matchesSelf = normalizeSearchText(node.canvas.name).includes(normalizedQuery);

      if (matchesSelf || filteredChildren.length > 0) {
        result.push({
          canvas: node.canvas,
          children: filteredChildren,
        });
      }
    }

    return result;
  };

  return filterBranch(nodes);
}

export function buildCanvasTrail(
  canvases: readonly CanvasRecord[],
  currentCanvasId: string,
): CanvasRecord[] {
  const byId = new Map<string, CanvasRecord>();
  for (const canvas of canvases) {
    byId.set(canvas.id, canvas);
  }

  const trail: CanvasRecord[] = [];
  const visited = new Set<string>();
  let cursor = byId.get(currentCanvasId);

  while (cursor && !visited.has(cursor.id)) {
    visited.add(cursor.id);
    trail.unshift(cursor);
    cursor = cursor.parentCanvasId ? byId.get(cursor.parentCanvasId) : undefined;
  }

  return trail;
}

export function buildCanvasTree(canvases: readonly CanvasRecord[]): CanvasTreeNode[] {
  const byId = new Map<string, CanvasRecord>();
  const childrenByParent = new Map<string | null, CanvasRecord[]>();

  for (const canvas of canvases) {
    byId.set(canvas.id, canvas);
  }

  for (const canvas of canvases) {
    const parentKey =
      canvas.parentCanvasId && byId.has(canvas.parentCanvasId) ? canvas.parentCanvasId : null;
    const list = childrenByParent.get(parentKey);
    if (list) {
      list.push(canvas);
    } else {
      childrenByParent.set(parentKey, [canvas]);
    }
  }

  const visited = new Set<string>();

  const toNodes = (parentId: string | null): CanvasTreeNode[] => {
    const records = childrenByParent.get(parentId) ?? [];
    const nodes: CanvasTreeNode[] = [];

    for (const record of records) {
      if (visited.has(record.id)) continue;
      visited.add(record.id);
      nodes.push({
        canvas: record,
        children: toNodes(record.id),
      });
    }

    return nodes;
  };

  return toNodes(null);
}

export function buildCanvasChoices(
  workspaceName: string,
  canvases: readonly CanvasRecord[],
  excludeCanvasId: string,
): CanvasChoiceItem[] {
  const choices: CanvasChoiceItem[] = [];

  for (const canvas of canvases) {
    if (canvas.id === excludeCanvasId) continue;
    const trail = buildCanvasTrail(canvases, canvas.id);
    const segments = [workspaceName, ...trail.map((item) => item.name)];
    choices.push({
      id: canvas.id,
      name: canvas.name,
      path: segments.join(' / '),
    });
  }

  return choices;
}
