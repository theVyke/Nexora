import { z } from 'zod'
import { cardTypographySchema } from './noteFonts'

const id = z.string().min(1)
const text = z.string().trim().min(1)
const time = z.number().int().nonnegative()
const version = z.literal(1)
const color = z.string().regex(/^#[\da-f]{6}$/i)

export function normalizeTagName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR')
}

export const workspaceTagSchema = z.object({
  id,
  name: text,
  color,
})

export const workspaceTagsSchema = z.array(workspaceTagSchema).superRefine((tags, ctx) => {
  const seenIds = new Set<string>()
  const seenNames = new Set<string>()
  tags.forEach((tag, index) => {
    if (seenIds.has(tag.id)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `ID de tag duplicado: ${tag.id}.`,
        path: [index, 'id'],
      })
    } else {
      seenIds.add(tag.id)
    }

    const normalizedName = normalizeTagName(tag.name)
    if (seenNames.has(normalizedName)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Nome de tag duplicado: ${tag.name}.`,
        path: [index, 'name'],
      })
    } else {
      seenNames.add(normalizedName)
    }
  })
})

export const canvasTagIdsSchema = z.array(id).superRefine((tagIds, ctx) => {
  const seen = new Set<string>()
  tagIds.forEach((tagId, index) => {
    if (seen.has(tagId)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Tag duplicada no canvas: ${tagId}.`,
        path: [index],
      })
    } else {
      seen.add(tagId)
    }
  })
})

const entityBaseSchema = z.object({
  id,
  name: text,
  description: z.string(),
  createdAt: time,
  updatedAt: time,
})

export const positionSchema = z.object({ x: z.number().finite(), y: z.number().finite() })
export const viewportSchema = positionSchema.extend({ zoom: z.number().finite().positive() })
export const workspaceSchema = entityBaseSchema.extend({
  tags: workspaceTagsSchema.optional(),
  defaultStyles: z.lazy(() => nodeStyleDefaultsMapSchema).optional(),
})
export const canvasSchema = entityBaseSchema.extend({
  workspaceId: id,
  parentCanvasId: id.nullable(),
  viewport: viewportSchema,
  tagIds: canvasTagIdsSchema.optional(),
  defaultStyles: z.lazy(() => nodeStyleDefaultsMapSchema).optional(),
})

export type RichText = {
  type: string
  text?: string | undefined
  content?: RichText[] | undefined
  attrs?: Record<string, unknown> | undefined
  marks?: Array<{ type: string; attrs?: Record<string, unknown> | undefined }> | undefined
}

const richTextSchema: z.ZodType<RichText> = z.lazy(() =>
  z.object({
    type: text,
    text: z.string().optional(),
    content: z.array(richTextSchema).optional(),
    attrs: z.record(z.string(), z.unknown()).optional(),
    marks: z.array(z.object({ type: text, attrs: z.record(z.string(), z.unknown()).optional() })).optional(),
  }),
)

const RICH_TEXT_BLOCK_NODES = new Set(['doc', 'blockquote', 'bulletList', 'orderedList', 'listItem', 'taskList', 'taskItem'])

export function richTextDocument(value = ''): RichText {
  return {
    type: 'doc',
    content: [{ type: 'paragraph', ...(value ? { content: [{ type: 'text', text: value }] } : {}) }],
  }
}

function collectRichTextPlainText(node: RichText | undefined): string {
  if (!node) return ''
  if (typeof node.text === 'string') return node.text
  if (node.type === 'mention') {
    const label = typeof node.attrs?.label === 'string' ? node.attrs.label.trim() : ''
    return label
  }
  if (node.type === 'hardBreak') return ' '
  if (!Array.isArray(node.content) || node.content.length === 0) return ''

  const separator = RICH_TEXT_BLOCK_NODES.has(node.type) ? ' ' : ''
  return node.content
    .map((child) => collectRichTextPlainText(child))
    .filter((part) => part.length > 0)
    .join(separator)
}

export function extractRichTextPlainText(document: RichText | undefined): string {
  return collectRichTextPlainText(document).replace(/\s+/g, ' ').trim()
}

export const textAlignmentSchema = z.enum(['left', 'center', 'right'])
export type TextAlignment = z.infer<typeof textAlignmentSchema>
export const titleMarkSchema = z.enum(['bold', 'italic', 'strike'])
export type TitleMark = z.infer<typeof titleMarkSchema>

export const textDescriptionStateSchema = z.enum(['absent', 'open', 'collapsed'])

export const nodeStyleSchema = z.object({
  backgroundColor: color.optional(),
  borderColor: color.optional(),
  borderOpacity: z.number().min(0).max(1).optional(),
  borderRadius: z.number().finite().min(0).optional(),
  titleColor: color.optional(),
  bodyColor: color.optional(),
  fillOpacity: z.number().min(0).max(1).optional(),
})

