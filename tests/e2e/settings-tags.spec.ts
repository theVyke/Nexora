import { addDescription } from './progressive-note';
import { expect, test, type Locator, type Page } from '@playwright/test';

function trackRuntimeErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      errors.push(`console.error: ${msg.text()}`);
    }
  });
  return errors;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function canvasToolbar(page: Page): Locator {
  return page.getByRole('toolbar', { name: 'Ferramentas do canvas' });
}

function breadcrumbNav(page: Page): Locator {
  return page.getByRole('navigation', { name: 'Caminho do canvas' });
}

function themeOption(dialog: Locator, label: 'Escuro' | 'Claro' | 'Sistema'): Locator {
  return dialog
    .getByRole('radio', { name: label, exact: true })
    .or(dialog.getByRole('button', { name: label, exact: true }))
    .first();
}

async function expectOptionSelected(option: Locator) {
  await expect
    .poll(async () =>
      option.evaluate((el) => {
        if (el instanceof HTMLInputElement) return el.checked;
        return el.getAttribute('aria-checked') === 'true' || el.getAttribute('aria-pressed') === 'true';
      }),
    )
    .toBe(true);
}

async function waitForSaved(page: Page) {
  await expect(
    page.getByRole('status').filter({ hasText: 'Salvo localmente' }),
  ).toBeVisible({ timeout: 10_000 });
}

