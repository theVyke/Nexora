import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type SyntheticEvent,
} from 'react'
import { createPortal } from 'react-dom'
import './ImageCropDialog.css'

export type ImageCropRect = {
  x: number
  y: number
  width: number
  height: number
}

export type ImageCropDialogProps = {
  src: string
  initialCrop?: ImageCropRect
  onApply: (crop: ImageCropRect | undefined) => void
  onCancel: () => void
}

type HandleDirection = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'
type DragMode = HandleDirection | 'move' | 'draw'

type DragState = {
  kind: 'pointer' | 'mouse'
  pointerId: number | null
  mode: DragMode
  startX: number
  startY: number
  previous: ImageCropRect
}

const HANDLES: readonly HandleDirection[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
const FULL_CROP: ImageCropRect = Object.freeze({ x: 0, y: 0, width: 1, height: 1 })
const MIN_CROP_SIZE = 0.01
const FULL_EPSILON = 0.0005

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function roundUnit(value: number): number {
  return Math.round(value * 10000) / 10000
}

function sanitizeCrop(crop?: ImageCropRect): ImageCropRect {
  if (
    !crop ||
    !Number.isFinite(crop.x) ||
    !Number.isFinite(crop.y) ||
    !Number.isFinite(crop.width) ||
    !Number.isFinite(crop.height)
  ) {
    return { ...FULL_CROP }
  }
  const x = clamp(crop.x, 0, 1 - MIN_CROP_SIZE)
  const y = clamp(crop.y, 0, 1 - MIN_CROP_SIZE)
  const width = clamp(crop.width, MIN_CROP_SIZE, 1 - x)
  const height = clamp(crop.height, MIN_CROP_SIZE, 1 - y)
  return {
    x: roundUnit(x),
    y: roundUnit(y),
    width: roundUnit(width),
    height: roundUnit(height),
  }
}

function isFullCrop(crop: ImageCropRect): boolean {
  return (
    crop.x <= FULL_EPSILON &&
    crop.y <= FULL_EPSILON &&
    crop.width >= 1 - FULL_EPSILON &&
    crop.height >= 1 - FULL_EPSILON
  )
}

function cursorForDrag(mode: DragMode): string {
  if (mode === 'move') return 'grabbing'
  if (mode === 'draw') return 'crosshair'
  return `${mode}-resize`
}

function isHandleDirection(value: string | undefined): value is HandleDirection {
  return value !== undefined && (HANDLES as readonly string[]).includes(value)
}

function getFocusableElements(container: HTMLElement | null): HTMLElement[] {
  if (!container) return []
  const nodes = container.querySelectorAll<HTMLElement>(
    'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
  )
  return Array.from(nodes)
}

type CropFieldDrafts = Record<keyof ImageCropRect, string>

const FIELD_LABELS: Record<keyof ImageCropRect, string> = {
  x: 'Esquerda (%)',
  y: 'Topo (%)',
  width: 'Largura (%)',
  height: 'Altura (%)',
}

function cropToFieldDrafts(crop: ImageCropRect): CropFieldDrafts {
  return {
    x: String(Math.round(crop.x * 100)),
    y: String(Math.round(crop.y * 100)),
    width: String(Math.round(crop.width * 100)),
    height: String(Math.round(crop.height * 100)),
  }
}

function parsePercentField(raw: string, min: number, max: number): number | null {
  const trimmed = raw.trim()
  if (trimmed === '') return null
  const parsed = Number(trimmed)
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed)) return null
  if (parsed < min || parsed > max) return null
  return parsed
}

