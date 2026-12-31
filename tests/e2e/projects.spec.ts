import { addDescription } from './progressive-note';
import { chromium, expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('tipografia da nota persiste e acompanha o backup', async ({ page }) => {
  await page.goto('/');
  await startProject(page, 'Estudo de fontes');
  await page.getByRole('button', { name: 'Criar primeira nota' }).click();
  await page.getByLabel('Título da nota').fill('Farol gótico');
  await page.getByRole('button', { name: 'Tipografia' }).click();
  await page.getByRole('button', { name: 'Título Inter' }).click();
  await page.getByRole('button', { name: 'Cloister Black' }).click();
  await page.getByRole('button', { name: 'Corpo Inter' }).click();
  await page.getByRole('button', { name: 'Source Serif 4' }).click();
  await page.keyboard.press('Escape');
  await page.getByLabel('Título da nota').press('Control+Enter');
  const card = page.locator('.nexora-note-card').filter({ hasText: 'Farol gótico' });
  await card.hover();
  await card.getByRole('button', { name: 'Adicionar descrição' }).click();
  await page.getByRole('textbox', { name: 'Conteúdo da nota' }).fill('Uma rota segura.');
  await page.getByRole('textbox', { name: 'Conteúdo da nota' }).press('Control+Enter');
  const note = page.locator('.nexora-note-card').filter({ hasText: 'Farol gótico' });
  await expect(note.locator('.nexora-note-title')).toHaveCSS('font-family', /Cloister Black/);
  await expect(note.locator('.nexora-note-body')).toHaveCSS('font-family', /Source Serif 4/);
  const loadedFonts = await page.evaluate(async () => Promise.all([
    document.fonts.load('400 16px "Cloister Black"', 'Ação'),
    document.fonts.load('italic 700 16px "Source Serif 4"', 'Ação'),
  ]).then((faces) => faces.map((face) => face.length > 0)));
  expect(loadedFonts).toEqual([true, true]);
  await page.getByTestId('export-open').click();
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('export-dialog').getByRole('button', { name: 'Backup do projeto (.json)' }).click(),
  ]);
  const backup = JSON.parse(await readFile(await file.path(), 'utf8'));
  expect(backup.canvases[0].nodes[0].data.typography).toEqual({ titleFontId: 'cloister-black', bodyFontId: 'source-serif-4' });
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(note.locator('.nexora-note-title')).toHaveCSS('font-family', /Cloister Black/);
  await note.dblclick();
  await page.getByRole('button', { name: 'Tipografia' }).click();
  await expect(page.getByRole('button', { name: 'Título Cloister Black' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Corpo Source Serif 4' })).toBeVisible();
});

test('primeira nota, descrição pelo teclado, movimento e backup editável', async ({ page }) => {
  await page.goto('/');
  await startProject(page, 'História');
  const first = page.getByRole('button', { name: 'Criar primeira nota' });
  await first.press('Enter');
  const title = page.getByLabel('Título da nota');
  await expect(title).toBeFocused();
  await title.fill('O farol');
  await title.press('Enter');
  const note = page.locator('.nexora-note-card');
  await expect(note).toBeVisible();
  await note.hover();
  const addDescription = note.getByRole('button', { name: 'Adicionar descrição' });
  await expect(addDescription).toBeVisible();
  await addDescription.focus();
  await expect(addDescription).toBeFocused();
  await page.keyboard.press('Enter');
  const body = page.getByRole('textbox', { name: 'Conteúdo da nota' });
  await expect(body).toBeFocused();
  await body.fill('Pista na areia');
  await body.press('Control+Enter');
  await expect(first).toHaveCount(0);
  await expect(note).toContainText('O farol');
  await expect(note).toContainText('Pista na areia');
  const initial = (await note.boundingBox())!;
  await note.getByRole('button', { name: 'Propriedades', exact: true }).click();
  await page.getByText('Mover sem arrastar').click();
  await page.getByRole('group', { name: /Mover cartão/ }).getByRole('button', { name: 'Direita' }).click();
  await expect.poll(async () => (await note.boundingBox())!.x).toBeCloseTo(initial.x + 10, 0);
  await page.keyboard.press('Escape');
  const trigger = page.getByTestId('export-open');
  await trigger.click();
  const dialog = page.getByTestId('export-dialog');
  await expect(dialog.getByLabel('Fechar exportação')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.locator(':focus')).toHaveCount(1);
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'Backup do projeto (.json)' }).click(),
  ]);
  const data = JSON.parse(await readFile(await file.path(), 'utf8'));
  expect(data.workspace.name).toBe('História');
  expect(data.canvases[0].nodes[0].data.title).toBe('O farol');
  expect(JSON.stringify(data.canvases[0].nodes[0].data.content)).toContain('Pista na areia');
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await page.reload();
  await expect(note).toContainText('Pista na areia');
});

