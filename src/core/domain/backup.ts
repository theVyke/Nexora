import { z } from 'zod'
import { cardTypographySchema } from './noteFonts'
import {
  cardLinkSchema,
  edgeAppearanceFields,
  linkTargetKindSchema,
  manualRouteSchema,
  normalizeTagName,
  shapeKindSchema,
  textDescriptionStateSchema,
  textAlignmentSchema,
  titleMarkSchema,
  type CanvasRecord,
  type CanvasSnapshot,
  type CardLink,
  type EdgeRecord,
  type GroupRecord,
  type NodeRecord,
  type RichText,
  type WorkspaceRecord,
} from './canvas'
import { remapRichTextMentions } from './cardLinks'

export const BACKUP_FORMAT = 'nexora-workspace-backup' as const
export const BACKUP_SCHEMA_VERSION = 1 as const

/**
 * Política de migração de backup:
 * - Versão 1: formato inicial do MVP (F02), contendo workspace e snapshots de canvases
 *   (hierarquia, câmera, notas/texto livre, imagem local segura, subcanvases, referências,
 *   conexões e grupos).
 * - Versões futuras devem aplicar migrações explícitas para a versão atual antes da
 *   validação final. Versões desconhecidas ou superiores são rejeitadas sem alterar a base local.
 */
export const BACKUP_MIGRATION_POLICY = {
  currentVersion: BACKUP_SCHEMA_VERSION,
  supportedVersions: [1] as const,
} as const

const MAX_RICH_TEXT_DEPTH = 32
const FORBIDDEN_RICH_TEXT_NODE_TYPES = new Set(['script', 'iframe', 'object', 'embed', 'html', 'style'])

const id = z.string().min(1)
const text = z.string().trim().min(1)
const time = z.number().int().nonnegative()
const version = z.literal(1)
const color = z.string().regex(/^#[\da-f]{6}$/i)

const strictPositionSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
}).strict()

const strictViewportSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  zoom: z.number().finite().positive(),
}).strict()

const strictWorkspaceTagSchema = z.object({
  id,
  name: text,
  color,
}).strict()

const strictWorkspaceTagsSchema = z.array(strictWorkspaceTagSchema).superRefine((tags, ctx) => {
  const seenIds = new Set<string>()
  const seenNames = new Set<string>()
  tags.forEach((tag, index) => {
    if (seenIds.has(tag.id)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `ID de tag duplicado no backup: ${tag.id}.`,
        path: [index, 'id'],
      })
    } else {
      seenIds.add(tag.id)
    }

    const normalizedName = normalizeTagName(tag.name)
    if (seenNames.has(normalizedName)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Nome de tag duplicado no backup: ${tag.name}.`,
        path: [index, 'name'],
      })
    } else {
      seenNames.add(normalizedName)
    }
  })
})

const strictCanvasTagIdsSchema = z.array(id).superRefine((tagIds, ctx) => {
  const seen = new Set<string>()
  tagIds.forEach((tagId, index) => {
    if (seen.has(tagId)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Tag duplicada no canvas do backup: ${tagId}.`,
        path: [index],
      })
    } else {
      seen.add(tagId)
    }
  })
})

const strictWorkspaceSchema = z.object({
  id,
  name: text,
  description: z.string(),
  tags: strictWorkspaceTagsSchema.optional(),
  defaultStyles: z.lazy(() => strictNodeStyleDefaultsMapSchema).optional(),
  createdAt: time,
  updatedAt: time,
}).strict()

const strictCanvasSchema = z.object({
  id,
  workspaceId: id,
  parentCanvasId: id.nullable(),
  name: text,
  description: z.string(),
  viewport: strictViewportSchema,
  tagIds: strictCanvasTagIdsSchema.optional(),
  defaultStyles: z.lazy(() => strictNodeStyleDefaultsMapSchema).optional(),
  createdAt: time,
  updatedAt: time,
}).strict()

const strictRichTextMarkSchema = z.object({
  type: text,
  attrs: z.record(z.string(), z.unknown()).optional(),
}).strict()