function validateFieldDrafts(fields: CropFieldDrafts): {
  crop: ImageCropRect | null
  error: string | null
  invalidField: keyof ImageCropRect | null
} {
  const x = parsePercentField(fields.x, 0, 99)
  if (x === null) {
    return {
      crop: null,
      error: `${FIELD_LABELS.x}: informe um número inteiro entre 0 e 99.`,
      invalidField: 'x',
    }
  }
  const y = parsePercentField(fields.y, 0, 99)
  if (y === null) {
    return {
      crop: null,
      error: `${FIELD_LABELS.y}: informe um número inteiro entre 0 e 99.`,
      invalidField: 'y',
    }
  }
  const width = parsePercentField(fields.width, 1, 100)
  if (width === null) {
    return {
      crop: null,
      error: `${FIELD_LABELS.width}: informe um número inteiro entre 1 e 100.`,
      invalidField: 'width',
    }
  }
  const height = parsePercentField(fields.height, 1, 100)
  if (height === null) {
    return {
      crop: null,
      error: `${FIELD_LABELS.height}: informe um número inteiro entre 1 e 100.`,
      invalidField: 'height',
    }
  }
  if (x + width > 100) {
    return {
      crop: null,
      error: `Esquerda + largura não pode ultrapassar 100% (atual: ${x + width}%).`,
      invalidField: 'width',
    }
  }
  if (y + height > 100) {
    return {
      crop: null,
      error: `Topo + altura não pode ultrapassar 100% (atual: ${y + height}%).`,
      invalidField: 'height',
    }
  }
  return {
    crop: sanitizeCrop({
      x: x / 100,
      y: y / 100,
      width: width / 100,
      height: height / 100,
    }),
    error: null,
    invalidField: null,
  }
}

