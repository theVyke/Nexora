import { expect, test, type Locator, type Page } from '@playwright/test';

const IDS = {
  dock: 'cais-velho',
  lighthouseCard: 'cartao-farol-do-norte',
  lanternMarket: 'mercado-das-lanternas',
  lastWatch: 'a-ultima-vigilia',
  reefPassage: 'passagem-dos-recifes',
  saltGroup: 'rota-do-sal',
  signalEdge: 'sinaliza',
  marketDockEdge: 'mercado-cais',
  lighthouseWatchEdge: 'farol-vigilia',
} as const;

type Box = {
  x: number;
  y: number;
  width: number;
  height: number;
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

function nodeById(page: Page, id: string): Locator {
  return page.getByTestId(`node-${id}`);
}

function flowNodeById(page: Page, id: string): Locator {
  return page.locator(`.react-flow__node[data-id="${id}"]`);
}

type ResizeHandleDirection = 'se' | 'nw' | 'e' | 'ne' | 'w' | 'n' | 's' | 'sw';

function resizeHandle(page: Page, nodeId: string, direction: ResizeHandleDirection): Locator {
  return flowNodeById(page, nodeId).getByTestId(`resize-${direction}`);
}

function edgePathById(page: Page, id: string): Locator {
  return page.locator(`path[id="${id}"]`);
}

function allCanvasEdges(page: Page): Locator {
  return page.locator('.react-flow__edge');
}

function canvasToolbar(page: Page): Locator {
  return page.getByRole('toolbar', { name: 'Ferramentas do canvas' });
}

function zoomIndicator(page: Page): Locator {
  return page.locator('.nexora-zoom-value, [data-testid="zoom-indicator"]').first();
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
    throw new Error('O elemento não está visível ou não possui caixa delimitadora.');
  }
  return box;
}

async function expectBoxClose(actual: Box, expected: Box, tolerance = 3) {
  expect(Math.abs(actual.x - expected.x)).toBeLessThanOrEqual(tolerance);
  expect(Math.abs(actual.y - expected.y)).toBeLessThanOrEqual(tolerance);
  expect(Math.abs(actual.width - expected.width)).toBeLessThanOrEqual(tolerance);
  expect(Math.abs(actual.height - expected.height)).toBeLessThanOrEqual(tolerance);
}

async function expectLocatorBoxClose(locator: Locator, expected: Box, tolerance = 3) {
  await expect(async () => {
    const actual = await boxOf(locator);
    await expectBoxClose(actual, expected, tolerance);
  }).toPass({ timeout: 5_000 });
}

async function expectLocatorDimensionsClose(
  locator: Locator,
  expected: Pick<Box, 'width' | 'height'>,
  tolerance = 4,
) {
  await expect(async () => {
    const actual = await boxOf(locator);
    expect(Math.abs(actual.width - expected.width)).toBeLessThanOrEqual(tolerance);
    expect(Math.abs(actual.height - expected.height)).toBeLessThanOrEqual(tolerance);
  }).toPass({ timeout: 5_000 });
}

