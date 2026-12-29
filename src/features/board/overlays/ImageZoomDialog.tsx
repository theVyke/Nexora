import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type SyntheticEvent,
} from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import type { RichText, TitleMark } from '../../../core/domain/canvas'
import type { CardTypography } from '../../../core/domain/noteFonts'
import { cardTextStyle } from '../../tools/cardTextStyle'
import { getTitleMarkStyle } from '../../tools/titleFormatting'
import { isRichTextEmpty, RichTextView } from '../richText'
import './ImageZoomDialog.css'

export type ImageCropRect = {
  x: number
  y: number
  width: number
  height: number
}

export type ImageZoomDialogProps = {
  src: string
  title: string
  titleMarks?: TitleMark[]
  typography?: CardTypography | undefined
  description: string
  caption?: RichText
  crop?: ImageCropRect
  pixelWidth?: number
  pixelHeight?: number
  onClose: () => void
}

const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  'a[href]',
  'input:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ')

const CROP_EPSILON = 0.0005

function normalizeCrop(crop: ImageCropRect | undefined): ImageCropRect | null {
  if (!crop) {
    return null
  }
  const { x, y, width, height } = crop
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(width) ||
    !Number.isFinite(height)
  ) {
    return null
  }
  if (width <= 0 || height <= 0) {
    return null
  }
  const clampedX = Math.min(1 - CROP_EPSILON, Math.max(0, x))
  const clampedY = Math.min(1 - CROP_EPSILON, Math.max(0, y))
  const clampedWidth = Math.min(1 - clampedX, Math.max(CROP_EPSILON, width))
  const clampedHeight = Math.min(1 - clampedY, Math.max(CROP_EPSILON, height))

  if (
    clampedX <= CROP_EPSILON &&
    clampedY <= CROP_EPSILON &&
    clampedWidth >= 1 - CROP_EPSILON &&
    clampedHeight >= 1 - CROP_EPSILON
  ) {
    return null
  }

  return {
    x: clampedX,
    y: clampedY,
    width: clampedWidth,
    height: clampedHeight,
  }
}