export function ImageCropDialog({
  src,
  initialCrop,
  onApply,
  onCancel,
}: ImageCropDialogProps) {
  const [draft, setDraft] = useState<ImageCropRect>(() => sanitizeCrop(initialCrop))
  const [fieldDrafts, setFieldDrafts] = useState<CropFieldDrafts>(() =>
    cropToFieldDrafts(sanitizeCrop(initialCrop)),
  )
  const [fieldError, setFieldError] = useState<{
    message: string
    field: keyof ImageCropRect
  } | null>(null)
  const [dragMode, setDragMode] = useState<DragMode | null>(null)
  const [imageRatio, setImageRatio] = useState<number>(1)

  const titleId = useId()
  const hintId = useId()
  const errorId = useId()
  const xFieldId = useId()
  const yFieldId = useId()
  const widthFieldId = useId()
  const heightFieldId = useId()

  const dialogRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const imageRef = useRef<HTMLImageElement>(null)
  const boxRef = useRef<HTMLSpanElement>(null)
  const applyButtonRef = useRef<HTMLButtonElement>(null)
  const fieldRefs = useRef<Record<keyof ImageCropRect, HTMLInputElement | null>>({
    x: null,
    y: null,
    width: null,
    height: null,
  })
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const dragRef = useRef<DragState | null>(null)
  const draftRef = useRef<ImageCropRect>(draft)
  const fieldDraftsRef = useRef<CropFieldDrafts>(fieldDrafts)
  const suppressBackdropClickRef = useRef(false)

  draftRef.current = draft
  fieldDraftsRef.current = fieldDrafts

  const commitDraftAndFields = useCallback((next: ImageCropRect) => {
    setDraft(next)
    setFieldDrafts(cropToFieldDrafts(next))
    setFieldError(null)
  }, [])

  useEffect(() => {
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    applyButtonRef.current?.focus()
    return () => {
      previousFocusRef.current?.focus()
    }
  }, [])

  const getNormalizedPoint = useCallback((clientX: number, clientY: number) => {
    const imgRect = imageRef.current?.getBoundingClientRect()
    const stageRect = stageRef.current?.getBoundingClientRect()
    const rect =
      imgRect && imgRect.width > 0 && imgRect.height > 0
        ? imgRect
        : stageRect && stageRect.width > 0 && stageRect.height > 0
          ? stageRect
          : null
    if (!rect) return null
    return {
      x: clamp((clientX - rect.left) / rect.width, 0, 1),
      y: clamp((clientY - rect.top) / rect.height, 0, 1),
    }
  }, [])

  const applyDragPoint = useCallback(
    (clientX: number, clientY: number) => {
      const currentDrag = dragRef.current
      if (!currentDrag) return
      const point = getNormalizedPoint(clientX, clientY)
      if (!point) return

      const { mode, startX, startY, previous } = currentDrag
      const dx = point.x - startX
      const dy = point.y - startY

      if (mode === 'draw') {
        const width = Math.abs(dx)
        const height = Math.abs(dy)
        if (width >= MIN_CROP_SIZE && height >= MIN_CROP_SIZE) {
          commitDraftAndFields({
            x: roundUnit(Math.min(startX, point.x)),
            y: roundUnit(Math.min(startY, point.y)),
            width: roundUnit(width),
            height: roundUnit(height),
          })
        }
        return
      }

      if (mode === 'move') {
        commitDraftAndFields({
          x: roundUnit(clamp(previous.x + dx, 0, 1 - previous.width)),
          y: roundUnit(clamp(previous.y + dy, 0, 1 - previous.height)),
          width: previous.width,
          height: previous.height,
        })
        return
      }

      let x = previous.x
      let y = previous.y
      let right = previous.x + previous.width
      let bottom = previous.y + previous.height

      if (mode.includes('w')) x = clamp(x + dx, 0, right - MIN_CROP_SIZE)
      if (mode.includes('e')) right = clamp(right + dx, x + MIN_CROP_SIZE, 1)
      if (mode.includes('n')) y = clamp(y + dy, 0, bottom - MIN_CROP_SIZE)
      if (mode.includes('s')) bottom = clamp(bottom + dy, y + MIN_CROP_SIZE, 1)

      commitDraftAndFields({
        x: roundUnit(x),
        y: roundUnit(y),
        width: roundUnit(right - x),
        height: roundUnit(bottom - y),
      })
    },
    [commitDraftAndFields, getNormalizedPoint],
  )

  const finishDrag = useCallback((cancelled: boolean) => {
    const currentDrag = dragRef.current
    if (!currentDrag) return
    if (cancelled) {
      commitDraftAndFields(currentDrag.previous)
    }
    dragRef.current = null
    setDragMode(null)
    suppressBackdropClickRef.current = true
    window.setTimeout(() => {
      suppressBackdropClickRef.current = false
    }, 0)
  }, [commitDraftAndFields])

  useLayoutEffect(() => {
    if (!dragMode) return

    const handlePointerMove = (event: PointerEvent) => {
      const currentDrag = dragRef.current
      if (!currentDrag || currentDrag.kind !== 'pointer') return
      if (currentDrag.pointerId !== null && event.pointerId !== currentDrag.pointerId) return
      applyDragPoint(event.clientX, event.clientY)
    }

    const handlePointerUp = (event: PointerEvent) => {
      const currentDrag = dragRef.current
      if (!currentDrag || currentDrag.kind !== 'pointer') return
      if (currentDrag.pointerId !== null && event.pointerId !== currentDrag.pointerId) return
      applyDragPoint(event.clientX, event.clientY)
      finishDrag(false)
    }

    const handlePointerCancel = (event: PointerEvent) => {
      const currentDrag = dragRef.current
      if (!currentDrag || currentDrag.kind !== 'pointer') return
      if (currentDrag.pointerId !== null && event.pointerId !== currentDrag.pointerId) return
      finishDrag(true)
    }

    const handleMouseMove = (event: MouseEvent) => {
      const currentDrag = dragRef.current
      if (!currentDrag || currentDrag.kind !== 'mouse') return
      applyDragPoint(event.clientX, event.clientY)
    }

    const handleMouseUp = () => {
      const currentDrag = dragRef.current
      if (!currentDrag || currentDrag.kind !== 'mouse') return
      finishDrag(false)
    }

    window.addEventListener('pointermove', handlePointerMove)
    window.addEventListener('pointerup', handlePointerUp)
    window.addEventListener('pointercancel', handlePointerCancel)
    window.addEventListener('mousemove', handleMouseMove)
    window.addEventListener('mouseup', handleMouseUp)

    return () => {
      window.removeEventListener('pointermove', handlePointerMove)
      window.removeEventListener('pointerup', handlePointerUp)
      window.removeEventListener('pointercancel', handlePointerCancel)
      window.removeEventListener('mousemove', handleMouseMove)
      window.removeEventListener('mouseup', handleMouseUp)
    }
  }, [applyDragPoint, dragMode, finishDrag])

  useEffect(() => {
    const handleWindowKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing) {
        event.preventDefault()
        event.stopPropagation()
        finishDrag(true)
        onCancel()
      }
    }
    window.addEventListener('keydown', handleWindowKeyDown, true)
    return () => {
      window.removeEventListener('keydown', handleWindowKeyDown, true)
    }
  }, [finishDrag, onCancel])

  const beginDrag = (
    kind: 'pointer' | 'mouse',
    pointerId: number | null,
    target: EventTarget | null,
    clientX: number,
    clientY: number,
  ) => {
    if (dragRef.current) return
    const point = getNormalizedPoint(clientX, clientY)
    if (!point) return

    const element = target instanceof HTMLElement ? target : null
    const handleAttr = element?.closest<HTMLElement>('[data-handle]')?.dataset.handle
    const current = draftRef.current
    const full = isFullCrop(current)

    let mode: DragMode = 'draw'
    if (isHandleDirection(handleAttr)) {
      mode = handleAttr
    } else if (target === boxRef.current && !full) {
      mode = 'move'
    }

    dragRef.current = {
      kind,
      pointerId,
      mode,
      startX: point.x,
      startY: point.y,
      previous: current,
    }
    suppressBackdropClickRef.current = false
    setDragMode(mode)
  }

  const handleStagePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.stopPropagation()
    beginDrag('pointer', event.pointerId, event.target, event.clientX, event.clientY)
    if (dragRef.current && stageRef.current && typeof stageRef.current.setPointerCapture === 'function') {
      try {
        stageRef.current.setPointerCapture(event.pointerId)
      } catch {
        // Ignora captura indisponível em ambientes sintéticos de teste.
      }
    }
    event.preventDefault()
  }

  const handleStageMouseDown = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (event.button !== 0 || dragRef.current) return
    event.stopPropagation()
    beginDrag('mouse', null, event.target, event.clientX, event.clientY)
    event.preventDefault()
  }

  const handleStageLostPointerCapture = (event: ReactPointerEvent<HTMLDivElement>) => {
    const currentDrag = dragRef.current
    if (currentDrag && currentDrag.kind === 'pointer' && currentDrag.pointerId === event.pointerId) {
      finishDrag(true)
    }
  }

  const handleFieldChange = (field: keyof ImageCropRect, rawValue: string) => {
    const nextFields: CropFieldDrafts = { ...fieldDraftsRef.current, [field]: rawValue }
    fieldDraftsRef.current = nextFields
    setFieldDrafts(nextFields)
    if (fieldError) {
      setFieldError(null)
    }

    const validated = validateFieldDrafts(nextFields)
    if (validated.crop) {
      setDraft(validated.crop)
    }
  }

  const handleRestoreOriginal = () => {
    commitDraftAndFields({ ...FULL_CROP })
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    event.stopPropagation()
    const validated = validateFieldDrafts(fieldDraftsRef.current)
    if (!validated.crop || validated.invalidField) {
      setFieldError({
        message: validated.error ?? 'Informe percentuais válidos para o recorte.',
        field: validated.invalidField ?? 'x',
      })
      fieldRefs.current[validated.invalidField ?? 'x']?.focus()
      return
    }
    setFieldError(null)
    onApply(isFullCrop(validated.crop) ? undefined : validated.crop)
  }

  const handleDialogKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation()
    if (event.key === 'Tab') {
      const focusable = getFocusableElements(dialogRef.current)
      if (focusable.length === 0) return
      const activeIndex = focusable.indexOf(document.activeElement as HTMLElement)
      event.preventDefault()
      if (event.shiftKey) {
        const prevIndex = activeIndex <= 0 ? focusable.length - 1 : activeIndex - 1
        focusable[prevIndex]?.focus()
      } else {
        const nextIndex = activeIndex === -1 || activeIndex >= focusable.length - 1 ? 0 : activeIndex + 1
        focusable[nextIndex]?.focus()
      }
    }
  }

  const stop = (event: SyntheticEvent) => {
    event.stopPropagation()
  }

  const handleBackdropClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    event.stopPropagation()
    if (suppressBackdropClickRef.current) {
      suppressBackdropClickRef.current = false
      return
    }
    onCancel()
  }

  const xPct = draft.x * 100
  const yPct = draft.y * 100
  const wPct = draft.width * 100
  const hPct = draft.height * 100
  const full = isFullCrop(draft)

  const shadeClipPath = `polygon(evenodd, 0% 0%, 100% 0%, 100% 100%, 0% 100%, 0% 0%, ${xPct}% ${yPct}%, ${xPct + wPct}% ${yPct}%, ${xPct + wPct}% ${yPct + hPct}%, ${xPct}% ${yPct + hPct}%, ${xPct}% ${yPct}%)`

  const stageStyle: CSSProperties & { '--image-ratio': number } = {
    '--image-ratio': imageRatio,
    cursor: dragMode ? cursorForDrag(dragMode) : undefined,
  }

  const content = (
    <div
      className="nx-crop-backdrop nodrag nopan nowheel"
      role="presentation"
      data-testid="image-crop-dialog-backdrop"
      onMouseDown={stop}
      onPointerDown={stop}
      onWheel={stop}
      onClick={handleBackdropClick}
      onKeyDown={handleDialogKeyDown}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={hintId}
        className="nx-crop-dialog"
        data-testid="image-crop-dialog"
        onClick={stop}
      >
        <form className="nx-crop-form" autoComplete="off" onSubmit={handleSubmit} noValidate>
          <header className="nx-crop-header">
            <h2 id={titleId} className="nx-crop-title">
              Recortar imagem
            </h2>
            <p id={hintId} className="nx-crop-hint">
              Arraste para selecionar. Mova a área pelo interior, ajuste pelas oito alças ou arraste
              fora da seleção para desenhar outra.
            </p>
          </header>

          <div className="nx-crop-stage-wrap">
            <div
              ref={stageRef}
              className="nx-crop-stage"
              data-testid="image-crop-stage"
              data-drag={dragMode ?? undefined}
              data-dragging={dragMode ? 'true' : 'false'}
              style={stageStyle}
              onPointerDown={handleStagePointerDown}
              onMouseDown={handleStageMouseDown}
              onLostPointerCapture={handleStageLostPointerCapture}
            >
              <img
                ref={imageRef}
                src={src}
                alt="Prévia original para recorte"
                className="nx-crop-image"
                draggable={false}
                onLoad={(event) => {
                  const img = event.currentTarget
                  if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                    setImageRatio(img.naturalWidth / img.naturalHeight)
                  }
                }}
              />
              <span
                className="nx-crop-shade"
                data-testid="image-crop-shade"
                aria-hidden="true"
                style={{ clipPath: shadeClipPath }}
              />
              <span
                ref={boxRef}
                className={`nx-crop-box${full ? ' is-full' : ''}`}
                data-testid="image-crop-box"
                data-full={full ? 'true' : 'false'}
                aria-hidden="true"
                style={{
                  left: `${xPct}%`,
                  top: `${yPct}%`,
                  width: `${wPct}%`,
                  height: `${hPct}%`,
                }}
              >
                <span
                  className="nx-crop-grid"
                  data-testid="image-crop-grid"
                  data-visible={dragMode ? 'true' : 'false'}
                  aria-hidden="true"
                />
                {HANDLES.map((direction) => (
                  <span
                    key={direction}
                    className="nx-crop-handle"
                    data-handle={direction}
                    data-testid={`image-crop-handle-${direction}`}
                    style={{ cursor: `${direction}-resize` }}
                  />
                ))}
              </span>
            </div>
          </div>

          <div className="nx-crop-fields">
            <label htmlFor={xFieldId} className="nx-crop-field">
              <span>Esquerda (%)</span>
              <input
                ref={(el) => {
                  fieldRefs.current.x = el
                }}
                id={xFieldId}
                name="x"
                type="number"
                inputMode="numeric"
                min={0}
                max={99}
                step={1}
                className="nx-crop-input"
                aria-invalid={fieldError?.field === 'x' ? 'true' : undefined}
                aria-describedby={fieldError ? errorId : undefined}
                value={fieldDrafts.x}
                onChange={(event) => handleFieldChange('x', event.target.value)}
              />
            </label>
            <label htmlFor={yFieldId} className="nx-crop-field">
              <span>Topo (%)</span>
              <input
                ref={(el) => {
                  fieldRefs.current.y = el
                }}
                id={yFieldId}
                name="y"
                type="number"
                inputMode="numeric"
                min={0}
                max={99}
                step={1}
                className="nx-crop-input"
                aria-invalid={fieldError?.field === 'y' ? 'true' : undefined}
                aria-describedby={fieldError ? errorId : undefined}
                value={fieldDrafts.y}
                onChange={(event) => handleFieldChange('y', event.target.value)}
              />
            </label>
            <label htmlFor={widthFieldId} className="nx-crop-field">
              <span>Largura (%)</span>
              <input
                ref={(el) => {
                  fieldRefs.current.width = el
                }}
                id={widthFieldId}
                name="width"
                type="number"
                inputMode="numeric"
                min={1}
                max={100}
                step={1}
                className="nx-crop-input"
                aria-invalid={fieldError?.field === 'width' ? 'true' : undefined}
                aria-describedby={fieldError ? errorId : undefined}
                value={fieldDrafts.width}
                onChange={(event) => handleFieldChange('width', event.target.value)}
              />
            </label>
            <label htmlFor={heightFieldId} className="nx-crop-field">
              <span>Altura (%)</span>
              <input
                ref={(el) => {
                  fieldRefs.current.height = el
                }}
                id={heightFieldId}
                name="height"
                type="number"
                inputMode="numeric"
                min={1}
                max={100}
                step={1}
                className="nx-crop-input"
                aria-invalid={fieldError?.field === 'height' ? 'true' : undefined}
                aria-describedby={fieldError ? errorId : undefined}
                value={fieldDrafts.height}
                onChange={(event) => handleFieldChange('height', event.target.value)}
              />
            </label>
          </div>
          {fieldError && (
            <p id={errorId} className="nx-crop-error" role="alert">
              {fieldError.message}
            </p>
          )}

          <div className="nx-crop-actions">
            <button
              type="button"
              className="nx-crop-btn nx-crop-btn-secondary nx-crop-btn-reset"
              onClick={handleRestoreOriginal}
            >
              Restaurar original
            </button>
            <button
              type="button"
              className="nx-crop-btn nx-crop-btn-secondary"
              onClick={onCancel}
            >
              Cancelar
            </button>
            <button
              ref={applyButtonRef}
              type="submit"
              className="nx-crop-btn nx-crop-btn-primary"
            >
              Aplicar recorte
            </button>
          </div>
        </form>
      </div>
    </div>
  )

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content
}
