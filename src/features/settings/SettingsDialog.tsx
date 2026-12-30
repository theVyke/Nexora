import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type MouseEvent,
  type SyntheticEvent,
} from 'react';
import { AlertCircle, Download, Upload, X } from 'lucide-react';
import { useInRouterContext, useNavigate } from 'react-router-dom';
import type { WorkspaceRecord } from '@/core/domain/canvas';
import { demoIds } from '@/infrastructure/database/dexie/demo-data';
import { openNexoraRepository } from '@/infrastructure/database/dexie/dexie-repository';
import {
  ImportProjectDialog,
  type PendingImportFile,
} from '../dashboard/ImportProjectDialog';
import { UpdatePanel } from './UpdatePanel';
import { StorageStatusBar } from '../dashboard/StorageStatusBar';
import {
  buildBackupFilename,
  exportWorkspaceBackup,
  getErrorMessage,
  importWorkspaceBackup,
  inspectBackupJson,
  readTextFile,
  triggerJsonDownload,
} from '../dashboard/workspaceTransfer';
import {
  applyAppearancePreferences,
  getBloomStrength,
  getDefaultEdgeAnchorMode,
  getDefaultEdgePath,
  getGroupDragMembership,
  getThemePreference,
  setBloomStrength,
  setConfirmDeletion,
  setDefaultEdgeAnchorMode,
  setDefaultEdgePath,
  setGroupDragMembership,
  setOpenPropertiesOnSelection,
  setReduceMotion,
  setThemePreference,
  shouldConfirmDeletion,
  shouldOpenPropertiesOnSelection,
  shouldReduceMotion,
  type EdgeAnchorModePreference,
  type EdgePathPreference,
  type GroupDragMembershipPreference,
  type ThemePreference,
} from './editorPreferences';
import '../dashboard/dashboard.css';
import '@/styles/theme.css';
import './SettingsDialog.css';

export type SettingsDialogProps = {
  demo?: boolean;
  currentProjectId?: string;
  beforeTransfer?: () => Promise<void>;
  onClose: () => void;
};

const THEME_OPTIONS: ReadonlyArray<{ value: ThemePreference; label: string }> = [
  { value: 'dark', label: 'Escuro' },
  { value: 'light', label: 'Claro' },
  { value: 'system', label: 'Sistema' },
];

const EDGE_PATH_OPTIONS: ReadonlyArray<{ value: EdgePathPreference; label: string }> = [
  { value: 'bezier', label: 'Bézier' },
  { value: 'rounded', label: 'Arredondado' },
  { value: 'orthogonal', label: 'Ortogonal' },
  { value: 'straight', label: 'Reta' },
];

const EDGE_ANCHOR_MODE_OPTIONS: ReadonlyArray<{ value: EdgeAnchorModePreference; label: string }> = [
  { value: 'auto', label: 'Automático' },
  { value: 'fixed', label: 'Fixo' },
];

const GROUP_DRAG_MEMBERSHIP_OPTIONS: ReadonlyArray<{ value: GroupDragMembershipPreference; label: string }> = [
  { value: 'manual', label: 'Manual' },
  { value: 'enter', label: 'Somente entrada' },
  { value: 'enter-exit', label: 'Entrada e saída' },
];

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) => !element.hasAttribute('disabled') && element.tabIndex !== -1,
  );
}

function RouterNavigateBridge({
  onReady,
}: {
  onReady: (navigate: (to: string) => void) => void;
}) {
  const navigate = useNavigate();

  useEffect(() => {
    onReady((to: string) => {
      void navigate(to);
    });
  }, [navigate, onReady]);

  return null;
}

