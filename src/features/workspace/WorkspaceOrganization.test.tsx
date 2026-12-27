import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { transferableAbortController } from 'node:util';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  CanvasRecord,
  CanvasSnapshot,
  Position,
  Viewport,
  WorkspaceRecord,
} from '@/core/domain/canvas';
import * as dexieRepoModule from '@/infrastructure/database/dexie/dexie-repository';
import { DeleteCanvasControl } from './DeleteCanvasControl';
import { deletionEnabled } from './deletion';
import { WorkspacePage } from './WorkspacePage';
import { WorkspaceManageDialog } from './WorkspaceManageDialog';
import type { WorkspaceOrganizationRepository } from './workspace-organization';

interface MockBoardProps {
  snapshot: CanvasSnapshot;
  initialSelection: string | null;
  onCommit: (next: CanvasSnapshot) => void;
  onViewport: (v: Viewport) => void;
  onNavigate: (id: string, nodeId: string) => void;
  onInsert: (kind: 'subcanvas' | 'reference', point: Position) => void;
  onSelect: (id: string | null) => void;
}

vi.mock('../board/Board', () => ({
  Board: (props: MockBoardProps) => (
    <div
      data-testid="mock-board"
      data-canvas-id={props.snapshot.canvas.id}
      data-canvas-name={props.snapshot.canvas.name}
      data-node-count={String(props.snapshot.nodes.length)}
    >
      {props.snapshot.nodes.map((node) => (
        <div key={node.id} data-id={node.id} tabIndex={-1}>
          {node.data.title}
        </div>
      ))}
      <button
        type="button"
        onClick={() =>
          props.onCommit({
            ...props.snapshot,
            nodes: [
              ...props.snapshot.nodes,
              {
                id: `nota-${props.snapshot.nodes.length + 1}`,
                canvasId: props.snapshot.canvas.id,
                position: { x: 100, y: 100 },
                width: 240,
                height: 120,
                zIndex: 1,
                schemaVersion: 1,
                createdAt: 1,
                updatedAt: 1,
                type: 'text',
                data: {
                  title: `Nota ${props.snapshot.nodes.length + 1}`,
                  content: { type: 'doc', content: [{ type: 'paragraph' }] },
                  presentation: 'note',
                },
              },
            ],
          })
        }
      >
        Adicionar nota
      </button>
    </div>
  ),
}));

