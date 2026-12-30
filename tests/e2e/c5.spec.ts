import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';

type Box = {
  x: number;
  y: number;
  width: number;
  height: number;
};

type Point = {
  x: number;
  y: number;
};

type Rgb = { r: number; g: number; b: number };
type Rgba = Rgb & { a: number };

type EdgeDirection = 'none' | 'forward' | 'reverse' | 'both';
type EdgePathKind = 'rounded' | 'orthogonal' | 'straight' | 'bezier';
type StrokePattern = 'solid' | 'dashed' | 'dotted';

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
  path: EdgePathKind;
  direction: EdgeDirection;
  strokeWidth?: number;
  strokePattern?: StrokePattern;
  labelPosition?: {
    t: number;
    offset: number;
  };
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

const DIRECTION_OPTIONS: ReadonlyArray<{
  value: EdgeDirection;
  pattern: RegExp;
}> = [
  { value: 'both', pattern: /Setas nas duas pontas|Duas pontas|Ambas as pontas|Seta dupla|Bidirecional/i },
  { value: 'forward', pattern: /^Seta para o destino$/i },
  { value: 'reverse', pattern: /^Seta para a origem$/i },
  { value: 'none', pattern: /^Sem seta$/i },
];

const PATH_OPTIONS: ReadonlyArray<{
  value: EdgePathKind;
  label: string;
}> = [
  { value: 'rounded', label: 'Ortogonal arredondado' },
  { value: 'orthogonal', label: 'Ortogonal reto' },
  { value: 'straight', label: 'Reta' },
  { value: 'bezier', label: 'Bézier' },
];

const STROKE_PATTERN_REGEX: Record<StrokePattern, RegExp> = {
  solid: /Contínuo|Sólido/i,
  dashed: /Tracejado/i,
  dotted: /Pontilhado/i,
};

test.use({ actionTimeout: 6_000 });

function trackRuntimeErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (
      msg.text().includes('net::ERR_FAILED') &&
      /^https?:\/\/[^/]+\.kaspersky-labs\.com\//.test(msg.location().url)
    ) {
      return;
    }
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

function allCanvasEdges(page: Page): Locator {
  return page.locator('.react-flow__edge');
}

function edgePathLocator(page: Page): Locator {
  return page.locator('path.react-flow__edge-path').first();
}

function edgeInteractionLocator(page: Page): Locator {
  return page.locator('path.react-flow__edge-interaction').first();
}

function edgeLabelLocator(page: Page, label?: string): Locator {
  const base = page.locator('.nexora-edge-label');
  return label ? base.filter({ hasText: label }).first() : base.first();
}

function nodeHandle(page: Page, nodeId: string, side: 'top' | 'right' | 'bottom' | 'left'): Locator {
  return page.locator(
    `.react-flow__node[data-id="${nodeId}"] .react-flow__handle[data-handleid="${side}"]`,
  );
}

function reconnectHandle(page: Page, edgeId: string, end: 'source' | 'target'): Locator {
  return page.getByTestId(`reconnect-${end}-${edgeId}`);
}

function directionOption(panel: Locator, direction: EdgeDirection): Locator {
  const match = DIRECTION_OPTIONS.find((item) => item.value === direction)!;
  return panel
    .getByRole('radio', { name: match.pattern })
    .or(panel.getByRole('button', { name: match.pattern }))
    .first();
}

function patternOption(panel: Locator, pattern: StrokePattern): Locator {
  const regex = STROKE_PATTERN_REGEX[pattern];
  return panel
    .getByRole('radio', { name: regex })
    .or(panel.getByRole('button', { name: regex }))
    .first();
}

function strokeWidthControl(panel: Locator): Locator {
  return panel.getByRole('slider', {name: 'Espessura'});
}

function strokeWidthResetButton(panel: Locator): Locator {
  return panel
    .getByRole('button', { name: /Restaurar espessura|Restaurar padrão|Espessura padrão|Padrão/i })
    .first();
}

function labelCenterResetButton(panel: Locator): Locator {
  return panel
    .getByRole('button', {
      name: /Centralizar rótulo|Voltar ao centro|Restaurar posição|Posição padrão|Centro/i,
    })
    .first();
}

async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox();
  if (!box) {
    throw new Error('O elemento não está visível ou não possui caixa delimitadora.');
  }
  return box;
}

