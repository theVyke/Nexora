import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Minus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import './relations.css';

export type EdgeStrokePattern = 'solid' | 'dashed' | 'dotted';

export const DEFAULT_EDGE_STROKE_WIDTH = 1.5;
export const MIN_EDGE_STROKE_WIDTH = 0.5;
export const MAX_EDGE_STROKE_WIDTH = 8;
export const DEFAULT_EDGE_STROKE_PATTERN: EdgeStrokePattern = 'solid';

export type EdgeStyle = {
  label: string;
  description?: string;
  path: 'rounded' | 'orthogonal' | 'straight' | 'bezier';
  color: string;
  direction: 'none' | 'forward' | 'reverse' | 'both';
  strokeWidth?: number;
  strokePattern?: EdgeStrokePattern;
};

export type ConnectionInspectorProps = {
  source: string;
  target: string;
  value: EdgeStyle;
  onChange: (value: EdgeStyle) => void;
  onPreviewWidth?: (width: number | null) => void;
  onPreviewColor?: (color: string | null) => void;
  onDelete: () => void;
  onClose: () => void;
  hasManualRoute?: boolean;
  onResetRoute?: () => void;
};

const HEX_COLOR_PATTERN = /^#[\da-f]{6}$/i;

const COLOR_SWATCHES: readonly { hex: string; name: string }[] = [
  { hex: '#878783', name: 'Relação padrão (#878783)' },
  { hex: '#EF4E03', name: 'Laranja Nexora (#EF4E03)' },
  { hex: '#FFFFFF', name: 'Branco (#FFFFFF)' },
  { hex: '#DCDBDB', name: 'Claro (#DCDBDB)' },
  { hex: '#ABABA7', name: 'Cinza auxiliar (#ABABA7)' },
  { hex: '#FF9590', name: 'Coral alerta (#FF9590)' },
];

const PATH_OPTIONS: readonly {
  value: EdgeStyle['path'];
  label: string;
  svgPath: string;
}[] = [
  {
    value: 'rounded',
    label: 'Ortogonal arredondado',
    svgPath: 'M3 13H7C8.1 13 9 12.1 9 11V7C9 5.9 9.9 5 11 5H15',
  },
  {
    value: 'orthogonal',
    label: 'Ortogonal reto',
    svgPath: 'M3 13H9V5H15',
  },
  {
    value: 'straight',
    label: 'Reta',
    svgPath: 'M3 13L15 5',
  },
  {
    value: 'bezier',
    label: 'Bézier',
    svgPath: 'M3 13C8 13 10 5 15 5',
  },
];

const DIRECTION_OPTIONS: readonly {
  value: EdgeStyle['direction'];
  label: string;
}[] = [
  { value: 'none', label: 'Sem seta' },
  { value: 'forward', label: 'Seta para o destino' },
  { value: 'reverse', label: 'Seta para a origem' },
  { value: 'both', label: 'Setas nas duas pontas' },
];

const STROKE_PATTERN_OPTIONS: readonly {
  value: EdgeStrokePattern;
  label: string;
  dashArray?: string;
}[] = [
  { value: 'solid', label: 'Contínuo' },
  { value: 'dashed', label: 'Tracejado', dashArray: '4 3' },
  { value: 'dotted', label: 'Pontilhado', dashArray: '1.5 3' },
];

const RANGE_COMMIT_KEYS = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Home',
  'End',
  'PageUp',
  'PageDown',
]);

function normalizeHex(raw: string): string {
  const trimmed = raw.trim();
  const withHash = trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
  return withHash.toUpperCase();
}

function normalizeStrokeWidth(raw: number | undefined): number {
  if (raw === undefined || !Number.isFinite(raw)) {
    return DEFAULT_EDGE_STROKE_WIDTH;
  }
  const clamped = Math.min(MAX_EDGE_STROKE_WIDTH, Math.max(MIN_EDGE_STROKE_WIDTH, raw));
  return Math.round(clamped * 10) / 10;
}

function formatStrokeWidth(width: number): string {
  return Number.isInteger(width) ? `${width} px` : `${width.toFixed(1).replace('.', ',')} px`;
}