const strictRichTextSchema: z.ZodType<RichText> = z.lazy(() =>
  z.object({
    type: text,
    text: z.string().optional(),
    content: z.array(strictRichTextSchema).optional(),
    attrs: z.record(z.string(), z.unknown()).optional(),
    marks: z.array(strictRichTextMarkSchema).optional(),
  }).strict(),
)

const strictNodeStyleSchema = z.object({
  backgroundColor: color.optional(),
  borderColor: color.optional(),
  borderOpacity: z.number().min(0).max(1).optional(),
  borderRadius: z.number().finite().min(0).optional(),
  titleColor: color.optional(),
  bodyColor: color.optional(),
  fillOpacity: z.number().min(0).max(1).optional(),
}).strict()

const strictNodeStylePresetSchema = z.object({
  style: strictNodeStyleSchema.optional(),
  width: z.number().finite().positive().optional(),
  height: z.number().finite().positive().optional(),
  typography: cardTypographySchema.optional(),
  titleAlignment: textAlignmentSchema.optional(),
  titleMarks: z.array(titleMarkSchema).optional(),
  presentation: z.enum(['note', 'free']).optional(),
}).strict()

const strictNodeStyleDefaultsMapSchema = z.object({
  text: strictNodeStylePresetSchema.optional(),
  image: strictNodeStylePresetSchema.optional(),
  shape: strictNodeStylePresetSchema.optional(),
  subcanvas: strictNodeStylePresetSchema.optional(),
  reference: strictNodeStylePresetSchema.optional(),
}).strict()

const strictNodeBaseSchema = z.object({
  id,
  canvasId: id,
  groupId: id.optional(),
  position: strictPositionSchema,
  width: z.number().finite().positive(),
  height: z.number().finite().positive(),
  zIndex: z.number().int(),
  style: strictNodeStyleSchema.optional(),
  cardLinks: z.array(cardLinkSchema).optional(),
  schemaVersion: version,
  createdAt: time,
  updatedAt: time,
}).strict()

const strictTargetSchema = z.object({
  title: text,
  targetCanvasId: id,
  targetKind: linkTargetKindSchema.optional(),
  targetId: id.optional(),
  description: z.string().optional(),
  typography: cardTypographySchema.optional(),
}).strict()

const strictImageCropSchema = z
  .object({
    x: z.number().finite().min(0).lt(1),
    y: z.number().finite().min(0).lt(1),
    width: z.number().finite().gt(0).max(1),
    height: z.number().finite().gt(0).max(1),
  })
  .strict()
  .refine((crop) => crop.x + crop.width <= 1 + 1e-9 && crop.y + crop.height <= 1 + 1e-9, {
    message: 'A área de recorte deve permanecer dentro dos limites da imagem original.',
  })

const strictNodeSchema = z.discriminatedUnion('type', [
  strictNodeBaseSchema.extend({
    type: z.literal('text'),
    data: z.object({
      title: z.string(),
      content: strictRichTextSchema.refine((document) => document.type === 'doc', {
        message: 'O conteúdo textual deve iniciar com um documento Tiptap válido.',
      }),
      presentation: z.enum(['note', 'free']),
      descriptionState: textDescriptionStateSchema.optional(),
      titleAlignment: textAlignmentSchema.optional(),
      titleMarks: z.array(titleMarkSchema).optional(),
      typography: cardTypographySchema.optional(),
    }).strict(),
  }).strict(),
  strictNodeBaseSchema.extend({
    type: z.literal('image'),
    data: z.object({
      title: text,
      description: z.string(),
      titleMarks: z.array(titleMarkSchema).optional(),
      typography: cardTypographySchema.optional(),
      caption: strictRichTextSchema
        .refine((document) => document.type === 'doc', {
          message: 'A legenda da imagem deve iniciar com um documento Tiptap válido.',
        })
        .optional(),
      textExpanded: z.boolean().optional(),
      crop: strictImageCropSchema.optional(),
      src: z.string().optional(),
      assetId: id.optional(),
      pixelWidth: z.number().int().positive().optional(),
      pixelHeight: z.number().int().positive().optional(),
      detailsVisible: z.boolean().optional(),
    }).strict(),
  }).strict(),
  strictNodeBaseSchema.extend({
    type: z.literal('shape'),
    data: z.object({
      kind: shapeKindSchema,
      title: z.string(),
      contentTitle: z.string().optional(),
      content: strictRichTextSchema.refine((document) => document.type === 'doc').optional(),
      titleAlignment: textAlignmentSchema.optional(),
      titleMarks: z.array(titleMarkSchema).optional(),
      typography: cardTypographySchema.optional(),
    }).strict(),
  }).strict(),
  strictNodeBaseSchema.extend({
    type: z.literal('subcanvas'),
    data: strictTargetSchema,
  }).strict(),
  strictNodeBaseSchema.extend({
    type: z.literal('reference'),
    data: strictTargetSchema,
  }).strict(),
])

