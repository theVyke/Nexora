import type {
  CanvasSnapshot,
  GroupRecord,
  NodeRecord,
  ShapeKind,
  Viewport,
} from '@/core/domain/canvas';
import {
  buildSearchMatchSnippet,
  isTextDescriptionCollapsed,
} from '@/features/board/progressiveNotes';
import { normalizeSearchText } from './workspace-tree';

export interface BoardLocateRequest {
  kind: 'node' | 'group';
  id: string;
  seq: number;
  revealDescription?: boolean;
  query?: string;
  viewport?: Viewport;
}

export type CanvasElementTypeFilter =
  | 'all'
  | 'text'
  | 'image'
  | 'shape'
  | 'subcanvas'
  | 'reference'
  | 'group';

export type CanvasElementGroupFilter = 'all' | 'ungrouped' | string;

export interface CanvasElementItem {
  kind: 'node' | 'group';
  id: string;
  elementType: Exclude<CanvasElementTypeFilter, 'all'>;
  nodePresentation?: 'note' | 'free';
  shapeKind?: ShapeKind;
  descriptionCollapsed?: boolean;
  bodyText?: string;
  label: string;
  preview: string | null;
  typeLabel: string;
  groupId: string | null;
  groupName: string | null;
  groupColor: string | null;
  memberCount: number | null;
  searchText: string;
}

export interface CanvasElementFilters {
  query: string;
  type: CanvasElementTypeFilter;
  groupId: CanvasElementGroupFilter;
}

import { extractRichTextPlainText } from '../../core/domain/canvas'
export { extractRichTextPlainText }

function truncateText(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value;
  return `${value.slice(0, maxLength - 1).trimEnd()}…`;
}

function buildGroupItem(
  group: GroupRecord,
  memberCount: number,
): CanvasElementItem {
  const label = group.name.trim() || 'Grupo sem nome';
  const searchText = normalizeSearchText(`${label} grupo`);

  return {
    kind: 'group',
    id: group.id,
    elementType: 'group',
    label,
    preview: null,
    typeLabel: 'Grupo',
    groupId: group.id,
    groupName: label,
    groupColor: group.color ?? null,
    memberCount,
    searchText,
  };
}

function buildNodeItem(
  node: NodeRecord,
  groupsById: ReadonlyMap<string, GroupRecord>,
): CanvasElementItem {
  const group = node.groupId ? groupsById.get(node.groupId) : undefined;
  const groupId = group ? group.id : null;
  const groupName = group ? group.name : null;
  const groupColor = group?.color ?? null;

  switch (node.type) {
    case 'text': {
      const title = node.data.title.trim();
      const bodyText = extractRichTextPlainText(node.data.content);
      const isFree = node.data.presentation === 'free';
      const typeLabel = isFree ? 'Texto livre' : 'Nota';
      const fallbackLabel = isFree ? 'Texto livre' : 'Nota sem título';
      const label =
        title.length > 0
          ? title
          : bodyText.length > 0
            ? truncateText(bodyText, 56)
            : fallbackLabel;
      const preview =
        title.length > 0 && bodyText.length > 0
          ? truncateText(bodyText, 72)
          : null;
      const searchText = normalizeSearchText(
        [title, bodyText, typeLabel, 'texto', groupName ?? ''].join(' '),
      );

      return {
        kind: 'node',
        id: node.id,
        elementType: 'text',
        nodePresentation: node.data.presentation,
        descriptionCollapsed: isTextDescriptionCollapsed(node),
        bodyText,
        label,
        preview,
        typeLabel,
        groupId,
        groupName,
        groupColor,
        memberCount: null,
        searchText,
      };
    }

    case 'image': {
      const title = node.data.title.trim() || 'Imagem';
      const description = node.data.description.trim();
      const preview = description.length > 0 ? truncateText(description, 72) : null;
      const searchText = normalizeSearchText(
        [title, description, 'imagem', groupName ?? ''].join(' '),
      );

      return {
        kind: 'node',
        id: node.id,
        elementType: 'image',
        label: title,
        preview,
        typeLabel: 'Imagem',
        groupId,
        groupName,
        groupColor,
        memberCount: null,
        searchText,
      };
    }

    case 'shape': {
      const title = node.data.title.trim();
      const contentTitle = node.data.contentTitle?.trim() ?? '';
      const bodyText = node.data.content ? extractRichTextPlainText(node.data.content) : '';
      const kindLabel =
        node.data.kind === 'triangle'
          ? 'Triângulo'
          : node.data.kind === 'circle'
            ? 'Círculo/elipse'
            : 'Retângulo';
      const kindKeywords =
        node.data.kind === 'triangle'
          ? 'triangulo'
          : node.data.kind === 'circle'
            ? 'circulo elipse'
            : 'retangulo';
      const label = title.length > 0 ? title : kindLabel;
      const searchText = normalizeSearchText(
        [title, contentTitle, bodyText, kindLabel, kindKeywords, 'forma', groupName ?? ''].join(' '),
      );

      return {
        kind: 'node',
        id: node.id,
        elementType: 'shape',
        shapeKind: node.data.kind,
        label,
        preview: contentTitle || bodyText || (title.length > 0 ? kindLabel : null),
        typeLabel: 'Forma',
        groupId,
        groupName,
        groupColor,
        memberCount: null,
        searchText,
      };
    }

    case 'subcanvas': {
      const title = node.data.title.trim() || 'Subcanvas';
      const description = (node.data.description ?? '').trim();
      const preview = description.length > 0 ? truncateText(description, 72) : null;
      const searchText = normalizeSearchText(
        [title, description, 'subcanvas', groupName ?? ''].join(' '),
      );

      return {
        kind: 'node',
        id: node.id,
        elementType: 'subcanvas',
        label: title,
        preview,
        typeLabel: 'Subcanvas',
        groupId,
        groupName,
        groupColor,
        memberCount: null,
        searchText,
      };
    }

    case 'reference': {
      const title = node.data.title.trim() || 'Referência';
      const description = (node.data.description ?? '').trim();
      const preview = description.length > 0 ? truncateText(description, 72) : null;
      const searchText = normalizeSearchText(
        [title, description, 'referencia', 'vinculo', groupName ?? ''].join(' '),
      );

      return {
        kind: 'node',
        id: node.id,
        elementType: 'reference',
        label: title,
        preview,
        typeLabel: 'Referência',
        groupId,
        groupName,
        groupColor,
        memberCount: null,
        searchText,
      };
    }
  }
}

