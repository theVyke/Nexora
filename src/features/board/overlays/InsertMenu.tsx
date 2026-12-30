import { useEffect, useRef, useState } from 'react'
import { ChevronRight, Circle, Image, Layers, Link2, Shapes, Square, Triangle, Type } from 'lucide-react'
import type { Position } from '../../../core/domain/canvas'

export type InsertMenuAction = 'text' | 'image' | 'shape:rectangle' | 'shape:triangle' | 'shape:circle' | 'subcanvas' | 'reference' | 'card-link'

type InsertMenuProps = {
  anchor: Position
  onSelect: (action: InsertMenuAction) => void
  onClose: () => void
}

const MENU_WIDTH = 248
const MENU_HEIGHT = 272
const SHAPE_FLYOUT_WIDTH = 154
const EDGE_MARGIN = 12

export function InsertMenu({ anchor, onSelect, onClose }: InsertMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null)
  const firstButtonRef = useRef<HTMLButtonElement>(null)
  const firstShapeRef = useRef<HTMLButtonElement>(null)
  const [shapeOpen, setShapeOpen] = useState(false)

  const clampedLeft = Math.max(
    EDGE_MARGIN,
    Math.min(anchor.x, window.innerWidth - MENU_WIDTH - EDGE_MARGIN),
  )
  const clampedTop = Math.max(
    EDGE_MARGIN,
    Math.min(anchor.y, window.innerHeight - MENU_HEIGHT - (window.innerWidth <= 700 ? 144 : 92)),
  )
  const menuLeft = Math.min(clampedLeft + 8, window.innerWidth - MENU_WIDTH - EDGE_MARGIN)
  const shapeFlyoutSide = menuLeft + MENU_WIDTH + SHAPE_FLYOUT_WIDTH + EDGE_MARGIN <= window.innerWidth
    ? 'right' : 'left'

  useEffect(() => {
    firstButtonRef.current?.focus()
  }, [])

  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        onClose()
      }
    }
    window.addEventListener('pointerdown', handlePointerDown, true)
    return () => window.removeEventListener('pointerdown', handlePointerDown, true)
  }, [onClose])

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onClose()
      return
    }

    const buttons = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [],
    )
    if (buttons.length === 0) {
      return
    }
    const currentIndex = buttons.findIndex((btn) => btn === document.activeElement)

    if (event.key === 'ArrowDown') {
      event.preventDefault()
      const next = buttons[(currentIndex + 1 + buttons.length) % buttons.length]
      next?.focus()
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      const prev = buttons[(currentIndex - 1 + buttons.length) % buttons.length]
      prev?.focus()
    } else if (event.key === 'Home') {
      event.preventDefault()
      buttons[0]?.focus()
    } else if (event.key === 'End') {
      event.preventDefault()
      buttons[buttons.length - 1]?.focus()
    }
  }

  return (
    <>
    <span aria-hidden="true" className="nexora-insert-anchor" style={{ left: anchor.x, top: anchor.y }} />
    <div
      ref={menuRef}
      role="menu"
      aria-label="Inserir no canvas"
      data-testid="insert-menu"
      className="nexora-insert-menu"
      style={{ left: menuLeft, top: clampedTop }}
      onKeyDown={handleKeyDown}
    >
      <div className="nexora-insert-menu-header">Inserir no canvas</div>

      <button
        ref={firstButtonRef}
        type="button"
        role="menuitem"
        className="nexora-insert-item"
        onClick={() => onSelect('text')}
      >
        <span className="nexora-insert-item-left">
          <Type size={16} strokeWidth={1.5} aria-hidden="true" />
          <span>Texto</span>
        </span>
      </button>

      <button
        type="button"
        role="menuitem"
        className="nexora-insert-item"
        onClick={() => onSelect('image')}
      >
        <span className="nexora-insert-item-left">
          <Image size={16} strokeWidth={1.5} aria-hidden="true" />
          <span>Imagem</span>
        </span>
      </button>

      <div className="nexora-insert-shape-group" data-open={shapeOpen} data-side={shapeFlyoutSide} onMouseEnter={() => setShapeOpen(true)}
        onMouseLeave={() => setShapeOpen(false)}>
        <button
          type="button"
          role="menuitem"
          aria-haspopup="true"
          aria-expanded={shapeOpen}
          className="nexora-insert-item"
          onFocus={() => setShapeOpen(true)}
          onClick={() => { setShapeOpen(true); firstShapeRef.current?.focus() }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowRight') {
              event.preventDefault()
              event.stopPropagation()
              setShapeOpen(true)
              requestAnimationFrame(() => firstShapeRef.current?.focus())
            }
          }}
        >
          <span className="nexora-insert-item-left">
            <Shapes size={16} strokeWidth={1.5} aria-hidden="true" />
            <span>Forma</span>
          </span>
          <ChevronRight size={14} strokeWidth={1.5} aria-hidden="true" />
        </button>
        {shapeOpen && <div className="nexora-insert-shape-options" data-side={shapeFlyoutSide} role="group" aria-label="Tipos de forma">
          <button ref={firstShapeRef} type="button" role="menuitem" aria-label="Quadrado" title="Quadrado"
            onClick={() => onSelect('shape:rectangle')}><Square size={18} strokeWidth={1.5} aria-hidden="true" /></button>
          <button type="button" role="menuitem" aria-label="Triângulo" title="Triângulo"
            onClick={() => onSelect('shape:triangle')}><Triangle size={18} strokeWidth={1.5} aria-hidden="true" /></button>
          <button type="button" role="menuitem" aria-label="Círculo" title="Círculo"
            onClick={() => onSelect('shape:circle')}><Circle size={18} strokeWidth={1.5} aria-hidden="true" /></button>
        </div>}
      </div>

      <button
        type="button"
        role="menuitem"
        className="nexora-insert-item"
        onClick={() => onSelect('subcanvas')}
      >
        <span className="nexora-insert-item-left">
          <Layers size={16} strokeWidth={1.5} aria-hidden="true" />
          <span>Criar subcanvas</span>
        </span>
      </button>

      <button
        type="button"
        role="menuitem"
        className="nexora-insert-item"
        onClick={() => onSelect('reference')}
      >
        <span className="nexora-insert-item-left">
          <Link2 size={16} strokeWidth={1.5} aria-hidden="true" />
          <span>Vincular canvas</span>
        </span>
      </button>

      <button
        type="button"
        role="menuitem"
        className="nexora-insert-item"
        onClick={() => onSelect('card-link')}
      >
        <span className="nexora-insert-item-left">
          <Link2 size={16} strokeWidth={1.5} aria-hidden="true" />
          <span>Cartão de vínculo</span>
        </span>
      </button>
    </div>
    </>
  )
}
