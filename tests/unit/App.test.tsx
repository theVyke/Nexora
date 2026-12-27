import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { transferableAbortController } from 'node:util';
import { RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppMemoryRouter } from '@/app/routes/router';

describe('Fundação PB-01 — Rotas e interface base', () => {
  beforeEach(() => {
    // Match the AbortSignal implementation used by Node Request in jsdom.
    vi.stubGlobal('AbortController', transferableAbortController().constructor);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('monta o Dashboard da demonstração e navega para o editor', async () => {
    const user = userEvent.setup();

    render(<RouterProvider router={createAppMemoryRouter(['/demo'])} />);

    expect(screen.getByRole('heading', { name: 'Projetos' })).toBeInTheDocument();
    expect(await screen.findByText('Mar de Vidro')).toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: /Abrir editor/i }));

    expect(await screen.findByTestId('editor-root')).toBeInTheDocument();
  });
});
