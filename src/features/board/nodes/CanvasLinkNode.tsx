import { cardTextStyle } from '../../tools/cardTextStyle'
import type { Node, NodeProps } from '@xyflow/react'
import { AlertCircle, ArrowUpRight, Folder, Layers, Link2 } from 'lucide-react'
import { isStableReferenceCard } from '../../../core/domain/cardLinks'
import { getCardVisualStyle } from '../nodeStyle'
import type { ReferenceNodeData, SubcanvasNodeData } from '../types'
import { CardLinksSection } from './CardLinksSection'
import { ContextualBar } from './ContextualBar'
import { NodeHandles } from './NodeHandles'
import { ResizeHandles } from './ResizeHandles'
import { SubcanvasPreview } from './SubcanvasPreview'

export function SubcanvasNode({ data, selected }: NodeProps<Node<SubcanvasNodeData, 'subcanvas'>>) {
  const { record, callbacks } = data
  const isSingleSelected = Boolean(selected) && callbacks.singleSelectedNodeId === record.id
  const showControls = isSingleSelected && !callbacks.isConnecting
  const isResizing = callbacks.resizingNodeId === record.id
  const isConnectTarget =
    callbacks.connectKeyboardTargetId === record.id &&
    callbacks.connectSourceId !== null &&
    callbacks.connectSourceId !== record.id
  const previewBorderColor =
    callbacks.borderPreviewNodeId === record.id ? callbacks.borderPreviewColor ?? null : null
  const { cardStyle, titleStyle, fillOpacityPercent, borderOpacityPercent, isBorderPreview } =
    getCardVisualStyle(record, Boolean(selected), previewBorderColor)

  const openTarget = (event: React.MouseEvent) => {
    event.stopPropagation()
    callbacks.onNavigateTarget(record.data.targetCanvasId, record.id)
  }

  return (
    <article
      className="nexora-card nexora-subcanvas-card"
      style={cardStyle}
      data-selected={selected ? 'true' : 'false'}
      data-border-preview={isBorderPreview ? 'true' : 'false'}
      data-resizing={isResizing ? 'true' : 'false'}
      data-fill-opacity={String(fillOpacityPercent)}
      data-border-opacity={String(borderOpacityPercent)}
      data-connect-target={isConnectTarget ? 'true' : 'false'}
      data-testid={`node-${record.id}`}
      onDoubleClick={openTarget}
    >
      <NodeHandles nodeId={record.id} callbacks={callbacks} />
      {showControls && <ResizeHandles nodeId={record.id} callbacks={callbacks} />}
      {showControls && <ContextualBar record={record} callbacks={callbacks} />}

      <SubcanvasPreview
        targetCanvasId={record.data.targetCanvasId}
        title={record.data.title}
        revision={record.updatedAt}
      />

      <div className="nexora-subcanvas-footer">
        <div className="nexora-subcanvas-meta">
          <h3 className="nexora-subcanvas-title" style={{ ...titleStyle, ...cardTextStyle(record.data.typography, 'title') }}>
            {record.data.title}
          </h3>
          <span className="nexora-card-kind">
            <Layers size={12} strokeWidth={1.5} aria-hidden="true" />
            Subcanvas
          </span>
        </div>
        <button
          type="button"
          className="nexora-open-badge nodrag nopan"
          aria-label={`Abrir subcanvas ${record.data.title}`}
          title={`Abrir ${record.data.title}`}
          onClick={openTarget}
        >
          <ArrowUpRight size={16} strokeWidth={1.5} />
        </button>
      </div>
      <CardLinksSection record={record} callbacks={callbacks} />
    </article>
  )
}

