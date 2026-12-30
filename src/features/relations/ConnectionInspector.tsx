import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Bold,
  Italic,
  Link2,
  Minus,
  RotateCcw,
  Strikethrough,
  Trash2,
  X,
} from 'lucide-react';
import type {
  EdgeAnchor,
  EdgeAnchorMode,
  EdgeLabelTypography,
  EdgeLayer,
  EdgeStrokeFinish,
  TitleMark,
} from '@/core/domain/canvas';
import {
  NOTE_FONT_SIZE_MAX,
  NOTE_FONT_SIZE_MIN,
  noteFonts,
} from '@/core/domain/noteFonts';
import './relations.css';

export type EdgeStrokePattern = 'solid' | 'dashed' | 'dotted';

export const DEFAULT_EDGE_STROKE_WIDTH = 1.5;
export const MIN_EDGE_STROKE_WIDTH = 0.5;
export const MAX_EDGE_STROKE_WIDTH = 8;
export const DEFAULT_EDGE_STROKE_PATTERN: EdgeStrokePattern = 'solid';
export const DEFAULT_EDGE_STROKE_OPACITY = 1;
export const DEFAULT_EDGE_STROKE_FINISH: EdgeStrokeFinish = 'clean';
export const DEFAULT_EDGE_LABEL_FONT_SIZE = 12;

export type EdgeStyle = {
  label: string;
  description?: string;
  path: 'rounded' | 'orthogonal' | 'straight' | 'bezier';
  color: string;
  direction: 'none' | 'forward' | 'reverse' | 'both';
  strokeWidth?: number;
  strokePattern?: EdgeStrokePattern;
  strokeOpacity?: number;
  strokeFinish?: EdgeStrokeFinish;
  sourceAnchor?: EdgeAnchor;
  targetAnchor?: EdgeAnchor;
  avoidObstacles?: boolean;
  layer?: EdgeLayer;
  labelTypography?: EdgeLabelTypography;
};

