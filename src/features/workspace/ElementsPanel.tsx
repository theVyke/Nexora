import { useMemo, useState } from 'react';
import {
  BoxSelect,
  Circle,
  FileText,
  Image as ImageIcon,
  Layers,
  Link2,
  Search,
  Square,
  Triangle,
  Type,
  X,
} from 'lucide-react';
import type { CanvasSnapshot } from '@/core/domain/canvas';
import '@/features/board/progressiveNotes.css';
import {
  buildCanvasElementItems,
  filterCanvasElements,
  getCanvasElementSearchMatch,
  type CanvasElementGroupFilter,
  type CanvasElementItem,
  type CanvasElementTypeFilter,
} from './canvas-elements';

export interface ElementsPanelProps {
  snapshot: CanvasSnapshot;
  onLocate: (
    kind: 'node' | 'group',
    id: string,
    options?: { revealDescription?: boolean; query?: string },
  ) => void;
}

const TYPE_OPTIONS: ReadonlyArray<{
  value: CanvasElementTypeFilter;
  label: string;
}> = [
  { value: 'all', label: 'Todos os tipos' },
  { value: 'group', label: 'Grupo' },
  { value: 'text', label: 'Texto' },
  { value: 'image', label: 'Imagem' },
  { value: 'shape', label: 'Forma' },
  { value: 'subcanvas', label: 'Subcanvas' },
  { value: 'reference', label: 'Referência' },
];

function ElementIcon({ item }: { item: CanvasElementItem }) {
  switch (item.elementType) {
    case 'group':
      return <BoxSelect size={15} strokeWidth={1.5} aria-hidden="true" />;
    case 'text':
      return item.nodePresentation === 'free' ? (
        <Type size={15} strokeWidth={1.5} aria-hidden="true" />
      ) : (
        <FileText size={15} strokeWidth={1.5} aria-hidden="true" />
      );
    case 'image':
      return <ImageIcon size={15} strokeWidth={1.5} aria-hidden="true" />;
    case 'shape':
      if (item.shapeKind === 'triangle') {
        return <Triangle size={15} strokeWidth={1.5} aria-hidden="true" />;
      }
      return item.shapeKind === 'circle' ? (
        <Circle size={15} strokeWidth={1.5} aria-hidden="true" />
      ) : (
        <Square size={15} strokeWidth={1.5} aria-hidden="true" />
      );
    case 'subcanvas':
      return <Layers size={15} strokeWidth={1.5} aria-hidden="true" />;
    case 'reference':
      return <Link2 size={15} strokeWidth={1.5} aria-hidden="true" />;
  }
}

export function ElementsPanel({ snapshot, onLocate }: ElementsPanelProps) {
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<CanvasElementTypeFilter>('all');
  const [groupFilter, setGroupFilter] = useState<CanvasElementGroupFilter>('all');

  const effectiveGroupFilter = useMemo<CanvasElementGroupFilter>(() => {
    if (groupFilter === 'all' || groupFilter === 'ungrouped') {
      return groupFilter;
    }
    return snapshot.groups.some((group) => group.id === groupFilter)
      ? groupFilter
      : 'all';
  }, [groupFilter, snapshot.groups]);

  const allItems = useMemo(() => buildCanvasElementItems(snapshot), [snapshot]);

  const filteredItems = useMemo(
    () =>
      filterCanvasElements(allItems, {
        query,
        type: typeFilter,
        groupId: effectiveGroupFilter,
      }),
    [allItems, effectiveGroupFilter, query, typeFilter],
  );

  const hasActiveFilters =
    query.trim().length > 0 ||
    typeFilter !== 'all' ||
    effectiveGroupFilter !== 'all';

  const handleClearFilters = () => {
    setQuery('');
    setTypeFilter('all');
    setGroupFilter('all');
  };

  return (
    <div
      id="workspace-nav-tabpanel-elements"
      role="tabpanel"
      aria-label="Elementos"
      className="nx-ws-elements"
    >
      <div className="nx-ws-elements-controls">
        <div className="nx-ws-search-field">
          <Search
            size={14}
            strokeWidth={1.5}
            className="nx-ws-search-icon"
            aria-hidden="true"
          />
          <input
            type="search"
            className="nx-ws-search-input"
            aria-label="Buscar elementos"
            placeholder="Buscar elementos"
            autoComplete="off"
            data-1p-ignore
            data-bwignore="true"
            data-lpignore="true"
            data-form-type="other"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          {query.length > 0 && (
            <button
              type="button"
              className="nx-ws-search-clear"
              aria-label="Limpar busca de elementos"
              title="Limpar busca"
              onClick={() => setQuery('')}
            >
              <X size={13} strokeWidth={1.75} aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="nx-ws-filter-row">
          <select
            className="nx-ws-filter-select"
            aria-label="Filtrar por tipo"
            value={typeFilter}
            onChange={(event) =>
              setTypeFilter(event.target.value as CanvasElementTypeFilter)
            }
          >
            {TYPE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>

          <select
            className="nx-ws-filter-select"
            aria-label="Filtrar por grupo"
            value={effectiveGroupFilter}
            onChange={(event) => setGroupFilter(event.target.value)}
          >
            <option value="all">Todos os grupos</option>
            <option value="ungrouped">Sem grupo</option>
            {snapshot.groups.map((group) => (
              <option key={group.id} value={group.id}>
                {group.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {filteredItems.length > 0 ? (
        <ul className="nx-ws-elements-list" aria-label="Lista de elementos do canvas">
          {filteredItems.map((item) => {
            const match = getCanvasElementSearchMatch(item, query);
            const trimmedQuery = query.trim();
            return (
              <li key={`${item.kind}:${item.id}`}>
                <button
                  type="button"
                  className="nx-ws-element-btn"
                  onClick={() =>
                    onLocate(item.kind, item.id, {
                      ...(match.hiddenMatch ? { revealDescription: true } : {}),
                      ...(trimmedQuery ? { query: trimmedQuery } : {}),
                    })
                  }
                >
                  <span className="nx-ws-element-icon">
                    <ElementIcon item={item} />
                  </span>
                  <span className="nx-ws-element-body">
                    <span className="nx-ws-element-title">{item.label}</span>
                    {match.preview && (
                      <span className="nx-ws-element-preview">{match.preview}</span>
                    )}
                    <span className="nx-ws-element-meta">
                      <span>{item.typeLabel}</span>
                      {match.hiddenMatch && (
                        <span className="nx-search-hidden-badge">
                          Descrição recolhida · abrir trecho
                        </span>
                      )}
                      {item.kind === 'group' && item.memberCount !== null && (
                        <span>
                          {item.memberCount}{' '}
                          {item.memberCount === 1 ? 'cartão' : 'cartões'}
                        </span>
                      )}
                      {item.kind === 'node' && item.groupName && (
                        <span className="nx-ws-element-group-tag">
                          {item.groupColor && (
                            <span
                              className="nx-ws-element-group-dot"
                              style={{ backgroundColor: item.groupColor }}
                              aria-hidden="true"
                            />
                          )}
                          <span className="nx-ws-element-group-name">
                            {item.groupName}
                          </span>
                        </span>
                      )}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="nx-ws-empty-list" role="status" aria-live="polite">
          <p className="nx-ws-empty-text">
            {allItems.length === 0
              ? 'Nenhum elemento neste canvas.'
              : 'Nenhum elemento encontrado com os filtros atuais.'}
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              className="nx-ws-empty-reset"
              onClick={handleClearFilters}
            >
              Limpar filtros
            </button>
          )}
        </div>
      )}
    </div>
  );
}
