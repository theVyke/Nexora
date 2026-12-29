import { DeleteProjectDialog } from './DeleteProjectDialog';
import { deletionEnabled } from '../workspace/deletion';
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Download,
  FileText,
  FolderOpen,
  HardDrive,
  Image as ImageIcon,
  Layers,
  Link2,
  Plus,
  Search,
  Settings,
  Square,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { NexoraMark } from '@/components/shared/NexoraMark';
import '@/features/board/progressiveNotes.css';
import './dashboard.css';

import { CanvasPreview } from './CanvasPreview';
import { CreateProjectDialog } from './CreateProjectDialog';
import {
  normalizeSearch,
  searchDashboard,
  type DashboardElementKind,
  type DashboardSearchResult,
} from './dashboardSearch';
import { SettingsDialog } from '../settings/SettingsDialog';
import { ImportProjectDialog, type PendingImportFile } from './ImportProjectDialog';
import { ProjectCanvases } from './ProjectCanvases';
import { StorageStatusBar } from './StorageStatusBar';
import {
  buildBackupFilename,
  exportWorkspaceBackup,
  getErrorMessage,
  importWorkspaceBackup,
  inspectBackupJson,
  readTextFile,
  triggerJsonDownload,
} from './workspaceTransfer';
import { createProject, loadDashboard } from '../workspace/recentCanvas';

function renderElementIcon(kind: DashboardElementKind) {
  switch (kind) {
    case 'note':
    case 'free-text':
      return <FileText size={16} aria-hidden="true" />;
    case 'image':
      return <ImageIcon size={16} aria-hidden="true" />;
    case 'shape':
      return <Square size={16} aria-hidden="true" />;
    case 'subcanvas':
      return <Layers size={16} aria-hidden="true" />;
    case 'reference':
      return <Link2 size={16} aria-hidden="true" />;
  }
}

function renderSearchResultIcon(result: DashboardSearchResult) {
  switch (result.kind) {
    case 'project':
      return <FolderOpen size={16} aria-hidden="true" />;
    case 'canvas':
      return <Layers size={16} aria-hidden="true" />;
    case 'tag':
      return <Tag size={16} aria-hidden="true" />;
    case 'element':
      return renderElementIcon(result.elementKind);
  }
}

