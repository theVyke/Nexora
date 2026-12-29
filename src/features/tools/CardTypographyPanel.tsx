import { useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { ChevronRight } from 'lucide-react'
import {
  defaultCardTypography,
  noteFonts,
  noteFontSizes,
  type CardTypography,
} from '../../core/domain/noteFonts'
import './NoteEditor.css'

export type TypographyField = keyof CardTypography

interface Props {
  value?: CardTypography | undefined
  field: TypographyField | null
  onFieldChange: (field: TypographyField | null) => void
  onChange: (value: CardTypography) => void
  bodyLabel?: string | undefined
  titleOnly?: boolean
  inline?: boolean
}

export function CardTypographyPanel({
  value = defaultCardTypography,
  field,
  onFieldChange,
  onChange,
  bodyLabel = 'Corpo',
  titleOnly = false,
  inline = false,
}: Props) {
  const panel = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const labels = {
    titleFontId: 'Fonte do título',
    bodyFontId: `Fonte d${bodyLabel === 'Corpo' ? 'o' : 'a'} ${bodyLabel.toLowerCase()}`,
    titleFontSize: 'Tamanho do título',
    bodyFontSize: `Tamanho d${bodyLabel === 'Corpo' ? 'o' : 'a'} ${bodyLabel.toLowerCase()}`,
  }
  const size = field === 'titleFontSize' || field === 'bodyFontSize'
  const activeSize = size ? value[field] : undefined
  const options: { value: string | number | undefined; label: string; family?: string }[] = size
    ? [
        { value: undefined, label: 'Padrão' },
        ...[...new Set([...noteFontSizes, ...(activeSize === undefined ? [] : [activeSize])])]
          .sort((first, second) => first - second)
          .map((value) => ({ value, label: `${value} px` })),
      ]
    : noteFonts.map(({ id, label, family }) => ({ value: id, label, family }))

  useLayoutEffect(() => {
    panel.current?.querySelector<HTMLButtonElement>('button')?.focus()
  }, [])

  useLayoutEffect(() => {
    const menu = panel.current
    const submenu = list.current
    if (!field || !menu || !submenu) return

    const position = () => {
      const anchor = menu.getBoundingClientRect()
      const width = submenu.getBoundingClientRect().width
      const left = anchor.right + width + 8 > window.innerWidth && anchor.left >= width + 8
      submenu.dataset.side = left ? 'left' : 'right'
      if (inline) {
        submenu.style.left = `${Math.max(4, Math.min(window.innerWidth - width - 4, left ? anchor.left - width - 4 : anchor.right + 4))}px`
        submenu.style.top = `${Math.max(4, Math.min(anchor.top, window.innerHeight - submenu.offsetHeight - 4))}px`
      } else {
        submenu.style.translate = 'none'
        const bounds = submenu.getBoundingClientRect()
        const scale = bounds.width / submenu.offsetWidth || 1
        submenu.style.translate = `${Math.min(0, window.innerWidth - bounds.right - 4) / scale}px ${Math.min(0, window.innerHeight - bounds.bottom - 4) / scale}px`
      }
    }
    position()
    const selected = submenu.querySelector<HTMLButtonElement>('[aria-pressed="true"]')
    ;(selected ?? submenu.querySelector('button'))?.focus()
    window.addEventListener('resize', position)
    if (inline) window.addEventListener('scroll', position, true)
    return () => {
      window.removeEventListener('resize', position)
      if (inline) window.removeEventListener('scroll', position, true)
    }
  }, [field, inline])

  const closeList = () => {
    panel.current?.querySelector<HTMLButtonElement>(`[data-font-field="${field}"]`)?.focus()
    onFieldChange(null)
  }

  const row = (key: TypographyField, label: string) => {
    const current = value[key]
    const caption = typeof current === 'string'
      ? noteFonts.find((font) => font.id === current)?.label ?? 'Fonte indisponível'
      : current === undefined ? 'Padrão' : `${current} px`
    return (
      <button type="button" data-font-field={key} aria-expanded={field === key}
        onClick={() => onFieldChange(field === key ? null : key)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowRight') {
            event.preventDefault()
            onFieldChange(key)
          }
        }}>
        {label}
        <span>{caption}</span>
        <ChevronRight size={14} aria-hidden="true" />
      </button>
    )
  }

  const submenu = field && (
    <div key={field} ref={list}
      className={`nexora-note-popover nexora-note-font-list${inline ? ' nexora-typography-floating-list' : ''}`}
      role="group" aria-label={labels[field]}
      onKeyDown={(event) => {
        const buttons = [...event.currentTarget.querySelectorAll('button')]
        const current = buttons.indexOf(document.activeElement as HTMLButtonElement)
        if (event.key === 'ArrowLeft') {
          event.preventDefault()
          closeList()
        } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault()
          buttons[(current + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]?.focus()
        }
      }}>
      <div className="nexora-note-font-list-heading" aria-hidden="true">{labels[field]}</div>
      <div className="nexora-note-font-options">
        {options.map((option) => (
          <button key={option.label} type="button" aria-pressed={value[field] === option.value}
            onClick={() => {
              if (value[field] !== option.value) onChange({ ...value, [field]: option.value })
              closeList()
            }}>
            {option.family && <b style={{ fontFamily: option.family }} aria-hidden="true">Aa</b>}
            {option.label}
            {value[field] === option.value && <i aria-hidden="true">✓</i>}
          </button>
        ))}
      </div>
    </div>
  )

  return (
    <div ref={panel} className={`nexora-note-popover${inline ? ' nexora-typography-inline' : ''}`}
      role="group" aria-label="Tipografia">
      {row('titleFontId', 'Título')}
      {!titleOnly && row('bodyFontId', bodyLabel)}
      <div className="nexora-note-font-sizes">
        {row('titleFontSize', labels.titleFontSize)}
        {!titleOnly && row('bodyFontSize', labels.bodyFontSize)}
      </div>
      {inline && submenu ? createPortal(submenu, document.body) : submenu}
    </div>
  )
}
