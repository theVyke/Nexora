import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CanvasSnapshot, WorkspaceRecord } from '@/core/domain/canvas';
import { DashboardPage } from './DashboardPage';
import { StorageStatusBar } from './StorageStatusBar';

const loadDashboardMock = vi.fn();
const createProjectMock = vi.fn();
const openNexoraRepositoryMock = vi.fn();

vi.mock('../workspace/recentCanvas', () => ({
  loadDashboard: (...args: unknown[]) => loadDashboardMock(...args),
  createProject: (...args: unknown[]) => createProjectMock(...args),
}));

vi.mock('@/infrastructure/database/dexie/dexie-repository', () => ({
  openNexoraRepository: (...args: unknown[]) => openNexoraRepositoryMock(...args),
}));

const SAMPLE_SNAPSHOT: CanvasSnapshot = {
  canvas: {
    id: 'canvas-1',
    workspaceId: 'ws-1',
    parentCanvasId: null,
    name: 'Início',
    description: '',
    viewport: { x: 0, y: 0, zoom: 1 },
    createdAt: 1000,
    updatedAt: 1000,
  },
  nodes: [],
  edges: [],
  groups: [],
};

const PERSONAL_DASHBOARD = {
  projects: [
    {
      id: 'ws-1',
      name: 'Atlas',
      canvas: 'Início',
      canvasId: 'canvas-1',
      path: 'Atlas',
      url: '/workspaces/ws-1/canvases/canvas-1',
      canvases: [{ id: 'canvas-1', name: 'Início', url: '/workspaces/ws-1/canvases/canvas-1' }],
    },
  ],
  recent: {
    id: 'ws-1',
    name: 'Atlas',
    canvas: 'Início',
    canvasId: 'canvas-1',
    path: 'Atlas',
    url: '/workspaces/ws-1/canvases/canvas-1',
    canvases: [{ id: 'canvas-1', name: 'Início', url: '/workspaces/ws-1/canvases/canvas-1' }],
    snapshot: SAMPLE_SNAPSHOT,
  },
};

function renderDashboard(demo = false) {
  return render(
    <MemoryRouter>
      <DashboardPage demo={demo} />
    </MemoryRouter>,
  );
}