test('a demonstração identifica o modo e permite voltar aos projetos pessoais', async ({ page }) => {
  await page.goto('/editor');
  const exit = page.getByRole('button', { name: 'Demonstração · Voltar aos meus projetos' });
  await expect(exit).toBeVisible();
  await page.getByTestId('export-open').click();
  await expect(page.getByTestId('export-dialog')).toContainText('Demonstração');
  await expect(page.getByRole('button', { name: 'Backup do projeto (.json)' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await exit.click();
  await expect(createButton(page)).toBeVisible();
});

function createButton(page: Page) {
  return page.getByRole('button', { name: 'Novo projeto', exact: true });
}

function projectRow(page: Page, name: string) {
  return page.getByRole('link', { name, exact: true });
}

function demoLink(page: Page) {
  return page.getByRole('link', { name: 'Demonstração · Mar de Vidro' });
}

function canvasPath(page: Page) {
  return page.getByRole('navigation', { name: 'Caminho do canvas' });
}

async function expectFirstCanvas(page: Page, project: string, canvas = 'Início') {
  const path = canvasPath(page);
  await expect(path.getByText(project, { exact: true })).toBeVisible();
  await expect(path.getByText(canvas, { exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByTestId('nexora-board')).toBeVisible();
}

async function startProject(page: Page, name: string) {
  await createButton(page).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Nome do projeto' }).fill(name);
  await expect(dialog.getByRole('textbox', { name: 'Nome do canvas' })).toHaveValue('Início');
  await dialog.getByRole('button', { name: 'Criar projeto' }).click();
  await expectFirstCanvas(page, name);
  await expect(page.locator('[data-testid^="node-"]')).toHaveCount(0);
}

test('preserva uma nota confirmada ao tentar recarregar imediatamente', async ({ page }) => {
  await page.goto('/');
  await startProject(page, 'Recuperação');
  await page.getByRole('button', { name: 'Texto', exact: true }).click();
  await page.locator('.react-flow__pane').click({ position: { x: 370, y: 210 } });
  const title = page.getByRole('textbox', { name: 'Título da nota' });
  await title.fill('Pista recém-confirmada');
  let guarded = false;
  page.once('dialog', async dialog => {
    guarded = dialog.type() === 'beforeunload';
    await dialog.dismiss();
  });
  await title.press('Control+Enter');
  try {
    await page.reload();
  } catch (error) {
    if (!guarded || !String(error).includes('ERR_ABORTED')) throw error;
  }
  await expect(page.getByRole('heading', { name: 'Pista recém-confirmada' })).toBeVisible();
  await expect(page.getByLabel('Salvo localmente')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Pista recém-confirmada' })).toBeVisible();
});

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

test.describe('F01 — Projetos pessoais', () => {
  test('abre uma base vazia e valida o formulário sem gravar ao cancelar', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Projetos', exact: true })).toBeVisible();
    await expect(createButton(page)).toBeEnabled();
    await page.setViewportSize({ width: 640, height: 720 });
    await createButton(page).click();
    await page.keyboard.press('Escape');
    await expect(createButton(page)).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(640);
    await expect(demoLink(page)).toHaveAttribute('href', '/demo');
    await expect(projectRow(page, 'Mar de Vidro')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Retomar canvas' })).toHaveCount(0);

    await createButton(page).click();
    const dialog = page.getByRole('dialog');
    const project = dialog.getByRole('textbox', { name: 'Nome do projeto' });
    const canvas = dialog.getByRole('textbox', { name: 'Nome do canvas' });
    const submit = dialog.getByRole('button', { name: 'Criar projeto' });
    await expect(project).toBeFocused();
    await expect(canvas).toHaveValue('Início');
    await project.fill('   ');
    await expect(submit).toBeDisabled();
    await project.fill('Descartar');
    await canvas.fill('   ');
    await expect(submit).toBeDisabled();
    await canvas.fill('Rascunho');
    await expect(submit).toBeEnabled();
    await dialog.getByRole('button', { name: 'Cancelar' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(createButton(page)).toBeFocused();

    await page.reload();
    await expect(projectRow(page, 'Descartar')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Retomar canvas' })).toHaveCount(0);
    await demoLink(page).click();
    await expect(page).toHaveURL(/\/demo$/);
    await expect(projectRow(page, 'Mar de Vidro')).toBeVisible();
  });

  test('retoma o Início correto e isola Atlas, Pesquisa e Mar de Vidro', async ({ page, context }) => {
    await page.goto('/');
    await startProject(page, 'Atlas');
    const atlasUrl = page.url();
    await createNote(page, 'Mapa de trilhas', 'Rota oeste do Atlas');
    await page.getByRole('button', { name: 'Abrir painel de navegação' }).click();
    const navigation = page.getByRole('complementary', { name: 'Navegação do projeto' });
    await expect(navigation.getByRole('heading', { name: 'Atlas' })).toBeVisible();
    const dashboard = navigation.getByRole('button', { name: 'Voltar ao Dashboard' });
    await expect(navigation.getByRole('button').first()).toHaveText('Voltar ao Dashboard');
    await dashboard.click();
    await expect(page).toHaveURL(/\/$/);
    await expect(projectRow(page, 'Atlas')).toBeVisible();
    await expect(page.getByRole('img', { name: 'Prévia de Início' })).toBeVisible();

    await startProject(page, 'Pesquisa');
    const researchUrl = page.url();
    expect(researchUrl).not.toBe(atlasUrl);
    await createNote(page, 'Registro do laboratório', 'Experimento de Pesquisa');
    await expect(page.getByRole('heading', { name: 'Mapa de trilhas' })).toHaveCount(0);

    const reopened = await context.newPage();
    await page.close();
    await reopened.goto('/');
    await expect(projectRow(reopened, 'Atlas')).toBeVisible();
    await expect(projectRow(reopened, 'Pesquisa')).toBeVisible();
    const resume = reopened.getByRole('link', { name: 'Retomar canvas' });
    await expect(resume).toContainText('Pesquisa');
    await expect(resume).toContainText('Início');
    await expect(resume.getByRole('img', { name: 'Prévia de Início' })).toBeVisible();
    await resume.click();
    await expectFirstCanvas(reopened, 'Pesquisa');
    await expect(reopened).toHaveURL(researchUrl);
    await expect(reopened.getByRole('heading', { name: 'Registro do laboratório' })).toBeVisible();
    await expect(reopened.getByText('Experimento de Pesquisa')).toBeVisible();
    await expect(reopened.getByRole('heading', { name: 'Mapa de trilhas' })).toHaveCount(0);

    await reopened.goto('/');
    const search = reopened.getByRole('searchbox', { name: 'Buscar projetos e canvases' });
    await search.fill('  ÁTLAS  ');
    await expect(projectRow(reopened, 'Atlas')).toBeVisible();
    await expect(projectRow(reopened, 'Pesquisa')).toHaveCount(0);
    await search.fill('Início');
    await expect(projectRow(reopened, 'Atlas')).toBeVisible();
    await expect(projectRow(reopened, 'Pesquisa')).toBeVisible();
    await search.fill('Mar de Vidro');
    await expect(reopened.getByText(/nenhum .*encontrad/i)).toBeVisible();
    await expect(projectRow(reopened, 'Atlas')).toHaveCount(0);
    await expect(projectRow(reopened, 'Pesquisa')).toHaveCount(0);
    await expect(projectRow(reopened, 'Mar de Vidro')).toHaveCount(0);
    await search.clear();
    await projectRow(reopened, 'Atlas').click();
    await expectFirstCanvas(reopened, 'Atlas');
    await expect(reopened).toHaveURL(atlasUrl);
    await expect(reopened.getByRole('heading', { name: 'Mapa de trilhas' })).toBeVisible();
    await expect(reopened.getByText('Rota oeste do Atlas')).toBeVisible();
    await expect(reopened.getByRole('heading', { name: 'Registro do laboratório' })).toHaveCount(0);

    await reopened.goto('/');
    await demoLink(reopened).click();
    await expect(projectRow(reopened, 'Mar de Vidro')).toBeVisible();
    await expect(projectRow(reopened, 'Atlas')).toHaveCount(0);
    await expect(projectRow(reopened, 'Pesquisa')).toHaveCount(0);
    await reopened.getByRole('link', { name: 'Abrir editor' }).click();
    await expect(reopened.getByTestId('node-cais-velho')).toBeVisible();
    await expect(reopened.getByRole('heading', { name: 'Mapa de trilhas' })).toHaveCount(0);
    await expect(reopened.getByRole('heading', { name: 'Registro do laboratório' })).toHaveCount(0);
    await reopened.goto('/');
    await expect(reopened.getByRole('link', { name: 'Retomar canvas' })).toContainText('Atlas');
  });
});

test('insere uma nota pelo clique direito e exibe os marcadores das listas ao editar e reabrir', async ({ page }) => {
  await page.goto('/');
  await startProject(page, 'Anotações');

  const pane = page.locator('.react-flow__pane');
  const board = page.getByTestId('nexora-board');
  const menu = page.getByRole('menu', { name: 'Inserir no canvas' });
  await pane.click({ button: 'right', position: { x: 380, y: 230 } });
  const text = menu.getByRole('menuitem', { name: 'Texto', exact: true });
  await expect(text).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(board).toBeFocused();
  await page.keyboard.press('/');
  await expect(text).toBeFocused();
  await page.keyboard.press('Escape');

  await pane.click({ button: 'right', position: { x: 380, y: 230 } });
  await text.click();
  const draft = page.locator('[data-editing="true"]');
  await expect(draft).toBeVisible();
  const paneRect = await pane.boundingBox();
  const draftRect = await draft.boundingBox();
  expect(draftRect!.x).toBeCloseTo(paneRect!.x + 380, 0);
  expect(draftRect!.y).toBeCloseTo(paneRect!.y + 230, 0);
  await page.getByRole('textbox', { name: 'Título da nota' }).fill('Roteiro');
  await addDescription(page);

  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' });
  await editor.pressSequentially('Mapa');
  await editor.press('Enter');
  await editor.pressSequentially('Lanterna');
  await editor.press('Enter');
  await editor.pressSequentially('Abrir a trilha');
  const clickFormatButton = async (name: string) => {
    const button = page.getByRole('button', { name, exact: true });
    if (!(await button.isVisible())) {
      await page.locator('.nexora-note-editor-formatbar').getByRole('button', { name: 'Mais', exact: true }).click();
    }
    await button.click();
  };
  await editor.getByText('Mapa', { exact: true }).click();
  await clickFormatButton('Lista com marcadores');
  await editor.getByText('Lanterna', { exact: true }).click();
  await clickFormatButton('Lista com marcadores');
  await editor.getByText('Abrir a trilha', { exact: true }).click();
  await clickFormatButton('Lista numerada');
  await expect(editor.locator('ul')).toHaveCSS('list-style-type', 'disc');
  await expect(editor.locator('ul > li')).toHaveCount(2);
  await expect(editor.locator('ol')).toHaveCSS('list-style-type', 'decimal');
  await editor.press('End');
  await editor.press('Enter');
  await editor.pressSequentially('Registrar a rota');
  await expect(editor.locator('ol > li')).toHaveCount(2);
  await editor.press('Control+Enter');

  const card = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Roteiro' }) });
  await expect(card.locator('ul')).toHaveCSS('list-style-type', 'disc');
  await expect(card.locator('ol')).toHaveCSS('list-style-type', 'decimal');
  await card.click({ button: 'right' });
  await expect(menu).toHaveCount(0);

  await expect(page.getByRole('status').filter({ hasText: 'Salvo localmente' })).toBeVisible();
  await page.reload();
  await expect(card.locator('ul > li')).toHaveText(['Mapa', 'Lanterna']);
  await expect(card.locator('ol > li')).toHaveText(['Abrir a trilha', 'Registrar a rota']);
});

test('troca a seta pela mão aberta e fechada durante o pan', async ({ page }) => {
  await page.goto('/');
  await startProject(page, 'Cursores');
  const pane = page.locator('.react-flow__pane');
  await expect(pane).toHaveCSS('cursor', /^url\(.+\) 5 5, default$/);

  await page.getByRole('button', { name: 'Mover vista' }).click();
  await expect(pane).toHaveCSS('cursor', /^url\(.+\) 16 17, grab$/);
  await pane.hover({ position: { x: 400, y: 260 } });
  await page.mouse.down();
  await page.mouse.move(440, 280);
  await expect(pane).toHaveCSS('cursor', /^url\(.+\) 16 17, grabbing$/);
  await page.mouse.up();
  await expect(pane).toHaveCSS('cursor', /^url\(.+\) 16 17, grab$/);
});

test('F01 reabre o perfil do Edge e recupera a raiz se o último destino sumir', async ({ baseURL }, info) => {
  test.setTimeout(60000);
  const open = () => chromium.launchPersistentContext(info.outputPath('perfil'), {
    channel: 'msedge', headless: true, baseURL: baseURL!, viewport: { width: 1440, height: 900 },
  });
  const first = await open();
  try {
    const page = await first.newPage();
    await page.goto('/');
    await expect(page.getByText('Crie seu primeiro projeto')).toBeVisible();
    await page.screenshot({ animations: 'disabled', path: info.outputPath('vazio.png') });
    await createButton(page).click();
    await page.getByLabel('Nome do projeto').fill('Caderno');
    await page.getByLabel('Nome do canvas').fill('Ideias');
    await page.screenshot({ animations: 'disabled', path: info.outputPath('novo.png') });
    await page.getByRole('button', { name: 'Criar projeto' }).dblclick();
    await expectFirstCanvas(page, 'Caderno', 'Ideias');
    await createNote(page, 'Nota persistida', 'Conteúdo do primeiro quadro');
    await canvasPath(page).getByRole('button', { name: 'Caderno' }).click();
    await startProject(page, 'Segundo');
    await createNote(page, 'Última nota', 'Outro conteúdo');
  } finally {
    await first.close();
  }
  const second = await open();
  try {
    const page = await second.newPage();
    await page.goto('/');
    const resume = page.getByRole('link', { name: 'Retomar canvas' });
    await expect(resume).toContainText('Segundo');
    await expect(projectRow(page, 'Caderno')).toHaveCount(1);
    await page.screenshot({ animations: 'disabled', path: info.outputPath('recentes.png') });
    await resume.click();
    await expect(page.getByText('Outro conteúdo')).toBeVisible();
    await page.evaluate(() => {
      const key = 'nexora.personal.recent';
      const saved = JSON.parse(localStorage.getItem(key)!);
      saved[0].canvasId = 'removido';
      localStorage.setItem(key, JSON.stringify(saved));
    });
    await page.goto('/');
    await resume.click();
    await expect(page.getByText('Outro conteúdo')).toBeVisible();
    await page.goto('/');
    await projectRow(page, 'Caderno').click();
    await expectFirstCanvas(page, 'Caderno', 'Ideias');
    await expect(page.getByText('Conteúdo do primeiro quadro')).toBeVisible();
  } finally {
    await second.close();
  }
});