async function centerOf(locator: Locator): Promise<Point> {
  const box = await boxOf(locator);
  return {
    x: box.x + box.width / 2,
    y: box.y + box.height / 2,
  };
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
  await expect(dialog).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Nome do projeto' }).fill(projectName);
  await dialog.getByRole('textbox', { name: 'Nome do canvas' }).fill(canvasName);
  await dialog.getByRole('button', { name: 'Criar projeto' }).click();
  await expect(dialog).toHaveCount(0);

  await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: 15_000 });
  await expect(breadcrumbNav(page).getByText(canvasName, { exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
}

async function createNote(
  page: Page,
  title: string,
  point: Point,
): Promise<{ locator: Locator; id: string }> {
  await canvasToolbar(page).getByRole('button', { name: 'Texto', exact: true }).click();
  await page.locator('.react-flow__pane').click({ position: point });

  const titleInput = page.getByRole('textbox', { name: 'Título da nota' });
  await expect(titleInput).toBeFocused();
  await titleInput.fill(title);
  await titleInput.press('Control+Enter');
  await expect(titleInput).toHaveCount(0);

  const note = page.locator('[data-testid^="node-"]').filter({ hasText: title }).first();
  await expect(note).toBeVisible();
  const testId = await note.getAttribute('data-testid');
  expect(testId).toBeTruthy();
  return { locator: note, id: testId!.replace(/^node-/, '') };
}

async function connectNodes(page: Page, source: Locator, target: Locator): Promise<string> {
  const connectBtn = canvasToolbar(page).getByRole('button', { name: 'Conectar', exact: true });
  await connectBtn.click();
  await expect(connectBtn).toHaveAttribute('aria-pressed', 'true');

  await source.click();
  await target.click();

  await expect(
    canvasToolbar(page).getByRole('button', { name: 'Selecionar', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(allCanvasEdges(page)).toHaveCount(1);

  const edgeId = await edgePathLocator(page).getAttribute('id');
  expect(edgeId).toBeTruthy();
  return edgeId!;
}

async function deselectCanvas(page: Page, point: Point = { x: 40, y: 110 }) {
  await page.locator('.react-flow__pane').click({ position: point });
}

async function selectEdgeByLabel(page: Page, label: string): Promise<Locator> {
  const edgeLabel = edgeLabelLocator(page, label);
  await expect(edgeLabel).toBeVisible({ timeout: 10_000 });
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

async function expectOptionSelected(option: Locator) {
  await expect
    .poll(async () =>
      option.evaluate(
        (el) =>
          el.getAttribute('aria-checked') === 'true' ||
          el.getAttribute('aria-pressed') === 'true' ||
          (el instanceof HTMLInputElement && el.checked),
      ),
    )
    .toBe(true);
}

async function expectDirectionMarkers(page: Page, direction: EdgeDirection) {
  const edgePath = edgePathLocator(page);
  await expect.poll(() => edgePath.evaluate(el => (el as SVGPathElement).getTotalLength())).toBeGreaterThan(0);

  if (direction === 'both') {
    await expect(edgePath).toHaveAttribute('marker-start', /url\(#.+\)/);
    await expect(edgePath).toHaveAttribute('marker-end', /url\(#.+\)/);
  } else if (direction === 'forward') {
    await expect(edgePath).toHaveAttribute('marker-end', /url\(#.+\)/);
    await expect(edgePath).not.toHaveAttribute('marker-start', /url\(#.+\)/);
  } else if (direction === 'reverse') {
    await expect(edgePath).toHaveAttribute('marker-start', /url\(#.+\)/);
    await expect(edgePath).not.toHaveAttribute('marker-end', /url\(#.+\)/);
  } else {
    await expect(edgePath).not.toHaveAttribute('marker-start', /url\(#.+\)/);
    await expect(edgePath).not.toHaveAttribute('marker-end', /url\(#.+\)/);
  }
}

async function setStrokeWidth(panel: Locator, value: number) {
  const control = strokeWidthControl(panel);
  await expect(control).toBeVisible();
  await control.focus();
  await control.fill(String(value));
  await control.blur();
}

async function readEdgeSvgMetrics(page: Page) {
  return edgePathLocator(page).evaluate((el) => {
    const computed = getComputedStyle(el);
    const interaction = document.querySelector('path.react-flow__edge-interaction');
    const interactionComputed = interaction ? getComputedStyle(interaction) : null;
    const d = el.getAttribute('d') ?? '';
    const dasharray = el.getAttribute('stroke-dasharray') ?? computed.strokeDasharray ?? 'none';
    const markerEndAttr = el.getAttribute('marker-end') ?? '';
    const markerIdMatch = markerEndAttr.match(/url\(#([^)]+)\)/);
    const markerEl = markerIdMatch ? document.getElementById(markerIdMatch[1]) : null;
    return {
      d,
      stroke: computed.stroke,
      strokeWidth: Number.parseFloat(computed.strokeWidth || '0'),
      dasharray: dasharray.trim(),
      strokeLinecap: computed.strokeLinecap,
      interactionWidth: interactionComputed
        ? Number.parseFloat(interactionComputed.strokeWidth || '0')
        : 0,
      markerWidth: markerEl ? Number.parseFloat(markerEl.getAttribute('markerWidth') || '0') : 0,
      markerHeight: markerEl ? Number.parseFloat(markerEl.getAttribute('markerHeight') || '0') : 0,
      markerUnits: markerEl?.getAttribute('markerUnits') ?? 'strokeWidth',
    };
  });
}

async function switchTheme(page: Page, theme: 'Escuro' | 'Claro') {
  await page.getByRole('button', { name: 'Configurações', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Configurações' });
  await expect(dialog).toBeVisible();

  const option = dialog
    .getByRole('radio', { name: theme, exact: true })
    .or(dialog.getByRole('button', { name: theme, exact: true }))
    .first();
  await expect(option).toBeVisible();
  await dialog.getByText(theme, { exact: true }).click();
  await expectOptionSelected(option);

  await dialog.getByRole('button', { name: 'Fechar', exact: true }).click();
  await expect(dialog).toHaveCount(0);
}

function parseCssColor(cssColor: string): Rgba {
  const normalized = cssColor.trim().toLowerCase();
  const rgbaMatch = normalized.match(
    /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/,
  );
  if (rgbaMatch) {
    return {
      r: Number.parseFloat(rgbaMatch[1]),
      g: Number.parseFloat(rgbaMatch[2]),
      b: Number.parseFloat(rgbaMatch[3]),
      a: rgbaMatch[4] !== undefined ? Number.parseFloat(rgbaMatch[4]) : 1,
    };
  }
  const modernMatch = normalized.match(
    /^rgba?\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+)(%?))?\s*\)$/,
  );
  if (modernMatch) {
    const rawAlpha = modernMatch[4] !== undefined ? Number.parseFloat(modernMatch[4]) : 1;
    return {
      r: Number.parseFloat(modernMatch[1]),
      g: Number.parseFloat(modernMatch[2]),
      b: Number.parseFloat(modernMatch[3]),
      a: modernMatch[5] === '%' ? rawAlpha / 100 : rawAlpha,
    };
  }
  throw new Error(`Cor CSS não suportada: ${cssColor}`);
}

function relativeLuminance(color: Rgb): number {
  const toLinear = (channel: number) => {
    const srgb = channel / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * toLinear(color.r) + 0.7152 * toLinear(color.g) + 0.0722 * toLinear(color.b);
}

function wcagContrastRatio(fg: Rgb, bg: Rgb): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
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

async function dragReconnectToNodeHandle(
  page: Page,
  edgeId: string,
  end: 'source' | 'target',
  targetNodeId: string,
  targetSide: 'top' | 'right' | 'bottom' | 'left',
) {
  const handle = reconnectHandle(page, edgeId, end);
  await expect(handle).toBeVisible();
  const start = await centerOf(handle);
  const destination = await centerOf(nodeHandle(page, targetNodeId, targetSide));

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move((start.x + destination.x) / 2, (start.y + destination.y) / 2, { steps: 4 });
  await page.mouse.move(destination.x, destination.y, { steps: 6 });
  await page.mouse.up();
}

test.describe('C5 · M19 — Setas nas duas pontas, reconexão, desfazer e backup', () => {
  test('alterna as quatro direções sem inverter pontas ou duplicar relação, preserva após reconectar, desfazer, recarregar e importar', async ({
    page,
    browser,
  }) => {
    test.setTimeout(90_000);
    const errors = trackRuntimeErrors(page);

    const projectName = 'Projeto C5 M19';
    const edgeLabel = 'troca sinais';
    const edgeDescription = 'Ligação bidirecional validada em M19.';

    await startProject(page, projectName, 'Setas');
    const source = await createNote(page, 'Cais Velho', { x: 180, y: 240 });
    const target = await createNote(page, 'Farol do Norte', { x: 600, y: 240 });
    const third = await createNote(page, 'Posto da Barra', { x: 600, y: 460 });

    const edgeId = await connectNodes(page, source.locator, target.locator);
    let panel = propertiesPanel(page);
    await expect(panel).toBeVisible();
    await expectEndpoints(panel, 'Cais Velho', 'Farol do Norte');

    await panel.getByLabel('Rótulo', { exact: true }).fill(edgeLabel);
    const descInput = panel.getByLabel('Descrição');
    await descInput.fill(edgeDescription);
    await descInput.blur();

    // Alterna as quatro direções sem trocar origem/destino, duplicar relação ou perder metadados.
    for (const dirCase of DIRECTION_OPTIONS) {
      const radio = directionOption(panel, dirCase.value);
      await expect(radio).toBeVisible();
      await radio.click();
      await expectOptionSelected(radio);
      await expect(allCanvasEdges(page)).toHaveCount(1);
      await expectEndpoints(panel, 'Cais Velho', 'Farol do Norte');
      await expectDirectionMarkers(page, dirCase.value);
      await expect(panel.getByLabel('Rótulo', { exact: true })).toHaveValue(edgeLabel);
      await expect(panel.getByLabel('Descrição')).toHaveValue(edgeDescription);
    }

    // Seleciona "both" e valida reconexão da ponta de destino + desfazer.
    const bothOption = directionOption(panel, 'both');
    await bothOption.click();
    await expectOptionSelected(bothOption);
    await expectDirectionMarkers(page, 'both');

    await dragReconnectToNodeHandle(page, edgeId, 'target', third.id, 'left');
    await expect(allCanvasEdges(page)).toHaveCount(1);
    await expectEndpoints(panel, 'Cais Velho', 'Posto da Barra');
    await expectDirectionMarkers(page, 'both');
    await expect(panel.getByLabel('Rótulo', { exact: true })).toHaveValue(edgeLabel);
    await expect(panel.getByLabel('Descrição')).toHaveValue(edgeDescription);

    // Desfazer reverte reconexão preservando direção dupla e metadados.
    await page.getByRole('button', { name: 'Desfazer' }).click();
    await expect(allCanvasEdges(page)).toHaveCount(1);
    await expectEndpoints(panel, 'Cais Velho', 'Farol do Norte');
    await expectDirectionMarkers(page, 'both');

    // Persiste ao recarregar.
    await waitForSaved(page);
    await page.reload();
    await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: 15_000 });
    await expectDirectionMarkers(page, 'both');
    panel = await selectEdgeByLabel(page, edgeLabel);
    await expectOptionSelected(directionOption(panel, 'both'));
    await expectEndpoints(panel, 'Cais Velho', 'Farol do Norte');

    // Exporta e importa em contexto limpo.
    await breadcrumbNav(page).getByRole('button', { name: projectName }).click();
    await expect(page).toHaveURL(/\/$/);
    const exportBtn = page.getByRole('button', { name: `Exportar projeto ${projectName}` });
    const [download] = await Promise.all([page.waitForEvent('download'), exportBtn.click()]);
    const exportedJson = await readFile((await download.path())!, 'utf-8');
    const parsed = JSON.parse(exportedJson) as ExportedBackup;
    const exportedEdge = parsed.canvases[0]?.edges.find((e) => e.label === edgeLabel);
    expect(exportedEdge?.direction).toBe('both');
    expect(exportedEdge?.description).toBe(edgeDescription);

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
      await expectDirectionMarkers(isolatedPage, 'both');

      const restoredPanel = await selectEdgeByLabel(isolatedPage, edgeLabel);
      await expectOptionSelected(directionOption(restoredPanel, 'both'));
      await expectEndpoints(restoredPanel, 'Cais Velho', 'Farol do Norte');
      await expect(restoredPanel.getByLabel('Descrição')).toHaveValue(edgeDescription);
      expect(isolatedErrors).toEqual([]);
    } finally {
      await isolatedContext.close();
    }

    expect(errors).toEqual([]);
  });
});

test.describe('C5 · M20 — Espessura com prévia selecionada, área clicável, setas proporcionais e quatro trajetos', () => {
  test('atualiza espessura em prévia selecionada, preserva clique fino, escala setas grossas nos quatro trajetos e restaura padrão', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const errors = trackRuntimeErrors(page);

    await startProject(page, 'Projeto C5 M20', 'Espessura');
    const source = await createNote(page, 'Torre Sul', { x: 180, y: 240 });
    const target = await createNote(page, 'Torre Norte', { x: 620, y: 340 });

    await connectNodes(page, source.locator, target.locator);
    let panel = propertiesPanel(page);
    await expect(panel).toBeVisible();
    await panel.getByLabel('Rótulo', { exact: true }).fill('feixe');
    await directionOption(panel, 'both').click();

    // Linha fina (0.5): prévia imediata selecionada + área clicável preservada.
    await setStrokeWidth(panel, 0.5);
    await expect.poll(async () => (await readEdgeSvgMetrics(page)).strokeWidth).toBeLessThanOrEqual(1.2);
    const thinMetrics = await readEdgeSvgMetrics(page);
    expect(thinMetrics.interactionWidth).toBeGreaterThanOrEqual(16);

    // Desseleciona e clica diretamente na área de interação da linha fina para re-selecionar.
    await deselectCanvas(page);
    await expect(propertiesPanel(page)).toHaveCount(0);
    await edgeInteractionLocator(page).click({ force: true });
    await expect(propertiesPanel(page)).toBeVisible();
    panel = propertiesPanel(page);

    // Linha grossa (6): prévia imediata + setas proporcionais nos quatro trajetos.
    await setStrokeWidth(panel, 6);
    await expect.poll(async () => (await readEdgeSvgMetrics(page)).strokeWidth).toBeGreaterThanOrEqual(5.5);

    const seenPaths = new Set<string>();
    for (const pathOpt of PATH_OPTIONS) {
      await panel.getByRole('radio', { name: pathOpt.label }).click();
      await expect(panel.getByRole('radio', { name: pathOpt.label })).toHaveAttribute(
        'aria-checked',
        'true',
      );
      await expectDirectionMarkers(page, 'both');
      const metrics = await readEdgeSvgMetrics(page);
      expect(metrics.d.length).toBeGreaterThan(4);
      expect(metrics.strokeWidth).toBeGreaterThanOrEqual(5.5);
      expect(metrics.markerWidth).toBeGreaterThan(0);
      expect(metrics.markerHeight).toBeGreaterThan(0);
      seenPaths.add(metrics.d);
    }
    expect(seenPaths.size).toBeGreaterThanOrEqual(3);

    // Restaura padrão (1.5) e valida desfazer + recarga.
    const resetBtn = strokeWidthResetButton(panel);
    if ((await resetBtn.count()) > 0 && (await resetBtn.isVisible())) {
      await resetBtn.click();
    } else {
      await setStrokeWidth(panel, 1.5);
    }

    await expect
      .poll(async () => (await readEdgeSvgMetrics(page)).strokeWidth)
      .toBeLessThanOrEqual(2.5);

    // Desfazer retorna para a espessura grossa anterior; Refazer volta ao padrão.
    await page.getByRole('button', { name: 'Desfazer' }).click();
    await expect
      .poll(async () => (await readEdgeSvgMetrics(page)).strokeWidth)
      .toBeGreaterThanOrEqual(5.5);

    await waitForSaved(page);
    await page.reload();
    await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: 15_000 });
    await expect
      .poll(async () => (await readEdgeSvgMetrics(page)).strokeWidth)
      .toBeGreaterThanOrEqual(5.5);

    expect(errors).toEqual([]);
  });
});

test.describe('C5 · M21 — Padrão do traço, prévia de ligação, temas claro/escuro, zoom reduzido e backup', () => {
  test('alterna contínuo, tracejado e pontilhado, preserva prévia de ligação, contraste nos temas, zoom reduzido e backup', async ({
    page,
    browser,
  }) => {
    test.setTimeout(90_000);
    const errors = trackRuntimeErrors(page);

    const projectName = 'Projeto C5 M21';
    const edgeLabel = 'rota costeira';

    await startProject(page, projectName, 'Padrões');
    const source = await createNote(page, 'Baía Oeste', { x: 180, y: 240 });
    const target = await createNote(page, 'Baía Leste', { x: 600, y: 240 });
    const extra = await createNote(page, 'Ilhota', { x: 400, y: 440 });

    await connectNodes(page, source.locator, target.locator);
    const panel = propertiesPanel(page);
    await expect(panel).toBeVisible();
    await panel.getByLabel('Rótulo', { exact: true }).fill(edgeLabel);

    // Contínuo -> sem dasharray ativo.
    const solidOpt = patternOption(panel, 'solid');
    await solidOpt.click();
    await expectOptionSelected(solidOpt);
    const solidMetrics = await readEdgeSvgMetrics(page);
    expect(solidMetrics.dasharray === 'none' || solidMetrics.dasharray === '').toBe(true);

    // Tracejado -> dasharray presente.
    const dashedOpt = patternOption(panel, 'dashed');
    await dashedOpt.click();
    await expectOptionSelected(dashedOpt);
    await expect
      .poll(async () => (await readEdgeSvgMetrics(page)).dasharray)
      .not.toMatch(/^(none|)$/);
    const dashedDash = (await readEdgeSvgMetrics(page)).dasharray;

    // Pontilhado -> dasharray distinto do tracejado.
    const dottedOpt = patternOption(panel, 'dotted');
    await dottedOpt.click();
    await expectOptionSelected(dottedOpt);
    await expect
      .poll(async () => (await readEdgeSvgMetrics(page)).dasharray)
      .not.toBe(dashedDash);
    const dottedDash = (await readEdgeSvgMetrics(page)).dasharray;
    expect(dottedDash).not.toMatch(/^(none|)$/);

    // Prévia de ligação em curso continua distinguível e cancelável com Esc.
    await deselectCanvas(page);
    await canvasToolbar(page).getByRole('button', { name: 'Conectar', exact: true }).click();
    await source.locator.click();
    const extraCenter = await centerOf(extra.locator);
    await page.mouse.move(extraCenter.x, extraCenter.y, { steps: 5 });

    const connectPreview = page
      .locator('.nexora-connect-preview, [data-testid*="connect-preview"], .react-flow__connection-path')
      .first();
    await expect(connectPreview).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(allCanvasEdges(page)).toHaveCount(1);

    // Contraste e padrão preservados nos temas Escuro e Claro.
    for (const theme of ['Escuro', 'Claro'] as const) {
      await switchTheme(page, theme);
      await deselectCanvas(page);

      const contrastCheck = await page.evaluate(() => {
        const edge = document.querySelector('path.react-flow__edge-path');
        const root = document.querySelector('[data-testid="editor-root"]') ?? document.body;
        if (!edge) return null;
        const edgeStyle = getComputedStyle(edge);
        const rootStyle = getComputedStyle(root);
        return {
          stroke: edgeStyle.stroke,
          bg: rootStyle.backgroundColor,
          dasharray: edge.getAttribute('stroke-dasharray') ?? edgeStyle.strokeDasharray ?? '',
        };
      });
      expect(contrastCheck).not.toBeNull();
      expect(contrastCheck!.dasharray).not.toMatch(/^(none|)$/);
      const ratio = wcagContrastRatio(
        parseCssColor(contrastCheck!.stroke),
        parseCssColor(contrastCheck!.bg),
      );
      expect(ratio).toBeGreaterThanOrEqual(2.5);
    }

    // Volta ao tema Escuro e testa zoom reduzido.
    await switchTheme(page, 'Escuro');
    const zoomOutBtn = page.getByRole('button', { name: 'Diminuir zoom' });
    for (let i = 0; i < 4; i += 1) {
      await zoomOutBtn.click();
    }
    const zoomText = await page.getByTestId('zoom-indicator').textContent();
    expect(Number.parseInt(zoomText ?? '100', 10)).toBeLessThan(80);
    const zoomedBox = await boxOf(edgePathLocator(page));
    expect(zoomedBox.width).toBeGreaterThan(20);
    expect((await readEdgeSvgMetrics(page)).dasharray).not.toMatch(/^(none|)$/);

    // Exporta e valida preservação de strokePattern no JSON e na importação limpa.
    await waitForSaved(page);
    await breadcrumbNav(page).getByRole('button', { name: projectName }).click();
    await expect(page).toHaveURL(/\/$/);
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: `Exportar projeto ${projectName}` }).click(),
    ]);
    const exportedJson = await readFile((await download.path())!, 'utf-8');
    const parsed = JSON.parse(exportedJson) as ExportedBackup;
    const exportedEdge = parsed.canvases[0]?.edges.find((e) => e.label === edgeLabel);
    expect(exportedEdge?.strokePattern).toBe('dotted');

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
      expect((await readEdgeSvgMetrics(isolatedPage)).dasharray).not.toMatch(/^(none|)$/);
      const restoredPanel = await selectEdgeByLabel(isolatedPage, edgeLabel);
      await expectOptionSelected(patternOption(restoredPanel, 'dotted'));
      expect(isolatedErrors).toEqual([]);
    } finally {
      await isolatedContext.close();
    }

    expect(errors).toEqual([]);
  });
});

test.describe('C5 · M22 — Rótulo reposicionável: arraste, Esc, Desfazer, movimento de ponta, sobreposição e retorno ao centro', () => {
  test('arrasta rótulo ao longo do caminho e com afastamento, cancela com Esc, desfaz, acompanha pontas, acessa sobre cartão e retorna ao centro', async ({
    page,
    browser,
  }) => {
    test.setTimeout(90_000);
    const errors = trackRuntimeErrors(page);

    const projectName = 'Projeto C5 M22';
    const edgeLabel = 'correnteza';

    await startProject(page, projectName, 'Rótulo');
    const source = await createNote(page, 'Ancoradouro', { x: 160, y: 260 });
    const target = await createNote(page, 'Enseada', { x: 640, y: 260 });
    const obstacle = await createNote(page, 'Recife Central', { x: 400, y: 220 });

    const edgeId = await connectNodes(page, source.locator, target.locator);
    let panel = propertiesPanel(page);
    await expect(panel).toBeVisible();
    await panel.getByLabel('Rótulo', { exact: true }).fill(edgeLabel);
    await panel.getByRole('radio', { name: 'Reta' }).click();

    const label = edgeLabelLocator(page, edgeLabel);
    await expect(label).toBeVisible();
    const initialCenter = await centerOf(label);

    // 1. Esc durante o arraste cancela sem mover o rótulo.
    await page.mouse.move(initialCenter.x, initialCenter.y);
    await page.mouse.down();
    await page.mouse.move(initialCenter.x + 90, initialCenter.y - 50, { steps: 6 });
    await page.keyboard.press('Escape');
    await page.mouse.up();

    await expect.poll(async () => {
      const c = await centerOf(label);
      return Math.hypot(c.x - initialCenter.x, c.y - initialCenter.y);
    }).toBeLessThanOrEqual(8);

    // 2. Arrasta o rótulo ao longo do caminho e com afastamento perpendicular.
    await page.mouse.move(initialCenter.x, initialCenter.y);
    await page.mouse.down();
    await page.mouse.move(initialCenter.x + 85, initialCenter.y - 55, { steps: 8 });
    await page.mouse.up();

    const movedCenter = await centerOf(label);
    expect(Math.abs(movedCenter.x - initialCenter.x)).toBeGreaterThan(30);
    expect(Math.abs(movedCenter.y - initialCenter.y)).toBeGreaterThan(20);

    // 3. Desfazer reverte o gesto para o centro anterior; Refazer restaura o deslocamento.
    await page.getByRole('button', { name: 'Desfazer' }).click();
    await expect
      .poll(async () => {
        const c = await centerOf(label);
        return Math.hypot(c.x - initialCenter.x, c.y - initialCenter.y);
      })
      .toBeLessThanOrEqual(10);

    await page.getByRole('button', { name: 'Refazer' }).click();
    await expect
      .poll(async () => {
        const c = await centerOf(label);
        return Math.hypot(c.x - movedCenter.x, c.y - movedCenter.y);
      })
      .toBeLessThanOrEqual(10);

    // 4. Rótulo e alças continuam acessíveis mesmo sobre um cartão (Recife Central).
    await deselectCanvas(page);
    const obstacleBox = await boxOf(obstacle.locator);
    await expect(obstacleBox.width).toBeGreaterThan(0);
    await label.click();
    await expect(label).toHaveAttribute('data-selected', 'true');
    await expect(reconnectHandle(page, edgeId, 'source')).toBeVisible();
    await expect(reconnectHandle(page, edgeId, 'target')).toBeVisible();

    // 5. Mover uma extremidade mantém a posição relativa (o rótulo acompanha o novo segmento).
    const beforeMoveLabel = await centerOf(label);
    const targetBox = await boxOf(target.locator);
    await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + 18);
    await page.mouse.down();
    await page.mouse.move(targetBox.x + targetBox.width / 2 + 80, targetBox.y + 138, { steps: 8 });
    await page.mouse.up();

    await expect
      .poll(async () => {
        const c = await centerOf(label);
        return Math.hypot(c.x - beforeMoveLabel.x, c.y - beforeMoveLabel.y);
      })
      .toBeGreaterThan(20);

    // 6. Exporta backup com labelPosition válido e restaura em contexto limpo.
    await waitForSaved(page);
    await breadcrumbNav(page).getByRole('button', { name: projectName }).click();
    await expect(page).toHaveURL(/\/$/);
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: `Exportar projeto ${projectName}` }).click(),
    ]);
    const exportedJson = await readFile((await download.path())!, 'utf-8');
    const parsed = JSON.parse(exportedJson) as ExportedBackup;
    const exportedEdge = parsed.canvases[0]?.edges.find((e) => e.label === edgeLabel);
    expect(exportedEdge?.labelPosition).toBeDefined();
    expect(exportedEdge!.labelPosition!.t).toBeGreaterThanOrEqual(0);
    expect(exportedEdge!.labelPosition!.t).toBeLessThanOrEqual(1);
    expect(Number.isFinite(exportedEdge!.labelPosition!.offset)).toBe(true);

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

      const restoredPanel = await selectEdgeByLabel(isolatedPage, edgeLabel);
      const restoredLabel = edgeLabelLocator(isolatedPage, edgeLabel);
      const beforeReset = await centerOf(restoredLabel);

      // 7. Retorno ao centro no inspetor (ou duplo clique no rótulo como fallback).
      const centerBtn = labelCenterResetButton(restoredPanel).or(isolatedPage.getByRole('button', {name:'Centralizar rótulo'})).first();
      if ((await centerBtn.count()) > 0 && (await centerBtn.isVisible())) {
        await centerBtn.click();
      } else {
        await restoredLabel.dblclick();
      }

      await expect
        .poll(async () => {
          const afterReset = await centerOf(restoredLabel);
          return Math.hypot(afterReset.x - beforeReset.x, afterReset.y - beforeReset.y);
        })
        .toBeGreaterThan(15);

      expect(isolatedErrors).toEqual([]);
    } finally {
      await isolatedContext.close();
    }

    expect(errors).toEqual([]);
  });
});

test('C6 M24 · evita cartões em ambos os ortogonais e acompanha arraste e zoom', async ({page}) => {
  const errors = trackRuntimeErrors(page);
  await startProject(page, 'Desvio local C6');
  const a = await createNote(page, 'Cais', {x:95,y:330});
  const b = await createNote(page, 'Farol', {x:935,y:330});
  const block = await createNote(page, 'Recife', {x:510,y:330});
  await connectNodes(page, a.locator, b.locator);
  const path = edgePathLocator(page);
  const crosses = async () => {
    const box = await boxOf(block.locator);
    return path.evaluate((el, rect) => {
      const line = el as SVGPathElement;
      const matrix = line.getScreenCTM()!;
      for (let i=0; i<line.getTotalLength(); i+=2) {
        const p = line.getPointAtLength(i).matrixTransform(matrix);
        if (p.x > rect.x+2 && p.x < rect.x+rect.width-2 && p.y > rect.y+2 && p.y < rect.y+rect.height-2) return true;
      }
      return false;
    },box);
  };
  const panel = propertiesPanel(page);
  await panel.getByRole('radio',{name:'Reta'}).click();
  await expect.poll(crosses).toBe(true);
  for(const name of ['Ortogonal reto','Ortogonal arredondado']) {
    await panel.getByRole('radio',{name}).click();
    await expect.poll(crosses).toBe(false);
  }
  await deselectCanvas(page);
  const old = await path.getAttribute('d');
  const p = await centerOf(block.locator);
  const start = performance.now();
  await page.mouse.move(p.x,p.y);
  await page.mouse.down();
  await page.mouse.move(p.x,p.y+150,{steps:10});
  await page.mouse.up();
  await expect.poll(() => path.getAttribute('d')).not.toBe(old);
  console.log('C6 arraste com obstáculo (ms)', Math.round(performance.now()-start));
  await page.getByRole('button',{name:'Diminuir zoom'}).click();
  await expect.poll(crosses).toBe(false);
  expect(errors).toEqual([]);
});

test('C6 M23 · dobra adicional editável, persistência, cantos, remoção e restauração', async ({page}) => {
  await startProject(page, 'Trajeto manual C6');
  const a = await createNote(page,'Cais',{x:90,y:170});
  const b = await createNote(page,'Farol',{x:805,y:470});
  const id = await connectNodes(page,a.locator,b.locator);
  const panel = propertiesPanel(page);
  await panel.getByLabel('Rótulo', { exact: true }).fill('dobras C6');
  await panel.getByRole('radio',{name:'Ortogonal reto'}).click();
  const line = edgePathLocator(page);
  const auto = await line.getAttribute('d');
  const plus = page.locator('[data-testid^="route-add-bend-"]').first();
  await plus.click();
  await expect(line).not.toHaveAttribute('d',auto!);
  const grips = page.locator('[data-bend-index]');
  await expect.poll(() => grips.count()).toBeGreaterThan(1);
  const before = await line.getAttribute('d');
  const second = grips.nth(1);
  await second.press((await second.getAttribute('data-axis'))==='x'?'ArrowRight':'ArrowDown');
  await expect(line).not.toHaveAttribute('d',before!);
  await panel.getByRole('radio',{name:'Ortogonal arredondado'}).click();
  await expect(line).toHaveAttribute('d',/Q/);
  await waitForSaved(page);
  await page.reload();
  await selectEdgeByLabel(page,'dobras C6');
  await expect.poll(() => grips.count()).toBeGreaterThan(1);
  const oldCount=await grips.count();
  await page.locator('[data-testid^="route-remove-bend-"]').last().press('Enter');
  await expect.poll(() => grips.count()).toBeLessThan(oldCount);
  await panel.getByRole('button',{name:'Restaurar trajeto automático'}).click();
  await expect(grips).toHaveCount(0);
  await panel.getByRole('radio',{name:'Ortogonal reto'}).click();
  await expect(line).toHaveAttribute('d',auto!);
  await expect(page.getByTestId('route-handle-'+id)).toBeVisible();
});

test('C6 M25 · controles relativos, cancelar, desfazer, trocar e reabrir Bézier', async ({page}) => {
  await startProject(page, 'Curva C6');
  const a = await createNote(page,'Ilha',{x:95,y:330});
  const b = await createNote(page,'Vigia',{x:915,y:330});
  const id = await connectNodes(page,a.locator,b.locator);
  const panel = propertiesPanel(page);
  await panel.getByLabel('Rótulo', { exact: true }).fill('maré');
  await directionOption(panel,'both').click();
  await panel.getByRole('radio',{name:'Bézier'}).click();
  const src = page.getByTestId('bezier-handle-'+id+'-source');
  const dst = page.getByTestId('bezier-handle-'+id+'-target');
  const knob = src.locator('.nexora-bezier-knob');
  const line = edgePathLocator(page);
  await expect(src).toBeVisible();
  const auto = await line.getAttribute('d');
  const start = await centerOf(knob);
  for (const cancel of [true,false]) {
    await page.mouse.move(start.x,start.y);
    await page.mouse.down();
    await page.mouse.move(start.x-35,start.y-93,{steps:6});
    await expect(line).not.toHaveAttribute('d',auto!);
    if (cancel) await page.keyboard.press('Escape');
    await page.mouse.up();
    if (cancel) await expect(line).toHaveAttribute('d',auto!);
  }
  const changed = await line.getAttribute('d');
  await page.getByRole('button',{name:'Desfazer'}).click();
  await expect(line).toHaveAttribute('d',auto!);
  await page.getByRole('button',{name:'Refazer'}).click();
  await expect(line).toHaveAttribute('d',changed!);
  await dst.press('Shift+ArrowDown');
  await expect(line).not.toHaveAttribute('d',changed!);
  const custom = await line.getAttribute('d');
  await panel.getByRole('radio',{name:'Reta'}).click();
  await panel.getByRole('radio',{name:'Bézier'}).click();
  await expect(line).toHaveAttribute('d',custom!);
  const tangent = async () => {
    const numbers = (await line.getAttribute('d'))!.match(/-?\d+(?:\.\d+)?/g)!.map(Number);
    return { x: numbers[2]-numbers[0], y: numbers[3]-numbers[1], sourceY:numbers[1] };
  };
  const anchor = await tangent();
  const pos = await centerOf(a.locator);
  await page.mouse.move(pos.x,pos.y);
  await page.mouse.down();
  await page.mouse.move(pos.x+35,pos.y+90,{steps:8});
  await page.mouse.up();
  await selectEdgeByLabel(page,'maré');
  await expect.poll(async () => (await tangent()).sourceY-anchor.sourceY).toBeGreaterThan(45);
  const moved = await tangent();
  expect(moved.x).toBeCloseTo(anchor.x,2);
  expect(moved.y).toBeCloseTo(anchor.y,2);
  const saved = await line.getAttribute('d');
  await waitForSaved(page);
  await page.reload();
  await selectEdgeByLabel(page,'maré');
  await expect(line).toHaveAttribute('d',saved!);
  await expectDirectionMarkers(page,'both');
  await expect(allCanvasEdges(page)).toHaveCount(1);
  await panel.getByRole('button',{name:'Restaurar trajeto automático'}).click();
  await expect(line).not.toHaveAttribute('d',saved!);
});

test('C6 M24 · inserir, redimensionar, agrupar e remover obstáculos', async ({page})=>{
  await startProject(page,'Mudança de obstáculos');
  const a=await createNote(page,'Porto',{x:65,y:360});
  const b=await createNote(page,'Praia',{x:930,y:360});
  await connectNodes(page,a.locator,b.locator);
  // NX-26 alterou o padrão de novas conexões para Bézier; desvio de obstáculos atua em trajetos ortogonais.
  await propertiesPanel(page).getByRole('radio',{name:'Ortogonal arredondado'}).click();
  await deselectCanvas(page);
  const path=edgePathLocator(page);
  const straight=await path.getAttribute('d');
  const c=await createNote(page,'Rocha',{x:475,y:360});
  await expect(path).not.toHaveAttribute('d',straight!);
  await c.locator.click();
  await page.keyboard.press('Delete');
  await page.getByRole('button',{name:'Excluir cartão',exact:true}).last().click();
  await expect(c.locator).toHaveCount(0);
  await expect(path).toHaveAttribute('d',straight!);
  await canvasToolbar(page).getByRole('button',{name:'Forma',exact:true}).click();
  await page.getByText('Retângulo',{exact:true}).first().click();
  await page.getByTestId('shape-tool-overlay').click({position:{x:600,y:275}});
  const d={locator:page.locator('.nexora-shape-card[data-shape-kind="rectangle"]')};
  await d.locator.click();
  const handle=await centerOf(d.locator.getByTestId('resize-s'));
  await page.mouse.move(handle.x,handle.y);
  await page.mouse.down();
  await page.mouse.move(handle.x,handle.y+160,{steps:8});
  await page.mouse.up();
  await expect(path).not.toHaveAttribute('d',straight!);
  const other=await createNote(page,'Convés',{x:470,y:120});
  await other.locator.click();
  await d.locator.click({modifiers:['Shift'],position:{x:35,y:22}});
  await page.getByRole('button',{name:'Agrupar',exact:true}).click();
  await page.getByLabel(/Nome do grupo/i).fill('Frota');
  await page.getByRole('button',{name:/Criar grupo/i}).click();
  const title=await centerOf(page.locator('.nexora-group-title',{hasText:'Frota'}));
  await page.mouse.move(title.x,title.y);
  await page.mouse.down();
  await page.mouse.move(title.x,title.y+340,{steps:12});
  await page.mouse.up();
  await expect(path).toHaveAttribute('d',straight!);
});

test('C6 mede o mesmo arraste com rota automática e manual',async ({page})=>{
  await startProject(page,'Medição C6');
  const a=await createNote(page,'Porto de partida',{x:100,y:260});
  const b=await createNote(page,'Porto de chegada',{x:895,y:420});
  const obstacle=await createNote(page,'Obstáculo intermediário',{x:490,y:290});
  const id=await connectNodes(page,a.locator,b.locator);
  const panel=propertiesPanel(page);
  await panel.getByLabel('Rótulo', { exact: true }).fill('Rota C6');
  await panel.getByRole('radio',{name:'Ortogonal reto'}).click();
  const path=edgePathLocator(page);
  const samples: Record<string,number[]>={};
  for(const mode of ['auto','manual']) {
    if(mode==='manual') {
      await selectEdgeByLabel(page,'Rota C6');
      const grip=page.getByTestId('route-handle-'+id);
      await grip.press((await grip.getAttribute('data-axis'))==='x'?'ArrowRight':'ArrowDown');
      await expect(panel.getByRole('button',{name:'Restaurar trajeto automático'})).toBeVisible();
    }
    await deselectCanvas(page);
    const before=await path.getAttribute('d');
    samples[mode]=[];
    for(let i=0;i<6;i++){
      const box=await boxOf(obstacle.locator);
      const p={x:box.x+box.width-35,y:box.y+21};
      await page.mouse.move(p.x,p.y);
      const start=performance.now();
      await page.mouse.down();
      await page.mouse.move(p.x,p.y+(i%2?-190:190),{steps:10});
      await page.mouse.up();
      await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
      samples[mode].push(Math.round(performance.now()-start));
      expect(Math.abs((await boxOf(obstacle.locator)).y-box.y)).toBeGreaterThan(140);
      if(i===0) {
        if(mode==='manual') await expect(path).toHaveAttribute('d',before!);
        else await expect(path).not.toHaveAttribute('d',before!);
      }
    }
  }
  console.log('Tempos C6',JSON.stringify(samples));
});