export function ImageZoomDialog({
  src,
  title,
  titleMarks,
  typography,
  description,
  caption,
  crop,
  pixelWidth,
  pixelHeight,
  onClose,
}: ImageZoomDialogProps) {
  const titleId = useId()
  const descId = useId()
  const dialogRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const [loadedSize, setLoadedSize] = useState<{ width: number; height: number } | null>(null)

  const trimmedTitle = title.trim() || 'Imagem'
  const hasRichCaption = Boolean(caption && caption.type === 'doc' && !isRichTextEmpty(caption))
  const trimmedDesc = description.trim()
  const hasFooter = hasRichCaption || trimmedDesc.length > 0
  const activeCrop = normalizeCrop(crop)

  const naturalWidth =
    typeof pixelWidth === 'number' && pixelWidth > 0
      ? pixelWidth
      : loadedSize?.width
  const naturalHeight =
    typeof pixelHeight === 'number' && pixelHeight > 0
      ? pixelHeight
      : loadedSize?.height
  const hasDimensions =
    typeof naturalWidth === 'number' &&
    naturalWidth > 0 &&
    typeof naturalHeight === 'number' &&
    naturalHeight > 0

  const displayWidth =
    hasDimensions && activeCrop ? Math.round(naturalWidth * activeCrop.width) : hasDimensions ? Math.round(naturalWidth) : null
  const displayHeight =
    hasDimensions && activeCrop ? Math.round(naturalHeight * activeCrop.height) : hasDimensions ? Math.round(naturalHeight) : null

  const cropRatio =
    activeCrop && hasDimensions
      ? (naturalWidth * activeCrop.width) / (naturalHeight * activeCrop.height)
      : activeCrop
        ? activeCrop.width / activeCrop.height
        : null

  useEffect(() => {
    setLoadedSize(null)
  }, [src])

  useEffect(() => {
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    closeRef.current?.focus()
    return () => {
      previousFocusRef.current?.focus()
    }
  }, [])

  const stop = (event: SyntheticEvent) => {
    event.stopPropagation()
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation()
    if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
      return
    }
    if (event.key === 'Tab' && dialogRef.current) {
      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      ).filter((el) => el.offsetParent !== null)
      if (focusable.length === 0) {
        event.preventDefault()
        closeRef.current?.focus()
        return
      }
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      const active = document.activeElement as HTMLElement | null
      if (event.shiftKey) {
        if (!active || active === first || !dialogRef.current.contains(active)) {
          event.preventDefault()
          last.focus()
        }
      } else if (!active || active === last || !dialogRef.current.contains(active)) {
        event.preventDefault()
        first.focus()
      }
    }
  }

  const cropFrameStyle: CSSProperties | undefined =
    activeCrop && cropRatio !== null
      ? ({
          '--zoom-crop-ratio': String(cropRatio),
        } as CSSProperties)
      : undefined

  const cropImageStyle: CSSProperties | undefined = activeCrop
    ? {
        width: `${100 / activeCrop.width}%`,
        height: `${100 / activeCrop.height}%`,
        left: `${(-100 * activeCrop.x) / activeCrop.width}%`,
        top: `${(-100 * activeCrop.y) / activeCrop.height}%`,
      }
    : undefined

  const content = (
    <div
      className="nx-image-zoom-backdrop nodrag nopan nowheel"
      role="presentation"
      data-testid="image-zoom-dialog-backdrop"
      onMouseDown={stop}
      onPointerDown={stop}
      onWheel={stop}
      onClick={(event) => {
        event.stopPropagation()
        onClose()
      }}
      onKeyDown={handleKeyDown}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={hasFooter ? descId : undefined}
        className="nx-image-zoom-dialog"
        data-testid="image-zoom-dialog"
        data-cropped={activeCrop ? 'true' : 'false'}
        data-has-footer={hasFooter ? 'true' : 'false'}
        onClick={stop}
      >
        <header className="nx-image-zoom-header">
          <div className="nx-image-zoom-meta">
            <h2 id={titleId} className="nx-image-zoom-title" style={{ ...cardTextStyle(typography, 'title'), ...getTitleMarkStyle(titleMarks) }}>
              {trimmedTitle}
            </h2>
            {displayWidth !== null && displayHeight !== null && (
              <span className="nx-image-zoom-dimensions">
                {activeCrop ? 'Recorte · ' : ''}
                {displayWidth} × {displayHeight} px
              </span>
            )}
          </div>
          <button
            ref={closeRef}
            type="button"
            className="nx-image-zoom-close"
            aria-label="Fechar ampliação"
            title="Fechar ampliação (Esc)"
            onClick={onClose}
          >
            <X size={18} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </header>

        <div className="nx-image-zoom-stage">
          {activeCrop ? (
            <div
              className="nx-image-zoom-crop-frame"
              data-testid="image-zoom-crop-frame"
              style={cropFrameStyle}
            >
              <img
                src={src}
                alt={trimmedTitle}
                className="nx-image-zoom-crop-img"
                style={cropImageStyle}
                draggable={false}
                onLoad={(event) => {
                  const img = event.currentTarget
                  if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                    setLoadedSize({ width: img.naturalWidth, height: img.naturalHeight })
                  }
                }}
              />
            </div>
          ) : (
            <img
              src={src}
              alt={trimmedTitle}
              className="nx-image-zoom-img"
              draggable={false}
              onLoad={(event) => {
                const img = event.currentTarget
                if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                  setLoadedSize({ width: img.naturalWidth, height: img.naturalHeight })
                }
              }}
            />
          )}
        </div>

        {hasFooter && (
          <footer className="nx-image-zoom-footer">
            {hasRichCaption && caption ? (
              <div id={descId} className="nx-image-zoom-rich" style={cardTextStyle(typography, 'body')} data-testid="image-zoom-rich-caption">
                <RichTextView document={caption} />
              </div>
            ) : (
              <p id={descId} className="nx-image-zoom-desc" style={cardTextStyle(typography, 'body')}>
                {trimmedDesc}
              </p>
            )}
          </footer>
        )}
      </div>
    </div>
  )

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content
}
