import { addDescription } from './progressive-note';
import { readFile } from 'node:fs/promises';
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

function createProjectButton(page: Page): Locator {
  return page.getByRole('button', { name: 'Novo projeto', exact: true });
}

function projectRow(page: Page, name: string): Locator {
  return page.getByRole('link', { name, exact: true });
}

function breadcrumbNav(page: Page): Locator {
  return page.getByRole('navigation', { name: 'Caminho do canvas' });
}

function navPanel(page: Page): Locator {
  return page.getByRole('complementary', { name: 'Navegação do projeto' });
}

function canvasTree(page: Page): Locator {
  return page.getByRole('tree', { name: 'Árvore de canvases' });
}

function canvasToolbar(page: Page): Locator {
  return page.getByRole('toolbar', { name: 'Ferramentas do canvas' });
}

function propertiesPanel(page: Page): Locator {
  return page.getByRole('complementary', { name: 'Propriedades', exact: true });
}

function allCanvasNodes(page: Page): Locator {
  return page.locator('[data-testid^="node-"]');
}

function allCanvasEdges(page: Page): Locator {
  return page.locator('.react-flow__edge');
}

async function waitForSaved(page: Page) {
  await expect(
    page.getByRole('status').filter({ hasText: 'Salvo localmente' }),
  ).toBeVisible({ timeout: 10_000 });
}

async function clickPanePoint(page: Page, x: number, y: number) {
  const pane = page.locator('.react-flow__pane');
  await expect(pane).toBeVisible();
  await pane.click({ position: { x, y } });
}

