import { expect, test } from '@playwright/test';

test.describe('PB-01 — Rotas diretas e tokens semânticos', () => {
  test('abre o Dashboard da demonstração por URL direta sem erros de execução', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.goto('/demo');
    await expect(page.getByRole('heading', { name: 'Projetos' })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('abre o Editor por URL direta ocupando a janela com fundo #1C1C1B e acento #EF4E03', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.goto('/editor');

    const editorRoot = page.getByTestId('editor-root');
    await expect(editorRoot).toBeVisible();
    await expect(page.getByTestId('zoom-indicator')).toBeVisible();

    const styles = await page.evaluate(() => {
      const rootStyle = getComputedStyle(document.documentElement);
      const editor = document.querySelector('[data-testid="editor-root"]');
      const editorRect = editor?.getBoundingClientRect();
      const editorBg = editor ? getComputedStyle(editor).backgroundColor : '';
      const zoom = document.querySelector('[data-testid="zoom-indicator"]');
      const zoomFont = zoom ? getComputedStyle(zoom).fontFamily : '';

      return {
        primaryToken: rootStyle.getPropertyValue('--nexora-primary').trim().toUpperCase(),
        backgroundToken: rootStyle.getPropertyValue('--nexora-background').trim().toUpperCase(),
        editorBg,
        width: editorRect?.width ?? 0,
        height: editorRect?.height ?? 0,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        zoomFont,
      };
    });

    expect(styles.backgroundToken).toBe('#1C1C1B');
    expect(styles.primaryToken).toBe('#EF4E03');
    expect(styles.editorBg).toBe('rgb(28, 28, 27)');
    expect(styles.width).toBe(styles.viewportWidth);
    expect(styles.height).toBe(styles.viewportHeight);
    expect(styles.zoomFont).toContain('Doto');
    await expect(page.getByRole('button', { name: 'Selecionar', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Aumentar zoom' }).click();
    await expect(page.getByTestId('zoom-indicator')).toHaveText('110%');
    expect(errors).toEqual([]);
  });
});