export function ReferenceNode({ data, selected }: NodeProps<Node<ReferenceNodeData, 'reference'>>) {
  const { record, callbacks } = data
  const isSingleSelected = Boolean(selected) && callbacks.singleSelectedNodeId === record.id
  const showControls = isSingleSelected && !callbacks.isConnecting
  const isResizing = callbacks.resizingNodeId === record.id
  const isConnectTarget =
    callbacks.connectKeyboardTargetId === record.id &&
    callbacks.connectSourceId !== null &&
    callbacks.connectSourceId !== record.id
  const previewBorderColor =
    callbacks.borderPreviewNodeId === record.id ? callbacks.borderPreviewColor ?? null : null
  const { cardStyle, titleStyle, fillOpacityPercent, borderOpacityPercent, isBorderPreview } =
    getCardVisualStyle(record, Boolean(selected), previewBorderColor)

  const resolvedTarget = callbacks.resolveReferenceTarget?.(record)
  const isStableLink = resolvedTarget ? resolvedTarget.isStableTarget : isStableReferenceCard(record)
  const isAvailable = resolvedTarget ? resolvedTarget.available : true
  const displayName = resolvedTarget ? resolvedTarget.displayName : record.data.title

  const openTarget = (event: React.MouseEvent) => {
    event.stopPropagation()
    if (!isAvailable) return
    if (isStableLink && resolvedTarget && callbacks.onNavigateCardLink) {
      callbacks.onNavigateCardLink(
        record.id,
        resolvedTarget.targetCanvasId,
        resolvedTarget.targetId,
        resolvedTarget.targetKind === 'group' ? 'group' : 'node',
      )
      return
    }
    callbacks.onNavigateTarget(record.data.targetCanvasId, record.id)
  }

  return (
    <article
      className="nexora-card nexora-reference-card"
      style={cardStyle}
      data-selected={selected ? 'true' : 'false'}
      data-border-preview={isBorderPreview ? 'true' : 'false'}
      data-resizing={isResizing ? 'true' : 'false'}
      data-fill-opacity={String(fillOpacityPercent)}
      data-border-opacity={String(borderOpacityPercent)}
      data-connect-target={isConnectTarget ? 'true' : 'false'}
      data-stable-link={isStableLink ? 'true' : 'false'}
      data-target-kind={resolvedTarget?.targetKind ?? 'canvas'}
      data-unavailable={isAvailable ? 'false' : 'true'}
      data-testid={`node-${record.id}`}
      onDoubleClick={openTarget}
    >
      <NodeHandles nodeId={record.id} callbacks={callbacks} />
      {showControls && <ResizeHandles nodeId={record.id} callbacks={callbacks} />}
      {showControls && <ContextualBar record={record} callbacks={callbacks} />}

      {isStableLink ? (
        <div className="nexora-reference-top">
          <div className="nexora-reference-stable-main">
            {isAvailable ? (
              resolvedTarget?.targetKind === 'group' ? (
                <Folder size={16} strokeWidth={1.75} className="nexora-reference-stable-icon" aria-hidden="true" />
              ) : (
                <Link2 size={16} strokeWidth={1.75} className="nexora-reference-stable-icon" aria-hidden="true" />
              )
            ) : (
              <AlertCircle size={16} strokeWidth={1.75} className="nexora-reference-stable-icon" aria-hidden="true" />
            )}
            <h3
              className="nexora-reference-title"
              style={{ ...titleStyle, ...cardTextStyle(record.data.typography, 'title') }}
            >
              {displayName}
            </h3>
          </div>
          <button
            type="button"
            className="nexora-open-badge nodrag nopan"
            disabled={!isAvailable}
            aria-label={isAvailable ? `Abrir vínculo ${displayName}` : 'Destino indisponível'}
            title={isAvailable ? `Abrir ${displayName}` : 'Destino indisponível'}
            onClick={openTarget}
          >
            <ArrowUpRight size={16} strokeWidth={1.5} />
          </button>
        </div>
      ) : (
        <>
          <div className="nexora-reference-top">
            <div className="nexora-subcanvas-meta">
              <span className="nexora-card-kind">
                <Link2 size={12} strokeWidth={1.5} aria-hidden="true" />
                Referência
              </span>
              <h3 className="nexora-reference-title" style={{ ...titleStyle, ...cardTextStyle(record.data.typography, 'title') }}>
                {record.data.title}
              </h3>
            </div>
            <button
              type="button"
              className="nexora-open-badge nodrag nopan"
              aria-label={`Abrir referência ${record.data.title}`}
              title={`Abrir ${record.data.title}`}
              onClick={openTarget}
            >
              <ArrowUpRight size={16} strokeWidth={1.5} />
            </button>
          </div>

          {record.data.description && record.data.description.trim().length > 0 && (
            <p className="nexora-reference-desc" style={cardTextStyle(record.data.typography, 'body')}>{record.data.description}</p>
          )}
        </>
      )}
      <CardLinksSection record={record} callbacks={callbacks} />
    </article>
  )
}
