import { expect, test, type Locator, type Page } from '@playwright/test';

const IDS = {
  dock: 'cais-velho',
  lighthouseCard: 'cartao-farol-do-norte',
  saltRef: 'referencia-ilha-do-sal',
  lanternMarket: 'mercado-das-lanternas',
  lastWatch: 'a-ultima-vigilia',
  signalEdge: 'sinaliza',
} as const;

type HandleSide = 'top' | 'right' | 'bottom' | 'left';
type EdgeEnd = 'source' | 'target';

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

const EDGE_DESCRIPTION = 'Sinal noturno do cais.';
const EDGE_COLOR = '#5A81B3';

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

function nodeHandle(page: Page, nodeId: string, side: HandleSide): Locator {
  return page.locator(
    `.react-flow__node[data-id="${nodeId}"] .react-flow__handle[data-handleid="${side}"]`,
  );
}

function reconnectHandle(page: Page, edgeId: string, end: EdgeEnd): Locator {
  return page.getByTestId(`reconnect-${end}-${edgeId}`);
}

function reconnectPreview(page: Page): Locator {
  return page
    .locator('[data-testid^="reconnect-preview-"]')
    .first();
}

function edgePathById(page: Page, id: string): Locator {
  return page.locator(`path[id="${id}"]`);
}

function allCanvasEdges(page: Page): Locator {
  return page.locator('.react-flow__edge');
}

