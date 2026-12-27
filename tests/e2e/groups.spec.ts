import { expect, test, type Locator, type Page } from '@playwright/test';

const IDS = {
  dock: 'cais-velho',
  lighthouseCard: 'cartao-farol-do-norte',
  lastWatch: 'a-ultima-vigilia',
  saltGroup: 'rota-do-sal',
  signalEdge: 'sinaliza',
  marketDockEdge: 'mercado-cais',
  lighthouseWatchEdge: 'farol-vigilia',
} as const;

const GROUP_NAME = 'Setor do farol';
const GROUP_COLOR = '#5b7c99';
const GROUP_OPACITY_PERCENT = 12;
const EDITED_WATCH_BODY = 'A luz voltou antes da maré virar e confirmou o sinal do cais.';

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

function flowNodeById(page: Page, id: string): Locator {
  return page.locator(`.react-flow__node[data-id="${id}"]`);
}

function allCanvasNodes(page: Page): Locator {
  return page.locator('[data-testid^="node-"]');
}

function allCanvasEdges(page: Page): Locator {
  return page.locator('.react-flow__edge');
}

function breadcrumbNav(page: Page): Locator {
  return page.getByRole('navigation', { name: 'Caminho do canvas' });
}

function groupControls(page: Page): Locator {
  return page.locator('.nexora-group-controls');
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

async function flowPosition(page: Page, nodeId: string): Promise<Point> {
  const node = flowNodeById(page, nodeId);
  await expect(node).toBeVisible();
  return node.evaluate((el) => {
    const raw = window.getComputedStyle(el).transform;
    if (!raw || raw === 'none') {
      return { x: 0, y: 0 };
    }
    const matrix = new DOMMatrix(raw);
    return { x: matrix.m41, y: matrix.m42 };
  });
}

async function expectFlowPositionClose(
  page: Page,
  nodeId: string,
  expected: Point,
  tolerance = 2,
) {
  await expect(async () => {
    const actual = await flowPosition(page, nodeId);
    expect(Math.abs(actual.x - expected.x)).toBeLessThanOrEqual(tolerance);
    expect(Math.abs(actual.y - expected.y)).toBeLessThanOrEqual(tolerance);
  }).toPass({ timeout: 5_000 });
}

async function setOpacityInput(locator: Locator, percent: number) {
  await expect(locator).toBeVisible();
  const maxAttr = await locator.getAttribute('max');
  const max = maxAttr ? Number.parseFloat(maxAttr) : 100;
  const value = Number.isFinite(max) && max <= 1 ? String(percent / 100) : String(percent);
  await locator.fill(value);
}

test.describe('F06 — Agrupamento de cartões em Porto das Brumas', () => {
  test('agrupa três itens conectados, move o conjunto, desfaz/refaz, edita membro, visita filho, desagrupa e recarrega', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await openPortoDirect(page);

    const dock = nodeById(page, IDS.dock);
    const lighthouse = nodeById(page, IDS.lighthouseCard);
    const lastWatch = nodeById(page, IDS.lastWatch);

    // 1. Seleciona três cartões conectados sem grupo via Shift+clique.
    await dock.click({ position: { x: 48, y: 24 } });
    await lighthouse.click({ modifiers: ['Shift'], position: { x: 48, y: 24 } });
    await lastWatch.click({ modifiers: ['Shift'], position: { x: 48, y: 24 } });

    await expect(dock).toHaveAttribute('data-selected', 'true');
    await expect(lighthouse).toHaveAttribute('data-selected', 'true');
    await expect(lastWatch).toHaveAttribute('data-selected', 'true');

    // 2. Cria o grupo com nome, cor e opacidade.
    const controls = groupControls(page);
    await expect(controls).toBeVisible();
    await controls.getByRole('button', { name: /^Agrupar$/i }).click();

    const nameInput = page.getByLabel(/Nome do grupo/i);
    await expect(nameInput).toBeVisible();
    await nameInput.fill(GROUP_NAME);

    const colorInput = page.getByLabel(/^Cor/i).first();
    await expect(colorInput).toBeVisible();
    await colorInput.fill(GROUP_COLOR);

    await setOpacityInput(page.getByLabel(/Opacidade/i).first(), GROUP_OPACITY_PERCENT);
    await page.getByRole('button', { name: /Criar grupo/i }).click();

    const groupTitle = page.locator('.nexora-group-title', { hasText: GROUP_NAME });
    await expect(groupTitle).toBeVisible();
    await expect(page.locator('.nexora-group-frame')).toHaveCount(2);
    await expect(allCanvasEdges(page)).toHaveCount(4);

    // 3. Registra posições em coordenadas do fluxo e desloca o conjunto pelo título do grupo.
    const dockBefore = await flowPosition(page, IDS.dock);
    const lighthouseBefore = await flowPosition(page, IDS.lighthouseCard);
    const lastWatchBefore = await flowPosition(page, IDS.lastWatch);

    const relLighthouse = {
      x: lighthouseBefore.x - dockBefore.x,
      y: lighthouseBefore.y - dockBefore.y,
    };
    const relLastWatch = {
      x: lastWatchBefore.x - dockBefore.x,
      y: lastWatchBefore.y - dockBefore.y,
    };

    await groupTitle.click();
    const titleBox = await boxOf(groupTitle);
    const startX = titleBox.x + titleBox.width / 2;
    const startY = titleBox.y + titleBox.height / 2;
    const dragDelta = { x: 60, y: 40 };

    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX + 6, startY + 4, { steps: 2 });
    await page.mouse.move(startX + dragDelta.x, startY + dragDelta.y, { steps: 8 });
    await page.mouse.up();

    let dockAfter = dockBefore;
    let lighthouseAfter = lighthouseBefore;
    let lastWatchAfter = lastWatchBefore;

    await expect(async () => {
      const nextDock = await flowPosition(page, IDS.dock);
      const nextLighthouse = await flowPosition(page, IDS.lighthouseCard);
      const nextLastWatch = await flowPosition(page, IDS.lastWatch);

      expect(nextDock.x - dockBefore.x).toBeGreaterThanOrEqual(40);
      expect(nextDock.y - dockBefore.y).toBeGreaterThanOrEqual(25);
      expect(Math.abs(nextLighthouse.x - nextDock.x - relLighthouse.x)).toBeLessThanOrEqual(2);
      expect(Math.abs(nextLighthouse.y - nextDock.y - relLighthouse.y)).toBeLessThanOrEqual(2);
      expect(Math.abs(nextLastWatch.x - nextDock.x - relLastWatch.x)).toBeLessThanOrEqual(2);
      expect(Math.abs(nextLastWatch.y - nextDock.y - relLastWatch.y)).toBeLessThanOrEqual(2);

      dockAfter = nextDock;
      lighthouseAfter = nextLighthouse;
      lastWatchAfter = nextLastWatch;
    }).toPass({ timeout: 5_000 });

    await expect(allCanvasEdges(page)).toHaveCount(4);

    // 4. Desfaz o arraste em uma única etapa e refaz.
    const undo = page.getByRole('button', { name: 'Desfazer' });
    const redo = page.getByRole('button', { name: 'Refazer' });

    await expect(undo).toBeEnabled();
    await undo.click();
    await expectFlowPositionClose(page, IDS.dock, dockBefore);
    await expectFlowPositionClose(page, IDS.lighthouseCard, lighthouseBefore);
    await expectFlowPositionClose(page, IDS.lastWatch, lastWatchBefore);

    await expect(redo).toBeEnabled();
    await redo.click();
    await expectFlowPositionClose(page, IDS.dock, dockAfter);
    await expectFlowPositionClose(page, IDS.lighthouseCard, lighthouseAfter);
    await expectFlowPositionClose(page, IDS.lastWatch, lastWatchAfter);
    await expect(allCanvasEdges(page)).toHaveCount(4);

    // 5. Edita um membro individualmente dentro do grupo.
    await lastWatch.dblclick();
    const noteBody = page.getByRole('textbox', { name: 'Conteúdo da nota' });
    await expect(noteBody).toBeVisible();
    await noteBody.fill(EDITED_WATCH_BODY);
    await noteBody.press('Control+Enter');
    await expect(lastWatch).toContainText(EDITED_WATCH_BODY);

    // 6. Visita o subcanvas filho (Farol do Norte) e retorna sem depender da câmera.
    await lighthouse.dblclick();
    await expect(breadcrumbNav(page).getByText('Farol do Norte')).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(allCanvasNodes(page)).toHaveCount(3);

    await breadcrumbNav(page).getByRole('button', { name: 'Porto das Brumas' }).click();
    await expect(breadcrumbNav(page).getByText('Porto das Brumas')).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(dock).toBeVisible({ timeout: 15_000 });
    await expect(groupTitle).toBeVisible();
    await expectFlowPositionClose(page, IDS.dock, dockAfter);
    await expectFlowPositionClose(page, IDS.lighthouseCard, lighthouseAfter);
    await expectFlowPositionClose(page, IDS.lastWatch, lastWatchAfter);

    // 7. Seleciona o título do grupo e confirma Desagrupar via .nexora-group-controls.
    await groupTitle.click();
    await expect(controls).toBeVisible();
    await controls.getByRole('button', { name: /^Desagrupar$/i }).click();

    const confirmUngroup = controls
      .getByRole('button', { name: /Confirmar/i })
      .or(
        page
          .locator('[role="dialog"], [role="alertdialog"]')
          .getByRole('button', { name: /Confirmar|Desagrupar/i }),
      )
      .first();
    await expect(confirmUngroup).toBeVisible();
    await confirmUngroup.click();

    await expect(groupTitle).toHaveCount(0);
    await expect(page.locator('.nexora-group-frame')).toHaveCount(1);
    await expect(allCanvasNodes(page)).toHaveCount(6);
    await expect(allCanvasEdges(page)).toHaveCount(4);

    // 8. Aguarda gravação, recarrega e confirma posições, conteúdo e conexões preservados.
    await waitForSaved(page);
    await page.reload();
    await expect(dock).toBeVisible({ timeout: 15_000 });

    await expect(allCanvasNodes(page)).toHaveCount(6);
    await expect(allCanvasEdges(page)).toHaveCount(4);
    await expect(page.locator('.nexora-group-frame')).toHaveCount(1);
    await expect(page.getByTestId(`group-${IDS.saltGroup}`)).toContainText('Rota do sal');
    await expect(page.locator('.nexora-group-title', { hasText: GROUP_NAME })).toHaveCount(0);
    await expect(lastWatch).toContainText(EDITED_WATCH_BODY);
    await expect(page.getByTestId(`edge-label-${IDS.signalEdge}`)).toHaveText('sinaliza');
    // Uma linha vertical tem largura geométrica zero, mesmo com traço pintado.
    for (const id of [IDS.signalEdge, IDS.lighthouseWatchEdge, IDS.marketDockEdge]) {
      const path = page.locator(`path[id="${id}"]`);
      await expect(path).toHaveCount(1);
      await expect.poll(() => path.evaluate((el: SVGPathElement) => {
        const style = getComputedStyle(el);
        return style.stroke !== 'none' && style.visibility === 'visible' &&
          el.getClientRects().length > 0 && el.getTotalLength() > 0;
      })).toBe(true);
    }

    await expectFlowPositionClose(page, IDS.dock, dockAfter);
    await expectFlowPositionClose(page, IDS.lighthouseCard, lighthouseAfter);
    await expectFlowPositionClose(page, IDS.lastWatch, lastWatchAfter);

    expect(errors).toEqual([]);
  });
});