export type ConnectionInspectorProps = {
  source: string;
  target: string;
  value: EdgeStyle;
  onChange: (value: EdgeStyle) => void;
  onPreviewWidth?: (width: number | null) => void;
  onPreviewOpacity?: (opacity: number | null) => void;
  onPreviewColor?: (color: string | null) => void;
  onDelete: () => void;
  onClose: () => void;
  hasManualRoute?: boolean;
  onResetRoute?: () => void;
  onConvertToLink?: (direction: 'source-to-target' | 'target-to-source') => void;
  hasLinkForward?: boolean;
  hasLinkReverse?: boolean;
  canConvertForward?: boolean;
  canConvertReverse?: boolean;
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

const STROKE_FINISH_OPTIONS: readonly {
  value: EdgeStrokeFinish;
  label: string;
}[] = [
  { value: 'clean', label: 'Convencional' },
  { value: 'hand-drawn', label: 'Desenhado' },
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

function normalizeStrokeOpacity(raw: number | undefined): number {
  if (raw === undefined || !Number.isFinite(raw)) {
    return DEFAULT_EDGE_STROKE_OPACITY;
  }
  return Math.round(Math.min(1, Math.max(0, raw)) * 100) / 100;
}

export function ConnectionInspector({
  source,
  target,
  value,
  onChange,
  onPreviewWidth,
  onPreviewOpacity,
  onPreviewColor,
  onDelete,
  onClose,
  hasManualRoute = false,
  onResetRoute,
  onConvertToLink,
  hasLinkForward = false,
  hasLinkReverse = false,
  canConvertForward = true,
  canConvertReverse = true,
}: ConnectionInspectorProps) {
  const headingId = useId();
  const labelInputId = useId();
  const descriptionInputId = useId();
  const widthInputId = useId();
  const opacityInputId = useId();
  const labelFontId = useId();
  const labelFontSizeId = useId();
  const hexInputId = useId();
  const colorPickerId = useId();

  const committedDescription = value.description ?? '';
  const committedWidth = normalizeStrokeWidth(value.strokeWidth);
  const committedOpacity = normalizeStrokeOpacity(value.strokeOpacity);
  const currentPattern: EdgeStrokePattern = value.strokePattern ?? DEFAULT_EDGE_STROKE_PATTERN;
  const currentFinish: EdgeStrokeFinish = value.strokeFinish ?? DEFAULT_EDGE_STROKE_FINISH;
  const currentLabelFontId = value.labelTypography?.fontId ?? noteFonts[0].id;
  const currentLabelFontSize = value.labelTypography?.fontSize ?? DEFAULT_EDGE_LABEL_FONT_SIZE;
  const currentLabelMarks: TitleMark[] = value.labelTypography?.marks ?? [];

  const [descriptionDraft, setDescriptionDraft] = useState<string>(() => committedDescription);
  const [hexDraft, setHexDraft] = useState<string>(() => value.color.toUpperCase());
  const [colorPreview, setColorPreview] = useState<string | null>(null);
  const [widthDraft, setWidthDraft] = useState<number | null>(null);
  const [opacityDraft, setOpacityDraft] = useState<number | null>(null);
  const [labelSizeDraft, setLabelSizeDraft] = useState<string>(() => String(currentLabelFontSize));
  const [linkDirection, setLinkDirection] = useState<'source-to-target' | 'target-to-source'>(() =>
    value.direction === 'reverse' ? 'target-to-source' : 'source-to-target',
  );

  const widthDraftRef = useRef<number | null>(null);
  const opacityDraftRef = useRef<number | null>(null);
  const opacityPointerCleanupRef = useRef<(() => void) | null>(null);
  const colorPreviewRef = useRef<string | null>(null);
  colorPreviewRef.current = colorPreview;
  const pointerCleanupRef = useRef<(() => void) | null>(null);
  const valueRef = useRef(value);
  valueRef.current = value;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onPreviewWidthRef = useRef(onPreviewWidth);
  onPreviewWidthRef.current = onPreviewWidth;
  const onPreviewOpacityRef = useRef(onPreviewOpacity);
  onPreviewOpacityRef.current = onPreviewOpacity;
  const onPreviewColorRef = useRef(onPreviewColor);
  onPreviewColorRef.current = onPreviewColor;

  const displayedWidth = widthDraft ?? committedWidth;
  const displayedOpacity = opacityDraft ?? committedOpacity;
  const displayedOpacityPercent = Math.round(displayedOpacity * 100);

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
    opacityDraftRef.current = null;
    setOpacityDraft(null);
  }, [value.strokeOpacity]);

  useEffect(() => {
    setLabelSizeDraft(String(value.labelTypography?.fontSize ?? DEFAULT_EDGE_LABEL_FONT_SIZE));
  }, [value.labelTypography?.fontSize]);

  useEffect(() => {
    return () => {
      pointerCleanupRef.current?.();
      pointerCleanupRef.current = null;
      opacityPointerCleanupRef.current?.();
      opacityPointerCleanupRef.current = null;
      if (widthDraftRef.current !== null) {
        widthDraftRef.current = null;
        onPreviewWidthRef.current?.(null);
      }
      if (opacityDraftRef.current !== null) {
        opacityDraftRef.current = null;
        onPreviewOpacityRef.current?.(null);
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

  const commitOpacityDraft = useCallback(() => {
    opacityPointerCleanupRef.current?.();
    opacityPointerCleanupRef.current = null;
    const pending = opacityDraftRef.current;
    if (pending === null) {
      return;
    }
    opacityDraftRef.current = null;
    setOpacityDraft(null);
    onPreviewOpacityRef.current?.(null);

    const currentCommitted = normalizeStrokeOpacity(valueRef.current.strokeOpacity);
    if (pending !== currentCommitted) {
      onChangeRef.current({ ...valueRef.current, strokeOpacity: pending });
    }
  }, []);

  const cancelOpacityDraft = useCallback(() => {
    opacityPointerCleanupRef.current?.();
    opacityPointerCleanupRef.current = null;
    if (opacityDraftRef.current === null) {
      return;
    }
    opacityDraftRef.current = null;
    setOpacityDraft(null);
    onPreviewOpacityRef.current?.(null);
  }, []);

  const handleOpacityPointerDown = () => {
    opacityPointerCleanupRef.current?.();
    const handlePointerUp = () => commitOpacityDraft();
    const handlePointerCancel = () => cancelOpacityDraft();
    window.addEventListener('pointerup', handlePointerUp, { once: true });
    window.addEventListener('pointercancel', handlePointerCancel, { once: true });
    opacityPointerCleanupRef.current = () => {
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerCancel);
    };
  };

  const handleOpacityChange = (rawValue: string) => {
    const nextOpacity = normalizeStrokeOpacity(Number(rawValue) / 100);
    opacityDraftRef.current = nextOpacity;
    setOpacityDraft(nextOpacity);
    onPreviewOpacity?.(nextOpacity);
  };

  const handleOpacityKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) {
      return;
    }
    if (event.key === 'Escape' && opacityDraftRef.current !== null) {
      event.preventDefault();
      event.stopPropagation();
      cancelOpacityDraft();
      return;
    }
    if (event.key === 'Enter' && opacityDraftRef.current !== null) {
      event.preventDefault();
      event.stopPropagation();
      commitOpacityDraft();
    }
  };

  const handleOpacityKeyUp = (event: KeyboardEvent<HTMLInputElement>) => {
    if (RANGE_COMMIT_KEYS.has(event.key) && opacityDraftRef.current !== null) {
      commitOpacityDraft();
    }
  };

  const commitLabelFontSize = () => {
    const parsed = Number.parseInt(labelSizeDraft, 10);
    if (!Number.isFinite(parsed)) {
      setLabelSizeDraft(String(currentLabelFontSize));
      return;
    }
    const clamped = Math.min(NOTE_FONT_SIZE_MAX, Math.max(NOTE_FONT_SIZE_MIN, parsed));
    setLabelSizeDraft(String(clamped));
    if (clamped !== currentLabelFontSize) {
      onChange({
        ...value,
        labelTypography: {
          ...value.labelTypography,
          fontSize: clamped,
        },
      });
    }
  };

  const toggleLabelMark = (mark: TitleMark) => {
    const nextMarks = currentLabelMarks.includes(mark)
      ? currentLabelMarks.filter((m) => m !== mark)
      : [...currentLabelMarks, mark];
    onChange({
      ...value,
      labelTypography: {
        ...value.labelTypography,
        marks: nextMarks,
      },
    });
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

      <div className="nx-rel-field">
        <div className="nx-rel-label-row">
          <label htmlFor={opacityInputId} className="nx-rel-label">
            Opacidade do traço
          </label>
          <span className="nx-rel-range-value" aria-live="polite">
            {displayedOpacityPercent}%
          </span>
        </div>
        <input
          id={opacityInputId}
          type="range"
          min={0}
          max={100}
          step={5}
          className="nx-rel-range"
          aria-label="Opacidade do traço"
          aria-valuetext={`${displayedOpacityPercent}%`}
          value={displayedOpacityPercent}
          onPointerDown={handleOpacityPointerDown}
          onChange={(event) => handleOpacityChange(event.target.value)}
          onPointerUp={commitOpacityDraft}
          onKeyDown={handleOpacityKeyDown}
          onKeyUp={handleOpacityKeyUp}
          onBlur={commitOpacityDraft}
        />
      </div>

      <fieldset className="nx-rel-field">
        <legend className="nx-rel-label">Acabamento</legend>
        <div className="nx-rel-option-grid" role="radiogroup" aria-label="Acabamento da seta">
          {STROKE_FINISH_OPTIONS.map((option) => {
            const isSelected = currentFinish === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={isSelected}
                className="nx-rel-option-btn"
                onClick={() => onChange({ ...value, strokeFinish: option.value })}
              >
                <span>{option.label}</span>
              </button>
            );
          })}
        </div>
      </fieldset>

      <fieldset className="nx-rel-field">
        <legend className="nx-rel-label">Tipografia do rótulo</legend>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <label htmlFor={labelFontId} className="sr-only">Fonte do rótulo</label>
          <select
            id={labelFontId}
            className="nx-rel-input"
            aria-label="Fonte do rótulo"
            value={currentLabelFontId}
            onChange={(event) =>
              onChange({
                ...value,
                labelTypography: {
                  ...value.labelTypography,
                  fontId: event.target.value,
                },
              })
            }
          >
            {noteFonts.map((font) => (
              <option key={font.id} value={font.id}>
                {font.label}
              </option>
            ))}
          </select>
          <label htmlFor={labelFontSizeId} className="sr-only">Tamanho do rótulo</label>
          <input
            id={labelFontSizeId}
            type="number"
            min={NOTE_FONT_SIZE_MIN}
            max={NOTE_FONT_SIZE_MAX}
            className="nx-rel-input"
            style={{ width: '68px', flexShrink: 0 }}
            aria-label="Tamanho do rótulo"
            value={labelSizeDraft}
            onChange={(event) => setLabelSizeDraft(event.target.value)}
            onBlur={commitLabelFontSize}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault();
                event.stopPropagation();
                commitLabelFontSize();
              } else if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                setLabelSizeDraft(String(currentLabelFontSize));
              }
            }}
          />
        </div>
        <div className="nx-rel-option-grid nx-rel-option-grid-3" role="group" aria-label="Formatação do rótulo" style={{ marginTop: '6px' }}>
          <button
            type="button"
            className="nx-rel-option-btn"
            aria-label="Negrito no rótulo"
            aria-pressed={currentLabelMarks.includes('bold')}
            onClick={() => toggleLabelMark('bold')}
          >
            <Bold size={14} strokeWidth={1.75} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="nx-rel-option-btn"
            aria-label="Itálico no rótulo"
            aria-pressed={currentLabelMarks.includes('italic')}
            onClick={() => toggleLabelMark('italic')}
          >
            <Italic size={14} strokeWidth={1.75} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="nx-rel-option-btn"
            aria-label="Riscado no rótulo"
            aria-pressed={currentLabelMarks.includes('strike')}
            onClick={() => toggleLabelMark('strike')}
          >
            <Strikethrough size={14} strokeWidth={1.75} aria-hidden="true" />
          </button>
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

      <div className="nx-rel-field">
        <span className="nx-rel-label">Camada ao cruzar cartões</span>
        <div className="nx-rel-option-grid" role="radiogroup" aria-label="Camada da seta">
          {([
            { value: 'behind' as const, label: 'Atrás' },
            { value: 'above' as const, label: 'Acima' },
          ]).map((opt) => {
            const currentLayer: EdgeLayer = value.layer === 'above' ? 'above' : 'behind';
            const isActive = currentLayer === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={isActive}
                className="nx-rel-option-btn"
                data-active={isActive ? 'true' : 'false'}
                onClick={() => onChange({ ...value, layer: opt.value })}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {(value.path === 'orthogonal' || value.path === 'rounded') && (
        <div className="nx-rel-field">
          <label className="nx-rel-label" style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
            <input
              type="checkbox"
              aria-label="Desviar de obstáculos"
              checked={value.avoidObstacles !== false}
              onChange={(event) => onChange({ ...value, avoidObstacles: event.target.checked })}
            />
            <span>Desviar de obstáculos</span>
          </label>
        </div>
      )}

      {([
        { end: 'source' as const, title: 'Ancoragem da origem', anchor: value.sourceAnchor, field: 'sourceAnchor' as const },
        { end: 'target' as const, title: 'Ancoragem do destino', anchor: value.targetAnchor, field: 'targetAnchor' as const },
      ]).map(({ end, title, anchor, field }) => {
        const mode: EdgeAnchorMode = anchor?.mode ?? 'fixed';
        const hasCoords = mode === 'perimeter' || mode === 'internal';
        const xPct = Math.round(((anchor?.x ?? 0.5) * 100));
        const yPct = Math.round(((anchor?.y ?? 0.5) * 100));
        const setMode = (nextMode: EdgeAnchorMode) => {
          const nextAnchor: EdgeAnchor =
            nextMode === 'perimeter' || nextMode === 'internal'
              ? {
                  mode: nextMode,
                  x: anchor?.x ?? 0.5,
                  y: anchor?.y ?? 0.5,
                  ...(anchor?.side ? { side: anchor.side } : {}),
                }
              : { mode: nextMode };
          onChange({ ...value, [field]: nextAnchor });
        };
        const setCoord = (axis: 'x' | 'y', raw: string) => {
          const parsed = Number(raw);
          if (!Number.isFinite(parsed)) return;
          const clamped = Math.max(0, Math.min(100, Math.round(parsed)));
          const nextAnchor: EdgeAnchor = {
            mode,
            x: axis === 'x' ? clamped / 100 : (anchor?.x ?? 0.5),
            y: axis === 'y' ? clamped / 100 : (anchor?.y ?? 0.5),
            ...(anchor?.side ? { side: anchor.side } : {}),
          };
          onChange({ ...value, [field]: nextAnchor });
        };
        return (
          <fieldset key={end} className="nx-rel-field" style={{ border: 0, padding: 0, margin: 0 }}>
            <legend className="nx-rel-label">{title}</legend>
            <div className="nx-rel-option-grid" role="radiogroup" aria-label={title}>
              {([
                { value: 'auto' as const, label: 'Auto' },
                { value: 'fixed' as const, label: 'Fixo' },
                { value: 'perimeter' as const, label: 'Perímetro' },
                { value: 'internal' as const, label: 'Interno' },
              ]).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={mode === opt.value}
                  className="nx-rel-option-btn"
                  data-active={mode === opt.value ? 'true' : 'false'}
                  onClick={() => setMode(opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            {hasCoords && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginTop: '6px' }}>
                <label className="nx-rel-label" style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                  <span>X (%)</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={1}
                    className="nx-rel-input"
                    aria-label={`${title} X (%)`}
                    value={xPct}
                    onChange={(event) => setCoord('x', event.target.value)}
                  />
                </label>
                <label className="nx-rel-label" style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                  <span>Y (%)</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={1}
                    className="nx-rel-input"
                    aria-label={`${title} Y (%)`}
                    value={yPct}
                    onChange={(event) => setCoord('y', event.target.value)}
                  />
                </label>
              </div>
            )}
          </fieldset>
        );
      })}

      {onConvertToLink && (canConvertForward || canConvertReverse) && (
        <>
          <div className="nx-rel-divider" role="separator" />
          <section className="nx-rel-field" aria-label="Converter seta em vínculo explícito" data-testid="edge-convert-link-section">
            <span className="nx-rel-label">Vínculo explícito</span>
            <p className="nx-rel-hint" style={{ margin: 0, fontSize: '12px', color: 'var(--nx-text-muted, #878783)' }}>
              A seta é apenas visual. Escolha a direção para criar um vínculo navegável unidirecional.
            </p>
            {(() => {
              const effectiveDirection: 'source-to-target' | 'target-to-source' =
                linkDirection === 'source-to-target' && canConvertForward
                  ? 'source-to-target'
                  : linkDirection === 'target-to-source' && canConvertReverse
                    ? 'target-to-source'
                    : canConvertForward
                      ? 'source-to-target'
                      : 'target-to-source';
              const alreadyCreated =
                (effectiveDirection === 'source-to-target' && hasLinkForward) ||
                (effectiveDirection === 'target-to-source' && hasLinkReverse);
              return (
                <>
                  <div className="nx-rel-option-grid" role="radiogroup" aria-label="Direção do vínculo">
                    <button
                      type="button"
                      role="radio"
                      aria-checked={effectiveDirection === 'source-to-target'}
                      disabled={!canConvertForward}
                      className="nx-rel-option-btn"
                      data-active={effectiveDirection === 'source-to-target' ? 'true' : 'false'}
                      onClick={() => setLinkDirection('source-to-target')}
                    >
                      {source} → {target}
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={effectiveDirection === 'target-to-source'}
                      disabled={!canConvertReverse}
                      className="nx-rel-option-btn"
                      data-active={effectiveDirection === 'target-to-source' ? 'true' : 'false'}
                      onClick={() => setLinkDirection('target-to-source')}
                    >
                      {target} → {source}
                    </button>
                  </div>
                  <button
                    type="button"
                    className="nx-rel-btn"
                    data-testid="edge-create-link-btn"
                    onClick={() => onConvertToLink(effectiveDirection)}
                    disabled={alreadyCreated}
                  >
                    <Link2 size={15} strokeWidth={1.5} aria-hidden="true" />
                    <span>
                      {alreadyCreated ? 'Vínculo já criado' : 'Criar vínculo'}
                    </span>
                  </button>
                </>
              );
            })()}
          </section>
        </>
      )}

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
