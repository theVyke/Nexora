import type { NodeRecord, RichText } from '@/core/domain/canvas';
import {
  buildSearchMatchSnippet,
  isTextDescriptionCollapsed,
} from '@/features/board/progressiveNotes';

export interface DashboardTag {
  id: string;
  name: string;
  color: string;
}

export type DashboardElementKind =
  | 'note'
  | 'free-text'
  | 'image'
  | 'shape'
  | 'subcanvas'
  | 'reference';

export interface DashboardSearchElement {
  id: string;
  kind: DashboardElementKind;
  title: string;
  rawTitle: string;
  body: string;
  normalizedText: string;
  descriptionCollapsed?: boolean;
}

export interface DashboardCanvasSummary {
  id: string;
  name: string;
  url: string;
  tagIds?: readonly string[];
  elements?: readonly DashboardSearchElement[];
}

export interface DashboardProjectSummary {
  id: string;
  name: string;
  canvas: string;
  canvasId: string;
  path: string;
  url: string;
  tags?: readonly DashboardTag[];
  canvases: readonly DashboardCanvasSummary[];
}

export type DashboardSearchResult =
  | {
      key: string;
      kind: 'project';
      typeLabel: 'Projeto';
      name: string;
      projectId: string;
      projectName: string;
      canvasId: string;
      canvasName: string;
      url: string;
    }
  | {
      key: string;
      kind: 'canvas';
      typeLabel: 'Canvas';
      name: string;
      projectId: string;
      projectName: string;
      canvasId: string;
      canvasName: string;
      url: string;
      tags: readonly DashboardTag[];
    }
  | {
      key: string;
      kind: 'tag';
      typeLabel: 'Tag';
      name: string;
      tagId: string;
      tagColor: string;
      projectId: string;
      projectName: string;
      canvasId: string;
      canvasName: string;
      url: string;
    }
  | {
      key: string;
      kind: 'element';
      elementKind: DashboardElementKind;
      typeLabel: string;
      name: string;
      snippet: string;
      hiddenMatch?: boolean;
      elementId: string;
      projectId: string;
      projectName: string;
      canvasId: string;
      canvasName: string;
      url: string;
    };

const BLOCK_NODES = new Set([
  'doc',
  'paragraph',
  'heading',
  'blockquote',
  'codeBlock',
  'bulletList',
  'orderedList',
  'listItem',
  'horizontalRule',
]);

const MAX_FALLBACK_TITLE = 72;
const MAX_SNIPPET = 120;

export function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

export function canvasElementUrl(
  baseCanvasUrl: string,
  nodeId: string,
  options?: { reveal?: boolean; query?: string },
): string {
  const separator = baseCanvasUrl.includes('?') ? '&' : '?';
  const params = [`node=${encodeURIComponent(nodeId)}`];
  if (options?.reveal) {
    params.push('reveal=1');
  }
  if (options?.query) {
    params.push(`q=${encodeURIComponent(options.query)}`);
  }
  return `${baseCanvasUrl}${separator}${params.join('&')}`;
}

export function elementKindLabel(kind: DashboardElementKind): string {
  switch (kind) {
    case 'note':
      return 'Nota';
    case 'free-text':
      return 'Texto livre';
    case 'image':
      return 'Imagem';
    case 'shape':
      return 'Forma';
    case 'subcanvas':
      return 'Subcanvas';
    case 'reference':
      return 'Referência';
  }
}

function collectRichText(node: RichText | undefined): string {
  if (!node) return '';
  if (typeof node.text === 'string') return node.text;
  if (node.type === 'hardBreak') return ' ';
  if (!Array.isArray(node.content) || node.content.length === 0) return '';

  const separator = BLOCK_NODES.has(node.type) ? ' ' : '';
  return node.content
    .map((child) => collectRichText(child))
    .filter((part) => part.length > 0)
    .join(separator);
}

export function extractRichText(doc: RichText | undefined): string {
  return collectRichText(doc).replace(/\s+/g, ' ').trim();
}

function truncateText(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value;
  return `${value.slice(0, maxLength - 1).trimEnd()}…`;
}

export function indexNodeForSearch(node: NodeRecord): DashboardSearchElement {
  switch (node.type) {
    case 'text': {
      const kind: DashboardElementKind =
        node.data.presentation === 'free' ? 'free-text' : 'note';
      const rawTitle = node.data.title.trim();
      const body = extractRichText(node.data.content);
      const fallback =
        body.length > 0
          ? truncateText(body, MAX_FALLBACK_TITLE)
          : kind === 'free-text'
            ? 'Texto livre'
            : 'Nota sem título';
      const title = rawTitle || fallback;
      return {
        id: node.id,
        kind,
        title,
        rawTitle,
        body,
        normalizedText: normalizeSearch(`${rawTitle} ${body}`),
        descriptionCollapsed: isTextDescriptionCollapsed(node),
      };
    }
    case 'image': {
      const rawTitle = node.data.title.trim();
      const body = node.data.description.trim();
      return {
        id: node.id,
        kind: 'image',
        title: rawTitle || 'Imagem',
        rawTitle,
        body,
        normalizedText: normalizeSearch(`${rawTitle} ${body}`),
      };
    }
    case 'shape': {
      const rawTitle = node.data.title.trim();
      const fallback =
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
      return {
        id: node.id,
        kind: 'shape',
        title: rawTitle || fallback,
        rawTitle,
        body: '',
        normalizedText: normalizeSearch(`${rawTitle} ${fallback} ${kindKeywords}`),
      };
    }
    case 'subcanvas': {
      const rawTitle = node.data.title.trim();
      const body = (node.data.description ?? '').trim();
      return {
        id: node.id,
        kind: 'subcanvas',
        title: rawTitle || 'Subcanvas',
        rawTitle,
        body,
        normalizedText: normalizeSearch(`${rawTitle} ${body}`),
      };
    }
    case 'reference': {
      const rawTitle = node.data.title.trim();
      const body = (node.data.description ?? '').trim();
      return {
        id: node.id,
        kind: 'reference',
        title: rawTitle || 'Referência',
        rawTitle,
        body,
        normalizedText: normalizeSearch(`${rawTitle} ${body}`),
      };
    }
  }
}

