import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { transferableAbortController } from 'node:util';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CanvasSnapshot, Position, Viewport } from '@/core/domain/canvas';
import { demoIds } from '@/infrastructure/database/dexie/demo-data';
import * as dexieRepoModule from '@/infrastructure/database/dexie/dexie-repository';
import { WorkspacePage } from './WorkspacePage';

interface MockBoardProps {
  snapshot: CanvasSnapshot;
  initialSelection: string | null;
  onCommit: (next: CanvasSnapshot) => void;
  onViewport: (v: Viewport) => void;
  onNavigate: (id: string, nodeId: string) => void;
  onInsert: (kind: 'subcanvas' | 'reference', point: Position) => void;
  onSelect: (id: string | null) => void;
}

const boardPropsSpy = vi.fn<(props: MockBoardProps) => void>();
let dbCounter = 0;

vi.mock('../board/Board', () => ({
  Board: (props: MockBoardProps) => {
    boardPropsSpy(props);
    return (
      <div
        data-testid="mock-board"
        data-canvas-id={props.snapshot.canvas.id}
        data-initial-selection={props.initialSelection ?? ''}
        data-zoom={String(props.snapshot.canvas.viewport.zoom)}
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
            props.onViewport({ x: 120, y: -45, zoom: 1.5 })
          }
        >
          Mover câmera
        </button>
        <button
          type="button"
          onClick={() =>
            props.onCommit({
              ...props.snapshot,
              nodes: [
                ...props.snapshot.nodes,
                {
                  id: 'sinal-na-neblina',
                  canvasId: props.snapshot.canvas.id,
                  position: { x: 400, y: 120 },
                  width: 240,
                  height: 120,
                  zIndex: 1,
                  schemaVersion: 1,
                  createdAt: 1,
                  updatedAt: 1,
                  type: 'text',
                  data: {
                    title: 'Sinal na neblina',
                    content: { type: 'doc', content: [{ type: 'paragraph' }] },
                    presentation: 'note',
                  },
                },
              ],
            })
          }
        >
          Criar nota
        </button>
        <button
          type="button"
          onClick={() => props.onNavigate(demoIds.lighthouse, demoIds.lighthouseCard)}
        >
          Abrir farol
        </button>
        <button
          type="button"
          onClick={() => props.onInsert('subcanvas', { x: 320, y: 240 })}
        >
          Inserir subcanvas
        </button>
        <button
          type="button"
          onClick={() => props.onInsert('reference', { x: 420, y: 260 })}
        >
          Inserir referência
        </button>
      </div>
    );
  },
}));

