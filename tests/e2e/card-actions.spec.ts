import { expect, test, type Locator, type Page } from '@playwright/test';

const IDS = {
  dock: 'cais-velho',
  lighthouseCard: 'cartao-farol-do-norte',
  lanternMarket: 'mercado-das-lanternas',
  lastWatch: 'a-ultima-vigilia',
  reefPassage: 'passagem-dos-recifes',
  saltMarketEdge: 'sal-mercado',
  marketDockEdge: 'mercado-cais',
} as const;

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

function allCanvasNodes(page: Page): Locator {
  return page.locator('[data-testid^="node-"]');
}

function allCanvasEdges(page: Page): Locator {
  return page.locator('.react-flow__edge');
}

function contextualBar(page: Page): Locator {
  return page.getByTestId('contextual-bar');
}

function deleteCardDialog(page: Page): Locator {
  return page.locator('[role="alertdialog"], [role="dialog"]').filter({
    has: page.getByRole('heading', { name: 'Excluir cartão' }),
  });
}

async function waitForSaved(page: Page) {
  await expect(
    page.getByRole('status').filter({ hasText: 'Salvo localmente' }),
  ).toBeVisible({ timeout: 10_000 });
}

async function openPortoDirect(page: Page) {
  await page.goto('/editor');
  await expect(nodeById(page, IDS.dock)).toBeVisible({ timeout: 15_000 });
}

