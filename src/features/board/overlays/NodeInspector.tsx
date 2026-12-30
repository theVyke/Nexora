import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type FormEvent,
  type KeyboardEvent,
  type RefObject,
} from 'react'
import type { CardTypography } from '../../../core/domain/noteFonts'
import { CardTypographyPanel, type TypographyField } from '../../tools/CardTypographyPanel'
import { AlertTriangle, Check, Lock, RotateCcw, Unlock, X } from 'lucide-react'
import type {
  LinkTargetOption,
  ResolvedCardLink,
} from '../../../core/domain/cardLinks'
import { NodeLinksInspectorSection } from './NodeLinksInspectorSection'
import type {
  ImageNodeRecord,
  NodeRecord,
  NodeStyle,
  RichText,
  TextNodeRecord,
} from '../../../core/domain/canvas'
import {
  AUTO_DARK_BODY,
  AUTO_DARK_TITLE,
  AUTO_LIGHT_BODY,
  AUTO_LIGHT_TITLE,
  getUncertainContrastMessage,
  useTextNodeContrast,
} from '../contrast'
import {
  DEFAULT_NODE_BORDER_RADIUS,
  getMaxBorderRadius,
  hasCustomNodeStyle,
  normalizeHexColor,
  resolveNodeStyle,
  supportsBorderRadius,
  type ResolvedNodeStyle,
  type StyleDefaultScope,
} from '../nodeStyle'
import {
  computeNumericResize,
  getResizeLimits,
  supportsSquareAspectLock,
} from '../resize'
import './NodeInspector.css'

type ImageCropMetadata = {
  x: number
  y: number
  width: number
  height: number
}

type ImageNodeDataWithRichCaption = ImageNodeRecord['data'] & {
  caption?: RichText
  textExpanded?: boolean
  crop?: ImageCropMetadata
}

function hasActiveImageCrop(crop: ImageCropMetadata | undefined): crop is ImageCropMetadata {
  if (!crop) {
    return false
  }
  if (
    !Number.isFinite(crop.x) ||
    !Number.isFinite(crop.y) ||
    !Number.isFinite(crop.width) ||
    !Number.isFinite(crop.height)
  ) {
    return false
  }
  if (crop.width <= 0 || crop.height <= 0) {
    return false
  }
  return !(crop.x <= 0.0005 && crop.y <= 0.0005 && crop.width >= 0.9995 && crop.height >= 0.9995)
}

export type NodeInspectorProps = {
  record: NodeRecord
  onMove?: (position: { x: number; y: number }) => void
  onApplyProperties: (payload: {
    title: string
    width: number
    height: number
    changedAxis?: 'width' | 'height'
  }) => void
  onUpdateTitle: (title: string) => void
  onUpdateTypography?: (typography: CardTypography) => void
  onUpdateImage?: (changes: {
    title?: string
    description?: string
    caption?: RichText
    detailsVisible?: boolean
    textExpanded?: boolean
  }) => void
  onUpdateStyle: (patch: Partial<NodeStyle>) => void
  onResetStyle: () => void
  activeDefaultScope?: StyleDefaultScope
  hasCanvasDefault?: boolean
  hasProjectDefault?: boolean
  hasGlobalDefault?: boolean
  onSetDefaultStyle?: (scope: Exclude<StyleDefaultScope, 'system'>) => void
  onClearDefaultStyle?: (scope: Exclude<StyleDefaultScope, 'system'>) => void
  onBorderPreviewChange?: (color: string | null) => void
  onStylePreviewChange?: (patch: Partial<NodeStyle> | null) => void
  cardLinks?: readonly ResolvedCardLink[]
  linkTargetOptions?: readonly LinkTargetOption[]
  onAddCardLink?: (target: LinkTargetOption) => void
  onRemoveCardLink?: (linkId: string) => void
  onOpenCardLink?: (link: ResolvedCardLink) => void
  onClose: () => void
}

const BACKGROUND_SWATCHES: readonly { hex: string; name: string }[] = [
  { hex: '#292929', name: 'Superfície padrão (#292929)' },
  { hex: '#20201F', name: 'Grafite escuro (#20201F)' },
  { hex: '#2C2621', name: 'Âmbar escuro (#2C2621)' },
  { hex: '#212A2E', name: 'Ardósia marinha (#212A2E)' },
  { hex: '#242B24', name: 'Musgo escuro (#242B24)' },
  { hex: '#EF4E03', name: 'Laranja Nexora (#EF4E03)' },
]

const BORDER_SWATCHES: readonly { hex: string; name: string }[] = [
  { hex: '#3A3A39', name: 'Borda padrão (#3A3A39)' },
  { hex: '#878783', name: 'Cinza relação (#878783)' },
  { hex: '#EF4E03', name: 'Laranja Nexora (#EF4E03)' },
  { hex: '#DCDBDB', name: 'Claro (#DCDBDB)' },
  { hex: '#5B7C99', name: 'Azul marinho (#5B7C99)' },
  { hex: '#6F8F72', name: 'Verde folha (#6F8F72)' },
]

const TEXT_COLOR_SWATCHES: readonly { hex: string; name: string }[] = [
  { hex: '#FFFFFF', name: 'Branco (#FFFFFF)' },
  { hex: '#DCDBDB', name: 'Claro (#DCDBDB)' },
  { hex: '#191918', name: 'Grafite escuro (#191918)' },
  { hex: '#F59E0B', name: 'Âmbar (#F59E0B)' },
  { hex: '#93C5FD', name: 'Azul claro (#93C5FD)' },
  { hex: '#34D399', name: 'Verde menta (#34D399)' },
]

const OPACITY_PRESETS = [0, 50, 100] as const

const RANGE_COMMIT_KEYS = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Home',
  'End',
  'PageUp',
  'PageDown',
])

