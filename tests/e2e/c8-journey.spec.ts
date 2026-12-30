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

const BOTH_DIRECTION_REGEX =
  /Setas nas duas pontas|Duas pontas|Ambas as pontas|Seta dupla|Bidirecional/i;

test.use({ actionTimeout: 7_000 });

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

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function createProjectButton(page: Page): Locator {
  return page.getByRole('button', { name: 'Novo projeto', exact: true });
}

function projectLink(page: Page, name: string): Locator {
  return page.getByRole('link', { name, exact: true });
}

function projectListItem(page: Page, name: string): Locator {
  return page
    .locator('li')
    .filter({ has: projectLink(page, name) })
    .first();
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

function groupControls(page: Page): Locator {
  return page.locator('.nexora-group-controls');
}

function allCanvasNodes(page: Page): Locator {
  return page.locator('[data-testid^="node-"]');
}

function allCanvasEdges(page: Page): Locator {
  return page.locator('.react-flow__edge');
}

function edgePathById(page: Page, edgeId: string): Locator {
  return page.locator(`path.react-flow__edge-path[id="${edgeId}"]`);
}

function edgeLabelLocator(page: Page, label: string): Locator {
  return page.locator('.nexora-edge-label').filter({ hasText: label }).first();
}

function shapeCards(page: Page, kind?: ShapeKind): Locator {
  return kind
    ? page.locator(`.nexora-shape-card[data-shape-kind="${kind}"]`)
    : page.locator('.nexora-shape-card');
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

function nodeHandle(
  page: Page,
  nodeId: string,
  side: 'top' | 'right' | 'bottom' | 'left',
): Locator {
  return page.locator(
    `.react-flow__node[data-id="${nodeId}"] .react-flow__handle[data-handleid="${side}"]`,
  );
}

function reconnectHandle(page: Page, edgeId: string, end: 'source' | 'target'): Locator {
  return page.getByTestId(`reconnect-${end}-${edgeId}`);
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
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function nodeIdOf(card: Locator): Promise<string> {
  const testId = await card.getAttribute('data-testid');
  if (!testId || !testId.startsWith('node-')) {
    throw new Error(`Atributo data-testid inesperado no cartão: "${testId}"`);
  }
  return testId.slice('node-'.length);
}

async function waitForSaved(page: Page) {
  await expect(
    page.getByRole('status').filter({ hasText: 'Salvo localmente' }),
  ).toBeVisible({ timeout: 10_000 });
}

async function clickPanePoint(page: Page, point: Point) {
  const pane = page.locator('.react-flow__pane');
  await expect(pane).toBeVisible();
  await pane.click({ position: point });
}

async function deselectCanvas(page: Page, point: Point = { x: 40, y: 120 }) {
  await clickPanePoint(page, point);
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

async function startPersonalProject(page: Page, projectName: string, canvasName: string) {
  await createProjectButton(page).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Nome do projeto' }).fill(projectName);
  await dialog.getByRole('textbox', { name: 'Nome do canvas' }).fill(canvasName);
  await dialog.getByRole('button', { name: 'Criar projeto' }).click();
  await expect(dialog).toHaveCount(0);

  await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: 15_000 });
  const path = breadcrumbNav(page);
  await expect(path.getByText(projectName, { exact: true })).toBeVisible();
  await expect(path.getByText(canvasName, { exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
}

async function createSubcanvas(page: Page, name: string, point: Point): Promise<Locator> {
  await canvasToolbar(page).getByRole('button', { name: 'Mais', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Criar subcanvas' }).click();
  await clickPanePoint(page, point);

  const dialog = page.getByRole('dialog', { name: 'Criar subcanvas' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Nome').fill(name);
  await dialog.getByRole('button', { name: 'Criar subcanvas' }).click();
  await expect(dialog).toHaveCount(0);

  const card = allCanvasNodes(page).filter({ hasText: name });
  await expect(card).toHaveCount(1);
  await expect(card).toHaveClass(/nexora-subcanvas-card/);
  await waitForSaved(page);
  return card.first();
}

async function createReference(page: Page, targetName: string, point: Point): Promise<Locator> {
  await canvasToolbar(page).getByRole('button', { name: 'Mais', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Vincular canvas' }).click();
  await clickPanePoint(page, point);

  const dialog = page.getByRole('dialog', { name: 'Vincular canvas' });
  await expect(dialog).toBeVisible();
  const listbox = dialog.getByRole('listbox', { name: 'Canvases disponíveis' });
  const option = listbox.getByRole('option', {
    name: new RegExp(`^${escapeRegExp(targetName)}`, 'i'),
  });
  await expect(option).toBeVisible();
  await option.click();
  await dialog.getByRole('button', { name: 'Adicionar vínculo' }).click();
  await expect(dialog).toHaveCount(0);

  const card = allCanvasNodes(page).filter({ hasText: targetName });
  await expect(card).toHaveCount(1);
  await expect(card).toHaveClass(/nexora-reference-card/);
  await waitForSaved(page);
  return card.first();
}

async function ensureChildLinkVisibleInProjectView(
  projectItem: Locator,
  childName: string,
): Promise<Locator> {
  const childLink = projectItem
    .getByRole('link', { name: new RegExp(escapeRegExp(childName)) })
    .first();

  if ((await childLink.count()) > 0 && (await childLink.isVisible())) {
    return childLink;
  }

  const collapsedToggles = projectItem.locator('button[aria-expanded="false"]');
  const toggleCount = await collapsedToggles.count();
  for (let index = 0; index < toggleCount; index += 1) {
    const toggle = collapsedToggles.first();
    if (await toggle.isVisible()) {
      await toggle.click();
      if ((await childLink.count()) > 0 && (await childLink.isVisible())) {
        return childLink;
      }
    }
  }

  await expect(childLink).toBeVisible();
  return childLink;
}

async function selectCard(card: Locator) {
  await expect(card).toBeVisible();
  const box = await boxOf(card);
  await card.click({ position: { x: box.width / 2, y: box.height * 0.65 } });
  await expect(card).toHaveAttribute('data-selected', 'true');
}

async function createTitleOnlyNote(
  page: Page,
  title: string,
  point: Point,
): Promise<{ locator: Locator; id: string }> {
  await canvasToolbar(page).getByRole('button', { name: 'Texto', exact: true }).click();
  await clickPanePoint(page, point);

  const titleInput = page.getByRole('textbox', { name: 'Título da nota' });
  await expect(titleInput).toBeFocused();
  await titleInput.fill(title);
  await titleInput.press('Control+Enter');
  await expect(titleInput).toHaveCount(0);

  const matched = allCanvasNodes(page).filter({ hasText: title }).first();
  await expect(matched).toBeVisible();
  const id = await nodeIdOf(matched);
  return { locator: page.getByTestId(`node-${id}`), id };
}

async function addRichDescriptionViaMarkdown(page: Page, card: Locator, markdown: string) {
  await selectCard(card);
  const addButton = card.getByRole('button', { name: 'Adicionar descrição' }).first();
  await expect(addButton).toBeVisible();
  await addButton.click();

  const bodyTextbox = page.getByRole('textbox', { name: 'Conteúdo da nota' });
  await expect(bodyTextbox).toBeVisible();
  const mdToggle = page.getByRole('button', { name: 'Markdown', exact: true });
  if (!(await mdToggle.isVisible())) {
    await page.locator('.nexora-note-editor-formatbar').getByRole('button', { name: 'Mais', exact: true }).click();
  }
  await mdToggle.click();

  const mdInput = page.getByRole('textbox', { name: 'Markdown', exact: true });
  await expect(mdInput).toBeVisible();
  await mdInput.fill(markdown);
  await page.getByRole('button', { name: 'Aplicar Markdown', exact: true }).click();
  await expect(mdInput).toHaveCount(0);

  await bodyTextbox.press('Control+Enter');
  await expect(page.getByRole('textbox', { name: 'Título da nota' })).toHaveCount(0);
}

async function createShapeByDrag(
  page: Page,
  kind: ShapeKind,
  start: Point,
  end: Point,
): Promise<{ locator: Locator; id: string }> {
  const beforeCount = await shapeCards(page, kind).count();
  await canvasToolbar(page).getByRole('button', { name: 'Forma', exact: true }).click();
  await shapeOptionLocator(page, kind).click();

  const overlay = page.getByTestId('shape-tool-overlay');
  await expect(overlay).toBeVisible();
  await expect(overlay).toHaveAttribute('data-shape-kind', kind);
  const overlayBox = await boxOf(overlay);

  await page.mouse.move(overlayBox.x + start.x, overlayBox.y + start.y);
  await page.mouse.down();
  await page.mouse.move(overlayBox.x + end.x, overlayBox.y + end.y, { steps: 8 });
  await page.mouse.up();

  await expect(overlay).toHaveCount(0);
  await expect(shapeCards(page, kind)).toHaveCount(beforeCount + 1);
  const created = shapeCards(page, kind).last();
  await expect(created).toBeVisible();
  const id = await nodeIdOf(created);
  return { locator: page.getByTestId(`node-${id}`), id };
}

async function listEdgeIds(page: Page): Promise<string[]> {
  return page
    .locator('path.react-flow__edge-path')
    .evaluateAll((elements) =>
      elements.map((el) => el.getAttribute('id') ?? '').filter(Boolean),
    );
}

async function connectNodes(page: Page, source: Locator, target: Locator): Promise<string> {
  const previousIds = new Set(await listEdgeIds(page));
  const connectBtn = canvasToolbar(page).getByRole('button', { name: 'Conectar', exact: true });
  await connectBtn.click();
  await expect(connectBtn).toHaveAttribute('aria-pressed', 'true');

  const sourceBox = await boxOf(source);
  const targetBox = await boxOf(target);
  await source.click({ position: { x: sourceBox.width / 2, y: sourceBox.height * 0.65 } });
  await target.click({ position: { x: targetBox.width / 2, y: targetBox.height * 0.65 } });

  await expect(
    canvasToolbar(page).getByRole('button', { name: 'Selecionar', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(allCanvasEdges(page)).toHaveCount(previousIds.size + 1);

  const nextIds = await listEdgeIds(page);
  const createdId = nextIds.find((id) => !previousIds.has(id));
  expect(createdId).toBeTruthy();
  return createdId!;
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

test.describe('C8 · Jornada integrada de aceite do MVP', () => {
  test('executa uma cena real completa com hierarquia, isolamento da demo, notas, formas, conexões, grupo e recarga', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const errors = trackRuntimeErrors(page);

    const projectName = 'Jornada C8';
    const rootPrimary = 'Mapa Base';
    const rootSecondary = 'Anexo Operacional';
    const childCanvas = 'Setor Interno';
    const titleOnlyNoteTitle = 'Nota Somente Título';
    const detailedNoteTitle = 'Caderno Detalhado';
    const hiddenSearchTerm = 'busca-c8-oculta';
    const groupName = 'Grupo Formas';
    const bezierEdgeLabel = 'rota curva';
    const directEdgeLabel = 'rota direta';

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });

    // 1. Perfil limpo: cria projeto pessoal, subcanvas filho, segunda raiz a partir do filho e vínculo
    await page.goto('/');
    await expect(page.getByText('Crie seu primeiro projeto')).toBeVisible();
    await startPersonalProject(page, projectName, rootPrimary);

    const childCard = await createSubcanvas(page, childCanvas, { x: 860, y: 130 });
    await childCard.dblclick();
    await expect(breadcrumbNav(page).getByText(rootPrimary, { exact: true })).toBeVisible();
    await expect(breadcrumbNav(page).getByText(childCanvas, { exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );

    await openNavPanel(page);
    await navPanel(page).getByRole('button', { name: 'Novo canvas principal' }).click();
    const rootDialog = page.getByRole('dialog');
    await expect(rootDialog).toBeVisible();
    await expect(rootDialog).toContainText(projectName);
    const rootInput = rootDialog.getByRole('textbox').first();
    await expect(rootInput).toBeFocused();
    await rootInput.fill(rootSecondary);
    await rootDialog.locator('button[type="submit"]').click();
    await expect(rootDialog).toHaveCount(0);

    await expect(breadcrumbNav(page).getByText(rootSecondary, { exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(breadcrumbNav(page)).not.toContainText(rootPrimary);
    await expect(breadcrumbNav(page)).not.toContainText(childCanvas);

    // Retorna para a primeira raiz e cria vínculo para a segunda raiz
    await openNavPanel(page);
    await canvasTree(page).getByRole('button', { name: rootPrimary, exact: true }).click();
    await expect(breadcrumbNav(page).getByText(rootPrimary, { exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await closeNavPanel(page);

    const linkCard = await createReference(page, rootSecondary, { x: 860, y: 380 });
    await linkCard.dblclick();
    await expect(breadcrumbNav(page).getByText(rootSecondary, { exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );

    // 2. Dashboard: visão expansível do projeto e isolamento da demonstração Mar de Vidro
    await breadcrumbNav(page).getByRole('button', { name: projectName }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(projectLink(page, projectName)).toHaveCount(1);
    await expect(projectLink(page, 'Mar de Vidro')).toHaveCount(0);

    const expandButton = page.getByRole('button', {
      name: `Canvases do projeto ${projectName}`,
    });
    await expandButton.click();
    await expect(expandButton).toHaveAttribute('aria-expanded', 'true');

    const projectItem = projectListItem(page, projectName);
    const primaryRootLink = projectItem
      .getByRole('link', { name: new RegExp(escapeRegExp(rootPrimary)) })
      .first();
    const secondaryRootLink = projectItem
      .getByRole('link', { name: new RegExp(escapeRegExp(rootSecondary)) })
      .first();
    await expect(primaryRootLink).toBeVisible();
    await expect(secondaryRootLink).toBeVisible();
    await ensureChildLinkVisibleInProjectView(projectItem, childCanvas);

    // Valida isolamento na área de demonstração e volta para os projetos pessoais
    await page.getByRole('link', { name: 'Demonstração · Mar de Vidro' }).click();
    await expect(page).toHaveURL(/\/demo$/);
    await expect(projectLink(page, 'Mar de Vidro')).toBeVisible();
    await expect(projectLink(page, projectName)).toHaveCount(0);

    await page.getByRole('link', { name: 'Meus projetos' }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(projectLink(page, 'Mar de Vidro')).toHaveCount(0);

    // Retoma a raiz principal diretamente pelo Dashboard
    await page
      .getByRole('button', { name: `Canvases do projeto ${projectName}` })
      .click();
    await projectListItem(page, projectName)
      .getByRole('link', { name: new RegExp(escapeRegExp(rootPrimary)) })
      .first()
      .click();
    await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: 15_000 });
    await expect(breadcrumbNav(page).getByText(rootPrimary, { exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );

    // 3. Nota somente título + nota com descrição rica recolhida e busca pelo texto oculto
    const titleOnlyNote = await createTitleOnlyNote(page, titleOnlyNoteTitle, { x: 140, y: 150 });
    await expect(titleOnlyNote.locator.locator('.nexora-note-body')).toHaveCount(0);
    await expect(titleOnlyNote.locator.locator('.nexora-note-placeholder')).toHaveCount(0);

    const detailedNote = await createTitleOnlyNote(page, detailedNoteTitle, { x: 140, y: 420 });
    await addRichDescriptionViaMarkdown(
      page,
      detailedNote.locator,
      `Registro secreto ${hiddenSearchTerm} com ==destaque==.`,
    );
    await expect(detailedNote.locator).toContainText(hiddenSearchTerm);

    await selectCard(detailedNote.locator);
    await detailedNote.locator.getByRole('button', { name: 'Recolher descrição' }).first().click();
    await expect(detailedNote.locator.locator('.nexora-note-body')).toHaveCount(0);
    await expect(detailedNote.locator.getByText(hiddenSearchTerm)).toHaveCount(0);

    await openNavPanel(page);
    const nav = navPanel(page);
    await nav
      .getByRole('tab', { name: /Elementos/i })
      .or(nav.getByRole('button', { name: /Elementos/i }))
      .first()
      .click();
    const elementsSearch = nav
      .getByLabel(/Buscar elementos/i)
      .or(nav.getByPlaceholder(/Buscar elementos/i))
      .first();
    await expect(elementsSearch).toBeVisible();
    await elementsSearch.fill(hiddenSearchTerm);
    const searchMatch = nav
      .locator('li button, [role="listitem"] button, [role="option"]')
      .filter({ hasText: new RegExp(escapeRegExp(detailedNoteTitle), 'i') })
      .first();
    await expect(searchMatch).toBeVisible();
    await searchMatch.click();
    await expect(detailedNote.locator).toHaveAttribute('data-selected', 'true');
    if (await nav.isVisible()) {
      if (await elementsSearch.isVisible()) {
        await elementsSearch.fill('');
      }
      await closeNavPanel(page);
    }

    // Garante descrição recolhida na cena caso a busca tenha expandido o cartão
    await selectCard(detailedNote.locator);
    if ((await detailedNote.locator.locator('.nexora-note-body').count()) > 0) {
      await detailedNote.locator.getByRole('button', { name: 'Recolher descrição' }).first().click();
      await expect(detailedNote.locator.locator('.nexora-note-body')).toHaveCount(0);
    }

    // 4. Formas: elipse livre horizontal e triângulo (em área livre à esquerda das notas centralizadas)
    const ellipse = await createShapeByDrag(page, 'circle', { x: 180, y: 150 }, { x: 350, y: 235 });
    const ellipseBox = await boxOf(ellipse.locator);
    expect(ellipseBox.width).toBeGreaterThan(ellipseBox.height + 20);

    const triangle = await createShapeByDrag(
      page,
      'triangle',
      { x: 180, y: 300 },
      { x: 320, y: 415 },
    );
    await expect(triangle.locator).toBeVisible();

    // 5. Conexões: curva Bézier editável (arraste + teclado) e redirecionamento de ponta
    const bezierEdgeId = await connectNodes(page, titleOnlyNote.locator, ellipse.locator);
    let panel = propertiesPanel(page);
    await expect(panel).toBeVisible();
    await panel.getByLabel('Rótulo', { exact: true }).fill(bezierEdgeLabel);
    await panel
      .getByRole('radio', { name: BOTH_DIRECTION_REGEX })
      .or(panel.getByRole('button', { name: BOTH_DIRECTION_REGEX }))
      .first()
      .click();
    await panel.getByRole('radio', { name: 'Bézier' }).click();

    const bezierPath = edgePathById(page, bezierEdgeId);
    const autoCurveD = await bezierPath.getAttribute('d');
    expect(autoCurveD).toBeTruthy();

    const sourceHandle = page.getByTestId(`bezier-handle-${bezierEdgeId}-source`);
    const targetHandle = page.getByTestId(`bezier-handle-${bezierEdgeId}-target`);
    await expect(sourceHandle).toBeVisible();
    const knobStart = await centerOf(sourceHandle.locator('.nexora-bezier-knob'));
    await page.mouse.move(knobStart.x, knobStart.y);
    await page.mouse.down();
    await page.mouse.move(knobStart.x - 25, knobStart.y + 75, { steps: 6 });
    await page.mouse.up();
    await expect(bezierPath).not.toHaveAttribute('d', autoCurveD!);

    const afterDragCurveD = await bezierPath.getAttribute('d');
    await targetHandle.press('Shift+ArrowDown');
    await expect(bezierPath).not.toHaveAttribute('d', afterDragCurveD!);

    // Segunda conexão: Elipse -> Triângulo, redirecionada para Caderno Detalhado
    await deselectCanvas(page);
    const directEdgeId = await connectNodes(page, ellipse.locator, triangle.locator);
    panel = propertiesPanel(page);
    await expect(panel).toBeVisible();
    await panel.getByLabel('Rótulo', { exact: true }).fill(directEdgeLabel);

    await dragReconnectToNodeHandle(page, directEdgeId, 'target', detailedNote.id, 'left');
    await expect(allCanvasEdges(page)).toHaveCount(2);
    await expectEndpoints(panel, 'Círculo/elipse', detailedNoteTitle);
    await expect(panel.getByLabel('Rótulo', { exact: true })).toHaveValue(directEdgeLabel);

    // 6. Agrupar formas, mover grupo, desfazer e refazer
    await deselectCanvas(page);
    await selectCard(ellipse.locator);
    const triangleBoxBeforeGroup = await boxOf(triangle.locator);
    await triangle.locator.click({
      modifiers: ['Shift'],
      position: {
        x: triangleBoxBeforeGroup.width / 2,
        y: triangleBoxBeforeGroup.height * 0.65,
      },
    });
    await expect(groupControls(page)).toBeVisible();
    await groupControls(page).getByRole('button', { name: /^Agrupar$/i }).click();
    await page.getByLabel(/Nome do grupo/i).fill(groupName);
    await page.getByRole('button', { name: /Criar grupo/i }).click();

    const groupTitle = page.locator('.nexora-group-title', { hasText: groupName });
    await expect(groupTitle).toBeVisible();

    const ellipseBeforeMove = await boxOf(ellipse.locator);
    const triangleBeforeMove = await boxOf(triangle.locator);
    const groupTitleCenter = await centerOf(groupTitle);

    await page.mouse.move(groupTitleCenter.x, groupTitleCenter.y);
    await page.mouse.down();
    await page.mouse.move(groupTitleCenter.x, groupTitleCenter.y + 110, { steps: 10 });
    await page.mouse.up();

    await expect
      .poll(async () => (await boxOf(ellipse.locator)).y - ellipseBeforeMove.y)
      .toBeGreaterThan(60);
    await expect
      .poll(async () => (await boxOf(triangle.locator)).y - triangleBeforeMove.y)
      .toBeGreaterThan(60);

    // Desfazer devolve o grupo à posição original; Refazer aplica o movimento novamente
    await page.getByRole('button', { name: 'Desfazer' }).click();
    await expect
      .poll(async () => Math.abs((await boxOf(ellipse.locator)).y - ellipseBeforeMove.y))
      .toBeLessThanOrEqual(15);
    await expect
      .poll(async () => Math.abs((await boxOf(triangle.locator)).y - triangleBeforeMove.y))
      .toBeLessThanOrEqual(15);

    await page.getByRole('button', { name: 'Refazer' }).click();
    await expect
      .poll(async () => (await boxOf(ellipse.locator)).y - ellipseBeforeMove.y)
      .toBeGreaterThan(60);

    const movedEllipseY = (await boxOf(ellipse.locator)).y;
    const savedCurveD = await bezierPath.getAttribute('d');
    expect(savedCurveD).toBeTruthy();

    // 7. Recarrega a página e verifica persistência completa da cena e da árvore
    await waitForSaved(page);
    await page.reload();
    await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: 15_000 });
    await expect(breadcrumbNav(page).getByText(rootPrimary, { exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );

    const reloadedTitleOnly = allCanvasNodes(page).filter({ hasText: titleOnlyNoteTitle }).first();
    await expect(reloadedTitleOnly).toBeVisible();
    await expect(reloadedTitleOnly.locator('.nexora-note-body')).toHaveCount(0);

    const reloadedDetailed = allCanvasNodes(page).filter({ hasText: detailedNoteTitle }).first();
    await expect(reloadedDetailed).toBeVisible();
    await expect(reloadedDetailed.locator('.nexora-note-body')).toHaveCount(0);

    await expect(shapeCards(page, 'circle')).toHaveCount(1);
    await expect(shapeCards(page, 'triangle')).toHaveCount(1);
    const reloadedEllipseBox = await boxOf(shapeCards(page, 'circle').first());
    expect(reloadedEllipseBox.width).toBeGreaterThan(reloadedEllipseBox.height + 20);
    expect(Math.abs(reloadedEllipseBox.y - movedEllipseY)).toBeLessThanOrEqual(15);

    await expect(page.locator('.nexora-group-title', { hasText: groupName })).toBeVisible();
    await expect(
      allCanvasNodes(page).filter({ hasText: childCanvas }).first(),
    ).toHaveClass(/nexora-subcanvas-card/);
    await expect(
      allCanvasNodes(page).filter({ hasText: rootSecondary }).first(),
    ).toHaveClass(/nexora-reference-card/);

    await expect(allCanvasEdges(page)).toHaveCount(2);

    const reloadedBezierPanel = await selectEdgeByLabel(page, bezierEdgeLabel);
    const reloadedBezierPath = edgePathById(page, bezierEdgeId);
    await expect(reloadedBezierPath).toHaveAttribute('d', savedCurveD!);
    await expect(reloadedBezierPath).toHaveAttribute('marker-start', /url\(#.+\)/);
    await expect(reloadedBezierPath).toHaveAttribute('marker-end', /url\(#.+\)/);
    await expect(
      reloadedBezierPanel.getByRole('button', { name: 'Restaurar trajeto automático' }),
    ).toBeVisible();

    const reloadedDirectPanel = await selectEdgeByLabel(page, directEdgeLabel);
    await expectEndpoints(reloadedDirectPanel, 'Círculo/elipse', detailedNoteTitle);

    await openNavPanel(page);
    const tree = canvasTree(page);
    await expect(tree.getByRole('button', { name: rootPrimary, exact: true })).toBeVisible();
    await expect(tree.getByRole('button', { name: childCanvas, exact: true })).toBeVisible();
    await expect(tree.getByRole('button', { name: rootSecondary, exact: true })).toBeVisible();

    expect(errors).toEqual([]);
  });
});
