import { addDescription } from './progressive-note';
import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';

type ExportedNode = {
  id: string;
  type: string;
  data?: {
    title?: string;
  };
};

type ExportedEdge = {
  id: string;
  source: string;
  target: string;
  label: string;
  description?: string;
  direction: 'none' | 'forward' | 'reverse';
  color: string;
};

type ExportedBackup = {
  format: string;
  schemaVersion: number;
  workspace: { name: string };
  canvases: Array<{
    nodes: ExportedNode[];
    edges: ExportedEdge[];
  }>;
};

type DirectionCase = {
  value: 'forward' | 'none' | 'reverse';
  radioLabel: string;
};

const DIRECTION_CASES: readonly DirectionCase[] = [
  { value: 'forward', radioLabel: 'Seta para o destino' },
  { value: 'none', radioLabel: 'Sem seta' },
  { value: 'reverse', radioLabel: 'Seta para a origem' },
];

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

function edgePathLocator(page: Page): Locator {
  return page.locator('path.react-flow__edge-path');
}

function edgeLabelLocator(page: Page, label: string): Locator {
  return page.locator('.nexora-edge-label').filter({ hasText: label });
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

async function connectNodesByClick(page: Page, source: Locator, target: Locator) {
  const connectBtn = canvasToolbar(page).getByRole('button', { name: 'Conectar', exact: true });
  await connectBtn.click();
  await expect(connectBtn).toHaveAttribute('aria-pressed', 'true');

  await source.click();
  await target.click();

  await expect(
    canvasToolbar(page).getByRole('button', { name: 'Selecionar', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
}

async function selectEdgeByLabel(page: Page, label: string): Promise<Locator> {
  const edgeLabel = edgeLabelLocator(page, label);
  await expect(edgeLabel).toBeVisible({ timeout: 15_000 });
  await edgeLabel.click();
  await expect(edgeLabel).toHaveAttribute('data-selected', 'true');
  const panel = propertiesPanel(page);
  await expect(panel).toBeVisible();
  return panel;
}

async function expectEndpoints(panel: Locator, sourceTitle: string, targetTitle: string) {
  const endpoints = panel.getByLabel('Extremidades da conexão').locator('.nx-rel-endpoint');
  await expect(endpoints.nth(0)).toContainText('Origem');
  await expect(endpoints.nth(0)).toContainText(sourceTitle);
  await expect(endpoints.nth(1)).toContainText('Destino');
  await expect(endpoints.nth(1)).toContainText(targetTitle);
}

async function expectDirectionMarkers(
  page: Page,
  direction: 'none' | 'forward' | 'reverse',
) {
  const edgePath = edgePathLocator(page);
  await expect(edgePath).toHaveCount(1);

  if (direction === 'forward') {
    await expect(edgePath).toHaveAttribute('marker-end', /nexora-arrow/);
    await expect(edgePath).not.toHaveAttribute('marker-start', /nexora-arrow/);
  } else if (direction === 'reverse') {
    await expect(edgePath).toHaveAttribute('marker-start', /nexora-arrow/);
    await expect(edgePath).not.toHaveAttribute('marker-end', /nexora-arrow/);
  } else {
    await expect(edgePath).not.toHaveAttribute('marker-start', /nexora-arrow/);
    await expect(edgePath).not.toHaveAttribute('marker-end', /nexora-arrow/);
  }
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

test.describe('F07.1 — Propriedades de conexão, direções e persistência', () => {
  test('edita rótulo, descrição, cor e testa as 3 direções com recarga e backup em contexto limpo', async ({
    page,
    browser,
  }) => {
    test.setTimeout(90_000);
    const errors = trackRuntimeErrors(page);

    const projectName = 'Fluxo Conexões';
    const canvasName = 'Mapa';
    const sourceTitle = 'Nota Origem';
    const targetTitle = 'Nota Destino';
    const edgeLabel = 'depende de';
    const edgeDescription = 'Relação validada no fluxo F07.1.';
    const edgeColor = '#5A81B3';

    await startProject(page, projectName, canvasName);

    const sourceNote = await createNote(
      page,
      sourceTitle,
      'Conteúdo da nota de origem.',
      { x: 200, y: 220 },
    );
    const targetNote = await createNote(
      page,
      targetTitle,
      'Conteúdo da nota de destino.',
      { x: 620, y: 220 },
    );

    await connectNodesByClick(page, sourceNote, targetNote);
    await expect(page.locator('.react-flow__edge')).toHaveCount(1);

    let panel = propertiesPanel(page);
    await expect(panel).toBeVisible();
    await expectEndpoints(panel, sourceTitle, targetTitle);

    await panel.getByLabel('Rótulo', { exact: true }).fill(edgeLabel);
    await expect(edgeLabelLocator(page, edgeLabel)).toBeVisible();

    const descriptionInput = panel.getByLabel('Descrição');
    await descriptionInput.fill(edgeDescription);
    await descriptionInput.blur();

    const colorInput = panel.getByLabel('Código hexadecimal da cor');
    await colorInput.fill(edgeColor);
    await colorInput.blur();

    // Testa todas as 3 direções via marcadores SVG reais, garantindo que origem e destino nunca troquem
    for (const directionCase of DIRECTION_CASES) {
      await panel.getByRole('radio', { name: directionCase.radioLabel }).click();
      await expect(panel.getByRole('radio', { name: directionCase.radioLabel })).toHaveAttribute(
        'aria-checked',
        'true',
      );
      await expectEndpoints(panel, sourceTitle, targetTitle);
      await expectDirectionMarkers(page, directionCase.value);

      await waitForSaved(page);
      await page.reload();
      await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: 15_000 });
      await expectDirectionMarkers(page, directionCase.value);

      panel = await selectEdgeByLabel(page, edgeLabel);
      await expectEndpoints(panel, sourceTitle, targetTitle);
      await expect(panel.getByLabel('Rótulo', { exact: true })).toHaveValue(edgeLabel);
      await expect(panel.getByLabel('Descrição')).toHaveValue(edgeDescription);
      await expect(panel.getByLabel('Código hexadecimal da cor')).toHaveValue(edgeColor);
      await expect(panel.getByRole('radio', { name: directionCase.radioLabel })).toHaveAttribute(
        'aria-checked',
        'true',
      );
      await breadcrumbNav(page).getByRole('button', { name: projectName }).click();
      await expect(page).toHaveURL(/\/$/);

      const exportBtn = page.getByRole('button', { name: `Exportar projeto ${projectName}` });
      const [download] = await Promise.all([page.waitForEvent('download'), exportBtn.click()]);
      const downloadPath = await download.path();
      expect(downloadPath).toBeTruthy();

      const exportedJson = await readFile(downloadPath!, 'utf-8');
      const parsed = JSON.parse(exportedJson) as ExportedBackup;
      expect(parsed.format).toBe('nexora-workspace-backup');

      const exportedCanvas = parsed.canvases[0];
      const exportedSource = exportedCanvas?.nodes.find(
        (node) => node.type === 'text' && node.data?.title === sourceTitle,
      );
      const exportedTarget = exportedCanvas?.nodes.find(
        (node) => node.type === 'text' && node.data?.title === targetTitle,
      );
      const exportedEdge = exportedCanvas?.edges.find((edge) => edge.label === edgeLabel);

      expect(exportedSource).toBeDefined();
      expect(exportedTarget).toBeDefined();
      expect(exportedEdge).toBeDefined();
      expect(exportedEdge?.source).toBe(exportedSource?.id);
      expect(exportedEdge?.target).toBe(exportedTarget?.id);
      expect(exportedEdge?.direction).toBe(directionCase.value);
      expect(exportedEdge?.description).toBe(edgeDescription);
      expect(exportedEdge?.color.toUpperCase()).toBe(edgeColor);

      // Importa em contexto isolado limpo e compara via rótulos (IDs remapeados)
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

        await isolatedPage.getByRole('link', { name: projectName, exact: true }).click();
        await expect(isolatedPage.getByTestId('nexora-board')).toBeVisible({ timeout: 15_000 });

        await expect(
          isolatedPage.locator('[data-testid^="node-"]').filter({ hasText: sourceTitle }),
        ).toBeVisible();
        await expect(
          isolatedPage.locator('[data-testid^="node-"]').filter({ hasText: targetTitle }),
        ).toBeVisible();

        const restoredEdgeLabel = edgeLabelLocator(isolatedPage, edgeLabel);
        await expect(restoredEdgeLabel).toBeVisible();
        const restoredTestId = await restoredEdgeLabel.getAttribute('data-testid');
        expect(restoredTestId).toBeTruthy();
        expect(restoredTestId).not.toBe(`edge-label-${exportedEdge!.id}`);

        await expectDirectionMarkers(isolatedPage, directionCase.value);

        const restoredPanel = await selectEdgeByLabel(isolatedPage, edgeLabel);
        await expectEndpoints(restoredPanel, sourceTitle, targetTitle);
        await expect(restoredPanel.getByLabel('Rótulo', { exact: true })).toHaveValue(edgeLabel);
        await expect(restoredPanel.getByLabel('Descrição')).toHaveValue(edgeDescription);
        await expect(restoredPanel.getByLabel('Código hexadecimal da cor')).toHaveValue(edgeColor);
        await expect(
          restoredPanel.getByRole('radio', { name: directionCase.radioLabel }),
        ).toHaveAttribute('aria-checked', 'true');

        expect(isolatedErrors).toEqual([]);
      } finally {
        await isolatedContext.close();
      }

      if (directionCase !== DIRECTION_CASES.at(-1)) {
        await page.getByRole('link', { name: projectName, exact: true }).click();
        panel = await selectEdgeByLabel(page, edgeLabel);
      }
    }

    expect(errors).toEqual([]);
  });
});
