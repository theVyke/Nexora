import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { Image as ImageIcon, Plus } from 'lucide-react'
import type { Node, NodeProps } from '@xyflow/react'
import { richTextDocument, type RichText } from '../../../core/domain/canvas'
import { cardTextStyle } from '../../tools/cardTextStyle'
import { NoteEditor } from '../../tools/NoteEditor'
import { getTitleMarkStyle } from '../../tools/titleFormatting'
import { useImageSource } from '../ImageRepository'
import { getCardVisualStyle } from '../nodeStyle'
import { ImageCropDialog } from '../overlays/ImageCropDialog'
import { ImageZoomDialog } from '../overlays/ImageZoomDialog'
import { isRichTextEmpty, RichTextView } from '../richText'
import {
  getImageEffectiveRatio,
  getImageExtendedData,
  IMAGE_DETAILS_PREVIEW_MAX_HEIGHT,
  normalizeImageCrop,
  richTextToJsonContent,
  type ImageCrop,
  type ImageNodeData,
} from '../types'
import { ContextualBar } from './ContextualBar'
import { CardLinksSection } from './CardLinksSection'
import { NodeHandles } from './NodeHandles'
import { ResizeHandles } from './ResizeHandles'

const DEFAULT_IMAGE_SRC = '/cais-velho.png'