export function SettingsDialog({
  demo = false,
  currentProjectId,
  beforeTransfer,
  onClose,
}: SettingsDialogProps) {
  const inRouter = useInRouterContext();
  const titleId = useId();
  const appearanceSectionId = useId();
  const themeGroupName = useId();
  const motionOptionId = useId();
  const motionNoteId = useId();
  const bloomInputId = useId();
  const bloomNoteId = useId();
  const editorSectionId = useId();
  const editorOptionId = useId();
  const editorNoteId = useId();
  const edgePathGroupName = useId();
  const edgePathNoteId = useId();
  const edgeAnchorModeGroupName = useId();
  const edgeAnchorModeNoteId = useId();
  const groupDragGroupName = useId();
  const groupDragNoteId = useId();
  const sectionId = useId();
  const checkboxId = useId();
  const noteId = useId();
  const storageSectionId = useId();
  const projectSelectId = useId();

  const dialogRef = useRef<HTMLDialogElement>(null);
  const firstThemeRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const mouseDownInsideRef = useRef(false);
  const navigateRef = useRef<((to: string) => void) | null>(null);

  const registerNavigate = useCallback((fn: (to: string) => void) => {
    navigateRef.current = fn;
  }, []);

  const [theme, setThemeState] = useState<ThemePreference>(() => getThemePreference(demo));
  const [reducedMotion, setReducedMotionState] = useState<boolean>(() =>
    shouldReduceMotion(demo),
  );
  const [bloomStrength, setBloomStrengthState] = useState<number>(() =>
    getBloomStrength(demo),
  );
  const [confirmDeletion, setConfirmDeletionState] = useState<boolean>(() =>
    shouldConfirmDeletion(demo),
  );
  const [openProperties, setOpenProperties] = useState(() =>
    shouldOpenPropertiesOnSelection(demo),
  );
  const [defaultEdgePath, setDefaultEdgePathState] = useState<EdgePathPreference>(() =>
    getDefaultEdgePath(demo),
  );
  const [defaultEdgeAnchorMode, setDefaultEdgeAnchorModeState] = useState<EdgeAnchorModePreference>(() =>
    getDefaultEdgeAnchorMode(demo),
  );
  const [groupDragMembership, setGroupDragMembershipState] = useState<GroupDragMembershipPreference>(() =>
    getGroupDragMembership(demo),
  );
  const [applying, setApplying] = useState(false);
  const [savedFeedback, setSavedFeedback] = useState<string | null>(null);

  const [workspaces, setWorkspaces] = useState<WorkspaceRecord[]>([]);
  const [loadingWorkspaces, setLoadingWorkspaces] = useState(!demo);
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState(currentProjectId ?? '');
  const [exporting, setExporting] = useState(false);
  const [pendingImport, setPendingImport] = useState<PendingImportFile | null>(null);
  const [transferError, setTransferError] = useState<string | null>(null);

  useEffect(() => {
    setThemeState(getThemePreference(demo));
    setReducedMotionState(shouldReduceMotion(demo));
    setBloomStrengthState(getBloomStrength(demo));
    setConfirmDeletionState(shouldConfirmDeletion(demo));
    setOpenProperties(shouldOpenPropertiesOnSelection(demo));
    setSavedFeedback(null);
    setTransferError(null);
    applyAppearancePreferences(demo);
  }, [demo]);

  useEffect(() => {
    if (demo) {
      setWorkspaces([]);
      setSelectedWorkspaceId('');
      setLoadingWorkspaces(false);
      return;
    }

    let active = true;
    setLoadingWorkspaces(true);

    (async () => {
      const repo = await openNexoraRepository();
      try {
        const listed = await repo.listWorkspaces();
        if (!active) return;
        const personal = listed
          .filter((item) => item.id !== demoIds.workspace)
          .sort((a, b) => b.updatedAt - a.updatedAt);
        setWorkspaces(personal);
        setSelectedWorkspaceId((current) =>
          personal.some((item) => item.id === current) ? current : (personal[0]?.id ?? ''),
        );
      } finally {
        repo.close();
      }
    })()
      .catch((error: unknown) => {
        if (active) {
          setTransferError(
            getErrorMessage(error, 'Não foi possível carregar a lista de projetos.'),
          );
        }
      })
      .finally(() => {
        if (active) {
          setLoadingWorkspaces(false);
        }
      });

    return () => {
      active = false;
    };
  }, [demo]);

  useEffect(() => {
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const dialog = dialogRef.current;
    if (dialog) {
      if (typeof dialog.showModal === 'function') {
        if (!dialog.open) {
          dialog.showModal();
        }
      } else {
        dialog.setAttribute('open', '');
      }
    }

    firstThemeRef.current?.focus();

    return () => {
      if (dialog) {
        if (typeof dialog.close === 'function') {
          if (dialog.open) {
            dialog.close();
          }
        } else {
          dialog.removeAttribute('open');
        }
      }

      const previous = previousFocusRef.current;
      if (previous && previous.isConnected) {
        previous.focus();
      }
    };
  }, []);

  const handleDialogCancel = (event: SyntheticEvent<HTMLDialogElement>) => {
    event.preventDefault();
    if (!applying && !pendingImport) {
      onClose();
    }
  };

  const handleDialogMouseDown = (event: MouseEvent<HTMLDialogElement>) => {
    mouseDownInsideRef.current = event.target !== dialogRef.current;
  };

  const handleDialogClick = (event: MouseEvent<HTMLDialogElement>) => {
    const startedInside = mouseDownInsideRef.current;
    mouseDownInsideRef.current = false;
    if (!applying && !pendingImport && !startedInside && event.target === dialogRef.current) {
      onClose();
    }
  };

  const handleDialogKeyDown = (event: KeyboardEvent<HTMLDialogElement>) => {
    event.stopPropagation();
    if (applying) {
      event.preventDefault();
      return;
    }
    if (pendingImport) {
      return;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }

    if (event.key !== 'Tab') {
      return;
    }

    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }

    const focusables = getFocusableElements(dialog);
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (!first || !last) {
      event.preventDefault();
      return;
    }

    const active = document.activeElement;
    if (event.shiftKey) {
      if (active === first || active === dialog || !dialog.contains(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (active === last || !dialog.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  };

  const handleThemeChange = (nextTheme: ThemePreference) => {
    setThemeState(nextTheme);
    setThemePreference(nextTheme, demo);
    setSavedFeedback('Preferência salva.');
  };

  const handleReducedMotionChange = (event: ChangeEvent<HTMLInputElement>) => {
    const enabled = event.target.checked;
    setReducedMotionState(enabled);
    setReduceMotion(enabled, demo);
    setSavedFeedback('Preferência salva.');
  };

  const handleBloomChange = (event: ChangeEvent<HTMLInputElement>) => {
    const percent = Number(event.target.value);
    const strength = Math.round(Math.min(100, Math.max(0, percent))) / 100;
    setBloomStrengthState(strength);
    setBloomStrength(strength, demo);
    setSavedFeedback('Preferência salva.');
  };

  const handleDeletionChange = (event: ChangeEvent<HTMLInputElement>) => {
    const nextValue = event.target.checked;
    setConfirmDeletionState(nextValue);
    setConfirmDeletion(nextValue, demo);
    setSavedFeedback('Preferência salva.');
  };

  const handleExportProject = async () => {
    if (demo || exporting) return;
    const target = workspaces.find((item) => item.id === selectedWorkspaceId);
    if (!target) return;

    setExporting(true);
    setTransferError(null);
    setSavedFeedback(null);

    try {
      if (beforeTransfer) {
        await beforeTransfer();
      }
      const json = await exportWorkspaceBackup(target.id);
      triggerJsonDownload(buildBackupFilename(target.name), json);
      setSavedFeedback(`Projeto "${target.name}" exportado em JSON.`);
    } catch (error) {
      setTransferError(
        getErrorMessage(
          error,
          `Não foi possível exportar o projeto "${target.name}". Tente novamente.`,
        ),
      );
    } finally {
      setExporting(false);
    }
  };

  const handleImportClick = () => {
    if (demo) return;
    setTransferError(null);
    fileInputRef.current?.click();
  };

  const handleImportFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = '';
    if (!file || demo) return;

    setTransferError(null);
    setSavedFeedback(null);

    try {
      const json = await readTextFile(file);
      setPendingImport({
        fileName: file.name,
        json,
        preview: inspectBackupJson(json),
      });
    } catch (error) {
      setTransferError(getErrorMessage(error, 'Não foi possível ler o arquivo selecionado.'));
    }
  };

  const handleConfirmImport = async (json: string) => {
    if (beforeTransfer) {
      await beforeTransfer();
    }
    await importWorkspaceBackup(json);
    setPendingImport(null);
    setTransferError(null);
    onClose();
    navigateRef.current?.('/');
  };

  const bloomPercent = Math.round(bloomStrength * 100);
  const selectedWorkspace = workspaces.find((item) => item.id === selectedWorkspaceId);

  return (
    <>
      {inRouter && <RouterNavigateBridge onReady={registerNavigate} />}

      <dialog
        ref={dialogRef}
        className="deletion-settings-dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onCancel={handleDialogCancel}
        onMouseDown={handleDialogMouseDown}
        onClick={handleDialogClick}
        onKeyDown={handleDialogKeyDown}
      >
        <div className="deletion-settings-dialog__body" aria-busy={applying}>
          <header className="deletion-settings-dialog__header">
            <h2 id={titleId} className="deletion-settings-dialog__title">
              Configurações
            </h2>
            <button
              type="button"
              className="deletion-settings-dialog__icon-btn"
              aria-label="Fechar configurações"
              title="Fechar configurações"
              disabled={applying}
              onClick={onClose}
            >
              <X size={18} strokeWidth={1.5} aria-hidden="true" />
            </button>
          </header>

          <section
            className="deletion-settings-dialog__section"
            aria-labelledby={appearanceSectionId}
          >
            <h3 id={appearanceSectionId} className="deletion-settings-dialog__section-title">
              Aparência
            </h3>

            <fieldset className="deletion-settings-dialog__fieldset">
              <legend className="deletion-settings-dialog__legend">Tema</legend>
              <div className="deletion-settings-dialog__theme-grid">
                {THEME_OPTIONS.map((option) => (
                  <label
                    key={option.value}
                    className="deletion-settings-dialog__theme-option"
                    data-selected={theme === option.value ? 'true' : 'false'}
                  >
                    <input
                      ref={theme === option.value ? firstThemeRef : undefined}
                      type="radio"
                      name={themeGroupName}
                      value={option.value}
                      className="deletion-settings-dialog__theme-radio"
                      checked={theme === option.value}
                      onChange={() => handleThemeChange(option.value)}
                    />
                    <span>{option.label}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <label className="deletion-settings-dialog__option">
              <input
                type="checkbox"
                className="deletion-settings-dialog__checkbox"
                checked={reducedMotion}
                aria-labelledby={motionOptionId}
                aria-describedby={motionNoteId}
                onChange={handleReducedMotionChange}
              />
              <span className="deletion-settings-dialog__option-text">
                <span id={motionOptionId} className="deletion-settings-dialog__option-label">
                  Reduzir movimento
                </span>
                <span id={motionNoteId} className="deletion-settings-dialog__note">
                  Desativa transições e o brilho animado do cursor no canvas.
                </span>
              </span>
            </label>

            <div className="deletion-settings-dialog__slider-card">
              <div className="deletion-settings-dialog__slider-header">
                <label
                  htmlFor={bloomInputId}
                  className="deletion-settings-dialog__option-label"
                >
                  Brilho do canvas
                </label>
                <span className="deletion-settings-dialog__slider-value" aria-live="polite">
                  {bloomPercent}%
                </span>
              </div>
              <input
                id={bloomInputId}
                type="range"
                min={0}
                max={100}
                step={5}
                value={bloomPercent}
                className="deletion-settings-dialog__range"
                aria-describedby={bloomNoteId}
                onChange={handleBloomChange}
              />
              <p id={bloomNoteId} className="deletion-settings-dialog__note">
                Ajusta a intensidade do brilho sob o cursor na malha do canvas.
              </p>
            </div>
          </section>

          <section className="deletion-settings-dialog__section" aria-labelledby={editorSectionId}>
            <h3 id={editorSectionId} className="deletion-settings-dialog__section-title">
              Editor
            </h3>
            <label className="deletion-settings-dialog__option">
              <input
                type="checkbox"
                className="deletion-settings-dialog__checkbox"
                checked={openProperties}
                aria-labelledby={editorOptionId}
                aria-describedby={editorNoteId}
                onChange={(event) => {
                  const enabled = event.target.checked;
                  setOpenProperties(enabled);
                  setOpenPropertiesOnSelection(enabled, demo);
                  setSavedFeedback('Preferência salva.');
                }}
              />
              <span className="deletion-settings-dialog__option-text">
                <span id={editorOptionId} className="deletion-settings-dialog__option-label">
                  Abrir Propriedades ao selecionar um cartão
                </span>
                <span id={editorNoteId} className="deletion-settings-dialog__note">
                  Com a opção desativada, use Propriedades na barra do cartão.
                </span>
              </span>
            </label>

            <fieldset className="deletion-settings-dialog__fieldset" aria-describedby={edgePathNoteId}>
              <legend className="deletion-settings-dialog__legend">Trajeto padrão de novas conexões</legend>
              <div
                className="deletion-settings-dialog__theme-grid"
                style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}
              >
                {EDGE_PATH_OPTIONS.map((option) => (
                  <label
                    key={option.value}
                    className="deletion-settings-dialog__theme-option"
                    data-selected={defaultEdgePath === option.value ? 'true' : 'false'}
                  >
                    <input
                      type="radio"
                      name={edgePathGroupName}
                      value={option.value}
                      className="deletion-settings-dialog__theme-radio"
                      checked={defaultEdgePath === option.value}
                      onChange={() => {
                        setDefaultEdgePathState(option.value);
                        setDefaultEdgePath(option.value, demo);
                        setSavedFeedback('Preferência salva.');
                      }}
                    />
                    <span>{option.label}</span>
                  </label>
                ))}
              </div>
              <p id={edgePathNoteId} className="deletion-settings-dialog__note">
                Define o tipo inicial ao criar novas setas. Conexões existentes não são alteradas.
              </p>
            </fieldset>

            <fieldset className="deletion-settings-dialog__fieldset" aria-describedby={edgeAnchorModeNoteId}>
              <legend className="deletion-settings-dialog__legend">Ancoragem padrão de novas conexões</legend>
              <div
                className="deletion-settings-dialog__theme-grid"
                style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}
              >
                {EDGE_ANCHOR_MODE_OPTIONS.map((option) => (
                  <label
                    key={option.value}
                    className="deletion-settings-dialog__theme-option"
                    data-selected={defaultEdgeAnchorMode === option.value ? 'true' : 'false'}
                  >
                    <input
                      type="radio"
                      name={edgeAnchorModeGroupName}
                      value={option.value}
                      className="deletion-settings-dialog__theme-radio"
                      checked={defaultEdgeAnchorMode === option.value}
                      onChange={() => {
                        setDefaultEdgeAnchorModeState(option.value);
                        setDefaultEdgeAnchorMode(option.value, demo);
                        setSavedFeedback('Preferência salva.');
                      }}
                    />
                    <span>{option.label}</span>
                  </label>
                ))}
              </div>
              <p id={edgeAnchorModeNoteId} className="deletion-settings-dialog__note">
                No modo automático, novas setas ajustam os lados ao mover cartões. Âncoras manuais e internas são preservadas.
              </p>
            </fieldset>

            <fieldset className="deletion-settings-dialog__fieldset" aria-describedby={groupDragNoteId}>
              <legend className="deletion-settings-dialog__legend">Associação a grupos ao arrastar</legend>
              <div className="deletion-settings-dialog__theme-grid">
                {GROUP_DRAG_MEMBERSHIP_OPTIONS.map((option) => (
                  <label
                    key={option.value}
                    className="deletion-settings-dialog__theme-option"
                    data-selected={groupDragMembership === option.value ? 'true' : 'false'}
                  >
                    <input
                      type="radio"
                      name={groupDragGroupName}
                      value={option.value}
                      className="deletion-settings-dialog__theme-radio"
                      checked={groupDragMembership === option.value}
                      onChange={() => {
                        setGroupDragMembershipState(option.value);
                        setGroupDragMembership(option.value, demo);
                        setSavedFeedback('Preferência salva.');
                      }}
                    />
                    <span>{option.label}</span>
                  </label>
                ))}
              </div>
              <p id={groupDragNoteId} className="deletion-settings-dialog__note">
                Manual altera grupos apenas pelos controles explícitos. Somente entrada adiciona cartões soltos sobre a moldura. Entrada e saída também remove ao arrastar para fora.
              </p>
            </fieldset>
          </section>

          <section className="deletion-settings-dialog__section" aria-labelledby={sectionId}>
            <h3 id={sectionId} className="deletion-settings-dialog__section-title">
              Exclusões
            </h3>

            <label className="deletion-settings-dialog__option" htmlFor={checkboxId}>
              <input
                id={checkboxId}
                type="checkbox"
                className="deletion-settings-dialog__checkbox"
                checked={confirmDeletion}
                aria-describedby={noteId}
                onChange={handleDeletionChange}
              />
              <span className="deletion-settings-dialog__option-text">
                <span className="deletion-settings-dialog__option-label">
                  Confirmar antes de excluir cartões
                </span>
                <span id={noteId} className="deletion-settings-dialog__note">
                  Quando desativada, cartões no canvas são excluídos sem aviso prévio.
                  Esta preferência não se aplica à exclusão de projetos ou canvases, que
                  sempre exigem confirmação.
                </span>
              </span>
            </label>
          </section>

          <section
            className="deletion-settings-dialog__section"
            aria-labelledby={storageSectionId}
          >
            <h3 id={storageSectionId} className="deletion-settings-dialog__section-title">
              Armazenamento e backup
            </h3>

            <div className="deletion-settings-dialog__storage">
              <StorageStatusBar />
            </div>

            {demo ? (
              <p className="deletion-settings-dialog__demo-note">
                Exportação e importação ficam disponíveis apenas nos seus projetos pessoais.
              </p>
            ) : (
              <div className="deletion-settings-dialog__transfer">
                {workspaces.length > 0 ? (
                  <div className="deletion-settings-dialog__field">
                    <label
                      htmlFor={projectSelectId}
                      className="deletion-settings-dialog__field-label"
                    >
                      Projeto para exportar
                    </label>
                    <select
                      id={projectSelectId}
                      className="deletion-settings-dialog__select"
                      value={selectedWorkspaceId}
                      disabled={loadingWorkspaces || exporting}
                      onChange={(event) => setSelectedWorkspaceId(event.target.value)}
                    >
                      {workspaces.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <p className="deletion-settings-dialog__note">
                    {loadingWorkspaces
                      ? 'Carregando projetos pessoais…'
                      : 'Nenhum projeto pessoal disponível para exportar.'}
                  </p>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  className="sr-only"
                  tabIndex={-1}
                  aria-label="Selecionar arquivo JSON para importar"
                  onChange={handleImportFileChange}
                />

                <div className="deletion-settings-dialog__transfer-actions">
                  <button
                    type="button"
                    className="deletion-settings-dialog__btn"
                    disabled={applying || loadingWorkspaces || exporting || !selectedWorkspace}
                    aria-busy={exporting || undefined}
                    onClick={handleExportProject}
                  >
                    <Download size={15} strokeWidth={1.5} aria-hidden="true" />
                    <span>{exporting ? 'Exportando…' : 'Exportar projeto'}</span>
                  </button>
                  <button
                    type="button"
                    className="deletion-settings-dialog__btn"
                    disabled={applying || exporting || pendingImport !== null}
                    onClick={handleImportClick}
                  >
                    <Upload size={15} strokeWidth={1.5} aria-hidden="true" />
                    <span>Importar projeto</span>
                  </button>
                </div>

                {transferError && (
                  <p className="deletion-settings-dialog__error" role="alert">
                    <AlertCircle size={15} strokeWidth={1.5} aria-hidden="true" />
                    <span>{transferError}</span>
                  </p>
                )}
              </div>
            )}
          </section>

          {demo && (
            <p className="deletion-settings-dialog__demo-note">
              As preferências da demonstração são salvas separadamente dos seus projetos.
            </p>
          )}

          <UpdatePanel flush={beforeTransfer} applying={applying} setApplying={setApplying}
            busy={loadingWorkspaces || exporting || !!pendingImport}
            project={selectedWorkspace?.name}
            backup={selectedWorkspace && !demo ? handleExportProject : undefined} />
          <footer className="deletion-settings-dialog__actions">
            {savedFeedback && (
              <p className="deletion-settings-dialog__status" role="status" aria-live="polite">
                {savedFeedback}
              </p>
            )}
            <button
              type="button"
              className="deletion-settings-dialog__btn"
              disabled={applying}
              onClick={onClose}
            >
              Fechar
            </button>
          </footer>
        </div>
      </dialog>

      {!demo && pendingImport && (
        <ImportProjectDialog
          pending={pendingImport}
          onClose={() => setPendingImport(null)}
          onConfirm={handleConfirmImport}
        />
      )}
    </>
  );
}
