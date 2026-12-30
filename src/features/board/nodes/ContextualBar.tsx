import { useEffect, useId, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpRight,
  ArrowUpToLine,
  ClipboardPaste,
  Copy,
  Crop,
  Eye,
  EyeOff,
  Layers,
  Maximize2,
  Paintbrush,
  Palette,
  Pencil,
  Pin,
  Scaling,
  SlidersHorizontal,
  Trash2,
  Type,
  Unlink,
  Waypoints,
} from 'lucide-react'
import type { NodeRecord } from '../../../core/domain/canvas'
import type { LayerOrderAction } from '../cardActions'
import { getResizeLimits } from '../resize'
import type { NodeInteractionCallbacks } from '../types'

export function ContextualBar({
  record,
  callbacks,
  showImageDetails,
  canZoomImage = true,
  canCropImage = true,
  isImageTextExpanded = false,
  onOpenImageZoom,
  onOpenImageCrop,
  onEditImage,
  onToggleImageDetails,
  onToggleImageTextExpanded,
}: {
  record: NodeRecord
  callbacks: NodeInteractionCallbacks
  showImageDetails?: boolean
  canZoomImage?: boolean
  canCropImage?: boolean
  isImageTextExpanded?: boolean
  onOpenImageZoom?: () => void
  onOpenImageCrop?: () => void
  onEditImage?: () => void
  onToggleImageDetails?: () => void
  onToggleImageTextExpanded?: () => void
}) {
  const [resizeOpen, setResizeOpen] = useState(false)
  const [layersOpen, setLayersOpen] = useState(false)
  const [widthDraft, setWidthDraft] = useState(() => String(Math.round(record.width)))
  const [heightDraft, setHeightDraft] = useState(() => String(Math.round(record.height)))
  const [changedAxis, setChangedAxis] = useState<'width' | 'height'>('width')

  const resizeBtnRef = useRef<HTMLButtonElement>(null)
  const layersBtnRef = useRef<HTMLButtonElement>(null)
  const layersMenuRef = useRef<HTMLDivElement>(null)
  const widthInputRef = useRef<HTMLInputElement>(null)

  const widthId = useId()
  const heightId = useId()
  const layersMenuId = useId()
  const limits = getResizeLimits(record)
  const extraHeight = limits.fixedExtraHeight ?? 0
  const aspectRatio =
    limits.aspectRatio ??
    (record.height - extraHeight > 0 ? record.width / (record.height - extraHeight) : 1)
  const isPropertiesOpen = callbacks.propertiesOpenNodeId === record.id

  useEffect(() => {
    setResizeOpen(false)
    setLayersOpen(false)
  }, [record.id])

  useEffect(() => {
    if (callbacks.resizingNodeId === record.id || isPropertiesOpen) {
      setResizeOpen(false)
      setLayersOpen(false)
    }
  }, [callbacks.resizingNodeId, record.id, isPropertiesOpen])

  useEffect(() => {
    if (!layersOpen) {
      return
    }
    const handleOutside = (event: MouseEvent) => {
      const target = event.target
      if (
        target instanceof Node &&
        layersMenuRef.current &&
        !layersMenuRef.current.contains(target) &&
        layersBtnRef.current &&
        !layersBtnRef.current.contains(target)
      ) {
        setLayersOpen(false)
      }
    }
    const frameId = window.requestAnimationFrame(() => {
      const firstEnabled = layersMenuRef.current?.querySelector<HTMLButtonElement>(
        'button[role="menuitem"]:not(:disabled)',
      )
      firstEnabled?.focus()
    })
    document.addEventListener('mousedown', handleOutside, true)
    return () => {
      window.cancelAnimationFrame(frameId)
      document.removeEventListener('mousedown', handleOutside, true)
    }
  }, [layersOpen])

  useEffect(() => {
    if (!resizeOpen) {
      return
    }
    setWidthDraft(String(Math.round(record.width)))
    setHeightDraft(String(Math.round(record.height)))
    setChangedAxis('width')
    const frameId = window.requestAnimationFrame(() => {
      widthInputRef.current?.focus()
      widthInputRef.current?.select()
    })
    return () => window.cancelAnimationFrame(frameId)
  }, [resizeOpen, record.width, record.height])

  const stop = (event: React.MouseEvent | React.PointerEvent) => {
    event.stopPropagation()
  }

  const handleToggleResize = () => {
    if (!resizeOpen) {
      callbacks.onCloseProperties()
      setLayersOpen(false)
    }
    setResizeOpen(!resizeOpen)
  }

  const handleToggleLayers = () => {
    if (!layersOpen) {
      setResizeOpen(false)
      callbacks.onCloseProperties()
    }
    setLayersOpen((prev) => !prev)
  }

  const handleLayerAction = (action: LayerOrderAction) => {
    callbacks.onReorderNodeLayer?.(record.id, action)
    setLayersOpen(false)
    layersBtnRef.current?.focus()
  }

  const handleLayersMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation()
    if (event.key === 'Escape') {
      event.preventDefault()
      setLayersOpen(false)
      layersBtnRef.current?.focus()
      return
    }
    if (event.key === 'Tab') {
      setLayersOpen(false)
      return
    }
    const items = Array.from(
      layersMenuRef.current?.querySelectorAll<HTMLButtonElement>(
        'button[role="menuitem"]:not(:disabled)',
      ) ?? [],
    )
    if (items.length === 0) {
      return
    }
    const activeIndex = items.indexOf(document.activeElement as HTMLButtonElement)
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      items[(activeIndex + 1 + items.length) % items.length]?.focus()
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      items[(activeIndex - 1 + items.length) % items.length]?.focus()
    } else if (event.key === 'Home') {
      event.preventDefault()
      items[0]?.focus()
    } else if (event.key === 'End') {
      event.preventDefault()
      items[items.length - 1]?.focus()
    }
  }

  const handleWidthChange = (value: string) => {
    setWidthDraft(value)
    setChangedAxis('width')
    if (limits.proportional) {
      const parsed = Number(value)
      if (Number.isFinite(parsed) && parsed > 0) {
        setHeightDraft(String(Math.round(parsed / aspectRatio) + extraHeight))
      }
    }
  }

  const handleHeightChange = (value: string) => {
    setHeightDraft(value)
    setChangedAxis('height')
    if (limits.proportional) {
      const parsed = Number(value)
      if (Number.isFinite(parsed) && parsed > extraHeight) {
        setWidthDraft(String(Math.round((parsed - extraHeight) * aspectRatio)))
      }
    }
  }

  const handleApplyResize = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    event.stopPropagation()
    const parsedWidth = Number(widthDraft)
    const parsedHeight = Number(heightDraft)
    const nextWidth = Number.isFinite(parsedWidth) && parsedWidth > 0 ? parsedWidth : record.width
    const nextHeight =
      Number.isFinite(parsedHeight) && parsedHeight > 0 ? parsedHeight : record.height
    callbacks.onApplyNumericResize(record.id, nextWidth, nextHeight, changedAxis)
    setResizeOpen(false)
    resizeBtnRef.current?.focus()
  }

  const resizeButton = (
    <button
      ref={resizeBtnRef}
      type="button"
      className="nexora-context-btn"
      data-active={resizeOpen ? 'true' : 'false'}
      aria-label="Redimensionar"
      aria-expanded={resizeOpen}
      aria-haspopup="dialog"
      title="Redimensionar"
      onClick={handleToggleResize}
    >
      <Scaling size={17} strokeWidth={1.5} />
    </button>
  )

  const propertiesButton = (
    <button
      type="button"
      className="nexora-context-btn"
      data-active={isPropertiesOpen ? 'true' : 'false'}
      aria-label="Propriedades"
      aria-pressed={isPropertiesOpen}
      title="Propriedades"
      onClick={() => {
        setResizeOpen(false)
        callbacks.onToggleProperties(record.id)
      }}
    >
      <SlidersHorizontal size={17} strokeWidth={1.5} />
    </button>
  )

  const layerBounds = callbacks.getNodeLayerBounds?.(record.id) ?? null
  const layersButton = callbacks.onReorderNodeLayer ? (
    <button
      ref={layersBtnRef}
      type="button"
      className="nexora-context-btn"
      data-active={layersOpen ? 'true' : 'false'}
      aria-label="Camadas"
      aria-haspopup="menu"
      aria-expanded={layersOpen}
      aria-controls={layersOpen ? layersMenuId : undefined}
      title="Ordem das camadas"
      onClick={handleToggleLayers}
    >
      <Layers size={17} strokeWidth={1.5} />
    </button>
  ) : null

  const canPasteStyle = Boolean(callbacks.hasCopiedStyle)
  const styleMatchesType =
    !callbacks.copiedStyleType || callbacks.copiedStyleType === record.type
  const styleActionButtons = (
    <>
      {callbacks.onCopyNodeStyle && (
        <button
          type="button"
          className="nexora-context-btn"
          aria-label="Copiar estilo"
          title="Copiar estilo"
          onClick={() => callbacks.onCopyNodeStyle?.(record.id)}
        >
          <Palette size={17} strokeWidth={1.5} />
        </button>
      )}
      {canPasteStyle && callbacks.onPasteNodeStyle && (
        <button
          type="button"
          className="nexora-context-btn"
          aria-label="Colar estilo"
          title={
            styleMatchesType
              ? 'Colar estilo'
              : 'Colar estilo (disponível apenas para cartões do mesmo tipo)'
          }
          onClick={() => callbacks.onPasteNodeStyle?.(record.id)}
        >
          <ClipboardPaste size={17} strokeWidth={1.5} />
        </button>
      )}
      {callbacks.onToggleStyleBrush && (
        <button
          type="button"
          className="nexora-context-btn"
          data-active={callbacks.styleBrushActive ? 'true' : 'false'}
          aria-label="Pincel de estilo"
          aria-pressed={Boolean(callbacks.styleBrushActive)}
          title="Pincel de estilo (clique em outro cartão do mesmo tipo)"
          onClick={() => callbacks.onToggleStyleBrush?.(record.id)}
        >
          <Paintbrush size={17} strokeWidth={1.5} />
        </button>
      )}
    </>
  )

  return (
    <div
      role="toolbar"
      aria-label="Ações do elemento selecionado"
      className="nexora-context-bar nodrag nopan"
      data-testid="contextual-bar"
      onMouseDown={stop}
      onPointerDown={stop}
      onClick={stop}
    >
      {record.type === 'image' && (
        <>
          <button
            type="button"
            className="nexora-context-btn"
            aria-label="Ampliar imagem"
            title="Ampliar imagem"
            disabled={!canZoomImage}
            onClick={onOpenImageZoom}
          >
            <Maximize2 size={17} strokeWidth={1.5} />
          </button>
          <button
            type="button"
            className="nexora-context-btn"
            aria-label="Editar detalhes da imagem"
            title="Editar detalhes da imagem"
            onClick={onEditImage}
          >
            <Pencil size={17} strokeWidth={1.5} />
          </button>
          <button
            type="button"
            className="nexora-context-btn"
            aria-label={showImageDetails ? 'Recolher detalhes' : 'Mostrar detalhes'}
            title={showImageDetails ? 'Recolher detalhes' : 'Mostrar detalhes'}
            onClick={onToggleImageDetails}
          >
            {showImageDetails ? <EyeOff size={18} strokeWidth={1.5} /> : <Eye size={18} strokeWidth={1.5} />}
          </button>
          {showImageDetails && (
            <button
              type="button"
              className="nexora-context-btn"
              data-active={isImageTextExpanded ? 'true' : 'false'}
              aria-label="Manter texto expandido"
              aria-pressed={Boolean(isImageTextExpanded)}
              title={isImageTextExpanded ? 'Voltar à altura automática' : 'Manter texto expandido'}
              onClick={onToggleImageTextExpanded}
            >
              <Pin size={17} strokeWidth={1.5} />
            </button>
          )}
          <button
            type="button"
            className="nexora-context-btn"
            aria-label="Recortar"
            title="Recortar"
            disabled={!canCropImage}
            onClick={onOpenImageCrop}
          >
            <Crop size={18} strokeWidth={1.5} />
          </button>
          {resizeButton}
          {layersButton}
          <button
            type="button"
            className="nexora-context-btn"
            aria-label="Duplicar cartão"
            title="Duplicar cartão (Ctrl+D)"
            onClick={() => callbacks.onDuplicateNode(record.id)}
          >
            <Copy size={17} strokeWidth={1.5} />
          </button>
          {propertiesButton}
          {styleActionButtons}
          <button
            type="button"
            className="nexora-context-btn"
            aria-label="Conectar"
            title="Conectar a outro elemento"
            onClick={() => callbacks.onStartConnectFromNode(record.id)}
          >
            <Waypoints size={17} strokeWidth={1.5} />
          </button>
          <span className="nexora-context-divider" aria-hidden="true" />
          <button
            type="button"
            className="nexora-context-btn"
            data-danger="true"
            aria-label="Excluir cartão"
            title="Excluir cartão (Delete)"
            onClick={() => callbacks.onDeleteNode(record.id)}
          >
            <Trash2 size={17} strokeWidth={1.5} />
          </button>
        </>
      )}

      {record.type === 'text' && (
        <>
          <button
            type="button"
            className="nexora-context-btn"
            aria-label="Editar nota"
            title="Editar nota (Enter)"
            onClick={() => callbacks.onStartEdit(record.id)}
          >
            <Pencil size={17} strokeWidth={1.5} />
          </button>
          <button
            type="button"
            className="nexora-context-btn"
            aria-label={
              record.data.presentation === 'note'
                ? 'Alternar para Texto livre'
                : 'Alternar para Nota estruturada'
            }
            title={
              record.data.presentation === 'note' ? 'Alternar para Texto livre' : 'Alternar para Nota'
            }
            onClick={() => callbacks.onTogglePresentation(record.id)}
          >
            <Type size={17} strokeWidth={1.5} />
          </button>
          {resizeButton}
          {layersButton}
          {propertiesButton}
          {styleActionButtons}
          <button
            type="button"
            className="nexora-context-btn"
            aria-label="Duplicar cartão"
            title="Duplicar cartão (Ctrl+D)"
            onClick={() => callbacks.onDuplicateNode(record.id)}
          >
            <Copy size={17} strokeWidth={1.5} />
          </button>
          <button
            type="button"
            className="nexora-context-btn"
            aria-label="Conectar"
            title="Conectar a outro elemento"
            onClick={() => callbacks.onStartConnectFromNode(record.id)}
          >
            <Waypoints size={17} strokeWidth={1.5} />
          </button>
          <span className="nexora-context-divider" aria-hidden="true" />
          <button
            type="button"
            className="nexora-context-btn"
            data-danger="true"
            aria-label="Excluir nota"
            title="Excluir nota"
            onClick={() => callbacks.onDeleteNode(record.id)}
          >
            <Trash2 size={17} strokeWidth={1.5} />
          </button>
        </>
      )}

      {record.type === 'shape' && (
        <>
          <button
            type="button"
            className="nexora-context-btn"
            aria-label="Editar texto da forma"
            title="Editar texto da forma"
            onClick={() => callbacks.onStartEdit(record.id)}
          >
            <Pencil size={17} strokeWidth={1.5} />
          </button>
          {resizeButton}
          {layersButton}
          {propertiesButton}
          {styleActionButtons}
          <button
            type="button"
            className="nexora-context-btn"
            aria-label="Duplicar cartão"
            title="Duplicar cartão (Ctrl+D)"
            onClick={() => callbacks.onDuplicateNode(record.id)}
          >
            <Copy size={17} strokeWidth={1.5} />
          </button>
          <button
            type="button"
            className="nexora-context-btn"
            aria-label="Conectar"
            title="Conectar a outro elemento"
            onClick={() => callbacks.onStartConnectFromNode(record.id)}
          >
            <Waypoints size={17} strokeWidth={1.5} />
          </button>
          <span className="nexora-context-divider" aria-hidden="true" />
          <button
            type="button"
            className="nexora-context-btn"
            data-danger="true"
            aria-label="Excluir forma"
            title="Excluir forma (Delete)"
            onClick={() => callbacks.onDeleteNode(record.id)}
          >
            <Trash2 size={17} strokeWidth={1.5} />
          </button>
        </>
      )}

      {record.type === 'subcanvas' && (
        <>
          <button
            type="button"
            className="nexora-context-btn"
            aria-label={`Abrir ${record.data.title}`}
            title="Abrir subcanvas (Enter)"
            onClick={() => callbacks.onNavigateTarget(record.data.targetCanvasId, record.id)}
          >
            <ArrowUpRight size={18} strokeWidth={1.5} />
          </button>
          {resizeButton}
          {layersButton}
          {propertiesButton}
          {styleActionButtons}
          <button
            type="button"
            className="nexora-context-btn"
            aria-label="Conectar"
            title="Conectar a outro elemento"
            onClick={() => callbacks.onStartConnectFromNode(record.id)}
          >
            <Waypoints size={17} strokeWidth={1.5} />
          </button>
          <span className="nexora-context-divider" aria-hidden="true" />
          <button
            type="button"
            className="nexora-context-btn"
            data-danger="true"
            aria-label="Excluir subcanvas"
            title="Excluir subcanvas"
            onClick={() => callbacks.onDeleteNode(record.id)}
          >
            <Trash2 size={17} strokeWidth={1.5} />
          </button>
        </>
      )}

      {record.type === 'reference' && (
        <>
          <button
            type="button"
            className="nexora-context-btn"
            aria-label={`Abrir ${record.data.title}`}
            title="Abrir destino (Enter)"
            onClick={() => callbacks.onNavigateTarget(record.data.targetCanvasId, record.id)}
          >
            <ArrowUpRight size={18} strokeWidth={1.5} />
          </button>
          {resizeButton}
          {layersButton}
          {propertiesButton}
          {styleActionButtons}
          <button
            type="button"
            className="nexora-context-btn"
            aria-label="Duplicar cartão"
            title="Duplicar cartão (Ctrl+D)"
            onClick={() => callbacks.onDuplicateNode(record.id)}
          >
            <Copy size={17} strokeWidth={1.5} />
          </button>
          <button
            type="button"
            className="nexora-context-btn"
            aria-label="Conectar"
            title="Conectar a outro elemento"
            onClick={() => callbacks.onStartConnectFromNode(record.id)}
          >
            <Waypoints size={17} strokeWidth={1.5} />
          </button>
          <span className="nexora-context-divider" aria-hidden="true" />
          <button
            type="button"
            className="nexora-context-btn"
            data-danger="true"
            aria-label="Remover vínculo"
            title="Remover vínculo"
            onClick={() => callbacks.onRequestRemoveReference(record.id)}
          >
            <Unlink size={17} strokeWidth={1.5} />
          </button>
        </>
      )}

      {layersOpen && (
        <div
          ref={layersMenuRef}
          id={layersMenuId}
          role="menu"
          aria-label="Ordem das camadas"
          className="nexora-layers-popover nodrag nopan nowheel"
          data-testid="layers-menu"
          onKeyDown={handleLayersMenuKeyDown}
        >
          <button
            type="button"
            role="menuitem"
            className="nexora-layers-item"
            disabled={layerBounds ? layerBounds.isTop : false}
            onClick={() => handleLayerAction('front')}
          >
            <ArrowUpToLine size={15} strokeWidth={1.5} aria-hidden="true" />
            <span>Para o topo</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="nexora-layers-item"
            disabled={layerBounds ? layerBounds.isTop : false}
            onClick={() => handleLayerAction('forward')}
          >
            <ArrowUp size={15} strokeWidth={1.5} aria-hidden="true" />
            <span>Para frente</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="nexora-layers-item"
            disabled={layerBounds ? layerBounds.isBottom : false}
            onClick={() => handleLayerAction('backward')}
          >
            <ArrowDown size={15} strokeWidth={1.5} aria-hidden="true" />
            <span>Para trás</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="nexora-layers-item"
            disabled={layerBounds ? layerBounds.isBottom : false}
            onClick={() => handleLayerAction('back')}
          >
            <ArrowDownToLine size={15} strokeWidth={1.5} aria-hidden="true" />
            <span>Para o fundo</span>
          </button>
        </div>
      )}

      {resizeOpen && (
        <form
          role="dialog"
          aria-label="Dimensões do cartão"
          className="nexora-resize-popover nodrag nopan nowheel"
          autoComplete="off"
          onSubmit={handleApplyResize}
          onKeyDown={(event) => {
            event.stopPropagation()
            if (event.key === 'Escape') {
              event.preventDefault()
              setResizeOpen(false)
              resizeBtnRef.current?.focus()
            }
          }}
        >
          <div className="nexora-resize-fields">
            <label className="nexora-resize-field" htmlFor={widthId}>
              <span className="nexora-resize-label">Largura</span>
              <input
                ref={widthInputRef}
                id={widthId}
                type="number"
                min={limits.minWidth}
                step={1}
                inputMode="numeric"
                className="nexora-resize-input"
                value={widthDraft}
                onChange={(event) => handleWidthChange(event.target.value)}
              />
            </label>
            <label className="nexora-resize-field" htmlFor={heightId}>
              <span className="nexora-resize-label">Altura</span>
              <input
                id={heightId}
                type="number"
                min={limits.minHeight}
                step={1}
                inputMode="numeric"
                className="nexora-resize-input"
                value={heightDraft}
                onChange={(event) => handleHeightChange(event.target.value)}
              />
            </label>
          </div>
          <button type="submit" className="nexora-resize-apply">
            Aplicar
          </button>
        </form>
      )}
    </div>
  )
}