export function searchDashboard(
  projects: readonly DashboardProjectSummary[],
  query: string,
): DashboardSearchResult[] {
  const term = normalizeSearch(query);
  if (!term) return [];

  const projectResults: DashboardSearchResult[] = [];
  const canvasResults: DashboardSearchResult[] = [];
  const tagResults: DashboardSearchResult[] = [];
  const elementResults: DashboardSearchResult[] = [];

  for (const project of projects) {
    if (normalizeSearch(project.name).includes(term)) {
      projectResults.push({
        key: `project:${project.id}`,
        kind: 'project',
        typeLabel: 'Projeto',
        name: project.name,
        projectId: project.id,
        projectName: project.name,
        canvasId: project.canvasId,
        canvasName: project.canvas,
        url: project.url,
      });
    }

    const tagsById = new Map<string, DashboardTag>();
    for (const tag of project.tags ?? []) {
      tagsById.set(tag.id, tag);
    }
    const matchedTagIdsWithCanvas = new Set<string>();

    for (const canvas of project.canvases) {
      const canvasTags = (canvas.tagIds ?? [])
        .map((tagId) => tagsById.get(tagId))
        .filter((tag): tag is DashboardTag => Boolean(tag));

      if (normalizeSearch(canvas.name).includes(term)) {
        canvasResults.push({
          key: `canvas:${project.id}:${canvas.id}`,
          kind: 'canvas',
          typeLabel: 'Canvas',
          name: canvas.name,
          projectId: project.id,
          projectName: project.name,
          canvasId: canvas.id,
          canvasName: canvas.name,
          url: canvas.url,
          tags: canvasTags,
        });
      }

      for (const tag of canvasTags) {
        if (normalizeSearch(tag.name).includes(term)) {
          matchedTagIdsWithCanvas.add(tag.id);
          tagResults.push({
            key: `tag:${project.id}:${canvas.id}:${tag.id}`,
            kind: 'tag',
            typeLabel: 'Tag',
            name: tag.name,
            tagId: tag.id,
            tagColor: tag.color,
            projectId: project.id,
            projectName: project.name,
            canvasId: canvas.id,
            canvasName: canvas.name,
            url: canvas.url,
          });
        }
      }

      for (const element of canvas.elements ?? []) {
        const searchable =
          element.normalizedText || normalizeSearch(`${element.rawTitle} ${element.body}`);
        if (!searchable || !searchable.includes(term)) continue;

        const snippetMatch = element.body
          ? buildSearchMatchSnippet(element.body, query, MAX_SNIPPET)
          : { snippet: '', matched: false };
        const snippet =
          element.body && element.body !== element.title
            ? snippetMatch.snippet
            : '';
        const hiddenMatch = Boolean(element.descriptionCollapsed && snippetMatch.matched);
        const trimmedQuery = query.trim();

        elementResults.push({
          key: `element:${project.id}:${canvas.id}:${element.id}`,
          kind: 'element',
          elementKind: element.kind,
          typeLabel: elementKindLabel(element.kind),
          name: element.title,
          snippet,
          ...(hiddenMatch ? { hiddenMatch: true } : {}),
          elementId: element.id,
          projectId: project.id,
          projectName: project.name,
          canvasId: canvas.id,
          canvasName: canvas.name,
          url: canvasElementUrl(canvas.url, element.id, {
            ...(hiddenMatch ? { reveal: true } : {}),
            ...(trimmedQuery ? { query: trimmedQuery } : {}),
          }),
        });
      }
    }

    for (const tag of project.tags ?? []) {
      if (matchedTagIdsWithCanvas.has(tag.id)) continue;
      if (!normalizeSearch(tag.name).includes(term)) continue;
      tagResults.push({
        key: `tag:${project.id}:workspace:${tag.id}`,
        kind: 'tag',
        typeLabel: 'Tag',
        name: tag.name,
        tagId: tag.id,
        tagColor: tag.color,
        projectId: project.id,
        projectName: project.name,
        canvasId: project.canvasId,
        canvasName: project.canvas,
        url: project.url,
      });
    }
  }

  return [...projectResults, ...canvasResults, ...tagResults, ...elementResults];
}
