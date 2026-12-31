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

type ShapeKind = 'rectangle' | 'circle' | 'triangle';

const SHAPE_OPTION_REGEX: Record<ShapeKind, RegExp> = {
  rectangle: /^Retângulo$/i,
  circle: /Círculo\/elipse|Círculo|Elipse/i,
  triangle: /^Triângulo$/i,
};

function trackRuntimeErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (
      msg.type() === 'error' &&
      !/^https?:\/\/[^/]+\.kaspersky-labs\.com\//.test(msg.location().url)
    ) {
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

function navPanel(page: Page): Locator {
  return page.getByRole('complementary', { name: /Navegação do projeto/i });
}

function groupControls(page: Page): Locator {
  return page.locator('.nexora-group-controls');
}

function shapeCards(page: Page, kind?: ShapeKind): Locator {
  return kind
    ? page.locator(`.nexora-shape-card[data-shape-kind="${kind}"]`)
    : page.locator('.nexora-shape-card');
}

function flowNodeForCard(page: Page, nodeId: string): Locator {
  return page.locator(`.react-flow__node[data-id="${nodeId}"]`);
}

function allCanvasEdges(page: Page): Locator {
  return page.locator('.react-flow__edge');
}

function shapeOptionLocator(page: Page, kind: ShapeKind): Locator {
  return page
    .getByTestId(`shape-picker-${kind}`)
    .or(page.getByRole('menuitem', { name: SHAPE_OPTION_REGEX[kind] }))
    .or(page.getByRole('menuitemradio', { name: SHAPE_OPTION_REGEX[kind] }))
    .or(page.getByRole('radio', { name: SHAPE_OPTION_REGEX[kind] }))
    .or(page.getByRole('button', { name: SHAPE_OPTION_REGEX[kind] }))
    .first();
}

async function expectAllShapeOptionsVisible(page: Page) {
  await expect(shapeOptionLocator(page, 'rectangle')).toBeVisible();
  await expect(shapeOptionLocator(page, 'circle')).toBeVisible();
  await expect(shapeOptionLocator(page, 'triangle')).toBeVisible();
}

async function waitForSaved(page: Page) {
  await expect(
    page.getByRole('status').filter({ hasText: 'Salvo localmente' }),
  ).toBeVisible({ timeout: 10_000 });
}

async function startPersonalProject(
  page: Page,
  projectName: string,
  canvasName = 'Início',
) {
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

async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox();
  if (!box) {
    throw new Error('O elemento não está visível ou não possui caixa delimitadora.');
  }
  return box;
}

async function nodeIdOf(card: Locator): Promise<string> {
  const testId = await card.getAttribute('data-testid');
  if (!testId || !testId.startsWith('node-')) {
    throw new Error(`Atributo data-testid inesperado no cartão: "${testId}"`);
  }
  return testId.slice('node-'.length);
}

async function selectCard(card: Locator) {
  await expect(card).toBeVisible();
  const box = await boxOf(card);
  await card.click({ position: { x: box.width / 2, y: box.height * 0.65 } });
  await expect(card).toHaveAttribute('data-selected', 'true');
}

async function openPropertiesForCard(page: Page, card: Locator): Promise<Locator> {
  await selectCard(card);
  const panel = propertiesPanel(page);
  if ((await panel.count()) === 0) {
    await card.getByTestId('contextual-bar').getByRole('button', { name: 'Propriedades' }).click();
  }
  await expect(panel).toBeVisible();
  return panel;
}

async function deselectCanvas(page: Page, point: Point = { x: 40, y: 110 }) {
  await page.locator('.react-flow__pane').click({ position: point });
}

async function activateShapeToolWithKind(page: Page, kind: ShapeKind): Promise<Locator> {
  await canvasToolbar(page).getByRole('button', { name: 'Forma', exact: true }).click();
  await expectAllShapeOptionsVisible(page);
  await shapeOptionLocator(page, kind).click();

  const overlay = page.getByTestId('shape-tool-overlay');
  await expect(overlay).toBeVisible();
  await expect(overlay).toHaveAttribute('data-shape-kind', kind);
  return overlay;
}

async function createShapeByClick(
  page: Page,
  kind: ShapeKind,
  point: Point,
): Promise<Locator> {
  const beforeCount = await shapeCards(page, kind).count();
  const overlay = await activateShapeToolWithKind(page, kind);
  await overlay.click({ position: point });
  await expect(overlay).toHaveCount(0);
  await expect(shapeCards(page, kind)).toHaveCount(beforeCount + 1);
  const created = shapeCards(page, kind).last();
  await expect(created).toBeVisible();
  return page.getByTestId((await created.getAttribute('data-testid'))!);
}

async function createShapeByDrag(
  page: Page,
  kind: ShapeKind,
  start: Point,
  end: Point,
): Promise<Locator> {
  const beforeCount = await shapeCards(page, kind).count();
  const overlay = await activateShapeToolWithKind(page, kind);
  const overlayBox = await boxOf(overlay);

  await page.mouse.move(overlayBox.x + start.x, overlayBox.y + start.y);
  await page.mouse.down();
  await page.mouse.move(overlayBox.x + end.x, overlayBox.y + end.y, { steps: 8 });
  await page.mouse.up();

  await expect(overlay).toHaveCount(0);
  await expect(shapeCards(page, kind)).toHaveCount(beforeCount + 1);
  const created = shapeCards(page, kind).last();
  await expect(created).toBeVisible();
  return page.getByTestId((await created.getAttribute('data-testid'))!);
}

async function dragResizeHandle(
  page: Page,
  nodeId: string,
  direction: 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw',
  delta: Point,
) {
  const handle = flowNodeForCard(page, nodeId).getByTestId(`resize-${direction}`);
  await expect(handle).toBeVisible();
  const handleBox = await boxOf(handle);
  const startX = handleBox.x + handleBox.width / 2;
  const startY = handleBox.y + handleBox.height / 2;

  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + delta.x, startY + delta.y, { steps: 8 });
  await page.mouse.up();
}