async function panCanvas(page: Page, delta: { x: number; y: number }) {
  const toolbar = canvasToolbar(page);
  const pan = toolbar.getByRole('button', { name: 'Mover vista' });
  await pan.click();
  await expect(pan).toHaveAttribute('aria-pressed', 'true');
  const viewport = page.viewportSize() ?? { width: 1280, height: 720 };
  const startX =
    delta.x < 0 ? Math.min(viewport.width - 120, Math.max(620, 120 - delta.x)) : 620;
  const startY =
    delta.y < 0 ? Math.min(viewport.height - 140, Math.max(140, 140 - delta.y + 40)) : 140;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + delta.x, startY + delta.y, { steps: 6 });
  await page.mouse.up();
  await toolbar.getByRole('button', { name: 'Selecionar' }).click();
  await expect(toolbar.getByRole('button', { name: 'Selecionar' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
}

async function ensureHandleInViewport(page: Page, handle: Locator) {
  const viewport = page.viewportSize();
  if (!viewport) {
    return;
  }

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const handleBox = await boxOf(handle);
    const centerX = handleBox.x + handleBox.width / 2;
    const centerY = handleBox.y + handleBox.height / 2;
    const marginX = 90;
    const marginTop = 90;
    const marginBottom = 110;

    let deltaX = 0;
    let deltaY = 0;

    if (centerX < marginX) {
      deltaX = Math.min(320, viewport.width / 2 - centerX);
    } else if (centerX > viewport.width - marginX) {
      deltaX = Math.max(-320, viewport.width / 2 - centerX);
    }

    if (centerY < marginTop) {
      deltaY = Math.min(280, viewport.height / 2 - centerY);
    } else if (centerY > viewport.height - marginBottom) {
      deltaY = Math.max(-280, viewport.height / 2 - centerY);
    }

    if (deltaX === 0 && deltaY === 0) {
      return;
    }

    await panCanvas(page, { x: deltaX, y: deltaY });
  }
}

async function setZoomPercent(page: Page, targetPercent: number) {
  const indicator = zoomIndicator(page);
  const readPercent = async () => {
    const raw = (await indicator.textContent()) ?? '';
    const parsed = Number.parseInt(raw.replace(/[^\d]/g, ''), 10);
    if (Number.isNaN(parsed)) {
      throw new Error(`Indicador de zoom inválido: "${raw}"`);
    }
    return parsed;
  };

  if (targetPercent === 100) {
    const current = await readPercent();
    if (current !== 100) {
      await indicator.click();
      await expect(indicator).toHaveText('100%');
    }
    return;
  }

  for (let step = 0; step < 20; step += 1) {
    const current = await readPercent();
    if (current === targetPercent) {
      return;
    }
    const buttonName = current < targetPercent ? /Aumentar zoom/i : /Diminuir zoom/i;
    await page.getByRole('button', { name: buttonName }).click();
    await expect.poll(readPercent).not.toBe(current);
  }

  await expect(indicator).toHaveText(`${targetPercent}%`);
}

async function selectCard(page: Page, nodeId: string) {
  const card = nodeById(page, nodeId);
  await expect(card).toBeVisible();
  await card.click({ position: { x: 48, y: 24 } });
  await expect(card).toHaveAttribute('data-selected', 'true');
  await expect(resizeHandle(page, nodeId, 'se')).toBeVisible();
  await expect(resizeHandle(page, nodeId, 'nw')).toBeVisible();
  return card;
}

async function dragResizeHandle(
  page: Page,
  handle: Locator,
  delta: { x: number; y: number },
  options?: {
    steps?: number;
    cancelWithEscape?: boolean;
    onMidDrag?: () => Promise<void>;
  },
) {
  const steps = options?.steps ?? 8;
  const handleBox = await boxOf(handle);
  const startX = handleBox.x + handleBox.width / 2;
  const startY = handleBox.y + handleBox.height / 2;
  const midX = startX + delta.x / 2;
  const midY = startY + delta.y / 2;
  const endX = startX + delta.x;
  const endY = startY + delta.y;

  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(midX, midY, { steps: Math.max(2, Math.floor(steps / 2)) });

  if (options?.onMidDrag) {
    await options.onMidDrag();
  }

  await page.mouse.move(endX, endY, { steps: Math.max(2, Math.ceil(steps / 2)) });

  if (options?.cancelWithEscape) {
    await page.keyboard.press('Escape');
  }

  await page.mouse.up();
}

test.describe('F03.1–F03.3 — Redimensionamento manual de cartões', () => {
  test('mantém o cartão de texto quadrado ao iniciar o arraste com Shift', async ({ page }) => {
    await openPortoDirect(page);
    await panCanvas(page, { x: 360, y: -70 });
    const note = await selectCard(page, IDS.lanternMarket);
    await setZoomPercent(page, 100);
    const before = await boxOf(note);
    const handle = resizeHandle(page, IDS.lanternMarket, 'e');
    const dimensions = page.getByTestId('resize-dimensions');
    const expectSquare = async () => {
      const current = await boxOf(note);
      expect(current.width).toBeGreaterThan(before.width + 10);
      expect(Math.abs(current.width - current.height)).toBeLessThanOrEqual(2);
    };

    await page.keyboard.down('Shift');
    try {
      await dragResizeHandle(page, handle, { x: 80, y: 0 }, {
        onMidDrag: async () => {
          await expect(expectSquare).toPass();
          const { width, height } = await boxOf(note);
          await expect(dimensions).toHaveText(
            new RegExp(`X\\s*${Math.round(width)}\\s*Y\\s*${Math.round(height)}\\s*px`),
          );
        },
      });
    } finally {
      await page.keyboard.up('Shift');
    }
    await expect(expectSquare).toPass();
    await expect(dimensions).toHaveCount(0);
  });

  test('exibe alças na seleção, preserva canto oposto e redimensiona em 100%, 50% e 150%', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await openPortoDirect(page);

    // Centraliza Mercado das Lanternas para garantir margem confortável em 50%, 100% e 150%.
    await panCanvas(page, { x: 360, y: -70 });

    const note = await selectCard(page, IDS.lanternMarket);
    await expect(resizeHandle(page, IDS.lastWatch, 'se')).toHaveCount(0);

    // 100%: arraste pela alça SE preserva o canto superior esquerdo (NW).
    await setZoomPercent(page, 100);
    const before100 = await boxOf(note);
    await dragResizeHandle(page, resizeHandle(page, IDS.lanternMarket, 'se'), { x: 90, y: 60 });
    let afterSe100 = before100;
    await expect(async () => {
      const current = await boxOf(note);
      expect(Math.abs(current.x - before100.x)).toBeLessThanOrEqual(3);
      expect(Math.abs(current.y - before100.y)).toBeLessThanOrEqual(3);
      expect(current.width - before100.width).toBeGreaterThanOrEqual(75);
      expect(current.height - before100.height).toBeGreaterThanOrEqual(45);
      afterSe100 = current;
    }).toPass({ timeout: 5_000 });

    // 100%: arraste pela alça NW preserva o canto inferior direito (SE).
    const beforeNw100 = afterSe100;
    const rightBeforeNw = beforeNw100.x + beforeNw100.width;
    const bottomBeforeNw = beforeNw100.y + beforeNw100.height;

    await dragResizeHandle(page, resizeHandle(page, IDS.lanternMarket, 'nw'), { x: -50, y: -40 });
    await expect(async () => {
      const afterNw100 = await boxOf(note);
      expect(afterNw100.x).toBeLessThan(beforeNw100.x - 35);
      expect(afterNw100.y).toBeLessThan(beforeNw100.y - 25);
      expect(Math.abs(afterNw100.x + afterNw100.width - rightBeforeNw)).toBeLessThanOrEqual(3);
      expect(Math.abs(afterNw100.y + afterNw100.height - bottomBeforeNw)).toBeLessThanOrEqual(3);
    }).toPass({ timeout: 5_000 });

    // 50%: delta na tela corresponde ao dobro em coordenadas do canvas.
    await setZoomPercent(page, 50);
    const before50 = await boxOf(note);
    await dragResizeHandle(page, resizeHandle(page, IDS.lanternMarket, 'se'), { x: 40, y: 30 });
    await expect(async () => {
      const after50 = await boxOf(note);
      expect(Math.abs(after50.x - before50.x)).toBeLessThanOrEqual(3);
      expect(Math.abs(after50.y - before50.y)).toBeLessThanOrEqual(3);
      expect(after50.width - before50.width).toBeGreaterThanOrEqual(30);
      expect(after50.height - before50.height).toBeGreaterThanOrEqual(20);
    }).toPass({ timeout: 5_000 });

    // 150%: arraste em zoom ampliado preserva o canto oposto sem salto de escala.
    await setZoomPercent(page, 150);
    await ensureHandleInViewport(page, resizeHandle(page, IDS.lanternMarket, 'nw'));
    const before150 = await boxOf(note);
    const rightBefore150 = before150.x + before150.width;
    const bottomBefore150 = before150.y + before150.height;

    await dragResizeHandle(page, resizeHandle(page, IDS.lanternMarket, 'nw'), { x: -45, y: -30 });
    await expect(async () => {
      const after150 = await boxOf(note);
      expect(after150.width).toBeGreaterThan(before150.width + 30);
      expect(after150.height).toBeGreaterThan(before150.height + 20);
      expect(Math.abs(after150.x + after150.width - rightBefore150)).toBeLessThanOrEqual(4);
      expect(Math.abs(after150.y + after150.height - bottomBefore150)).toBeLessThanOrEqual(4);
    }).toPass({ timeout: 5_000 });

    expect(errors).toEqual([]);
  });

  test('atualiza a conexão durante o arraste e acompanha a moldura do grupo', async ({ page }) => {
    const errors = trackRuntimeErrors(page);
    await openPortoDirect(page);

    const note = await selectCard(page, IDS.lanternMarket);
    const edge = edgePathById(page, IDS.marketDockEdge);
    const group = page.getByTestId(`group-${IDS.saltGroup}`);
    const initialEdgePath = await edge.getAttribute('d');
    const initialGroupBox = await boxOf(group);
    expect(initialEdgePath).toBeTruthy();

    let midDragEdgePath: string | null = null;
    await dragResizeHandle(
      page,
      resizeHandle(page, IDS.lanternMarket, 'se'),
      { x: 110, y: 80 },
      {
        onMidDrag: async () => {
          await expect.poll(() => edge.getAttribute('d')).not.toBe(initialEdgePath);
          midDragEdgePath = await edge.getAttribute('d');
        },
      },
    );

    expect(midDragEdgePath).toBeTruthy();
    expect(midDragEdgePath).not.toBe(initialEdgePath);
    await expect.poll(() => edge.getAttribute('d')).not.toBe(initialEdgePath);
    await expect(allCanvasEdges(page)).toHaveCount(4);

    // Moldura do grupo continua envolvendo o cartão expandido.
    await expect(async () => {
      const resizedNoteBox = await boxOf(note);
      const resizedGroupBox = await boxOf(group);
      expect(resizedGroupBox.width).toBeGreaterThanOrEqual(initialGroupBox.width);
      expect(resizedGroupBox.x + resizedGroupBox.width).toBeGreaterThanOrEqual(
        resizedNoteBox.x + resizedNoteBox.width - 2,
      );
      expect(resizedGroupBox.y + resizedGroupBox.height).toBeGreaterThanOrEqual(
        resizedNoteBox.y + resizedNoteBox.height - 2,
      );
    }).toPass({ timeout: 5_000 });

    expect(errors).toEqual([]);
  });

  test('consolida o gesto em uma etapa de Desfazer/Refazer e persiste após recarregar', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await openPortoDirect(page);

    const note = await selectCard(page, IDS.lanternMarket);
    const edge = edgePathById(page, IDS.marketDockEdge);
    const undo = page.getByRole('button', { name: 'Desfazer' });
    const redo = page.getByRole('button', { name: 'Refazer' });

    const initialBox = await boxOf(note);
    const initialEdgePath = await edge.getAttribute('d');
    await expect(undo).toBeDisabled();

    await dragResizeHandle(
      page,
      resizeHandle(page, IDS.lanternMarket, 'se'),
      { x: 100, y: 70 },
      { steps: 10 },
    );

    await expect(undo).toBeEnabled();
    let resizedBox = initialBox;
    await expect(async () => {
      const current = await boxOf(note);
      expect(current.width).toBeGreaterThan(initialBox.width + 80);
      expect(current.height).toBeGreaterThan(initialBox.height + 50);
      resizedBox = current;
    }).toPass({ timeout: 5_000 });

    // Uma única etapa de Desfazer restaura dimensões, posição e conexão.
    await undo.click();
    await expectLocatorBoxClose(note, initialBox, 3);
    await expect.poll(() => edge.getAttribute('d')).toBe(initialEdgePath);
    await expect(undo).toBeDisabled();

    // Uma única etapa de Refazer recupera o tamanho aplicado.
    await expect(redo).toBeEnabled();
    await redo.click();
    await expectLocatorBoxClose(note, resizedBox, 3);

    await waitForSaved(page);
    await page.reload();
    await expect(nodeById(page, IDS.lanternMarket)).toBeVisible({ timeout: 15_000 });

    await expectLocatorBoxClose(nodeById(page, IDS.lanternMarket), resizedBox, 3);

    expect(errors).toEqual([]);
  });

  test('cancela redimensionamento em andamento com Escape sem alterar histórico', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await openPortoDirect(page);

    const note = await selectCard(page, IDS.lanternMarket);
    const edge = edgePathById(page, IDS.marketDockEdge);
    const undo = page.getByRole('button', { name: 'Desfazer' });

    const initialBox = await boxOf(note);
    const initialEdgePath = await edge.getAttribute('d');
    await expect(undo).toBeDisabled();

    await dragResizeHandle(
      page,
      resizeHandle(page, IDS.lanternMarket, 'se'),
      { x: 120, y: 90 },
      {
        cancelWithEscape: true,
        onMidDrag: async () => {
          const midBox = await boxOf(note);
          expect(midBox.width).toBeGreaterThan(initialBox.width + 20);
        },
      },
    );

    await expectLocatorBoxClose(note, initialBox, 3);
    await expect.poll(() => edge.getAttribute('d')).toBe(initialEdgePath);
    await expect(undo).toBeDisabled();

    expect(errors).toEqual([]);
  });

  test('redimensiona por entrada numérica acessível, respeita cancelamento e persiste', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await openPortoDirect(page);

    const note = await selectCard(page, IDS.lastWatch);
    const initialBox = await boxOf(note);
    const undo = page.getByRole('button', { name: 'Desfazer' });

    const resizeBtn = page.getByRole('button', { name: /Redimensionar/i });
    await expect(resizeBtn).toBeVisible();
    await resizeBtn.click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    const widthInput = dialog.getByLabel(/Largura/i);
    const heightInput = dialog.getByLabel(/Altura/i);
    const applyButton = dialog.getByRole('button', { name: /Aplicar/i });

    await expect(widthInput).toBeVisible();
    await expect(heightInput).toBeVisible();
    await expect(applyButton).toBeVisible();

    // Cancelar com Escape fecha o diálogo sem alterar dimensões nem registrar histórico.
    await widthInput.fill('420');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expectLocatorBoxClose(note, initialBox, 3);
    await expect(undo).toBeDisabled();

    // Aplicar dimensões numéricas válidas atualiza o cartão em uma etapa.
    await resizeBtn.click();
    await expect(dialog).toBeVisible();
    await widthInput.fill('380');
    await heightInput.fill('240');
    await applyButton.click();

    await expect(dialog).toHaveCount(0);
    let appliedBox = initialBox;
    await expect(async () => {
      const current = await boxOf(note);
      expect(Math.abs(current.width - 380)).toBeLessThanOrEqual(4);
      expect(Math.abs(current.height - 240)).toBeLessThanOrEqual(4);
      appliedBox = current;
    }).toPass({ timeout: 5_000 });

    // Desfazer em um passo volta ao tamanho inicial e Refazer recupera antes de recarregar.
    await undo.click();
    await expectLocatorBoxClose(note, initialBox, 3);
    await expect(undo).toBeDisabled();

    await page.getByRole('button', { name: 'Refazer' }).click();
    await expectLocatorBoxClose(note, appliedBox, 4);

    await waitForSaved(page);
    await page.reload();
    await expect(nodeById(page, IDS.lastWatch)).toBeVisible({ timeout: 15_000 });
    await expectLocatorBoxClose(nodeById(page, IDS.lastWatch), appliedBox, 4);

    expect(errors).toEqual([]);
  });

  test('encolhe uma nota pelo canto e pela borda sem perder texto', async ({ page }) => {
    await openPortoDirect(page);
    const nodeId = IDS.lanternMarket;
    const note = await selectCard(page, nodeId);
    const initial = await boxOf(note);
    const bottom = resizeHandle(page, nodeId, 's');
    await dragResizeHandle(page, bottom, { x: 0, y: 110 });
    await expect(note).toHaveAttribute('data-resizing', 'false');
    const expanded = await boxOf(note);
    expect(expanded.height).toBeGreaterThan(initial.height + 90);

    const corner = resizeHandle(page, nodeId, 'nw');
    // O evento final pode chegar antes de a prévia do canvas mudar de tamanho.
    await corner.evaluate((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      const clientX = x + width / 2;
      const clientY = y + height / 2;
      const pointer = { bubbles: true, cancelable: true, button: 0, pointerId: 77 };
      element.dispatchEvent(new PointerEvent('pointerdown', { ...pointer, clientX, clientY }));
      window.dispatchEvent(new PointerEvent('pointerup', {
        ...pointer,
        clientX: clientX + 32,
        clientY: clientY + 48,
      }));
    });
    await expect.poll(async () => (await boxOf(note)).width).toBeLessThan(expanded.width - 24);
    const shrunk = await boxOf(note);
    expect(shrunk.width).toBeLessThan(expanded.width - 24);
    expect(shrunk.height).toBeLessThan(expanded.height - 40);
    expect(shrunk.y + shrunk.height).toBeCloseTo(expanded.y + expanded.height, 0);

    await dragResizeHandle(page, bottom, { x: 0, y: -36 });
    await expect(note).toHaveAttribute('data-resizing', 'false');
    const reduced = await boxOf(note);
    expect(reduced.height).toBeLessThan(shrunk.height - 28);
    await expect(note).toContainText('Ao cair da tarde, os mercadores acendem uma lanterna');
    await waitForSaved(page);
    await page.reload();
    await expectLocatorBoxClose(note, reduced, 3);
  });

  test('preserva proporção da imagem ao redimensionar Cais Velho', async ({ page }) => {
    const errors = trackRuntimeErrors(page);
    await openPortoDirect(page);

    const dockCard = await selectCard(page, IDS.dock);
    const img = dockCard.locator('img').first();
    const signalEdge = edgePathById(page, IDS.signalEdge);

    await expect(img).toBeVisible();
    const imgBefore = await boxOf(img);
    const cardBefore = await boxOf(dockCard);
    const ratioBefore = imgBefore.width / imgBefore.height;
    const edgeBefore = await signalEdge.getAttribute('d');

    // Arraste intencionalmente desproporcional para validar trava de proporção na mídia.
    await dragResizeHandle(page, resizeHandle(page, IDS.dock, 'se'), { x: 140, y: 15 });

    await expect(async () => {
      const imgAfter = await boxOf(img);
      const cardAfter = await boxOf(dockCard);
      const ratioAfter = imgAfter.width / imgAfter.height;

      expect(cardAfter.width).toBeGreaterThan(cardBefore.width + 60);
      expect(imgAfter.width).toBeGreaterThan(imgBefore.width + 40);
      expect(imgAfter.height).toBeGreaterThan(imgBefore.height + 20);
      expect(Math.abs(ratioAfter - ratioBefore)).toBeLessThanOrEqual(0.08);
    }).toPass({ timeout: 5_000 });
    await expect.poll(() => signalEdge.getAttribute('d')).not.toBe(edgeBefore);

    const enlarged = await boxOf(dockCard);
    const enlargedImage = await boxOf(img);
    await dragResizeHandle(page, resizeHandle(page, IDS.dock, 'se'), { x: -65, y: -35 });
    const reduced = await boxOf(dockCard);
    expect(reduced.width).toBeLessThan(enlarged.width - 50);
    // A legenda pode ganhar linhas quando a largura diminui. Medir a mídia.
    const reducedImage = await boxOf(img);
    expect(reducedImage.height).toBeLessThan(enlargedImage.height - 25);
    expect(Math.abs(reducedImage.width / reducedImage.height - ratioBefore)).toBeLessThanOrEqual(0.08);

    await page.getByRole('button', { name: 'Desfazer' }).click();
    await expectLocatorBoxClose(dockCard, enlarged, 3);
    // Desfazer em uma etapa restaura a imagem e sua proporção original.
    await page.getByRole('button', { name: 'Desfazer' }).click();
    await expectLocatorBoxClose(dockCard, cardBefore, 3);

    expect(errors).toEqual([]);
  });

  test('mantém texto longo legível e intacto ao estreitar, alargar em 50%, 100% e 150% e recarregar nota conectada', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await openPortoDirect(page);

    const note = nodeById(page, IDS.lanternMarket);
    const edge = edgePathById(page, IDS.marketDockEdge);
    const undo = page.getByRole('button', { name: 'Desfazer' });
    const redo = page.getByRole('button', { name: 'Refazer' });
    const longParagraph =
      'As lanternas do cais marcam cada embarcação que atravessa a névoa espessa antes da maré virar. '.repeat(
        6,
      ).trim();

    await note.dblclick();
    const body = page.getByRole('textbox', { name: 'Conteúdo da nota' });
    await expect(body).toBeVisible();
    await body.fill(longParagraph);
    await body.press('Control+Enter');
    await expect(note).toContainText(longParagraph);

    await selectCard(page, IDS.lanternMarket);
    const eastHandle = resizeHandle(page, IDS.lanternMarket, 'e');
    const hasVerticalOverflow = () =>
      note.evaluate((el) => {
        const bodyEl = el.querySelector('.nexora-note-body') ?? el;
        return bodyEl.scrollHeight > bodyEl.clientHeight + 2;
      });

    // 100%: estreita pela alça leste visível e confirma que o texto longo não desaparece nem é cortado.
    await setZoomPercent(page, 100);
    await ensureHandleInViewport(page, eastHandle);
    const beforeResize = await boxOf(note);

    await dragResizeHandle(page, eastHandle, { x: -70, y: 0 });
    let narrowedBox = beforeResize;
    await expect(async () => {
      const current = await boxOf(note);
      expect(current.width).toBeLessThan(beforeResize.width - 30);
      narrowedBox = current;
    }).toPass({ timeout: 5_000 });
    await expect(note).toContainText(longParagraph);
    await expect.poll(hasVerticalOverflow).toBe(false);

    // 100%: alarga pela alça leste visível (evitando a alça SE abaixo da viewport em notas altas).
    await ensureHandleInViewport(page, eastHandle);
    await dragResizeHandle(page, eastHandle, { x: 160, y: 0 });
    let widenedBox = narrowedBox;
    await expect(async () => {
      const current = await boxOf(note);
      expect(current.width).toBeGreaterThan(narrowedBox.width + 120);
      widenedBox = current;
    }).toPass({ timeout: 5_000 });
    await expect(note).toContainText(longParagraph);
    await expect(edge).toBeVisible();

    // 50%: redimensiona nota longa conectada em zoom reduzido preservando texto e conexão.
    await setZoomPercent(page, 50);
    await ensureHandleInViewport(page, eastHandle);
    const before50 = await boxOf(note);
    await dragResizeHandle(page, eastHandle, { x: 40, y: 0 });
    await expect(async () => {
      const after50 = await boxOf(note);
      expect(after50.width).toBeGreaterThan(before50.width + 25);
    }).toPass({ timeout: 5_000 });
    await expect(note).toContainText(longParagraph);
    await expect(edge).toBeVisible();

    // 150%: redimensiona nota longa conectada em zoom ampliado, testa Desfazer/Refazer e integridade do texto.
    await setZoomPercent(page, 150);
    await ensureHandleInViewport(page, eastHandle);
    const before150 = await boxOf(note);
    await dragResizeHandle(page, eastHandle, { x: -45, y: 0 });
    let after150 = before150;
    await expect(async () => {
      const current = await boxOf(note);
      expect(current.width).toBeLessThan(before150.width - 25);
      after150 = current;
    }).toPass({ timeout: 5_000 });
    await expect(note).toContainText(longParagraph);
    await expect.poll(hasVerticalOverflow).toBe(false);

    await expect(undo).toBeEnabled();
    await undo.click();
    await expectLocatorBoxClose(note, before150, 4);

    await expect(redo).toBeEnabled();
    await redo.click();
    await expectLocatorBoxClose(note, after150, 4);

    // Retorna a 100%, aguarda persistência e confirma dimensões, texto longo e conexão após recarregar.
    await setZoomPercent(page, 100);
    let finalBoxAt100 = widenedBox;
    await expect(async () => {
      const current = await boxOf(note);
      expect(Math.abs(current.width - after150.width / 1.5)).toBeLessThanOrEqual(2);
      expect(Math.abs(current.height - after150.height / 1.5)).toBeLessThanOrEqual(2);
      finalBoxAt100 = current;
    }).toPass({ timeout: 5_000 });

    await waitForSaved(page);
    await page.reload();

    const reloadedNote = nodeById(page, IDS.lanternMarket);
    await expect(reloadedNote).toBeVisible({ timeout: 15_000 });
    await setZoomPercent(page, 100);
    await expect(reloadedNote).toContainText(longParagraph);
    await expect(edgePathById(page, IDS.marketDockEdge)).toBeVisible();
    await expectLocatorDimensionsClose(reloadedNote, finalBoxAt100, 4);

    expect(errors).toEqual([]);
  });

  test('NX-01 e NX-04: nota só com título reflete altura manual, undo/redo, recarga e fonte até 100 px', async ({ page }) => {
    const errors = trackRuntimeErrors(page);
    await openPortoDirect(page);

    // Cria nova nota só com título usando a ferramenta de texto no canvas
    const toolbar = canvasToolbar(page);
    await toolbar.getByRole('button', { name: 'Texto' }).click();
    await page.mouse.click(480, 200);

    const titleInput = page.locator('.nexora-note-editor-title');
    await expect(titleInput).toBeVisible({ timeout: 5_000 });
    await titleInput.fill('Título NX-01');
    await page.keyboard.press('Enter');

    const titleOnlyCard = page.locator('.nexora-note-card[data-description-state="absent"]').filter({ hasText: 'Título NX-01' });
    await expect(titleOnlyCard).toBeVisible({ timeout: 5_000 });
    const flowNode = page.locator('.react-flow__node').filter({ has: titleOnlyCard });
    const nodeId = await flowNode.getAttribute('data-id');
    expect(nodeId).toBeTruthy();

    // Seleciona e aumenta a altura manualmente pela alça sul
    await titleOnlyCard.click();
    const initialBox = await boxOf(titleOnlyCard);
    const southHandle = resizeHandle(page, nodeId!, 's');
    await ensureHandleInViewport(page, southHandle);
    await dragResizeHandle(page, southHandle, { x: 0, y: 120 });

    let tallerBox = initialBox;
    await expect(async () => {
      const current = await boxOf(titleOnlyCard);
      expect(current.height).toBeGreaterThan(initialBox.height + 90);
      tallerBox = current;
    }).toPass({ timeout: 5_000 });

    // Desfazer e Refazer preservam a altura visual real da nota só com título
    const undo = page.getByRole('button', { name: 'Desfazer' });
    const redo = page.getByRole('button', { name: 'Refazer' });
    await undo.click();
    await expectLocatorDimensionsClose(titleOnlyCard, initialBox, 4);
    await redo.click();
    await expectLocatorDimensionsClose(titleOnlyCard, tallerBox, 4);

    // NX-04: define tamanho manual de título para 72 px no editor da nota -> Tipografia
    await titleOnlyCard.dblclick();
    const typoTrigger = page.getByRole('button', { name: 'Tipografia' });
    await expect(typoTrigger).toBeVisible();
    await typoTrigger.click();
    const fontRow = page.getByRole('button', { name: /Tamanho do título/i });
    await expect(fontRow).toBeVisible();
    await fontRow.click();

    const customInput = page.getByLabel('Outro tamanho (px)');
    await expect(customInput).toBeVisible();
    await customInput.fill('72');
    await customInput.press('Enter');

    await typoTrigger.click();
    await page.locator('.nexora-note-editor-title').click();
    await page.keyboard.press('Enter');

    const titleEl = titleOnlyCard.locator('.nexora-note-title');
    await expect(titleEl).toHaveCSS('font-size', '72px');

    // Aguarda salvamento e confirma persistência após recarga
    await waitForSaved(page);
    await page.reload();
    const reloadedCard = page.locator('.nexora-note-card[data-description-state="absent"]').filter({ hasText: 'Título NX-01' });
    await expect(reloadedCard).toBeVisible({ timeout: 15_000 });
    await expect(reloadedCard.locator('.nexora-note-title')).toHaveCSS('font-size', '72px');
    const reloadedBox = await boxOf(reloadedCard);
    expect(reloadedBox.height).toBeGreaterThanOrEqual(tallerBox.height - 4);

    expect(errors).toEqual([]);
  });
});
