import { richTextDocument } from '../../../core/domain/canvas'
import type { CSSProperties } from 'react'
import { cardTextStyle } from '../../tools/cardTextStyle'
import { NoteEditor } from '../../tools/NoteEditor'
import { getTitleMarkStyle } from '../../tools/titleFormatting'
import type { Node, NodeProps } from '@xyflow/react'
import { TRIANGLE_SVG_POINTS } from '../edges/shapeGeometry'
import { getCardVisualStyle } from '../nodeStyle'
import { isRichTextEmpty, RichTextView } from '../richText'
import type { ShapeNodeData } from '../types'
import { richTextToJsonContent } from '../types'
import { ContextualBar } from './ContextualBar'
import { CardLinksSection } from './CardLinksSection'
import { NodeHandles } from './NodeHandles'
import { ResizeHandles } from './ResizeHandles'

type TriangleStyleVars = CSSProperties & {
  '--nexora-shape-fill'?: string
  '--nexora-shape-stroke'?: string
}

export function ShapeNode({ data, selected }: NodeProps<Node<ShapeNodeData, 'shape'>>) {
  const { record, callbacks } = data
  const isEditing = callbacks.editingNodeId === record.id
  const isTriangle = record.data.kind === 'triangle'
  const isSingleSelected = Boolean(selected) && callbacks.singleSelectedNodeId === record.id
  const showControls = isSingleSelected && !callbacks.isConnecting && !isEditing
  const isResizing = callbacks.resizingNodeId === record.id
  const isConnectTarget =
    callbacks.connectKeyboardTargetId === record.id &&
    callbacks.connectSourceId !== null &&
    callbacks.connectSourceId !== record.id
  const previewBorderColor =
    callbacks.borderPreviewNodeId === record.id ? callbacks.borderPreviewColor ?? null : null
  const {
    cardStyle,
    titleStyle,
    bodyStyle,
    fillOpacityPercent,
    borderOpacityPercent,
    isBorderPreview,
  } = getCardVisualStyle(record, Boolean(selected), previewBorderColor)
  const shapeCardStyle: TriangleStyleVars | undefined = isTriangle
    ? {
        ...(cardStyle ?? {}),
        ...(cardStyle?.backgroundColor
          ? { '--nexora-shape-fill': String(cardStyle.backgroundColor) }
          : {}),
        ...(cardStyle?.borderColor
          ? { '--nexora-shape-stroke': String(cardStyle.borderColor) }
          : {}),
      }
    : cardStyle
  const trimmedTitle = record.data.title.trim()
  const contentTitle = record.data.contentTitle?.trim() ?? ''
  const content = record.data.content ?? richTextDocument('')
  const hasContent = contentTitle.length > 0 || !isRichTextEmpty(content)
  const accessibleLabel =
    trimmedTitle.length > 0
      ? trimmedTitle
      : record.data.kind === 'circle'
        ? 'Círculo'
        : record.data.kind === 'triangle'
          ? 'Triângulo'
          : 'Retângulo'

  return (
    <div
      className="nexora-card nexora-shape-card"
      style={shapeCardStyle}
      aria-label={accessibleLabel}
      data-shape-kind={record.data.kind}
      data-selected={selected ? 'true' : 'false'}
      data-editing={isEditing ? 'true' : 'false'}
      data-border-preview={isBorderPreview ? 'true' : 'false'}
      data-resizing={isResizing ? 'true' : 'false'}
      data-fill-opacity={String(fillOpacityPercent)}
      data-border-opacity={String(borderOpacityPercent)}
      data-connect-target={isConnectTarget ? 'true' : 'false'}
      data-testid={`node-${record.id}`}
      onDoubleClick={(event) => {
        event.stopPropagation()
        callbacks.onStartEdit(record.id)
      }}
    >
      {isTriangle && (
        <svg
          className="nexora-shape-triangle-svg"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
          data-testid={`shape-triangle-svg-${record.id}`}
        >
          <polygon
            className="nexora-shape-triangle-polygon"
            points={TRIANGLE_SVG_POINTS}
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      )}
      <NodeHandles nodeId={record.id} callbacks={callbacks} shapeKind={record.data.kind} />
      {showControls && <ResizeHandles hintSquareLock nodeId={record.id} callbacks={callbacks} />}
      {showControls && <ContextualBar record={record} callbacks={callbacks} />}
      {isEditing ? (
        <div className="nexora-shape-editor nodrag nopan nowheel">
          <NoteEditor
            title={contentTitle}
            content={richTextToJsonContent(content)}
            initialFocus={callbacks.editingInitialFocus ?? 'title'}
            titleAlignment={record.data.titleAlignment}
            titleMarks={record.data.titleMarks}
            enableAlignment
            enableTitleMarks
            enableTypography
            typography={record.data.typography}
            titleLabel="Título da forma"
            titlePlaceholder="Título da forma"
            contentAriaLabel="Conteúdo da forma"
            allowEmptyContent
            shapeMode
            titleStyle={titleStyle}
            bodyStyle={bodyStyle}
            linkTargetOptions={callbacks.getMentionTargetOptions?.(record.id)}
            onConfirm={(nextTitle, nextContent, nextAlignment, nextMarks, typography) =>
              callbacks.onConfirmEdit(record.id, nextTitle, nextContent, nextAlignment, nextMarks, typography)
            }
            onCancel={() => callbacks.onCancelEdit(record.id)}
          />
        </div>
      ) : hasContent ? (
        <div
          className="nexora-shape-content nowheel"
          title="Dê dois cliques para editar o texto da forma"
        >
          {contentTitle.length > 0 && (
            <h3
              className="nexora-shape-title"
              style={{ ...titleStyle, ...cardTextStyle(record.data.typography, 'title'), ...getTitleMarkStyle(record.data.titleMarks), textAlign: record.data.titleAlignment }}
              data-testid="shape-content-title"
            >
              {contentTitle}
            </h3>
          )}
          {!isRichTextEmpty(content) && (
            <div className="nexora-shape-body" style={{ ...bodyStyle, ...cardTextStyle(record.data.typography, 'body') }} data-testid="shape-content-body">
              <RichTextView
                document={content}
                onToggleTask={
                  callbacks.onToggleTaskItem
                    ? (taskIndex, nextChecked) => callbacks.onToggleTaskItem?.(record.id, taskIndex, nextChecked)
                    : undefined
                }
                resolveMention={callbacks.resolveMentionTarget}
                onOpenMention={
                  callbacks.onNavigateCardLink
                    ? (targetCanvasId, targetId, targetKind) => callbacks.onNavigateCardLink?.(record.id, targetCanvasId, targetId, targetKind)
                    : undefined
                }
              />
            </div>
          )}
        </div>
      ) : null}
      <CardLinksSection record={record} callbacks={callbacks} />
    </div>
  )
}