export const nodeTypeKeySchema = z.enum(['text', 'image', 'shape', 'subcanvas', 'reference'])
export type NodeTypeKey = z.infer<typeof nodeTypeKeySchema>

export const nodeStylePresetSchema = z.object({
  style: nodeStyleSchema.optional(),
  width: z.number().finite().positive().optional(),
  height: z.number().finite().positive().optional(),
  typography: cardTypographySchema.optional(),
  titleAlignment: textAlignmentSchema.optional(),
  titleMarks: z.array(titleMarkSchema).optional(),
  presentation: z.enum(['note', 'free']).optional(),
}).strict()
export type NodeStylePreset = z.infer<typeof nodeStylePresetSchema>

export const nodeStyleDefaultsMapSchema = z.object({
  text: nodeStylePresetSchema.optional(),
  image: nodeStylePresetSchema.optional(),
  shape: nodeStylePresetSchema.optional(),
  subcanvas: nodeStylePresetSchema.optional(),
  reference: nodeStylePresetSchema.optional(),
}).strict()
export type NodeStyleDefaultsMap = z.infer<typeof nodeStyleDefaultsMapSchema>

export const linkTargetKindSchema = z.enum(['node', 'group'])
export type LinkTargetKind = z.infer<typeof linkTargetKindSchema>

export const linkOriginSchema = z.enum(['explicit', 'edge', 'mention'])
export type LinkOrigin = z.infer<typeof linkOriginSchema>

export const cardLinkSchema = z.object({
  id,
  targetKind: linkTargetKindSchema,
  targetId: id,
  targetCanvasId: id,
  label: z.string().optional(),
  origins: z.array(linkOriginSchema).min(1),
  sourceEdgeId: id.optional(),
  createdAt: time,
}).strict()
export type CardLink = z.infer<typeof cardLinkSchema>

export const nodeBaseSchema = z.object({
  id,
  canvasId: id,
  groupId: id.optional(),
  position: positionSchema,
  width: z.number().finite().positive(),
  height: z.number().finite().positive(),
  zIndex: z.number().int(),
  style: nodeStyleSchema.optional(),
  cardLinks: z.array(cardLinkSchema).optional(),
  schemaVersion: version,
  createdAt: time,
  updatedAt: time,
})

const targetSchema = z.object({
  title: text,
  targetCanvasId: id,
  targetKind: linkTargetKindSchema.optional(),
  targetId: id.optional(),
  description: z.string().optional(),
  typography: cardTypographySchema.optional(),
})

export const shapeKindSchema = z.enum(['rectangle', 'circle', 'triangle'])

export const imageCropSchema = z
  .object({
    x: z.number().finite().min(0).lt(1),
    y: z.number().finite().min(0).lt(1),
    width: z.number().finite().gt(0).max(1),
    height: z.number().finite().gt(0).max(1),
  })
  .refine((crop) => crop.x + crop.width <= 1 + 1e-9 && crop.y + crop.height <= 1 + 1e-9, {
    message: 'A área de recorte deve permanecer dentro dos limites da imagem original.',
  })

export const nodeSchema = z.discriminatedUnion('type', [
  nodeBaseSchema.extend({
    type: z.literal('text'),
    data: z.object({
      title: z.string(),
      content: richTextSchema.refine((document) => document.type === 'doc'),
      presentation: z.enum(['note', 'free']),
      descriptionState: textDescriptionStateSchema.optional(),
      titleAlignment: textAlignmentSchema.optional(),
      titleMarks: z.array(titleMarkSchema).optional(),
      typography: cardTypographySchema.optional(),
    }),
  }),
  nodeBaseSchema.extend({
    type: z.literal('image'),
    data: z.object({
      title: text,
      description: z.string(),
      titleMarks: z.array(titleMarkSchema).optional(),
      typography: cardTypographySchema.optional(),
      caption: richTextSchema.refine((document) => document.type === 'doc').optional(),
      textExpanded: z.boolean().optional(),
      crop: imageCropSchema.optional(),
      src: z.string().optional(),
      assetId: id.optional(),
      pixelWidth: z.number().int().positive().optional(),
      pixelHeight: z.number().int().positive().optional(),
      detailsVisible: z.boolean().optional(),
    }),
  }),
  nodeBaseSchema.extend({
    type: z.literal('shape'),
    data: z.object({
      kind: shapeKindSchema,
      title: z.string(),
      // `title` is the indexable name of the shape. The visible text lives in
      // its own fields so changing the shape's label never changes its content.
      contentTitle: z.string().optional(),
      content: richTextSchema.refine((document) => document.type === 'doc').optional(),
      titleAlignment: textAlignmentSchema.optional(),
      titleMarks: z.array(titleMarkSchema).optional(),
      typography: cardTypographySchema.optional(),
    }),
  }),
  nodeBaseSchema.extend({ type: z.literal('subcanvas'), data: targetSchema }),
  nodeBaseSchema.extend({ type: z.literal('reference'), data: targetSchema }),
])