function createInMemoryPersonalRepository() {
  const workspace: WorkspaceRecord = {
    id: 'ws-atlas',
    name: 'Atlas',
    description: '',
    createdAt: 1,
    updatedAt: 1,
  };

  const rootCanvas: CanvasRecord = {
    id: 'cv-inicio',
    workspaceId: workspace.id,
    parentCanvasId: null,
    name: 'Início',
    description: '',
    viewport: { x: 0, y: 0, zoom: 1 },
    createdAt: 1,
    updatedAt: 1,
  };

  const canvases = new Map<string, CanvasRecord>([[rootCanvas.id, rootCanvas]]);
  const snapshots = new Map<string, CanvasSnapshot>([
    [
      rootCanvas.id,
      {
        canvas: rootCanvas,
        nodes: [
          {
            id: 'card-self-ref',
            canvasId: rootCanvas.id,
            position: { x: 40, y: 40 },
            width: 220,
            height: 120,
            zIndex: 1,
            schemaVersion: 1,
            createdAt: 1,
            updatedAt: 1,
            type: 'reference',
            data: {
              title: 'Início',
              targetCanvasId: rootCanvas.id,
            },
          },
        ],
        edges: [],
        groups: [],
      },
    ],
  ]);

  const callOrder: string[] = [];
  const savedSnapshots: CanvasSnapshot[] = [];

  const repoImpl: Partial<WorkspaceOrganizationRepository> = {
    async getWorkspace(id) {
      return id === workspace.id ? { ...workspace } : undefined;
    },
    async listWorkspaces() {
      return [{ ...workspace }];
    },
    async createWorkspace() {
      throw new Error('Não usado neste teste');
    },
    async listCanvases(workspaceId) {
      if (workspaceId !== workspace.id) return [];
      return Array.from(canvases.values()).map((canvas) => ({ ...canvas }));
    },
    async getCanvas(id) {
      const snap = snapshots.get(id);
      if (!snap) return undefined;
      return {
        ...snap,
        canvas: { ...snap.canvas, viewport: { ...snap.canvas.viewport } },
        nodes: snap.nodes.map((node) => ({
          ...node,
          data: { ...node.data },
        })) as CanvasSnapshot['nodes'],
      };
    },
    async saveCanvas(snapshot) {
      callOrder.push(`saveCanvas:${snapshot.canvas.name}`);
      savedSnapshots.push(snapshot);
      canvases.set(snapshot.canvas.id, { ...snapshot.canvas });
      snapshots.set(snapshot.canvas.id, snapshot);
    },
    async saveViewport(canvasId, viewport) {
      const snap = snapshots.get(canvasId);
      if (!snap) return;
      const updatedCanvas = { ...snap.canvas, viewport };
      canvases.set(canvasId, updatedCanvas);
      snapshots.set(canvasId, { ...snap, canvas: updatedCanvas });
    },
    async createSubcanvas() {
      throw new Error('Não usado neste teste');
    },
    async linkCanvas() {
      throw new Error('Não usado neste teste');
    },
    async createRootCanvas(workspaceId, name) {
      callOrder.push(`createRootCanvas:${name}`);
      const created: CanvasRecord = {
        id: `cv-root-${canvases.size + 1}`,
        workspaceId,
        parentCanvasId: null,
        name,
        description: '',
        viewport: { x: 0, y: 0, zoom: 1 },
        createdAt: 2,
        updatedAt: 2,
      };
      canvases.set(created.id, created);
      snapshots.set(created.id, {
        canvas: created,
        nodes: [],
        edges: [],
        groups: [],
      });
      return { ...created };
    },
    async renameWorkspace(id, name) {
      callOrder.push(`renameWorkspace:${name}`);
      if (id !== workspace.id) throw new Error('Projeto não encontrado.');
      workspace.name = name;
      workspace.updatedAt += 1;
    },
    async renameCanvas(id, name) {
      callOrder.push(`renameCanvas:${name}`);
      const current = canvases.get(id);
      const snap = snapshots.get(id);
      if (!current || !snap) throw new Error('Canvas não encontrado.');
      const renamed: CanvasRecord = { ...current, name, updatedAt: current.updatedAt + 1 };
      canvases.set(id, renamed);
      for (const [snapId, existingSnap] of snapshots.entries()) {
        const nextCanvas = snapId === id ? renamed : existingSnap.canvas;
        const nextNodes = existingSnap.nodes.map((node) => {
          if (
            (node.type === 'subcanvas' || node.type === 'reference') &&
            node.data.targetCanvasId === id
          ) {
            return { ...node, data: { ...node.data, title: name } };
          }
          return node;
        }) as CanvasSnapshot['nodes'];
        snapshots.set(snapId, {
          ...existingSnap,
          canvas: nextCanvas,
          nodes: nextNodes,
        });
      }
    },
    async deleteCanvas(id) {
      callOrder.push(`deleteCanvas:${id}`);
      if (canvases.size <= 1) {
        throw new Error('Não é possível excluir o último canvas raiz do projeto.');
      }
      canvases.delete(id);
      snapshots.delete(id);
      const surviving = Array.from(canvases.keys())[0];
      if (!surviving) {
        throw new Error('Nenhum canvas restante.');
      }
      return surviving;
    },
    close() {},
  };

  const repo = repoImpl as WorkspaceOrganizationRepository;

  return { repo, callOrder, savedSnapshots };
}

