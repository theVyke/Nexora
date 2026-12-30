import { useId, useMemo, useState } from 'react'
import { AlertCircle, ArrowUpRight, Link2, Plus, Search, Trash2 } from 'lucide-react'
import {
  filterLinkTargetOptions,
  formatLinkOriginLabel,
  type LinkTargetOption,
  type ResolvedCardLink,
} from '../../../core/domain/cardLinks'

export function NodeLinksInspectorSection({
  links,
  options,
  onAdd,
  onRemove,
  onOpen,
}: {
  links: readonly ResolvedCardLink[]
  options: readonly LinkTargetOption[]
  onAdd: (target: LinkTargetOption) => void
  onRemove: (linkId: string) => void
  onOpen: (link: ResolvedCardLink) => void
}) {
  const [pickerOpen, setPickerOpen] = useState(false)
  const [query, setQuery] = useState('')
  const searchId = useId()

  const existingKeys = useMemo(
    () => new Set(links.map((link) => `${link.targetKind}:${link.targetId}`)),
    [links],
  )

  const filteredOptions = useMemo(() => {
    const base = filterLinkTargetOptions(options, query)
    return base.filter((option) => !existingKeys.has(`${option.targetKind}:${option.targetId}`))
  }, [options, query, existingKeys])

  return (
    <section
      className="nx-node-inspector-links"
      aria-label="Vínculos de saída"
      data-testid="inspector-links-section"
      style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}
    >
      <div className="nx-node-inspector-opacity-head">
        <span className="nx-node-inspector-label" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          <Link2 size={14} strokeWidth={1.75} aria-hidden="true" />
          <span>Vínculos ({links.length})</span>
        </span>
        <button
          type="button"
          className="nx-node-inspector-auto-btn"
          data-testid="inspector-add-link-btn"
          aria-expanded={pickerOpen}
          onClick={() => {
            setPickerOpen((prev) => !prev)
            setQuery('')
          }}
        >
          <Plus size={12} strokeWidth={1.75} aria-hidden="true" />
          <span>{pickerOpen ? 'Fechar' : 'Adicionar vínculo'}</span>
        </button>
      </div>

      {pickerOpen && (
        <div
          className="nx-node-inspector-link-picker"
          data-testid="inspector-link-picker"
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            padding: '8px',
            borderRadius: '8px',
            border: '1px solid var(--nx-border-subtle, #3a3a39)',
            background: 'var(--nx-surface-base, #20201f)',
          }}
        >
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <Search
              size={13}
              strokeWidth={1.5}
              aria-hidden="true"
              style={{ position: 'absolute', left: '8px', color: 'var(--nx-text-muted, #878783)', pointerEvents: 'none' }}
            />
            <input
              id={searchId}
              type="search"
              className="nx-node-inspector-input"
              aria-label="Buscar destino do vínculo"
              placeholder="Nome ou caminho…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              style={{ paddingLeft: '28px', width: '100%' }}
            />
          </div>

          <div
            role="listbox"
            aria-label="Destinos disponíveis"
            style={{ display: 'flex', flexDirection: 'column', gap: '2px', maxHeight: '160px', overflowY: 'auto' }}
          >
            {filteredOptions.length === 0 ? (
              <p style={{ margin: '4px 0', fontSize: '12px', color: 'var(--nx-text-muted, #878783)' }}>
                Nenhum destino disponível.
              </p>
            ) : (
              filteredOptions.map((option) => (
                <button
                  key={`${option.targetKind}:${option.targetId}`}
                  type="button"
                  role="option"
                  aria-selected={false}
                  className="nx-node-inspector-defaults-btn"
                  data-testid={`inspector-link-option-${option.targetId}`}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    gap: '1px',
                    textAlign: 'left',
                    padding: '6px 8px',
                  }}
                  onClick={() => {
                    onAdd(option)
                    setPickerOpen(false)
                    setQuery('')
                  }}
                >
                  <span style={{ fontWeight: 500, fontSize: '12px' }}>{option.name}</span>
                  <span style={{ fontSize: '11px', color: 'var(--nx-text-muted, #878783)' }}>
                    {option.targetKind === 'group' ? 'Grupo' : 'Cartão'} · {option.path}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {links.length === 0 ? (
        <p style={{ margin: 0, fontSize: '12px', color: 'var(--nx-text-muted, #878783)' }}>
          Nenhum vínculo de saída.
        </p>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '4px' }}>
          {links.map((link) => (
            <li
              key={link.id}
              data-testid={`inspector-link-item-${link.targetId}`}
              data-unavailable={!link.available ? 'true' : 'false'}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '6px',
                padding: '6px 8px',
                borderRadius: '8px',
                border: '1px solid var(--nx-border-subtle, #3a3a39)',
                background: 'var(--nx-surface-base, #20201f)',
              }}
            >
              <div style={{ minWidth: 0, flex: '1 1 auto', display: 'flex', flexDirection: 'column', gap: '2px' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '12px', fontWeight: 500 }}>
                  {!link.available && <AlertCircle size={12} strokeWidth={1.75} aria-hidden="true" />}
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {link.displayName}
                  </span>
                </span>
                {link.path && (
                  <span style={{ fontSize: '11px', color: 'var(--nx-text-muted, #878783)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {link.targetKind === 'group' ? 'Grupo' : 'Cartão'} · {link.path}
                  </span>
                )}
                <span style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '1px' }}>
                  {link.origins.map((origin) => (
                    <span
                      key={origin}
                      style={{
                        fontSize: '10px',
                        padding: '1px 5px',
                        borderRadius: '4px',
                        border: '1px solid var(--nx-border-subtle, #3a3a39)',
                        color: 'var(--nx-text-secondary, #ababa7)',
                      }}
                    >
                      {formatLinkOriginLabel(origin)}
                    </span>
                  ))}
                </span>
              </div>

              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', flex: '0 0 auto' }}>
                <button
                  type="button"
                  className="nx-node-inspector-icon-btn"
                  disabled={!link.available}
                  aria-label={link.available ? `Abrir ${link.displayName}` : 'Destino indisponível'}
                  title={link.available ? `Abrir ${link.displayName}` : 'Destino indisponível'}
                  onClick={() => {
                    if (link.available) onOpen(link)
                  }}
                >
                  <ArrowUpRight size={14} strokeWidth={1.5} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="nx-node-inspector-icon-btn"
                  aria-label={`Remover vínculo para ${link.displayName}`}
                  title="Remover vínculo"
                  onClick={() => onRemove(link.id)}
                >
                  <Trash2 size={14} strokeWidth={1.5} aria-hidden="true" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