async function startProject(page: Page, projectName: string, canvasName = 'Início') {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.getByRole('button', { name: 'Novo projeto', exact: true }).click();

  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Nome do projeto' }).fill(projectName);
  await dialog.getByRole('textbox', { name: 'Nome do canvas' }).fill(canvasName);
  await dialog.getByRole('button', { name: 'Criar projeto' }).click();

  await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: 15_000 });
  await expect(breadcrumbNav(page).getByText(canvasName, { exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
}

async function createNote(
  page: Page,
  title: string,
  body: string,
  point: { x: number; y: number },
): Promise<Locator> {
  await canvasToolbar(page).getByRole('button', { name: 'Texto', exact: true }).click();
  await page.locator('.react-flow__pane').click({ position: point });

  const titleInput = page.getByRole('textbox', { name: 'Título da nota' });
  await expect(titleInput).toBeFocused();
  await titleInput.fill(title);
  await addDescription(page);

  const bodyInput = page.getByRole('textbox', { name: 'Conteúdo da nota' });
  await bodyInput.click();
  await bodyInput.fill(body);
  await bodyInput.press('Control+Enter');
  await expect(titleInput).toHaveCount(0);

  const note = page.locator('[data-testid^="node-"]').filter({ hasText: title });
  await expect(note).toBeVisible();
  return note;
}

test.describe('F08 — Configurações, tags e busca no Dashboard', () => {
  test('persiste tema, movimento reduzido e brilho do canvas após recarga e exibe controles de armazenamento e backup', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await page.goto('/');

    await page.getByRole('button', { name: 'Configurações', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Configurações' });
    await expect(dialog).toBeVisible();

    const darkOption = themeOption(dialog, 'Escuro');
    const lightOption = themeOption(dialog, 'Claro');
    const systemOption = themeOption(dialog, 'Sistema');
    await expect(darkOption).toBeVisible();
    await expect(lightOption).toBeVisible();
    await expect(systemOption).toBeVisible();

    await dialog.getByText('Sistema', {exact:true}).click();
    await expectOptionSelected(systemOption);
    await dialog.getByText('Escuro', {exact:true}).click();
    await expectOptionSelected(darkOption);
    await dialog.getByText('Claro', {exact:true}).click();
    await expectOptionSelected(lightOption);

    const reducedMotion = dialog
      .getByRole('checkbox', { name: /Reduzir movimento/i })
      .or(dialog.getByRole('switch', { name: /Reduzir movimento/i }))
      .first();
    await expect(reducedMotion).toBeVisible();
    await reducedMotion.check();
    await expect(reducedMotion).toBeChecked();

    const brightness = dialog.getByLabel(/Brilho do canvas/i);
    await expect(brightness).toBeVisible();
    const nextBrightness = await brightness.evaluate((el) => {
      const input = el as HTMLInputElement;
      const min = Number(input.min || '0');
      const max = Number(input.max || '100');
      const step = Number(input.step && input.step !== 'any' ? input.step : '1');
      const current = Number(input.value);
      const candidate = current + step <= max ? current + step : Math.max(min, current - step);
      return String(Number(candidate.toFixed(2)));
    });
    await brightness.fill(nextBrightness);
    await expect(brightness).toHaveValue(nextBrightness);

    await expect(dialog.getByText(/Armazenamento/i).first()).toBeVisible();
    await expect(
      dialog.getByRole('button', { name: /Exportar/i }).or(dialog.getByText(/Exportar|Backup/i)).first(),
    ).toBeVisible();
    await expect(dialog.getByRole('button', { name: /Importar/i }).first()).toBeVisible();

    await dialog.getByRole('button', { name: 'Fechar', exact: true }).click();
    await expect(dialog).toHaveCount(0);

    await page.reload();
    await page.getByRole('button', { name: 'Configurações', exact: true }).click();
    const reopened = page.getByRole('dialog', { name: 'Configurações' });
    await expect(reopened).toBeVisible();

    await expectOptionSelected(themeOption(reopened, 'Claro'));
    await expect(
      reopened
        .getByRole('checkbox', { name: /Reduzir movimento/i })
        .or(reopened.getByRole('switch', { name: /Reduzir movimento/i }))
        .first(),
    ).toBeChecked();
    await expect(reopened.getByLabel(/Brilho do canvas/i)).toHaveValue(nextBrightness);

    expect(errors).toEqual([]);
  });

  test('cria e salva tag no canvas, busca por tag e elemento no Dashboard e foca o cartão ao abrir resultado', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    const projectName = 'Arquivo F08';
    const canvasName = 'Leituras';
    const noteTitle = 'Nota Estrela Polar';
    const noteBody = 'Anotação de referência para busca global.';
    const tagName = 'Astronomia';

    await startProject(page, projectName, canvasName);
    const note = await createNote(page, noteTitle, noteBody, { x: 260, y: 220 });
    await waitForSaved(page);

    const testId = await note.getAttribute('data-testid');
    expect(testId).toBeTruthy();
    const nodeId = testId!.replace(/^node-/, '');
    expect(nodeId.length).toBeGreaterThan(0);

    await page.getByRole('button', { name: 'Abrir painel de navegação' }).click();
    const nav = page.getByRole('complementary', { name: 'Navegação do projeto' });
    await expect(nav).toBeVisible();

    await nav.getByRole('button', { name: /Tags/i }).click();

    const tagInput = page
      .getByRole('textbox', { name: 'Nome da tag' })
      .or(page.getByPlaceholder('Nome da tag'))
      .first();
    await expect(tagInput).toBeVisible();
    await tagInput.fill(tagName);
    await page.getByRole('button', { name: 'Criar tag' }).click();

    const tagCheckbox = page.getByRole('checkbox', { name: new RegExp(escapeRegExp(tagName), 'i') }).first();
    if ((await tagCheckbox.count()) > 0 && !(await tagCheckbox.isChecked())) {
      await tagCheckbox.check();
    }

    const tagsDialog = page.getByRole('dialog');
    const openedAsDialog = (await tagsDialog.count()) > 0;
    await page.getByRole('button', { name: 'Salvar tags' }).click();
    if (openedAsDialog) {
      await expect(tagsDialog).toHaveCount(0);
    }

    await breadcrumbNav(page).getByRole('button', { name: projectName }).click();
    await expect(page).toHaveURL(/\/$/);

    const search = page.getByRole('searchbox');
    await expect(search).toBeVisible();

    await search.fill(tagName);
    const resultsList = page.locator('.project-dashboard__list');
    await expect(
      resultsList.getByRole('link').filter({ hasText: new RegExp(`${escapeRegExp(projectName)}|${escapeRegExp(canvasName)}`) }).first(),
    ).toBeVisible();

    await search.fill(noteTitle);
    const elementResult = resultsList.getByRole('link').filter({ hasText: noteTitle }).first();
    await expect(elementResult).toBeVisible();
    await expect(elementResult).toHaveAttribute(
      'href',
      new RegExp(`[?&]node=${escapeRegExp(nodeId)}(?:&|$)`),
    );
    await elementResult.click();

    await expect(page).toHaveURL(new RegExp(`[?&]node=${escapeRegExp(nodeId)}(?:&|$)`));
    await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: 15_000 });

    const targetCard = page.getByTestId(`node-${nodeId}`);
    await expect(targetCard).toBeVisible();
    await expect(targetCard).toHaveAttribute('data-selected', 'true');
    await expect(page.locator(`.react-flow__node[data-id="${nodeId}"]`)).toBeFocused();

    expect(errors).toEqual([]);
  });
});
