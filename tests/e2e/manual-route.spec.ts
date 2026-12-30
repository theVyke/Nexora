import { expect, test, type Locator, type Page } from '@playwright/test';

const IDS = {
  dock: 'cais-velho',
  lighthouseCard: 'cartao-farol-do-norte',
  signalEdge: 'sinaliza',
} as const;

type Point = { x: number; y: number };
type Box = { x: number; y: number; width: number; height: number };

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

function nodeById(page: Page, id: string): Locator {
  return page.getByTestId(`node-${id}`);
}

function allCanvasEdges(page: Page): Locator {
  return page.locator('.react-flow__edge');
}

function signalEdgePath(page: Page): Locator {
  return page.locator(`path[id="${IDS.signalEdge}"]`);
}

function signalEdgeLabel(page: Page): Locator {
  return page.getByTestId(`edge-label-${IDS.signalEdge}`);
}

function routeHandle(page: Page): Locator {
  return page.getByTestId(`route-handle-${IDS.signalEdge}`);
}

function propertiesPanel(page: Page): Locator {
  return page.getByRole('complementary', { name: 'Propriedades', exact: true });
}

function restoreAutoRouteButton(page: Page): Locator {
  return propertiesPanel(page).getByRole('button', { name: 'Restaurar trajeto automático' });
}

async function waitForSaved(page: Page) {
  await expect(
    page.getByRole('status').filter({ hasText: 'Salvo localmente' }),
  ).toBeVisible({ timeout: 10_000 });
}

async function openPortoDirect(page: Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/editor');
  await expect(nodeById(page, IDS.dock)).toBeVisible({ timeout: 15_000 });
}

async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox();
  if (!box) {
    throw new Error('O elemento não está renderizado ou não possui caixa delimitadora.');
  }
  return box;
}

async function boxCenter(locator: Locator): Promise<Point> {
  const box = await boxOf(locator);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function selectSignalEdge(page: Page) {
  const label = signalEdgeLabel(page);
  await expect(label).toBeVisible();
  await label.click();
  await expect(label).toHaveAttribute('data-selected', 'true');
  await expect(propertiesPanel(page)).toBeVisible();
}

async function ensureSignalEdgeSelected(page: Page) {
  const panel = propertiesPanel(page);
  if (!(await panel.isVisible())) {
    await selectSignalEdge(page);
  }
}

async function dragRouteHandlePerpendicular(
  page: Page,
  grip: Locator,
  distance = 110,
): Promise<'x' | 'y' | null> {
  await expect(grip).toBeVisible();
  const axisAttr = await grip.getAttribute('data-axis');
  const axis: 'x' | 'y' | null =
    axisAttr === 'x' || axisAttr === 'y' ? axisAttr : null;

  // Se o eixo não estiver exposto no atributo, usa deslocamento diagonal amplo
  // para garantir componente perpendicular em qualquer orientação do segmento.
  const delta =
    axis === 'x'
      ? { x: distance, y: 0 }
      : axis === 'y'
        ? { x: 0, y: distance }
        : { x: distance, y: distance };

  const start = await boxCenter(grip);
  const nudgeX = delta.x !== 0 ? Math.sign(delta.x) * 6 : 0;
  const nudgeY = delta.y !== 0 ? Math.sign(delta.y) * 6 : 0;

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + nudgeX, start.y + nudgeY, { steps: 2 });
  await page.mouse.move(start.x + delta.x, start.y + delta.y, { steps: 8 });
  await page.mouse.up();

  return axis;
}

async function dragNodeBy(page: Page, card: Locator, delta: Point) {
  const before = await boxOf(card);
  const startX = before.x + Math.min(100, before.width / 2);
  const startY = before.y + Math.min(70, before.height / 2);

  await page.mouse.move(startX, startY);
  await page.mouse.down();
  // Ultrapassa o limiar de arraste do React Flow antes de deslocar o cartão.
  await page.mouse.move(startX + 4, startY);
  await page.mouse.move(startX + 4 + delta.x, startY + delta.y, { steps: 6 });
  await page.mouse.up();

  await expect.poll(async () => {
    const after = await boxOf(card);
    return Math.hypot(after.x - before.x, after.y - before.y);
  }).toBeGreaterThanOrEqual(20);
}