const strictGroupPaddingSchema = z.object({
  top: z.number().finite().min(0),
  right: z.number().finite().min(0),
  bottom: z.number().finite().min(0),
  left: z.number().finite().min(0),
}).strict()

const strictGroupSchema = z.object({
  id,
  canvasId: id,
  name: text,
  color: color.optional(),
  fillOpacity: z.number().min(0).max(1).optional(),
  padding: strictGroupPaddingSchema.optional(),
  schemaVersion: version,
  createdAt: time,
  updatedAt: time,
}).strict()

const strictManualRouteSchema = manualRouteSchema

const strictEdgeSchema = z.object({
  id,
  canvasId: id,
  source: id,
  target: id,
  sourceHandle: id.optional(),
  targetHandle: id.optional(),
  label: z.string(),
  description: z.string().optional(),
  path: z.enum(['rounded', 'orthogonal', 'straight', 'bezier']),
  ...edgeAppearanceFields,
  color,
  manualRoute: strictManualRouteSchema.optional(),
  createdAt: time,
  updatedAt: time,
}).strict()

const strictCanvasSnapshotSchema = z.object({
  canvas: strictCanvasSchema,
  nodes: z.array(strictNodeSchema),
  edges: z.array(strictEdgeSchema),
  groups: z.array(strictGroupSchema),
}).strict()

export const workspaceBackupSchema = z.object({
  format: z.literal(BACKUP_FORMAT),
  schemaVersion: z.literal(BACKUP_SCHEMA_VERSION),
  exportedAt: time,
  workspace: strictWorkspaceSchema,
  canvases: z.array(strictCanvasSnapshotSchema).min(1, 'O backup precisa conter ao menos um canvas.'),
}).strict()

export type WorkspaceBackup = z.infer<typeof workspaceBackupSchema>

export function isSafeLocalMediaSrc(src: string): boolean {
  if (!src || src.trim() !== src) return false
  if (!src.startsWith('/') || src.startsWith('//')) return false
  if (/[\\\s\0-\x1f\x7f]/.test(src)) return false
  if (src.includes('://')) return false
  const segments = src.split('/')
  if (segments.some((segment) => segment === '..' || segment === '.')) return false
  return true
}

function isSafeLinkHref(href: string): boolean {
  const trimmed = href.trim()
  if (!trimmed) return false
  const normalized = trimmed.replace(/[\s\0-\x1f\x7f]+/g, '').toLowerCase()
  if (
    normalized.startsWith('javascript:') ||
    normalized.startsWith('vbscript:') ||
    normalized.startsWith('data:') ||
    normalized.startsWith('file:')
  ) {
    return false
  }
  return true
}

