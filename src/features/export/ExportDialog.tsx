import './ExportDialog.css'

import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Download, FileImage, FileText, X } from 'lucide-react'
import type { CanvasSnapshot } from '../../core/domain/canvas'
import { ImageRepositoryContext } from '../board/ImageRepository'
import { THEME_BACKGROUNDS, useResolvedBoardTheme } from '../board/contrast'
import { normalizeHexColor } from '../board/nodeStyle'
import {
  DEFAULT_EXPORT_MARGIN,
  EXPORT_MARGINS,
  EXPORT_SCALES,
  PDF_MARGIN_MM,
  PDF_PRINT_SCALES,
  buildExportFileName,
  computePdfLayout,
  computePngLayout,
  formatMegapixels,
  withMargin,
  type ExportScale,
  type PaperOrientation,
  type PaperSize,
  type PdfMode,
} from './exportLayout'
import {
  generatePdfBlob,
  generatePngBlob,
  renderPreviewToCanvas,
  triggerFileDownload,
} from './exportRenderer'
import {
  buildExportScene,
  loadExportAssets,
  type ExportAssets,
  type ExportBackground,
  type ExportBackgroundMode,
} from './exportScene'
import {
  describeEmptyScope,
  describeScopeCounts,
  describeScopeExclusions,
  hasExportableSelection,
  resolveExportScope,
  type ExportScopeKind,
  type ExportSelection,
} from './exportScope'

export type ExportFormat = 'png' | 'pdf'

export type ExportDialogProps = {
  snapshot: CanvasSnapshot
  selection: ExportSelection
  onBackup?: () => Promise<void>
  onClose: () => void
}

const SOLID_PRESETS = ['#1C1C1B', '#292929', '#F4F3EF', '#FFFFFF']