async function panCanvas(page: Page, delta: Point) {
  const toolbar = canvasToolbar(page);
  const panBtn = toolbar.getByRole('button', { name: 'Mover vista' });
  await panBtn.click();
  await expect(panBtn).toHaveAttribute('aria-pressed', 'true');

  await page.mouse.move(640, 320);
  await page.mouse.down();
  await page.mouse.move(640 + delta.x, 320 + delta.y, { steps: 6 });
  await page.mouse.up();

  await toolbar.getByRole('button', { name: 'Selecionar', exact: true }).click();
}

async function zoomInOnce(page: Page) {
  const indicator = page.locator('.nexora-zoom-value, [data-testid="zoom-indicator"]').first();
  const before = (await indicator.textContent()) ?? '';
  await page.getByRole('button', { name: /Aumentar zoom/i }).click();
  await expect(indicator).not.toHaveText(before);
}

async function connectByHandles(
  page: Page,
  sourceNodeId: string,
  sourceSide: 'top' | 'right' | 'bottom' | 'left',
  targetNodeId: string,
  targetSide: 'top' | 'right' | 'bottom' | 'left',
) {
  const beforeEdges = await allCanvasEdges(page).count();
  await canvasToolbar(page).getByRole('button', { name: 'Conectar', exact: true }).click();

  const sourceHandle = flowNodeForCard(page, sourceNodeId).locator(
    `.react-flow__handle[data-handleid="${sourceSide}"]`,
  );
  const targetHandle = flowNodeForCard(page, targetNodeId).locator(
    `.react-flow__handle[data-handleid="${targetSide}"]`,
  );

  await expect(sourceHandle).toBeVisible();
  await sourceHandle.click({ force: true });
  await expect(targetHandle).toBeVisible();
  await targetHandle.click({ force: true });

  await expect(allCanvasEdges(page)).toHaveCount(beforeEdges + 1);
}

type ShapeAnchorSample = {
  box: Box;
  handles: Record<'top' | 'right' | 'bottom' | 'left', Point>;
  edges: Array<{ start: Point; end: Point }>;
};

