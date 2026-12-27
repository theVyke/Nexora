import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DeleteProjectDialog } from './DeleteProjectDialog';

const deleteWorkspaceMock = vi.fn();
const closeMock = vi.fn();
const openNexoraRepositoryMock = vi.fn();

vi.mock('../../infrastructure/database/dexie/dexie-repository', () => ({
  openNexoraRepository: (...args: unknown[]) => openNexoraRepositoryMock(...args),
}));

beforeEach(() => {
  deleteWorkspaceMock.mockReset();
  closeMock.mockReset();
  openNexoraRepositoryMock.mockReset();
  openNexoraRepositoryMock.mockResolvedValue({
    deleteWorkspace: deleteWorkspaceMock,
    close: closeMock,
  });
});

describe('DeleteProjectDialog', () => {
  it('mostra impacto, aviso de backup e exige o nome exato para habilitar a exclusão', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onDeleted = vi.fn();
    deleteWorkspaceMock.mockResolvedValueOnce(undefined);

    render(
      <DeleteProjectDialog
        id="ws-atlas"
        name="Atlas"
        onClose={onClose}
        onDeleted={onDeleted}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Excluir projeto' })).toBeInTheDocument();
    expect(screen.getByText(/excluir permanentemente o projeto/i)).toBeInTheDocument();
    expect(screen.getByText(/backup/i)).toBeInTheDocument();

    const input = screen.getByLabelText(/digite/i);
    expect(input).toHaveFocus();

    const deleteButton = screen.getByRole('button', { name: 'Excluir projeto' });
    expect(deleteButton).toBeDisabled();

    await user.type(input, 'atlas');
    expect(deleteButton).toBeDisabled();

    await user.clear(input);
    await user.type(input, 'Atlas ');
    expect(deleteButton).toBeDisabled();

    await user.clear(input);
    await user.type(input, 'Atlas');
    expect(deleteButton).toBeEnabled();

    await user.click(deleteButton);

    expect(openNexoraRepositoryMock).toHaveBeenCalledTimes(1);
    expect(deleteWorkspaceMock).toHaveBeenCalledTimes(1);
    expect(deleteWorkspaceMock).toHaveBeenCalledWith('ws-atlas', 'Atlas');
    expect(closeMock).toHaveBeenCalledTimes(1);
    expect(onDeleted).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('fecha o repositório no finally e exibe erro acessível quando deleteWorkspace falha', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onDeleted = vi.fn();
    deleteWorkspaceMock.mockRejectedValueOnce(
      new Error('O projeto de demonstração não pode ser excluído.'),
    );

    render(
      <DeleteProjectDialog
        id="mar-de-vidro"
        name="Mar de Vidro"
        onClose={onClose}
        onDeleted={onDeleted}
      />,
    );

    const input = screen.getByLabelText(/digite/i);
    await user.type(input, 'Mar de Vidro');
    await user.click(screen.getByRole('button', { name: 'Excluir projeto' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'O projeto de demonstração não pode ser excluído.',
    );
    expect(closeMock).toHaveBeenCalledTimes(1);
    expect(onDeleted).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(input).toHaveValue('Mar de Vidro');
  });

  it('permite cancelar, mantém o foco preso com Tab e restaura o foco ao fechar', async () => {
    const user = userEvent.setup();

    function Host() {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            Abrir exclusão
          </button>
          {open && (
            <DeleteProjectDialog
              id="ws-atlas"
              name="Atlas"
              onClose={() => setOpen(false)}
              onDeleted={vi.fn()}
            />
          )}
        </div>
      );
    }

    render(<Host />);

    const trigger = screen.getByRole('button', { name: 'Abrir exclusão' });
    await user.click(trigger);

    const closeIcon = screen.getByRole('button', { name: 'Fechar diálogo' });
    const input = screen.getByLabelText(/digite/i);
    const cancelButton = screen.getByRole('button', { name: 'Cancelar' });

    expect(input).toHaveFocus();

    await user.tab();
    expect(cancelButton).toHaveFocus();

    await user.tab();
    expect(closeIcon).toHaveFocus();

    await user.tab({ shift: true });
    expect(cancelButton).toHaveFocus();

    await user.click(cancelButton);
    expect(screen.queryByRole('heading', { name: 'Excluir projeto' })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(openNexoraRepositoryMock).not.toHaveBeenCalled();
  });

  it('fecha ao pressionar Escape', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    render(
      <DeleteProjectDialog
        id="ws-atlas"
        name="Atlas"
        onClose={onClose}
        onDeleted={vi.fn()}
      />,
    );

    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(openNexoraRepositoryMock).not.toHaveBeenCalled();
  });
});