function ColorField({
  kind,
  label,
  pickerLabel,
  paletteLabel,
  color,
  swatches,
  isAutomatic,
  autoResetLabel,
  inputRef,
  onChange,
  onResetToAuto,
  onPreviewChange,
}: {
  kind: 'fill' | 'outline' | 'title' | 'body'
  label: string
  pickerLabel: string
  paletteLabel: string
  color: string
  swatches: readonly { hex: string; name: string }[]
  isAutomatic?: boolean
  autoResetLabel?: string
  inputRef?: RefObject<HTMLInputElement | null>
  onChange: (color: string) => void
  onResetToAuto?: () => void
  onPreviewChange?: (color: string | null) => void
}) {
  const hexId = useId()
  const [draft, setDraft] = useState(color)
  const [previewColor, setPreviewColor] = useState<string | null>(null)
  const baselineRef = useRef<string | null>(null)
  const onPreviewChangeRef = useRef(onPreviewChange)
  onPreviewChangeRef.current = onPreviewChange

  const isPreviewMode = Boolean(onPreviewChange)
  const activeColor = previewColor ?? color

  useEffect(() => {
    setDraft(color)
    setPreviewColor(null)
    baselineRef.current = null
  }, [color])

  useEffect(() => {
    return () => {
      if (baselineRef.current !== null) {
        baselineRef.current = null
        onPreviewChangeRef.current?.(null)
      }
    }
  }, [])

  const beginPreview = (initialColor: string) => {
    if (!onPreviewChange) {
      return
    }
    if (baselineRef.current === null) {
      baselineRef.current = color
    }
    setPreviewColor(initialColor)
    onPreviewChange(initialColor)
  }

  const cancelPreview = () => {
    if (!onPreviewChange) {
      return
    }
    const baseline = baselineRef.current ?? color
    baselineRef.current = null
    setPreviewColor(null)
    setDraft(baseline)
    onPreviewChange(null)
  }

  const commitPreview = () => {
    if (!onPreviewChange) {
      return
    }
    if (baselineRef.current === null && previewColor === null) {
      const normalized = normalizeHexColor(draft)
      if (!normalized) {
        setDraft(color)
      } else if (normalized !== draft) {
        setDraft(normalized)
      }
      return
    }
    const baseline = baselineRef.current ?? color
    const normalizedDraft = normalizeHexColor(draft)
    baselineRef.current = null
    setPreviewColor(null)
    onPreviewChange(null)

    if (normalizedDraft) {
      setDraft(normalizedDraft)
      if (normalizedDraft !== baseline) {
        onChange(normalizedDraft)
      }
    } else {
      setDraft(baseline)
    }
  }

  const updateColor = (raw: string, normalizeDraft: boolean) => {
    const hex = normalizeHexColor(raw)
    setDraft(normalizeDraft && hex ? hex : raw)

    if (onPreviewChange) {
      if (baselineRef.current === null) {
        baselineRef.current = color
      }
      if (hex) {
        setPreviewColor(hex)
        onPreviewChange(hex)
      } else if (previewColor === null) {
        setPreviewColor(baselineRef.current)
        onPreviewChange(baselineRef.current)
      }
      return
    }

    if (hex && (hex !== color || isAutomatic)) {
      onChange(hex)
    }
  }

  const handleFieldFocus = () => {
    if (isPreviewMode && baselineRef.current === null) {
      beginPreview(color)
    }
  }

  const handleFieldBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (!isPreviewMode) {
      return
    }
    const nextFocus = event.relatedTarget as Node | null
    if (nextFocus && event.currentTarget.contains(nextFocus)) {
      return
    }
    if (nextFocus instanceof HTMLElement && nextFocus.dataset.resetStyle === 'true') {
      cancelPreview()
      return
    }
    commitPreview()
  }

  const handleFieldKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!isPreviewMode || event.nativeEvent.isComposing) {
      return
    }
    if (event.key === 'Escape' && (baselineRef.current !== null || previewColor !== null)) {
      event.preventDefault()
      event.stopPropagation()
      cancelPreview()
      return
    }
    if (
      event.key === 'Enter' &&
      event.target instanceof HTMLInputElement &&
      event.target.id === hexId
    ) {
      event.preventDefault()
      event.stopPropagation()
      commitPreview()
    }
  }

  return (
    <div
      className="nx-node-inspector-field"
      data-color-kind={kind}
      data-color-mode={isAutomatic === undefined ? undefined : isAutomatic ? 'auto' : 'manual'}
      data-previewing={previewColor !== null ? 'true' : 'false'}
      onFocus={handleFieldFocus}
      onBlur={handleFieldBlur}
      onKeyDown={handleFieldKeyDown}
    >
      <div className="nx-node-inspector-color-head">
        <label htmlFor={hexId} className="nx-node-inspector-label">{label}</label>
        {isAutomatic === true && (
          <span className="nx-node-inspector-auto-badge">Automático</span>
        )}
        {isAutomatic === false && onResetToAuto && (
          <button
            type="button"
            className="nx-node-inspector-auto-btn"
            aria-label={autoResetLabel ?? `Voltar ${label.toLowerCase()} para automático`}
            title="Voltar para cor automática"
            onClick={() => {
              if (baselineRef.current !== null || previewColor !== null) {
                baselineRef.current = null
                setPreviewColor(null)
                onPreviewChange?.(null)
              }
              onResetToAuto()
            }}
          >
            Automático
          </button>
        )}
      </div>
      <div className="nx-node-inspector-color-row">
        <div
          className="nx-node-inspector-color-preview"
          style={{ '--swatch-color': activeColor } as CSSProperties}
        >
          <input
            type="color"
            className="nx-node-inspector-color-picker"
            aria-label={pickerLabel}
            value={activeColor}
            onChange={(event) => updateColor(event.target.value.toUpperCase(), true)}
          />
        </div>
        <input
          ref={inputRef}
          id={hexId}
          type="text"
          className="nx-node-inspector-hex"
          value={draft}
          maxLength={7}
          autoComplete="off"
          data-1p-ignore
          data-bwignore="true"
          data-lpignore="true"
          data-form-type="other"
          spellCheck={false}
          onChange={(event) => updateColor(event.target.value, false)}
          onBlur={() => {
            if (!isPreviewMode) {
              if (draft.trim().length === 0 && onResetToAuto && isAutomatic === false) {
                onResetToAuto()
                return
              }
              setDraft(normalizeHexColor(draft) ?? color)
            }
          }}
        />
        <span className="nx-node-inspector-color-format" aria-hidden="true">HEX</span>
      </div>
      <div className="nx-node-inspector-swatches" role="group" aria-label={paletteLabel}>
        {swatches.map(({ hex, name }) => {
          const isSelectedSwatch = !isAutomatic && activeColor === hex
          return (
            <button
              key={hex}
              type="button"
              className="nx-node-inspector-swatch"
              style={{ '--swatch-color': hex } as CSSProperties}
              aria-label={name}
              aria-pressed={isSelectedSwatch}
              title={name}
              onClick={(event) => {
                if (isPreviewMode && document.activeElement !== event.currentTarget) {
                  event.currentTarget.focus()
                }
                updateColor(hex, true)
              }}
            >
              {isSelectedSwatch && <Check size={10} strokeWidth={2} aria-hidden="true" />}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function TextColorsSection({
  record,
  resolved,
  onUpdateStyle,
  onTitlePreviewChange,
  onBodyPreviewChange,
}: {
  record: TextNodeRecord
  resolved: ResolvedNodeStyle
  onUpdateStyle: (patch: Partial<NodeStyle>) => void
  onTitlePreviewChange?: (color: string | null) => void
  onBodyPreviewChange?: (color: string | null) => void
}) {
  const contrast = useTextNodeContrast(record)
  const titleInputRef = useRef<HTMLInputElement>(null)
  const effectiveTitleColor = resolved.isTitleColorManual
    ? resolved.titleColor
    : contrast.titleColor
  const effectiveBodyColor = resolved.isBodyColorManual
    ? resolved.bodyColor
    : contrast.bodyColor

  return (
    <>
      {contrast.uncertain && (
        <div
          className="nx-node-inspector-contrast-alert"
          role="status"
          data-testid="inspector-contrast-uncertain"
        >
          <div className="nx-node-inspector-contrast-alert-head">
            <AlertTriangle
              size={14}
              strokeWidth={1.75}
              className="nx-node-inspector-contrast-icon"
              aria-hidden="true"
            />
            <span>Contraste incerto</span>
          </div>
          <p className="nx-node-inspector-contrast-message">
            {getUncertainContrastMessage(contrast.uncertainReason)}
          </p>
          <div className="nx-node-inspector-contrast-actions">
            <button
              type="button"
              className="nx-node-inspector-contrast-btn"
              onClick={() =>
                onUpdateStyle({
                  titleColor: AUTO_LIGHT_TITLE,
                  bodyColor: AUTO_LIGHT_BODY,
                })
              }
            >
              Texto claro
            </button>
            <button
              type="button"
              className="nx-node-inspector-contrast-btn"
              onClick={() =>
                onUpdateStyle({
                  titleColor: AUTO_DARK_TITLE,
                  bodyColor: AUTO_DARK_BODY,
                })
              }
            >
              Texto escuro
            </button>
            <button
              type="button"
              className="nx-node-inspector-contrast-btn"
              onClick={() => {
                titleInputRef.current?.focus()
                titleInputRef.current?.select()
              }}
            >
              Ajuste manual
            </button>
          </div>
        </div>
      )}

      <ColorField
        kind="title"
        label="Cor do título"
        pickerLabel="Seletor visual de cor do título"
        paletteLabel="Paleta de cor do título"
        color={effectiveTitleColor}
        swatches={TEXT_COLOR_SWATCHES}
        isAutomatic={!resolved.isTitleColorManual}
        autoResetLabel="Voltar cor do título para automático"
        inputRef={titleInputRef}
        onChange={(titleColor) => onUpdateStyle({ titleColor })}
        onResetToAuto={() => onUpdateStyle({ titleColor: undefined })}
        onPreviewChange={onTitlePreviewChange}
      />

      <ColorField
        kind="body"
        label="Cor do corpo"
        pickerLabel="Seletor visual de cor do corpo"
        paletteLabel="Paleta de cor do corpo"
        color={effectiveBodyColor}
        swatches={TEXT_COLOR_SWATCHES}
        isAutomatic={!resolved.isBodyColorManual}
        autoResetLabel="Voltar cor do corpo para automático"
        onChange={(bodyColor) => onUpdateStyle({ bodyColor })}
        onResetToAuto={() => onUpdateStyle({ bodyColor: undefined })}
        onPreviewChange={onBodyPreviewChange}
      />
    </>
  )
}

function getNodeKindLabel(record: NodeRecord): string {
  switch (record.type) {
    case 'text':
      return record.data.presentation === 'free' ? 'Texto livre' : 'Nota'
    case 'image':
      return 'Imagem'
    case 'shape':
      if (record.data.kind === 'triangle') {
        return 'Triângulo'
      }
      if (record.data.kind === 'circle') {
        return Math.round(record.width) === Math.round(record.height) ? 'Círculo' : 'Elipse'
      }
      return 'Retângulo'
    case 'subcanvas':
      return 'Subcanvas'
    case 'reference':
      return 'Referência'
  }
}

export function NodeInspector({
  record,
  onApplyProperties,
  onMove,
  onUpdateTitle,
  onUpdateTypography,
  onUpdateImage,
  onUpdateStyle,
  onResetStyle,
  activeDefaultScope = 'system',
  hasCanvasDefault = false,
  hasProjectDefault = false,
  hasGlobalDefault = false,
  onSetDefaultStyle,
  onClearDefaultStyle,
  onBorderPreviewChange,
  onStylePreviewChange,
  cardLinks,
  linkTargetOptions,
  onAddCardLink,
  onRemoveCardLink,
  onOpenCardLink,
  onClose,
}: NodeInspectorProps) {
  const [typographyOpen, setTypographyOpen] = useState(false)
  const [typographyField, setTypographyField] = useState<TypographyField | null>(null)
  const typographyTrigger = useRef<HTMLButtonElement>(null)
  const headingId = useId()
  const titleId = useId()
  const detailsToggleId = useId()
  const textExpandedToggleId = useId()
  const widthId = useId()
  const heightId = useId()
  const opacityId = useId()
  const borderOpacityId = useId()
  const borderRadiusId = useId()
  const borderRadiusNumberId = useId()

  const imageData =
    record.type === 'image' ? (record.data as ImageNodeDataWithRichCaption) : null
  const activeCrop = imageData && hasActiveImageCrop(imageData.crop) ? imageData.crop : null

  const limits = getResizeLimits(record)
  const canLockSquare = supportsSquareAspectLock(record)
  const [lockSquare, setLockSquare] = useState(false)
  const isProportionalEdit = limits.proportional || (canLockSquare && lockSquare)
  const resolved = resolveNodeStyle(record)
  const opacityPercent = Math.round(resolved.fillOpacity * 100)
  const borderOpacityPercent = Math.round(resolved.borderOpacity * 100)
  const canEditBorderRadius = supportsBorderRadius(record)
  const maxBorderRadius = Math.max(0, Math.floor(getMaxBorderRadius(record.width, record.height)))
  const committedRadius = Math.min(maxBorderRadius, Math.round(resolved.borderRadius))
  const aspectRatio =
    canLockSquare && lockSquare
      ? 1
      : (limits.aspectRatio ?? (record.height > 0 ? record.width / record.height : 1))
  const canReset = hasCustomNodeStyle(record)
  const allowsEmptyTitle = record.type === 'text' || record.type === 'shape'

  const [titleDraft, setTitleDraft] = useState(record.data.title)
  const [widthDraft, setWidthDraft] = useState(() => String(Math.round(record.width)))
  const [heightDraft, setHeightDraft] = useState(() => String(Math.round(record.height)))
  const [changedAxis, setChangedAxis] = useState<'width' | 'height'>('width')

  const [opacityDraft, setOpacityDraft] = useState<number | null>(null)
  const opacityDraftRef = useRef<number | null>(null)
  const opacityBaselineRef = useRef<number | null>(null)
  const opacityPointerCleanupRef = useRef<(() => void) | null>(null)
  const opacityGestureRef = useRef<{
    source: 'pointer' | 'keyboard'
    key?: string
    cancelled: boolean
  } | null>(null)

  const [borderOpacityDraft, setBorderOpacityDraft] = useState<number | null>(null)
  const borderOpacityDraftRef = useRef<number | null>(null)
  const borderOpacityBaselineRef = useRef<number | null>(null)
  const borderOpacityPointerCleanupRef = useRef<(() => void) | null>(null)
  const borderOpacityGestureRef = useRef<{
    source: 'pointer' | 'keyboard'
    key?: string
    cancelled: boolean
  } | null>(null)

  const [radiusDraft, setRadiusDraft] = useState<number | null>(null)
  const [radiusTextDraft, setRadiusTextDraft] = useState<string>(() => String(committedRadius))
  const radiusDraftRef = useRef<number | null>(null)
  const radiusBaselineRef = useRef<number | null>(null)
  const radiusPointerCleanupRef = useRef<(() => void) | null>(null)
  const radiusGestureRef = useRef<{
    source: 'pointer' | 'keyboard'
    key?: string
    cancelled: boolean
  } | null>(null)

  const previewPatchRef = useRef<Partial<NodeStyle>>({})
  const onStylePreviewChangeRef = useRef(onStylePreviewChange)
  onStylePreviewChangeRef.current = onStylePreviewChange
  const onUpdateStyleRef = useRef(onUpdateStyle)
  onUpdateStyleRef.current = onUpdateStyle
  const committedOpacityRef = useRef(opacityPercent)
  committedOpacityRef.current = opacityPercent
  const committedBorderOpacityRef = useRef(borderOpacityPercent)
  committedBorderOpacityRef.current = borderOpacityPercent
  const committedRadiusRef = useRef(committedRadius)
  committedRadiusRef.current = committedRadius
  const displayedOpacityPercent = opacityDraft ?? opacityPercent
  const displayedBorderOpacityPercent = borderOpacityDraft ?? borderOpacityPercent
  const displayedRadius = radiusDraft ?? committedRadius

  const emitStylePreviewField = useCallback(
    <K extends keyof NodeStyle>(key: K, value: NodeStyle[K] | null) => {
      if (!onStylePreviewChangeRef.current) {
        return
      }
      const nextPatch: Partial<NodeStyle> = { ...previewPatchRef.current }
      if (value === null) {
        delete nextPatch[key]
      } else {
        nextPatch[key] = value
      }
      previewPatchRef.current = nextPatch
      onStylePreviewChangeRef.current(
        Object.keys(nextPatch).length > 0 ? nextPatch : null,
      )
    },
    [],
  )

  const handleBackgroundPreviewChange = useCallback(
    (color: string | null) => emitStylePreviewField('backgroundColor', color),
    [emitStylePreviewField],
  )
  const handleTitleColorPreviewChange = useCallback(
    (color: string | null) => emitStylePreviewField('titleColor', color),
    [emitStylePreviewField],
  )
  const handleBodyColorPreviewChange = useCallback(
    (color: string | null) => emitStylePreviewField('bodyColor', color),
    [emitStylePreviewField],
  )

  const clearOpacityPointerListeners = useCallback(() => {
    opacityPointerCleanupRef.current?.()
    opacityPointerCleanupRef.current = null
  }, [])

  const resetOpacityDraftState = useCallback(() => {
    opacityDraftRef.current = null
    opacityBaselineRef.current = null
    setOpacityDraft(null)
    if ('fillOpacity' in previewPatchRef.current) {
      emitStylePreviewField('fillOpacity', null)
    }
  }, [emitStylePreviewField])

  const commitOpacityDraft = useCallback(() => {
    clearOpacityPointerListeners()
    const gesture = opacityGestureRef.current
    if (gesture?.cancelled) {
      opacityGestureRef.current = null
      resetOpacityDraftState()
      return
    }
    opacityGestureRef.current = null
    const pending = opacityDraftRef.current
    if (pending === null) {
      return
    }
    const baseline = opacityBaselineRef.current ?? committedOpacityRef.current
    opacityDraftRef.current = null
    opacityBaselineRef.current = null
    setOpacityDraft(null)
    emitStylePreviewField('fillOpacity', null)
    if (pending !== baseline) {
      onUpdateStyleRef.current({ fillOpacity: pending / 100 })
    }
  }, [clearOpacityPointerListeners, emitStylePreviewField, resetOpacityDraftState])

  const cancelOpacityDraft = useCallback(
    (preserveCancelledGesture = false) => {
      clearOpacityPointerListeners()
      if (preserveCancelledGesture && opacityGestureRef.current !== null) {
        opacityGestureRef.current.cancelled = true
      } else {
        opacityGestureRef.current = null
      }
      if (opacityDraftRef.current === null && opacityBaselineRef.current === null) {
        if ('fillOpacity' in previewPatchRef.current) {
          emitStylePreviewField('fillOpacity', null)
        }
        return
      }
      resetOpacityDraftState()
    },
    [clearOpacityPointerListeners, emitStylePreviewField, resetOpacityDraftState],
  )

  const handleOpacityPointerDown = () => {
    clearOpacityPointerListeners()
    opacityGestureRef.current = { source: 'pointer', cancelled: false }
    const handlePointerUp = () => {
      commitOpacityDraft()
    }
    const handlePointerCancel = () => {
      cancelOpacityDraft()
    }
    window.addEventListener('pointerup', handlePointerUp, { once: true })
    window.addEventListener('pointercancel', handlePointerCancel, { once: true })
    opacityPointerCleanupRef.current = () => {
      window.removeEventListener('pointerup', handlePointerUp)
      window.removeEventListener('pointercancel', handlePointerCancel)
    }
  }

  const handleOpacityRangeChange = (percent: number) => {
    if (opacityGestureRef.current?.cancelled) {
      return
    }
    const clamped = Math.min(100, Math.max(0, Math.round(percent)))
    if (opacityBaselineRef.current === null) {
      opacityBaselineRef.current = committedOpacityRef.current
    }
    opacityDraftRef.current = clamped
    setOpacityDraft(clamped)
    emitStylePreviewField('fillOpacity', clamped / 100)
  }

  const handleOpacityKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) {
      return
    }
    if (RANGE_COMMIT_KEYS.has(event.key)) {
      if (event.repeat && opacityGestureRef.current?.cancelled) {
        event.preventDefault()
        return
      }
      if (!event.repeat || opacityGestureRef.current === null) {
        opacityGestureRef.current = {
          source: 'keyboard',
          key: event.key,
          cancelled: false,
        }
      }
      return
    }
    if (
      event.key === 'Escape' &&
      (opacityDraftRef.current !== null || opacityBaselineRef.current !== null)
    ) {
      event.preventDefault()
      event.stopPropagation()
      cancelOpacityDraft(true)
      return
    }
    if (event.key === 'Enter' && opacityDraftRef.current !== null) {
      event.preventDefault()
      event.stopPropagation()
      commitOpacityDraft()
    }
  }

  const handleOpacityKeyUp = (event: KeyboardEvent<HTMLInputElement>) => {
    if (!RANGE_COMMIT_KEYS.has(event.key)) {
      return
    }
    const gesture = opacityGestureRef.current
    if (gesture?.source === 'keyboard') {
      if (gesture.cancelled) {
        opacityGestureRef.current = null
        return
      }
      opacityGestureRef.current = null
    }
    if (opacityDraftRef.current !== null) {
      commitOpacityDraft()
    }
  }

  const handleOpacityBlur = (event: FocusEvent<HTMLInputElement>) => {
    if (opacityGestureRef.current?.cancelled) {
      clearOpacityPointerListeners()
      opacityGestureRef.current = null
      resetOpacityDraftState()
      return
    }
    const nextFocus = event.relatedTarget as HTMLElement | null
    if (nextFocus instanceof HTMLElement && nextFocus.dataset.resetStyle === 'true') {
      cancelOpacityDraft()
      return
    }
    commitOpacityDraft()
  }

  const clearBorderOpacityPointerListeners = useCallback(() => {
    borderOpacityPointerCleanupRef.current?.()
    borderOpacityPointerCleanupRef.current = null
  }, [])

  const resetBorderOpacityDraftState = useCallback(() => {
    borderOpacityDraftRef.current = null
    borderOpacityBaselineRef.current = null
    setBorderOpacityDraft(null)
    if ('borderOpacity' in previewPatchRef.current) {
      emitStylePreviewField('borderOpacity', null)
    }
  }, [emitStylePreviewField])

  const commitBorderOpacityDraft = useCallback(() => {
    clearBorderOpacityPointerListeners()
    const gesture = borderOpacityGestureRef.current
    if (gesture?.cancelled) {
      borderOpacityGestureRef.current = null
      resetBorderOpacityDraftState()
      return
    }
    borderOpacityGestureRef.current = null
    const pending = borderOpacityDraftRef.current
    if (pending === null) {
      return
    }
    const baseline = borderOpacityBaselineRef.current ?? committedBorderOpacityRef.current
    borderOpacityDraftRef.current = null
    borderOpacityBaselineRef.current = null
    setBorderOpacityDraft(null)
    emitStylePreviewField('borderOpacity', null)
    if (pending !== baseline) {
      onUpdateStyleRef.current({ borderOpacity: pending / 100 })
    }
  }, [clearBorderOpacityPointerListeners, emitStylePreviewField, resetBorderOpacityDraftState])

  const cancelBorderOpacityDraft = useCallback(
    (preserveCancelledGesture = false) => {
      clearBorderOpacityPointerListeners()
      if (preserveCancelledGesture && borderOpacityGestureRef.current !== null) {
        borderOpacityGestureRef.current.cancelled = true
      } else {
        borderOpacityGestureRef.current = null
      }
      if (borderOpacityDraftRef.current === null && borderOpacityBaselineRef.current === null) {
        if ('borderOpacity' in previewPatchRef.current) {
          emitStylePreviewField('borderOpacity', null)
        }
        return
      }
      resetBorderOpacityDraftState()
    },
    [clearBorderOpacityPointerListeners, emitStylePreviewField, resetBorderOpacityDraftState],
  )

  const handleBorderOpacityPointerDown = () => {
    clearBorderOpacityPointerListeners()
    borderOpacityGestureRef.current = { source: 'pointer', cancelled: false }
    const handlePointerUp = () => commitBorderOpacityDraft()
    const handlePointerCancel = () => cancelBorderOpacityDraft()
    window.addEventListener('pointerup', handlePointerUp, { once: true })
    window.addEventListener('pointercancel', handlePointerCancel, { once: true })
    borderOpacityPointerCleanupRef.current = () => {
      window.removeEventListener('pointerup', handlePointerUp)
      window.removeEventListener('pointercancel', handlePointerCancel)
    }
  }

  const handleBorderOpacityRangeChange = (percent: number) => {
    if (borderOpacityGestureRef.current?.cancelled) {
      return
    }
    const clamped = Math.min(100, Math.max(0, Math.round(percent)))
    if (borderOpacityBaselineRef.current === null) {
      borderOpacityBaselineRef.current = committedBorderOpacityRef.current
    }
    borderOpacityDraftRef.current = clamped
    setBorderOpacityDraft(clamped)
    emitStylePreviewField('borderOpacity', clamped / 100)
  }

  const handleBorderOpacityKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) {
      return
    }
    if (RANGE_COMMIT_KEYS.has(event.key)) {
      if (event.repeat && borderOpacityGestureRef.current?.cancelled) {
        event.preventDefault()
        return
      }
      if (!event.repeat || borderOpacityGestureRef.current === null) {
        borderOpacityGestureRef.current = {
          source: 'keyboard',
          key: event.key,
          cancelled: false,
        }
      }
      return
    }
    if (
      event.key === 'Escape' &&
      (borderOpacityDraftRef.current !== null || borderOpacityBaselineRef.current !== null)
    ) {
      event.preventDefault()
      event.stopPropagation()
      cancelBorderOpacityDraft(true)
      return
    }
    if (event.key === 'Enter' && borderOpacityDraftRef.current !== null) {
      event.preventDefault()
      event.stopPropagation()
      commitBorderOpacityDraft()
    }
  }

  const handleBorderOpacityKeyUp = (event: KeyboardEvent<HTMLInputElement>) => {
    if (!RANGE_COMMIT_KEYS.has(event.key)) {
      return
    }
    const gesture = borderOpacityGestureRef.current
    if (gesture?.source === 'keyboard') {
      if (gesture.cancelled) {
        borderOpacityGestureRef.current = null
        return
      }
      borderOpacityGestureRef.current = null
    }
    if (borderOpacityDraftRef.current !== null) {
      commitBorderOpacityDraft()
    }
  }

  const handleBorderOpacityBlur = (event: FocusEvent<HTMLInputElement>) => {
    if (borderOpacityGestureRef.current?.cancelled) {
      clearBorderOpacityPointerListeners()
      borderOpacityGestureRef.current = null
      resetBorderOpacityDraftState()
      return
    }
    const nextFocus = event.relatedTarget as HTMLElement | null
    if (nextFocus instanceof HTMLElement && nextFocus.dataset.resetStyle === 'true') {
      cancelBorderOpacityDraft()
      return
    }
    commitBorderOpacityDraft()
  }

  const clearRadiusPointerListeners = useCallback(() => {
    radiusPointerCleanupRef.current?.()
    radiusPointerCleanupRef.current = null
  }, [])

  const resetRadiusDraftState = useCallback(() => {
    radiusDraftRef.current = null
    radiusBaselineRef.current = null
    setRadiusDraft(null)
    setRadiusTextDraft(String(committedRadiusRef.current))
    if ('borderRadius' in previewPatchRef.current) {
      emitStylePreviewField('borderRadius', null)
    }
  }, [emitStylePreviewField])

  const commitRadiusDraft = useCallback(() => {
    clearRadiusPointerListeners()
    const gesture = radiusGestureRef.current
    if (gesture?.cancelled) {
      radiusGestureRef.current = null
      resetRadiusDraftState()
      return
    }
    radiusGestureRef.current = null
    const pending = radiusDraftRef.current
    if (pending === null) {
      return
    }
    const baseline = radiusBaselineRef.current ?? committedRadiusRef.current
    const isCustom = resolved.isBorderRadiusCustom
    radiusDraftRef.current = null
    radiusBaselineRef.current = null
    setRadiusDraft(null)
    setRadiusTextDraft(String(pending))
    emitStylePreviewField('borderRadius', null)
    if (pending !== baseline || !isCustom) {
      onUpdateStyleRef.current({ borderRadius: pending })
    }
  }, [clearRadiusPointerListeners, emitStylePreviewField, resetRadiusDraftState, resolved.isBorderRadiusCustom])

  const cancelRadiusDraft = useCallback(
    (preserveCancelledGesture = false) => {
      clearRadiusPointerListeners()
      if (preserveCancelledGesture && radiusGestureRef.current !== null) {
        radiusGestureRef.current.cancelled = true
      } else {
        radiusGestureRef.current = null
      }
      if (radiusDraftRef.current === null && radiusBaselineRef.current === null) {
        if ('borderRadius' in previewPatchRef.current) {
          emitStylePreviewField('borderRadius', null)
        }
        return
      }
      resetRadiusDraftState()
    },
    [clearRadiusPointerListeners, emitStylePreviewField, resetRadiusDraftState],
  )

  const handleRadiusPointerDown = () => {
    clearRadiusPointerListeners()
    radiusGestureRef.current = { source: 'pointer', cancelled: false }
    const handlePointerUp = () => commitRadiusDraft()
    const handlePointerCancel = () => cancelRadiusDraft()
    window.addEventListener('pointerup', handlePointerUp, { once: true })
    window.addEventListener('pointercancel', handlePointerCancel, { once: true })
    radiusPointerCleanupRef.current = () => {
      window.removeEventListener('pointerup', handlePointerUp)
      window.removeEventListener('pointercancel', handlePointerCancel)
    }
  }

  const handleRadiusRangeChange = (value: number) => {
    if (radiusGestureRef.current?.cancelled) {
      return
    }
    const clamped = Math.min(maxBorderRadius, Math.max(0, Math.round(value)))
    if (radiusBaselineRef.current === null) {
      radiusBaselineRef.current = committedRadiusRef.current
    }
    radiusDraftRef.current = clamped
    setRadiusDraft(clamped)
    setRadiusTextDraft(String(clamped))
    emitStylePreviewField('borderRadius', clamped)
  }

  const handleRadiusKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) {
      return
    }
    if (RANGE_COMMIT_KEYS.has(event.key)) {
      if (event.repeat && radiusGestureRef.current?.cancelled) {
        event.preventDefault()
        return
      }
      if (!event.repeat || radiusGestureRef.current === null) {
        radiusGestureRef.current = {
          source: 'keyboard',
          key: event.key,
          cancelled: false,
        }
      }
      return
    }
    if (
      event.key === 'Escape' &&
      (radiusDraftRef.current !== null || radiusBaselineRef.current !== null)
    ) {
      event.preventDefault()
      event.stopPropagation()
      cancelRadiusDraft(true)
      return
    }
    if (event.key === 'Enter' && radiusDraftRef.current !== null) {
      event.preventDefault()
      event.stopPropagation()
      commitRadiusDraft()
    }
  }

  const handleRadiusKeyUp = (event: KeyboardEvent<HTMLInputElement>) => {
    if (!RANGE_COMMIT_KEYS.has(event.key)) {
      return
    }
    const gesture = radiusGestureRef.current
    if (gesture?.source === 'keyboard') {
      if (gesture.cancelled) {
        radiusGestureRef.current = null
        return
      }
      radiusGestureRef.current = null
    }
    if (radiusDraftRef.current !== null) {
      commitRadiusDraft()
    }
  }

  const handleRadiusBlur = (event: FocusEvent<HTMLInputElement>) => {
    if (radiusGestureRef.current?.cancelled) {
      clearRadiusPointerListeners()
      radiusGestureRef.current = null
      resetRadiusDraftState()
      return
    }
    const nextFocus = event.relatedTarget as HTMLElement | null
    if (nextFocus instanceof HTMLElement && nextFocus.dataset.resetStyle === 'true') {
      cancelRadiusDraft()
      return
    }
    commitRadiusDraft()
  }

  const handleRadiusTextChange = (raw: string) => {
    setRadiusTextDraft(raw)
    if (raw.trim().length === 0) {
      return
    }
    const parsed = Number(raw)
    if (Number.isFinite(parsed)) {
      const clamped = Math.min(maxBorderRadius, Math.max(0, Math.round(parsed)))
      if (radiusBaselineRef.current === null) {
        radiusBaselineRef.current = committedRadiusRef.current
      }
      radiusDraftRef.current = clamped
      setRadiusDraft(clamped)
      emitStylePreviewField('borderRadius', clamped)
    }
  }

  const handleRadiusTextBlur = (event: FocusEvent<HTMLInputElement>) => {
    const nextFocus = event.relatedTarget as HTMLElement | null
    if (nextFocus instanceof HTMLElement && nextFocus.dataset.resetStyle === 'true') {
      cancelRadiusDraft()
      return
    }
    if (radiusTextDraft.trim().length === 0) {
      cancelRadiusDraft()
      return
    }
    const parsed = Number(radiusTextDraft)
    if (!Number.isFinite(parsed)) {
      cancelRadiusDraft()
      return
    }
    const clamped = Math.min(maxBorderRadius, Math.max(0, Math.round(parsed)))
    radiusDraftRef.current = clamped
    setRadiusTextDraft(String(clamped))
    commitRadiusDraft()
  }

  const handleRadiusTextKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) {
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      cancelRadiusDraft()
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      event.stopPropagation()
      if (radiusTextDraft.trim().length === 0) {
        cancelRadiusDraft()
        return
      }
      const parsed = Number(radiusTextDraft)
      if (!Number.isFinite(parsed)) {
        cancelRadiusDraft()
        return
      }
      const clamped = Math.min(maxBorderRadius, Math.max(0, Math.round(parsed)))
      radiusDraftRef.current = clamped
      setRadiusTextDraft(String(clamped))
      commitRadiusDraft()
    }
  }

  useEffect(() => {
    setLockSquare(false)
    clearOpacityPointerListeners()
    clearBorderOpacityPointerListeners()
    clearRadiusPointerListeners()
    opacityGestureRef.current = null
    opacityDraftRef.current = null
    opacityBaselineRef.current = null
    borderOpacityGestureRef.current = null
    borderOpacityDraftRef.current = null
    borderOpacityBaselineRef.current = null
    radiusGestureRef.current = null
    radiusDraftRef.current = null
    radiusBaselineRef.current = null
    setOpacityDraft(null)
    setBorderOpacityDraft(null)
    setRadiusDraft(null)
    setRadiusTextDraft(String(committedRadiusRef.current))
    if (Object.keys(previewPatchRef.current).length > 0) {
      previewPatchRef.current = {}
      onStylePreviewChangeRef.current?.(null)
    }
  }, [record.id, clearOpacityPointerListeners, clearBorderOpacityPointerListeners, clearRadiusPointerListeners])

  useEffect(() => {
    // Mudança externa do valor confirmado cancela o gesto conflitante e
    // impede que eventos tardios do mesmo arraste ou repetição criem gravação.
    cancelOpacityDraft(true)
  }, [opacityPercent, cancelOpacityDraft])

  useEffect(() => {
    cancelBorderOpacityDraft(true)
  }, [borderOpacityPercent, cancelBorderOpacityDraft])

  useEffect(() => {
    cancelRadiusDraft(true)
    setRadiusTextDraft(String(committedRadius))
  }, [committedRadius, cancelRadiusDraft])

  useEffect(() => {
    return () => {
      clearOpacityPointerListeners()
      clearBorderOpacityPointerListeners()
      clearRadiusPointerListeners()
      opacityGestureRef.current = null
      opacityDraftRef.current = null
      opacityBaselineRef.current = null
      borderOpacityGestureRef.current = null
      borderOpacityDraftRef.current = null
      borderOpacityBaselineRef.current = null
      radiusGestureRef.current = null
      radiusDraftRef.current = null
      radiusBaselineRef.current = null
      if (Object.keys(previewPatchRef.current).length > 0) {
        previewPatchRef.current = {}
        onStylePreviewChangeRef.current?.(null)
      }
    }
  }, [clearOpacityPointerListeners, clearBorderOpacityPointerListeners, clearRadiusPointerListeners])

  useEffect(() => {
    setTitleDraft(record.data.title)
  }, [record.id, record.data.title])

  useEffect(() => {
    setWidthDraft(String(Math.round(record.width)))
    setHeightDraft(String(Math.round(record.height)))
    setChangedAxis('width')
  }, [record.id, record.width, record.height])

  const handlePanelKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
      event.preventDefault()
      event.stopPropagation()
      if (typographyOpen) {
        if (typographyField) {
          typographyTrigger.current?.parentElement?.querySelector<HTMLButtonElement>(`[data-font-field="${typographyField}"]`)?.focus()
          setTypographyField(null)
        } else {
          setTypographyOpen(false)
          typographyTrigger.current?.focus()
        }
        return
      }
      onClose()
      return
    }
    event.stopPropagation()
  }

  const handleTitleBlur = () => {
    const trimmed = titleDraft.trim()
    if (!allowsEmptyTitle && trimmed.length === 0) {
      setTitleDraft(record.data.title)
      return
    }
    if (trimmed !== record.data.title) {
      onUpdateTitle(trimmed)
    }
  }

  const handleWidthChange = (value: string) => {
    setWidthDraft(value)
    setChangedAxis('width')
    if (isProportionalEdit) {
      const parsed = Number(value)
      if (Number.isFinite(parsed) && parsed > 0) {
        setHeightDraft(String(Math.round(parsed / aspectRatio)))
      }
    }
  }

  const handleHeightChange = (value: string) => {
    setHeightDraft(value)
    setChangedAxis('height')
    if (isProportionalEdit) {
      const parsed = Number(value)
      if (Number.isFinite(parsed) && parsed > 0) {
        setWidthDraft(String(Math.round(parsed * aspectRatio)))
      }
    }
  }

  const handleToggleLockSquare = () => {
    if (!canLockSquare) {
      return
    }
    const nextLocked = !lockSquare
    setLockSquare(nextLocked)
    if (nextLocked) {
      const parsedWidth = Number(widthDraft)
      const parsedHeight = Number(heightDraft)
      const baseValue =
        changedAxis === 'height'
          ? Number.isFinite(parsedHeight) && parsedHeight > 0
            ? parsedHeight
            : record.height
          : Number.isFinite(parsedWidth) && parsedWidth > 0
            ? parsedWidth
            : record.width
      const synced = String(Math.max(limits.minWidth, limits.minHeight, Math.round(baseValue)))
      setWidthDraft(synced)
      setHeightDraft(synced)
    }
  }

  const handleApplyForm = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    event.stopPropagation()

    const trimmedTitle = titleDraft.trim()
    const nextTitle =
      !allowsEmptyTitle && trimmedTitle.length === 0 ? record.data.title : trimmedTitle
    if (nextTitle !== titleDraft) {
      setTitleDraft(nextTitle)
    }

    const parsedWidth = Number(widthDraft)
    const parsedHeight = Number(heightDraft)
    const rawWidth = Number.isFinite(parsedWidth) && parsedWidth > 0 ? parsedWidth : record.width
    const rawHeight =
      Number.isFinite(parsedHeight) && parsedHeight > 0 ? parsedHeight : record.height
    const resolvedSize =
      canLockSquare && lockSquare
        ? computeNumericResize({
            node: record,
            requestedWidth: rawWidth,
            requestedHeight: rawHeight,
            changedAxis,
            lockSquare: true,
          })
        : { width: rawWidth, height: rawHeight }
    const nextWidth = resolvedSize.width
    const nextHeight = resolvedSize.height

    onApplyProperties({
      title: nextTitle,
      width: nextWidth,
      height: nextHeight,
      changedAxis,
    })
  }

  const handleOpacityPresetClick = (preset: number) => {
    cancelOpacityDraft()
    const clamped = Math.min(100, Math.max(0, Math.round(preset)))
    onUpdateStyle({ fillOpacity: clamped / 100 })
  }

  const handleBorderOpacityPresetClick = (preset: number) => {
    cancelBorderOpacityDraft()
    const clamped = Math.min(100, Math.max(0, Math.round(preset)))
    onUpdateStyle({ borderOpacity: clamped / 100 })
  }

  const handleResetBorderRadius = () => {
    cancelRadiusDraft()
    onUpdateStyle({ borderRadius: undefined })
  }

  return (
    <aside
      className="nx-node-inspector"
      aria-labelledby={headingId}
      onKeyDown={handlePanelKeyDown}
    >
      <header className="nx-node-inspector-header">
        <div className="nx-node-inspector-title-group">
          <h2 id={headingId} className="nx-node-inspector-title">
            Propriedades
          </h2>
          <p className="nx-node-inspector-subtitle">{getNodeKindLabel(record)}</p>
        </div>
        <button
          type="button"
          className="nx-node-inspector-icon-btn"
          aria-label="Fechar painel"
          title="Fechar painel"
          onClick={onClose}
        >
          <X size={18} strokeWidth={1.5} aria-hidden="true" />
        </button>
      </header>

      <form className="nx-node-inspector-form" autoComplete="off" onSubmit={handleApplyForm}>
        {record.type !== 'image' && <div className="nx-node-inspector-field">
          <label htmlFor={titleId} className="nx-node-inspector-label">
            {record.type === 'shape' ? 'Nome de indexação' : 'Título'}
          </label>
          <input
            id={titleId}
            type="text"
            className="nx-node-inspector-input"
            value={titleDraft}
            autoComplete="off"
            data-1p-ignore
            data-bwignore="true"
            data-lpignore="true"
            data-form-type="other"
            placeholder={
              record.type === 'text'
                ? 'Nota sem título'
                : record.type === 'shape'
                  ? 'Nome oculto para busca'
                  : 'Título do cartão'
            }
            onChange={(event) => setTitleDraft(event.target.value)}
            onBlur={handleTitleBlur}
          />
        </div>}

        {onUpdateTypography && (record.type === 'subcanvas' || record.type === 'reference') && (
          <div className="nx-node-inspector-field">
            <button ref={typographyTrigger} type="button" className="nx-node-inspector-typography"
              aria-expanded={typographyOpen}
              onClick={() => {
                setTypographyField(null)
                setTypographyOpen(!typographyOpen)
              }}>
              <span aria-hidden="true">Aa</span> Tipografia
            </button>
            {typographyOpen && (
              <CardTypographyPanel inline
                value={record.data.typography}
                field={typographyField}
                onFieldChange={setTypographyField}
                onChange={onUpdateTypography}
                bodyLabel="Descrição"
                titleOnly={record.type === 'subcanvas' || !record.data.description?.trim()}
              />
            )}
          </div>
        )}

        <div className="nx-node-inspector-dimensions">
          <div className="nx-node-inspector-field">
            <label htmlFor={widthId} className="nx-node-inspector-label">
              Largura
            </label>
            <input
              id={widthId}
              type="number"
              min={limits.minWidth}
              step={1}
              inputMode="numeric"
              className="nx-node-inspector-input nx-node-inspector-number"
              value={widthDraft}
              onChange={(event) => handleWidthChange(event.target.value)}
            />
          </div>

          <div className="nx-node-inspector-field">
            <label htmlFor={heightId} className="nx-node-inspector-label">
              Altura
            </label>
            <input
              id={heightId}
              type="number"
              min={limits.minHeight}
              step={1}
              inputMode="numeric"
              className="nx-node-inspector-input nx-node-inspector-number"
              value={heightDraft}
              onChange={(event) => handleHeightChange(event.target.value)}
            />
          </div>
        </div>

        {onMove && (
          <details className="nx-node-move">
            <summary>Mover sem arrastar</summary>
            <div role="group" aria-label="Mover cartão em passos de 10 pixels">
              {([
                ['Esquerda', '←', -10, 0], ['Cima', '↑', 0, -10],
                ['Baixo', '↓', 0, 10], ['Direita', '→', 10, 0],
              ] as const).map(([label, icon, dx, dy]) => (
                <button key={label} type="button" aria-label={label}
                  onClick={() => onMove({ x: record.position.x + dx, y: record.position.y + dy })}>
                  {icon}
                </button>
              ))}
            </div>
            <span className="nx-node-inspector-hint" role="status">
              X {Math.round(record.position.x)} · Y {Math.round(record.position.y)}
            </span>
          </details>
        )}

        {canLockSquare && (
          <div className="nx-node-inspector-lock-row">
            <button
              type="button"
              className="nx-node-inspector-lock-btn"
              aria-pressed={lockSquare}
              data-testid="inspector-lock-square"
              title="Travar proporção 1:1 durante esta edição para obter um círculo"
              onClick={handleToggleLockSquare}
            >
              {lockSquare ? (
                <Lock size={14} strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <Unlock size={14} strokeWidth={1.5} aria-hidden="true" />
              )}
              <span>Proporção 1:1 (círculo)</span>
            </button>
            <p className="nx-node-inspector-hint">
              {lockSquare
                ? 'Trava ativa apenas nesta edição: largura e altura iguais.'
                : 'Eixos livres para elipse. Ative 1:1 para manter formato de círculo.'}
            </p>
          </div>
        )}

        {limits.proportional && (
          <p className="nx-node-inspector-hint">
            A proporção da imagem é preservada.
          </p>
        )}

        {record.type === 'image' &&
          typeof record.data.pixelWidth === 'number' &&
          record.data.pixelWidth > 0 &&
          typeof record.data.pixelHeight === 'number' &&
          record.data.pixelHeight > 0 && (
            <p className="nx-node-inspector-hint">
              Original: {Math.round(record.data.pixelWidth)} × {Math.round(record.data.pixelHeight)} px
              {activeCrop
                ? ` · Recorte: ${Math.round(record.data.pixelWidth * activeCrop.width)} × ${Math.round(record.data.pixelHeight * activeCrop.height)} px`
                : ''}
            </p>
          )}

        {record.type === 'image' && onUpdateImage && (
          <>
            <label htmlFor={detailsToggleId} className="nx-node-inspector-checkbox">
              <input
                id={detailsToggleId}
                type="checkbox"
                checked={record.data.detailsVisible !== false}
                onChange={(event) =>
                  onUpdateImage({ detailsVisible: event.target.checked })
                }
              />
              <span>Mostrar detalhes no cartão</span>
            </label>

            {record.data.detailsVisible !== false && imageData && (
              <label htmlFor={textExpandedToggleId} className="nx-node-inspector-checkbox">
                <input
                  id={textExpandedToggleId}
                  type="checkbox"
                  checked={Boolean(imageData.textExpanded)}
                  onChange={(event) =>
                    onUpdateImage({ textExpanded: event.target.checked })
                  }
                />
                <span>Manter texto expandido</span>
              </label>
            )}
          </>
        )}

        <button type="submit" className="nx-node-inspector-btn nx-node-inspector-btn-primary">
          Aplicar
        </button>
      </form>

      <div className="nx-node-inspector-divider" role="separator" />

      <div className="nx-node-inspector-colors">
        <ColorField
          kind="fill"
          label="Fundo"
          pickerLabel="Seletor visual de preenchimento"
          paletteLabel="Paleta de preenchimento"
          color={resolved.backgroundColor}
          swatches={BACKGROUND_SWATCHES}
          onChange={(backgroundColor) => onUpdateStyle({ backgroundColor })}
          onPreviewChange={onStylePreviewChange ? handleBackgroundPreviewChange : undefined}
        />
        <ColorField
          kind="outline"
          label="Contorno"
          pickerLabel="Seletor visual de borda"
          paletteLabel="Paleta de borda"
          color={resolved.borderColor}
          swatches={BORDER_SWATCHES}
          onChange={(borderColor) => onUpdateStyle({ borderColor })}
          onPreviewChange={onBorderPreviewChange}
        />
        {record.type === 'text' ? (
          <TextColorsSection
            record={record}
            resolved={resolved}
            onUpdateStyle={onUpdateStyle}
            onTitlePreviewChange={onStylePreviewChange ? handleTitleColorPreviewChange : undefined}
            onBodyPreviewChange={onStylePreviewChange ? handleBodyColorPreviewChange : undefined}
          />
        ) : (
          <ColorField
            kind="title"
            label="Cor do título"
            pickerLabel="Seletor visual de cor do título"
            paletteLabel="Paleta de cor do título"
            color={resolved.titleColor}
            swatches={TEXT_COLOR_SWATCHES}
            isAutomatic={!resolved.isTitleColorManual}
            autoResetLabel="Voltar cor do título para automático"
            onChange={(titleColor) => onUpdateStyle({ titleColor })}
            onResetToAuto={() => onUpdateStyle({ titleColor: undefined })}
            onPreviewChange={onStylePreviewChange ? handleTitleColorPreviewChange : undefined}
          />
        )}
      </div>

      <div className="nx-node-inspector-field">
        <div className="nx-node-inspector-opacity-head">
          <label htmlFor={opacityId} className="nx-node-inspector-label">
            Opacidade do preenchimento
          </label>
          <output aria-hidden="true" className="nx-node-inspector-opacity-value">
            {displayedOpacityPercent}%
          </output>
        </div>
        <input
          id={opacityId}
          type="range"
          min={0}
          max={100}
          step={1}
          className="nx-node-inspector-range"
          value={displayedOpacityPercent}
          aria-valuetext={`${displayedOpacityPercent}%`}
          onPointerDown={handleOpacityPointerDown}
          onChange={(event) => handleOpacityRangeChange(Number(event.target.value))}
          onPointerUp={commitOpacityDraft}
          onKeyDown={handleOpacityKeyDown}
          onKeyUp={handleOpacityKeyUp}
          onBlur={handleOpacityBlur}
        />
        <div className="nx-node-inspector-presets" role="group" aria-label="Atalhos de opacidade">
          {OPACITY_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              className="nx-node-inspector-preset-btn"
              aria-pressed={displayedOpacityPercent === preset}
              onClick={() => handleOpacityPresetClick(preset)}
            >
              {preset}%
            </button>
          ))}
        </div>
      </div>

      <div className="nx-node-inspector-field">
        <div className="nx-node-inspector-opacity-head">
          <label htmlFor={borderOpacityId} className="nx-node-inspector-label">
            Opacidade do contorno
          </label>
          <output aria-hidden="true" className="nx-node-inspector-opacity-value">
            {displayedBorderOpacityPercent}%
          </output>
        </div>
        <input
          id={borderOpacityId}
          type="range"
          min={0}
          max={100}
          step={1}
          className="nx-node-inspector-range"
          value={displayedBorderOpacityPercent}
          aria-valuetext={`${displayedBorderOpacityPercent}%`}
          onPointerDown={handleBorderOpacityPointerDown}
          onChange={(event) => handleBorderOpacityRangeChange(Number(event.target.value))}
          onPointerUp={commitBorderOpacityDraft}
          onKeyDown={handleBorderOpacityKeyDown}
          onKeyUp={handleBorderOpacityKeyUp}
          onBlur={handleBorderOpacityBlur}
        />
        <div
          className="nx-node-inspector-presets"
          role="group"
          aria-label="Atalhos de opacidade do contorno"
        >
          {OPACITY_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              className="nx-node-inspector-preset-btn"
              aria-pressed={displayedBorderOpacityPercent === preset}
              onClick={() => handleBorderOpacityPresetClick(preset)}
            >
              {preset}%
            </button>
          ))}
        </div>
      </div>

      {canEditBorderRadius && (
        <div className="nx-node-inspector-field">
          <div className="nx-node-inspector-opacity-head">
            <label htmlFor={borderRadiusId} className="nx-node-inspector-label">
              Raio dos cantos
            </label>
            <div className="nx-node-inspector-radius-meta">
              {resolved.isBorderRadiusCustom && (
                <button
                  type="button"
                  className="nx-node-inspector-auto-btn"
                  aria-label="Restaurar raio padrão"
                  title={`Voltar para o padrão (${DEFAULT_NODE_BORDER_RADIUS} px)`}
                  onClick={handleResetBorderRadius}
                >
                  Padrão
                </button>
              )}
              <output aria-hidden="true" className="nx-node-inspector-opacity-value">
                {displayedRadius} px
              </output>
            </div>
          </div>
          <div className="nx-node-inspector-radius-row">
            <input
              id={borderRadiusId}
              type="range"
              min={0}
              max={maxBorderRadius}
              step={1}
              className="nx-node-inspector-range"
              value={Math.min(maxBorderRadius, displayedRadius)}
              aria-valuetext={`${displayedRadius} px`}
              onPointerDown={handleRadiusPointerDown}
              onChange={(event) => handleRadiusRangeChange(Number(event.target.value))}
              onPointerUp={commitRadiusDraft}
              onKeyDown={handleRadiusKeyDown}
              onKeyUp={handleRadiusKeyUp}
              onBlur={handleRadiusBlur}
            />
            <input
              id={borderRadiusNumberId}
              type="number"
              min={0}
              max={maxBorderRadius}
              step={1}
              inputMode="numeric"
              aria-label="Valor numérico do raio dos cantos"
              className="nx-node-inspector-input nx-node-inspector-number nx-node-inspector-radius-input"
              value={radiusTextDraft}
              onChange={(event) => handleRadiusTextChange(event.target.value)}
              onBlur={handleRadiusTextBlur}
              onKeyDown={handleRadiusTextKeyDown}
            />
          </div>
        </div>
      )}

      {onAddCardLink && onRemoveCardLink && onOpenCardLink && (
        <>
          <div className="nx-node-inspector-divider" role="separator" />
          <NodeLinksInspectorSection
            links={cardLinks ?? []}
            options={linkTargetOptions ?? []}
            onAdd={onAddCardLink}
            onRemove={onRemoveCardLink}
            onOpen={onOpenCardLink}
          />
        </>
      )}

      <div className="nx-node-inspector-divider" role="separator" />

      <button
        type="button"
        className="nx-node-inspector-btn"
        data-reset-style="true"
        disabled={!canReset}
        onClick={() => {
          cancelOpacityDraft()
          cancelBorderOpacityDraft()
          cancelRadiusDraft()
          previewPatchRef.current = {}
          onStylePreviewChangeRef.current?.(null)
          onResetStyle()
        }}
      >
        <RotateCcw size={15} strokeWidth={1.5} aria-hidden="true" />
        <span>Restaurar padrão</span>
      </button>

      {onSetDefaultStyle && (
        <>
          <div className="nx-node-inspector-divider" role="separator" />
          <section className="nx-node-inspector-defaults" aria-label="Estilo padrão deste tipo">
            <div className="nx-node-inspector-defaults-meta">
              Padrão ativo:{' '}
              <strong>
                {activeDefaultScope === 'canvas'
                  ? 'Canvas'
                  : activeDefaultScope === 'project'
                    ? 'Projeto'
                    : activeDefaultScope === 'global'
                      ? 'Global'
                      : 'Sistema'}
              </strong>
            </div>
            <div className="nx-node-inspector-defaults-grid">
              <div className="nx-node-inspector-defaults-row">
                <button
                  type="button"
                  className="nx-node-inspector-defaults-btn"
                  onClick={() => onSetDefaultStyle('canvas')}
                >
                  Definir padrão (canvas)
                </button>
                {hasCanvasDefault && onClearDefaultStyle && (
                  <button
                    type="button"
                    className="nx-node-inspector-defaults-clear"
                    aria-label="Remover padrão do canvas"
                    onClick={() => onClearDefaultStyle('canvas')}
                  >
                    Remover
                  </button>
                )}
              </div>
              <div className="nx-node-inspector-defaults-row">
                <button
                  type="button"
                  className="nx-node-inspector-defaults-btn"
                  onClick={() => onSetDefaultStyle('project')}
                >
                  Definir padrão (projeto)
                </button>
                {hasProjectDefault && onClearDefaultStyle && (
                  <button
                    type="button"
                    className="nx-node-inspector-defaults-clear"
                    aria-label="Remover padrão do projeto"
                    onClick={() => onClearDefaultStyle('project')}
                  >
                    Remover
                  </button>
                )}
              </div>
              <div className="nx-node-inspector-defaults-row">
                <button
                  type="button"
                  className="nx-node-inspector-defaults-btn"
                  onClick={() => onSetDefaultStyle('global')}
                >
                  Definir padrão (global)
                </button>
                {hasGlobalDefault && onClearDefaultStyle && (
                  <button
                    type="button"
                    className="nx-node-inspector-defaults-clear"
                    aria-label="Remover padrão global"
                    onClick={() => onClearDefaultStyle('global')}
                  >
                    Remover
                  </button>
                )}
              </div>
            </div>
          </section>
        </>
      )}
    </aside>
  )
}