describe('DashboardPage — F02.2, F02.3 e F02.5', () => {
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;
  const originalStorage = navigator.storage;

  beforeEach(() => {
    vi.clearAllMocks();
    loadDashboardMock.mockResolvedValue(PERSONAL_DASHBOARD);
    URL.createObjectURL = vi.fn(() => 'blob:nexora-backup');
    URL.revokeObjectURL = vi.fn();
    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: {
        estimate: vi.fn().mockResolvedValue({ usage: 512 * 1024 * 1024, quota: 2 * 1024 * 1024 * 1024 }),
        persisted: vi.fn().mockResolvedValue(false),
        persist: vi.fn().mockResolvedValue(true),
      },
    });
  });

  afterEach(() => {
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: originalStorage,
    });
  });

  it('exporta um projeto pelo botão acessível e fecha o repositório no finally', async () => {
    const user = userEvent.setup();
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const close = vi.fn();
    const exportWorkspace = vi.fn().mockResolvedValue('{"schemaVersion":1,"workspace":{"name":"Atlas"}}');
    openNexoraRepositoryMock.mockResolvedValue({ exportWorkspace, close });

    renderDashboard(false);

    const exportBtn = await screen.findByRole('button', { name: 'Exportar projeto Atlas' });
    expect(screen.getByRole('link', { name: 'Atlas' })).toBeInTheDocument();

    await user.click(exportBtn);

    await waitFor(() => {
      expect(exportWorkspace).toHaveBeenCalledWith('ws-1');
    });
    expect(close).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:nexora-backup');
    expect(screen.getByRole('status')).toHaveTextContent('Projeto "Atlas" exportado em JSON.');
    clickSpy.mockRestore();
  });

  it('exibe erro amigável e fecha o repositório se a exportação falhar', async () => {
    const user = userEvent.setup();
    const close = vi.fn();
    const exportWorkspace = vi.fn().mockRejectedValue(new Error('Falha ao serializar workspace.'));
    openNexoraRepositoryMock.mockResolvedValue({ exportWorkspace, close });

    renderDashboard(false);

    const exportBtn = await screen.findByRole('button', { name: 'Exportar projeto Atlas' });
    await user.click(exportBtn);

    expect(await screen.findByRole('alert')).toHaveTextContent('Falha ao serializar workspace.');
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('importa projeto JSON após confirmação explícita como nova cópia, limpa input e atualiza o dashboard', async () => {
    const user = userEvent.setup();
    const close = vi.fn();
    const importedWorkspace: WorkspaceRecord = {
      id: 'ws-copy',
      name: 'Atlas (Cópia)',
      description: '',
      createdAt: 2000,
      updatedAt: 2000,
    };
    const importWorkspace = vi.fn().mockResolvedValue(importedWorkspace);
    openNexoraRepositoryMock.mockResolvedValue({ importWorkspace, close });

    renderDashboard(false);

    await screen.findByRole('button', { name: 'Importar projeto' });
    const fileInput = screen.getByLabelText('Selecionar arquivo JSON para importar') as HTMLInputElement;
    const backupJson = JSON.stringify({
      schemaVersion: 1,
      workspace: { name: 'Atlas' },
      canvases: [{ id: 'c1' }],
    });
    const file = new File([backupJson], 'atlas.json', { type: 'application/json' });

    fireEvent.change(fileInput, { target: { files: [file] } });

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(fileInput.value).toBe('');
    expect(
      screen.getByRole('heading', { name: 'Importar projeto como nova cópia' }),
    ).toBeInTheDocument();
    expect(screen.getByText('atlas.json')).toBeInTheDocument();
    expect(importWorkspace).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Importar como cópia' }));

    await waitFor(() => {
      expect(importWorkspace).toHaveBeenCalledWith(backupJson);
    });
    expect(close).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(loadDashboardMock).toHaveBeenCalledTimes(2);
    });
    expect(screen.getByRole('status')).toHaveTextContent('Projeto "Atlas (Cópia)" importado como nova cópia.');
  });

  it('permite cancelar a importação sem gravar e mostra erro quando o JSON é inválido', async () => {
    const user = userEvent.setup();
    const close = vi.fn();
    const importWorkspace = vi.fn().mockRejectedValue(new Error('Arquivo JSON incompatível ou truncado.'));
    openNexoraRepositoryMock.mockResolvedValue({ importWorkspace, close });

    renderDashboard(false);
    await screen.findByRole('button', { name: 'Importar projeto' });
    const fileInput = screen.getByLabelText('Selecionar arquivo JSON para importar') as HTMLInputElement;

    const badFile = new File(['{invalido'], 'quebrado.json', { type: 'application/json' });
    fireEvent.change(fileInput, { target: { files: [badFile] } });

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(importWorkspace).not.toHaveBeenCalled();

    fireEvent.change(fileInput, { target: { files: [badFile] } });
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Importar como cópia' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Arquivo JSON incompatível ou truncado.');
    expect(close).toHaveBeenCalledTimes(1);
    expect(loadDashboardMock).toHaveBeenCalledTimes(1);
  });

  it('preserva o modo demonstração sem botões de backup ou barra de armazenamento', async () => {
    renderDashboard(true);
    await screen.findByRole('link', { name: 'Atlas' });

    expect(screen.queryByRole('button', { name: 'Importar projeto' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Exportar projeto/i })).not.toBeInTheDocument();
    expect(screen.getByText('Os dados ficam neste navegador.')).toBeInTheDocument();
  });

  it('mostra risco de armazenamento, espaço livre estimado e trata recusa de persistência', async () => {
    const user = userEvent.setup();
    const persistMock = vi.fn().mockResolvedValue(false);
    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: {
        estimate: vi.fn().mockResolvedValue({ usage: 512 * 1024 * 1024, quota: 2 * 1024 * 1024 * 1024 }),
        persisted: vi.fn().mockResolvedValue(false),
        persist: persistMock,
      },
    });

    render(<StorageStatusBar />);

    expect(screen.getByText(/podem ser perdidos/i)).toBeInTheDocument();
    expect(await screen.findByText(/Espaço livre estimado: 1,5 GB/i)).toBeInTheDocument();

    const persistBtn = await screen.findByRole('button', {
      name: 'Solicitar armazenamento persistente',
    });
    await user.click(persistBtn);

    expect(persistMock).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'O navegador recusou o armazenamento persistente.',
    );
  });
});
