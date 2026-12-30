import { useId, useRef, useState, type KeyboardEvent } from 'react'
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Bold,
  Italic,
  Minus,
  RotateCcw,
  Strikethrough,
  X,
} from 'lucide-react'
import type {
  EdgeRecord,
  NodeRecord,
  NodeTypeKey,
  TextAlignment,
  TitleMark,
} from '../../../core/domain/canvas'
import {
  defaultCardTypography,
  NOTE_FONT_SIZE_MAX,
  NOTE_FONT_SIZE_MIN,
  noteFonts,
  noteFontSizes,
} from '../../../core/domain/noteFonts'
import {
  DEFAULT_NODE_BORDER_RADIUS,
  getMaxBorderRadius,
  normalizeHexColor,
  resolveNodeStyle,
  supportsBorderRadius,
  type EdgeStyleBatchPatch,
  type NodeStyleBatchPatch,
} from '../nodeStyle'
import {
  DEFAULT_EDGE_STROKE_PATTERN,
  DEFAULT_EDGE_STROKE_WIDTH,
  MAX_EDGE_STROKE_WIDTH,
  MIN_EDGE_STROKE_WIDTH,
} from '../../relations/ConnectionInspector'
import {
  DEFAULT_EDGE_LABEL_FONT_ID,
  DEFAULT_EDGE_LABEL_FONT_SIZE,
  DEFAULT_EDGE_STROKE_FINISH,
  DEFAULT_EDGE_STROKE_OPACITY,
  normalizeEdgeLabelTypography,
  normalizeEdgeStrokeFinish,
  normalizeEdgeStrokeOpacity,
} from '../edges/edgeStyle'
import './BatchStylePanel.css'

const NODE_TYPE_LABELS: Record<NodeTypeKey, string> = {
  text: 'notas',
  image: 'imagens',
  shape: 'formas',
  subcanvas: 'subcanvases',
  reference: 'vínculos',
}

const NODE_BG_SWATCHES = ['#292929', '#20201F', '#2C2621', '#212A2E', '#242B24', '#EF4E03'] as const
const NODE_BORDER_SWATCHES = ['#3A3A39', '#878783', '#EF4E03', '#DCDBDB', '#5B7C99', '#6F8F72'] as const
const EDGE_COLOR_SWATCHES = ['#878783', '#EF4E03', '#FFFFFF', '#DCDBDB', '#ABABA7', '#FF9590'] as const

function sharedValue<T>(values: T[]): { mixed: boolean; value: T | undefined } {
  if (values.length === 0) return { mixed: false, value: undefined }
  const first = values[0]
  for (let i = 1; i < values.length; i += 1) {
    if (values[i] !== first) {
      return { mixed: true, value: undefined }
    }
  }
  return { mixed: false, value: first }
}

function supportsBodyTypography(nodeType: NodeTypeKey): boolean {
  return nodeType !== 'subcanvas'
}

function supportsTitleMarks(nodeType: NodeTypeKey): boolean {
  return nodeType === 'text' || nodeType === 'shape' || nodeType === 'image'
}

function supportsTitleAlignment(nodeType: NodeTypeKey): boolean {
  return nodeType === 'text' || nodeType === 'shape'
}

function getTitleMarksForNode(node: NodeRecord): TitleMark[] {
  if (node.type === 'text' || node.type === 'shape' || node.type === 'image') {
    return node.data.titleMarks ?? []
  }
  return []
}

function getTitleAlignmentForNode(node: NodeRecord): TextAlignment {
  if (node.type === 'text' || node.type === 'shape') {
    return node.data.titleAlignment ?? 'left'
  }
  return 'left'
}

type BatchFontSizeFieldProps = {
  label: string
  mixed: boolean
  value: number | undefined
  onApply: (size: number | undefined) => void
}