export function ConnectionInspector({
  source,
  target,
  value,
  onChange,
  onPreviewWidth,
  onPreviewColor,
  onDelete,
  onClose,
  hasManualRoute = false,
  onResetRoute,
}: ConnectionInspectorProps) {
  const headingId = useId();
  const labelInputId = useId();
  const descriptionInputId = useId();
  const widthInputId = useId();
  const hexInputId = useId();
  const colorPickerId = useId();

  const committedDescription = value.description ?? '';
  const committedWidth = normalizeStrokeWidth(value.strokeWidth);
  const currentPattern: EdgeStrokePattern = value.strokePattern ?? DEFAULT_EDGE_STROKE_PATTERN;

  const [descriptionDraft, setDescriptionDraft] = useState<string>(() => committedDescription);
  const [hexDraft, setHexDraft] = useState<string>(() => value.color.toUpperCase());
  const [colorPreview, setColorPreview] = useState<string | null>(null);
  const [widthDraft, setWidthDraft] = useState<number | null>(null);

  const widthDraftRef = useRef<number | null>(null);
  const colorPreviewRef = useRef<string | null>(null);
  colorPreviewRef.current = colorPreview;
  const pointerCleanupRef = useRef<(() => void) | null>(null);
  const valueRef = useRef(value);
  valueRef.current = value;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onPreviewWidthRef = useRef(onPreviewWidth);
  onPreviewWidthRef.current = onPreviewWidth;
  const onPreviewColorRef = useRef(onPreviewColor);
  onPreviewColorRef.current = onPreviewColor;

  const displayedWidth = widthDraft ?? committedWidth;

  useEffect(() => {
    setDescriptionDraft(value.description ?? '');
  }, [value.description]);

  useEffect(() => {
    setHexDraft(value.color.toUpperCase());
  }, [value.color]);

  useEffect(() => {
    widthDraftRef.current = null;
    setWidthDraft(null);
  }, [value.strokeWidth]);

  useEffect(() => {
    return () => {
      pointerCleanupRef.current?.();
      pointerCleanupRef.current = null;
      if (widthDraftRef.current !== null) {
        widthDraftRef.current = null;
        onPreviewWidthRef.current?.(null);
      }
      if (colorPreviewRef.current !== null) {
        colorPreviewRef.current = null;
        onPreviewColorRef.current?.(null);
      }
    };
  }, []);

  const commitWidthDraft = useCallback(() => {
    pointerCleanupRef.current?.();
    pointerCleanupRef.current = null;
    const pending = widthDraftRef.current;
    if (pending === null) {
      return;
    }
    widthDraftRef.current = null;
    setWidthDraft(null);
    onPreviewWidthRef.current?.(null);

    const currentCommitted = normalizeStrokeWidth(valueRef.current.strokeWidth);
    if (pending !== currentCommitted) {
      onChangeRef.current({ ...valueRef.current, strokeWidth: pending });
    }
  }, []);

  const cancelWidthDraft = useCallback(() => {
    pointerCleanupRef.current?.();
    pointerCleanupRef.current = null;
    if (widthDraftRef.current === null) {
      return;
    }
    widthDraftRef.current = null;
    setWidthDraft(null);
    onPreviewWidthRef.current?.(null);
  }, []);

  const handleWidthPointerDown = () => {
    pointerCleanupRef.current?.();
    const handlePointerUp = () => {
      commitWidthDraft();
    };
    const handlePointerCancel = () => {
      cancelWidthDraft();
    };
    window.addEventListener('pointerup', handlePointerUp, { once: true });
    window.addEventListener('pointercancel', handlePointerCancel, { once: true });
    pointerCleanupRef.current = () => {
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerCancel);
    };
  };

  const handleWidthChange = (rawValue: string) => {
    const nextWidth = normalizeStrokeWidth(Number(rawValue));
    widthDraftRef.current = nextWidth;
    setWidthDraft(nextWidth);
    onPreviewWidth?.(nextWidth);
  };

  const handleWidthKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) {
      return;
    }
    if (event.key === 'Escape' && widthDraftRef.current !== null) {
      event.preventDefault();
      event.stopPropagation();
      cancelWidthDraft();
      return;
    }
    if (event.key === 'Enter' && widthDraftRef.current !== null) {
      event.preventDefault();
      event.stopPropagation();
      commitWidthDraft();
    }
  };

  const handleWidthKeyUp = (event: KeyboardEvent<HTMLInputElement>) => {
    if (RANGE_COMMIT_KEYS.has(event.key) && widthDraftRef.current !== null) {
      commitWidthDraft();
    }
  };

  const handleResetWidth = () => {
    pointerCleanupRef.current?.();
    pointerCleanupRef.current = null;
    widthDraftRef.current = null;
    setWidthDraft(null);
    onPreviewWidth?.(null);
    if (committedWidth !== DEFAULT_EDGE_STROKE_WIDTH || value.strokeWidth !== undefined) {
      onChange({ ...value, strokeWidth: DEFAULT_EDGE_STROKE_WIDTH });
    }
  };

  const commitDescription = () => {
    if (descriptionDraft === committedDescription) {
      return;
    }
    onChange({ ...value, description: descriptionDraft });
  };

  const handleDescriptionKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) {
      return;
    }

    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      event.stopPropagation();
      commitDescription();
      return;
    }

    if (event.key === 'Escape' && descriptionDraft !== committedDescription) {
      event.preventDefault();
      event.stopPropagation();
      setDescriptionDraft(committedDescription);
    }
  };

  const handlePanelKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
      event.preventDefault();
      event.stopPropagation();
      if (colorPreview !== null) {
        finishColorPreview(false);
      } else {
        onClose();
      }
    }
  };

  const handleHexChange = (nextRaw: string) => {
    setHexDraft(nextRaw);
    const normalized = normalizeHex(nextRaw);
    if (HEX_COLOR_PATTERN.test(normalized)) {
      previewColor(normalized);
    }
  };

  const handleHexBlur = () => {
    const normalized = normalizeHex(hexDraft);
    if (!HEX_COLOR_PATTERN.test(normalized)) {
      setHexDraft(colorPreview ?? value.color.toUpperCase());
    } else {
      setHexDraft(normalized);
    }
  };

  const previewColor = (color: string) => {
    setColorPreview(color);
    onPreviewColor?.(color);
  };

  const finishColorPreview = (apply: boolean) => {
    const committed = value.color.toUpperCase();
    if (apply && colorPreview !== null && colorPreview !== committed) {
      onChange({ ...value, color: colorPreview });
    }
    setHexDraft(apply && colorPreview !== null ? colorPreview : committed);
    setColorPreview(null);
    onPreviewColor?.(null);
  };

  const safeColor = colorPreview ?? (HEX_COLOR_PATTERN.test(value.color) ? value.color : '#878783');

  return (
    <aside
      className="nx-rel-inspector"
      aria-labelledby={headingId}
      onKeyDown={handlePanelKeyDown}
    >
      <header className="nx-rel-header">
        <div className="nx-rel-title-group">
          <h2 id={headingId} className="nx-rel-title">
            Propriedades
          </h2>
          <p className="nx-rel-subtitle">Conexão</p>
        </div>
        <button
          type="button"
          className="nx-rel-icon-btn"
          aria-label="Fechar propriedades"
          title="Fechar propriedades"
          onClick={onClose}
        >
          <X size={18} strokeWidth={1.5} aria-hidden="true" />
        </button>
      </header>

      <div className="nx-rel-endpoints" aria-label="Extremidades da conexão">
        <div className="nx-rel-endpoint">
          <span className="nx-rel-endpoint-label">Origem</span>
          <span className="nx-rel-endpoint-value" title={source}>
            {source}
          </span>
        </div>
        <span className="nx-rel-endpoint-arrow" aria-hidden="true">
          <ArrowRight size={16} strokeWidth={1.5} />
        </span>
        <div className="nx-rel-endpoint">
          <span className="nx-rel-endpoint-label">Destino</span>
          <span className="nx-rel-endpoint-value" title={target}>
            {target}
          </span>
        </div>
      </div>

      <div className="nx-rel-field">
        <label htmlFor={labelInputId} className="nx-rel-label">
          Rótulo
        </label>
        <input
          id={labelInputId}
          type="text"
          className="nx-rel-input"
          value={value.label}
          placeholder="Descreva a relação…"
          autoComplete="off"
          data-1p-ignore
          data-bwignore="true"
          data-lpignore="true"
          data-form-type="other"
          onChange={(event) => onChange({ ...value, label: event.target.value })}
        />
      </div>

      <div className="nx-rel-field">
        <label htmlFor={descriptionInputId} className="nx-rel-label">
          Descrição
        </label>
        <textarea
          id={descriptionInputId}
          className="nx-rel-input nx-rel-textarea"
          rows={2}
          value={descriptionDraft}
          placeholder="Contexto ou observação da conexão…"
          autoComplete="off"
          data-1p-ignore
          data-bwignore="true"
          data-lpignore="true"
          data-form-type="other"
          onChange={(event) => setDescriptionDraft(event.target.value)}
          onBlur={commitDescription}
          onKeyDown={handleDescriptionKeyDown}
        />
      </div>

      <fieldset className="nx-rel-field">
        <legend className="nx-rel-label">Direção</legend>
        <div className="nx-rel-option-grid" role="radiogroup" aria-label="Direção">
          {DIRECTION_OPTIONS.map((option) => {
            const isSelected = value.direction === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={isSelected}
                className="nx-rel-option-btn"
                onClick={() => onChange({ ...value, direction: option.value })}
              >
                <span className="nx-rel-option-icon" aria-hidden="true">
                  {option.value === 'both' ? (
                    <ArrowLeftRight size={16} strokeWidth={1.5} />
                  ) : option.value === 'reverse' ? (
                    <ArrowLeft size={16} strokeWidth={1.5} />
                  ) : option.value === 'forward' ? (
                    <ArrowRight size={16} strokeWidth={1.5} />
                  ) : (
                    <Minus size={16} strokeWidth={1.5} />
                  )}
                </span>
                <span>{option.label}</span>
              </button>
            );
          })}
        </div>
      </fieldset>

      <fieldset className="nx-rel-field">
        <legend className="nx-rel-label">Trajeto</legend>
        <div className="nx-rel-option-grid" role="radiogroup" aria-label="Trajeto">
          {PATH_OPTIONS.map((option) => {
            const isSelected = value.path === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={isSelected}
                className="nx-rel-option-btn"
                onClick={() => onChange({ ...value, path: option.value })}
              >
                <span className="nx-rel-option-icon" aria-hidden="true">
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 18 18"
                    fill="none"
                    aria-hidden="true"
                  >
                    <path
                      d={option.svgPath}
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
                <span>{option.label}</span>
              </button>
            );
          })}
        </div>
        {hasManualRoute && onResetRoute ? (
          <button
            type="button"
            className="nx-rel-btn nx-rel-btn-compact"
            onClick={onResetRoute}
          >
            <RotateCcw size={14} strokeWidth={1.5} aria-hidden="true" />
            <span>Restaurar trajeto automático</span>
          </button>
        ) : null}
      </fieldset>

      <div className="nx-rel-field">
        <div className="nx-rel-range-head">
          <label htmlFor={widthInputId} className="nx-rel-label">
            Espessura
          </label>
          <div className="nx-rel-range-meta">
            <output htmlFor={widthInputId} className="nx-rel-range-value">
              {formatStrokeWidth(displayedWidth)}
            </output>
            <button
              type="button"
              className="nx-rel-reset-inline"
              aria-label="Restaurar espessura padrão"
              title="Restaurar espessura padrão (1,5 px)"
              disabled={displayedWidth === DEFAULT_EDGE_STROKE_WIDTH}
              onClick={handleResetWidth}
            >
              <RotateCcw size={12} strokeWidth={1.5} aria-hidden="true" />
              <span>Padrão</span>
            </button>
          </div>
        </div>
        <input
          id={widthInputId}
          type="range"
          min={MIN_EDGE_STROKE_WIDTH}
          max={MAX_EDGE_STROKE_WIDTH}
          step={0.5}
          className="nx-rel-range"
          aria-label="Espessura"
          aria-valuetext={formatStrokeWidth(displayedWidth)}
          value={displayedWidth}
          onPointerDown={handleWidthPointerDown}
          onChange={(event) => handleWidthChange(event.target.value)}
          onPointerUp={commitWidthDraft}
          onKeyDown={handleWidthKeyDown}
          onKeyUp={handleWidthKeyUp}
          onBlur={commitWidthDraft}
        />
      </div>

      <fieldset className="nx-rel-field">
        <legend className="nx-rel-label">Padrão do traço</legend>
        <div className="nx-rel-option-grid nx-rel-option-grid-3" role="radiogroup" aria-label="Padrão do traço">
          {STROKE_PATTERN_OPTIONS.map((option) => {
            const isSelected = currentPattern === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={isSelected}
                className="nx-rel-option-btn nx-rel-pattern-btn"
                onClick={() => onChange({ ...value, strokePattern: option.value })}
              >
                <span className="nx-rel-option-icon" aria-hidden="true">
                  <svg width="26" height="10" viewBox="0 0 26 10" fill="none" aria-hidden="true">
                    <line
                      x1="2"
                      y1="5"
                      x2="24"
                      y2="5"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap={option.value === 'dotted' ? 'round' : 'butt'}
                      strokeDasharray={option.dashArray}
                    />
                  </svg>
                </span>
                <span>{option.label}</span>
              </button>
            );
          })}
        </div>
      </fieldset>

      <div
        className="nx-rel-field"
        onBlur={(event) => {
          const nextTarget = event.relatedTarget;
          const staysInColorField = nextTarget instanceof Node && event.currentTarget.contains(nextTarget);
          if (colorPreview !== null && !staysInColorField) {
            finishColorPreview(true);
          }
        }}
      >
        <label htmlFor={hexInputId} className="nx-rel-label">
          Cor
        </label>
        <div className="nx-rel-color-row">
          <div className="nx-rel-color-preview" style={{ backgroundColor: safeColor }}>
            <input
              id={colorPickerId}
              type="color"
              className="nx-rel-color-picker"
              aria-label="Selecionar cor da conexão"
              value={safeColor}
              onChange={(event) => {
                const nextColor = event.target.value.toUpperCase();
                setHexDraft(nextColor);
                previewColor(nextColor);
              }}
            />
          </div>
          <input
            id={hexInputId}
            type="text"
            className="nx-rel-input nx-rel-hex-input"
            aria-label="Código hexadecimal da cor"
            value={hexDraft}
            maxLength={7}
            autoComplete="off"
            data-1p-ignore
            data-bwignore="true"
            data-lpignore="true"
            data-form-type="other"
            spellCheck={false}
            onChange={(event) => handleHexChange(event.target.value)}
            onBlur={handleHexBlur}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing &&
                  colorPreview !== null && HEX_COLOR_PATTERN.test(normalizeHex(hexDraft))) {
                event.preventDefault();
                event.stopPropagation();
                finishColorPreview(true);
              }
            }}
          />
        </div>
        <div className="nx-rel-swatches" role="group" aria-label="Cores rápidas">
          {COLOR_SWATCHES.map((swatch) => {
            const isCurrent = safeColor.toUpperCase() === swatch.hex.toUpperCase();
            return (
              <button
                key={swatch.hex}
                type="button"
                className="nx-rel-swatch"
                style={{ backgroundColor: swatch.hex }}
                aria-label={swatch.name}
                aria-pressed={isCurrent}
                title={swatch.name}
                onClick={() => {
                  setHexDraft(swatch.hex);
                  previewColor(swatch.hex);
                }}
              />
            );
          })}
        </div>
      </div>

      <div className="nx-rel-divider" role="separator" />

      <button
        type="button"
        className="nx-rel-btn nx-rel-btn-danger"
        onClick={onDelete}
      >
        <Trash2 size={16} strokeWidth={1.5} aria-hidden="true" />
        <span>Excluir conexão</span>
      </button>
    </aside>
  );
}