export function DashboardPage({ demo = false }: { demo?: boolean }) {
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [data, setData] = useState<Awaited<ReturnType<typeof loadDashboard>>>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);
  const [exportingId, setExportingId] = useState<string | null>(null);
  const [pendingImport, setPendingImport] = useState<PendingImportFile | null>(null);
  const [transferStatus, setTransferStatus] = useState<string | null>(null);
  const [transferError, setTransferError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setFailed(false);
    loadDashboard(demo).then(result => { if (live) setData(result); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [demo, attempt]);

  const handleExportWorkspace = async (workspaceId: string, workspaceName: string) => {
    if (exportingId !== null) return;
    setExportingId(workspaceId);
    setTransferError(null);
    setTransferStatus(null);
    try {
      const json = await exportWorkspaceBackup(workspaceId);
      triggerJsonDownload(buildBackupFilename(workspaceName), json);
      setTransferStatus(`Projeto "${workspaceName}" exportado em JSON.`);
    } catch (error) {
      setTransferError(
        getErrorMessage(error, `Não foi possível exportar o projeto "${workspaceName}". Tente novamente.`),
      );
    } finally {
      setExportingId(null);
    }
  };

  const handleImportClick = () => {
    setTransferError(null);
    fileInputRef.current?.click();
  };

  const handleImportFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;

    setTransferError(null);
    setTransferStatus(null);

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
    const imported = await importWorkspaceBackup(json);
    setPendingImport(null);
    setTransferError(null);
    setTransferStatus(`Projeto "${imported.name}" importado como nova cópia.`);
    setAttempt((n) => n + 1);
  };

  const project = data?.recent;
  const term = normalizeSearch(query);
  const recentProjects = data?.projects ?? [];
  const searchResults = useMemo(
    () => (term && data ? searchDashboard(data.projects, query) : []),
    [data, query, term],
  );

  return (
    <main className="project-dashboard">
      <header className="project-dashboard__header">
        <div className="project-dashboard__frame project-dashboard__topbar">
          <div className="project-dashboard__brand">
            <NexoraMark size={19} />
            <span>Nexora</span>
          </div>
          <button
            className="project-dashboard__control deletion-settings__trigger"
            type="button"
            aria-label="Configurações"
            title="Configurações"
            aria-haspopup="dialog"
            aria-expanded={settingsOpen}
            onClick={() => setSettingsOpen(true)}
          >
            <Settings size={18} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className="project-dashboard__frame project-dashboard__content">
        <div className="project-dashboard__intro">
          <h1>Projetos</h1>
          <div className="project-dashboard__actions">
            <Link className="project-dashboard__demo" to={demo ? '/' : '/demo'}>
              {demo ? 'Meus projetos' : 'Demonstração · Mar de Vidro'}
            </Link>
            {!demo && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  className="sr-only"
                  tabIndex={-1}
                  aria-label="Selecionar arquivo JSON para importar"
                  onChange={handleImportFileChange}
                />
                <button
                  className="project-dashboard__secondary"
                  type="button"
                  disabled={!data || pendingImport !== null}
                  onClick={handleImportClick}
                >
                  <Upload size={16} strokeWidth={1.5} aria-hidden="true" /> Importar projeto
                </button>
                <button
                  className="project-dashboard__create"
                  type="button"
                  disabled={!data}
                  onClick={() => setCreating(true)}
                >
                  <Plus size={17} aria-hidden="true" /> Novo projeto
                </button>
              </>
            )}
          </div>
        </div>

        {!demo && transferError && (
          <div role="alert" className="project-dashboard__feedback project-dashboard__feedback--error">
            <AlertCircle size={16} strokeWidth={1.5} aria-hidden="true" />
            <span>{transferError}</span>
            <button
              type="button"
              className="project-dashboard__feedback-close"
              aria-label="Fechar aviso de erro"
              onClick={() => setTransferError(null)}
            >
              <X size={16} strokeWidth={1.5} aria-hidden="true" />
            </button>
          </div>
        )}

        {!demo && transferStatus && (
          <div role="status" className="project-dashboard__feedback project-dashboard__feedback--status">
            <CheckCircle2 size={16} strokeWidth={1.5} aria-hidden="true" />
            <span>{transferStatus}</span>
            <button
              type="button"
              className="project-dashboard__feedback-close"
              aria-label="Fechar aviso"
              onClick={() => setTransferStatus(null)}
            >
              <X size={16} strokeWidth={1.5} aria-hidden="true" />
            </button>
          </div>
        )}

        <section className="project-dashboard__recent" aria-label="Último canvas">
          {failed ? (
            <div role="alert" className="project-dashboard__error">
              Não foi possível carregar os projetos.
              <button type="button" onClick={() => setAttempt(n => n + 1)}>Tentar novamente</button>
            </div>
          ) : !data ? <p role="status">Carregando projetos…</p> : !project ? (
            <div className="project-dashboard__welcome">
              <h2>Crie seu primeiro projeto</h2>
              <p>Escolha Novo projeto para criar um mapa em branco ou abra a demonstração para explorar ideias conectadas.</p>
            </div>
          ) : (
            <>
              <Link className="project-dashboard__preview" to={project.url}
                aria-label={demo ? "Abrir editor" : "Retomar canvas"} aria-describedby="dashboard-canvas-path">
                <div className="project-dashboard__preview-details">
                  <span>Continue de onde parou</span>
                  <h2>{project.canvas}</h2>
                  <p className="project-dashboard__canvas-path" id="dashboard-canvas-path">
                    <FolderOpen size={16} aria-hidden="true" />{project.path}
                  </p>
                  <span className="project-dashboard__resume">
                    Retomar canvas <ArrowRight size={16} aria-hidden="true" />
                  </span>
                </div>
                <CanvasPreview snapshot={project.snapshot} />
              </Link>
              <div className="project-dashboard__search-bar">
                <div className="project-dashboard__search">
                  <Search size={17} strokeWidth={1.5} aria-hidden="true" />
                  <label className="sr-only" htmlFor="dashboard-search-input">
                    Buscar projetos e canvases
                  </label>
                  <input
                    ref={searchInputRef}
                    id="dashboard-search-input"
                    type="search"
                    placeholder="Buscar projetos, canvases, tags e elementos"
                    autoComplete="off"
                    data-1p-ignore
                    data-bwignore="true"
                    data-lpignore="true"
                    data-form-type="other"
                    value={query}
                    onChange={(event) => setQuery(event.currentTarget.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape' && query.length > 0) {
                        event.preventDefault();
                        setQuery('');
                        searchInputRef.current?.focus();
                      }
                    }}
                  />
                  {query.length > 0 && (
                    <button
                      type="button"
                      className="project-dashboard__search-clear"
                      aria-label="Limpar busca"
                      title="Limpar busca"
                      onClick={() => {
                        setQuery('');
                        searchInputRef.current?.focus();
                      }}
                    >
                      <X size={15} strokeWidth={1.5} aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
              <h2>{term ? 'Resultados da busca' : 'Recentes'}</h2>
              {term ? (
                searchResults.length ? (
                  <ul className="project-dashboard__list">
                    {searchResults.map((result) => {
                      const metaId = `search-meta-${result.key}`;
                      const accessibleLabel =
                        result.kind === 'project' || result.kind === 'canvas'
                          ? result.projectName
                          : undefined;
                      const metaText =
                        result.kind === 'project'
                          ? result.canvasName
                          : result.kind === 'canvas'
                            ? result.projectName
                            : `${result.projectName} · ${result.canvasName}`;

                      return (
                        <li key={result.key} className={`project-dashboard__list-item${result.kind === 'project' ? ' project-dashboard__list-item--project' : ''}`}>
                          {result.kind === 'project' ? <ProjectCanvases
                            projectId={result.projectId}
                            projectName={result.projectName}
                            projectUrl={result.url}
                            demo={demo}
                            currentCanvasId={result.canvasId}
                            actions={!demo && <button
                              type="button"
                              className="project-dashboard__export"
                              aria-label={`Exportar projeto ${result.projectName}`}
                              title={`Exportar ${result.projectName} em JSON`}
                              disabled={exportingId !== null}
                              aria-busy={exportingId === result.projectId || undefined}
                              onClick={() => handleExportWorkspace(result.projectId, result.projectName)}
                            ><Download size={16} strokeWidth={1.5} aria-hidden="true" /><span>{exportingId === result.projectId ? 'Exportando…' : 'Exportar'}</span></button>}
                          /> : <>
                          <Link
                            className="project-dashboard__row project-dashboard__row--result"
                            to={result.url}
                            aria-label={accessibleLabel}
                            aria-describedby={metaId}
                          >
                            {renderSearchResultIcon(result)}
                            <div className="project-dashboard__row-main">
                              <div className="project-dashboard__row-head">
                                {result.kind === 'tag' && (
                                  <span
                                    className="project-dashboard__tag-dot"
                                    style={{ backgroundColor: result.tagColor }}
                                    aria-hidden="true"
                                  />
                                )}
                                <h3>{result.name}</h3>
                                <span className="project-dashboard__kind">{result.typeLabel}</span>
                                {result.kind === 'element' && result.hiddenMatch && (
                                  <span className="nx-search-hidden-badge">Descrição recolhida</span>
                                )}
                              </div>
                              <small id={metaId}>{metaText}</small>
                              {result.kind === 'canvas' && result.tags.length > 0 && (
                                <div className="project-dashboard__tags">
                                  {result.tags.map((tag) => (
                                    <span key={tag.id} className="project-dashboard__tag-chip">
                                      <span
                                        className="project-dashboard__tag-dot"
                                        style={{ backgroundColor: tag.color }}
                                        aria-hidden="true"
                                      />
                                      {tag.name}
                                    </span>
                                  ))}
                                </div>
                              )}
                              {result.kind === 'element' && result.snippet && (
                                <p className="project-dashboard__snippet">{result.snippet}</p>
                              )}
                            </div>
                          </Link>
                          </>}
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p role="status" className="project-dashboard__empty">
                    Nenhum projeto, canvas, tag ou elemento encontrado.
                  </p>
                )
              ) : recentProjects.length ? (
                <ul className="project-dashboard__list">
                  {recentProjects.map(row => (
                    <li
                      key={row.id}
                      className="project-dashboard__list-item project-dashboard__list-item--project"
                    >
                      <ProjectCanvases projectId={row.id} projectName={row.name} projectUrl={row.url}
                        demo={demo} currentCanvasId={row.canvasId}
                        actions={<>{!demo && (
                          <button
                            type="button"
                            className="project-dashboard__export"
                            aria-label={`Exportar projeto ${row.name}`}
                            title={`Exportar ${row.name} em JSON`}
                            disabled={exportingId !== null}
                            aria-busy={exportingId === row.id || undefined}
                            onClick={() => handleExportWorkspace(row.id, row.name)}
                          >
                            <Download size={16} strokeWidth={1.5} aria-hidden="true" />
                            <span>{exportingId === row.id ? 'Exportando…' : 'Exportar'}</span>
                          </button>
                        )}
                        {!demo && deletionEnabled && (
                          <button type="button" className="project-dashboard__export"
                            aria-label={`Excluir projeto ${row.name}`} title="Excluir projeto"
                            disabled={exportingId !== null}
                            onClick={() => setRemoving({ id: row.id, name: row.name })}>
                            <Trash2 size={16} strokeWidth={1.5} aria-hidden="true" />
                          </button>
                        )}</>}
                      />
                    </li>
                  ))}
                </ul>
              ) : (
                <p role="status" className="project-dashboard__empty">Nenhum projeto ou canvas encontrado.</p>
              )}
            </>
          )}
        </section>

        {removing && <DeleteProjectDialog {...removing} onClose={() => setRemoving(null)}
          onDeleted={() => {
            setRemoving(null);
            setData(undefined);
            setTransferStatus('Projeto excluído.');
            setAttempt(n => n + 1);
          }} />}
        {creating && <CreateProjectDialog onClose={() => setCreating(false)}
          onCreate={async (name, canvasName) => {
            const url = await createProject(name, canvasName);
            await navigate(url);
          }} />}

        {settingsOpen && (
          <SettingsDialog demo={demo} onClose={() => setSettingsOpen(false)} />
        )}

        {!demo && pendingImport && (
          <ImportProjectDialog
            pending={pendingImport}
            onClose={() => setPendingImport(null)}
            onConfirm={handleConfirmImport}
          />
        )}

        {demo ? (
          <footer className="project-dashboard__footer">
            <HardDrive size={16} strokeWidth={1.5} aria-hidden="true" />
            <p>Os dados ficam neste navegador.</p>
          </footer>
        ) : (
          <StorageStatusBar />
        )}
      </div>
    </main>
  );
}
