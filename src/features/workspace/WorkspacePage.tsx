import { rememberCanvas } from './recentCanvas';
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from 'react';
import { useBlocker, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  ChevronDown,
  FilePenLine,
  FolderKanban,
  Pencil,
  Pin,
  Plus,
  Redo2,
  Search,
  Settings,
  Tag,
  Undo2,
  X,
} from 'lucide-react';
import { NexoraMark } from '@/components/shared/NexoraMark';
import { buildBackupFilename, exportWorkspaceBackup, triggerJsonDownload } from '../dashboard/workspaceTransfer';
import { SettingsDialog } from '../settings/SettingsDialog';
import type {
  CanvasRecord,
  CanvasSnapshot,
  Position,
  Viewport,
  WorkspaceRecord,
  WorkspaceTag,
} from '@/core/domain/canvas';
import {
  buildProjectLinkTargetIndex,
  getNodeDisplayName,
} from '@/core/domain/cardLinks';
import type { DataRepository } from '@/core/repositories/data-repository';
import { demoIds } from '@/infrastructure/database/dexie/demo-data';
import { openNexoraRepository } from '@/infrastructure/database/dexie/dexie-repository';
import { useCanvasHistory } from '@/stores/useCanvasHistory';
import { Board } from '../board/Board';
import { ImageRepositoryContext } from '../board/ImageRepository';
import { CanvasDialog } from '../relations';
import { DeleteCanvasControl } from './DeleteCanvasControl';
import { ElementsPanel } from './ElementsPanel';
import { TagsDialog } from './TagsDialog';
import {
  WorkspaceManageDialog,
  type WorkspaceManageDialogKind,
} from './WorkspaceManageDialog';
import type { BoardLocateRequest } from './canvas-elements';
import type { WorkspaceOrganizationRepository } from './workspace-organization';
import {
  buildCanvasChoices,
  buildCanvasTrail,
  buildCanvasTree,
  filterCanvasTree,
  type CanvasTreeNode,
} from './workspace-tree';
import './WorkspacePage.css';

interface LinkReturnEntry {
  sourceCanvasId: string;
  sourceNodeId: string;
  sourceLabel: string;
  sourceViewport: Viewport;
}

interface LoadedCanvasData {
  workspace: WorkspaceRecord;
  canvases: CanvasRecord[];
  snapshot: CanvasSnapshot;
  projectSnapshots: CanvasSnapshot[];
}

interface PendingInsert {
  kind: 'subcanvas' | 'reference';
  point: Position;
}

type LoadState =
  | { kind: 'loading' }
  | { kind: 'ready'; data: LoadedCanvasData }
  | { kind: 'not-found'; workspaceId: string }
  | { kind: 'error'; message: string };

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return target.closest('[contenteditable="true"]') !== null;
}

function escapeAttr(value: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(value);
  }
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function getViewportIsCompact(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerWidth <= 900;
}

interface TreeBranchProps {
  nodes: CanvasTreeNode[];
  depth: number;
  currentCanvasId: string;
  onSelectCanvas: (canvasId: string) => void;
}

function TreeBranch({ nodes, depth, currentCanvasId, onSelectCanvas }: TreeBranchProps) {
  return (
    <>
      {nodes.map((node) => {
        const isCurrent = node.canvas.id === currentCanvasId;
        const style = { '--nx-depth': depth } as CSSProperties;
        return (
          <li key={node.canvas.id}>
            <button
              type="button"
              className="nx-ws-tree-btn"
              style={style}
              aria-current={isCurrent ? 'page' : undefined}
              onClick={() => onSelectCanvas(node.canvas.id)}
            >
              <span className="nx-ws-tree-label">{node.canvas.name}</span>
            </button>
            {node.children.length > 0 && (
              <ul className="nx-ws-tree-group">
                <TreeBranch
                  nodes={node.children}
                  depth={depth + 1}
                  currentCanvasId={currentCanvasId}
                  onSelectCanvas={onSelectCanvas}
                />
              </ul>
            )}
          </li>
        );
      })}
    </>
  );
}

interface WorkspaceCanvasSessionProps {
  repository: DataRepository;
  isDemo: boolean;
  workspace: WorkspaceRecord;
  canvases: CanvasRecord[];
  initialSnapshot: CanvasSnapshot;
  projectSnapshots: CanvasSnapshot[];
  focusNodeId: string | null;
  focusGroupId?: string | null;
  focusRevealDescription?: boolean;
  focusQuery?: string | null;
  returnNodeId: string | null;
  returnEntry: LinkReturnEntry | null;
  pendingRestoreViewport: Viewport | null;
  onConsumeRestoreViewport: () => void;
  onPushLinkReturn: (entry: LinkReturnEntry) => void;
  onPopLinkReturn: () => void;
  navOpen: boolean;
  navPinned: boolean;
  navTab: 'canvases' | 'elements';
  onNavOpenChange: (open: boolean) => void;
  onNavPinnedChange: (pinned: boolean) => void;
  onNavTabChange: (tab: 'canvases' | 'elements') => void;
  onCanvasesUpdated: (canvases: CanvasRecord[]) => void;
  onReloadSession: (options?: { remount?: boolean }) => Promise<void>;
  onRecordReturnNode: (canvasId: string, nodeId: string) => void;
  onConsumeReturnNode: (canvasId: string) => void;
  onNavigateCanvas: (canvasId: string) => void;
  onNavigateDashboard: () => void;
  activeFlushRef: RefObject<(() => Promise<void>) | null>;
}

