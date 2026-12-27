import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import {
  AlertCircle,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import type { CanvasRecord } from '@/core/domain/canvas';
import { openNexoraRepository } from '@/infrastructure/database/dexie/dexie-repository';
import { canvasUrl } from '../workspace/recentCanvas';
import { WorkspaceManageDialog } from '../workspace/WorkspaceManageDialog';
import {
  buildCanvasTrail,
  buildCanvasTree,
  type CanvasTreeNode,
} from '../workspace/workspace-tree';
import './ProjectCanvases.css';

export interface ProjectCanvasesProps {
  projectId: string;
  projectName: string;
  demo: boolean;
  currentCanvasId: string;
  projectUrl: string;
  actions?: ReactNode;
}

type LoadState = 'idle' | 'loading' | 'ready' | 'error';

interface ProjectCanvasBranchProps {
  nodes: readonly CanvasTreeNode[];
  depth: number;
  projectId: string;
  currentCanvasId: string;
  expandedIds: ReadonlySet<string>;
  onToggleBranch: (canvasId: string) => void;
  baseId: string;
}

function ProjectCanvasBranch({
  nodes,
  depth,
  projectId,
  currentCanvasId,
  expandedIds,
  onToggleBranch,
  baseId,
}: ProjectCanvasBranchProps) {
  return (
    <>
      {nodes.map((node) => {
        const hasChildren = node.children.length > 0;
        const isExpanded = hasChildren && expandedIds.has(node.canvas.id);
        const isCurrent = node.canvas.id === currentCanvasId;
        const groupId = `${baseId}-branch-${node.canvas.id}`;
        const rowStyle = { '--pc-depth': depth } as CSSProperties;

        return (
          <li key={node.canvas.id} className="project-canvases__item">
            <div
              className="project-canvases__row"
              style={rowStyle}
              data-current={isCurrent ? 'true' : undefined}
            >
              {hasChildren ? (
                <button
                  type="button"
                  className="project-canvases__branch-toggle"
                  aria-expanded={isExpanded}
                  aria-controls={groupId}
                  aria-label={
                    isExpanded
                      ? `Recolher subcanvases de ${node.canvas.name}`
                      : `Expandir subcanvases de ${node.canvas.name}`
                  }
                  onClick={() => onToggleBranch(node.canvas.id)}
                >
                  {isExpanded ? (
                    <ChevronDown size={14} strokeWidth={1.75} aria-hidden="true" />
                  ) : (
                    <ChevronRight size={14} strokeWidth={1.75} aria-hidden="true" />
                  )}
                </button>
              ) : (
                <span className="project-canvases__branch-spacer" aria-hidden="true" />
              )}

              <Link
                className="project-canvases__link"
                to={canvasUrl(projectId, node.canvas.id)}
                aria-current={isCurrent ? 'page' : undefined}
              >
                <span className="project-canvases__name">{node.canvas.name}</span>
                {isCurrent && (
                  <span className="project-canvases__badge">Último acesso</span>
                )}
              </Link>
            </div>

            {hasChildren && isExpanded && (
              <ul id={groupId} className="project-canvases__group">
                <ProjectCanvasBranch
                  nodes={node.children}
                  depth={depth + 1}
                  projectId={projectId}
                  currentCanvasId={currentCanvasId}
                  expandedIds={expandedIds}
                  onToggleBranch={onToggleBranch}
                  baseId={baseId}
                />
              </ul>
            )}
          </li>
        );
      })}
    </>
  );
}

export function ProjectCanvases({
  projectId,
  projectName,
  demo,
  currentCanvasId,
  projectUrl,
  actions,
}: ProjectCanvasesProps) {
  const navigate = useNavigate();
  const baseId = useId();
  const panelId = `${baseId}-panel`;

  const [open, setOpen] = useState(false);
  const [loadState, setLoadState] = useState<LoadState>('idle');
  const [canvases, setCanvases] = useState<CanvasRecord[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [createOpen, setCreateOpen] = useState(false);

  const mountedRef = useRef(true);
  const requestIdRef = useRef(0);
  const toggleBtnRef = useRef<HTMLButtonElement>(null);
  const createBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestIdRef.current += 1;
    };
  }, []);

  const loadProjectCanvases = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setLoadState('loading');
    setErrorMessage(null);

    let repo: Awaited<ReturnType<typeof openNexoraRepository>> | undefined;
    try {
      repo = await openNexoraRepository({ demo });
      const listed = await repo.listCanvases(projectId);
      if (!mountedRef.current || requestIdRef.current !== requestId) {
        return;
      }
      setCanvases(listed);
      const ancestorIds = buildCanvasTrail(listed, currentCanvasId)
        .slice(0, -1)
        .map((item) => item.id);
      setExpandedIds(new Set(ancestorIds));
      setLoadState('ready');
    } catch (error) {
      if (!mountedRef.current || requestIdRef.current !== requestId) {
        return;
      }
      setErrorMessage(
        error instanceof Error && error.message.trim().length > 0
          ? error.message
          : 'Não foi possível carregar os canvases deste projeto.',
      );
      setLoadState('error');
    } finally {
      repo?.close();
    }
  }, [currentCanvasId, demo, projectId]);

  useEffect(() => {
    requestIdRef.current += 1;
    setCanvases([]);
    setErrorMessage(null);
    setExpandedIds(new Set());
    setCreateOpen(false);
    setLoadState('idle');
    if (open) {
      void loadProjectCanvases();
    }
    // Recarrega apenas quando o projeto ou o modo demonstração muda.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, demo]);

  const handleToggleOpen = () => {
    const nextOpen = !open;
    setOpen(nextOpen);
    if (nextOpen && (loadState === 'idle' || loadState === 'error')) {
      void loadProjectCanvases();
    }
  };

  const handleToggleBranch = useCallback((canvasId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(canvasId)) {
        next.delete(canvasId);
      } else {
        next.add(canvasId);
      }
      return next;
    });
  }, []);

  const handlePanelKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' && !createOpen) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      toggleBtnRef.current?.focus();
    }
  };

  const handleCloseCreate = useCallback(() => {
    setCreateOpen(false);
  }, []);

  const handleConfirmCreateRoot = useCallback(
    async (name: string) => {
      if (demo) {
        throw new Error('A criação de canvases está desativada no modo demonstração.');
      }

      let repo: Awaited<ReturnType<typeof openNexoraRepository>> | undefined;
      try {
        repo = await openNexoraRepository({ demo: false });
        const created = await repo.createRootCanvas(projectId, name);
        if (!mountedRef.current) {
          return;
        }
        setCanvases((prev) =>
          prev.some((item) => item.id === created.id) ? prev : [...prev, created],
        );
        setCreateOpen(false);
        await navigate(canvasUrl(projectId, created.id));
      } finally {
        repo?.close();
      }
    },
    [demo, navigate, projectId],
  );

  const tree = useMemo(() => buildCanvasTree(canvases), [canvases]);
  const rootCount = tree.length;
  const rootSummary =
    rootCount === 1
      ? '1 canvas principal'
      : `${rootCount} canvases principais`;

  return (
    <div className="project-canvases" data-open={open ? 'true' : 'false'}>
      <div className="project-canvases__topline"><button
        ref={toggleBtnRef}
        type="button"
        className="project-canvases__trigger"
        aria-label={`Canvases do projeto ${projectName}`}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={handleToggleOpen}
      >
        <span className="project-canvases__folder" aria-hidden="true">
          <Folder size={19} strokeWidth={1.6} />
          <FolderOpen size={19} strokeWidth={1.6} />
        </span>
        <span className="project-canvases__project-name">{projectName}</span>
        <ChevronRight className="project-canvases__chevron" size={16} strokeWidth={1.75} aria-hidden="true" />
      </button>
      <Link className="project-canvases__open-project" to={projectUrl} aria-label={projectName} title={`Abrir ${projectName}`}>
        Abrir
      </Link>
      {actions}</div>

      {open && (
        <div
          id={panelId}
          className="project-canvases__panel"
          role="region"
          aria-label={`Canvases do projeto ${projectName}`}
          onKeyDown={handlePanelKeyDown}
        >
          <div className="project-canvases__header">
            <div className="project-canvases__heading">
              <span className="project-canvases__title">
                {loadState === 'ready' ? rootSummary : 'Canvases do projeto'}
              </span>
              <p className="project-canvases__hint">
                {demo
                  ? 'Modo demonstração: navegação pela hierarquia do projeto.'
                  : 'Canvases principais ficam na raiz. Subcanvases e vínculos são criados no editor.'}
              </p>
            </div>

            {!demo && (
              <button
                ref={createBtnRef}
                type="button"
                className="project-canvases__create"
                onClick={() => setCreateOpen(true)}
              >
                <Plus size={15} strokeWidth={1.75} aria-hidden="true" />
                <span>Novo canvas principal</span>
              </button>
            )}
          </div>

          {loadState === 'loading' && (
            <p role="status" className="project-canvases__status">
              Carregando canvases…
            </p>
          )}

          {loadState === 'error' && (
            <div role="alert" className="project-canvases__error">
              <AlertCircle size={15} strokeWidth={1.5} aria-hidden="true" />
              <span>
                {errorMessage ?? 'Não foi possível carregar os canvases deste projeto.'}
              </span>
              <button
                type="button"
                className="project-canvases__retry"
                onClick={() => void loadProjectCanvases()}
              >
                <RefreshCw size={14} strokeWidth={1.75} aria-hidden="true" />
                <span>Tentar novamente</span>
              </button>
            </div>
          )}

          {loadState === 'ready' && tree.length === 0 && (
            <p role="status" className="project-canvases__empty">
              Nenhum canvas encontrado neste projeto.
            </p>
          )}

          {loadState === 'ready' && tree.length > 0 && (
            <ul className="project-canvases__tree">
              <ProjectCanvasBranch
                nodes={tree}
                depth={0}
                projectId={projectId}
                currentCanvasId={currentCanvasId}
                expandedIds={expandedIds}
                onToggleBranch={handleToggleBranch}
                baseId={baseId}
              />
            </ul>
          )}
        </div>
      )}

      {!demo && createOpen && (
        <WorkspaceManageDialog
          kind="create-root"
          workspaceName={projectName}
          onConfirm={handleConfirmCreateRoot}
          onClose={handleCloseCreate}
        />
      )}
    </div>
  );
}
