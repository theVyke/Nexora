import { addDescription } from './progressive-note';
import { expect, test, type Page } from '@playwright/test';

function createButton(page: Page) {
  return page.getByRole('button', { name: 'Novo projeto', exact: true });
}

function projectRow(page: Page, name: string) {
  return page.getByRole('link', { name, exact: true });
}

function deleteProjectButton(page: Page, name: string) {
  return page.getByRole('button', { name: `Excluir projeto ${name}`, exact: true });
}

function canvasPath(page: Page) {
  return page.getByRole('navigation', { name: 'Caminho do canvas' });
}

function navPanel(page: Page) {
  return page.getByRole('complementary', { name: 'Navegação do projeto' });
}

async function expectCanvasOpen(page: Page, project: string, canvas = 'Início') {
  const path = canvasPath(page);
  await expect(path.getByText(project, { exact: true })).toBeVisible();
  await expect(path.getByText(canvas, { exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByTestId('nexora-board')).toBeVisible();
}

async function startProject(page: Page, name: string, canvas = 'Início') {
  await createButton(page).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Nome do projeto' }).fill(name);
  const canvasInput = dialog.getByRole('textbox', { name: 'Nome do canvas' });
  await expect(canvasInput).toHaveValue('Início');
  if (canvas !== 'Início') {
    await canvasInput.fill(canvas);
  }
  await dialog.getByRole('button', { name: 'Criar projeto', exact: true }).click();
  await expectCanvasOpen(page, name, canvas);
  await expect(page.locator('[data-testid^="node-"]')).toHaveCount(0);
}

async function createNote(page: Page, title: string, body: string) {
  await page.getByRole('toolbar', { name: 'Ferramentas do canvas' })
    .getByRole('button', { name: 'Texto', exact: true }).click();
  await page.locator('.react-flow__pane').click({ position: { x: 370, y: 210 } });
  const titleInput = page.getByRole('textbox', { name: 'Título da nota' });
  await expect(titleInput).toBeFocused();
  await titleInput.fill(title);
  await addDescription(page);
  const bodyInput = page.getByRole('textbox', { name: 'Conteúdo da nota' });
  await bodyInput.fill(body);
  await bodyInput.press('Control+Enter');
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Salvo localmente' })).toBeVisible();
}

async function openNavPanel(page: Page) {
  const panel = navPanel(page);
  if (!(await panel.isVisible())) {
    await page.getByRole('button', { name: 'Abrir painel de navegação', exact: true }).click();
    await expect(panel).toBeVisible();
  }
  return panel;
}

test.describe('F02.4 — Exclusão de projetos e canvases pessoais', () => {
  test('exige nome exato para excluir projeto pessoal, permite cancelar e preserva outro projeto', async ({ page }) => {
    await page.goto('/');
    await startProject(page, 'Atlas');
    await createNote(page, 'Mapa de trilhas', 'Rota oeste do Atlas');
    await canvasPath(page).getByRole('button', { name: 'Atlas', exact: true }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(projectRow(page, 'Atlas')).toBeVisible();

    await startProject(page, 'Pesquisa');
    await createNote(page, 'Registro do laboratório', 'Experimento de Pesquisa');
    await canvasPath(page).getByRole('button', { name: 'Pesquisa', exact: true }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(projectRow(page, 'Atlas')).toBeVisible();
    await expect(projectRow(page, 'Pesquisa')).toBeVisible();

    const trigger = deleteProjectButton(page, 'Atlas');
    await trigger.click();

    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Excluir projeto', exact: true })).toBeVisible();
    await expect(dialog.getByText(/excluir permanentemente o projeto/i)).toBeVisible();
    await expect(dialog.getByText(/backup/i)).toBeVisible();

    const confirmInput = dialog.getByRole('textbox', { name: /digite/i });
    const confirmButton = dialog.getByRole('button', { name: 'Excluir projeto', exact: true });
    await expect(confirmInput).toBeFocused();
    await expect(confirmButton).toBeDisabled();

    await confirmInput.fill('atlas');
    await expect(confirmButton).toBeDisabled();
    await confirmInput.fill('Atlas ');
    await expect(confirmButton).toBeDisabled();
    await confirmInput.fill('Pesquisa');
    await expect(confirmButton).toBeDisabled();
    await confirmInput.fill('Atlas');
    await expect(confirmButton).toBeEnabled();

    await dialog.getByRole('button', { name: 'Cancelar', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect(projectRow(page, 'Atlas')).toBeVisible();
    await expect(projectRow(page, 'Pesquisa')).toBeVisible();

    await page.reload();
    await expect(projectRow(page, 'Atlas')).toBeVisible();
    await expect(projectRow(page, 'Pesquisa')).toBeVisible();

    await deleteProjectButton(page, 'Atlas').click();
    await expect(dialog).toBeVisible();
    await confirmInput.fill('Atlas');
    await expect(confirmButton).toBeEnabled();
    await confirmButton.click();

    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('status').filter({ hasText: 'Projeto excluído.' })).toBeVisible();
    await expect(projectRow(page, 'Pesquisa')).toBeVisible();
    await expect(projectRow(page, 'Atlas')).toHaveCount(0);

    await page.reload();
    await expect(projectRow(page, 'Pesquisa')).toBeVisible();
    await expect(projectRow(page, 'Atlas')).toHaveCount(0);

    await projectRow(page, 'Pesquisa').click();
    await expectCanvasOpen(page, 'Pesquisa', 'Início');
    await expect(page.getByRole('heading', { name: 'Registro do laboratório' })).toBeVisible();
    await expect(page.getByText('Experimento de Pesquisa')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Mapa de trilhas' })).toHaveCount(0);
  });

  test('bloqueia a exclusão do último canvas raiz na interface e permite remover raiz adicional', async ({ page }) => {
    await page.goto('/');
    await startProject(page, 'Caderno');
    await createNote(page, 'Nota da raiz principal', 'Conteúdo preservado na raiz');

    const panel = await openNavPanel(page);
    const tree = panel.getByRole('tree', { name: 'Árvore de canvases' });
    await expect(tree.getByRole('button', { name: 'Início', exact: true })).toHaveAttribute('aria-current', 'page');

    const deleteCanvasBtn = panel.getByRole('button', { name: 'Excluir canvas', exact: true });
    await expect(deleteCanvasBtn).toBeEnabled();
    await deleteCanvasBtn.click();

    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Excluir canvas', exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Cancelar', exact: true })).toBeFocused();
    await dialog.getByRole('button', { name: 'Excluir canvas', exact: true }).click();
    await expect(dialog.getByRole('alert')).toContainText(
      'Não é possível excluir o último canvas raiz do projeto.',
    );

    await dialog.getByRole('button', { name: 'Cancelar', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expectCanvasOpen(page, 'Caderno', 'Início');

    await openNavPanel(page);
    await panel.getByRole('button', { name: 'Novo canvas principal', exact: true }).click();
    await expect(dialog.getByRole('heading', { name: 'Novo canvas principal', exact: true })).toBeVisible();
    await dialog.getByRole('textbox', { name: 'Nome do canvas' }).fill('Anexo');
    await dialog.getByRole('button', { name: 'Criar canvas', exact: true }).click();

    await expect(dialog).toHaveCount(0);
    await expectCanvasOpen(page, 'Caderno', 'Anexo');
    await openNavPanel(page);
    await expect(tree.getByRole('button', { name: 'Início', exact: true })).toBeVisible();
    await expect(tree.getByRole('button', { name: 'Anexo', exact: true })).toHaveAttribute('aria-current', 'page');

    await deleteCanvasBtn.click();
    await expect(dialog.getByRole('heading', { name: 'Excluir canvas', exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: 'Excluir canvas', exact: true }).click();

    await expect(dialog).toHaveCount(0);
    await expectCanvasOpen(page, 'Caderno', 'Início');
    await openNavPanel(page);
    await expect(tree.getByRole('button', { name: 'Início', exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(tree.getByRole('button', { name: 'Anexo', exact: true })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Nota da raiz principal' })).toBeVisible();

    await page.reload();
    await expectCanvasOpen(page, 'Caderno', 'Início');
    await expect(page.getByRole('heading', { name: 'Nota da raiz principal' })).toBeVisible();

    const reopenedPanel = await openNavPanel(page);
    const reopenedTree = reopenedPanel.getByRole('tree', { name: 'Árvore de canvases' });
    await expect(reopenedTree.getByRole('button', { name: 'Início', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(reopenedTree.getByRole('button', { name: 'Anexo', exact: true })).toHaveCount(0);

    await reopenedPanel.getByRole('button', { name: 'Excluir canvas', exact: true }).click();
    await expect(dialog.getByRole('heading', { name: 'Excluir canvas', exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: 'Excluir canvas', exact: true }).click();
    await expect(dialog.getByRole('alert')).toContainText(
      'Não é possível excluir o último canvas raiz do projeto.',
    );
  });
});