test.describe('F07 — Desvio manual em trajeto ortogonal (Porto das Brumas)', () => {
  test('desvia sinaliza, desfaz/refaz, persiste após recarga, mantém desvio ao mover um cartão e restaura trajeto automático', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await openPortoDirect(page);

    await expect(allCanvasEdges(page)).toHaveCount(4);
    await expect(signalEdgeLabel(page)).toHaveText('sinaliza');

    // 1. Seleciona a conexão "sinaliza" e ativa o trajeto ortogonal no inspetor.
    await selectSignalEdge(page);
    const panel = propertiesPanel(page);
    await expect(panel).toContainText('Cais Velho');
    await expect(panel).toContainText('Farol do Norte');
    const initialColor = await panel.getByLabel('Código hexadecimal da cor').inputValue();

    const orthogonalOption = panel.getByRole('radio', { name: 'Ortogonal reto' });
    await orthogonalOption.click();
    await expect(orthogonalOption).toHaveAttribute('aria-checked', 'true');

    const edgePath = signalEdgePath(page);
    await expect(edgePath).toHaveCount(1);
    const autoPath = await edgePath.getAttribute('d');
    expect(autoPath).toBeTruthy();

    // 2. Arrasta a alça de desvio perpendicularmente e confirma alteração do trajeto.
    const grip = routeHandle(page);
    const detectedAxis = await dragRouteHandlePerpendicular(page, grip, 110);

    await expect.poll(() => edgePath.getAttribute('d')).not.toBe(autoPath);
    const manualPath = await edgePath.getAttribute('d');
    expect(manualPath).toBeTruthy();

    const restoreBtn = restoreAutoRouteButton(page);
    await expect(restoreBtn).toBeVisible();
    await expect(restoreBtn).toBeEnabled();
    await expect(allCanvasEdges(page)).toHaveCount(4);

    // 3. Desfaz e refaz o desvio manual em uma etapa.
    const undoBtn = page.getByRole('button', { name: 'Desfazer' });
    const redoBtn = page.getByRole('button', { name: 'Refazer' });

    await expect(undoBtn).toBeEnabled();
    await undoBtn.click();
    await expect.poll(() => edgePath.getAttribute('d')).toBe(autoPath);

    await expect(redoBtn).toBeEnabled();
    await redoBtn.click();
    await expect.poll(() => edgePath.getAttribute('d')).toBe(manualPath);

    // 4. Salva, recarrega e confirma retenção do trajeto manual.
    await waitForSaved(page);
    await page.reload();
    await expect(nodeById(page, IDS.dock)).toBeVisible({ timeout: 15_000 });
    await expect(allCanvasEdges(page)).toHaveCount(4);
    await expect.poll(() => edgePath.getAttribute('d')).toBe(manualPath);

    await selectSignalEdge(page);
    await expect(panel.getByRole('radio', { name: 'Ortogonal reto' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await expect(restoreBtn).toBeVisible();
    await expect(restoreBtn).toBeEnabled();
    await expect(grip).toBeVisible();
    // Compare em coordenadas do quadro, pois a câmera pode se deslocar durante o arraste.
    const flowPoint = () => grip.evaluate((element: SVGGElement) => {
      const matrix = element.transform.baseVal.getItem(0).matrix;
      return { x: matrix.e, y: matrix.f, axis: element.dataset.axis };
    });
    const gripBeforeNodeMove = await flowPoint();

    // 5. Move apenas uma extremidade (Farol do Norte) e confirma preservação do desvio manual.
    await panel.getByRole('button', { name: 'Fechar propriedades' }).click();
    await expect(panel).toHaveCount(0);

    await dragNodeBy(page, nodeById(page, IDS.lighthouseCard), { x: 36, y: 44 });

    await ensureSignalEdgeSelected(page);
    await expect(restoreBtn).toBeVisible();
    await expect(restoreBtn).toBeEnabled();
    await expect(grip).toBeVisible();

    const gripAfterNodeMove = await flowPoint();
    expect(gripAfterNodeMove.axis).toBe(detectedAxis);
    if (detectedAxis === 'x') {
      expect(Math.abs(gripAfterNodeMove.x - gripBeforeNodeMove.x)).toBeLessThanOrEqual(2);
    } else if (detectedAxis === 'y') {
      expect(Math.abs(gripAfterNodeMove.y - gripBeforeNodeMove.y)).toBeLessThanOrEqual(2);
    }

    const manualPathAfterMove = await edgePath.getAttribute('d');
    expect(manualPathAfterMove).toBeTruthy();

    // 6. Restaura o trajeto automático e verifica identidade, rótulo, cor e contagem.
    await restoreBtn.click();
    await expect.poll(() => edgePath.getAttribute('d')).not.toBe(manualPathAfterMove);

    await expect(allCanvasEdges(page)).toHaveCount(4);
    await expect(signalEdgePath(page)).toHaveCount(1);
    await expect(signalEdgeLabel(page)).toHaveText('sinaliza');
    await expect(panel.getByLabel('Rótulo', { exact: true })).toHaveValue('sinaliza');
    await expect(panel.getByLabel('Código hexadecimal da cor')).toHaveValue(initialColor);
    await expect(panel).toContainText('Cais Velho');
    await expect(panel).toContainText('Farol do Norte');
    await expect(panel.getByRole('radio', { name: 'Ortogonal reto' })).toHaveAttribute(
      'aria-checked',
      'true',
    );

    await waitForSaved(page);
    expect(errors).toEqual([]);
  });
});
