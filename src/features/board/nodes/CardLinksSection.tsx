import { useId, useState } from 'react'
import { AlertCircle, ArrowUpRight, ChevronDown, ChevronRight } from 'lucide-react'
import type { NodeRecord } from '../../../core/domain/canvas'
import type { NodeInteractionCallbacks } from '../types'
import './CardLinksSection.css'

export function CardLinksSection({
  record,
  callbacks,
}: {
  record: NodeRecord
  callbacks: NodeInteractionCallbacks
}) {
  const [expanded, setExpanded] = useState(false)
  const listId = useId()

  const links = callbacks.resolveNodeLinks?.(record) ?? []
  if (links.length === 0) {
    return null
  }

  return (
    <section
      className="nx-card-links nodrag nopan"
      aria-label={`Vínculos (${links.length})`}
      data-testid={`card-links-${record.id}`}
      data-expanded={expanded ? 'true' : 'false'}
      onMouseDown={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      <button
        type="button"
        className="nx-card-links-toggle"
        aria-expanded={expanded}
        aria-controls={listId}
        onClick={(event) => {
          event.stopPropagation()
          setExpanded((prev) => !prev)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.stopPropagation()
          }
        }}
      >
        {expanded ? (
          <ChevronDown size={13} strokeWidth={1.75} aria-hidden="true" />
        ) : (
          <ChevronRight size={13} strokeWidth={1.75} aria-hidden="true" />
        )}
        <span>Vínculos ({links.length})</span>
      </button>

      {expanded && (
        <ul id={listId} className="nx-card-links-list" role="list">
          {links.map((link) => (
            <li key={link.id}>
              <button
                type="button"
                className="nx-card-links-item"
                disabled={!link.available}
                data-unavailable={!link.available ? 'true' : 'false'}
                data-target-kind={link.targetKind}
                data-testid={`card-link-item-${link.targetId}`}
                aria-label={
                  link.available
                    ? `Abrir ${link.targetKind === 'group' ? 'grupo ' : ''}${link.displayName}${link.path ? ` em ${link.path}` : ''}`
                    : `${link.displayName} (indisponível)`
                }
                title={
                  link.available
                    ? `${link.targetKind === 'group' ? 'Grupo' : 'Cartão'} · ${link.displayName}${link.path ? ` · ${link.path}` : ''}`
                    : 'Destino indisponível'
                }
                onClick={(event) => {
                  event.stopPropagation()
                  if (!link.available) return
                  callbacks.onNavigateCardLink?.(
                    record.id,
                    link.targetCanvasId,
                    link.targetId,
                    link.targetKind,
                  )
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.stopPropagation()
                  }
                }}
              >
                <span className="nx-card-links-item-main">
                  {link.available ? (
                    <ArrowUpRight size={12} strokeWidth={1.75} aria-hidden="true" />
                  ) : (
                    <AlertCircle size={12} strokeWidth={1.75} aria-hidden="true" />
                  )}
                  <span className="nx-card-links-item-name">{link.displayName}</span>
                </span>
                {link.path && (
                  <span className="nx-card-links-item-path">
                    {link.targetKind === 'group' ? 'Grupo' : 'Cartão'} · {link.path}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
