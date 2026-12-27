import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { CreateProjectDialog } from '@/features/dashboard/CreateProjectDialog';

it('mantém os nomes após falha de gravação e permite nova tentativa', async () => {
  const user = userEvent.setup();
  const create = vi.fn().mockRejectedValueOnce(new Error('Sem espaço')).mockResolvedValueOnce(undefined);
  const close = vi.fn();
  render(<CreateProjectDialog onClose={close} onCreate={create} />);
  const project = screen.getByLabelText('Nome do projeto');
  const canvas = screen.getByLabelText('Nome do canvas');
  await user.type(project, ' Atlas ');
  await user.clear(canvas);
  await user.type(canvas, ' Portos ');
  const submit = screen.getByRole('button', { name: 'Criar projeto' });
  await user.click(submit);
  expect(await screen.findByRole('alert')).toHaveTextContent('Sem espaço');
  expect(close).not.toHaveBeenCalled();
  expect(project).toHaveValue(' Atlas ');
  expect(canvas).toHaveValue(' Portos ');
  await user.click(submit);
  expect(create).toHaveBeenCalledTimes(2);
  expect(create).toHaveBeenLastCalledWith('Atlas', 'Portos');
  expect(screen.queryByRole('alert')).toBeNull();
});