function BatchFontSizeField({ label, mixed, value, onApply }: BatchFontSizeFieldProps) {
  const selectId = useId()
  const inputId = useId()
  const errorId = useId()
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | null>(null)

  const commitManual = () => {
    const trimmed = draft.trim()
    if (trimmed === '') {
      setError(`Informe um inteiro entre ${NOTE_FONT_SIZE_MIN} e ${NOTE_FONT_SIZE_MAX} px.`)
      return
    }
    const parsed = Number(trimmed)
    if (
      !Number.isFinite(parsed) ||
      !Number.isInteger(parsed) ||
      parsed < NOTE_FONT_SIZE_MIN ||
      parsed > NOTE_FONT_SIZE_MAX
    ) {
      setError(`Informe um inteiro entre ${NOTE_FONT_SIZE_MIN} e ${NOTE_FONT_SIZE_MAX} px.`)
      return
    }
    setError(null)
    setDraft('')
    onApply(parsed)
  }

  const presetOptions = [
    ...new Set([...noteFontSizes, ...(value === undefined ? [] : [value])]),
  ].sort((a, b) => a - b)

  const selectValue = mixed ? '__mixed__' : value === undefined ? '__default__' : String(value)

  return (
    <div className="nx-batch-field">
      <div className="nx-batch-row-head">
        <label htmlFor={selectId} className="nx-batch-label">
          {label}
        </label>
        {mixed && <span className="nx-batch-mixed">Misto</span>}
      </div>
      <select
        id={selectId}
        className="nx-batch-select"
        value={selectValue}
        onChange={(event) => {
          const next = event.target.value
          if (next === '__mixed__') return
          setError(null)
          onApply(next === '__default__' ? undefined : Number(next))
        }}
      >
        {mixed && (
          <option value="__mixed__" disabled>
            Vários tamanhos
          </option>
        )}
        <option value="__default__">Padrão</option>
        {presetOptions.map((size) => (
          <option key={size} value={String(size)}>
            {size} px
          </option>
        ))}
      </select>
      <div className="nx-batch-hex-row">
        <input
          id={inputId}
          type="number"
          inputMode="numeric"
          min={NOTE_FONT_SIZE_MIN}
          max={NOTE_FONT_SIZE_MAX}
          step={1}
          className="nx-batch-input"
          aria-label={`${label} personalizado (px)`}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={error ? errorId : undefined}
          placeholder={
            mixed
              ? `${NOTE_FONT_SIZE_MIN}–${NOTE_FONT_SIZE_MAX} px`
              : value === undefined
                ? `Padrão (${NOTE_FONT_SIZE_MIN}–${NOTE_FONT_SIZE_MAX})`
                : `${value} px`
          }
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value)
            if (error) setError(null)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              commitManual()
            }
          }}
        />
        <button type="button" className="nx-batch-apply-btn" onClick={commitManual}>
          Aplicar
        </button>
      </div>
      {error && (
        <p id={errorId} className="nx-batch-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

const RANGE_ADJUST_KEYS = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Home',
  'End',
  'PageUp',
  'PageDown',
])

type BatchRangeInputProps = {
  id: string
  min: number
  max: number
  step: number
  value: number
  className?: string
  onCommit: (value: number) => void
  onDraftChange?: (value: number | null) => void
}

/**
 * Slider para lote que mantém rascunho local durante o gesto (pointer/teclado)
 * e confirma uma única vez no fim da interação, preservando um único undo.
 */
function BatchRangeInput({
  id,
  min,
  max,
  step,
  value,
  className,
  onCommit,
  onDraftChange,
}: BatchRangeInputProps) {
  const [draft, setDraft] = useState<number | null>(null)
  const draftRef = useRef<number | null>(null)
  const baselineRef = useRef<number | null>(null)
  const cancelledRef = useRef(false)

  const updateDraft = (next: number | null) => {
    draftRef.current = next
    setDraft(next)
    onDraftChange?.(next)
  }

  const commitIfDirty = () => {
    if (cancelledRef.current) {
      cancelledRef.current = false
      baselineRef.current = null
      updateDraft(null)
      return
    }
    const pending = draftRef.current
    const baseline = baselineRef.current
    baselineRef.current = null
    updateDraft(null)
    if (pending !== null && (baseline === null || pending !== baseline)) {
      onCommit(pending)
    }
  }

  const cancelDraft = () => {
    cancelledRef.current = true
    baselineRef.current = null
    updateDraft(null)
  }

  return (
    <input
      id={id}
      type="range"
      min={min}
      max={max}
      step={step}
      className={className}
      value={draft ?? value}
      onPointerDown={() => {
        cancelledRef.current = false
        baselineRef.current = value
      }}
      onChange={(event) => {
        if (baselineRef.current === null) {
          baselineRef.current = value
        }
        cancelledRef.current = false
        updateDraft(Number(event.target.value))
      }}
      onPointerUp={commitIfDirty}
      onPointerCancel={cancelDraft}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && draftRef.current !== null) {
          event.preventDefault()
          event.stopPropagation()
          cancelDraft()
          return
        }
        if (event.key === 'Enter' && draftRef.current !== null) {
          event.preventDefault()
          event.stopPropagation()
          commitIfDirty()
          return
        }
        if (RANGE_ADJUST_KEYS.has(event.key) && baselineRef.current === null) {
          cancelledRef.current = false
          baselineRef.current = value
        }
      }}
      onKeyUp={(event) => {
        if (RANGE_ADJUST_KEYS.has(event.key)) {
          commitIfDirty()
        }
      }}
      onBlur={commitIfDirty}
    />
  )
}