export function buildCanvasElementItems(
  snapshot: CanvasSnapshot,
): CanvasElementItem[] {
  const groupsById = new Map<string, GroupRecord>();
  const memberCountByGroup = new Map<string, number>();

  for (const group of snapshot.groups) {
    groupsById.set(group.id, group);
    memberCountByGroup.set(group.id, 0);
  }

  for (const node of snapshot.nodes) {
    if (node.groupId && memberCountByGroup.has(node.groupId)) {
      memberCountByGroup.set(
        node.groupId,
        (memberCountByGroup.get(node.groupId) ?? 0) + 1,
      );
    }
  }

  const groupItems = snapshot.groups.map((group) =>
    buildGroupItem(group, memberCountByGroup.get(group.id) ?? 0),
  );
  const nodeItems = snapshot.nodes.map((node) => buildNodeItem(node, groupsById));

  return [...groupItems, ...nodeItems];
}

export function filterCanvasElements(
  items: readonly CanvasElementItem[],
  filters: CanvasElementFilters,
): CanvasElementItem[] {
  const normalizedQuery = normalizeSearchText(filters.query);

  return items.filter((item) => {
    if (filters.type !== 'all' && item.elementType !== filters.type) {
      return false;
    }

    if (filters.groupId === 'ungrouped') {
      if (item.kind === 'group' || item.groupId !== null) {
        return false;
      }
    } else if (filters.groupId !== 'all') {
      if (item.groupId !== filters.groupId) {
        return false;
      }
    }

    if (normalizedQuery && !item.searchText.includes(normalizedQuery)) {
      return false;
    }

    return true;
  });
}

export function getCanvasElementSearchMatch(
  item: CanvasElementItem,
  query: string,
): { preview: string | null; hiddenMatch: boolean } {
  const trimmed = query.trim();
  if (!trimmed || !item.bodyText) {
    return { preview: item.preview, hiddenMatch: false };
  }

  const result = buildSearchMatchSnippet(item.bodyText, trimmed, 96);
  if (result.matched) {
    return {
      preview: result.snippet || item.preview,
      hiddenMatch: Boolean(item.descriptionCollapsed),
    };
  }

  return { preview: item.preview, hiddenMatch: false };
}
