import { addDescription } from './progressive-note';
import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';

type ExportedNode = {
  id: string;
  type: string;
  data?: {
    kind?: string;
    title?: string;
  };
  style?: {
    backgroundColor?: string;
    borderColor?: string;
    fillOpacity?: number;
  };
};

type ExportedBackup = {
  format: string;
  schemaVersion: number;
  workspace: { name: string };
  canvases: Array<{
    nodes: ExportedNode[];
  }>;
};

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

function canvasToolbar(page: Page): Locator {
  return page.getByRole('toolbar', { name: 'Ferramentas do canvas' });
}

function breadcrumbNav(page: Page): Locator {
  return page.getByRole('navigation', { name: 'Caminho do canvas' });
}

function propertiesPanel(page: Page): Locator {
  return page.getByRole('complementary', { name: 'Propriedades', exact: true });
}

function shapeCards(page: Page, kind?: 'rectangle' | 'circle'): Locator {
  return kind
    ? page.locator(`.nexora-shape-card[data-shape-kind="${kind}"]`)
    : page.locator('.nexora-shape-card');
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

async function activateShapeTool(page: Page): Promise<Locator> {
  await canvasToolbar(page).getByRole('button', { name: 'Forma', exact: true }).click();
  const overlay = page.getByTestId('shape-tool-overlay');
  await expect(overlay).toBeVisible();
  return overlay;
}

async function createRectangleByClick(page: Page, point: { x: number; y: number }) {
  const overlay = await activateShapeTool(page);
  await overlay.click({ position: point });
  await expect(overlay).toHaveCount(0);
}

async function createCircleByDrag(
  page: Page,
  start: { x: number; y: number },
  end: { x: number; y: number },
) {
  const overlay = await activateShapeTool(page);
  const circlePicker = page.getByTestId('shape-picker-circle');
  await circlePicker.click();
  await expect(circlePicker).toHaveAttribute('aria-checked', 'true');

  const box = await overlay.boundingBox();
  if (!box) {
    throw new Error('Overlay da ferramenta de forma não possui caixa delimitadora.');
  }

  await page.mouse.move(box.x + start.x, box.y + start.y);
  await page.mouse.down();
  await page.mouse.move(box.x + end.x, box.y + end.y, { steps: 8 });
  await page.mouse.up();
  await expect(overlay).toHaveCount(0);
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

  const note = page.locator('[data-testid^="node-"]').filter({ hasText: title });
  await expect(note).toBeVisible();
  return note;
}

function parseAlpha(cssColor: string): number {
  const normalized = cssColor.trim().toLowerCase();
  if (normalized === 'transparent') {
    return 0;
  }

  const slashMatch = normalized.match(/\/\s*([\d.]+)(%?)\s*\)$/);
  if (slashMatch) {
    const value = Number.parseFloat(slashMatch[1]);
    return slashMatch[2] === '%' ? value / 100 : value;
  }

  const rgbaMatch = normalized.match(
    /^rgba\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*,\s*([\d.]+)\s*\)$/,
  );
  if (rgbaMatch) {
    return Number.parseFloat(rgbaMatch[1]);
  }

  return 1;
}

async function expectNoteFillAlpha(note: Locator, expected: number) {
  await expect(async () => {
    const bg = await note.evaluate((el) => window.getComputedStyle(el).backgroundColor);
    const alpha = parseAlpha(bg);
    expect(Math.abs(alpha - expected)).toBeLessThanOrEqual(0.1);
  }).toPass({ timeout: 5_000 });
}

async function styleNoteViaInspector(
  page: Page,
  note: Locator,
  options: { backgroundColor: string; borderColor: string; fillOpacityPercent: number },
) {
  await note.click({ position: { x: 48, y: 24 } });
  await expect(note).toHaveAttribute('data-selected', 'true');

  const panel = propertiesPanel(page);
  await expect(panel).toBeVisible();

  await panel.getByLabel('Fundo').first().fill(options.backgroundColor);
  await panel.getByLabel('Contorno').first().fill(options.borderColor);

  const opacityInput = panel.getByLabel('Opacidade do preenchimento').first();
  const maxAttr = await opacityInput.getAttribute('max');
  const max = maxAttr ? Number.parseFloat(maxAttr) : 100;
  const opacityValue =
    Number.isFinite(max) && max <= 1
      ? String(options.fillOpacityPercent / 100)
      : String(options.fillOpacityPercent);
  await opacityInput.fill(opacityValue);

  await expectNoteFillAlpha(note, options.fillOpacityPercent / 100);
  await panel.getByRole('button', { name: 'Fechar painel' }).click();
  await expect(panel).toHaveCount(0);
}