function renderWorkspaceRoute(initialEntry: string) {
  const router = createMemoryRouter(
    [
      { path: '/', element: <div data-testid="dashboard-stub">Dashboard</div> },
      { path: '/editor', element: <WorkspacePage /> },
      { path: '/workspaces/:workspaceId/canvases/:canvasId', element: <WorkspacePage /> },
    ],
    { initialEntries: [initialEntry] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

describe('F02.1 · Organização de projeto e canvas no editor pessoal', () => {
  beforeEach(() => {
    vi.stubGlobal('AbortController', transferableAbortController().constructor);
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 1440,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('habilita exclusões após validação de backup', () => {
    expect(deletionEnabled).toBe(true);
  });

  it('não exibe controles pessoais de organização nem exclusão na demonstração', async () => {
    const user = userEvent.setup();
    const realOpen = dexieRepoModule.openNexoraRepository;
    vi.spyOn(dexieRepoModule, 'openNexoraRepository').mockImplementation((options) =>
      realOpen({
        ...options,
        databaseName: `nexora-demo-check-${Date.now()}`,
      }),
    );

    renderWorkspaceRoute('/editor');
    await screen.findByTestId('mock-board');

    await user.click(screen.getByRole('button', { name: 'Abrir painel de navegação' }));
    const panel = screen.getByRole('complementary', { name: 'Navegação do projeto' });

    expect(within(panel).queryByRole('button', { name: 'Novo canvas principal' })).not.toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: 'Renomear projeto' })).not.toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: 'Renomear canvas' })).not.toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: 'Excluir canvas' })).not.toBeInTheDocument();
  });

  it('cria novo canvas raiz após flush, atualiza árvore e navega para o novo quadro', async () => {
    const user = userEvent.setup();
    const { repo, callOrder } = createInMemoryPersonalRepository();
    vi.spyOn(dexieRepoModule, 'openNexoraRepository').mockResolvedValue(repo);

    const router = renderWorkspaceRoute('/workspaces/ws-atlas/canvases/cv-inicio');
    await screen.findByTestId('mock-board');

    // Cria alteração pendente antes de criar novo canvas raiz
    await user.click(screen.getByRole('button', { name: 'Adicionar nota' }));

    await user.click(screen.getByRole('button', { name: 'Abrir painel de navegação' }));
    const panel = screen.getByRole('complementary', { name: 'Navegação do projeto' });

    expect(within(panel).getByRole('button', { name: 'Excluir canvas' })).toBeEnabled();

    await user.click(within(panel).getByRole('button', { name: 'Novo canvas principal' }));

    const input = screen.getByLabelText('Nome do canvas');
    expect(input).toHaveFocus();

    const createBtn = screen.getByRole('button', { name: 'Criar canvas' });

    await user.type(input, '   ');
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('Informe um nome para o canvas.');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(callOrder).toEqual(['saveCanvas:Início']);

    await user.clear(input);
    await user.type(input, '  Pesquisa de campo  ');
    await user.click(createBtn);

    await waitFor(() => {
      expect(screen.getByTestId('mock-board')).toHaveAttribute('data-canvas-id', 'cv-root-2');
    });
    expect(router.state.location.pathname).toBe('/workspaces/ws-atlas/canvases/cv-root-2');
    expect(callOrder).toEqual(['saveCanvas:Início', 'createRootCanvas:Pesquisa de campo']);

    await user.click(screen.getByRole('button', { name: 'Abrir painel de navegação' }));
    const updatedPanel = screen.getByRole('complementary', { name: 'Navegação do projeto' });
    expect(within(updatedPanel).getByRole('button', { name: 'Pesquisa de campo' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('renomeia projeto e atualiza título do painel e breadcrumb após flush', async () => {
    const user = userEvent.setup();
    const { repo, callOrder } = createInMemoryPersonalRepository();
    vi.spyOn(dexieRepoModule, 'openNexoraRepository').mockResolvedValue(repo);

    renderWorkspaceRoute('/workspaces/ws-atlas/canvases/cv-inicio');
    await screen.findByTestId('mock-board');

    await user.click(screen.getByRole('button', { name: 'Adicionar nota' }));
    await user.click(screen.getByRole('button', { name: 'Abrir painel de navegação' }));
    const panel = screen.getByRole('complementary', { name: 'Navegação do projeto' });

    await user.click(within(panel).getByRole('button', { name: 'Renomear projeto' }));

    const input = screen.getByLabelText('Nome do projeto');
    expect(input).toHaveValue('Atlas');
    await user.clear(input);
    await user.type(input, '  Atlas Revisado  ');
    await user.click(screen.getByRole('button', { name: 'Salvar nome' }));

    await user.click(await screen.findByRole('button', { name: 'Abrir painel de navegação' }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Atlas Revisado' })).toBeInTheDocument();
    });
    const breadcrumb = screen.getByRole('navigation', { name: 'Caminho do canvas' });
    expect(within(breadcrumb).getByRole('button', { name: 'Atlas Revisado' })).toBeInTheDocument();
    expect(callOrder).toEqual(['saveCanvas:Início', 'renameWorkspace:Atlas Revisado']);
  });

  it('renomeia canvas após flush, atualiza árvore, breadcrumb, cartões vinculados e nunca sobrescreve com estado antigo', async () => {
    const user = userEvent.setup();
    const { repo, callOrder, savedSnapshots } = createInMemoryPersonalRepository();
    vi.spyOn(dexieRepoModule, 'openNexoraRepository').mockResolvedValue(repo);

    renderWorkspaceRoute('/workspaces/ws-atlas/canvases/cv-inicio');
    await screen.findByTestId('mock-board');

    // A edição deve chegar ao repositório antes de renomear
    await user.click(screen.getByRole('button', { name: 'Adicionar nota' }));

    await user.click(screen.getByRole('button', { name: 'Abrir painel de navegação' }));
    const panel = screen.getByRole('complementary', { name: 'Navegação do projeto' });
    await user.click(within(panel).getByRole('button', { name: 'Renomear canvas' }));

    const input = screen.getByLabelText('Nome do canvas');
    expect(input).toHaveValue('Início');
    await user.clear(input);
    await user.type(input, 'Mapa Base');
    await user.click(screen.getByRole('button', { name: 'Salvar nome' }));

    await waitFor(() => {
      expect(screen.getByTestId('mock-board')).toHaveAttribute('data-canvas-name', 'Mapa Base');
    });

    const breadcrumb = screen.getByRole('navigation', { name: 'Caminho do canvas' });
    expect(within(breadcrumb).getByText('Mapa Base')).toHaveAttribute('aria-current', 'page');

    await user.click(screen.getByRole('button', { name: 'Abrir painel de navegação' }));
    const refreshedPanel = screen.getByRole('complementary', { name: 'Navegação do projeto' });
    expect(within(refreshedPanel).getByRole('button', { name: 'Mapa Base' })).toHaveAttribute(
      'aria-current',
      'page',
    );

    // Cartão vinculado no canvas foi atualizado após o reload
    expect(within(screen.getByTestId('mock-board')).getByText('Mapa Base')).toBeInTheDocument();

    // Desfazer foi reiniciado para impedir retorno ao nome antigo
    expect(screen.getByRole('button', { name: 'Desfazer' })).toBeDisabled();

    // Nova edição salva com o nome novo (nunca com "Início")
    await user.click(screen.getByRole('button', { name: 'Adicionar nota' }));
    await waitFor(
      () => {
        expect(savedSnapshots.length).toBeGreaterThanOrEqual(2);
      },
      { timeout: 2000 },
    );

    const lastSaved = savedSnapshots[savedSnapshots.length - 1];
    expect(lastSaved?.canvas.name).toBe('Mapa Base');
    expect(callOrder).toEqual([
      'saveCanvas:Início',
      'renameCanvas:Mapa Base',
      'saveCanvas:Mapa Base',
    ]);
  });

  it('WorkspaceManageDialog exibe estado ocupado, trata erro e permite cancelar', async () => {
    const user = userEvent.setup();
    let rejectConfirm: ((reason?: unknown) => void) | undefined;
    const onConfirm = vi.fn(
      () =>
        new Promise<void>((_resolve, reject) => {
          rejectConfirm = reject;
        }),
    );
    const onClose = vi.fn();

    render(
      <WorkspaceManageDialog
        kind="rename-canvas"
        workspaceName="Atlas"
        initialValue="Início"
        onConfirm={onConfirm}
        onClose={onClose}
      />,
    );

    const input = screen.getByLabelText('Nome do canvas');
    await user.clear(input);
    await user.type(input, 'Novo Nome');

    const submitBtn = screen.getByRole('button', { name: 'Salvar nome' });
    await user.click(submitBtn);

    expect(screen.getByRole('button', { name: 'Salvando…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeDisabled();

    // Escape não fecha enquanto ocupado
    await user.keyboard('{Escape}');
    expect(onClose).not.toHaveBeenCalled();

    rejectConfirm?.(new Error('Falha ao gravar localmente.'));

    expect(await screen.findByRole('alert')).toHaveTextContent('Falha ao gravar localmente.');
    expect(onClose).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('DeleteCanvasControl respeita o bloqueio explícito e exibe impacto explícito, erro e cancelamento quando habilitado', async () => {
    const user = userEvent.setup();
    const onDelete = vi
      .fn()
      .mockRejectedValueOnce(new Error('Canvas possui subcanvases vinculados.'))
      .mockResolvedValueOnce(undefined);

    const { rerender } = render(
      <DeleteCanvasControl canvasName="Mapa Base" onDelete={onDelete} enabled={false} />,
    );

    const disabledBtn = screen.getByRole('button', { name: 'Excluir canvas' });
    expect(disabledBtn).toBeDisabled();

    rerender(
      <DeleteCanvasControl canvasName="Mapa Base" onDelete={onDelete} enabled />,
    );

    const enabledBtn = screen.getByRole('button', { name: 'Excluir canvas' });
    expect(enabledBtn).toBeEnabled();
    await user.click(enabledBtn);

    expect(screen.getByRole('heading', { name: 'Excluir canvas' })).toBeInTheDocument();
    expect(screen.getByText(/remove permanentemente o canvas/i)).toBeInTheDocument();
    expect(screen.getByText(/subcanvases, referências recebidas/i)).toBeInTheDocument();

    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Excluir canvas' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Canvas possui subcanvases vinculados.',
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Excluir canvas' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(onDelete).toHaveBeenCalledTimes(2);
  });
});