function renderWorkspace(...initialEntries: string[]) {
  const router = createMemoryRouter(
    [
      { path: '/', element: <div data-testid="dashboard-stub">Dashboard</div> },
      { path: '/editor', element: <WorkspacePage /> },
      { path: '/workspaces/:workspaceId/canvases/:canvasId', element: <WorkspacePage /> },
    ],
    { initialEntries: initialEntries.length ? initialEntries : ['/editor'] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

describe('WorkspacePage', () => {
  beforeEach(() => {
    // The data router creates a Node Request in jsdom. Its signal must come from Node as well.
    vi.stubGlobal('AbortController', transferableAbortController().constructor);
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 1440,
    });
    boardPropsSpy.mockClear();
    const databaseName = `nexora-ws-test-${Date.now()}-${++dbCounter}`;
    const realOpen = dexieRepoModule.openNexoraRepository;
    vi.spyOn(dexieRepoModule, 'openNexoraRepository').mockImplementation((options) =>
      realOpen({
        ...options,
        databaseName,
      }),
    );
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('mantém Porto das Brumas visível e devolve o foco ao menu compacto ao fechar', async () => {
    window.innerWidth = 640;
    const user = userEvent.setup();
    renderWorkspace('/editor');
    await screen.findByTestId('mock-board');

    const breadcrumb = screen.getByRole('navigation', { name: 'Caminho do canvas' });
    expect(within(breadcrumb).getByText('Porto das Brumas')).toHaveAttribute('aria-current', 'page');
    expect(within(breadcrumb).queryByText('Mapa do arquipélago')).not.toBeInTheDocument();

    const trigger = within(breadcrumb).getByRole('button', { name: 'Mostrar níveis intermediários' });
    trigger.focus();
    await user.keyboard('{Enter}');
    const parent = within(breadcrumb).getByRole('menuitem', { name: 'Mapa do arquipélago' });
    expect(parent).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    await user.keyboard('{Enter}{Enter}');
    await waitFor(() => expect(screen.getByTestId('mock-board')).toHaveAttribute('data-canvas-id', demoIds.archipelago));
  });

  it.each(['/','/workspaces/mar-de-vidro/canvases/farol-do-norte'])(
    'cancela Voltar do navegador sem perder a nota quando salvar falha: %s',
    async (previousPath) => {
      const user = userEvent.setup();
      vi.spyOn(dexieRepoModule.DexieRepository.prototype, 'saveCanvas')
        .mockRejectedValueOnce(new Error('Falha no salvamento imediato'))
        .mockRejectedValueOnce(new Error('Falha simulada'));
      const router = renderWorkspace(previousPath, '/editor');
      await screen.findByTestId('mock-board');
      await user.click(screen.getByRole('button', { name: 'Criar nota' }));

      await act(() => router.navigate(-1));
      expect(await screen.findByText('Não foi possível salvar')).toBeInTheDocument();
      expect(router.state.location.pathname).toBe('/editor');
      expect(screen.getByTestId('mock-board')).toHaveAttribute('data-node-count', '7');
      expect(screen.getByText('Sinal na neblina')).toBeVisible();

      await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));
      await screen.findByLabelText('Salvo localmente');
      await act(() => router.navigate(-1));
      await waitFor(() => expect(router.state.location.pathname).toBe(previousPath));

      await act(() => router.navigate(1));
      await waitFor(() => expect(screen.getByTestId('mock-board')).toHaveAttribute('data-canvas-id', demoIds.port));
      expect(screen.getByText('Sinal na neblina')).toBeVisible();
    },
  );

  it('PB-03: abre Porto das Brumas em /editor com seleção inicial no cais, painel recolhido e árvore navegável', async () => {
    const user = userEvent.setup();
    renderWorkspace('/editor');

    const root = screen.getByTestId('editor-root');
    expect(root).toBeInTheDocument();

    const board = await screen.findByTestId('mock-board');
    expect(board).toHaveAttribute('data-canvas-id', demoIds.port);
    expect(board).toHaveAttribute('data-initial-selection', demoIds.dock);

    const breadcrumb = screen.getByRole('navigation', { name: 'Caminho do canvas' });
    expect(breadcrumb).toHaveTextContent('Mar de Vidro');
    expect(breadcrumb).toHaveTextContent('Mapa do arquipélago');
    expect(breadcrumb).toHaveTextContent('Porto das Brumas');

    expect(screen.queryByRole('complementary', { name: 'Navegação do projeto' })).not.toBeInTheDocument();

    const configBtn = screen.getByRole('button', { name: /Configurações/i });
    expect(configBtn).toBeEnabled();

    const toggleBtn = screen.getByRole('button', { name: 'Abrir painel de navegação' });
    await user.click(toggleBtn);

    const panel = screen.getByRole('complementary', { name: 'Navegação do projeto' });
    expect(panel).toBeInTheDocument();

    await user.click(within(panel).getByRole('button', { name: 'Mapa do arquipélago' }));
    await waitFor(() => {
      expect(screen.getByTestId('mock-board')).toHaveAttribute('data-canvas-id', demoIds.archipelago);
    });

    const currentPanel = screen.getByRole('complementary', { name: 'Navegação do projeto' });
    await user.click(within(currentPanel).getByRole('button', { name: 'Porto das Brumas' }));
    await waitFor(() => {
      expect(screen.getByTestId('mock-board')).toHaveAttribute('data-canvas-id', demoIds.port);
    });

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('complementary', { name: 'Navegação do projeto' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Abrir painel de navegação' })).toHaveFocus();
  });

  it('PB-07: salva câmera do pai antes de abrir Farol do Norte e restaura câmera e foco ao voltar', async () => {
    const user = userEvent.setup();
    renderWorkspace('/editor');

    await screen.findByTestId('mock-board');

    await user.click(screen.getByRole('button', { name: 'Mover câmera' }));
    await user.click(screen.getByRole('button', { name: 'Abrir farol' }));

    await waitFor(() => {
      expect(screen.getByTestId('mock-board')).toHaveAttribute('data-canvas-id', demoIds.lighthouse);
    });
    expect(screen.getByTestId('mock-board')).toHaveAttribute('data-node-count', '3');

    const breadcrumb = screen.getByRole('navigation', { name: 'Caminho do canvas' });
    await user.click(within(breadcrumb).getByRole('button', { name: 'Porto das Brumas' }));

    await waitFor(() => {
      const restoredBoard = screen.getByTestId('mock-board');
      expect(restoredBoard).toHaveAttribute('data-canvas-id', demoIds.port);
      expect(restoredBoard).toHaveAttribute('data-zoom', '1.5');
      expect(restoredBoard).toHaveAttribute('data-initial-selection', demoIds.lighthouseCard);
    });
  });

  it('PB-08: bloqueia navegação se flush falhar, exibe retry e suporta undo/redo', async () => {
    const user = userEvent.setup();
    const saveSpy = vi
      .spyOn(dexieRepoModule.DexieRepository.prototype, 'saveCanvas')
      .mockRejectedValueOnce(new Error('Falha no salvamento imediato'))
      .mockRejectedValueOnce(new Error('Falha simulada'));

    renderWorkspace('/editor');
    await screen.findByTestId('mock-board');

    await user.click(screen.getByRole('button', { name: 'Criar nota' }));
    expect(screen.getByTestId('mock-board')).toHaveAttribute('data-node-count', '7');

    await user.click(screen.getByRole('button', { name: 'Abrir farol' }));

    expect(await screen.findByText('Não foi possível salvar')).toBeInTheDocument();
    expect(screen.getByTestId('mock-board')).toHaveAttribute('data-canvas-id', demoIds.port);

    saveSpy.mockRestore();
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));

    await waitFor(() => {
      expect(screen.queryByText('Não foi possível salvar')).not.toBeInTheDocument();
    });

    const undoBtn = screen.getByRole('button', { name: 'Desfazer' });
    const redoBtn = screen.getByRole('button', { name: 'Refazer' });
    expect(undoBtn).toBeEnabled();
    expect(redoBtn).toBeDisabled();

    await user.click(undoBtn);
    expect(screen.getByTestId('mock-board')).toHaveAttribute('data-node-count', '6');
    expect(redoBtn).toBeEnabled();

    await user.click(redoBtn);
    expect(screen.getByTestId('mock-board')).toHaveAttribute('data-node-count', '7');
  });

  it('PB-10 e PB-11: cria subcanvas e vincula canvas existente via CanvasDialog selecionando o novo cartão', async () => {
    const user = userEvent.setup();
    renderWorkspace('/editor');
    await screen.findByTestId('mock-board');

    await user.click(screen.getByRole('button', { name: 'Inserir subcanvas' }));
    const nameInput = await screen.findByLabelText('Nome');
    await user.type(nameInput, 'Armazém da Maré');
    await user.click(screen.getByRole('button', { name: 'Criar subcanvas' }));

    await waitFor(() => {
      expect(screen.getByTestId('mock-board')).toHaveAttribute('data-node-count', '7');
    });
    expect(screen.getByText('Armazém da Maré')).toBeInTheDocument();

    const latestSubcanvasSelection = screen
      .getByTestId('mock-board')
      .getAttribute('data-initial-selection');
    expect(latestSubcanvasSelection).toBeTruthy();
    expect(latestSubcanvasSelection).not.toBe(demoIds.dock);

    await user.click(screen.getByRole('button', { name: 'Inserir referência' }));
    const archipelagoOption = await screen.findByRole('option', {
      name: /^Mapa do arquipélago\s+Mar de Vidro \/ Mapa do arquipélago$/i,
    });
    await user.click(archipelagoOption);
    await user.click(screen.getByRole('button', { name: 'Adicionar vínculo' }));

    await waitFor(() => {
      expect(screen.getByTestId('mock-board')).toHaveAttribute('data-node-count', '8');
    });
    const latestReferenceSelection = screen
      .getByTestId('mock-board')
      .getAttribute('data-initial-selection');
    expect(latestReferenceSelection).toBeTruthy();
    expect(latestReferenceSelection).not.toBe(latestSubcanvasSelection);
  });
});