export function ImageNode({ data, selected }: NodeProps<Node<ImageNodeData, 'image'>>) {
  const { record, callbacks } = data
  const [zoomOpen, setZoomOpen] = useState(false)
  const isEditing = callbacks.editingNodeId === record.id
  const [cropOpen, setCropOpen] = useState(false)
  const [loadedNaturalRatio, setLoadedNaturalRatio] = useState<number | null>(null)
  const [detailsContentHeight, setDetailsContentHeight] = useState(0)
  const detailsContentRef = useRef<HTMLDivElement>(null)
  const editorContainerRef = useRef<HTMLDivElement>(null)
  const onCancelEditRef = useRef(callbacks.onCancelEdit)
  onCancelEditRef.current = callbacks.onCancelEdit

  useEffect(() => {
    if (!isEditing) {
      return
    }
    const handleWindowKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) {
        return
      }
      if (event.target instanceof Node && editorContainerRef.current?.contains(event.target)) {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      onCancelEditRef.current(record.id)
    }
    document.addEventListener('keydown', handleWindowKeyDown, true)
    return () => {
      document.removeEventListener('keydown', handleWindowKeyDown, true)
    }
  }, [isEditing, record.id])

  const imageData = getImageExtendedData(record)
  const resolvedSrc = useImageSource(record.data)
  const isUploaded = Boolean(record.data.assetId)
  const src = isUploaded
    ? resolvedSrc
    : resolvedSrc ??
      (record.data.src && record.data.src.trim().length > 0 ? record.data.src : DEFAULT_IMAGE_SRC)
  const showDetails = isEditing || imageData.detailsVisible !== false
  const isTextExpanded = Boolean(imageData.textExpanded)
  const crop = normalizeImageCrop(imageData.crop)
  const caption = imageData.caption
  const hasRichCaption = Boolean(caption && !isRichTextEmpty(caption))
  const hasPlainDescription = imageData.description.trim().length > 0
  const hasDescriptionContent = hasRichCaption || hasPlainDescription
  const effectiveRatio = getImageEffectiveRatio(record, loadedNaturalRatio ?? undefined)

  const isSingleSelected = Boolean(selected) && callbacks.singleSelectedNodeId === record.id
  const showControls = isSingleSelected && !callbacks.isConnecting
  const canAddDesc =
    showControls && !isEditing && !hasDescriptionContent && Boolean(callbacks.onAddDescription)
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

  useLayoutEffect(() => {
    if (!showDetails) {
      setDetailsContentHeight(0)
      return
    }
    const element = detailsContentRef.current
    if (!element) {
      return
    }
    const measure = () => {
      const nextHeight = Math.ceil(element.scrollHeight || element.offsetHeight || 0)
      setDetailsContentHeight((prev) => (prev === nextHeight ? prev : nextHeight))
    }
    measure()
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(measure)
      observer.observe(element)
      return () => observer.disconnect()
    }
    return undefined
  }, [showDetails, isEditing, record.width, imageData.title, imageData.description, caption])

  const hasMoreDetails =
    showDetails && detailsContentHeight > IMAGE_DETAILS_PREVIEW_MAX_HEIGHT + 1
  const isTempExpanded =
    showDetails &&
    !isTextExpanded &&
    isSingleSelected &&
    !callbacks.isConnecting &&
    !isResizing &&
    hasMoreDetails
  const showFadeIndicator = hasMoreDetails && !isTextExpanded && !isTempExpanded

  const mediaStyle: CSSProperties = {
    aspectRatio: String(effectiveRatio),
  }

  const imageStyle: CSSProperties = crop
    ? {
        position: 'absolute',
        width: `${100 / crop.width}%`,
        height: `${100 / crop.height}%`,
        left: `${(-100 * crop.x) / crop.width}%`,
        top: `${(-100 * crop.y) / crop.height}%`,
        maxWidth: 'none',
        maxHeight: 'none',
        objectFit: 'fill',
      }
    : {
        width: '100%',
        height: '100%',
        objectFit: 'cover',
      }

  const handleToggleDetails = () => {
    callbacks.onUpdateImage(record.id, {
      detailsVisible: !showDetails,
      ...(loadedNaturalRatio !== null ? { naturalRatio: loadedNaturalRatio } : {}),
    })
  }

  const handleToggleTextExpanded = () => {
    callbacks.onUpdateImage(record.id, {
      textExpanded: !isTextExpanded,
      detailsHeight: detailsContentHeight,
      ...(loadedNaturalRatio !== null ? { naturalRatio: loadedNaturalRatio } : {}),
    })
  }

  const initialContent: RichText = caption && !isRichTextEmpty(caption)
    ? caption
    : imageData.description.trim()
      ? {
          type: 'doc',
          content: imageData.description.replace(/\r\n?/g, '\n').split('\n').map((line) =>
            line
              ? { type: 'paragraph', content: [{ type: 'text', text: line }] }
              : { type: 'paragraph' },
          ),
        }
      : richTextDocument('')

  const handleApplyCrop = (nextCrop: ImageCrop | undefined) => {
    setCropOpen(false)
    callbacks.onUpdateImage(record.id, {
      crop: nextCrop,
      ...(showDetails ? { detailsHeight: detailsContentHeight } : {}),
      ...(loadedNaturalRatio !== null ? { naturalRatio: loadedNaturalRatio } : {}),
    })
  }

  return (
    <article
      className="nexora-card nexora-image-card"
      style={cardStyle}
      data-selected={selected ? 'true' : 'false'}
      data-editing={isEditing ? 'true' : 'false'}
      data-border-preview={isBorderPreview ? 'true' : 'false'}
      data-resizing={isResizing ? 'true' : 'false'}
      data-fill-opacity={String(fillOpacityPercent)}
      data-border-opacity={String(borderOpacityPercent)}
      data-details={showDetails ? 'true' : 'false'}
      data-text-expanded={isTextExpanded ? 'true' : 'false'}
      data-temp-expanded={isTempExpanded ? 'true' : 'false'}
      data-has-more={showFadeIndicator ? 'true' : 'false'}
      data-cropped={crop ? 'true' : 'false'}
      data-uploaded={isUploaded ? 'true' : 'false'}
      data-connect-target={isConnectTarget ? 'true' : 'false'}
      data-testid={`node-${record.id}`}
      onKeyDown={isEditing ? (event) => event.stopPropagation() : undefined}
      onMouseDown={isEditing ? (event) => event.stopPropagation() : undefined}
    >
      <NodeHandles nodeId={record.id} callbacks={callbacks} />
      {showControls && !isEditing && <ResizeHandles nodeId={record.id} callbacks={callbacks} />}
      {showControls && !isEditing && (
        <ContextualBar
          record={record}
          callbacks={callbacks}
          showImageDetails={showDetails}
          canZoomImage={Boolean(src)}
          canCropImage={Boolean(src)}
          isImageTextExpanded={isTextExpanded}
          onOpenImageZoom={() => {
            if (src) {
              setZoomOpen(true)
            }
          }}
          onOpenImageCrop={() => {
            if (src) {
              setCropOpen(true)
            }
          }}
          onEditImage={() => callbacks.onStartEdit(record.id)}
          onToggleImageDetails={handleToggleDetails}
          onToggleImageTextExpanded={handleToggleTextExpanded}
        />
      )}
      <div
        className="nexora-image-media"
        style={mediaStyle}
        onDoubleClick={(event) => {
          if (!src || callbacks.isConnecting) {
            return
          }
          event.stopPropagation()
          setZoomOpen(true)
        }}
      >
        {src ? (
          <img
            src={src}
            alt={imageData.title}
            style={imageStyle}
            draggable={false}
            onLoad={(event) => {
              const img = event.currentTarget
              if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                const ratio = img.naturalWidth / img.naturalHeight
                setLoadedNaturalRatio((prev) =>
                  prev !== null && Math.abs(prev - ratio) < 0.0005 ? prev : ratio,
                )
              }
            }}
          />
        ) : (
          <div className="nexora-image-placeholder" role="img" aria-label={imageData.title}>
            <ImageIcon size={24} strokeWidth={1.5} aria-hidden="true" />
          </div>
        )}
      </div>
      {showDetails && (
        <div className="nexora-image-details" data-testid="image-details">
          {isEditing ? (
            <div ref={editorContainerRef} className="nexora-image-editor nodrag nopan nowheel">
              <NoteEditor
                title={imageData.title}
                content={richTextToJsonContent(initialContent)}
                initialFocus="body"
                imageMode
                requireTitle
                enableTitleMarks
                enableTypography
                typography={record.data.typography}
                titleStyle={titleStyle}
                bodyStyle={bodyStyle}
                titleMarks={imageData.titleMarks}
                linkTargetOptions={callbacks.getMentionTargetOptions?.(record.id)}
                onConfirm={(title, content, _alignment, marks, typography) => callbacks.onConfirmEdit(record.id, title, content, undefined, marks, typography)}
                onCancel={() => callbacks.onCancelEdit(record.id)}
              />
            </div>
          ) : (
            <div
              ref={detailsContentRef}
              className="nexora-image-details-content"
              title="Dê dois cliques para editar os detalhes"
              onDoubleClick={(event) => {
                event.stopPropagation()
                callbacks.onStartEdit(record.id)
              }}
            >
            <h3 className="nexora-image-title" style={{ ...titleStyle, ...cardTextStyle(record.data.typography, 'title'), ...getTitleMarkStyle(imageData.titleMarks) }}>
              {imageData.title}
            </h3>
            {hasRichCaption && caption ? (
              <div className="nexora-image-caption" style={{ ...bodyStyle, ...cardTextStyle(record.data.typography, 'body') }}>
                <RichTextView
                  document={caption}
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
            ) : (
              hasPlainDescription && (
                <p className="nexora-image-desc" style={{ ...bodyStyle, ...cardTextStyle(record.data.typography, 'body') }}>
                  {imageData.description}
                </p>
              )
            )}
            </div>
          )}
        </div>
      )}

      {canAddDesc && callbacks.onAddDescription && (
        <div className="nexora-note-add-desc-wrap nodrag nopan">
          <button
            type="button"
            className="nexora-note-add-desc-btn nexora-image-add-desc-btn"
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') event.stopPropagation()
            }}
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

      {zoomOpen && src && (
        <ImageZoomDialog
          src={src}
          title={imageData.title}
          titleMarks={imageData.titleMarks}
          typography={record.data.typography}
          description={imageData.description}
          {...(caption !== undefined ? { caption } : {})}
          {...(crop !== undefined ? { crop } : {})}
          {...(imageData.pixelWidth !== undefined ? { pixelWidth: imageData.pixelWidth } : {})}
          {...(imageData.pixelHeight !== undefined ? { pixelHeight: imageData.pixelHeight } : {})}
          onClose={() => setZoomOpen(false)}
        />
      )}

      {cropOpen && src && (
        <ImageCropDialog
          src={src}
          {...(crop !== undefined ? { initialCrop: crop } : {})}
          onApply={handleApplyCrop}
          onCancel={() => setCropOpen(false)}
        />
      )}
    </article>
  )
}