// Lê card, handles e pontas das arestas no mesmo quadro de layout, evitando misturar
// posições de antes e depois de um commit de arraste/snap em avaliações separadas.
async function readShapeAnchorSample(card: Locator): Promise<ShapeAnchorSample> {
  return card.evaluate((cardEl) => {
    const node = cardEl.closest('.react-flow__node') ?? cardEl;
    const flowRoot = cardEl.closest('.react-flow') ?? document;
    const cardRect = cardEl.getBoundingClientRect();
    const handles = {} as Record<'top' | 'right' | 'bottom' | 'left', { x: number; y: number }>;
    for (const side of ['top', 'right', 'bottom', 'left'] as const) {
      const handle = node.querySelector(`.react-flow__handle[data-handleid="${side}"]`);
      if (!handle) {
        throw new Error(`Conector ${side} não encontrado.`);
      }
      const handleRect = handle.getBoundingClientRect();
      handles[side] = {
        x: handleRect.x + handleRect.width / 2,
        y: handleRect.y + handleRect.height / 2,
      };
    }
    const edges = Array.from(flowRoot.querySelectorAll('.react-flow__edge')).map((edgeGroup) => {
      const path = edgeGroup.querySelector<SVGPathElement>('path.react-flow__edge-path, path[id]');
      if (!path) {
        throw new Error('Caminho SVG da aresta não encontrado.');
      }
      const totalLength = path.getTotalLength();
      const startSvg = path.getPointAtLength(0);
      const endSvg = path.getPointAtLength(totalLength);
      const ctm = path.getScreenCTM();
      if (!ctm) {
        throw new Error('Matriz de transformação de tela da aresta indisponível.');
      }
      const start = new DOMPoint(startSvg.x, startSvg.y).matrixTransform(ctm);
      const end = new DOMPoint(endSvg.x, endSvg.y).matrixTransform(ctm);
      return {
        start: { x: start.x, y: start.y },
        end: { x: end.x, y: end.y },
      };
    });
    return {
      box: { x: cardRect.x, y: cardRect.y, width: cardRect.width, height: cardRect.height },
      handles,
      edges,
    };
  });
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function triangleContourAnchor(box: Box, side: 'top' | 'right' | 'bottom' | 'left'): Point {
  switch (side) {
    case 'top':
      return { x: box.x + box.width * 0.5, y: box.y };
    case 'bottom':
      return { x: box.x + box.width * 0.5, y: box.y + box.height };
    case 'left':
      return { x: box.x + box.width * 0.25, y: box.y + box.height * 0.5 };
    case 'right':
      return { x: box.x + box.width * 0.75, y: box.y + box.height * 0.5 };
  }
}

function ellipseContourAnchor(box: Box, side: 'top' | 'right' | 'bottom' | 'left'): Point {
  switch (side) {
    case 'top':
      return { x: box.x + box.width * 0.5, y: box.y };
    case 'bottom':
      return { x: box.x + box.width * 0.5, y: box.y + box.height };
    case 'left':
      return { x: box.x, y: box.y + box.height * 0.5 };
    case 'right':
      return { x: box.x + box.width, y: box.y + box.height * 0.5 };
  }
}

test.use({ actionTimeout: 8_000 });

test.describe('C3 · M10 — Seletor único de forma (barra, clique direito e teclado /)', () => {
  test('oferece Retângulo, Círculo/elipse e Triângulo nos três caminhos, respeita ponto após pan/zoom e cancela com Esc sem criar forma', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const errors = trackRuntimeErrors(page);
    await startPersonalProject(page, 'Projeto C3 M10', 'Seletor');

    // 1. Barra de ferramentas: exibe as três opções e Esc cancela sem criar nada
    await canvasToolbar(page).getByRole('button', { name: 'Forma', exact: true }).click();
    await expectAllShapeOptionsVisible(page);
    await page.keyboard.press('Escape');
    await expect(shapeCards(page)).toHaveCount(0);

    // 2. Pan e zoom antes de abrir o menu de clique direito e inserir um Triângulo no ponto
    await panCanvas(page, { x: -120, y: -60 });
    await zoomInOnce(page);

    const pane = page.locator('.react-flow__pane');
    const paneBox = await boxOf(pane);
    const rightClickPoint = { x: 420, y: 260 };
    await pane.click({ button: 'right', position: rightClickPoint });

    const insertMenu = page.getByTestId('insert-menu');
    await expect(insertMenu).toBeVisible();
    await insertMenu.getByRole('menuitem', { name: 'Forma', exact: true }).hover();
    const menuBox = await boxOf(insertMenu);
    const flyout = insertMenu.getByRole('group', { name: 'Tipos de forma' });
    const flyoutBox = await boxOf(flyout);
    expect(flyoutBox.x).toBeGreaterThanOrEqual(menuBox.x + menuBox.width - 1);

    // Nenhum caminho pode criar retângulo automaticamente antes de escolher a opção
    await expect(shapeCards(page, 'rectangle')).toHaveCount(0);
    await expect(insertMenu.getByRole('menuitem', { name: 'Quadrado' })).toBeVisible();
    await expect(insertMenu.getByRole('menuitem', { name: 'Triângulo' })).toBeVisible();
    await expect(insertMenu.getByRole('menuitem', { name: 'Círculo' })).toBeVisible();
    await insertMenu.getByRole('menuitem', { name: 'Triângulo' }).click();

    await expect(shapeCards(page, 'triangle')).toHaveCount(1);
    const triangleBox = await boxOf(shapeCards(page, 'triangle').first());
    const triangleCenter = {
      x: triangleBox.x + triangleBox.width / 2,
      y: triangleBox.y + triangleBox.height / 2,
    };
    const expectedRightClickScreen = {
      x: paneBox.x + rightClickPoint.x,
      y: paneBox.y + rightClickPoint.y,
    };
    expect(distance(triangleCenter, expectedRightClickScreen)).toBeLessThanOrEqual(90);

    // 3. Teclado (/): abre menu de inserção, mostra seletor com as três opções e Esc não cria nada
    await deselectCanvas(page, { x: 80, y: 120 });
    const slashTargetScreen = { x: paneBox.x + 760, y: paneBox.y + 300 };
    await page.mouse.move(slashTargetScreen.x, slashTargetScreen.y);
    await page.keyboard.press('/');

    await expect(insertMenu).toBeVisible();
    await insertMenu.getByRole('menuitem', { name: 'Forma', exact: true }).focus();
    await expect(insertMenu.getByRole('menuitem', { name: 'Quadrado' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(shapeCards(page)).toHaveCount(1);

    // 4. Teclado (/): escolhe Círculo/elipse e respeita o ponto do ponteiro
    await page.mouse.move(slashTargetScreen.x, slashTargetScreen.y);
    await page.keyboard.press('/');
    await expect(insertMenu).toBeVisible();
    await insertMenu.getByRole('menuitem', { name: 'Forma', exact: true }).focus();
    await insertMenu.getByRole('menuitem', { name: 'Círculo' }).click();

    await expect(shapeCards(page, 'circle')).toHaveCount(1);
    const circleBox = await boxOf(shapeCards(page, 'circle').first());
    const circleCenter = {
      x: circleBox.x + circleBox.width / 2,
      y: circleBox.y + circleBox.height / 2,
    };
    expect(distance(circleCenter, slashTargetScreen)).toBeLessThanOrEqual(90);

    await waitForSaved(page);
    expect(errors).toEqual([]);
  });

  test('mostra as formas à esquerda quando o menu está perto da borda direita', async ({ page }) => {
    await startPersonalProject(page, 'Projeto formas lateral', 'Seletor');
    const pane = page.locator('.react-flow__pane');
    const paneBox = await boxOf(pane);
    await pane.click({ button: 'right', position: { x: paneBox.width - 24, y: 220 } });
    const menu = page.getByTestId('insert-menu');
    await menu.getByRole('menuitem', { name: 'Forma', exact: true }).hover();
    const menuBox = await boxOf(menu);
    const flyoutBox = await boxOf(menu.getByRole('group', { name: 'Tipos de forma' }));
    expect(flyoutBox.x + flyoutBox.width).toBeLessThanOrEqual(menuBox.x + 1);
  });
});

test.describe('C3 · M11 — Elipse livre, dimensões independentes, trava 1:1 transitória e desfazer', () => {
  test('produz elipse horizontal e vertical por alças e inspetor, aplica trava 1:1 apenas na edição, desfaz e persiste', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const errors = trackRuntimeErrors(page);
    await startPersonalProject(page, 'Projeto C3 M11', 'Elipses');

    // Cria círculo inicial (permanece redondo até edição)
    const circleCard = await createShapeByClick(page, 'circle', { x: 420, y: 260 });
    const circleId = await nodeIdOf(circleCard);
    const initialBox = await boxOf(circleCard);
    expect(Math.abs(initialBox.width - initialBox.height)).toBeLessThanOrEqual(4);

    // Arrasta alça lateral direita para produzir elipse horizontal
    await selectCard(circleCard);
    await dragResizeHandle(page, circleId, 'e', { x: 96, y: 0 });

    await expect
      .poll(async () => {
        const box = await boxOf(circleCard);
        return box.width - box.height;
      })
      .toBeGreaterThanOrEqual(60);

    // Edita largura e altura separadamente no inspetor -> elipse vertical (reduz largura, amplia altura)
    const panel = await openPropertiesForCard(page, circleCard);
    const widthInput = panel.getByLabel('Largura', { exact: true });
    const heightInput = panel.getByLabel('Altura', { exact: true });

    await widthInput.fill('120');
    await heightInput.fill('240');
    await panel.getByRole('button', { name: 'Aplicar', exact: true }).click();

    await expect
      .poll(async () => {
        const box = await boxOf(circleCard);
        return { width: Math.round(box.width), height: Math.round(box.height) };
      })
      .toEqual({ width: 120, height: 240 });

    // Trava 1:1 transitória no inspetor gera círculo ao editar um eixo
    const lockToggle = panel
      .getByTestId('shape-aspect-lock')
      .or(panel.getByRole('checkbox', { name: /1:1|proporç/i }))
      .or(panel.getByRole('button', { name: /1:1|proporç/i }))
      .first();
    await expect(lockToggle).toBeVisible();
    await lockToggle.click();

    await widthInput.fill('160');
    await expect(heightInput).toHaveValue('160');
    await panel.getByRole('button', { name: 'Aplicar', exact: true }).click();

    await expect
      .poll(async () => {
        const box = await boxOf(circleCard);
        return Math.abs(box.width - box.height);
      })
      .toBeLessThanOrEqual(3);

    // Trava 1:1 não é persistida ao fechar e reabrir Propriedades
    await panel.getByRole('button', { name: 'Fechar painel' }).click();
    const reopenedPanel = await openPropertiesForCard(page, circleCard);
    const reopenedWidth = reopenedPanel.getByLabel('Largura', { exact: true });
    const reopenedHeight = reopenedPanel.getByLabel('Altura', { exact: true });
    await reopenedWidth.fill('220');
    await expect(reopenedHeight).toHaveValue('160');
    await reopenedPanel.getByRole('button', { name: 'Aplicar', exact: true }).click();

    await expect
      .poll(async () => {
        const box = await boxOf(circleCard);
        return { width: Math.round(box.width), height: Math.round(box.height) };
      })
      .toEqual({ width: 220, height: 160 });

    // Desfazer retorna à proporção anterior (160x160) e depois refaz (220x160)
    const undoBtn = page.getByRole('button', { name: 'Desfazer' });
    const redoBtn = page.getByRole('button', { name: 'Refazer' });
    await undoBtn.click();
    await expect
      .poll(async () => {
        const box = await boxOf(circleCard);
        return { width: Math.round(box.width), height: Math.round(box.height) };
      })
      .toEqual({ width: 160, height: 160 });

    await redoBtn.click();
    await expect
      .poll(async () => {
        const box = await boxOf(circleCard);
        return { width: Math.round(box.width), height: Math.round(box.height) };
      })
      .toEqual({ width: 220, height: 160 });

    // Recarga mantém a elipse horizontal
    await waitForSaved(page);
    await page.reload();
    await expect(shapeCards(page, 'circle')).toHaveCount(1, { timeout: 15_000 });
    const reloadedBox = await boxOf(shapeCards(page, 'circle').first());
    expect(Math.abs(reloadedBox.width - 220)).toBeLessThanOrEqual(4);
    expect(Math.abs(reloadedBox.height - 160)).toBeLessThanOrEqual(4);

    expect(errors).toEqual([]);
  });
});

test.describe('C3 · M12 — Triângulo: criação, estilo, grupo, duplicar, excluir/restaurar e miniaturas', () => {
  test('cria triângulo por clique e arraste, estiliza, agrupa, duplica, exclui/restaura e exibe silhueta nas miniaturas e buscas', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const errors = trackRuntimeErrors(page);
    await startPersonalProject(page, 'Projeto C3 M12', 'Triângulos');

    // Cria triângulo por clique e segundo triângulo por arraste
    const clickTriangle = await createShapeByClick(page, 'triangle', { x: 260, y: 240 });
    const dragTriangle = await createShapeByDrag(
      page,
      'triangle',
      { x: 460, y: 170 },
      { x: 660, y: 330 },
    );

    const dragBox = await boxOf(dragTriangle);
    expect(dragBox.width).toBeGreaterThanOrEqual(140);
    expect(dragBox.height).toBeGreaterThanOrEqual(110);

    // Estiliza título, tamanho, cor, borda e opacidade no inspetor
    const panel = await openPropertiesForCard(page, clickTriangle);
    await panel.getByLabel('Nome de indexação', { exact: true }).fill('Marco Triangular');
    await panel.getByLabel('Largura', { exact: true }).fill('190');
    await panel.getByLabel('Altura', { exact: true }).fill('150');
    await panel.getByRole('button', { name: 'Aplicar', exact: true }).click();

    await panel.getByLabel('Fundo', { exact: true }).first().fill('#212A2E');
    const outlineInput = panel.getByLabel('Contorno', { exact: true }).first();
    await outlineInput.click();
    await outlineInput.fill('#38BDF8');
    await outlineInput.press('Enter');

    await panel
      .getByRole('group', { name: 'Atalhos de opacidade', exact: true })
      .getByRole('button', { name: '50%', exact: true })
      .click();
    await panel.getByRole('button', { name: 'Fechar painel' }).click();

    await expect(clickTriangle).toHaveAccessibleName('Marco Triangular');
    await expect(clickTriangle).toHaveAttribute('data-fill-opacity', '50');
    await expect(clickTriangle.locator('svg polygon')).toBeVisible();

    // Duplica via barra contextual e desfaz
    await selectCard(clickTriangle);
    await clickTriangle
      .getByTestId('contextual-bar')
      .getByRole('button', { name: 'Duplicar cartão' })
      .click();
    await expect(shapeCards(page, 'triangle')).toHaveCount(3);

    const undoBtn = page.getByRole('button', { name: 'Desfazer' });
    await undoBtn.click();
    await expect(shapeCards(page, 'triangle')).toHaveCount(2);

    // Exclui o segundo triângulo e restaura com Desfazer
    await selectCard(dragTriangle);
    await page.keyboard.press('Delete');
    const deleteDialog = page.locator('[role="alertdialog"], [role="dialog"]').filter({
      has: page.getByRole('heading', { name: 'Excluir cartão' }),
    });
    if ((await deleteDialog.count()) > 0) {
      await deleteDialog.getByRole('button', { name: 'Excluir cartão', exact: true }).click();
    }
    await expect(shapeCards(page, 'triangle')).toHaveCount(1);

    await undoBtn.click();
    await expect(shapeCards(page, 'triangle')).toHaveCount(2);

    // Agrupa os dois triângulos
    await selectCard(clickTriangle);
    const dragTriangleBox = await boxOf(dragTriangle);
    await dragTriangle.click({
      modifiers: ['Shift'],
      position: { x: dragTriangleBox.width / 2, y: dragTriangleBox.height * 0.65 },
    });
    await expect(groupControls(page)).toBeVisible();
    await groupControls(page).getByRole('button', { name: /^Agrupar$/i }).click();
    await page.getByLabel(/Nome do grupo/i).fill('Grupo Geométrico');
    await page.getByRole('button', { name: /Criar grupo/i }).click();
    await expect(page.locator('.nexora-group-title', { hasText: 'Grupo Geométrico' })).toBeVisible();

    // Confere no painel Elementos (busca por título e por "triângulo")
    await page.getByRole('button', { name: /Abrir painel de navegação/i }).click();
    const navigation = navPanel(page);
    await expect(navigation).toBeVisible();
    await navigation.getByRole('tab', { name: /Elementos/i }).click();

    const elementsSearch = navigation.getByLabel('Buscar elementos');
    await elementsSearch.fill('triângulo');
    await expect(navigation.getByRole('button', { name: /Marco Triangular/i })).toBeVisible();
    await elementsSearch.fill('');
    await page.keyboard.press('Escape');

    // Cria um subcanvas com um triângulo e uma elipse para conferir SubcanvasPreview
    await canvasToolbar(page).getByRole('button', { name: /^Mais/i }).click();
    await page.getByRole('menuitem', { name: 'Criar subcanvas' }).click();
    await page.locator('.react-flow__pane').click({ position: { x: 860, y: 240 } });

    const subcanvasDialog = page.getByRole('dialog');
    await expect(subcanvasDialog).toBeVisible();
    await subcanvasDialog.getByRole('textbox', { name: /Nome/i }).fill('Nível Formas');
    await subcanvasDialog.getByRole('button', { name: 'Criar subcanvas' }).click();
    await expect(subcanvasDialog).toHaveCount(0);

    const subcanvasCard = page.locator('[data-testid^="node-"]').filter({ hasText: 'Nível Formas' }).first();
    await expect(subcanvasCard).toBeVisible();
    await subcanvasCard.dblclick();
    await expect(breadcrumbNav(page).getByText('Nível Formas', { exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );

    await createShapeByClick(page, 'triangle', { x: 320, y: 240 });
    const subEllipse = await createShapeByDrag(
      page,
      'circle',
      { x: 520, y: 190 },
      { x: 720, y: 290 },
    );
    await expect(subEllipse).toBeVisible();
    await waitForSaved(page);

    // Volta ao pai e confere a silhueta triangular e elíptica no SubcanvasPreview
    await breadcrumbNav(page).getByRole('button', { name: 'Triângulos' }).click();
    await expect(breadcrumbNav(page).getByText('Triângulos', { exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );

    const subPreview = page.locator('.nexora-subcanvas-preview[data-preview-state="ready"]').first();
    await expect(subPreview).toBeVisible({ timeout: 15_000 });
    await expect(subPreview.locator('svg[data-shape-kind="triangle"] polygon')).toHaveCount(1);
    await expect(subPreview.locator('svg[data-shape-kind="circle"] ellipse')).toHaveCount(1);

    // Volta ao Dashboard e confere CanvasPreview (polygon do triângulo) e busca do Dashboard
    await waitForSaved(page);
    await breadcrumbNav(page).getByRole('button', { name: 'Projeto C3 M12' }).click();
    await expect(page).toHaveURL(/\/$/);

    const dashPreview = page.locator('.canvas-preview').first();
    await expect(dashPreview).toBeVisible({ timeout: 15_000 });
    await expect(dashPreview.locator('svg[data-shape-kind="triangle"] polygon').first()).toBeVisible();

    const dashboardSearchInput = page.getByRole('searchbox').first();
    await dashboardSearchInput.fill('Marco Triangular');
    await expect(page.getByRole('link', { name: 'Marco Triangular Forma' })).toBeVisible();

    expect(errors).toEqual([]);
  });
});

test.describe('C3 · M13 — Conectores ancorados no contorno visível de elipse e triângulo', () => {
  test('ancora conexões nos quatro lados do triângulo e da elipse, atualiza ao mudar proporção e ao mover em grupo', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const errors = trackRuntimeErrors(page);
    await startPersonalProject(page, 'Projeto C3 M13', 'Âncoras');

    // Cria triângulo central e quatro retângulos ao redor (acima, direita, abaixo, esquerda)
    const triangle = await createShapeByDrag(
      page,
      'triangle',
      { x: 500, y: 240 },
      { x: 700, y: 400 },
    );
    const topTarget = await createShapeByClick(page, 'rectangle', { x: 600, y: 90 });
    const rightTarget = await createShapeByClick(page, 'rectangle', { x: 920, y: 320 });
    const bottomTarget = await createShapeByClick(page, 'rectangle', { x: 600, y: 560 });
    const leftTarget = await createShapeByClick(page, 'rectangle', { x: 260, y: 320 });

    const triangleId = await nodeIdOf(triangle);
    const topId = await nodeIdOf(topTarget);
    const rightId = await nodeIdOf(rightTarget);
    const bottomId = await nodeIdOf(bottomTarget);
    const leftId = await nodeIdOf(leftTarget);

    // Conecta os quatro lados do triângulo
    await connectByHandles(page, triangleId, 'top', topId, 'bottom');
    await connectByHandles(page, triangleId, 'right', rightId, 'left');
    await connectByHandles(page, triangleId, 'bottom', bottomId, 'top');
    await connectByHandles(page, triangleId, 'left', leftId, 'right');

    // Verifica que os handles e as pontas das arestas estão no contorno real do triângulo (não no bounding box vazio).
    // A amostra lê card, handles e arestas no mesmo quadro; o poll aguarda o quadro estável após arraste ou snap.
    const verifyTriangleAnchors = async () => {
      await expect
        .poll(async () => {
          const sample = await readShapeAnchorSample(triangle);
          const triBox = sample.box;
          const handleDistances: Record<'top' | 'right' | 'bottom' | 'left', number> = {
            top: distance(sample.handles.top, triangleContourAnchor(triBox, 'top')),
            right: distance(sample.handles.right, triangleContourAnchor(triBox, 'right')),
            bottom: distance(sample.handles.bottom, triangleContourAnchor(triBox, 'bottom')),
            left: distance(sample.handles.left, triangleContourAnchor(triBox, 'left')),
          };

          // Garante que as arestas laterais (left e right) não terminam na borda externa do bounding box
          const leftAnchor = triangleContourAnchor(triBox, 'left');
          const rightAnchor = triangleContourAnchor(triBox, 'right');
          const endpoints = sample.edges.flatMap(({ start, end }) => [start, end]);

          const nearestLeft =
            endpoints.length > 0
              ? Math.min(...endpoints.map((pt) => distance(pt, leftAnchor)))
              : Number.POSITIVE_INFINITY;
          const nearestRight =
            endpoints.length > 0
              ? Math.min(...endpoints.map((pt) => distance(pt, rightAnchor)))
              : Number.POSITIVE_INFINITY;

          return {
            handlesWithinContour: Object.values(handleDistances).every((d) => d <= 10),
            edgeCountOk: sample.edges.length >= 4,
            leftEdgeWithinContour: nearestLeft <= 14,
            rightEdgeWithinContour: nearestRight <= 14,
            handleDistances,
            edgeCount: sample.edges.length,
            nearestLeft,
            nearestRight,
          };
        })
        .toMatchObject({
          handlesWithinContour: true,
          edgeCountOk: true,
          leftEdgeWithinContour: true,
          rightEdgeWithinContour: true,
        });
    };

    await verifyTriangleAnchors();

    // Redimensiona o triângulo (muda proporção) e revalida âncoras
    await selectCard(triangle);
    await dragResizeHandle(page, triangleId, 'e', { x: 80, y: 0 });
    await verifyTriangleAnchors();

    // Cria elipse horizontal, conecta e valida contorno visível nos quatro lados após mudança de proporção
    const ellipse = await createShapeByDrag(
      page,
      'circle',
      { x: 180, y: 470 },
      { x: 380, y: 590 },
    );
    const ellipseId = await nodeIdOf(ellipse);

    await connectByHandles(page, ellipseId, 'top', leftId, 'bottom');
    await connectByHandles(page, ellipseId, 'right', bottomId, 'left');

    const verifyEllipseAnchors = async () => {
      await expect
        .poll(async () => {
          const sample = await readShapeAnchorSample(ellipse);
          const handleDistances: Record<'top' | 'right' | 'bottom' | 'left', number> = {
            top: distance(sample.handles.top, ellipseContourAnchor(sample.box, 'top')),
            right: distance(sample.handles.right, ellipseContourAnchor(sample.box, 'right')),
            bottom: distance(sample.handles.bottom, ellipseContourAnchor(sample.box, 'bottom')),
            left: distance(sample.handles.left, ellipseContourAnchor(sample.box, 'left')),
          };
          return {
            handlesWithinContour: Object.values(handleDistances).every((d) => d <= 10),
            handleDistances,
          };
        })
        .toMatchObject({ handlesWithinContour: true });
    };

    await verifyEllipseAnchors();

    // Altera proporção da elipse para vertical e revalida
    await selectCard(ellipse);
    await dragResizeHandle(page, ellipseId, 's', { x: 0, y: 90 });
    await verifyEllipseAnchors();

    // Agrupa triângulo + retângulo direito, move o grupo e revalida que as âncoras acompanham o contorno
    await selectCard(triangle);
    const rightBox = await boxOf(rightTarget);
    await rightTarget.click({
      modifiers: ['Shift'],
      position: { x: rightBox.width / 2, y: rightBox.height / 2 },
    });
    await groupControls(page).getByRole('button', { name: /^Agrupar$/i }).click();
    await page.getByLabel(/Nome do grupo/i).fill('Conjunto Âncoras');
    await page.getByRole('button', { name: /Criar grupo/i }).click();

    const groupTitle = page.locator('.nexora-group-title', { hasText: 'Conjunto Âncoras' });
    await expect(groupTitle).toBeVisible();
    const titleBox = await boxOf(groupTitle);

    await page.mouse.move(titleBox.x + titleBox.width / 2, titleBox.y + titleBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(
      titleBox.x + titleBox.width / 2 + 48,
      titleBox.y + titleBox.height / 2 + 28,
      { steps: 8 },
    );
    await page.mouse.up();

    await verifyTriangleAnchors();

    // Recarga mantém formas e conexões
    await waitForSaved(page);
    await page.reload();
    await expect(shapeCards(page, 'triangle')).toHaveCount(1, { timeout: 15_000 });
    await expect(shapeCards(page, 'circle')).toHaveCount(1);
    await expect(allCanvasEdges(page)).toHaveCount(6);

    expect(errors).toEqual([]);
  });
});

test('C3 · M11 Shift trava o arraste em 1:1 somente durante o gesto', async ({ page }) => {
  await startPersonalProject(page, 'C3 Shift', 'Geometria');
  const card = await createShapeByClick(page, 'circle', { x: 400, y: 260 });
  const id = await nodeIdOf(card);
  await selectCard(card);
  const before = await boxOf(card);
  await page.keyboard.down('Shift');
  try {
    await dragResizeHandle(page, id, 'e', { x: 64, y: 0 });
  } finally {
    await page.keyboard.up('Shift');
  }
  await expect.poll(async () => (await boxOf(card)).width).toBeGreaterThan(before.width + 40);
  const locked = await boxOf(card);
  expect(locked.width).toBeGreaterThan(before.width + 40);
  expect(locked.height).toBeCloseTo(locked.width, 0);
  await dragResizeHandle(page, id, 's', { x: 0, y: 48 });
  await expect.poll(async () => (await boxOf(card)).height).toBeGreaterThan(locked.height + 30);
  const free = await boxOf(card);
  expect(free.width).toBeCloseTo(locked.width, 0);
  expect(free.height).toBeGreaterThan(locked.height + 30);
});