function validateRichTextDocument(node: RichText, depth = 0): void {
  if (depth > MAX_RICH_TEXT_DEPTH) {
    throw new Error('Documento textual excede a profundidade máxima permitida.')
  }
  const normalizedType = node.type.trim().toLowerCase()
  if (FORBIDDEN_RICH_TEXT_NODE_TYPES.has(normalizedType)) {
    throw new Error('Documento textual contém tipo de nó não permitido.')
  }
  if (node.type === 'text') {
    if (typeof node.text !== 'string') {
      throw new Error('Nó de texto deve possuir conteúdo textual.')
    }
    if (node.content !== undefined) {
      throw new Error('Nó de texto não pode conter filhos aninhados.')
    }
  } else if (node.text !== undefined) {
    throw new Error('Apenas nós do tipo text podem definir a propriedade text.')
  }

  if (node.attrs) {
    if (node.attrs.src !== undefined && (typeof node.attrs.src !== 'string' || !isSafeLocalMediaSrc(node.attrs.src))) {
      throw new Error('Mídia externa ou caminho inseguro não é permitido no backup.')
    }
    if (node.attrs.href !== undefined && (typeof node.attrs.href !== 'string' || !isSafeLinkHref(node.attrs.href))) {
      throw new Error('Link inseguro não é permitido no backup.')
    }
  }

  if (node.marks) {
    for (const mark of node.marks) {
      if (mark.attrs) {
        if (mark.attrs.href !== undefined && (typeof mark.attrs.href !== 'string' || !isSafeLinkHref(mark.attrs.href))) {
          throw new Error('Link inseguro não é permitido no backup.')
        }
        if (mark.attrs.src !== undefined && (typeof mark.attrs.src !== 'string' || !isSafeLocalMediaSrc(mark.attrs.src))) {
          throw new Error('Mídia externa ou caminho inseguro não é permitido no backup.')
        }
      }
    }
  }

  if (node.content) {
    for (const child of node.content) {
      validateRichTextDocument(child, depth + 1)
    }
  }
}