async function chooseImportFile(page: Page, fileName: string, content: string) {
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

test.describe('F04.3–F04.4 — Formas, histórico e backup em projeto pessoal', () => {
  test('cria retângulo por clique, círculo por arraste, cancela com Escape e suporta desfazer/refazer', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await startProject(page, 'Diagrama Formas', 'Quadro');

    // Escape cancela a ferramenta de forma sem criar elementos
    const overlay = await activateShapeTool(page);
    await page.keyboard.press('Escape');
    await expect(overlay).toHaveCount(0);
    await expect(shapeCards(page)).toHaveCount(0);
    await expect(
      canvasToolbar(page).getByRole('button', { name: 'Selecionar', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');

    // Cria retângulo por clique
    await createRectangleByClick(page, { x: 280, y: 220 });
    const rectCard = shapeCards(page, 'rectangle');
    await expect(rectCard).toHaveCount(1);
    await expect(rectCard).toBeVisible();

    // Cria círculo por arraste
    await createCircleByDrag(page, { x: 520, y: 180 }, { x: 700, y: 340 });
    const circleCard = shapeCards(page, 'circle');
    await expect(circleCard).toHaveCount(1);
    await expect(circleCard).toBeVisible();

    const circleBox = await circleCard.boundingBox();
    expect(circleBox).not.toBeNull();
    expect(circleBox!.width).toBeGreaterThanOrEqual(120);
    expect(circleBox!.height).toBeGreaterThanOrEqual(120);

    // Desfazer remove círculo e depois retângulo; refazer restaura ambos
    const undoBtn = page.getByRole('button', { name: 'Desfazer' });
    const redoBtn = page.getByRole('button', { name: 'Refazer' });

    await undoBtn.click();
    await expect(shapeCards(page, 'circle')).toHaveCount(0);
    await expect(shapeCards(page, 'rectangle')).toHaveCount(1);

    await undoBtn.click();
    await expect(shapeCards(page)).toHaveCount(0);

    await redoBtn.click();
    await expect(shapeCards(page, 'rectangle')).toHaveCount(1);

    await redoBtn.click();
    await expect(shapeCards(page, 'circle')).toHaveCount(1);

    await waitForSaved(page);
    expect(errors).toEqual([]);
  });

  test('ajusta título e corpo da forma sem alterar seu nome de indexação', async ({ page }) => {
    await startProject(page, 'Tipografia em formas');
    await createRectangleByClick(page, { x: 340, y: 240 });
    const card = shapeCards(page, 'rectangle');
    await card.click();
    const properties = page.getByRole('button', { name: 'Propriedades', exact: true });
    if (await properties.getAttribute('aria-pressed') === 'false') await properties.click();
    await page.getByLabel('Nome de indexação').fill('Nome para busca');
    await page.getByLabel('Nome de indexação').press('Tab');
    await page.keyboard.press('Escape');
    await card.dblclick();

    const title = page.getByRole('textbox', { name: 'Título da forma' });
    const body = page.getByRole('textbox', { name: 'Conteúdo da forma' });
    await title.fill('Título interno');
    await body.fill('Texto interno');
    await page.getByRole('button', { name: 'Tipografia', exact: true }).click();
    await page.getByRole('button', { name: 'Tamanho do título Padrão' }).click();
    await page.getByRole('button', { name: '24 px', exact: true }).click();
    await page.getByRole('button', { name: 'Corpo Inter' }).click();
    await page.getByRole('button', { name: 'IBM Plex Mono' }).click();
    const more = card.getByRole('button', { name: 'Mais', exact: true });
    await more.click();
    await body.click();
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    await body.press('Control+Enter');

    await expect(card).toHaveAttribute('aria-label', 'Nome para busca');
    await expect(card.getByTestId('shape-content-title')).toHaveCSS('font-size', '24px');
    await expect(card.getByTestId('shape-content-body')).toHaveCSS('font-family', /IBM Plex Mono/);
    await waitForSaved(page);
    await page.reload();
    await expect(card.getByTestId('shape-content-title')).toHaveCSS('font-size', '24px');
  });

  test('persiste formas e nota estilizada após recarga e preserva no backup export/import', async ({
    page,
    browser,
  }) => {
    test.setTimeout(90_000);
    const errors = trackRuntimeErrors(page);
    await startProject(page, 'Atlas Geométrico', 'Esquema');

    await createRectangleByClick(page, { x: 240, y: 220 });
    await createCircleByDrag(page, { x: 480, y: 180 }, { x: 640, y: 340 });

    const noteTitle = 'Legenda visual';
    const noteBody = 'Nota translúcida acompanhada de formas.';
    const note = await createNote(page, noteTitle, noteBody, { x: 760, y: 210 });
    await styleNoteViaInspector(page, note, {
      backgroundColor: '#2B4C7E',
      borderColor: '#38BDF8',
      fillOpacityPercent: 0,
    });
    await waitForSaved(page);

    // Recarga mantém as duas formas e o estilo da nota
    await page.reload();
    await expect(shapeCards(page, 'rectangle')).toHaveCount(1, { timeout: 15_000 });
    await expect(shapeCards(page, 'circle')).toHaveCount(1);
    const reloadedNote = page.locator('[data-testid^="node-"]').filter({ hasText: noteTitle });
    await expect(reloadedNote).toContainText(noteBody);
    await expectNoteFillAlpha(reloadedNote, 0);

    // Exporta o projeto pessoal no Dashboard
    await breadcrumbNav(page).getByRole('button', { name: 'Atlas Geométrico' }).click();
    await expect(page).toHaveURL(/\/$/);

    const exportBtn = page.getByRole('button', { name: 'Exportar projeto Atlas Geométrico' });
    const [download] = await Promise.all([page.waitForEvent('download'), exportBtn.click()]);
    const downloadPath = await download.path();
    expect(downloadPath).toBeTruthy();

    const exportedJson = await readFile(downloadPath!, 'utf-8');
    const parsed = JSON.parse(exportedJson) as ExportedBackup;
    expect(parsed.format).toBe('nexora-workspace-backup');

    const exportedNodes = parsed.canvases[0]?.nodes ?? [];
    const exportedShapes = exportedNodes.filter((node) => node.type === 'shape');
    expect(exportedShapes.map((node) => node.data?.kind).sort()).toEqual(['circle', 'rectangle']);

    const exportedNote = exportedNodes.find(
      (node) => node.type === 'text' && node.data?.title === noteTitle,
    );
    expect(exportedNote).toBeDefined();
    expect(exportedNote?.style?.backgroundColor?.toUpperCase()).toBe('#2B4C7E');
    expect(exportedNote?.style?.borderColor?.toUpperCase()).toBe('#38BDF8');
    expect(exportedNote?.style?.fillOpacity).toBeCloseTo(0, 2);

    // Importa em contexto isolado e verifica restauração visual
    const isolatedContext = await browser.newContext();
    try {
      const isolatedPage = await isolatedContext.newPage();
      const isolatedErrors = trackRuntimeErrors(isolatedPage);
      await isolatedPage.emulateMedia({ reducedMotion: 'reduce' });

      await isolatedPage.goto('/');
      await chooseImportFile(isolatedPage, download.suggestedFilename(), exportedJson);

      const importDialog = isolatedPage.getByRole('dialog', {
        name: 'Importar projeto como nova cópia',
      });
      await expect(importDialog).toBeVisible();
      await importDialog.getByRole('button', { name: 'Importar como cópia' }).click();
      await expect(importDialog).toHaveCount(0);

      await isolatedPage.getByRole('link', { name: 'Atlas Geométrico', exact: true }).click();
      await expect(isolatedPage.getByTestId('nexora-board')).toBeVisible({ timeout: 15_000 });

      await expect(shapeCards(isolatedPage, 'rectangle')).toHaveCount(1);
      await expect(shapeCards(isolatedPage, 'circle')).toHaveCount(1);
      const restoredNote = isolatedPage
        .locator('[data-testid^="node-"]')
        .filter({ hasText: noteTitle });
      await expect(restoredNote).toContainText(noteBody);
      await expectNoteFillAlpha(restoredNote, 0);

      expect(isolatedErrors).toEqual([]);
    } finally {
      await isolatedContext.close();
    }

    expect(errors).toEqual([]);
  });
});
