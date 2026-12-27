import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CanvasDialog, type CanvasChoice } from './index';

const SAMPLE_CHOICES: CanvasChoice[] = [
  {
    id: 'canvas-archipelago',
    name: 'Mapa do arquipélago',
    path: 'Mar de Vidro / Mapa do arquipélago',
  },
  {
    id: 'canvas-salt',
    name: 'Ilha do Sal',
    path: 'Mar de Vidro / Rotas externas / Ilha do Sal',
  },
];

describe('CanvasDialog', () => {
  it('cria subcanvas com foco inicial em Nome e impede confirmação em branco', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();

    render(
      <CanvasDialog
        kind="subcanvas"
        parent="Porto das Brumas"
        choices={[]}
        onConfirm={onConfirm}
        onClose={onClose}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Criar subcanvas' })).toBeInTheDocument();
    expect(screen.getByText('Porto das Brumas')).toBeInTheDocument();

    const nameInput = screen.getByLabelText('Nome');
    expect(nameInput).toHaveFocus();

    const submitButton = screen.getByRole('button', { name: 'Criar subcanvas' });
    expect(submitButton).toBeDisabled();

    await user.type(nameInput, '   ');
    expect(submitButton).toBeDisabled();

    await user.clear(nameInput);
    await user.type(nameInput, '  Armazém da Maré  ');
    expect(submitButton).toBeEnabled();

    await user.click(submitButton);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledWith('Armazém da Maré');
  });

  it('exibe erro acessível se onConfirm rejeitar e mantém o texto digitado', async () => {
    const user = userEvent.setup();
    const onConfirm = vi
      .fn()
      .mockRejectedValue(new Error('Falha ao gravar o subcanvas localmente.'));

    render(
      <CanvasDialog
        kind="subcanvas"
        parent="Porto das Brumas"
        choices={[]}
        onConfirm={onConfirm}
        onClose={vi.fn()}
      />,
    );

    const nameInput = screen.getByLabelText('Nome');
    await user.type(nameInput, 'Armazém da Maré');
    await user.click(screen.getByRole('button', { name: 'Criar subcanvas' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Falha ao gravar o subcanvas localmente.',
    );
    expect(nameInput).toHaveValue('Armazém da Maré');
  });

  it('filtra destinos ignorando acentos e exige seleção para vincular canvas', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn().mockResolvedValue(undefined);

    render(
      <CanvasDialog
        kind="reference"
        parent="Porto das Brumas"
        choices={SAMPLE_CHOICES}
        onConfirm={onConfirm}
        onClose={vi.fn()}
      />,
    );

    const searchInput = screen.getByLabelText('Buscar canvas');
    expect(searchInput).toHaveFocus();

    const confirmButton = screen.getByRole('button', { name: 'Adicionar vínculo' });
    expect(confirmButton).toBeDisabled();

    await user.type(searchInput, '  ARQUIPELAGO ');
    expect(screen.getByText('Mapa do arquipélago')).toBeInTheDocument();
    expect(screen.getByText('Mar de Vidro / Mapa do arquipélago')).toBeInTheDocument();
    expect(screen.queryByText('Ilha do Sal')).not.toBeInTheDocument();

    const option = screen.getByRole('option', { name: /Mapa do arquipélago/i });
    await user.click(option);
    expect(option).toHaveAttribute('aria-selected', 'true');
    expect(confirmButton).toBeEnabled();

    await user.click(confirmButton);
    expect(onConfirm).toHaveBeenCalledWith('canvas-archipelago');
  });

  it('mantém o foco preso com Tab e restaura o foco ao controle de origem ao fechar', async () => {
    const user = userEvent.setup();

    function Host() {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            Abrir modal
          </button>
          {open && (
            <CanvasDialog
              kind="subcanvas"
              parent="Porto das Brumas"
              choices={[]}
              onConfirm={vi.fn().mockResolvedValue(undefined)}
              onClose={() => setOpen(false)}
            />
          )}
        </div>
      );
    }

    render(<Host />);

    const trigger = screen.getByRole('button', { name: 'Abrir modal' });
    await user.click(trigger);

    const closeIcon = screen.getByRole('button', { name: 'Fechar diálogo' });
    const nameInput = screen.getByLabelText('Nome');
    const cancelButton = screen.getByRole('button', { name: 'Cancelar' });

    expect(nameInput).toHaveFocus();

    await user.tab();
    expect(cancelButton).toHaveFocus();

    // Do último elemento focável (Cancelar, pois Criar subcanvas está desabilitado), Tab volta ao primeiro
    await user.tab();
    expect(closeIcon).toHaveFocus();

    // Shift+Tab no primeiro retorna ao último
    await user.tab({ shift: true });
    expect(cancelButton).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('heading', { name: 'Criar subcanvas' })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });
});