export function validateWorkspaceBackup(backup: WorkspaceBackup): WorkspaceBackup {
  const parsed = workspaceBackupSchema.parse(backup)
  const canvasById = new Map<string, CanvasRecord>()
  const nodeIds = new Set<string>()
  const edgeIds = new Set<string>()
  const groupIds = new Set<string>()

  const workspaceTagIds = new Set((parsed.workspace.tags ?? []).map((tag) => tag.id))

  for (const snapshot of parsed.canvases) {
    const { canvas } = snapshot
    if (canvas.workspaceId !== parsed.workspace.id) {
      throw new Error('Canvas pertence a outro projeto no backup.')
    }
    if (canvasById.has(canvas.id)) {
      throw new Error(`ID de canvas duplicado no backup: ${canvas.id}.`)
    }
    if (canvas.tagIds) {
      for (const tagId of canvas.tagIds) {
        if (!workspaceTagIds.has(tagId)) {
          throw new Error('Canvas referencia uma tag inexistente no projeto do backup.')
        }
      }
    }
    canvasById.set(canvas.id, canvas)
  }

  let hasRootCanvas = false
  for (const canvas of canvasById.values()) {
    if (canvas.parentCanvasId === null) {
      hasRootCanvas = true
      continue
    }
    if (canvas.parentCanvasId === canvas.id) {
      throw new Error('Ciclo detectado na hierarquia de canvases.')
    }
    if (!canvasById.has(canvas.parentCanvasId)) {
      throw new Error('Canvas pai referenciado não existe no backup.')
    }
  }
  if (!hasRootCanvas) {
    throw new Error('O backup precisa conter ao menos um canvas raiz.')
  }

  // Detecção de ciclos na hierarquia parentCanvasId (0 = não visitado, 1 = em visita, 2 = visitado)
  const visitState = new Map<string, 0 | 1 | 2>()
  for (const canvasId of canvasById.keys()) {
    let currentId: string | null = canvasId
    const path: string[] = []
    while (currentId !== null) {
      const state = visitState.get(currentId) ?? 0
      if (state === 1) {
        throw new Error('Ciclo detectado na hierarquia de canvases.')
      }
      if (state === 2) break
      visitState.set(currentId, 1)
      path.push(currentId)
      currentId = canvasById.get(currentId)?.parentCanvasId ?? null
    }
    for (const visitedId of path) {
      visitState.set(visitedId, 2)
    }
  }

  for (const { canvas, nodes, edges, groups } of parsed.canvases) {
    const localNodeIds = new Set<string>()
    const localGroupIds = new Set<string>()

    for (const group of groups) {
      if (group.canvasId !== canvas.id) {
        throw new Error('Grupo pertence a outro canvas no backup.')
      }
      if (groupIds.has(group.id)) {
        throw new Error(`ID de grupo duplicado no backup: ${group.id}.`)
      }
      groupIds.add(group.id)
      localGroupIds.add(group.id)
    }

    for (const node of nodes) {
      if (node.canvasId !== canvas.id) {
        throw new Error('Cartão pertence a outro canvas no backup.')
      }
      if (nodeIds.has(node.id)) {
        throw new Error(`ID de cartão duplicado no backup: ${node.id}.`)
      }
      nodeIds.add(node.id)
      localNodeIds.add(node.id)
    }

    for (const node of nodes) {
      if (node.groupId !== undefined && !localGroupIds.has(node.groupId)) {
        throw new Error('Cartão referencia um grupo inexistente no canvas.')
      }
      if (node.type === 'text') {
        validateRichTextDocument(node.data.content)
      } else if (node.type === 'shape' && node.data.content) {
        validateRichTextDocument(node.data.content)
      } else if (node.type === 'image') {
        if (node.data.src !== undefined && !isSafeLocalMediaSrc(node.data.src)) {
          throw new Error('Mídia externa ou caminho de imagem inseguro não é permitido no backup.')
        }
        if (node.data.caption !== undefined) {
          validateRichTextDocument(node.data.caption)
        }
      } else if (node.type === 'subcanvas') {
        const target = canvasById.get(node.data.targetCanvasId)
        if (!target) {
          throw new Error('Cartão de subcanvas referencia um canvas inexistente.')
        }
        if (target.parentCanvasId !== canvas.id) {
          throw new Error('Cartão de subcanvas aponta para um canvas que não é filho deste quadro.')
        }
      } else if (node.type === 'reference') {
        const hasStableTarget = typeof node.data.targetId === 'string' && node.data.targetId.length > 0
        if (!hasStableTarget) {
          const target = canvasById.get(node.data.targetCanvasId)
          if (!target) {
            throw new Error('Cartão de referência aponta para um canvas inexistente.')
          }
          if (target.id === canvas.id) {
            throw new Error('Cartão de referência não pode apontar para o próprio canvas.')
          }
        }
      }
    }

    for (const edge of edges) {
      if (edge.canvasId !== canvas.id) {
        throw new Error('Conexão pertence a outro canvas no backup.')
      }
      if (edgeIds.has(edge.id)) {
        throw new Error(`ID de conexão duplicado no backup: ${edge.id}.`)
      }
      edgeIds.add(edge.id)
      const isValidEndpoint = (endpointId: string) =>
        localNodeIds.has(endpointId) || localGroupIds.has(endpointId)
      if (edge.source === edge.target || !isValidEndpoint(edge.source) || !isValidEndpoint(edge.target)) {
        throw new Error('Conexão referencia elementos inválidos ou inexistentes no canvas.')
      }
    }
  }

  return parsed
}

export function serializeWorkspaceBackup(
  workspace: WorkspaceRecord,
  canvases: CanvasSnapshot[],
  exportedAt = Date.now(),
): string {
  const backup = validateWorkspaceBackup({
    format: BACKUP_FORMAT,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt,
    workspace,
    canvases,
  })
  return JSON.stringify(backup, null, 2)
}

export function parseWorkspaceBackup(json: string): WorkspaceBackup {
  let raw: unknown
  try {
    raw = JSON.parse(json)
  } catch {
    throw new Error('Arquivo de backup inválido: JSON malformado ou truncado.')
  }

  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error('Arquivo de backup inválido: estrutura principal incorreta.')
  }

  const envelope = raw as Record<string, unknown>
  if (envelope.format !== BACKUP_FORMAT) {
    throw new Error('Formato de backup inválido ou não reconhecido.')
  }
  if (envelope.schemaVersion !== BACKUP_SCHEMA_VERSION) {
    throw new Error(`Versão de backup não suportada: ${String(envelope.schemaVersion)}.`)
  }

  return validateWorkspaceBackup(raw as WorkspaceBackup)
}