async function startProject(page: Page, projectName: string, canvasName = 'Início') {
  await createProjectButton(page).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Nome do projeto' }).fill(projectName);
  const canvasInput = dialog.getByRole('textbox', { name: 'Nome do canvas' });
  await canvasInput.fill(canvasName);
  await dialog.getByRole('button', { name: 'Criar projeto' }).click();

  const path = breadcrumbNav(page);
  await expect(path.getByText(projectName, { exact: true })).toBeVisible();
  await expect(path.getByText(canvasName, { exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByTestId('nexora-board')).toBeVisible();
}

async function openNavPanel(page: Page) {
  if ((await navPanel(page).count()) === 0) {
    await page.getByRole('button', { name: /Abrir painel de navegação/i }).click();
  }
  await expect(navPanel(page)).toBeVisible();
}

async function closeNavPanel(page: Page) {
  if ((await navPanel(page).count()) > 0) {
    await navPanel(page).getByRole('button', { name: 'Fechar painel de navegação' }).click();
    await expect(navPanel(page)).toHaveCount(0);
  }
}

async function createNote(
  page: Page,
  title: string,
  body: string,
  point: { x: number; y: number },
) {
  await canvasToolbar(page).getByRole('button', { name: 'Texto', exact: true }).click();
  await clickPanePoint(page, point.x, point.y);

  const titleInput = page.getByRole('textbox', { name: 'Título da nota' });
  await expect(titleInput).toBeFocused();
  await titleInput.fill(title);
  await addDescription(page);

  const bodyInput = page.getByRole('textbox', { name: 'Conteúdo da nota' });
  await bodyInput.click();
  await bodyInput.fill(body);
  await bodyInput.press('Control+Enter');

  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  await waitForSaved(page);
}

async function createSubcanvas(
  page: Page,
  name: string,
  point: { x: number; y: number },
) {
  await canvasToolbar(page).getByRole('button', { name: 'Mais' }).click();
  await page.getByRole('menuitem', { name: 'Criar subcanvas' }).click();
  await clickPanePoint(page, point.x, point.y);

  const dialog = page.getByRole('dialog', { name: 'Criar subcanvas' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Nome').fill(name);
  await dialog.getByRole('button', { name: 'Criar subcanvas' }).click();
  await expect(dialog).toHaveCount(0);

  const card = allCanvasNodes(page).filter({ hasText: name });
  await expect(card).toHaveCount(1);
  await expect(card).toHaveClass(/nexora-subcanvas-card/);
  await waitForSaved(page);
  return card;
}

async function createReference(
  page: Page,
  targetName: string,
  point: { x: number; y: number },
) {
  await canvasToolbar(page).getByRole('button', { name: 'Mais' }).click();
  await page.getByRole('menuitem', { name: 'Vincular canvas' }).click();
  await clickPanePoint(page, point.x, point.y);

  const dialog = page.getByRole('dialog', { name: 'Vincular canvas' });
  await expect(dialog).toBeVisible();
  const listbox = dialog.getByRole('listbox', { name: 'Canvases disponíveis' });
  const option = listbox.getByRole('option', { name: new RegExp(`^${targetName}`, 'i') });
  await expect(option).toBeVisible();
  await option.click();
  await dialog.getByRole('button', { name: 'Adicionar vínculo' }).click();
  await expect(dialog).toHaveCount(0);

  const card = allCanvasNodes(page).filter({ hasText: targetName });
  await expect(card).toHaveCount(1);
  await expect(card).toHaveClass(/nexora-reference-card/);
  await waitForSaved(page);
  return card;
}

async function connectNodes(page: Page, source: Locator, target: Locator, label?: string) {
  await canvasToolbar(page).getByRole('button', { name: 'Conectar' }).click();
  await expect(
    canvasToolbar(page).getByRole('button', { name: 'Conectar' }),
  ).toHaveAttribute('aria-pressed', 'true');

  await source.click();
  await target.click();

  await expect(
    canvasToolbar(page).getByRole('button', { name: 'Selecionar' }),
  ).toHaveAttribute('aria-pressed', 'true');

  if (label) {
    const panel = propertiesPanel(page);
    await expect(panel).toBeVisible();
    await panel.getByLabel('Rótulo', { exact: true }).fill(label);
    await panel.getByRole('button', { name: 'Fechar propriedades' }).click();
    await expect(panel).toHaveCount(0);
  }
  await waitForSaved(page);
}

async function chooseImportFile(
  page: Page,
  fileName: string,
  content: string,
) {
  const [fileChooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Importar projeto' }).click(),
  ]);
  await fileChooser.setFiles({
    name: fileName,
    mimeType: 'application/json',
    buffer: Buffer.from(content, 'utf-8'),
  });
}

test.describe('F02 — Organização, exportação e recuperação de projetos', () => {
  test('ajusta tipografia dos vínculos pelas propriedades e mantém os gestos de abertura', async ({ page }) => {
    await page.goto('/');
    await startProject(page, 'Tipografia de vínculos');
    const card = await createSubcanvas(page, 'Mapa de trilhas', { x: 480, y: 240 });
    await card.click();
    const properties = page.getByRole('button', { name: 'Propriedades', exact: true });
    if (await properties.getAttribute('aria-pressed') === 'false') await properties.click();
    const trigger = page.getByRole('button', { name: 'Tipografia', exact: true });
    await trigger.click();
    const panel = page.getByRole('group', { name: 'Tipografia', exact: true });
    await expect(panel.getByRole('button')).toHaveCount(2);
    const family = panel.getByRole('button', { name: 'Título Inter' });
    await family.press('ArrowRight');
    await expect(page.getByRole('button', { name: 'Inter', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(panel.getByRole('button', { name: 'Título Source Serif 4' })).toBeFocused();
    await panel.getByRole('button', { name: 'Tamanho do título Padrão' }).click();
    await page.getByRole('button', { name: '32 px', exact: true }).click();
    await expect(card.locator('.nexora-subcanvas-title')).toHaveCSS('font-size', '32px');
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    await page.reload();
    await expect(card.locator('.nexora-subcanvas-title')).toHaveCSS('font-family', /Source Serif 4/);
    await card.dblclick();
    await expect(breadcrumbNav(page)).toContainText('Mapa de trilhas');

    const reference = await createReference(page, 'Início', { x: 500, y: 300 });
    await reference.click();
    if (await properties.getAttribute('aria-pressed') === 'false') await properties.click();
    await trigger.click();
    await panel.getByRole('button', { name: 'Título Inter' }).click();
    await page.getByRole('button', { name: 'IBM Plex Mono' }).click();
    await expect(reference.locator('.nexora-reference-title')).toHaveCSS('font-family', /IBM Plex Mono/);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await reference.getByRole('button', { name: 'Abrir referência Início' }).press('Enter');
    await expect(breadcrumbNav(page).getByText('Início', { exact: true })).toHaveAttribute('aria-current', 'page');
  });

  test('mantém título e subtítulo do subcanvas dentro do cartão ao criar e reduzir', async ({ page }) => {
    await page.goto('/');
    await startProject(page, 'Projeto de dimensões');
    const card = await createSubcanvas(page, 'Um nome longo de subcanvas', { x: 480, y: 240 });
    const expectFooterInside = async () => {
      const bounds = await card.boundingBox();
      const footer = await card.locator('.nexora-subcanvas-footer').boundingBox();
      expect(bounds).not.toBeNull();
      expect(footer).not.toBeNull();
      expect(footer!.y + footer!.height).toBeLessThanOrEqual(bounds!.y + bounds!.height);
    };
    await expect(card).toHaveCSS('height', '200px');
    await expectFooterInside();

    await card.click();
    await page.getByRole('toolbar', { name: 'Ações do elemento selecionado' })
      .getByRole('button', { name: 'Redimensionar' }).click();
    const dimensions = page.getByRole('dialog', { name: 'Dimensões do cartão' });
    await dimensions.getByRole('spinbutton', { name: 'Altura' }).fill('160');
    await dimensions.getByRole('button', { name: 'Aplicar' }).click();
    await expect(card).toHaveCSS('height', '160px');
    await expectFooterInside();
  });

  test('exclui subcanvas pelo quadro somente após digitar seu nome', async ({ page }) => {
    await page.goto('/');
    await startProject(page, 'Projeto da exclusão');
    const card = await createSubcanvas(page, 'Rascunho', { x: 480, y: 240 });
    await card.click();
    await page.getByRole('toolbar', { name: 'Ações do elemento selecionado' })
      .getByRole('button', { name: 'Excluir subcanvas' }).click();

    const dialog = page.getByRole('alertdialog', { name: 'Excluir subcanvas' });
    await expect(dialog).toBeVisible();
    const confirm = dialog.getByRole('button', { name: 'Excluir subcanvas' });
    const name = dialog.getByRole('textbox', { name: 'Nome do subcanvas' });
    await expect(confirm).toBeDisabled();
    await name.fill('rascunho');
    await expect(confirm).toBeDisabled();
    await name.fill('Rascunho');
    await expect(confirm).toBeEnabled();
    await confirm.click();
    await expect(dialog).toHaveCount(0);
    await expect(card).toHaveCount(0);

    await openNavPanel(page);
    await expect(canvasTree(page).getByRole('button', { name: 'Rascunho' })).toHaveCount(0);
    await page.reload();
    await expect(allCanvasNodes(page).filter({ hasText: 'Rascunho' })).toHaveCount(0);
  });

  test('cria novo canvas raiz, renomeia projeto e canvas, exporta JSON e restaura em contexto isolado', async ({
    page,
    browser,
  }) => {
    test.setTimeout(90_000);
    const errors = trackRuntimeErrors(page);

    await page.goto('/');
    await startProject(page, 'Expedição Norte', 'Mapa Inicial');

    // 1. Cria novo canvas raiz no workspace pessoal
    await openNavPanel(page);
    await navPanel(page).getByRole('button', { name: 'Novo canvas principal' }).click();
    const createRootDialog = page.getByRole('dialog', { name: 'Novo canvas principal' });
    await expect(createRootDialog).toBeVisible();
    await createRootDialog.getByLabel('Nome do canvas').fill('Rotas Auxiliares');
    await createRootDialog.getByRole('button', { name: 'Criar canvas' }).click();
    await expect(createRootDialog).toHaveCount(0);
    await openNavPanel(page);

    await expect(breadcrumbNav(page).getByText('Rotas Auxiliares', { exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(canvasTree(page).getByRole('button', { name: 'Mapa Inicial' })).toBeVisible();
    await expect(canvasTree(page).getByRole('button', { name: 'Rotas Auxiliares' })).toHaveAttribute(
      'aria-current',
      'page',
    );

    // 2. Renomeia o canvas raiz recém-criado e o projeto
    await navPanel(page).getByRole('button', { name: 'Renomear canvas' }).click();
    const renameCanvasDialog = page.getByRole('dialog', { name: 'Renomear canvas' });
    await expect(renameCanvasDialog).toBeVisible();
    await renameCanvasDialog.getByLabel('Nome do canvas').fill('Anexo Cartográfico');
    await renameCanvasDialog.getByRole('button', { name: 'Salvar nome' }).click();
    await expect(renameCanvasDialog).toHaveCount(0);
    await openNavPanel(page);

    await expect(breadcrumbNav(page).getByText('Anexo Cartográfico', { exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(canvasTree(page).getByRole('button', { name: 'Anexo Cartográfico' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(canvasTree(page).getByRole('button', { name: 'Rotas Auxiliares' })).toHaveCount(0);

    await navPanel(page).getByRole('button', { name: 'Renomear projeto' }).click();
    const renameWorkspaceDialog = page.getByRole('dialog', { name: 'Renomear projeto' });
    await expect(renameWorkspaceDialog).toBeVisible();
    await renameWorkspaceDialog.getByLabel('Nome do projeto').fill('Atlas Boreal');
    await renameWorkspaceDialog.getByRole('button', { name: 'Salvar nome' }).click();
    await expect(renameWorkspaceDialog).toHaveCount(0);
    await openNavPanel(page);

    await expect(breadcrumbNav(page).getByRole('button', { name: 'Atlas Boreal' })).toBeVisible();
    await expect(navPanel(page).getByRole('heading', { name: 'Atlas Boreal' })).toBeVisible();

    // Volta ao primeiro canvas raiz e monta cena completa: nota, filho, referência e conexão
    await canvasTree(page).getByRole('button', { name: 'Mapa Inicial' }).click();
    await expect(breadcrumbNav(page).getByText('Mapa Inicial', { exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await closeNavPanel(page);

    await createNote(page, 'Diário de bordo', 'Anotação principal da travessia.', {
      x: 260,
      y: 220,
    });
    const noteCard = allCanvasNodes(page).filter({ hasText: 'Diário de bordo' });

    const childCard = await createSubcanvas(page, 'Base da Cordilheira', {
      x: 680,
      y: 190,
    });
    const refCard = await createReference(page, 'Anexo Cartográfico', {
      x: 680,
      y: 440,
    });

    await connectNodes(page, noteCard, childCard, 'desdobra');
    await expect(allCanvasEdges(page)).toHaveCount(1);
    await expect(page.locator('.nexora-edge-label').filter({ hasText: 'desdobra' })).toBeVisible();

    // Entra no subcanvas filho, adiciona uma nota interna e retorna ao pai
    await childCard.dblclick();
    await expect(breadcrumbNav(page).getByText('Base da Cordilheira', { exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await createNote(page, 'Registro do cume', 'Altitude medida ao amanhecer.', {
      x: 380,
      y: 240,
    });
    await breadcrumbNav(page).getByRole('button', { name: 'Mapa Inicial' }).click();
    await expect(allCanvasNodes(page)).toHaveCount(3);
    await expect(allCanvasEdges(page)).toHaveCount(1);
    await expect(refCard).toBeVisible();
    await waitForSaved(page);

    // 3. Volta ao Dashboard e exporta o projeto em JSON
    await breadcrumbNav(page).getByRole('button', { name: 'Atlas Boreal' }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(projectRow(page, 'Atlas Boreal')).toBeVisible();
    await expect(projectRow(page, 'Expedição Norte')).toHaveCount(0);

    const exportBtn = page.getByRole('button', { name: 'Exportar projeto Atlas Boreal' });
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      exportBtn.click(),
    ]);

    expect(download.suggestedFilename()).toMatch(/^nexora-atlas-boreal-\d{4}-\d{2}-\d{2}\.json$/);
    const downloadPath = await download.path();
    expect(downloadPath).toBeTruthy();
    const exportedJson = await readFile(downloadPath!, 'utf-8');
    const parsedExport = JSON.parse(exportedJson) as {
      format: string;
      schemaVersion: number;
      workspace: { name: string };
      canvases: unknown[];
    };
    expect(parsedExport.format).toBe('nexora-workspace-backup');
    expect(parsedExport.schemaVersion).toBe(1);
    expect(parsedExport.workspace.name).toBe('Atlas Boreal');
    expect(parsedExport.canvases).toHaveLength(3);

    await expect(
      page.getByRole('status').filter({ hasText: 'Projeto "Atlas Boreal" exportado em JSON.' }),
    ).toBeVisible();

    // 4. Importa o JSON em um NOVO contexto isolado de navegador e valida restauração completa
    const isolatedContext = await browser.newContext();
    try {
      const isolatedPage = await isolatedContext.newPage();
      const isolatedErrors = trackRuntimeErrors(isolatedPage);

      await isolatedPage.goto('/');
      await expect(isolatedPage.getByText('Crie seu primeiro projeto')).toBeVisible();
      await expect(projectRow(isolatedPage, 'Atlas Boreal')).toHaveCount(0);

      await chooseImportFile(isolatedPage, download.suggestedFilename(), exportedJson);

      const importDialog = isolatedPage.getByRole('dialog', {
        name: 'Importar projeto como nova cópia',
      });
      await expect(importDialog).toBeVisible();
      await expect(importDialog).toContainText('Atlas Boreal');
      await expect(importDialog).toContainText('3 canvases');
      await importDialog.getByRole('button', { name: 'Importar como cópia' }).click();
      await expect(importDialog).toHaveCount(0);

      await expect(
        isolatedPage
          .getByRole('status')
          .filter({ hasText: 'Projeto "Atlas Boreal" importado como nova cópia.' }),
      ).toBeVisible();
      await expect(projectRow(isolatedPage, 'Atlas Boreal')).toBeVisible();

      // Abre o projeto restaurado e verifica árvore, nota, filho, referência e conexão
      await projectRow(isolatedPage, 'Atlas Boreal').click();
      await expect(isolatedPage.getByTestId('nexora-board')).toBeVisible();

      await openNavPanel(isolatedPage);
      const restoredTree = canvasTree(isolatedPage);
      await expect(restoredTree.getByRole('button', { name: 'Mapa Inicial' })).toBeVisible();
      await expect(restoredTree.getByRole('button', { name: 'Base da Cordilheira' })).toBeVisible();
      await expect(restoredTree.getByRole('button', { name: 'Anexo Cartográfico' })).toBeVisible();
      await restoredTree.getByRole('button', { name: 'Mapa Inicial' }).click();
      await closeNavPanel(isolatedPage);

      // Confirma nota, cartão filho, cartão referência e aresta com rótulo
      await expect(allCanvasNodes(isolatedPage)).toHaveCount(3);
      await expect(allCanvasEdges(isolatedPage)).toHaveCount(1);
      await expect(isolatedPage.getByRole('heading', { name: 'Diário de bordo' })).toBeVisible();
      await expect(isolatedPage.getByText('Anotação principal da travessia.')).toBeVisible();
      await expect(
        isolatedPage.locator('.nexora-edge-label').filter({ hasText: 'desdobra' }),
      ).toBeVisible();

      const restoredChild = allCanvasNodes(isolatedPage).filter({
        hasText: 'Base da Cordilheira',
      });
      const restoredRef = allCanvasNodes(isolatedPage).filter({
        hasText: 'Anexo Cartográfico',
      });
      await expect(restoredChild).toHaveClass(/nexora-subcanvas-card/);
      await expect(restoredRef).toHaveClass(/nexora-reference-card/);

      // Navega até o subcanvas filho e confirma conteúdo e hierarquia
      await restoredChild.dblclick();
      await expect(
        breadcrumbNav(isolatedPage).getByText('Base da Cordilheira', { exact: true }),
      ).toHaveAttribute('aria-current', 'page');
      await expect(breadcrumbNav(isolatedPage)).toContainText('Mapa Inicial');
      await expect(isolatedPage.getByRole('heading', { name: 'Registro do cume' })).toBeVisible();
      await expect(isolatedPage.getByText('Altitude medida ao amanhecer.')).toBeVisible();

      // Volta ao pai e navega pela referência para confirmar o destino raiz
      await breadcrumbNav(isolatedPage).getByRole('button', { name: 'Mapa Inicial' }).click();
      await expect(allCanvasNodes(isolatedPage)).toHaveCount(3);
      await restoredRef.dblclick();
      await expect(
        breadcrumbNav(isolatedPage).getByText('Anexo Cartográfico', { exact: true }),
      ).toHaveAttribute('aria-current', 'page');
      await expect(breadcrumbNav(isolatedPage)).not.toContainText('Mapa Inicial');

      // Recarrega no contexto isolado para confirmar persistência real no novo IndexedDB
      await isolatedPage.reload();
      await expect(
        breadcrumbNav(isolatedPage).getByText('Anexo Cartográfico', { exact: true }),
      ).toHaveAttribute('aria-current', 'page');
      await openNavPanel(isolatedPage);
      await canvasTree(isolatedPage).getByRole('button', { name: 'Mapa Inicial' }).click();
      await closeNavPanel(isolatedPage);
      await expect(allCanvasNodes(isolatedPage)).toHaveCount(3);
      await expect(allCanvasEdges(isolatedPage)).toHaveCount(1);
      await expect(isolatedPage.getByRole('heading', { name: 'Diário de bordo' })).toBeVisible();

      expect(isolatedErrors).toEqual([]);
    } finally {
      await isolatedContext.close();
    }

    expect(errors).toEqual([]);
  });

  test('rejeita importação malformada ou incompatível sem alterar projetos existentes', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);

    await page.goto('/');
    await startProject(page, 'Projeto Seguro', 'Quadro Base');
    await createNote(page, 'Nota preservada', 'Conteúdo que não pode ser perdido.', {
      x: 340,
      y: 220,
    });
    await breadcrumbNav(page).getByRole('button', { name: 'Projeto Seguro' }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(projectRow(page, 'Projeto Seguro')).toBeVisible();

    // Caso 1: JSON truncado / sintaxe inválida
    await chooseImportFile(
      page,
      'backup-truncado.json',
      '{"format":"nexora-workspace-backup","schemaVersion":1,"workspace":',
    );
    const truncatedDialog = page.getByRole('dialog', {
      name: 'Importar projeto como nova cópia',
    });
    await expect(truncatedDialog).toBeVisible();
    await truncatedDialog.getByRole('button', { name: 'Importar como cópia' }).click();
    await expect(truncatedDialog.getByRole('alert')).toBeVisible();
    await truncatedDialog.getByRole('button', { name: 'Cancelar' }).click();
    await expect(truncatedDialog).toHaveCount(0);

    // Caso 2: Versão de schema incompatível / estrutura inválida
    const incompatibleBackup = JSON.stringify({
      format: 'nexora-workspace-backup',
      schemaVersion: 99,
      exportedAt: Date.now(),
      workspace: {
        id: 'ws-invalido',
        name: 'Projeto Incompatível',
        description: '',
        createdAt: 1,
        updatedAt: 1,
      },
      canvases: [],
    });
    await chooseImportFile(page, 'backup-incompativel.json', incompatibleBackup);
    const incompatibleDialog = page.getByRole('dialog', {
      name: 'Importar projeto como nova cópia',
    });
    await expect(incompatibleDialog).toBeVisible();
    await incompatibleDialog.getByRole('button', { name: 'Importar como cópia' }).click();
    await expect(incompatibleDialog.getByRole('alert')).toBeVisible();
    await incompatibleDialog.getByRole('button', { name: 'Cancelar' }).click();
    await expect(incompatibleDialog).toHaveCount(0);

    // Caso 3: Referência quebrada (targetCanvasId ausente no pacote)
    const brokenRefBackup = JSON.stringify({
      format: 'nexora-workspace-backup',
      schemaVersion: 1,
      exportedAt: Date.now(),
      workspace: {
        id: 'ws-quebrado',
        name: 'Projeto Quebrado',
        description: '',
        createdAt: 1,
        updatedAt: 1,
      },
      canvases: [
        {
          canvas: {
            id: 'cv-raiz',
            workspaceId: 'ws-quebrado',
            parentCanvasId: null,
            name: 'Raiz',
            description: '',
            viewport: { x: 0, y: 0, zoom: 1 },
            createdAt: 1,
            updatedAt: 1,
          },
          nodes: [
            {
              id: 'ref-orfa',
              canvasId: 'cv-raiz',
              type: 'reference',
              position: { x: 100, y: 100 },
              width: 240,
              height: 140,
              zIndex: 1,
              schemaVersion: 1,
              createdAt: 1,
              updatedAt: 1,
              data: {
                title: 'Destino inexistente',
                targetCanvasId: 'cv-inexistente',
              },
            },
          ],
          edges: [],
          groups: [],
        },
      ],
    });
    await chooseImportFile(page, 'backup-destino-ausente.json', brokenRefBackup);
    const brokenDialog = page.getByRole('dialog', {
      name: 'Importar projeto como nova cópia',
    });
    await expect(brokenDialog).toBeVisible();
    await brokenDialog.getByRole('button', { name: 'Importar como cópia' }).click();
    await expect(brokenDialog.getByRole('alert')).toBeVisible();
    await brokenDialog.getByRole('button', { name: 'Cancelar' }).click();
    await expect(brokenDialog).toHaveCount(0);

    // Confirma que os dados anteriores permanecem intactos e nada foi adicionado
    await expect(projectRow(page, 'Projeto Seguro')).toBeVisible();
    await expect(projectRow(page, 'Projeto Incompatível')).toHaveCount(0);
    await expect(projectRow(page, 'Projeto Quebrado')).toHaveCount(0);

    await page.reload();
    await expect(projectRow(page, 'Projeto Seguro')).toBeVisible();
    await projectRow(page, 'Projeto Seguro').click();
    await expect(page.getByRole('heading', { name: 'Nota preservada' })).toBeVisible();
    await expect(page.getByText('Conteúdo que não pode ser perdido.')).toBeVisible();

    expect(errors).toEqual([]);
  });
});
