import '../contrast.css'
import type { CSSProperties } from 'react'
import type { Node, NodeProps } from '@xyflow/react'
import { cardTextStyle } from '../../tools/cardTextStyle'
import { AlertTriangle, ChevronDown, ChevronUp, Plus } from 'lucide-react'
import { getTitleMarkStyle } from '../../tools/titleFormatting'
import { NoteEditor } from '../../tools/NoteEditor'
import { getUncertainContrastMessage, useTextNodeContrast } from '../contrast'
import { getCardVisualStyle } from '../nodeStyle'
import {
  canAddTextDescription,
  canCollapseTextDescription,
  canExpandTextDescription,
  getBodyStyleFromNode,
  getTextDescriptionState,
} from '../progressiveNotes'
import '../progressiveNotes.css'
import { isRichTextEmpty, RichTextView } from '../richText'
import { richTextToJsonContent, type TextNodeData } from '../types'
import { CardLinksSection } from './CardLinksSection'
import { ContextualBar } from './ContextualBar'
import { NodeHandles } from './NodeHandles'
import { ResizeHandles } from './ResizeHandles'

export function TextNode({ data, selected }: NodeProps<Node<TextNodeData, 'text'>>) {
  const { record, callbacks } = data
  const isEditing = callbacks.editingNodeId === record.id
  const isFree = record.data.presentation === 'free'
  const isSingleSelected = Boolean(selected) && callbacks.singleSelectedNodeId === record.id
  const showControls = isSingleSelected && !callbacks.isConnecting && !isEditing
  const isResizing = callbacks.resizingNodeId === record.id
  const isConnectTarget =
    callbacks.connectKeyboardTargetId === record.id &&
    callbacks.connectSourceId !== null &&
    callbacks.connectSourceId !== record.id
  const hasBody = !isRichTextEmpty(record.data.content)
  const descriptionState = getTextDescriptionState(record)
  const isTitleOnly = descriptionState === 'absent'
  const isCollapsed = descriptionState === 'collapsed'
  const canAddDesc = canAddTextDescription(record)
  const canCollapse = canCollapseTextDescription(record)
  const canExpand = canExpandTextDescription(record)
  const titleSizeStyle = cardTextStyle(record.data.typography, 'title')
  const bodyStyle = {
    ...getBodyStyleFromNode(record),
    ...cardTextStyle(record.data.typography, 'body'),
  } as CSSProperties
  const highlightQuery =
    callbacks.revealedSearchMatch?.nodeId === record.id
      ? callbacks.revealedSearchMatch.query
      : undefined
  const previewBorderColor =
    callbacks.borderPreviewNodeId === record.id ? callbacks.borderPreviewColor ?? null : null
  const { cardStyle, titleStyle, fillOpacityPercent, borderOpacityPercent, isBorderPreview } =
    getCardVisualStyle(record, Boolean(selected), previewBorderColor)
  const contrast = useTextNodeContrast(record)
  const contrastVarsStyle = {
    '--nx-auto-title': contrast.titleColor,
    '--nx-auto-body': contrast.bodyColor,
  } as CSSProperties
  const mergedCardStyle: CSSProperties = cardStyle
    ? { ...contrastVarsStyle, ...cardStyle }
    : contrastVarsStyle
  const uncertainMessage = contrast.uncertain
    ? getUncertainContrastMessage(contrast.uncertainReason)
    : null
  const uncertainIndicator =
    contrast.uncertain && !isEditing ? (
      <button
        type="button"
        className="nx-contrast-uncertain nodrag nopan"
        data-testid={`contrast-uncertain-${record.id}`}
        aria-label={
          uncertainMessage ?? 'Contraste incerto. Ajuste a cor manualmente em Propriedades.'
        }
        title={uncertainMessage ?? undefined}
        onMouseDown={(event) => event.stopPropagation()}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation()
          if (callbacks.propertiesOpenNodeId !== record.id) {
            callbacks.onToggleProperties(record.id)
          }
        }}
      >
        <AlertTriangle
          size={12}
          strokeWidth={1.75}
          className="nx-contrast-uncertain-icon"
          aria-hidden="true"
        />
        <span className="nx-contrast-uncertain-label">Contraste incerto</span>
      </button>
    ) : null

  if (isEditing) {
    return (
      <div
        className={`${isFree ? 'nexora-free-card' : 'nexora-card nexora-note-card'} nodrag nopan nowheel`}
        style={contrastVarsStyle}
        data-editing="true"
        data-description-state={callbacks.editingDescriptionState ?? descriptionState ?? 'legacy'}
        data-contrast-tone={contrast.tone}
        data-contrast-uncertain={contrast.uncertain ? 'true' : 'false'}
        data-testid={`node-${record.id}`}
        onKeyDown={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <NodeHandles nodeId={record.id} callbacks={callbacks} />
        <NoteEditor
          title={record.data.title}
          content={richTextToJsonContent(record.data.content)}
          descriptionState={callbacks.editingDescriptionState ?? descriptionState}
          initialFocus={callbacks.editingInitialFocus ?? 'title'}
          cardStyle={cardStyle}
          titleStyle={titleStyle}
          bodyStyle={bodyStyle}
          isTransparent={fillOpacityPercent === 0}
          titleAlignment={record.data.titleAlignment}
          titleMarks={record.data.titleMarks}
          typography={record.data.typography}
          enableTypography
          enableAlignment
          linkTargetOptions={callbacks.getMentionTargetOptions?.(record.id)}
          onConfirm={(nextTitle, nextContent, nextAlignment, nextMarks, typography) =>
            callbacks.onConfirmEdit(record.id, nextTitle, nextContent, nextAlignment, nextMarks, typography)
          }
          onCancel={() => callbacks.onCancelEdit(record.id)}
        />
      </div>
    )
  }

  if (isFree) {
    return (
      <div
        className="nexora-free-card"
        style={mergedCardStyle}
        data-selected={selected ? 'true' : 'false'}
        data-border-preview={isBorderPreview ? 'true' : 'false'}
        data-resizing={isResizing ? 'true' : 'false'}
        data-fill-opacity={String(fillOpacityPercent)}
        data-border-opacity={String(borderOpacityPercent)}
        data-connect-target={isConnectTarget ? 'true' : 'false'}
        data-contrast-tone={contrast.tone}
        data-contrast-uncertain={contrast.uncertain ? 'true' : 'false'}
        data-testid={`node-${record.id}`}
        onDoubleClick={(event) => {
          event.stopPropagation()
          callbacks.onStartEdit(record.id)
        }}
      >
        <NodeHandles nodeId={record.id} callbacks={callbacks} />
        {showControls && <ResizeHandles hintSquareLock nodeId={record.id} callbacks={callbacks} />}
        {showControls && <ContextualBar record={record} callbacks={callbacks} />}
        {uncertainIndicator}
        {record.data.title.trim().length > 0 && (
          <p className="nexora-free-title" style={{ ...titleStyle, ...titleSizeStyle, ...getTitleMarkStyle(record.data.titleMarks), textAlign: record.data.titleAlignment }}>
            {record.data.title}
          </p>
        )}
        {hasBody && (
          <div className="nexora-free-body" style={bodyStyle}>
            <RichTextView
              document={record.data.content}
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
        <CardLinksSection record={record} callbacks={callbacks} />
      </div>
    )
  }

  return (
    <article
      className="nexora-card nexora-note-card"
      style={mergedCardStyle}
      data-selected={selected ? 'true' : 'false'}
      data-border-preview={isBorderPreview ? 'true' : 'false'}
      data-resizing={isResizing ? 'true' : 'false'}
      data-fill-opacity={String(fillOpacityPercent)}
      data-border-opacity={String(borderOpacityPercent)}
      data-description-state={descriptionState ?? 'legacy'}
      data-connect-target={isConnectTarget ? 'true' : 'false'}
      data-contrast-tone={contrast.tone}
      data-contrast-uncertain={contrast.uncertain ? 'true' : 'false'}
      data-testid={`node-${record.id}`}
      onDoubleClick={(event) => {
        event.stopPropagation()
        callbacks.onStartEdit(record.id)
      }}
    >
      <NodeHandles nodeId={record.id} callbacks={callbacks} />
      {showControls && <ResizeHandles hintSquareLock nodeId={record.id} callbacks={callbacks} />}
      {showControls && <ContextualBar record={record} callbacks={callbacks} />}
      {uncertainIndicator}
      <header className="nexora-note-header" data-title-alignment={record.data.titleAlignment}>
        <h3 className="nexora-note-title" style={{ ...titleStyle, ...titleSizeStyle, ...getTitleMarkStyle(record.data.titleMarks), textAlign: record.data.titleAlignment }}>
          {record.data.title.trim().length > 0 ? record.data.title : 'Nota sem título'}
        </h3>
        {(canCollapse || canExpand) && callbacks.onToggleDescriptionCollapsed && (
          <button
            type="button"
            className="nexora-note-collapse-btn nodrag nopan"
            onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation() }}
            aria-label={canExpand ? 'Expandir descrição' : 'Recolher descrição'}
            aria-expanded={!canExpand}
            title={canExpand ? 'Expandir descrição' : 'Recolher descrição'}
            onMouseDown={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation()
              callbacks.onToggleDescriptionCollapsed?.(record.id)
            }}
          >
            {canExpand ? (
              <ChevronDown size={15} strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <ChevronUp size={15} strokeWidth={1.75} aria-hidden="true" />
            )}
          </button>
        )}
      </header>
      {!isTitleOnly && !isCollapsed && (
        <div className="nexora-note-body" style={bodyStyle}>
          {hasBody ? (
            <RichTextView
              document={record.data.content}
              highlightQuery={highlightQuery}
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
          ) : (
            descriptionState === undefined && (
              <p className="nexora-note-placeholder">Escreva uma nota…</p>
            )
          )}
        </div>
      )}
      {canAddDesc && callbacks.onAddDescription && (
        <div className="nexora-note-add-desc-wrap nodrag nopan">
          <button
            type="button"
            className="nexora-note-add-desc-btn"
            onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation() }}
            aria-label="Adicionar descrição"
            onMouseDown={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation()
              callbacks.onAddDescription?.(record.id)
            }}
          >
            <Plus size={13} strokeWidth={1.75} aria-hidden="true" />
            <span>Adicionar descrição</span>
          </button>
        </div>
      )}
      <CardLinksSection record={record} callbacks={callbacks} />
    </article>
  )
}