export function resolveImportedWorkspaceName(desiredName: string, existingNames: string[]): string {
  const baseName = desiredName.trim()
  const normalize = (value: string) => value.trim().toLocaleLowerCase('pt-BR')
  const occupied = new Set(existingNames.map(normalize))

  if (!occupied.has(normalize(baseName))) {
    return baseName
  }

  const firstCopy = `${baseName} (cópia)`
  if (!occupied.has(normalize(firstCopy))) {
    return firstCopy
  }

  let index = 2
  while (occupied.has(normalize(`${baseName} (cópia ${index})`))) {
    index += 1
  }
  return `${baseName} (cópia ${index})`
}

export function remapWorkspaceBackup(
  backup: WorkspaceBackup,
  workspaceName: string,
  createId: () => string = () => crypto.randomUUID(),
): { workspace: WorkspaceRecord; canvases: CanvasSnapshot[] } {
  const newWorkspaceId = createId()
  const canvasIdMap = new Map<string, string>()
  const nodeIdMap = new Map<string, string>()
  const edgeIdMap = new Map<string, string>()
  const groupIdMap = new Map<string, string>()
  const tagIdMap = new Map<string, string>()

  for (const tag of backup.workspace.tags ?? []) {
    tagIdMap.set(tag.id, createId())
  }

  for (const snapshot of backup.canvases) {
    canvasIdMap.set(snapshot.canvas.id, createId())
    for (const group of snapshot.groups) {
      groupIdMap.set(group.id, createId())
    }
    for (const node of snapshot.nodes) {
      nodeIdMap.set(node.id, createId())
    }
    for (const edge of snapshot.edges) {
      edgeIdMap.set(edge.id, createId())
    }
  }

  const workspace: WorkspaceRecord = {
    ...backup.workspace,
    id: newWorkspaceId,
    name: workspaceName,
    ...(backup.workspace.tags !== undefined
      ? {
          tags: backup.workspace.tags.map((tag) => ({
            ...tag,
            id: tagIdMap.get(tag.id)!,
          })),
        }
      : {}),
    ...(backup.workspace.defaultStyles !== undefined
      ? { defaultStyles: structuredClone(backup.workspace.defaultStyles) }
      : {}),
  }

  const canvases: CanvasSnapshot[] = backup.canvases.map(({ canvas, nodes, edges, groups }) => {
    const newCanvasId = canvasIdMap.get(canvas.id)!
    const remappedCanvas: CanvasRecord = {
      ...canvas,
      id: newCanvasId,
      workspaceId: newWorkspaceId,
      parentCanvasId: canvas.parentCanvasId === null ? null : canvasIdMap.get(canvas.parentCanvasId)!,
      viewport: { ...canvas.viewport },
      ...(canvas.tagIds !== undefined
        ? {
            tagIds: canvas.tagIds.map((tagId) => tagIdMap.get(tagId)!),
          }
        : {}),
      ...(canvas.defaultStyles !== undefined
        ? { defaultStyles: structuredClone(canvas.defaultStyles) }
        : {}),
    }

    const remappedGroups: GroupRecord[] = groups.map((group) => ({
      ...group,
      id: groupIdMap.get(group.id)!,
      canvasId: newCanvasId,
    }))

    const remappedNodes: NodeRecord[] = nodes.map((node) => {
      const remappedCardLinks: CardLink[] | undefined = node.cardLinks?.map((link) => {
        const mappedTargetId =
          link.targetKind === 'group'
            ? (groupIdMap.get(link.targetId) ?? createId())
            : (nodeIdMap.get(link.targetId) ?? createId())
        const mappedTargetCanvasId = canvasIdMap.get(link.targetCanvasId) ?? createId()
        const mappedSourceEdgeId = link.sourceEdgeId ? edgeIdMap.get(link.sourceEdgeId) : undefined

        return {
          ...link,
          id: createId(),
          targetId: mappedTargetId,
          targetCanvasId: mappedTargetCanvasId,
          origins: [...link.origins],
          ...(mappedSourceEdgeId !== undefined ? { sourceEdgeId: mappedSourceEdgeId } : {}),
        }
      })

      const base = {
        ...node,
        id: nodeIdMap.get(node.id)!,
        canvasId: newCanvasId,
        position: { ...node.position },
        ...(node.groupId !== undefined ? { groupId: groupIdMap.get(node.groupId)! } : {}),
        ...(node.style !== undefined ? { style: { ...node.style } } : {}),
        ...(remappedCardLinks !== undefined ? { cardLinks: remappedCardLinks } : {}),
      }
      if (base.type === 'subcanvas') {
        return {
          ...base,
          data: {
            ...base.data,
            targetCanvasId: canvasIdMap.get(base.data.targetCanvasId)!,
          },
        }
      }
      if (base.type === 'reference') {
        const hasStableTarget = typeof base.data.targetId === 'string' && base.data.targetId.length > 0
        if (hasStableTarget) {
          const targetKind = base.data.targetKind ?? 'node'
          const mappedTargetId =
            targetKind === 'group'
              ? (groupIdMap.get(base.data.targetId!) ?? createId())
              : (nodeIdMap.get(base.data.targetId!) ?? createId())
          return {
            ...base,
            data: {
              ...base.data,
              targetCanvasId: canvasIdMap.get(base.data.targetCanvasId) ?? createId(),
              targetKind,
              targetId: mappedTargetId,
            },
          }
        }
        return {
          ...base,
          data: {
            ...base.data,
            targetCanvasId: canvasIdMap.get(base.data.targetCanvasId)!,
          },
        }
      }
      if (base.type === 'text') {
        return structuredClone({
          ...base,
          data: {
            ...base.data,
            content: remapRichTextMentions(base.data.content, {
              nodeIdMap,
              groupIdMap,
              canvasIdMap,
              createId,
            }),
          },
        })
      }
      if (base.type === 'shape') {
        return structuredClone({
          ...base,
          data: {
            ...base.data,
            ...(base.data.content !== undefined
              ? {
                  content: remapRichTextMentions(base.data.content, {
                    nodeIdMap,
                    groupIdMap,
                    canvasIdMap,
                    createId,
                  }),
                }
              : {}),
          },
        })
      }
      if (base.type === 'image') {
        return structuredClone({
          ...base,
          data: {
            ...base.data,
            ...(base.data.caption !== undefined
              ? {
                  caption: remapRichTextMentions(base.data.caption, {
                    nodeIdMap,
                    groupIdMap,
                    canvasIdMap,
                    createId,
                  }),
                }
              : {}),
          },
        })
      }
      return structuredClone(base)
    })

    const remappedEdges: EdgeRecord[] = edges.map((edge) => ({
      ...edge,
      id: edgeIdMap.get(edge.id)!,
      canvasId: newCanvasId,
      source: nodeIdMap.get(edge.source) ?? groupIdMap.get(edge.source)!,
      target: nodeIdMap.get(edge.target) ?? groupIdMap.get(edge.target)!,
      ...(edge.bezierControls ? { bezierControls: structuredClone(edge.bezierControls) } : {}),
      ...(edge.manualRoute !== undefined ? { manualRoute: structuredClone(edge.manualRoute) } : {}),
      ...(edge.sourceAnchor ? { sourceAnchor: { ...edge.sourceAnchor } } : {}),
      ...(edge.targetAnchor ? { targetAnchor: { ...edge.targetAnchor } } : {}),
    }))

    return {
      canvas: remappedCanvas,
      nodes: remappedNodes,
      edges: remappedEdges,
      groups: remappedGroups,
    }
  })

  return { workspace, canvases }
}