test.describe('F03.4 — Duplicação e exclusão de cartões', () => {
  test('duplica nota de texto via barra contextual e Ctrl+D e desfaz a criação', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await openPortoDirect(page);

    const originalNote = nodeById(page, IDS.lanternMarket);
    const undoBtn = page.getByRole('button', { name: 'Desfazer' });

    await expect(allCanvasNodes(page)).toHaveCount(6);
    await expect(allCanvasEdges(page)).toHaveCount(4);

    // Duplica pela barra contextual
    await originalNote.click();
    await expect(originalNote).toHaveAttribute('data-selected', 'true');
    await contextualBar(page).getByRole('button', { name: 'Duplicar cartão' }).click();

    await expect(allCanvasNodes(page)).toHaveCount(7);
    await expect(allCanvasEdges(page)).toHaveCount(4);
    await expect(
      allCanvasNodes(page).filter({ hasText: 'Mercado das Lanternas' }),
    ).toHaveCount(2);

    // Desfaz a duplicação pela barra
    await undoBtn.click();
    await expect(allCanvasNodes(page)).toHaveCount(6);
    await expect(
      allCanvasNodes(page).filter({ hasText: 'Mercado das Lanternas' }),
    ).toHaveCount(1);

    // Duplica via atalho Ctrl+D e desfaz novamente
    await originalNote.click();
    await expect(originalNote).toHaveAttribute('data-selected', 'true');
    await page.keyboard.press('Control+d');

    await expect(allCanvasNodes(page)).toHaveCount(7);
    await expect(allCanvasEdges(page)).toHaveCount(4);
    await expect(
      allCanvasNodes(page).filter({ hasText: 'Mercado das Lanternas' }),
    ).toHaveCount(2);

    await undoBtn.click();
    await expect(allCanvasNodes(page)).toHaveCount(6);
    await expect(allCanvasEdges(page)).toHaveCount(4);

    expect(errors).toEqual([]);
  });

  test('confirma exclusão com Delete, permite cancelar e desfazer restaura arestas após recarga', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await openPortoDirect(page);

    const originalNote = nodeById(page, IDS.lanternMarket);
    const dialog = deleteCardDialog(page);
    const undoBtn = page.getByRole('button', { name: 'Desfazer' });

    await originalNote.click();
    await expect(originalNote).toHaveAttribute('data-selected', 'true');
    await page.keyboard.press('Delete');

    // Cancelar preserva o cartão e suas conexões
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByRole('checkbox', { name: /Não perguntar novamente/i }),
    ).not.toBeChecked();
    await dialog.getByRole('button', { name: 'Cancelar', exact: true }).click();

    await expect(dialog).toHaveCount(0);
    await expect(originalNote).toBeVisible();
    await expect(allCanvasNodes(page)).toHaveCount(6);
    await expect(allCanvasEdges(page)).toHaveCount(4);

    // Confirmar exclui o cartão e as 2 arestas ligadas a ele
    await originalNote.click();
    await page.keyboard.press('Delete');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: /^Excluir( cartão)?$/i }).click();

    await expect(dialog).toHaveCount(0);
    await expect(originalNote).toHaveCount(0);
    await expect(allCanvasNodes(page)).toHaveCount(5);
    await expect(allCanvasEdges(page)).toHaveCount(2);

    // Desfazer restaura o cartão e suas arestas originais, persistindo após recarga
    await undoBtn.click();
    await expect(originalNote).toBeVisible();
    await expect(allCanvasNodes(page)).toHaveCount(6);
    await expect(allCanvasEdges(page)).toHaveCount(4);
    await expect(page.locator(`path[id="${IDS.saltMarketEdge}"]`)).toHaveCount(1);
    await expect(page.locator(`path[id="${IDS.marketDockEdge}"]`)).toHaveCount(1);

    await waitForSaved(page);
    await page.reload();

    await expect(originalNote).toBeVisible();
    await expect(allCanvasNodes(page)).toHaveCount(6);
    await expect(allCanvasEdges(page)).toHaveCount(4);
    await expect(page.locator(`path[id="${IDS.saltMarketEdge}"]`)).toHaveCount(1);
    await expect(page.locator(`path[id="${IDS.marketDockEdge}"]`)).toHaveCount(1);

    expect(errors).toEqual([]);
  });

  test('oculta confirmação com Não perguntar novamente e reativa o aviso em Configurações de /demo', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await openPortoDirect(page);

    const dialog = deleteCardDialog(page);

    // Marca "Não perguntar novamente" ao confirmar exclusão da primeira nota
    await nodeById(page, IDS.lastWatch).click();
    await expect(nodeById(page, IDS.lastWatch)).toHaveAttribute('data-selected', 'true');
    await page.keyboard.press('Delete');

    await expect(dialog).toBeVisible();
    const skipCheckbox = dialog.getByRole('checkbox', { name: /Não perguntar novamente/i });
    await skipCheckbox.check();
    await expect(skipCheckbox).toBeChecked();
    await dialog.getByRole('button', { name: /^Excluir( cartão)?$/i }).click();

    await expect(dialog).toHaveCount(0);
    await expect(nodeById(page, IDS.lastWatch)).toHaveCount(0);
    await expect(allCanvasNodes(page)).toHaveCount(5);

    // Próxima exclusão ocorre sem abrir o diálogo
    await nodeById(page, IDS.reefPassage).click();
    await expect(nodeById(page, IDS.reefPassage)).toHaveAttribute('data-selected', 'true');
    await page.keyboard.press('Delete');

    await expect(dialog).toHaveCount(0);
    await expect(nodeById(page, IDS.reefPassage)).toHaveCount(0);
    await expect(allCanvasNodes(page)).toHaveCount(4);
    await waitForSaved(page);

    // Reativa a preferência nas Configurações do Dashboard de demonstração (/demo)
    await page.goto('/demo');
    await expect(page.getByRole('heading', { name: 'Porto das Brumas' })).toBeVisible();
    await expect(page.locator('#dashboard-canvas-path')).toContainText('Mar de Vidro');
    await page.getByRole('button', { name: 'Configurações', exact: true }).click();

    const settingsDialog = page.getByRole('dialog', { name: 'Configurações' });
    await expect(settingsDialog).toBeVisible();
    const confirmCheckbox = settingsDialog.getByRole('checkbox', {
      name: /Confirmar antes de excluir cartões/i,
    });
    await expect(confirmCheckbox).not.toBeChecked();
    await confirmCheckbox.check();
    await expect(confirmCheckbox).toBeChecked();
    await expect(
      settingsDialog.getByRole('status').filter({ hasText: 'Preferência salva.' }),
    ).toBeVisible();
    await settingsDialog.getByRole('button', { name: 'Fechar', exact: true }).click();
    await expect(settingsDialog).toHaveCount(0);

    // Retorna ao editor e confirma que o diálogo voltou a ser exibido
    await openPortoDirect(page);
    await nodeById(page, IDS.lanternMarket).click();
    await expect(nodeById(page, IDS.lanternMarket)).toHaveAttribute('data-selected', 'true');
    await page.keyboard.press('Delete');

    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancelar', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(nodeById(page, IDS.lanternMarket)).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('duplica cartão de imagem e protege subcanvas filho contra exclusão por Delete', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await openPortoDirect(page);

    // Duplica o cartão de imagem Cais Velho
    const dockCard = nodeById(page, IDS.dock);
    await dockCard.click();
    await expect(dockCard).toHaveAttribute('data-selected', 'true');
    await contextualBar(page).getByRole('button', { name: 'Duplicar cartão' }).click();

    await expect(allCanvasNodes(page)).toHaveCount(7);
    await expect(allCanvasEdges(page)).toHaveCount(4);
    await expect(allCanvasNodes(page).filter({ hasText: 'Cais Velho' })).toHaveCount(2);

    await page.getByRole('button', { name: 'Desfazer' }).click();
    await expect(allCanvasNodes(page)).toHaveCount(6);
    await expect(allCanvasNodes(page).filter({ hasText: 'Cais Velho' })).toHaveCount(1);

    // Subcanvas filho Farol do Norte é protegido contra exclusão simples por Delete
    const childSubcanvas = nodeById(page, IDS.lighthouseCard);
    await childSubcanvas.click();
    await expect(childSubcanvas).toHaveAttribute('data-selected', 'true');
    await page.keyboard.press('Delete');

    await expect(deleteCardDialog(page)).toHaveCount(0);
    await expect(childSubcanvas).toBeVisible();
    await expect(allCanvasNodes(page)).toHaveCount(6);
    await expect(allCanvasEdges(page)).toHaveCount(4);

    expect(errors).toEqual([]);
  });
});