function WorkspaceCanvasSession({
  repository,
  isDemo,
  workspace,
  canvases,
  initialSnapshot,
  projectSnapshots,
  focusNodeId,
  focusGroupId = null,
  focusRevealDescription = false,
  focusQuery = null,
  returnNodeId,
  returnEntry,
  pendingRestoreViewport,
  onConsumeRestoreViewport,
  onPushLinkReturn,
  onPopLinkReturn,
  navOpen,
  navPinned,
  navTab,
  onNavOpenChange,
  onNavPinnedChange,
  onNavTabChange,
  onCanvasesUpdated,
  onReloadSession,
  onRecordReturnNode,
  onConsumeReturnNode,
  onNavigateCanvas,
  onNavigateDashboard,
  activeFlushRef,
}: WorkspaceCanvasSessionProps) {
  const navigate = useNavigate();
  const history = useCanvasHistory(repository, initialSnapshot);
  const { snapshot, commit, viewport, undo, redo, canUndo, canRedo, status, flush, retry, acceptPersisted } =
    history;
  const commitBoardChange = useCallback((next: CanvasSnapshot) => {
    commit(next);
    retry();
  }, [commit, retry]);

  const [selectionSeed, setSelectionSeed] = useState<string | null>(() => {
    if (focusNodeId && initialSnapshot.nodes.some((node) => node.id === focusNodeId)) {
      return focusNodeId;
    }
    if (returnNodeId) return returnNodeId;
    if (initialSnapshot.canvas.id === demoIds.port) return demoIds.dock;
    if (
      initialSnapshot.canvas.id === demoIds.lighthouse &&
      initialSnapshot.nodes.some((node) => node.id === 'lente-do-farol')
    ) return 'lente-do-farol';
    return null;
  });
  const [pendingInsert, setPendingInsert] = useState<PendingInsert | null>(null);
  const [manageDialog, setManageDialog] = useState<WorkspaceManageDialogKind | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [tagsDialogOpen, setTagsDialogOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [ellipsisOpen, setEllipsisOpen] = useState(false);
  const [isCompactViewport, setIsCompactViewport] = useState(getViewportIsCompact);
  const [treeQuery, setTreeQuery] = useState('');
  const [locateRequest, setLocateRequest] = useState<BoardLocateRequest | undefined>(undefined);

  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;

  const navigatingRef = useRef(false);
  const locateSeqRef = useRef(0);
  const navToggleRef = useRef<HTMLButtonElement>(null);
  const ellipsisBtnRef = useRef<HTMLButtonElement>(null);
  const ellipsisWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    activeFlushRef.current = flush;
    return () => {
      if (activeFlushRef.current === flush) {
        activeFlushRef.current = null;
      }
    };
  }, [activeFlushRef, flush]);

  const initialReturnNodeRef = useRef(returnNodeId);
  const initialFocusNodeRef = useRef(focusNodeId);
  const appliedFocusNodeRef = useRef<string | null>(null);
  const appliedFocusGroupRef = useRef<string | null>(null);

  useEffect(() => {
    if (!focusNodeId) {
      appliedFocusNodeRef.current = null;
      return;
    }
    if (appliedFocusNodeRef.current === focusNodeId) return;
    if (!snapshotRef.current.nodes.some((node) => node.id === focusNodeId)) return;

    appliedFocusNodeRef.current = focusNodeId;
    const seq = ++locateSeqRef.current;
    setLocateRequest({
      kind: 'node',
      id: focusNodeId,
      seq,
      ...(focusRevealDescription ? { revealDescription: true } : {}),
      ...(focusQuery ? { query: focusQuery } : {}),
      ...(pendingRestoreViewport ? { viewport: pendingRestoreViewport } : {}),
    });
    if (pendingRestoreViewport) {
      onConsumeRestoreViewport();
    }
  }, [focusNodeId, focusRevealDescription, focusQuery, snapshot.canvas.id, pendingRestoreViewport, onConsumeRestoreViewport]);

  useEffect(() => {
    if (!focusGroupId) {
      appliedFocusGroupRef.current = null;
      return;
    }
    if (appliedFocusGroupRef.current === focusGroupId) return;
    if (!snapshotRef.current.groups.some((group) => group.id === focusGroupId)) return;

    appliedFocusGroupRef.current = focusGroupId;
    const seq = ++locateSeqRef.current;
    setLocateRequest({
      kind: 'group',
      id: focusGroupId,
      seq,
      ...(pendingRestoreViewport ? { viewport: pendingRestoreViewport } : {}),
    });
    if (pendingRestoreViewport) {
      onConsumeRestoreViewport();
    }
  }, [focusGroupId, snapshot.canvas.id, pendingRestoreViewport, onConsumeRestoreViewport]);

  useEffect(() => {
    const targetNodeId = initialReturnNodeRef.current;
    if (!targetNodeId || initialFocusNodeRef.current) return;

    const frameId = window.requestAnimationFrame(() => {
      onConsumeReturnNode(initialSnapshot.canvas.id);
      const escaped = escapeAttr(targetNodeId);
      const selector = `[data-id="${escaped}"], [data-node-id="${escaped}"]`;
      const target = document.querySelector<HTMLElement>(selector);
      if (target && !target.contains(document.activeElement)) {
        if (target.tabIndex < 0) {
          target.setAttribute('tabindex', '-1');
        }
        target.focus({ preventScroll: true });
      }
    });

    return () => window.cancelAnimationFrame(frameId);
  }, [initialSnapshot.canvas.id, onConsumeReturnNode]);

  useEffect(() => {
    const handleResize = () => {
      setIsCompactViewport(getViewportIsCompact());
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    if (!ellipsisOpen) return;
    ellipsisWrapRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const handlePointerDown = (event: PointerEvent) => {
      if (
        ellipsisWrapRef.current &&
        event.target instanceof Node &&
        !ellipsisWrapRef.current.contains(event.target)
      ) {
        setEllipsisOpen(false);
      }
    };
    window.addEventListener('pointerdown', handlePointerDown);
    return () => window.removeEventListener('pointerdown', handlePointerDown);
  }, [ellipsisOpen]);

  useEffect(() => {
    const anyModalOpen =
      pendingInsert !== null ||
      manageDialog !== null ||
      deleteDialogOpen ||
      tagsDialogOpen ||
      settingsOpen;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing) return;

      if (event.key === 'Escape' && !anyModalOpen) {
        if (ellipsisOpen) {
          event.preventDefault();
          setEllipsisOpen(false);
          ellipsisBtnRef.current?.focus();
          return;
        }
        if (navOpen && !navPinned) {
          event.preventDefault();
          onNavOpenChange(false);
          navToggleRef.current?.focus();
          return;
        }
      }

      if (anyModalOpen || isEditableTarget(event.target)) return;

      const mod = event.ctrlKey || event.metaKey;
      if (!mod) return;

      const key = event.key.toLowerCase();
      if (key === 'z' && !event.shiftKey && !event.altKey) {
        if (canUndo) {
          event.preventDefault();
          undo();
        }
        return;
      }
      if ((key === 'z' && event.shiftKey && !event.altKey) || (key === 'y' && !event.shiftKey && !event.altKey)) {
        if (canRedo) {
          event.preventDefault();
          redo();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    canRedo,
    canUndo,
    deleteDialogOpen,
    ellipsisOpen,
    manageDialog,
    navOpen,
    navPinned,
    onNavOpenChange,
    pendingInsert,
    redo,
    settingsOpen,
    tagsDialogOpen,
    undo,
  ]);

  const safeTransition = useCallback(
    async (action: () => void) => {
      if (navigatingRef.current) return;
      navigatingRef.current = true;
      try {
        await flush();
        action();
      } catch {
        // O erro de salvamento permanece visível no indicador superior com ação de tentar novamente.
      } finally {
        navigatingRef.current = false;
      }
    },
    [flush],
  );

  const handleBoardNavigate = useCallback(
    (targetCanvasId: string, nodeId: string) => {
      if (targetCanvasId === snapshotRef.current.canvas.id) return;
      void safeTransition(() => {
        onRecordReturnNode(snapshotRef.current.canvas.id, nodeId);
        onNavigateCanvas(targetCanvasId);
      });
    },
    [onNavigateCanvas, onRecordReturnNode, safeTransition],
  );

  const linkTargetIndex = useMemo(() => {
    const mergedSnapshots = projectSnapshots.some((item) => item.canvas.id === snapshot.canvas.id)
      ? projectSnapshots.map((item) => (item.canvas.id === snapshot.canvas.id ? snapshot : item))
      : [...projectSnapshots, snapshot];
    return buildProjectLinkTargetIndex(canvases, mergedSnapshots);
  }, [canvases, projectSnapshots, snapshot]);

  const handleNavigateCardLink = useCallback(
    (
      sourceNodeId: string,
      targetCanvasId: string,
      targetId: string,
      targetKind: 'node' | 'group' = 'node',
    ) => {
      const currentSnapshot = snapshotRef.current;
      const sourceNode = currentSnapshot.nodes.find((node) => node.id === sourceNodeId);
      const sourceLabel = sourceNode ? getNodeDisplayName(sourceNode) : 'origem';
      const entry: LinkReturnEntry = {
        sourceCanvasId: currentSnapshot.canvas.id,
        sourceNodeId,
        sourceLabel,
        sourceViewport: { ...currentSnapshot.canvas.viewport },
      };
      onPushLinkReturn(entry);

      if (targetCanvasId === currentSnapshot.canvas.id) {
        const seq = ++locateSeqRef.current;
        setLocateRequest({
          kind: targetKind,
          id: targetId,
          seq,
        });
        return;
      }

      const queryKey = targetKind === 'group' ? 'group' : 'node';
      void safeTransition(() => {
        onRecordReturnNode(currentSnapshot.canvas.id, sourceNodeId);
        navigate(
          `/workspace/${encodeURIComponent(workspace.id)}/canvas/${encodeURIComponent(targetCanvasId)}?${queryKey}=${encodeURIComponent(targetId)}`,
        );
      });
    },
    [navigate, onPushLinkReturn, onRecordReturnNode, safeTransition, workspace.id],
  );

  const handleReturnFromLink = useCallback(() => {
    if (!returnEntry) return;
    if (returnEntry.sourceCanvasId === snapshotRef.current.canvas.id) {
      const seq = ++locateSeqRef.current;
      setLocateRequest({
        kind: 'node',
        id: returnEntry.sourceNodeId,
        seq,
        viewport: returnEntry.sourceViewport,
      });
      onPopLinkReturn();
      return;
    }

    onPopLinkReturn();
    void safeTransition(() => {
      navigate(
        `/workspace/${encodeURIComponent(workspace.id)}/canvas/${encodeURIComponent(returnEntry.sourceCanvasId)}?node=${encodeURIComponent(returnEntry.sourceNodeId)}`,
      );
    });
  }, [navigate, onPopLinkReturn, returnEntry, safeTransition, workspace.id]);

  const handleSelectTreeCanvas = useCallback(
    (targetCanvasId: string) => {
      if (targetCanvasId === snapshotRef.current.canvas.id) {
        if (!navPinned && typeof window !== 'undefined' && window.innerWidth <= 1100) {
          onNavOpenChange(false);
        }
        return;
      }
      void safeTransition(() => {
        if (!navPinned && typeof window !== 'undefined' && window.innerWidth <= 1100) {
          onNavOpenChange(false);
        }
        setEllipsisOpen(false);
        onNavigateCanvas(targetCanvasId);
      });
    },
    [navPinned, onNavOpenChange, onNavigateCanvas, safeTransition],
  );

  const handleLocateElement = useCallback(
    (
      kind: 'node' | 'group',
      id: string,
      options?: { revealDescription?: boolean; query?: string },
    ) => {
      const seq = ++locateSeqRef.current;
      setLocateRequest({
        kind,
        id,
        seq,
        ...(options?.revealDescription ? { revealDescription: true } : {}),
        ...(options?.query ? { query: options.query } : {}),
      });
      if (!navPinned) {
        onNavOpenChange(false);
      }
    },
    [navPinned, onNavOpenChange],
  );

  const handleGoDashboard = useCallback(() => {
    void safeTransition(() => {
      setEllipsisOpen(false);
      onNavigateDashboard();
    });
  }, [onNavigateDashboard, safeTransition]);

  const handleBoardInsert = useCallback(
    (kind: 'subcanvas' | 'reference', point: Position) => {
      void safeTransition(() => {
        setPendingInsert({ kind, point });
      });
    },
    [safeTransition],
  );

  const handleBoardSelect = useCallback((_id: string | null) => {
    // Mantemos selectionSeed para seleção inicial, retorno do pai e novo cartão inserido.
  }, []);

  const handleConfirmInsert = useCallback(
    async (nameOrTargetId: string) => {
      if (!pendingInsert) return;
      await flush();

      const currentSnapshot = snapshotRef.current;

      if (pendingInsert.kind === 'subcanvas') {
        const { canvas: createdCanvas, card } = await repository.createSubcanvas(
          currentSnapshot.canvas.id,
          nameOrTargetId,
          pendingInsert.point,
        );
        const updatedCanvases = [...canvases, createdCanvas];
        onCanvasesUpdated(updatedCanvases);
        acceptPersisted({
          ...currentSnapshot,
          nodes: [...currentSnapshot.nodes, card],
        });
        setSelectionSeed(card.id);
        setPendingInsert(null);
        return;
      }

      const card = await repository.linkCanvas(
        currentSnapshot.canvas.id,
        nameOrTargetId,
        pendingInsert.point,
      );
      acceptPersisted({
        ...currentSnapshot,
        nodes: [...currentSnapshot.nodes, card],
      });
      setSelectionSeed(card.id);
      setPendingInsert(null);
    },
    [acceptPersisted, canvases, flush, onCanvasesUpdated, pendingInsert, repository],
  );

  const handleConfirmManage = useCallback(
    async (nextName: string) => {
      if (!manageDialog) return;
      const orgRepo: WorkspaceOrganizationRepository = repository;

      await flush();

      if (manageDialog === 'create-root') {
        if (typeof orgRepo.createRootCanvas !== 'function') {
          throw new Error('Criação de canvas raiz indisponível nesta versão do armazenamento.');
        }
        const created = await orgRepo.createRootCanvas(workspace.id, nextName);
        const listed = await repository.listCanvases(workspace.id);
        const nextCanvases = listed.some((canvas) => canvas.id === created.id)
          ? listed
          : [...listed, created];
        onCanvasesUpdated(nextCanvases);
        setManageDialog(null);
        if (!navPinned && typeof window !== 'undefined' && window.innerWidth <= 1100) {
          onNavOpenChange(false);
        }
        onNavigateCanvas(created.id);
        return;
      }

      if (manageDialog === 'rename-workspace') {
        if (typeof orgRepo.renameWorkspace !== 'function') {
          throw new Error('Renomeação de projeto indisponível nesta versão do armazenamento.');
        }
        await orgRepo.renameWorkspace(workspace.id, nextName);
        await onReloadSession({ remount: false });
        setManageDialog(null);
        return;
      }

      if (typeof orgRepo.renameCanvas !== 'function') {
        throw new Error('Renomeação de canvas indisponível nesta versão do armazenamento.');
      }
      await orgRepo.renameCanvas(snapshotRef.current.canvas.id, nextName);
      await onReloadSession({ remount: true });
      setManageDialog(null);
    },
    [
      flush,
      manageDialog,
      navPinned,
      onCanvasesUpdated,
      onNavOpenChange,
      onNavigateCanvas,
      onReloadSession,
      repository,
      workspace.id,
    ],
  );

  const handleDeleteCanvas = useCallback(async () => {
    const orgRepo: WorkspaceOrganizationRepository = repository;
    if (typeof orgRepo.deleteCanvas !== 'function') {
      throw new Error('Exclusão de canvas indisponível nesta versão do armazenamento.');
    }

    await flush();

    const currentCanvasId = snapshotRef.current.canvas.id;
    const survivingCanvasId = await orgRepo.deleteCanvas(currentCanvasId);
    onConsumeReturnNode(currentCanvasId);
    if (!navPinned && typeof window !== 'undefined' && window.innerWidth <= 1100) {
      onNavOpenChange(false);
    }
    onNavigateCanvas(survivingCanvasId);
  }, [flush, navPinned, onConsumeReturnNode, onNavOpenChange, onNavigateCanvas, repository]);

  const handleDeleteSubcanvasFromBoard = useCallback(async (canvasId: string) => {
    const orgRepo: WorkspaceOrganizationRepository = repository;
    if (typeof orgRepo.deleteCanvas !== 'function') {
      throw new Error('Exclusão de canvas indisponível nesta versão do armazenamento.');
    }
    const target = canvases.find((canvas) => canvas.id === canvasId);
    if (!target || target.parentCanvasId !== snapshotRef.current.canvas.id) {
      throw new Error('Este subcanvas não pertence ao quadro atual.');
    }

    await flush();
    await orgRepo.deleteCanvas(canvasId);
    const [updatedCanvases, updatedSnapshot] = await Promise.all([
      repository.listCanvases(workspace.id),
      repository.getCanvas(snapshotRef.current.canvas.id),
    ]);
    if (!updatedSnapshot) throw new Error('Não foi possível atualizar o quadro após a exclusão.');
    acceptPersisted(updatedSnapshot);
    onCanvasesUpdated(updatedCanvases);
  }, [repository, canvases, flush, workspace.id, acceptPersisted, onCanvasesUpdated]);

  const handleSaveTags = useCallback(
    async (nextTags: WorkspaceTag[], nextTagIds: string[]) => {
      if (typeof repository.saveTags !== 'function') {
        throw new Error('Gerenciamento de tags indisponível nesta versão do armazenamento.');
      }
      await flush();
      await repository.saveTags(
        workspace.id,
        nextTags,
        snapshotRef.current.canvas.id,
        nextTagIds,
      );
      await onReloadSession({ remount: false });
      setTagsDialogOpen(false);
    },
    [flush, onReloadSession, repository, workspace.id],
  );

  const currentCanvasRecord = useMemo(
    () => canvases.find((item) => item.id === snapshot.canvas.id) ?? snapshot.canvas,
    [canvases, snapshot.canvas],
  );
  const currentCanvasTagIds = currentCanvasRecord.tagIds ?? [];
  const workspaceTags = workspace.tags ?? [];

  const trail = useMemo(
    () => buildCanvasTrail(canvases, snapshot.canvas.id),
    [canvases, snapshot.canvas.id],
  );

  const tree = useMemo(() => buildCanvasTree(canvases), [canvases]);
  const filteredTree = useMemo(
    () => filterCanvasTree(tree, treeQuery),
    [tree, treeQuery],
  );

  const choices = useMemo(
    () => buildCanvasChoices(workspace.name, canvases, snapshot.canvas.id),
    [canvases, snapshot.canvas.id, workspace.name],
  );

  const shouldCollapseTrail = (isCompactViewport && trail.length > 1) || trail.length > 4;
  const collapsedAncestors = shouldCollapseTrail ? trail.slice(0, -1) : [];
  const visibleTrail = shouldCollapseTrail ? trail.slice(-1) : trail;

  return (
    <>
      <div className="nx-ws-board-host">
        <ImageRepositoryContext.Provider value={repository}>
          <Board
            key={snapshot.canvas.id}
            snapshot={snapshot}
            initialSelection={selectionSeed}
            locateRequest={locateRequest}
            onCommit={commitBoardChange}
            onBackup={isDemo ? undefined : async () => {
              await flush();
              const json = await exportWorkspaceBackup(workspace.id);
              triggerJsonDownload(buildBackupFilename(workspace.name), json);
            }}
            onViewport={viewport}
            onNavigate={handleBoardNavigate}
            onNavigateCardLink={handleNavigateCardLink}
            linkTargetIndex={linkTargetIndex}
            onInsert={handleBoardInsert}
            onSelect={handleBoardSelect}
            subcanvasNames={Object.fromEntries(canvases.map((canvas) => [canvas.id, canvas.name]))}
            onDeleteSubcanvas={handleDeleteSubcanvasFromBoard}
            projectDefaultStyles={workspace.defaultStyles}
            onSaveProjectDefaultStyle={async (nodeType, preset) => {
              await flush();
              const nextDefaults = { ...(workspace.defaultStyles ?? {}) }
              if (preset === null) {
                delete nextDefaults[nodeType]
              } else {
                nextDefaults[nodeType] = preset
              }
              await repository.saveWorkspaceDefaultStyles?.(
                workspace.id,
                Object.keys(nextDefaults).length > 0 ? nextDefaults : undefined,
              )
              await onReloadSession({ remount: false })
            }}
          />
        </ImageRepositoryContext.Provider>
      </div>

      <header className="nx-ws-topbar">
        <div className="nx-ws-bar">
          <button
            ref={navToggleRef}
            type="button"
            className="nx-ws-icon-btn"
            aria-label={navOpen ? 'Fechar painel de navegação' : 'Abrir painel de navegação'}
            title={navOpen ? 'Fechar navegação' : 'Abrir navegação'}
            aria-expanded={navOpen}
            aria-controls="workspace-nav-panel"
            onClick={() => onNavOpenChange(!navOpen)}
          >
            <NexoraMark size={18} />
          </button>

          <span className="nx-ws-divider" aria-hidden="true" />

          {returnEntry && (
            <button
              type="button"
              className="nx-link-return-btn"
              data-testid="link-return-btn"
              aria-label={`Voltar para ${returnEntry.sourceLabel}`}
              title={`Voltar para ${returnEntry.sourceLabel}`}
              onClick={handleReturnFromLink}
            >
              <ArrowLeft size={14} strokeWidth={1.75} aria-hidden="true" />
              <span className="nx-link-return-label">Voltar para {returnEntry.sourceLabel}</span>
            </button>
          )}

          {isDemo && (
            <button
              type="button"
              className="nx-ws-demo"
              aria-label="Demonstração · Voltar aos meus projetos"
              title="Voltar aos meus projetos"
              onClick={() => void safeTransition(() => navigate('/'))}
            >
              <span>Demonstração</span><span aria-hidden="true">Demo</span>
            </button>
          )}
          <nav className="nx-ws-breadcrumb" aria-label="Caminho do canvas">
            <ol className="nx-ws-crumb-list">
              <li className="nx-ws-crumb-item">
                <button
                  type="button"
                  className="nx-ws-crumb-btn"
                  onClick={handleGoDashboard}
                >
                  {workspace.name}
                </button>
              </li>

              {collapsedAncestors.length > 0 && (
                <li className="nx-ws-crumb-item">
                  <span className="nx-ws-crumb-sep" aria-hidden="true">
                    /
                  </span>
                  <div
                    ref={ellipsisWrapRef}
                    className="nx-ws-ellipsis-wrap"
                    onBlur={(event) => {
                      if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) {
                        setEllipsisOpen(false);
                      }
                    }}
                  >
                    <button
                      ref={ellipsisBtnRef}
                      type="button"
                      className="nx-ws-crumb-btn"
                      aria-label="Mostrar níveis intermediários"
                      aria-haspopup="menu"
                      aria-expanded={ellipsisOpen}
                      onClick={() => setEllipsisOpen((open) => !open)}
                    >
                      …
                    </button>
                    {ellipsisOpen && (
                      <div
                        className="nx-ws-ellipsis-menu"
                        role="menu"
                        aria-label="Níveis intermediários"
                        onKeyDown={(event) => {
                          const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
                          const index = items.findIndex((item) => item === document.activeElement);
                          const count = items.length;
                          const nextIndex = {
                            ArrowDown: (index + 1) % count,
                            ArrowUp: (index + count - 1) % count,
                            Home: 0,
                            End: count - 1,
                          }[event.key];
                          if (nextIndex === undefined) return;
                          event.preventDefault();
                          items[nextIndex]?.focus();
                        }}
                      >
                        {collapsedAncestors.map((ancestor) => (
                          <button
                            key={ancestor.id}
                            type="button"
                            role="menuitem"
                            className="nx-ws-ellipsis-item"
                            onClick={() => handleSelectTreeCanvas(ancestor.id)}
                          >
                            {ancestor.name}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </li>
              )}

              {visibleTrail.map((item, index) => {
                const isLast = index === visibleTrail.length - 1;
                return (
                  <Fragment key={item.id}>
                    <li className="nx-ws-crumb-item">
                      <span className="nx-ws-crumb-sep" aria-hidden="true">
                        /
                      </span>
                      {isLast ? (
                        <span className="nx-ws-crumb-current" aria-current="page">
                          {item.name}
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="nx-ws-crumb-btn"
                          onClick={() => handleSelectTreeCanvas(item.id)}
                        >
                          {item.name}
                        </button>
                      )}
                    </li>
                  </Fragment>
                );
              })}
            </ol>

            <button
              type="button"
              className="nx-ws-crumb-chevron"
              aria-label="Alternar árvore de canvases"
              title="Árvore de canvases"
              aria-expanded={navOpen}
              onClick={() => onNavOpenChange(!navOpen)}
            >
              <ChevronDown size={14} strokeWidth={1.5} aria-hidden="true" />
            </button>
          </nav>

          <div
            role="status"
            aria-live="polite"
            className={`nx-ws-save${status === 'error' ? ' nx-ws-save-error' : ''}`}
          >
            {status === 'pending' && (
              <span
                className="nx-ws-save-icon"
                title="Alterações pendentes"
                aria-label="Alterações pendentes"
              >
                <span className="nx-ws-save-dot" aria-hidden="true" />
                <span className="nx-ws-save-progress">Alterações pendentes</span>
              </span>
            )}

            {status === 'saving' && (
              <span
                className="nx-ws-save-icon"
                title="Salvando…"
                aria-label="Salvando…"
              >
                <span className="nx-ws-save-dots" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </span>
                <span className="nx-ws-save-progress">Salvando…</span>
              </span>
            )}

            {status === 'saved' && (
              <span
                className="nx-ws-save-icon"
                title="Salvo localmente"
                aria-label="Salvo localmente"
              >
                <Check size={15} strokeWidth={1.75} aria-hidden="true" />
                <span className="nx-ws-sr-only">Salvo localmente</span>
              </span>
            )}

            {status === 'error' && (
              <>
                <AlertCircle size={15} strokeWidth={1.75} aria-hidden="true" />
                <span className="nx-ws-save-error-text">Não foi possível salvar</span>
                <button
                  type="button"
                  className="nx-ws-retry-btn"
                  onClick={retry}
                >
                  Tentar novamente
                </button>
              </>
            )}
          </div>
        </div>

        <div className="nx-ws-bar nx-ws-bar-right" role="group" aria-label="Ações do editor">
          <button
            type="button"
            className="nx-ws-icon-btn"
            aria-label="Desfazer"
            title="Desfazer (Ctrl+Z)"
            disabled={!canUndo}
            onClick={undo}
          >
            <Undo2 size={18} strokeWidth={1.5} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="nx-ws-icon-btn"
            aria-label="Refazer"
            title="Refazer (Ctrl+Shift+Z)"
            disabled={!canRedo}
            onClick={redo}
          >
            <Redo2 size={18} strokeWidth={1.5} aria-hidden="true" />
          </button>
          <span className="nx-ws-divider" aria-hidden="true" />
          <button
            type="button"
            className="nx-ws-icon-btn"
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

      {settingsOpen && (
        <SettingsDialog
          demo={isDemo}
          currentProjectId={workspace.id}
          beforeTransfer={flush}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {navOpen && (
        <aside
          id="workspace-nav-panel"
          className={`nx-ws-nav-panel${navPinned ? ' nx-ws-nav-panel-pinned' : ''}`}
          data-pinned={navPinned ? 'true' : 'false'}
          aria-label="Navegação do projeto"
          onPointerLeave={(event) => {
            if (event.pointerType !== 'mouse' || navPinned) return;
            if (event.currentTarget.contains(document.activeElement)) {
              navToggleRef.current?.focus();
            }
            onNavOpenChange(false);
          }}
        >
          <div className="nx-ws-nav-dashboard">
            <button
              type="button"
              className="nx-ws-panel-action"
              onClick={handleGoDashboard}
            >
              <FolderKanban size={16} strokeWidth={1.5} aria-hidden="true" />
              <span>Voltar ao Dashboard</span>
            </button>
          </div>

          <div className="nx-ws-nav-header">
            <div className="nx-ws-nav-title-group">
              <span className="nx-ws-nav-eyebrow">Projeto</span>
              <h2 className="nx-ws-nav-title">{workspace.name}</h2>
            </div>
            <div className="nx-ws-nav-header-actions">
              <button
                type="button"
                className={`nx-ws-icon-btn nx-ws-nav-close${navPinned ? ' nx-ws-pin-active' : ''}`}
                aria-label="Fixar painel"
                title={navPinned ? 'Desafixar painel' : 'Fixar painel'}
                aria-pressed={navPinned}
                onClick={() => onNavPinnedChange(!navPinned)}
              >
                <Pin size={15} strokeWidth={1.5} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="nx-ws-icon-btn nx-ws-nav-close"
                aria-label="Fechar painel de navegação"
                title="Fechar"
                onClick={() => {
                  onNavOpenChange(false);
                  navToggleRef.current?.focus();
                }}
              >
                <X size={16} strokeWidth={1.5} aria-hidden="true" />
              </button>
            </div>
          </div>

          <div
            className="nx-ws-nav-tabs"
            role="tablist"
            aria-label="Seções de navegação"
            onKeyDown={(event) => {
              if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
                event.preventDefault();
                const nextTab = navTab === 'canvases' ? 'elements' : 'canvases';
                onNavTabChange(nextTab);
                const nextBtn = event.currentTarget.querySelector<HTMLButtonElement>(
                  `#workspace-nav-tab-${nextTab}`,
                );
                nextBtn?.focus();
              } else if (event.key === 'Home') {
                event.preventDefault();
                onNavTabChange('canvases');
                event.currentTarget
                  .querySelector<HTMLButtonElement>('#workspace-nav-tab-canvases')
                  ?.focus();
              } else if (event.key === 'End') {
                event.preventDefault();
                onNavTabChange('elements');
                event.currentTarget
                  .querySelector<HTMLButtonElement>('#workspace-nav-tab-elements')
                  ?.focus();
              }
            }}
          >
            <button
              id="workspace-nav-tab-canvases"
              type="button"
              role="tab"
              className="nx-ws-nav-tab"
              aria-selected={navTab === 'canvases'}
              aria-controls="workspace-nav-tabpanel-canvases"
              tabIndex={navTab === 'canvases' ? 0 : -1}
              onClick={() => onNavTabChange('canvases')}
            >
              Canvases
            </button>
            <button
              id="workspace-nav-tab-elements"
              type="button"
              role="tab"
              className="nx-ws-nav-tab"
              aria-selected={navTab === 'elements'}
              aria-controls="workspace-nav-tabpanel-elements"
              tabIndex={navTab === 'elements' ? 0 : -1}
              onClick={() => onNavTabChange('elements')}
            >
              Elementos
            </button>
          </div>

          {navTab === 'canvases' ? (
            <div
              id="workspace-nav-tabpanel-canvases"
              role="tabpanel"
              aria-labelledby="workspace-nav-tab-canvases"
              className="nx-ws-canvases-tab"
            >
              <div className="nx-ws-nav-section-row">
                <p className="nx-ws-nav-section-label">Canvases</p>
              </div>

              {!isDemo && (
                <>
                  <button
                    type="button"
                    className="nx-ws-nav-inline-btn"
                    title={`Criar canvas principal na raiz de ${workspace.name}, sem canvas pai`}
                    onClick={() => setManageDialog('create-root')}
                  >
                    <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
                    <span>Novo canvas principal</span>
                  </button>
                  <p className="nx-ws-empty-text">
                    Cria na raiz de {workspace.name} (sem canvas pai). Para filho ou referência no
                    quadro, use Criar subcanvas ou Vincular canvas na barra.
                  </p>
                </>
              )}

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
                  aria-label="Buscar canvases"
                  placeholder="Buscar canvases"
                  autoComplete="off"
                  data-1p-ignore
                  data-bwignore="true"
                  data-lpignore="true"
                  data-form-type="other"
                  value={treeQuery}
                  onChange={(event) => setTreeQuery(event.target.value)}
                />
                {treeQuery.length > 0 && (
                  <button
                    type="button"
                    className="nx-ws-search-clear"
                    aria-label="Limpar busca de canvases"
                    title="Limpar busca"
                    onClick={() => setTreeQuery('')}
                  >
                    <X size={13} strokeWidth={1.75} aria-hidden="true" />
                  </button>
                )}
              </div>

              {filteredTree.length > 0 ? (
                <ul className="nx-ws-tree" role="tree" aria-label="Árvore de canvases">
                  <TreeBranch
                    nodes={filteredTree}
                    depth={0}
                    currentCanvasId={snapshot.canvas.id}
                    onSelectCanvas={handleSelectTreeCanvas}
                  />
                </ul>
              ) : (
                <div className="nx-ws-empty-list" role="status" aria-live="polite">
                  <p className="nx-ws-empty-text">Nenhum canvas encontrado.</p>
                  {treeQuery.trim().length > 0 && (
                    <button
                      type="button"
                      className="nx-ws-empty-reset"
                      onClick={() => setTreeQuery('')}
                    >
                      Limpar busca
                    </button>
                  )}
                </div>
              )}

              {!isDemo && (
                <div className="nx-ws-nav-actions" role="group" aria-label="Organizar projeto">
                  <button
                    type="button"
                    className="nx-ws-panel-action"
                    onClick={() => setTagsDialogOpen(true)}
                  >
                    <Tag size={15} strokeWidth={1.5} aria-hidden="true" />
                    <span>
                      {currentCanvasTagIds.length > 0
                        ? `Tags (${currentCanvasTagIds.length})`
                        : 'Tags'}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="nx-ws-panel-action"
                    onClick={() => setManageDialog('rename-workspace')}
                  >
                    <Pencil size={15} strokeWidth={1.5} aria-hidden="true" />
                    <span>Renomear projeto</span>
                  </button>
                  <button
                    type="button"
                    className="nx-ws-panel-action"
                    onClick={() => setManageDialog('rename-canvas')}
                  >
                    <FilePenLine size={15} strokeWidth={1.5} aria-hidden="true" />
                    <span>Renomear canvas</span>
                  </button>
                  <DeleteCanvasControl
                    canvasName={snapshot.canvas.name}
                    onDelete={handleDeleteCanvas}
                    onOpenChange={setDeleteDialogOpen}
                  />
                </div>
              )}
            </div>
          ) : (
            <ElementsPanel snapshot={snapshot} onLocate={handleLocateElement} />
          )}
        </aside>
      )}

      {pendingInsert !== null && (
        <CanvasDialog
          kind={pendingInsert.kind}
          parent={snapshot.canvas.name}
          choices={choices}
          onConfirm={handleConfirmInsert}
          onClose={() => setPendingInsert(null)}
        />
      )}

      {tagsDialogOpen && !isDemo && (
        <TagsDialog
          workspaceName={workspace.name}
          canvasName={snapshot.canvas.name}
          initialTags={workspaceTags}
          initialSelectedTagIds={currentCanvasTagIds}
          onSave={handleSaveTags}
          onClose={() => setTagsDialogOpen(false)}
        />
      )}

      {manageDialog !== null && (
        <WorkspaceManageDialog
          kind={manageDialog}
          workspaceName={workspace.name}
          initialValue={
            manageDialog === 'rename-workspace'
              ? workspace.name
              : manageDialog === 'rename-canvas'
                ? snapshot.canvas.name
                : ''
          }
          onConfirm={handleConfirmManage}
          onClose={() => setManageDialog(null)}
        />
      )}
    </>
  );
}

export function WorkspacePage() {
  const { workspaceId } = useParams();
  return <WorkspaceRoute key={workspaceId ?? demoIds.workspace} />;
}

function WorkspaceRoute() {
  const { workspaceId, canvasId } = useParams<{
    workspaceId?: string;
    canvasId?: string;
  }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const targetWorkspaceId = workspaceId ?? demoIds.workspace;
  const demo = targetWorkspaceId === demoIds.workspace;
  const targetCanvasId = canvasId ?? demoIds.port;
  const requestedNodeId = useMemo(() => {
    const value = searchParams.get('node')?.trim();
    return value ? value : null;
  }, [searchParams]);
  const requestedGroupId = useMemo(() => {
    const value = searchParams.get('group')?.trim();
    return value ? value : null;
  }, [searchParams]);
  const requestedRevealDescription = searchParams.get('reveal') === '1';
  const requestedSearchQuery = useMemo(() => {
    const value = searchParams.get('q')?.trim();
    return value ? value : null;
  }, [searchParams]);

  const [repository, setRepository] = useState<DataRepository | null>(null);
  const [repoError, setRepoError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [sessionVersion, setSessionVersion] = useState(0);
  const [loadState, setLoadState] = useState<LoadState>({ kind: 'loading' });
  const [navOpen, setNavOpen] = useState(false);
  const [navPinned, setNavPinned] = useState(false);
  const [navTab, setNavTab] = useState<'canvases' | 'elements'>('canvases');

  const returnNodeByCanvasRef = useRef<Map<string, string>>(new Map());
  const [linkReturnStack, setLinkReturnStack] = useState<LinkReturnEntry[]>([]);
  const [pendingRestoreViewport, setPendingRestoreViewport] = useState<Viewport | null>(null);
  const activeFlushRef = useRef<(() => Promise<void>) | null>(null);
  const loadSeqRef = useRef(0);
  const navigationBlocker = useBlocker(({ currentLocation, nextLocation }) =>
    activeFlushRef.current !== null && currentLocation.pathname !== nextLocation.pathname,
  );

  useEffect(() => {
    if (navigationBlocker.state !== 'blocked') return;
    let cancelled = false;
    const continueNavigation = async () => {
      try {
        await activeFlushRef.current?.();
        if (!cancelled) navigationBlocker.proceed();
      } catch {
        // Keep the current canvas and its retry control when saving fails.
        if (!cancelled) navigationBlocker.reset();
      }
    };
    void continueNavigation();
    return () => { cancelled = true; };
  }, [navigationBlocker]);

  useEffect(() => {
    let cancelled = false;
    let openedRepo: DataRepository | null = null;

    setRepoError(null);

    openNexoraRepository({ demo })
      .then((repo) => {
        if (cancelled) {
          repo.close();
          return;
        }
        openedRepo = repo;
        setRepository(repo);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        const message =
          error instanceof Error && error.message.trim().length > 0
            ? error.message
            : 'Não foi possível abrir o armazenamento local.';
        setRepoError(message);
      });

    return () => {
      cancelled = true;
      if (openedRepo) {
        openedRepo.close();
        openedRepo = null;
      }
    };
  }, [reloadTick, demo]);

  useEffect(() => {
    if (repoError) {
      setLoadState({ kind: 'error', message: repoError });
      return;
    }
    if (!repository) {
      setLoadState({ kind: 'loading' });
      return;
    }

    const seq = ++loadSeqRef.current;
    let cancelled = false;

    const loadCanvas = async () => {
      try {
        if (cancelled || seq !== loadSeqRef.current) return;

        const [workspace, canvases, snapshot] = await Promise.all([
          repository.getWorkspace(targetWorkspaceId),
          repository.listCanvases(targetWorkspaceId),
          repository.getCanvas(targetCanvasId),
        ]);

        if (cancelled || seq !== loadSeqRef.current) return;

        if (!workspace || !snapshot || snapshot.canvas.workspaceId !== workspace.id) {
          setLoadState({ kind: 'not-found', workspaceId: targetWorkspaceId });
          return;
        }

        const otherCanvases = canvases.filter((item) => item.id !== snapshot.canvas.id);
        const otherSnapshots = (
          await Promise.all(otherCanvases.map((item) => repository.getCanvas(item.id).catch(() => undefined)))
        ).filter((item): item is CanvasSnapshot => Boolean(item));

        if (cancelled || seq !== loadSeqRef.current) return;

        rememberCanvas(workspace.id, snapshot.canvas.id);
        setLoadState({
          kind: 'ready',
          data: {
            workspace,
            canvases,
            snapshot,
            projectSnapshots: [snapshot, ...otherSnapshots],
          },
        });
      } catch (error: unknown) {
        if (cancelled || seq !== loadSeqRef.current) return;
        const message =
          error instanceof Error && error.message.trim().length > 0
            ? error.message
            : 'Não foi possível carregar o canvas local.';
        setLoadState({ kind: 'error', message });
      }
    };

    void loadCanvas();

    return () => {
      cancelled = true;
    };
  }, [reloadTick, repoError, repository, targetCanvasId, targetWorkspaceId]);

  const handleRecordReturnNode = useCallback((sourceCanvasId: string, nodeId: string) => {
    returnNodeByCanvasRef.current.set(sourceCanvasId, nodeId);
  }, []);

  const handleConsumeReturnNode = useCallback((sourceCanvasId: string) => {
    returnNodeByCanvasRef.current.delete(sourceCanvasId);
  }, []);

  const handlePushLinkReturn = useCallback((entry: LinkReturnEntry) => {
    setLinkReturnStack((prev) => [...prev, entry]);
  }, []);

  const handlePopLinkReturn = useCallback(() => {
    setLinkReturnStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1]!;
      setPendingRestoreViewport(last.sourceViewport);
      return prev.slice(0, -1);
    });
  }, []);

  const handleConsumeRestoreViewport = useCallback(() => {
    setPendingRestoreViewport(null);
  }, []);

  const handleCanvasesUpdated = useCallback((nextCanvases: CanvasRecord[]) => {
    setLoadState((previous) => {
      if (previous.kind !== 'ready') return previous;
      return {
        kind: 'ready',
        data: {
          ...previous.data,
          canvases: nextCanvases,
        },
      };
    });
  }, []);

  const handleReloadSession = useCallback(
    async (options?: { remount?: boolean }) => {
      if (!repository) return;
      const [workspace, canvases, snapshot] = await Promise.all([
        repository.getWorkspace(targetWorkspaceId),
        repository.listCanvases(targetWorkspaceId),
        repository.getCanvas(targetCanvasId),
      ]);

      if (!workspace || !snapshot || snapshot.canvas.workspaceId !== workspace.id) {
        throw new Error('Não foi possível recarregar o canvas após a alteração.');
      }

      const otherCanvases = canvases.filter((item) => item.id !== snapshot.canvas.id);
      const otherSnapshots = (
        await Promise.all(otherCanvases.map((item) => repository.getCanvas(item.id).catch(() => undefined)))
      ).filter((item): item is CanvasSnapshot => Boolean(item));

      setLoadState({
        kind: 'ready',
        data: {
          workspace,
          canvases,
          snapshot,
          projectSnapshots: [snapshot, ...otherSnapshots],
        },
      });
      if (options?.remount) {
        setSessionVersion((version) => version + 1);
      }
    },
    [repository, targetCanvasId, targetWorkspaceId],
  );

  const handleNavigateCanvas = useCallback(
    (nextCanvasId: string) => {
      navigate(`/workspaces/${targetWorkspaceId}/canvases/${nextCanvasId}`);
    },
    [navigate, targetWorkspaceId],
  );

  const handleNavigateDashboard = useCallback(() => {
    navigate(demo ? '/demo' : '/');
  }, [navigate, demo]);

  const handleRetryLoad = useCallback(() => {
    setRepository((current) => {
      if (current) current.close();
      return null;
    });
    setLoadState({ kind: 'loading' });
    setReloadTick((tick) => tick + 1);
  }, []);

  return (
    <main data-testid="editor-root" className="nx-ws-root">
      {loadState.kind === 'loading' && (
        <div className="nx-ws-state" role="status" aria-live="polite">
          <div className="nx-ws-state-card">
            <NexoraMark size={24} />
            <p className="nx-ws-state-message">Carregando canvas…</p>
          </div>
        </div>
      )}

      {loadState.kind === 'error' && (
        <div className="nx-ws-state" role="alert">
          <div className="nx-ws-state-card">
            <AlertCircle size={24} strokeWidth={1.5} color="var(--nexora-error)" aria-hidden="true" />
            <h1 className="nx-ws-state-title">Não foi possível carregar o canvas</h1>
            <p className="nx-ws-state-message">{loadState.message}</p>
            <div className="nx-ws-state-actions">
              <button
                type="button"
                className="nx-ws-state-btn nx-ws-state-btn-primary"
                onClick={handleRetryLoad}
              >
                Tentar novamente
              </button>
              <button
                type="button"
                className="nx-ws-state-btn"
                onClick={handleNavigateDashboard}
              >
                Voltar ao Dashboard
              </button>
            </div>
          </div>
        </div>
      )}

      {loadState.kind === 'not-found' && (
        <div className="nx-ws-state" role="alert">
          <div className="nx-ws-state-card">
            <NexoraMark size={24} />
            <h1 className="nx-ws-state-title">Canvas não encontrado</h1>
            <p className="nx-ws-state-message">
              O canvas solicitado não existe neste projeto local.
            </p>
            <div className="nx-ws-state-actions">
              {demo && <button
                type="button"
                className="nx-ws-state-btn nx-ws-state-btn-primary"
                onClick={() => navigate(`/workspaces/${demoIds.workspace}/canvases/${demoIds.port}`)}
              >
                Abrir Porto das Brumas
              </button>}
              <button
                type="button"
                className="nx-ws-state-btn"
                onClick={handleNavigateDashboard}
              >
                Voltar ao Dashboard
              </button>
            </div>
          </div>
        </div>
      )}

      {loadState.kind === 'ready' && repository !== null && (
        <WorkspaceCanvasSession
          key={`${loadState.data.snapshot.canvas.id}:${sessionVersion}`}
          repository={repository}
          isDemo={demo}
          workspace={loadState.data.workspace}
          canvases={loadState.data.canvases}
          initialSnapshot={loadState.data.snapshot}
          projectSnapshots={loadState.data.projectSnapshots}
          focusNodeId={requestedNodeId}
          focusGroupId={requestedGroupId}
          focusRevealDescription={requestedRevealDescription}
          focusQuery={requestedSearchQuery}
          returnNodeId={returnNodeByCanvasRef.current.get(loadState.data.snapshot.canvas.id) ?? null}
          returnEntry={linkReturnStack[linkReturnStack.length - 1] ?? null}
          pendingRestoreViewport={pendingRestoreViewport}
          onConsumeRestoreViewport={handleConsumeRestoreViewport}
          onPushLinkReturn={handlePushLinkReturn}
          onPopLinkReturn={handlePopLinkReturn}
          navOpen={navOpen}
          navPinned={navPinned}
          navTab={navTab}
          onNavOpenChange={setNavOpen}
          onNavPinnedChange={setNavPinned}
          onNavTabChange={setNavTab}
          onCanvasesUpdated={handleCanvasesUpdated}
          onReloadSession={handleReloadSession}
          onRecordReturnNode={handleRecordReturnNode}
          onConsumeReturnNode={handleConsumeReturnNode}
          onNavigateCanvas={handleNavigateCanvas}
          onNavigateDashboard={handleNavigateDashboard}
          activeFlushRef={activeFlushRef}
        />
      )}
    </main>
  );
}
