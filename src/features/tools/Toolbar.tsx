import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'
import {
  Ellipsis,
  Image as ImageIcon,
  MousePointer2,
  Shapes,
  Type,
  Waypoints,
} from 'lucide-react'
import grabCursor from '../../assets/cursors/grab.svg'
import './Toolbar.css'

export type Tool = 'select' | 'pan' | 'text' | 'image' | 'shape' | 'connect' | 'subcanvas' | 'reference'

export interface ToolbarProps {
  tool: Tool
  onTool: (tool: Tool) => void
}

type ToolbarButtonId = 'select' | 'pan' | 'text' | 'image' | 'shape' | 'connect' | 'more'
type CollapsibleToolId = 'image' | 'shape'

interface ToolbarButtonDescriptor {
  id: ToolbarButtonId
  group: 'nav' | 'insert' | 'action'
  label: string
  tooltip: string
  icon: ReactNode
  tool?: Tool
}

interface MenuItemDescriptor {
  id: string
  label: string
  tooltip: string
  icon: ReactNode
  tool?: Tool
  section: 'primary' | 'collapsed'
}

const COLLAPSE_SHAPE_WIDTH = 500
const COLLAPSE_IMAGE_WIDTH = 440

function SubcanvasIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <rect x="7" y="7" width="6" height="5" rx="1" />
      <path d="M13 15h4" />
      <path d="M15 13v4" />
    </svg>
  )
}

function ReferenceIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="3" width="18" height="18" rx="2" strokeDasharray="3 3" />
      <path d="M9 15L15 9" />
      <path d="M10 9h5v5" />
    </svg>
  )
}

function getViewportWidth(): number {
  return typeof window === 'undefined' ? 1440 : window.innerWidth
}

function getCollapsedIds(width: number): Set<CollapsibleToolId> {
  const collapsed = new Set<CollapsibleToolId>()
  if (width <= COLLAPSE_SHAPE_WIDTH) {
    collapsed.add('shape')
  }
  if (width <= COLLAPSE_IMAGE_WIDTH) {
    collapsed.add('image')
  }
  return collapsed
}