export function ExportDialog({ snapshot, selection, onBackup, onClose }: ExportDialogProps) {
  const [backupState, setBackupState] = useState<'idle' | 'saving' | 'done' | 'error'>('idle')
  async function downloadBackup() {
    if (!onBackup || backupState === 'saving') return
    setBackupState('saving')
    try {
      await onBackup()
      setBackupState('done')
    } catch {
      setBackupState('error')
    }
  }
  const theme = useResolvedBoardTheme()
  const repository = useContext(ImageRepositoryContext)
  const initialHasSelection = hasExportableSelection(selection) || selection.edgeId !== null

  const [format, setFormat] = useState<ExportFormat>('png')
  const [scopeKind, setScopeKind] = useState<ExportScopeKind>(
    initialHasSelection && hasExportableSelection(selection) ? 'selection' : 'canvas',
  )
  const [scale, setScale] = useState<ExportScale>(1)
  const [marginPx, setMarginPx] = useState<number>(DEFAULT_EXPORT_MARGIN)
  const [bgMode, setBgMode] = useState<ExportBackgroundMode>('canvas')
  const [solidColor, setSolidColor] = useState<string>(
    theme === 'light' ? '#FFFFFF' : '#1C1C1B',
  )

  // Opções PDF
  const [paper, setPaper] = useState<PaperSize>('A4')
  const [orientation, setOrientation] = useState<PaperOrientation>('landscape')
  const [pdfMode, setPdfMode] = useState<PdfMode>('fit')
  const [pdfPrintScale, setPdfPrintScale] = useState<number>(1)

  const [assetsState, setAssetsState] = useState<{
    loading: boolean
    assets: ExportAssets | null
    naturalRatios: Map<string, number>
  }>({ loading: true, assets: null, naturalRatios: new Map() })
  const [exporting, setExporting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [statusMessage, setStatusMessage] = useState<string | null>(null)

  const previewCanvasRef = useRef<HTMLCanvasElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)

  const effectiveBgMode: ExportBackgroundMode =
    format === 'pdf' && bgMode === 'transparent' ? 'canvas' : bgMode

  const background: ExportBackground = useMemo(
    () => ({
      mode: effectiveBgMode,
      solidColor: normalizeHexColor(solidColor) ?? THEME_BACKGROUNDS[theme].canvas,
    }),
    [effectiveBgMode, solidColor, theme],
  )

  const scope = useMemo(
    () => resolveExportScope(snapshot, scopeKind, selection),
    [snapshot, scopeKind, selection],
  )

  useEffect(() => {
    closeButtonRef.current?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    const onWindowKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onWindowKeyDown, true)
    return () => window.removeEventListener('keydown', onWindowKeyDown, true)
  }, [onClose])

  useEffect(() => {
    let cancelled = false
    let disposeAssets: (() => void) | null = null
    setAssetsState((prev) => ({ ...prev, loading: true }))
    setErrorMessage(null)

    void loadExportAssets(scope, repository).then(
      ({ assets, naturalRatios, dispose }) => {
        if (cancelled) {
          dispose()
          return
        }
        disposeAssets = dispose
        setAssetsState({ loading: false, assets, naturalRatios })
      },
      (error) => {
        if (cancelled) return
        setAssetsState({
          loading: false,
          assets: { images: new Map(), subcanvases: new Map(), missingAssets: [] },
          naturalRatios: new Map(),
        })
        setErrorMessage(
          error instanceof Error ? error.message : 'Falha ao carregar recursos locais da cena.',
        )
      },
    )

    return () => {
      cancelled = true
      disposeAssets?.()
    }
  }, [scope, repository])

  const scene = useMemo(
    () =>
      buildExportScene({
        scope,
        theme,
        background,
        naturalRatios: assetsState.naturalRatios,
      }),
    [scope, theme, background, assetsState.naturalRatios],
  )

  const region = useMemo(
    () => (scene.contentBounds ? withMargin(scene.contentBounds, format === 'png' ? marginPx : 16) : null),
    [scene.contentBounds, format, marginPx],
  )

  const pngLayout = useMemo(
    () => (region ? computePngLayout(region, scale) : null),
    [region, scale],
  )

  const pdfLayout = useMemo(
    () =>
      region
        ? computePdfLayout({
            region,
            paper,
            orientation,
            mode: pdfMode,
            printScale: pdfPrintScale,
            marginMm: PDF_MARGIN_MM,
          })
        : null,
    [region, paper, orientation, pdfMode, pdfPrintScale],
  )

  useEffect(() => {
    const canvas = previewCanvasRef.current
    if (!canvas || !region || !assetsState.assets || scope.emptyReason) return
    renderPreviewToCanvas(
      canvas,
      scene,
      assetsState.assets,
      region,
      background,
      format === 'pdf' ? pdfLayout : null,
    )
  }, [scene, assetsState.assets, region, background, format, pdfLayout, scope.emptyReason])

  const emptyMessage = describeEmptyScope(scope.emptyReason)
  const exclusions = describeScopeExclusions(scope)
  const missingAssets = assetsState.assets?.missingAssets ?? []

  const isBlockedBySize =
    (format === 'png' && pngLayout?.status === 'blocked') ||
    (format === 'pdf' && pdfLayout?.status === 'blocked')
  const isWarnSize =
    (format === 'png' && pngLayout?.status === 'warn') ||
    (format === 'pdf' && pdfLayout?.status === 'warn')

  const canGenerate =
    !exporting &&
    !assetsState.loading &&
    !scope.emptyReason &&
    Boolean(region) &&
    missingAssets.length === 0 &&
    !isBlockedBySize

  const handleGenerate = async () => {
    if (!canGenerate || !region || !assetsState.assets) return
    setExporting(true)
    setErrorMessage(null)
    setStatusMessage(null)

    try {
      const filename = buildExportFileName(snapshot.canvas.name, scopeKind, format)
      if (format === 'png') {
        const { blob, width, height } = await generatePngBlob({
          scene,
          assets: assetsState.assets,
          region,
          scale,
          background,
        })
        triggerFileDownload(blob, filename)
        setStatusMessage(`PNG gerado (${width} × ${height} px): ${filename}`)
      } else if (pdfLayout) {
        const { blob, pageCount } = await generatePdfBlob({
          scene,
          assets: assetsState.assets,
          pdfLayout,
          background,
          title: snapshot.canvas.name,
        })
        triggerFileDownload(blob, filename)
        setStatusMessage(
          `PDF gerado (${pageCount} ${pageCount === 1 ? 'página' : 'páginas'}): ${filename}`,
        )
      }
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Não foi possível gerar o arquivo de exportação.',
      )
    } finally {
      setExporting(false)
    }
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Tab') {
      const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(
        'button:enabled, input:enabled, select:enabled, a[href], [tabindex="0"]',
      )).filter(el => el.tabIndex >= 0 && el.getClientRects().length)
      const first = items[0]
      const last = items[items.length - 1]
      if (first && last && document.activeElement === (event.shiftKey ? first : last)) {
        event.preventDefault()
        const nextFocus = event.shiftKey ? last : first
        nextFocus.focus()
      }
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onClose()
    }
  }

  return (
    <div
      className="nx-export-backdrop"
      role="presentation"
      onClick={onClose}
      onKeyDown={handleKeyDown}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="nx-export-title"
        className="nx-export-dialog"
        data-testid="export-dialog"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="nx-export-header">
          <div>
            <h2 id="nx-export-title" className="nx-export-title">
              Exportar
            </h2>
            <p className="nx-export-subtitle">
              PNG ou PDF de <strong>{snapshot.canvas.name}</strong>
            </p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            className="nx-export-close"
            aria-label="Fechar exportação"
            onClick={onClose}
          >
            <X size={18} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </header>

        <div className="nx-export-body">
          <section className="nx-export-preview-pane" aria-label="Prévia da exportação">
            <div
              className="nx-export-preview-stage"
              data-transparent={effectiveBgMode === 'transparent' ? 'true' : 'false'}
            >
              {emptyMessage ? (
                <div className="nx-export-empty" data-testid="export-empty-message">
                  <AlertTriangle size={20} strokeWidth={1.5} aria-hidden="true" />
                  <p>{emptyMessage}</p>
                </div>
              ) : (
                <canvas
                  ref={previewCanvasRef}
                  className="nx-export-preview-canvas"
                  data-testid="export-preview-canvas"
                  aria-label="Prévia do enquadramento final"
                />
              )}
            </div>

            <div className="nx-export-summary" data-testid="export-summary">
              <div className="nx-export-summary-row">
                <span>Conteúdo</span>
                <strong data-testid="export-counts">{describeScopeCounts(scope)}</strong>
              </div>
              {format === 'png' && pngLayout && !emptyMessage && (
                <>
                  <div className="nx-export-summary-row">
                    <span>Dimensões finais</span>
                    <strong data-testid="export-dimensions">
                      {pngLayout.width} × {pngLayout.height} px ({formatMegapixels(pngLayout.pixels)} MP)
                    </strong>
                  </div>
                  <div className="nx-export-summary-row">
                    <span>Margem</span>
                    <strong>{marginPx} px</strong>
                  </div>
                </>
              )}
              {format === 'pdf' && pdfLayout && !emptyMessage && (
                <>
                  <div className="nx-export-summary-row">
                    <span>Páginas</span>
                    <strong data-testid="export-pages">
                      {pdfLayout.pages.length > 0
                        ? `${pdfLayout.pages.length} ${pdfLayout.pages.length === 1 ? 'página' : 'páginas'} (${pdfLayout.columns} × ${pdfLayout.rows})`
                        : `Excede limite (${pdfLayout.columns * pdfLayout.rows} páginas)`}
                    </strong>
                  </div>
                  <div className="nx-export-summary-row">
                    <span>Folha e margem</span>
                    <strong>
                      {pdfLayout.paper} {pdfLayout.orientation === 'landscape' ? 'paisagem' : 'retrato'} · margem {PDF_MARGIN_MM} mm
                    </strong>
                  </div>
                  {pdfLayout.pages.length > 1 && (
                    <div className="nx-export-summary-row">
                      <span>Ordem de leitura</span>
                      <strong>Por linhas (esquerda → direita, cima → baixo)</strong>
                    </div>
                  )}
                </>
              )}
            </div>

            {exclusions.length > 0 && (
              <ul className="nx-export-notes" data-testid="export-exclusions">
                {exclusions.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            )}
          </section>

          <section className="nx-export-controls" aria-label="Opções de exportação">
            <div className="nx-export-field">
              <span className="nx-export-label">Formato</span>
              <div className="nx-export-segmented" role="radiogroup" aria-label="Formato do arquivo">
                <button
                  type="button"
                  role="radio"
                  aria-checked={format === 'png'}
                  className="nx-export-seg-btn"
                  data-testid="export-format-png"
                  onClick={() => {
                    setFormat('png')
                    setErrorMessage(null)
                  }}
                >
                  <FileImage size={15} strokeWidth={1.5} aria-hidden="true" />
                  PNG
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={format === 'pdf'}
                  className="nx-export-seg-btn"
                  data-testid="export-format-pdf"
                  onClick={() => {
                    setFormat('pdf')
                    setErrorMessage(null)
                  }}
                >
                  <FileText size={15} strokeWidth={1.5} aria-hidden="true" />
                  PDF
                </button>
              </div>
            </div>

            <div className="nx-export-field">
              <span className="nx-export-label">Escopo</span>
              <div className="nx-export-segmented" role="radiogroup" aria-label="Escopo da exportação">
                <button
                  type="button"
                  role="radio"
                  aria-checked={scopeKind === 'canvas'}
                  className="nx-export-seg-btn"
                  data-testid="export-scope-canvas"
                  onClick={() => setScopeKind('canvas')}
                >
                  Canvas inteiro
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={scopeKind === 'selection'}
                  className="nx-export-seg-btn"
                  data-testid="export-scope-selection"
                  onClick={() => setScopeKind('selection')}
                >
                  Seleção
                </button>
              </div>
            </div>

            {format === 'png' ? (
              <>
                <div className="nx-export-field">
                  <span className="nx-export-label">Escala</span>
                  <div className="nx-export-segmented" role="radiogroup" aria-label="Escala PNG">
                    {EXPORT_SCALES.map((candidate) => (
                      <button
                        key={candidate}
                        type="button"
                        role="radio"
                        aria-checked={scale === candidate}
                        className="nx-export-seg-btn"
                        data-testid={`export-scale-${candidate}x`}
                        onClick={() => setScale(candidate)}
                      >
                        {candidate}×
                      </button>
                    ))}
                  </div>
                </div>

                <div className="nx-export-field">
                  <span className="nx-export-label">Margem</span>
                  <div className="nx-export-segmented" role="radiogroup" aria-label="Margem em pixels">
                    {EXPORT_MARGINS.map((m) => (
                      <button
                        key={m}
                        type="button"
                        role="radio"
                        aria-checked={marginPx === m}
                        className="nx-export-seg-btn"
                        data-testid={`export-margin-${m}`}
                        onClick={() => setMarginPx(m)}
                      >
                        {m} px
                      </button>
                    ))}
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="nx-export-field">
                  <span className="nx-export-label">Paginação</span>
                  <div className="nx-export-segmented" role="radiogroup" aria-label="Modo de paginação PDF">
                    <button
                      type="button"
                      role="radio"
                      aria-checked={pdfMode === 'fit'}
                      className="nx-export-seg-btn"
                      data-testid="export-pdf-fit"
                      onClick={() => setPdfMode('fit')}
                    >
                      Ajustar em 1 página
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={pdfMode === 'scale'}
                      className="nx-export-seg-btn"
                      data-testid="export-pdf-scale"
                      onClick={() => setPdfMode('scale')}
                    >
                      Paginar por escala
                    </button>
                  </div>
                </div>

                {pdfMode === 'scale' && (
                  <div className="nx-export-field">
                    <span className="nx-export-label">Escala de impressão</span>
                    <div className="nx-export-segmented" role="radiogroup" aria-label="Escala de impressão PDF">
                      {PDF_PRINT_SCALES.map((s) => (
                        <button
                          key={s}
                          type="button"
                          role="radio"
                          aria-checked={pdfPrintScale === s}
                          className="nx-export-seg-btn"
                          data-testid={`export-pdf-scale-${Math.round(s * 100)}`}
                          onClick={() => setPdfPrintScale(s)}
                        >
                          {Math.round(s * 100)}%
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="nx-export-row-2">
                  <div className="nx-export-field">
                    <span className="nx-export-label">Papel</span>
                    <div className="nx-export-segmented" role="radiogroup" aria-label="Tamanho do papel">
                      {(['A4', 'A3'] as const).map((p) => (
                        <button
                          key={p}
                          type="button"
                          role="radio"
                          aria-checked={paper === p}
                          className="nx-export-seg-btn"
                          data-testid={`export-paper-${p}`}
                          onClick={() => setPaper(p)}
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="nx-export-field">
                    <span className="nx-export-label">Orientação</span>
                    <div className="nx-export-segmented" role="radiogroup" aria-label="Orientação da página">
                      <button
                        type="button"
                        role="radio"
                        aria-checked={orientation === 'landscape'}
                        className="nx-export-seg-btn"
                        data-testid="export-orient-landscape"
                        onClick={() => setOrientation('landscape')}
                      >
                        Paisagem
                      </button>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={orientation === 'portrait'}
                        className="nx-export-seg-btn"
                        data-testid="export-orient-portrait"
                        onClick={() => setOrientation('portrait')}
                      >
                        Retrato
                      </button>
                    </div>
                  </div>
                </div>
              </>
            )}

            <div className="nx-export-field">
              <span className="nx-export-label">Fundo</span>
              <div className="nx-export-segmented" role="radiogroup" aria-label="Tipo de fundo">
                <button
                  type="button"
                  role="radio"
                  aria-checked={effectiveBgMode === 'canvas'}
                  className="nx-export-seg-btn"
                  data-testid="export-bg-canvas"
                  onClick={() => setBgMode('canvas')}
                >
                  Canvas
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={effectiveBgMode === 'solid'}
                  className="nx-export-seg-btn"
                  data-testid="export-bg-solid"
                  onClick={() => setBgMode('solid')}
                >
                  Cor sólida
                </button>
                {format === 'png' && (
                  <button
                    type="button"
                    role="radio"
                    aria-checked={effectiveBgMode === 'transparent'}
                    className="nx-export-seg-btn"
                    data-testid="export-bg-transparent"
                    onClick={() => setBgMode('transparent')}
                  >
                    Transparente
                  </button>
                )}
              </div>

              {effectiveBgMode === 'solid' && (
                <div className="nx-export-solid-row">
                  {SOLID_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      className="nx-export-swatch"
                      data-active={solidColor.toUpperCase() === preset ? 'true' : 'false'}
                      style={{ backgroundColor: preset }}
                      aria-label={`Cor sólida ${preset}`}
                      onClick={() => setSolidColor(preset)}
                    />
                  ))}
                  <input
                    type="color"
                    className="nx-export-color-input"
                    aria-label="Escolher cor de fundo"
                    value={background.solidColor}
                    onChange={(e) => setSolidColor(e.target.value.toUpperCase())}
                  />
                  <span className="nx-export-hex">{background.solidColor}</span>
                </div>
              )}
            </div>

            {isBlockedBySize && (
              <div className="nx-export-alert nx-export-alert--error" role="alert" data-testid="export-size-blocked">
                <AlertTriangle size={16} strokeWidth={1.5} aria-hidden="true" />
                <div>
                  <p>
                    {format === 'png' && pngLayout
                      ? `Dimensão ${pngLayout.width} × ${pngLayout.height} px excede o limite seguro do navegador.`
                      : 'A paginação excede o limite máximo de 500 páginas.'}
                  </p>
                  <div className="nx-export-alert-actions">
                    {format === 'png' && pngLayout?.largestAllowedScale && (
                      <button
                        type="button"
                        className="nx-export-inline-btn"
                        onClick={() => setScale(pngLayout.largestAllowedScale!)}
                      >
                        Reduzir para {pngLayout.largestAllowedScale}×
                      </button>
                    )}
                    {format === 'png' && (
                      <button
                        type="button"
                        className="nx-export-inline-btn"
                        onClick={() => {
                          setFormat('pdf')
                          setPdfMode('scale')
                        }}
                      >
                        Usar PDF paginado
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {isWarnSize && !isBlockedBySize && (
              <div className="nx-export-alert nx-export-alert--warn" role="status" data-testid="export-size-warn">
                <AlertTriangle size={16} strokeWidth={1.5} aria-hidden="true" />
                <div>
                  <p>
                    {format === 'png' && pngLayout
                      ? `Saída grande (${formatMegapixels(pngLayout.pixels)} MP). Pode exigir bastante memória.`
                      : `Documento com ${pdfLayout?.pages.length ?? 0} páginas.`}
                  </p>
                  {format === 'png' && scale > 1 && (
                    <div className="nx-export-alert-actions">
                      <button
                        type="button"
                        className="nx-export-inline-btn"
                        onClick={() => setScale(1)}
                      >
                        Reduzir para 1×
                      </button>
                      <button
                        type="button"
                        className="nx-export-inline-btn"
                        onClick={() => {
                          setFormat('pdf')
                          setPdfMode('scale')
                        }}
                      >
                        Paginar em PDF
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {format === 'pdf' && pdfLayout && !pdfLayout.legible && pdfMode === 'fit' && !emptyMessage && (
              <div className="nx-export-alert nx-export-alert--warn" role="status">
                <AlertTriangle size={16} strokeWidth={1.5} aria-hidden="true" />
                <div>
                  <p>Quadro grande reduzido para 1 página pode perder legibilidade de texto.</p>
                  <div className="nx-export-alert-actions">
                    <button
                      type="button"
                      className="nx-export-inline-btn"
                      onClick={() => setPdfMode('scale')}
                    >
                      Paginar por escala
                    </button>
                  </div>
                </div>
              </div>
            )}

            {missingAssets.length > 0 && (
              <div className="nx-export-alert nx-export-alert--error" role="alert" data-testid="export-missing-assets">
                <AlertTriangle size={16} strokeWidth={1.5} aria-hidden="true" />
                <div>
                  <p>{missingAssets[0]!.reason}</p>
                </div>
              </div>
            )}

            {errorMessage && (
              <div className="nx-export-alert nx-export-alert--error" role="alert" data-testid="export-error">
                <AlertTriangle size={16} strokeWidth={1.5} aria-hidden="true" />
                <div>
                  <p>{errorMessage}</p>
                </div>
              </div>
            )}

            {statusMessage && (
              <p className="nx-export-status" role="status" data-testid="export-status">
                {statusMessage}
              </p>
            )}
          </section>
        </div>

        <footer className="nx-export-footer">
          {onBackup ? (
            <div className="nx-export-backup">
              <button type="button" className="nx-export-btn nx-export-btn--secondary"
                aria-describedby="backup-info" disabled={backupState === 'saving'}
                onClick={downloadBackup}>
                {backupState === 'saving' ? 'Preparando backup…' : 'Backup do projeto (.json)'}
              </button>
              <span id="backup-info" className="nx-export-hint"
                role={backupState === 'error' ? 'alert' : 'status'}>
                {backupState === 'error' ? 'Falha no backup. Confira o salvamento e tente novamente.'
                  : backupState === 'done' ? 'Download iniciado. Importe o JSON para restaurar o projeto.'
                  : 'O JSON restaura o projeto inteiro, incluindo os subcanvases.'}
              </span>
            </div>
          ) : <span className="nx-export-hint">Demonstração · Exportação em PNG e PDF</span>}
          <div className="nx-export-actions">
            <button
              type="button"
              className="nx-export-btn nx-export-btn--secondary"
              data-testid="export-cancel"
              onClick={onClose}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="nx-export-btn nx-export-btn--primary"
              data-testid="export-submit"
              disabled={!canGenerate}
              onClick={handleGenerate}
            >
              <Download size={15} strokeWidth={1.75} aria-hidden="true" />
              {exporting ? 'Gerando…' : `Baixar ${format.toUpperCase()}`}
            </button>
          </div>
        </footer>
      </div>
    </div>
  )
}