export type NodeBatchPanelProps = {
  nodeType: NodeTypeKey
  targets: NodeRecord[]
  onApply: (patch: NodeStyleBatchPatch) => void
  onClose: () => void
}

export function NodeBatchStylePanel({
  nodeType,
  targets,
  onApply,
  onClose,
}: NodeBatchPanelProps) {
  const headingId = useId()
  const fillOpacityId = useId()
  const borderOpacityId = useId()
  const radiusId = useId()
  const titleFontId = useId()
  const bodyFontId = useId()

  const resolved = targets.map((node) => resolveNodeStyle(node))
  const bg = sharedValue(resolved.map((s) => s.backgroundColor))
  const border = sharedValue(resolved.map((s) => s.borderColor))
  const fillOpacity = sharedValue(resolved.map((s) => Math.round(s.fillOpacity * 100)))
  const borderOpacity = sharedValue(resolved.map((s) => Math.round(s.borderOpacity * 100)))
  const radiusSupported = targets.every((node) => supportsBorderRadius(node))
  const radius = sharedValue(resolved.map((s) => Math.round(s.borderRadius)))
  const maxRadius = Math.round(
    Math.min(...targets.map((node) => getMaxBorderRadius(node.width, node.height))),
  )
  const typographies = targets.map((node) => node.data.typography ?? defaultCardTypography)
  const titleFontState = sharedValue(typographies.map((t) => t.titleFontId))
  const titleSizeState = sharedValue(typographies.map((t) => t.titleFontSize))
  const bodyTypographySupported = supportsBodyTypography(nodeType)
  const bodyLabel = nodeType === 'image' || nodeType === 'reference' ? 'descrição' : 'corpo'
  const bodyFontState = sharedValue(typographies.map((t) => t.bodyFontId))
  const bodySizeState = sharedValue(typographies.map((t) => t.bodyFontSize))
  const titleMarksSupported = supportsTitleMarks(nodeType)
  const titleAlignmentSupported = supportsTitleAlignment(nodeType)
  const titleAlignmentState = sharedValue(targets.map((node) => getTitleAlignmentForNode(node)))
  const markStates = (['bold', 'italic', 'strike'] as const).reduce(
    (acc, mark) => {
      acc[mark] = sharedValue(targets.map((node) => getTitleMarksForNode(node).includes(mark)))
      return acc
    },
    {} as Record<TitleMark, { mixed: boolean; value: boolean | undefined }>,
  )
  const [fillOpacityDraft, setFillOpacityDraft] = useState<number | null>(null)
  const [borderOpacityDraft, setBorderOpacityDraft] = useState<number | null>(null)
  const [radiusDraft, setRadiusDraft] = useState<number | null>(null)

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
      event.preventDefault()
      event.stopPropagation()
      onClose()
    }
  }

  return (
    <aside
      className="nx-batch-panel"
      aria-labelledby={headingId}
      data-testid="node-batch-panel"
      onKeyDown={handleKeyDown}
    >
      <header className="nx-batch-header">
        <div>
          <h2 id={headingId} className="nx-batch-title">
            Estilo em lote
          </h2>
          <p className="nx-batch-subtitle">
            {targets.length} {NODE_TYPE_LABELS[nodeType]} selecionadas
          </p>
        </div>
        <button
          type="button"
          className="nx-batch-icon-btn"
          aria-label="Fechar estilo em lote"
          onClick={onClose}
        >
          <X size={16} strokeWidth={1.5} aria-hidden="true" />
        </button>
      </header>

      <div className="nx-batch-field">
        <div className="nx-batch-row-head">
          <span className="nx-batch-label">Preenchimento</span>
          {bg.mixed && <span className="nx-batch-mixed">Misto</span>}
        </div>
        <div className="nx-batch-swatches" role="group" aria-label="Cor de preenchimento em lote">
          {NODE_BG_SWATCHES.map((hex) => (
            <button
              key={hex}
              type="button"
              className="nx-batch-swatch"
              style={{ backgroundColor: hex }}
              aria-label={`Aplicar preenchimento ${hex}`}
              aria-pressed={!bg.mixed && bg.value === hex}
              onClick={() => onApply({ style: { backgroundColor: hex } })}
            />
          ))}
        </div>
      </div>

      <div className="nx-batch-field">
        <div className="nx-batch-row-head">
          <label htmlFor={fillOpacityId} className="nx-batch-label">
            Opacidade do fundo
          </label>
          <span className="nx-batch-value">
            {fillOpacityDraft !== null
              ? `${fillOpacityDraft}%`
              : fillOpacity.mixed
                ? 'Misto'
                : `${fillOpacity.value ?? 100}%`}
          </span>
        </div>
        <BatchRangeInput
          id={fillOpacityId}
          min={0}
          max={100}
          step={1}
          className="nx-batch-range"
          value={fillOpacity.value ?? 100}
          onDraftChange={setFillOpacityDraft}
          onCommit={(pct) => onApply({ style: { fillOpacity: pct / 100 } })}
        />
      </div>

      <div className="nx-batch-field">
        <div className="nx-batch-row-head">
          <span className="nx-batch-label">Contorno</span>
          {border.mixed && <span className="nx-batch-mixed">Misto</span>}
        </div>
        <div className="nx-batch-swatches" role="group" aria-label="Cor do contorno em lote">
          {NODE_BORDER_SWATCHES.map((hex) => (
            <button
              key={hex}
              type="button"
              className="nx-batch-swatch"
              style={{ backgroundColor: hex }}
              aria-label={`Aplicar contorno ${hex}`}
              aria-pressed={!border.mixed && border.value === hex}
              onClick={() => onApply({ style: { borderColor: hex } })}
            />
          ))}
        </div>
      </div>

      <div className="nx-batch-field">
        <div className="nx-batch-row-head">
          <label htmlFor={borderOpacityId} className="nx-batch-label">
            Opacidade do contorno
          </label>
          <span className="nx-batch-value">
            {borderOpacityDraft !== null
              ? `${borderOpacityDraft}%`
              : borderOpacity.mixed
                ? 'Misto'
                : `${borderOpacity.value ?? 100}%`}
          </span>
        </div>
        <BatchRangeInput
          id={borderOpacityId}
          min={0}
          max={100}
          step={1}
          className="nx-batch-range"
          value={borderOpacity.value ?? 100}
          onDraftChange={setBorderOpacityDraft}
          onCommit={(pct) => onApply({ style: { borderOpacity: pct / 100 } })}
        />
      </div>

      {radiusSupported && maxRadius > 0 && (
        <div className="nx-batch-field">
          <div className="nx-batch-row-head">
            <label htmlFor={radiusId} className="nx-batch-label">
              Raio dos cantos
            </label>
            <span className="nx-batch-value">
              {radiusDraft !== null
                ? `${radiusDraft} px`
                : radius.mixed
                  ? 'Misto'
                  : `${radius.value ?? DEFAULT_NODE_BORDER_RADIUS} px`}
            </span>
          </div>
          <BatchRangeInput
            id={radiusId}
            min={0}
            max={maxRadius}
            step={1}
            className="nx-batch-range"
            value={radius.value ?? DEFAULT_NODE_BORDER_RADIUS}
            onDraftChange={setRadiusDraft}
            onCommit={(nextRadius) => onApply({ style: { borderRadius: nextRadius } })}
          />
        </div>
      )}

      <hr className="nx-batch-divider" />

      <div className="nx-batch-field">
        <div className="nx-batch-row-head">
          <label htmlFor={titleFontId} className="nx-batch-label">
            Fonte do título
          </label>
          {titleFontState.mixed && <span className="nx-batch-mixed">Misto</span>}
        </div>
        <select
          id={titleFontId}
          className="nx-batch-select"
          value={titleFontState.mixed ? '__mixed__' : titleFontState.value ?? defaultCardTypography.titleFontId}
          onChange={(event) => {
            if (event.target.value === '__mixed__') return
            onApply({ typography: { titleFontId: event.target.value } })
          }}
        >
          {titleFontState.mixed && (
            <option value="__mixed__" disabled>
              Várias fontes
            </option>
          )}
          {noteFonts.map((font) => (
            <option key={font.id} value={font.id}>
              {font.label}
            </option>
          ))}
        </select>
      </div>

      <BatchFontSizeField
        label="Tamanho do título"
        mixed={titleSizeState.mixed}
        value={titleSizeState.value}
        onApply={(nextSize) => onApply({ typography: { titleFontSize: nextSize } })}
      />

      {bodyTypographySupported && (
        <>
          <div className="nx-batch-field">
            <div className="nx-batch-row-head">
              <label htmlFor={bodyFontId} className="nx-batch-label">
                {`Fonte d${bodyLabel === 'corpo' ? 'o' : 'a'} ${bodyLabel}`}
              </label>
              {bodyFontState.mixed && <span className="nx-batch-mixed">Misto</span>}
            </div>
            <select
              id={bodyFontId}
              className="nx-batch-select"
              value={bodyFontState.mixed ? '__mixed__' : bodyFontState.value ?? defaultCardTypography.bodyFontId}
              onChange={(event) => {
                if (event.target.value === '__mixed__') return
                onApply({ typography: { bodyFontId: event.target.value } })
              }}
            >
              {bodyFontState.mixed && (
                <option value="__mixed__" disabled>
                  Várias fontes
                </option>
              )}
              {noteFonts.map((font) => (
                <option key={font.id} value={font.id}>
                  {font.label}
                </option>
              ))}
            </select>
          </div>

          <BatchFontSizeField
            label={`Tamanho d${bodyLabel === 'corpo' ? 'o' : 'a'} ${bodyLabel}`}
            mixed={bodySizeState.mixed}
            value={bodySizeState.value}
            onApply={(nextSize) => onApply({ typography: { bodyFontSize: nextSize } })}
          />
        </>
      )}

      {titleMarksSupported && (
        <fieldset className="nx-batch-field">
          <div className="nx-batch-row-head">
            <legend className="nx-batch-label">Estilo do título</legend>
            {(markStates.bold.mixed || markStates.italic.mixed || markStates.strike.mixed) && (
              <span className="nx-batch-mixed">Misto</span>
            )}
          </div>
          <div className="nx-batch-grid nx-batch-grid-3" role="group" aria-label="Estilo do título em lote">
            {(
              [
                { mark: 'bold', label: 'Negrito', Icon: Bold },
                { mark: 'italic', label: 'Itálico', Icon: Italic },
                { mark: 'strike', label: 'Riscado', Icon: Strikethrough },
              ] as const
            ).map(({ mark, label, Icon }) => {
              const state = markStates[mark]
              const ariaPressed: boolean | 'mixed' = state.mixed ? 'mixed' : Boolean(state.value)
              const nextEnabled = state.mixed ? true : !state.value
              return (
                <button
                  key={mark}
                  type="button"
                  className="nx-batch-option-btn"
                  aria-label={label}
                  aria-pressed={ariaPressed}
                  onClick={() => onApply({ titleMarkToggle: { mark, enabled: nextEnabled } })}
                >
                  <Icon size={13} strokeWidth={1.75} aria-hidden="true" />
                  <span>{label}</span>
                </button>
              )
            })}
          </div>
        </fieldset>
      )}

      {titleAlignmentSupported && (
        <fieldset className="nx-batch-field">
          <div className="nx-batch-row-head">
            <legend className="nx-batch-label">Alinhamento do título</legend>
            {titleAlignmentState.mixed && <span className="nx-batch-mixed">Misto</span>}
          </div>
          <div className="nx-batch-grid nx-batch-grid-3" role="group" aria-label="Alinhamento do título em lote">
            {(
              [
                { value: 'left', label: 'Esquerda', ariaLabel: 'Alinhar título à esquerda', Icon: AlignLeft },
                { value: 'center', label: 'Centro', ariaLabel: 'Centralizar título', Icon: AlignCenter },
                { value: 'right', label: 'Direita', ariaLabel: 'Alinhar título à direita', Icon: AlignRight },
              ] as const
            ).map(({ value, label, ariaLabel, Icon }) => (
              <button
                key={value}
                type="button"
                className="nx-batch-option-btn"
                aria-label={ariaLabel}
                aria-pressed={!titleAlignmentState.mixed && titleAlignmentState.value === value}
                onClick={() => onApply({ titleAlignment: value })}
              >
                <Icon size={13} strokeWidth={1.75} aria-hidden="true" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </fieldset>
      )}

      <button
        type="button"
        className="nx-batch-reset-btn"
        onClick={() => onApply({ resetStyle: true })}
      >
        <RotateCcw size={13} strokeWidth={1.5} aria-hidden="true" />
        <span>Restaurar aparência padrão</span>
      </button>
    </aside>
  )
}

export type EdgeBatchPanelProps = {
  edges: EdgeRecord[]
  onApply: (patch: EdgeStyleBatchPatch) => void
  onClose: () => void
}

export function EdgeBatchStylePanel({
  edges,
  onApply,
  onClose,
}: EdgeBatchPanelProps) {
  const headingId = useId()
  const widthId = useId()
  const opacityId = useId()
  const labelFontId = useId()
  const labelSizeId = useId()
  const hexId = useId()

  const colorState = sharedValue(edges.map((e) => e.color.toUpperCase()))
  const widthState = sharedValue(edges.map((e) => e.strokeWidth ?? DEFAULT_EDGE_STROKE_WIDTH))
  const opacityState = sharedValue(
    edges.map((e) => Math.round(normalizeEdgeStrokeOpacity(e.strokeOpacity ?? DEFAULT_EDGE_STROKE_OPACITY) * 100)),
  )
  const finishState = sharedValue(
    edges.map((e) => normalizeEdgeStrokeFinish(e.strokeFinish ?? DEFAULT_EDGE_STROKE_FINISH)),
  )
  const labelFontState = sharedValue(
    edges.map((e) => normalizeEdgeLabelTypography(e.labelTypography).fontId),
  )
  const labelSizeState = sharedValue(
    edges.map((e) => normalizeEdgeLabelTypography(e.labelTypography).fontSize),
  )
  const labelBoldState = sharedValue(
    edges.map((e) => normalizeEdgeLabelTypography(e.labelTypography).marks.includes('bold')),
  )
  const labelItalicState = sharedValue(
    edges.map((e) => normalizeEdgeLabelTypography(e.labelTypography).marks.includes('italic')),
  )
  const labelStrikeState = sharedValue(
    edges.map((e) => normalizeEdgeLabelTypography(e.labelTypography).marks.includes('strike')),
  )
  const pathState = sharedValue(edges.map((e) => e.path))
  const directionState = sharedValue(edges.map((e) => e.direction))
  const patternState = sharedValue(edges.map((e) => e.strokePattern ?? DEFAULT_EDGE_STROKE_PATTERN))

  const [hexDraft, setHexDraft] = useState('')
  const [widthDraft, setWidthDraft] = useState<number | null>(null)
  const [opacityDraft, setOpacityDraft] = useState<number | null>(null)
  const [labelSizeDraft, setLabelSizeDraft] = useState('')

  const toggleBatchLabelMark = (mark: TitleMark, allEnabled: boolean) => {
    onApply({ labelMarkToggle: { mark, enabled: !allEnabled } })
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
      event.preventDefault()
      event.stopPropagation()
      onClose()
    }
  }

  return (
    <aside
      className="nx-batch-panel"
      aria-labelledby={headingId}
      data-testid="edge-batch-panel"
      onKeyDown={handleKeyDown}
    >
      <header className="nx-batch-header">
        <div>
          <h2 id={headingId} className="nx-batch-title">
            Conexões em lote
          </h2>
          <p className="nx-batch-subtitle">{edges.length} conexões selecionadas</p>
        </div>
        <button
          type="button"
          className="nx-batch-icon-btn"
          aria-label="Fechar conexões em lote"
          onClick={onClose}
        >
          <X size={16} strokeWidth={1.5} aria-hidden="true" />
        </button>
      </header>

      <div className="nx-batch-field">
        <div className="nx-batch-row-head">
          <label htmlFor={hexId} className="nx-batch-label">
            Cor
          </label>
          {colorState.mixed && <span className="nx-batch-mixed">Misto</span>}
        </div>
        <div className="nx-batch-swatches" role="group" aria-label="Cor das conexões em lote">
          {EDGE_COLOR_SWATCHES.map((hex) => (
            <button
              key={hex}
              type="button"
              className="nx-batch-swatch"
              style={{ backgroundColor: hex }}
              aria-label={`Aplicar cor ${hex} às conexões`}
              aria-pressed={!colorState.mixed && colorState.value === hex}
              onClick={() => onApply({ color: hex })}
            />
          ))}
        </div>
        <div className="nx-batch-hex-row">
          <input
            id={hexId}
            type="text"
            className="nx-batch-input"
            placeholder={colorState.mixed ? 'Vários (#RRGGBB)' : colorState.value ?? '#878783'}
            value={hexDraft}
            maxLength={7}
            spellCheck={false}
            onChange={(event) => setHexDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                const normalized = normalizeHexColor(hexDraft)
                if (normalized) {
                  event.preventDefault()
                  onApply({ color: normalized })
                  setHexDraft('')
                }
              }
            }}
          />
          <button
            type="button"
            className="nx-batch-apply-btn"
            onClick={() => {
              const normalized = normalizeHexColor(hexDraft)
              if (normalized) {
                onApply({ color: normalized })
                setHexDraft('')
              }
            }}
          >
            Aplicar
          </button>
        </div>
      </div>

      <fieldset className="nx-batch-field">
        <div className="nx-batch-row-head">
          <legend className="nx-batch-label">Direção</legend>
          {directionState.mixed && <span className="nx-batch-mixed">Misto</span>}
        </div>
        <div className="nx-batch-grid" role="group" aria-label="Direção em lote">
          {(
            [
              { value: 'none', label: 'Sem seta', Icon: Minus },
              { value: 'forward', label: 'Destino', Icon: ArrowRight },
              { value: 'reverse', label: 'Origem', Icon: ArrowLeft },
              { value: 'both', label: 'Ambas', Icon: ArrowLeftRight },
            ] as const
          ).map(({ value, label, Icon }) => (
            <button
              key={value}
              type="button"
              className="nx-batch-option-btn"
              aria-pressed={!directionState.mixed && directionState.value === value}
              onClick={() => onApply({ direction: value })}
            >
              <Icon size={14} strokeWidth={1.5} aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="nx-batch-field">
        <div className="nx-batch-row-head">
          <legend className="nx-batch-label">Trajeto</legend>
          {pathState.mixed && <span className="nx-batch-mixed">Misto</span>}
        </div>
        <div className="nx-batch-grid" role="group" aria-label="Trajeto em lote">
          {(
            [
              { value: 'rounded', label: 'Arred.' },
              { value: 'orthogonal', label: 'Reto' },
              { value: 'straight', label: 'Reta' },
              { value: 'bezier', label: 'Bézier' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.value}
              type="button"
              className="nx-batch-option-btn"
              aria-pressed={!pathState.mixed && pathState.value === opt.value}
              onClick={() => onApply({ path: opt.value })}
            >
              <span>{opt.label}</span>
            </button>
          ))}
        </div>
      </fieldset>

      <div className="nx-batch-field">
        <div className="nx-batch-row-head">
          <label htmlFor={widthId} className="nx-batch-label">
            Espessura
          </label>
          <span className="nx-batch-value">
            {widthDraft !== null
              ? `${widthDraft} px`
              : widthState.mixed
                ? 'Misto'
                : `${widthState.value ?? DEFAULT_EDGE_STROKE_WIDTH} px`}
          </span>
        </div>
        <BatchRangeInput
          id={widthId}
          min={MIN_EDGE_STROKE_WIDTH}
          max={MAX_EDGE_STROKE_WIDTH}
          step={0.5}
          className="nx-batch-range"
          value={widthState.value ?? DEFAULT_EDGE_STROKE_WIDTH}
          onDraftChange={setWidthDraft}
          onCommit={(nextWidth) => onApply({ strokeWidth: nextWidth })}
        />
      </div>

      <fieldset className="nx-batch-field">
        <div className="nx-batch-row-head">
          <legend className="nx-batch-label">Padrão do traço</legend>
          {patternState.mixed && <span className="nx-batch-mixed">Misto</span>}
        </div>
        <div className="nx-batch-grid nx-batch-grid-3" role="group" aria-label="Padrão do traço em lote">
          {(
            [
              { value: 'solid', label: 'Contínuo' },
              { value: 'dashed', label: 'Tracejado' },
              { value: 'dotted', label: 'Pontilhado' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.value}
              type="button"
              className="nx-batch-option-btn"
              aria-pressed={!patternState.mixed && patternState.value === opt.value}
              onClick={() => onApply({ strokePattern: opt.value })}
            >
              <span>{opt.label}</span>
            </button>
          ))}
        </div>
      </fieldset>

      <div className="nx-batch-field">
        <div className="nx-batch-row-head">
          <label htmlFor={opacityId} className="nx-batch-label">
            Opacidade do traço
          </label>
          <span className="nx-batch-value">
            {opacityDraft !== null
              ? `${opacityDraft}%`
              : opacityState.mixed
                ? 'Misto'
                : `${opacityState.value ?? 100}%`}
          </span>
        </div>
        <BatchRangeInput
          id={opacityId}
          min={0}
          max={100}
          step={5}
          className="nx-batch-range"
          value={opacityState.value ?? 100}
          onDraftChange={setOpacityDraft}
          onCommit={(nextPercent) => onApply({ strokeOpacity: nextPercent / 100 })}
        />
      </div>

      <fieldset className="nx-batch-field">
        <div className="nx-batch-row-head">
          <legend className="nx-batch-label">Acabamento</legend>
          {finishState.mixed && <span className="nx-batch-mixed">Misto</span>}
        </div>
        <div className="nx-batch-grid" role="group" aria-label="Acabamento em lote">
          {(
            [
              { value: 'clean', label: 'Convencional' },
              { value: 'hand-drawn', label: 'Desenhado' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.value}
              type="button"
              className="nx-batch-option-btn"
              aria-pressed={!finishState.mixed && finishState.value === opt.value}
              onClick={() => onApply({ strokeFinish: opt.value })}
            >
              <span>{opt.label}</span>
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="nx-batch-field">
        <div className="nx-batch-row-head">
          <legend className="nx-batch-label">Tipografia do rótulo</legend>
          {(labelFontState.mixed ||
            labelSizeState.mixed ||
            labelBoldState.mixed ||
            labelItalicState.mixed ||
            labelStrikeState.mixed) && <span className="nx-batch-mixed">Misto</span>}
        </div>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <select
            id={labelFontId}
            aria-label="Fonte do rótulo em lote"
            className="nx-batch-input"
            value={labelFontState.mixed ? '' : (labelFontState.value ?? DEFAULT_EDGE_LABEL_FONT_ID)}
            onChange={(event) => {
              if (event.target.value) {
                onApply({ labelTypography: { fontId: event.target.value } })
              }
            }}
          >
            {labelFontState.mixed && <option value="">Várias fontes…</option>}
            {noteFonts.map((font) => (
              <option key={font.id} value={font.id}>
                {font.label}
              </option>
            ))}
          </select>
          <input
            id={labelSizeId}
            type="number"
            min={NOTE_FONT_SIZE_MIN}
            max={NOTE_FONT_SIZE_MAX}
            aria-label="Tamanho do rótulo em lote"
            className="nx-batch-input"
            style={{ width: '68px', flexShrink: 0 }}
            placeholder={labelSizeState.mixed ? 'Misto' : String(labelSizeState.value ?? DEFAULT_EDGE_LABEL_FONT_SIZE)}
            value={labelSizeDraft}
            onChange={(event) => setLabelSizeDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                const parsed = Number.parseInt(labelSizeDraft, 10)
                if (Number.isFinite(parsed)) {
                  event.preventDefault()
                  const clamped = Math.min(NOTE_FONT_SIZE_MAX, Math.max(NOTE_FONT_SIZE_MIN, parsed))
                  onApply({ labelTypography: { fontSize: clamped } })
                  setLabelSizeDraft('')
                }
              }
            }}
            onBlur={() => {
              const parsed = Number.parseInt(labelSizeDraft, 10)
              if (Number.isFinite(parsed)) {
                const clamped = Math.min(NOTE_FONT_SIZE_MAX, Math.max(NOTE_FONT_SIZE_MIN, parsed))
                onApply({ labelTypography: { fontSize: clamped } })
                setLabelSizeDraft('')
              }
            }}
          />
        </div>
        <div
          className="nx-batch-grid nx-batch-grid-3"
          role="group"
          aria-label="Formatação do rótulo em lote"
          style={{ marginTop: '6px' }}
        >
          <button
            type="button"
            className="nx-batch-option-btn"
            aria-label="Negrito no rótulo em lote"
            aria-pressed={!labelBoldState.mixed && Boolean(labelBoldState.value)}
            onClick={() => toggleBatchLabelMark('bold', !labelBoldState.mixed && Boolean(labelBoldState.value))}
          >
            <Bold size={14} strokeWidth={1.75} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="nx-batch-option-btn"
            aria-label="Itálico no rótulo em lote"
            aria-pressed={!labelItalicState.mixed && Boolean(labelItalicState.value)}
            onClick={() => toggleBatchLabelMark('italic', !labelItalicState.mixed && Boolean(labelItalicState.value))}
          >
            <Italic size={14} strokeWidth={1.75} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="nx-batch-option-btn"
            aria-label="Riscado no rótulo em lote"
            aria-pressed={!labelStrikeState.mixed && Boolean(labelStrikeState.value)}
            onClick={() => toggleBatchLabelMark('strike', !labelStrikeState.mixed && Boolean(labelStrikeState.value))}
          >
            <Strikethrough size={14} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      </fieldset>
    </aside>
  )
}
