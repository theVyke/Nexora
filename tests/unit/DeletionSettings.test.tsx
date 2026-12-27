import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CanvasSnapshot } from '@/core/domain/canvas';
import {
  setConfirmDeletion,
  shouldConfirmDeletion,
} from '@/features/settings/editorPreferences';
import { DashboardPage } from '@/features/dashboard/DashboardPage';
import { SettingsDialog } from '@/features/settings/SettingsDialog';

const loadDashboardMock = vi.fn();
const createProjectMock = vi.fn();

vi.mock('@/features/workspace/recentCanvas', () => ({
  loadDashboard: (...args: unknown[]) => loadDashboardMock(...args),
  createProject: (...args: unknown[]) => createProjectMock(...args),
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

const DASHBOARD_DATA = {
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

describe('deletionPreference — F03.4', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('retorna true por padrão para uso pessoal e demonstração', () => {
    expect(shouldConfirmDeletion()).toBe(true);
    expect(shouldConfirmDeletion(false)).toBe(true);
    expect(shouldConfirmDeletion(true)).toBe(true);
  });

  it('salva e lê a preferência no localStorage mantendo pessoal e demonstração separados', () => {
    setConfirmDeletion(false);
    expect(shouldConfirmDeletion()).toBe(false);
    expect(shouldConfirmDeletion(false)).toBe(false);
    expect(shouldConfirmDeletion(true)).toBe(true);

    setConfirmDeletion(false, true);
    expect(shouldConfirmDeletion(true)).toBe(false);

    setConfirmDeletion(true, false);
    expect(shouldConfirmDeletion(false)).toBe(true);
    expect(shouldConfirmDeletion(true)).toBe(false);
  });

  it('usa true como padrão seguro quando o valor salvo no localStorage é inválido', () => {
    localStorage.setItem('nexora.personal.confirmDeletion', 'talvez');
    localStorage.setItem('nexora.demo.confirmDeletion', '0');

    expect(shouldConfirmDeletion(false)).toBe(true);
    expect(shouldConfirmDeletion(true)).toBe(true);
  });

  it('usa fallback em memória quando localStorage falha sem lançar erro', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('Storage bloqueado');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('Storage bloqueado');
    });

    setConfirmDeletion(false, false);
    setConfirmDeletion(true, true);

    expect(shouldConfirmDeletion(false)).toBe(false);
    expect(shouldConfirmDeletion(true)).toBe(true);

    setConfirmDeletion(true, false);
    expect(shouldConfirmDeletion(false)).toBe(true);
  });
});

describe('DeletionSettings — F03.4', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('exibe seção Exclusões, checkbox com salvamento imediato e explicação sobre projetos e canvases', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    render(<SettingsDialog onClose={onClose} />);

    expect(screen.getByRole('dialog', { name: 'Configurações' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Exclusões' })).toBeInTheDocument();
    expect(
      screen.getByText(/não se aplica à exclusão de projetos ou canvases/i),
    ).toBeInTheDocument();

    const checkbox = screen.getByRole('checkbox', {
      name: /Confirmar antes de excluir cartões/i,
    });
    expect(checkbox).toBeChecked();
    expect(screen.getByRole('radio', {
      name: 'Escuro',
    })).toHaveFocus();

    await user.click(checkbox);
    expect(checkbox).not.toBeChecked();
    expect(shouldConfirmDeletion(false)).toBe(false);
    expect(shouldConfirmDeletion(true)).toBe(true);
    expect(screen.getByRole('status')).toHaveTextContent('Preferência salva.');

    await user.click(checkbox);
    expect(checkbox).toBeChecked();
    expect(shouldConfirmDeletion(false)).toBe(true);
  });

  it('carrega preferência já desativada e fecha com Escape ou botão Fechar', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    setConfirmDeletion(false);

    render(<SettingsDialog onClose={onClose} />);

    const checkbox = screen.getByRole('checkbox', {
      name: /Confirmar antes de excluir cartões/i,
    });
    expect(checkbox).not.toBeChecked();

    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Fechar' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe('DashboardPage + Configurações — F03.4', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    loadDashboardMock.mockResolvedValue(DASHBOARD_DATA);
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('habilita Configurações no Dashboard pessoal, salva preferência e devolve foco ao fechar', async () => {
    const user = userEvent.setup();

    renderDashboard(false);
    await screen.findByRole('link', { name: 'Atlas' });

    const settingsBtn = screen.getByRole('button', { name: 'Configurações' });
    expect(settingsBtn).not.toHaveAttribute('aria-disabled', 'true');

    await user.click(settingsBtn);

    const dialog = screen.getByRole('dialog', { name: 'Configurações' });
    expect(dialog).toBeInTheDocument();

    const checkbox = screen.getByRole('checkbox', {
      name: /Confirmar antes de excluir cartões/i,
    });
    expect(checkbox).toBeChecked();

    await user.click(checkbox);
    expect(shouldConfirmDeletion(false)).toBe(false);
    expect(shouldConfirmDeletion(true)).toBe(true);

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(settingsBtn).toHaveFocus();
  });

  it('mantém a preferência do modo demonstração isolada no Dashboard demo', async () => {
    const user = userEvent.setup();

    renderDashboard(true);
    await screen.findByRole('link', { name: 'Atlas' });

    const settingsBtn = screen.getByRole('button', { name: 'Configurações' });
    await user.click(settingsBtn);

    const checkbox = screen.getByRole('checkbox', {
      name: /Confirmar antes de excluir cartões/i,
    });
    expect(checkbox).toBeChecked();

    await user.click(checkbox);
    expect(shouldConfirmDeletion(true)).toBe(false);
    expect(shouldConfirmDeletion(false)).toBe(true);
  });
});