export function Toolbar({ tool, onTool }: ToolbarProps) {
  const menuId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRefs = useRef<Partial<Record<ToolbarButtonId, HTMLButtonElement | null>>>({})
  const menuItemRefs = useRef<Array<HTMLButtonElement | null>>([])

  const [menuOpen, setMenuOpen] = useState(false)
  const [focusedButtonId, setFocusedButtonId] = useState<ToolbarButtonId>('select')
  const [viewportWidth, setViewportWidth] = useState<number>(getViewportWidth)

  useEffect(() => {
    if (typeof window === 'undefined') {
      return
    }
    const handleResize = () => {
      setViewportWidth(window.innerWidth)
    }
    window.addEventListener('resize', handleResize)
    return () => {
      window.removeEventListener('resize', handleResize)
    }
  }, [])

  const collapsedIds = useMemo(() => getCollapsedIds(viewportWidth), [viewportWidth])

  const allButtons = useMemo<ToolbarButtonDescriptor[]>(
    () => [
      {
        id: 'select',
        group: 'nav',
        label: 'Selecionar',
        tooltip: 'Selecionar',
        icon: <MousePointer2 size={18} strokeWidth={1.5} aria-hidden="true" />,
        tool: 'select',
      },
      {
        id: 'pan',
        group: 'nav',
        label: 'Mover vista',
        tooltip: 'Mover vista',
        icon: <img src={grabCursor} width={22} height={22} alt="" />,
        tool: 'pan',
      },
      {
        id: 'text',
        group: 'insert',
        label: 'Texto',
        tooltip: 'Texto',
        icon: <Type size={18} strokeWidth={1.5} aria-hidden="true" />,
        tool: 'text',
      },
      {
        id: 'image',
        group: 'insert',
        label: 'Imagem',
        tooltip: 'Imagem',
        icon: <ImageIcon size={18} strokeWidth={1.5} aria-hidden="true" />,
        tool: 'image',
      },
      {
        id: 'shape',
        group: 'insert',
        label: 'Forma',
        tooltip: 'Forma',
        icon: <Shapes size={18} strokeWidth={1.5} aria-hidden="true" />,
        tool: 'shape',
      },
      {
        id: 'connect',
        group: 'action',
        label: 'Conectar',
        tooltip: 'Conectar',
        icon: <Waypoints size={18} strokeWidth={1.5} aria-hidden="true" />,
        tool: 'connect',
      },
      {
        id: 'more',
        group: 'action',
        label:
          tool === 'subcanvas'
            ? 'Mais — Criar subcanvas ativo'
            : tool === 'reference'
              ? 'Mais — Vincular canvas ativo'
              : tool === 'image' && collapsedIds.has('image')
                ? 'Mais — Imagem ativa'
                : tool === 'shape' && collapsedIds.has('shape')
                  ? 'Mais — Forma ativa'
                  : 'Mais',
        tooltip:
          tool === 'subcanvas'
            ? 'Mais (Criar subcanvas)'
            : tool === 'reference'
              ? 'Mais (Vincular canvas)'
              : tool === 'image' && collapsedIds.has('image')
                ? 'Mais (Imagem)'
                : tool === 'shape' && collapsedIds.has('shape')
                  ? 'Mais (Forma)'
                  : 'Mais',
        icon:
          tool === 'subcanvas' ? (
            <SubcanvasIcon />
          ) : tool === 'reference' ? (
            <ReferenceIcon />
          ) : tool === 'image' && collapsedIds.has('image') ? (
            <ImageIcon size={18} strokeWidth={1.5} aria-hidden="true" />
          ) : tool === 'shape' && collapsedIds.has('shape') ? (
            <Shapes size={18} strokeWidth={1.5} aria-hidden="true" />
          ) : (
            <Ellipsis size={18} strokeWidth={1.5} aria-hidden="true" />
          ),
      },
    ],
    [collapsedIds, tool],
  )

  const visibleButtons = useMemo(
    () =>
      allButtons.filter((btn) => {
        if (btn.id === 'image' || btn.id === 'shape') {
          return !collapsedIds.has(btn.id)
        }
        return true
      }),
    [allButtons, collapsedIds],
  )

  const menuItems = useMemo<MenuItemDescriptor[]>(() => {
    const primary: MenuItemDescriptor[] = [
      {
        id: 'subcanvas',
        label: 'Criar subcanvas',
        tooltip: 'Criar subcanvas',
        icon: <SubcanvasIcon />,
        tool: 'subcanvas',
        section: 'primary',
      },
      {
        id: 'reference',
        label: 'Vincular canvas',
        tooltip: 'Vincular canvas',
        icon: <ReferenceIcon />,
        tool: 'reference',
        section: 'primary',
      },
    ]

    const collapsedOrder: CollapsibleToolId[] = ['image', 'shape']
    const collapsed: MenuItemDescriptor[] = []
    for (const id of collapsedOrder) {
      if (!collapsedIds.has(id)) {
        continue
      }
      const source = allButtons.find((btn) => btn.id === id)
      if (!source) {
        continue
      }
      collapsed.push({
        id: source.id,
        label: id === 'image' ? 'Imagem' : 'Forma',
        tooltip: source.tooltip,
        icon: source.icon,
        ...(source.tool !== undefined ? { tool: source.tool } : {}),
        section: 'collapsed',
      })
    }

    return [...primary, ...collapsed]
  }, [allButtons, collapsedIds])

  const effectiveFocusedId = useMemo<ToolbarButtonId>(() => {
    const stillVisible = visibleButtons.some((btn) => btn.id === focusedButtonId)
    return stillVisible ? focusedButtonId : 'select'
  }, [focusedButtonId, visibleButtons])

  const focusToolbarButton = useCallback((id: ToolbarButtonId) => {
    setFocusedButtonId(id)
    buttonRefs.current[id]?.focus()
  }, [])

  const closeMenu = useCallback(
    (restoreFocus: boolean) => {
      setMenuOpen(false)
      if (restoreFocus) {
        focusToolbarButton('more')
      }
    },
    [focusToolbarButton],
  )

  useEffect(() => {
    if (!menuOpen) {
      return
    }
    const handlePointerOutside = (event: globalThis.MouseEvent) => {
      const target = event.target
      if (target instanceof Node && rootRef.current && !rootRef.current.contains(target)) {
        setMenuOpen(false)
      }
    }
    const handleDocumentKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        closeMenu(true)
      }
    }
    document.addEventListener('mousedown', handlePointerOutside, true)
    document.addEventListener('keydown', handleDocumentKeyDown, true)
    return () => {
      document.removeEventListener('mousedown', handlePointerOutside, true)
      document.removeEventListener('keydown', handleDocumentKeyDown, true)
    }
  }, [closeMenu, menuOpen])

  const activateTool = useCallback(
    (nextTool: Tool) => {
      if (nextTool === tool && nextTool !== 'select') {
        onTool('select')
        return
      }
      onTool(nextTool)
    },
    [onTool, tool],
  )

  const handleButtonClick = useCallback(
    (btn: ToolbarButtonDescriptor) => {
      setFocusedButtonId(btn.id)
      if (btn.id === 'more') {
        setMenuOpen((prev) => !prev)
        return
      }
      if (menuOpen) {
        setMenuOpen(false)
      }
      if (btn.tool) {
        activateTool(btn.tool)
      }
    },
    [activateTool, menuOpen],
  )

  const handleToolbarKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      event.stopPropagation()
      const currentIndex = visibleButtons.findIndex((btn) => btn.id === effectiveFocusedId)
      const safeIndex = currentIndex >= 0 ? currentIndex : 0

      if (event.key === 'ArrowRight') {
        event.preventDefault()
        const nextBtn = visibleButtons[(safeIndex + 1) % visibleButtons.length]
        if (nextBtn) {
          focusToolbarButton(nextBtn.id)
        }
        return
      }

      if (event.key === 'ArrowLeft') {
        event.preventDefault()
        const prevIndex = (safeIndex - 1 + visibleButtons.length) % visibleButtons.length
        const prevBtn = visibleButtons[prevIndex]
        if (prevBtn) {
          focusToolbarButton(prevBtn.id)
        }
        return
      }

      if (event.key === 'Home') {
        event.preventDefault()
        const firstBtn = visibleButtons[0]
        if (firstBtn) {
          focusToolbarButton(firstBtn.id)
        }
        return
      }

      if (event.key === 'End') {
        event.preventDefault()
        const lastBtn = visibleButtons[visibleButtons.length - 1]
        if (lastBtn) {
          focusToolbarButton(lastBtn.id)
        }
        return
      }

      const activeBtn = visibleButtons[safeIndex]
      if (!activeBtn) {
        return
      }

      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        if (activeBtn.id === 'more') {
          const nextOpen = !menuOpen
          setMenuOpen(nextOpen)
          if (nextOpen) {
            queueMicrotask(() => {
              menuItemRefs.current[0]?.focus()
            })
          }
          return
        }
        handleButtonClick(activeBtn)
        return
      }

      if (event.key === 'ArrowDown' && activeBtn.id === 'more') {
        event.preventDefault()
        setMenuOpen(true)
        queueMicrotask(() => {
          menuItemRefs.current[0]?.focus()
        })
      }
    },
    [effectiveFocusedId, focusToolbarButton, handleButtonClick, menuOpen, visibleButtons],
  )

  const handleMenuItemClick = useCallback(
    (item: MenuItemDescriptor) => {
      if (!item.tool) {
        return
      }
      setMenuOpen(false)
      activateTool(item.tool)
    },
    [activateTool],
  )

  const handleMenuKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      event.stopPropagation()
      const total = menuItems.length
      if (total === 0) {
        return
      }
      const activeElement = document.activeElement
      const currentIndex = menuItemRefs.current.findIndex((el) => el === activeElement)
      const safeIndex = currentIndex >= 0 ? currentIndex : 0

      if (event.key === 'Escape') {
        event.preventDefault()
        closeMenu(true)
        return
      }

      if (event.key === 'Tab') {
        setMenuOpen(false)
        return
      }

      if (event.key === 'ArrowDown') {
        event.preventDefault()
        menuItemRefs.current[(safeIndex + 1) % total]?.focus()
        return
      }

      if (event.key === 'ArrowUp') {
        event.preventDefault()
        menuItemRefs.current[(safeIndex - 1 + total) % total]?.focus()
        return
      }

      if (event.key === 'Home') {
        event.preventDefault()
        menuItemRefs.current[0]?.focus()
        return
      }

      if (event.key === 'End') {
        event.preventDefault()
        menuItemRefs.current[total - 1]?.focus()
        return
      }

      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        const item = menuItems[safeIndex]
        if (item) {
          handleMenuItemClick(item)
        }
      }
    },
    [closeMenu, handleMenuItemClick, menuItems],
  )

  const stopCanvasPointer = useCallback((event: PointerEvent<HTMLDivElement> | MouseEvent<HTMLDivElement>) => {
    event.stopPropagation()
  }, [])

  const isMoreToolActive =
    tool === 'subcanvas' ||
    tool === 'reference' ||
    (tool === 'image' && collapsedIds.has('image')) ||
    (tool === 'shape' && collapsedIds.has('shape'))
  const hasCollapsedMenuItems = menuItems.some((item) => item.section === 'collapsed')

  return (
    <div
      ref={rootRef}
      className="nexora-toolbar-root nodrag nopan"
      onPointerDown={stopCanvasPointer}
      onMouseDown={stopCanvasPointer}
      onClick={stopCanvasPointer}
    >
      <div
        role="toolbar"
        aria-label="Ferramentas do canvas"
        aria-orientation="horizontal"
        className="nexora-toolbar"
        onKeyDown={handleToolbarKeyDown}
      >
        {visibleButtons.map((btn, index) => {
          const prevBtn = index > 0 ? visibleButtons[index - 1] : undefined
          const needsDivider = prevBtn !== undefined && prevBtn.group !== btn.group
          const isPressed = btn.tool !== undefined ? tool === btn.tool : undefined

          return (
            <div key={btn.id} style={{ display: 'contents' }}>
              {needsDivider ? (
                <span className="nexora-toolbar-divider" role="separator" aria-orientation="vertical" />
              ) : null}
              <button
                ref={(el) => {
                  buttonRefs.current[btn.id] = el
                }}
                type="button"
                className="nexora-toolbar-button"
                tabIndex={effectiveFocusedId === btn.id ? 0 : -1}
                aria-label={btn.label}
                title={btn.tooltip}
                {...(isPressed !== undefined ? { 'aria-pressed': isPressed } : {})}
                {...(btn.id === 'more'
                  ? {
                      'aria-haspopup': 'menu' as const,
                      'aria-expanded': menuOpen,
                      'aria-controls': menuId,
                      ...(isMoreToolActive ? { 'data-active': 'true' } : {}),
                    }
                  : {})}
                onFocus={() => setFocusedButtonId(btn.id)}
                onClick={() => handleButtonClick(btn)}
              >
                {btn.icon}
              </button>
            </div>
          )
        })}
      </div>

      {menuOpen ? (
        <div
          id={menuId}
          role="menu"
          aria-label="Mais ferramentas"
          className="nexora-toolbar-menu"
          onKeyDown={handleMenuKeyDown}
        >
          {menuItems.map((item, index) => {
            const prevItem = index > 0 ? menuItems[index - 1] : undefined
            const showMenuDivider =
              hasCollapsedMenuItems &&
              prevItem !== undefined &&
              prevItem.section === 'primary' &&
              item.section === 'collapsed'
            const isItemActive = item.tool !== undefined && tool === item.tool

            return (
              <div key={item.id} style={{ display: 'contents' }}>
                {showMenuDivider ? <div className="nexora-toolbar-menu-divider" role="separator" /> : null}
                <button
                  ref={(el) => {
                    menuItemRefs.current[index] = el
                  }}
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  className="nexora-toolbar-menuitem"
                  title={item.tooltip}
                  {...(isItemActive ? { 'data-active': 'true' } : {})}
                  onClick={() => handleMenuItemClick(item)}
                >
                  {item.icon}
                  <span>{item.label}</span>
                  {isItemActive ? <span className="nexora-toolbar-menuitem-indicator" aria-hidden="true" /> : null}
                </button>
              </div>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}