function propertiesPanel(page: Page): Locator {
  return page.getByRole('complementary', { name: 'Propriedades', exact: true });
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

async function selectSignalEdge(page: Page) {
  const label = page.getByTestId(`edge-label-${IDS.signalEdge}`);
  await expect(label).toBeVisible();
  await label.click();
  await expect(label).toHaveAttribute('data-selected', 'true');
  await expect(reconnectHandle(page, IDS.signalEdge, 'source')).toBeVisible();
  await expect(reconnectHandle(page, IDS.signalEdge, 'target')).toBeVisible();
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

async function panePoint(page: Page, offset: Point): Promise<Point> {
  const paneBox = await boxOf(page.locator('.react-flow__pane'));
  return {
    x: paneBox.x + offset.x,
    y: paneBox.y + offset.y,
  };
}

async function expectEndpoints(page: Page, expectedSource: string, expectedTarget: string) {
  const panel = propertiesPanel(page);
  await expect(panel).toBeVisible();
  const endpoints = panel.locator('.nx-rel-endpoint-value');
  await expect(endpoints).toHaveCount(2);
  await expect(endpoints.nth(0)).toHaveText(expectedSource);
  await expect(endpoints.nth(1)).toHaveText(expectedTarget);
}

async function expectSignalMetadata(
  page: Page,
  expected: {
    label: string;
    description: string;
    color: string;
    directionLabel: 'Sem seta' | 'Seta para o destino' | 'Seta para a origem';
  },
) {
  const panel = propertiesPanel(page);
  await expect(page.getByTestId(`edge-label-${IDS.signalEdge}`)).toHaveText(expected.label);
  await expect(panel.getByLabel('Rótulo', { exact: true })).toHaveValue(expected.label);
  await expect(panel.getByLabel('Descrição')).toHaveValue(expected.description);
  await expect(panel.getByLabel('Código hexadecimal da cor')).toHaveValue(expected.color);
  await expect(panel.getByRole('radio', { name: expected.directionLabel })).toHaveAttribute(
    'aria-checked',
    'true',
  );
}

async function dragReconnectToPoint(
  page: Page,
  edgeId: string,
  end: EdgeEnd,
  destination: Point,
  options?: {
    cancelWithEscape?: boolean;
    onBeforeDrop?: () => Promise<void>;
  },
) {
  const handle = reconnectHandle(page, edgeId, end);
  await expect(handle).toBeVisible();
  const start = await centerOf(handle);
  const mid = {
    x: start.x + (destination.x - start.x) / 2,
    y: start.y + (destination.y - start.y) / 2,
  };

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(mid.x, mid.y, { steps: 4 });
  await page.mouse.move(destination.x, destination.y, { steps: 6 });

  if (options?.onBeforeDrop) {
    await options.onBeforeDrop();
  }

  if (options?.cancelWithEscape) {
    await page.keyboard.press('Escape');
  }

  await page.mouse.up();
}

async function dragReconnectToHandle(
  page: Page,
  edgeId: string,
  end: EdgeEnd,
  targetNodeId: string,
  targetSide: HandleSide,
  options?: {
    cancelWithEscape?: boolean;
    onBeforeDrop?: () => Promise<void>;
  },
) {
  const targetPoint = await centerOf(nodeHandle(page, targetNodeId, targetSide));
  await dragReconnectToPoint(page, edgeId, end, targetPoint, options);
}

test.describe('F07.2 — Reconexão de extremidades em Porto das Brumas', () => {
  test('abrir e fechar propriedades da conexão preserva a câmera', async ({ page }) => {
    await openPortoDirect(page);
    const viewport = page.locator('.react-flow__viewport');
    const camera = () => viewport.evaluate((element) => element.getAttribute('transform'));
    const initial = await camera();

    await selectSignalEdge(page);
    await expect(propertiesPanel(page)).toBeVisible();
    expect(await camera()).toBe(initial);

    await propertiesPanel(page).getByRole('button', { name: /fechar/i }).click();
    await expect(propertiesPanel(page)).toBeHidden();
    expect(await camera()).toBe(initial);
  });

  test('reconecta destino e origem com prévia válida, troca lado no mesmo cartão, desfaz e persiste ao recarregar', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await openPortoDirect(page);

    await expect(allCanvasEdges(page)).toHaveCount(4);
    await selectSignalEdge(page);
    await expectEndpoints(page, 'Cais Velho', 'Farol do Norte');

    // Configura metadados para confirmar preservação durante reconexões, desfazer e recarga.
    const panel = propertiesPanel(page);
    const descriptionInput = panel.getByLabel('Descrição');
    await descriptionInput.fill(EDGE_DESCRIPTION);
    await descriptionInput.blur();

    const colorInput = panel.getByLabel('Código hexadecimal da cor');
    const signal = edgePathById(page, IDS.signalEdge);
    await colorInput.fill(EDGE_COLOR);
    await expect(signal).toHaveCSS('stroke', 'rgb(90, 129, 179)');
    await expect(panel).toBeVisible();
    await colorInput.press('Escape');
    await expect(colorInput).toHaveValue('#878783');
    await expect(signal).toHaveCSS('stroke', 'rgb(239, 78, 3)');
    await colorInput.fill(EDGE_COLOR);
    await expect(signal).toHaveCSS('stroke', 'rgb(90, 129, 179)');
    await colorInput.press('Tab');
    await expect(signal).toHaveCSS('stroke', 'rgb(90, 129, 179)');
    await panel.getByLabel('Rótulo', { exact: true }).focus();
    await expect(signal).toHaveCSS('stroke', 'rgb(239, 78, 3)');

    await panel.getByRole('radio', { name: 'Seta para a origem' }).click();
    await expectEndpoints(page, 'Cais Velho', 'Farol do Norte');

    const expectedMetadata = {
      label: 'sinaliza',
      description: EDGE_DESCRIPTION,
      color: EDGE_COLOR,
      directionLabel: 'Seta para a origem' as const,
    };
    await expectSignalMetadata(page, expectedMetadata);

    const signalPath = edgePathById(page, IDS.signalEdge);
    const initialPathD = await signalPath.getAttribute('d');
    expect(initialPathD).toBeTruthy();

    // 1. Mudança de lado no mesmo cartão (Cais Velho: right -> bottom) com prévia válida.
    await dragReconnectToHandle(page, IDS.signalEdge, 'source', IDS.dock, 'bottom', {
      onBeforeDrop: async () => {
        const preview = reconnectPreview(page);
        await expect(preview).toBeVisible();
        await expect(preview).toHaveAttribute('data-valid', 'true');
      },
    });

    await expect(reconnectPreview(page)).toHaveCount(0);
    await expect(allCanvasEdges(page)).toHaveCount(4);
    await expectEndpoints(page, 'Cais Velho', 'Farol do Norte');
    await expect.poll(() => signalPath.getAttribute('d')).not.toBe(initialPathD);
    await expectSignalMetadata(page, expectedMetadata);

    // 2. Reconexão da extremidade de destino (Farol do Norte -> A última vigília).
    await dragReconnectToHandle(page, IDS.signalEdge, 'target', IDS.lastWatch, 'left', {
      onBeforeDrop: async () => {
        const preview = reconnectPreview(page);
        await expect(preview).toBeVisible();
        await expect(preview).toHaveAttribute('data-valid', 'true');
      },
    });

    await expect(reconnectPreview(page)).toHaveCount(0);
    await expect(allCanvasEdges(page)).toHaveCount(4);
    await expectEndpoints(page, 'Cais Velho', 'A última vigília');
    await expectSignalMetadata(page, expectedMetadata);
    const afterTargetReconnectD = await signalPath.getAttribute('d');
    expect(afterTargetReconnectD).toBeTruthy();

    // 3. Reconexão da extremidade de origem (Cais Velho -> Ilha do Sal).
    await dragReconnectToHandle(page, IDS.signalEdge, 'source', IDS.saltRef, 'right', {
      onBeforeDrop: async () => {
        const preview = reconnectPreview(page);
        await expect(preview).toBeVisible();
        await expect(preview).toHaveAttribute('data-valid', 'true');
      },
    });

    await expect(reconnectPreview(page)).toHaveCount(0);
    await expect(allCanvasEdges(page)).toHaveCount(4);
    await expectEndpoints(page, 'Ilha do Sal', 'A última vigília');
    await expectSignalMetadata(page, expectedMetadata);

    // 4. Desfazer reverte a reconexão da origem em uma etapa preservando a reconexão anterior.
    await page.getByRole('button', { name: 'Desfazer' }).click();
    await expect(allCanvasEdges(page)).toHaveCount(4);
    await expectEndpoints(page, 'Cais Velho', 'A última vigília');
    await expect.poll(() => signalPath.getAttribute('d')).toBe(afterTargetReconnectD);
    await expectSignalMetadata(page, expectedMetadata);

    // 5. Persistência após recarga da página.
    await waitForSaved(page);
    await page.reload();
    await expect(nodeById(page, IDS.dock)).toBeVisible({ timeout: 15_000 });
    await expect(allCanvasEdges(page)).toHaveCount(4);

    await selectSignalEdge(page);
    await expectEndpoints(page, 'Cais Velho', 'A última vigília');
    await expectSignalMetadata(page, expectedMetadata);
    await expect(edgePathById(page, IDS.signalEdge)).toHaveAttribute(
      'd',
      afterTargetReconnectD!,
    );

    expect(errors).toEqual([]);
  });

  test('cancela com Esc e bloqueia soltura em área em branco, autoenlace e pares duplicados sem ordem', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await openPortoDirect(page);

    await expect(allCanvasEdges(page)).toHaveCount(4);
    await selectSignalEdge(page);
    await expectEndpoints(page, 'Cais Velho', 'Farol do Norte');

    const signalPath = edgePathById(page, IDS.signalEdge);
    const originalPathD = await signalPath.getAttribute('d');
    expect(originalPathD).toBeTruthy();

    // 1. Cancelamento com Esc descarta a prévia sem alterar a ligação.
    await dragReconnectToHandle(page, IDS.signalEdge, 'target', IDS.lastWatch, 'left', {
      cancelWithEscape: true,
      onBeforeDrop: async () => {
        await expect(reconnectPreview(page)).toBeVisible();
      },
    });

    await expect(reconnectPreview(page)).toHaveCount(0);
    await expect(allCanvasEdges(page)).toHaveCount(4);
    await expectEndpoints(page, 'Cais Velho', 'Farol do Norte');
    await expect(signalPath).toHaveAttribute('d', originalPathD!);

    // 2. Soltura inválida em área em branco do quadro.
    const blankPoint = await panePoint(page, { x: 640, y: 120 });
    await dragReconnectToPoint(page, IDS.signalEdge, 'target', blankPoint);

    await expect(reconnectPreview(page)).toHaveCount(0);
    await expect(allCanvasEdges(page)).toHaveCount(4);
    await expectEndpoints(page, 'Cais Velho', 'Farol do Norte');
    await expect(signalPath).toHaveAttribute('d', originalPathD!);

    // 3. Autoenlace bloqueado (destino arrastado para a própria origem Cais Velho).
    await dragReconnectToHandle(page, IDS.signalEdge, 'target', IDS.dock, 'top');

    await expect(reconnectPreview(page)).toHaveCount(0);
    await expect(allCanvasEdges(page)).toHaveCount(4);
    await expectEndpoints(page, 'Cais Velho', 'Farol do Norte');
    await expect(signalPath).toHaveAttribute('d', originalPathD!);

    // 4. Par não ordenado duplicado no destino: mercado-cais já liga Mercado das Lanternas -> Cais Velho.
    await dragReconnectToHandle(page, IDS.signalEdge, 'target', IDS.lanternMarket, 'right');

    await expect(reconnectPreview(page)).toHaveCount(0);
    await expect(allCanvasEdges(page)).toHaveCount(4);
    await expectEndpoints(page, 'Cais Velho', 'Farol do Norte');
    await expect(signalPath).toHaveAttribute('d', originalPathD!);

    // 5. Par não ordenado duplicado na origem: farol-vigilia já liga Farol do Norte -> A última vigília.
    await dragReconnectToHandle(page, IDS.signalEdge, 'source', IDS.lastWatch, 'left');

    await expect(reconnectPreview(page)).toHaveCount(0);
    await expect(allCanvasEdges(page)).toHaveCount(4);
    await expectEndpoints(page, 'Cais Velho', 'Farol do Norte');
    await expect(signalPath).toHaveAttribute('d', originalPathD!);

    // Nenhuma tentativa cancelada ou inválida polui o histórico nem altera metadados.
    await expect(page.getByTestId(`edge-label-${IDS.signalEdge}`)).toHaveText('sinaliza');
    await expect(page.getByRole('button', { name: 'Desfazer' })).toBeDisabled();

    expect(errors).toEqual([]);
  });
});