export const groupPaddingSchema = z.object({
  top: z.number().finite().min(0),
  right: z.number().finite().min(0),
  bottom: z.number().finite().min(0),
  left: z.number().finite().min(0),
}).strict()

export type GroupPadding = z.infer<typeof groupPaddingSchema>

export const groupSchema = z.object({
  id,
  canvasId: id,
  name: text,
  color: color.optional(),
  fillOpacity: z.number().min(0).max(1).optional(),
  padding: groupPaddingSchema.optional(),
  schemaVersion: version,
  createdAt: time,
  updatedAt: time,
})

const bendSchema = z.object({
  axis: z.enum(['x', 'y']),
  position: z.number().finite(),
}).strict()

export const manualRouteSchema = bendSchema.extend({
  bends: z.array(bendSchema).optional(),
})

export const edgeStrokeFinishSchema = z.enum(['clean', 'hand-drawn'])
export type EdgeStrokeFinish = z.infer<typeof edgeStrokeFinishSchema>

export const edgeAnchorModeSchema = z.enum(['auto', 'fixed', 'perimeter', 'internal'])
export type EdgeAnchorMode = z.infer<typeof edgeAnchorModeSchema>

export const edgeAnchorSchema = z.object({
  mode: edgeAnchorModeSchema,
  x: z.number().finite().min(0).max(1).optional(),
  y: z.number().finite().min(0).max(1).optional(),
  side: z.enum(['top', 'right', 'bottom', 'left']).optional(),
}).strict()
export type EdgeAnchor = z.infer<typeof edgeAnchorSchema>

export const edgeLayerSchema = z.enum(['behind', 'above'])
export type EdgeLayer = z.infer<typeof edgeLayerSchema>

export const edgeLabelTypographySchema = z.object({
  fontId: z.string().min(1).optional(),
  fontSize: z.number().int().min(10).max(100).optional(),
  marks: z.array(titleMarkSchema).optional(),
}).strict()
export type EdgeLabelTypography = z.infer<typeof edgeLabelTypographySchema>

export const edgeAppearanceFields = {
  bezierControls: z.object({
    source: positionSchema.strict().optional(),
    target: positionSchema.strict().optional(),
  }).strict().optional(),
  direction: z.enum(['none', 'forward', 'reverse', 'both']),
  strokeWidth: z.number().finite().min(0.5).max(8).optional(),
  strokePattern: z.enum(['solid', 'dashed', 'dotted']).optional(),
  strokeOpacity: z.number().finite().min(0).max(1).optional(),
  strokeFinish: edgeStrokeFinishSchema.optional(),
  sourceAnchor: edgeAnchorSchema.optional(),
  targetAnchor: edgeAnchorSchema.optional(),
  avoidObstacles: z.boolean().optional(),
  layer: edgeLayerSchema.optional(),
  labelTypography: edgeLabelTypographySchema.optional(),
  labelPosition: z.object({
    t: z.number().finite().min(0).max(1),
    offset: z.number().finite(),
  }).strict().optional(),
}

export const edgeSchema = z.object({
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
  manualRoute: manualRouteSchema.optional(),
  createdAt: time,
  updatedAt: time,
})

export const canvasSnapshotSchema = z.object({
  canvas: canvasSchema,
  nodes: z.array(nodeSchema),
  edges: z.array(edgeSchema),
  groups: z.array(groupSchema),
})

export type Position = z.infer<typeof positionSchema>
export type Viewport = z.infer<typeof viewportSchema>
export type WorkspaceTag = z.infer<typeof workspaceTagSchema>
export type WorkspaceRecord = z.infer<typeof workspaceSchema>
export type CanvasRecord = z.infer<typeof canvasSchema>
export type NodeStyle = z.infer<typeof nodeStyleSchema>
export type TextDescriptionState = z.infer<typeof textDescriptionStateSchema>
export type ShapeKind = z.infer<typeof shapeKindSchema>
export type ImageCrop = z.infer<typeof imageCropSchema>
export type NodeRecord = z.infer<typeof nodeSchema>
export type TextNodeRecord = Extract<NodeRecord, { type: 'text' }>
export type ImageNodeRecord = Extract<NodeRecord, { type: 'image' }>
export type ShapeNodeRecord = Extract<NodeRecord, { type: 'shape' }>
export type SubcanvasCard = Extract<NodeRecord, { type: 'subcanvas' }>
export type ReferenceCard = Extract<NodeRecord, { type: 'reference' }>
export type GroupRecord = z.infer<typeof groupSchema>
export type ManualRoute = z.infer<typeof manualRouteSchema>
export type EdgeRecord = z.infer<typeof edgeSchema>
export type CanvasSnapshot = z.infer<typeof canvasSnapshotSchema>

export function getTextNodePlainSearchText(node: TextNodeRecord): string {
  const title = node.data.title.trim()
  const body = extractRichTextPlainText(node.data.content)
  return [title, body].filter((part) => part.length > 0).join(' ')
}
