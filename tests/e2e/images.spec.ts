import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import {
  chromium,
  expect,
  test,
  type BrowserContext,
  type Locator,
  type Page,
} from '@playwright/test';

const TEST_IMAGE_PATH = fileURLToPath(new URL('../../public/cais-velho.jpg', import.meta.url));

type ExportedImageNode = {
  id: string;
  type: string;
  data?: {
    title?: string;
    description?: string;
    assetId?: string;
    pixelWidth?: number;
    pixelHeight?: number;
    detailsVisible?: boolean;
  };
};

type PortableBackup = {
  format: string;
  schemaVersion: number;
  workspace: { name: string };
  canvases: Array<{
    nodes: ExportedImageNode[];
  }>;
  images?: Record<string, unknown> | Array<Record<string, unknown>>;
};

function trackRuntimeErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    // O perfil de teste bloqueia scripts externos injetados pelo antivírus do host.
    if (msg.text().includes('net::ERR_FAILED') && /^https?:\/\/[^/]+\.kaspersky-labs\.com\//.test(msg.location().url)) return;
    if (msg.type() === 'error') {
      errors.push(`console.error: ${msg.text()} ${msg.location().url}`);
    }
  });
  return errors;
}

// Bloqueia requisições externas para validar uso sem internet (servidor local necessário, não PWA).
async function blockExternalRequests(context: BrowserContext) {
  await context.route('**/*', (route) => {
    const url = route.request().url();
    if (
      url.startsWith('http://127.0.0.1') ||
      url.startsWith('http://localhost') ||
      url.startsWith('blob:') ||
      url.startsWith('data:')
    ) {
      return route.continue();
    }
    return route.abort();
  });
}

function openEdgeProfile(profileDir: string, baseURL: string) {
  return chromium.launchPersistentContext(profileDir, {
    channel: 'msedge',
    headless: true,
    baseURL,
    viewport: { width: 1440, height: 900 },
    acceptDownloads: true,
  });
}

function canvasToolbar(page: Page): Locator {
  return page.getByRole('toolbar', { name: 'Ferramentas do canvas' });
}

function breadcrumbNav(page: Page): Locator {
  return page.getByRole('navigation', { name: 'Caminho do canvas' });
}

function imageCards(page: Page): Locator {
  return page.locator('.nexora-image-card');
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

async function triggerImageUpload(
  page: Page,
  point: { x: number; y: number },
  file: { name: string; mimeType: string; buffer: Buffer },
) {
  await canvasToolbar(page).getByRole('button', { name: 'Imagem', exact: true }).click();
  const [fileChooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.locator('.react-flow__pane').click({ position: point }),
  ]);
  await fileChooser.setFiles(file);
}

async function selectImageCard(card: Locator): Promise<Locator> {
  await card.click({ position: { x: 48, y: 48 } });
  await expect(card).toHaveAttribute('data-selected', 'true');
  const bar = card.getByTestId('contextual-bar');
  await expect(bar).toBeVisible();
  return bar;
}

async function expectImageBytesRendered(card: Locator) {
  const img = card.locator('img').first();
  await expect(img).toBeVisible({ timeout: 10_000 });
  await expect
    .poll(() =>
      img.evaluate((el) =>
        el instanceof HTMLImageElement && el.complete ? el.naturalWidth : 0,
      ),
    )
    .toBeGreaterThan(0);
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

test.describe('F05 — Imagens locais, persistência offline e backup portátil', () => {
  test('rejeita arquivo inválido sem criar cartão de imagem', async ({ page }) => {
    const errors = trackRuntimeErrors(page);
    await startProject(page, 'Galeria Validação', 'Quadro');

    await triggerImageUpload(
      page,
      { x: 340, y: 220 },
      {
        name: 'documento.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('conteudo textual nao suportado como imagem', 'utf-8'),
      },
    );

    await expect(imageCards(page)).toHaveCount(0);
    await expect(
      page
        .locator('[role="alert"], [role="status"]')
        .filter({ hasText: /imagem|formato|suportad|inválid|erro/i })
        .first(),
    ).toBeVisible({ timeout: 5_000 });

    expect(errors).toEqual([]);
  });

  test('persiste imagem em perfil Edge, edita metadados, duplica/exclui/desfaz e restaura em perfil limpo', async (
    { baseURL },
    testInfo,
  ) => {
    test.setTimeout(120_000);
    const appBaseURL = baseURL!;
    const photoBytes = await readFile(TEST_IMAGE_PATH);
    const sourceProfileDir = testInfo.outputPath('perfil-origem');
    const cleanProfileDir = testInfo.outputPath('perfil-restauracao');

    const projectName = 'Acervo Fotográfico';
    const canvasName = 'Prancha';
    const editedTitle = 'Cais ao entardecer';
    const editedDescription = 'Registro local em alta resolução para referência visual.';

    // 1. Insere photo.jpg, edita metadados, valida ampliação e salva no perfil persistente do Edge.
    const firstSession = await openEdgeProfile(sourceProfileDir, appBaseURL);
    try {
      await blockExternalRequests(firstSession);
      const page = await firstSession.newPage();
      const errors = trackRuntimeErrors(page);

      await startProject(page, projectName, canvasName);
      await triggerImageUpload(
        page,
        { x: 340, y: 210 },
        { name: 'photo.jpg', mimeType: 'image/jpeg', buffer: photoBytes },
      );

      const card = imageCards(page).first();
      await expect(imageCards(page)).toHaveCount(1, { timeout: 10_000 });
      await expectImageBytesRendered(card);

      // Imagens começam recolhidas. A escolha de exibir os detalhes deve persistir.
      let bar = await selectImageCard(card);
      await bar.getByRole('button', { name: 'Mostrar detalhes' }).click();
      await expect(card).toHaveAttribute('data-details', 'true');
      await card.locator('.nexora-image-details-content').dblclick();

      const editor = card.locator('.nexora-image-editor');
      await expect(editor).toBeVisible();
      await editor.getByRole('textbox', { name: 'Título da imagem' }).fill(editedTitle);
      await editor.getByRole('textbox', { name: 'Detalhes da imagem' }).fill(editedDescription);
      await page.keyboard.press('Control+Enter');
      await expect(editor).toHaveCount(0);

      await expect(card).toContainText(editedTitle);
      await expect(card).toContainText(editedDescription);

      // Abre e fecha a visualização ampliada.
      bar = await selectImageCard(card);
      await bar.getByRole('button', { name: 'Ampliar imagem' }).click();
      const lightbox = page.getByRole('dialog');
      await expect(lightbox).toBeVisible();
      await expectImageBytesRendered(lightbox);
      await page.keyboard.press('Escape');
      await expect(lightbox).toHaveCount(0);

      await waitForSaved(page);
      expect(errors).toEqual([]);
    } finally {
      await firstSession.close();
    }

    // 2. Reabre o mesmo perfil sem rede externa, testa duplicar/excluir/desfazer e exporta o backup.
    let exportedJson = '';
    let exportedFilename = 'acervo-fotografico.json';

    const reopenedSession = await openEdgeProfile(sourceProfileDir, appBaseURL);
    try {
      await blockExternalRequests(reopenedSession);
      const page = await reopenedSession.newPage();
      const errors = trackRuntimeErrors(page);
      await page.emulateMedia({ reducedMotion: 'reduce' });

      await page.goto('/');
      await page.getByRole('link', { name: projectName, exact: true }).click();
      await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: 15_000 });

      const originalCard = imageCards(page).first();
      await expect(imageCards(page)).toHaveCount(1, { timeout: 10_000 });
      await expectImageBytesRendered(originalCard);
      await expect(originalCard).toContainText(editedTitle);
      await expect(originalCard).toContainText(editedDescription);

      // Duplica o cartão e valida renderização de ambas as cópias.
      let bar = await selectImageCard(originalCard);
      await bar.getByRole('button', { name: 'Duplicar cartão' }).click();
      await expect(imageCards(page)).toHaveCount(2);
      await expectImageBytesRendered(imageCards(page).nth(0));
      await expectImageBytesRendered(imageCards(page).nth(1));

      // Exclui uma cópia (com confirmação) e confirma integridade da restante.
      bar = await selectImageCard(imageCards(page).nth(1));
      await bar.getByRole('button', { name: 'Excluir cartão' }).click();
      const confirmDelete = page.getByRole('alertdialog');
      await expect(confirmDelete).toBeVisible();
      await confirmDelete.getByRole('button', { name: 'Excluir cartão' }).click();
      await expect(confirmDelete).toHaveCount(0);
      await expect(imageCards(page)).toHaveCount(1);
      await expectImageBytesRendered(imageCards(page).first());

      // Desfazer restaura a cópia excluída com os bytes disponíveis.
      await page.getByRole('button', { name: 'Desfazer' }).click();
      await expect(imageCards(page)).toHaveCount(2);
      await expectImageBytesRendered(imageCards(page).nth(0));
      await expectImageBytesRendered(imageCards(page).nth(1));

      // Remove a cópia excedente antes da exportação para manter o quadro limpo.
      bar = await selectImageCard(imageCards(page).nth(1));
      await bar.getByRole('button', { name: 'Excluir cartão' }).click();
      await page.getByRole('alertdialog').getByRole('button', { name: 'Excluir cartão' }).click();
      await expect(imageCards(page)).toHaveCount(1);

      await waitForSaved(page);

      // Exporta o projeto pelo Dashboard e valida estrutura portátil com binário.
      await breadcrumbNav(page).getByRole('button', { name: projectName }).click();
      await expect(page).toHaveURL(/\/$/);

      const exportBtn = page.getByRole('button', { name: `Exportar projeto ${projectName}` });
      const [download] = await Promise.all([page.waitForEvent('download'), exportBtn.click()]);
      const downloadPath = await download.path();
      expect(downloadPath).toBeTruthy();

      exportedFilename = download.suggestedFilename();
      exportedJson = await readFile(downloadPath!, 'utf-8');

      const parsed = JSON.parse(exportedJson) as PortableBackup;
      expect(parsed.format).toBe('nexora-workspace-backup');
      const exportedImage = parsed.canvases[0]?.nodes.find((node) => node.type === 'image');
      expect(exportedImage).toBeDefined();
      expect(exportedImage?.data?.assetId).toBeTruthy();
      expect(exportedImage?.data?.title).toBe(editedTitle);
      expect(exportedImage?.data?.description).toBe(editedDescription);
      expect(exportedImage?.data?.pixelWidth).toBeGreaterThan(0);
      expect(exportedImage?.data?.pixelHeight).toBeGreaterThan(0);
      expect(parsed.images).toBeTruthy();

      expect(errors).toEqual([]);
    } finally {
      await reopenedSession.close();
    }

    // 3. Importa o backup em um perfil limpo independente e confirma renderização e metadados.
    const cleanSession = await openEdgeProfile(cleanProfileDir, appBaseURL);
    try {
      await blockExternalRequests(cleanSession);
      const page = await cleanSession.newPage();
      const errors = trackRuntimeErrors(page);
      await page.emulateMedia({ reducedMotion: 'reduce' });

      await page.goto('/');
      await chooseImportFile(page, exportedFilename, exportedJson);

      const importDialog = page.getByRole('dialog', {
        name: 'Importar projeto como nova cópia',
      });
      await expect(importDialog).toBeVisible();
      await importDialog.getByRole('button', { name: 'Importar como cópia' }).click();
      await expect(importDialog).toHaveCount(0);

      await page.getByRole('link', { name: projectName, exact: true }).click();
      await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: 15_000 });

      const restoredCard = imageCards(page).first();
      await expect(imageCards(page)).toHaveCount(1, { timeout: 10_000 });
      await expectImageBytesRendered(restoredCard);
      await expect(restoredCard).toContainText(editedTitle);
      await expect(restoredCard).toContainText(editedDescription);

      expect(errors).toEqual([]);
    } finally {
      await cleanSession.close();
    }
  });

  test('cancela seletor e preserva proporção e prévia do Dashboard', async ({ page }) => {
    const errors = trackRuntimeErrors(page);
    const photoBytes = await readFile(TEST_IMAGE_PATH);
    const projectName = 'Galeria Proporção';
    const canvasName = 'Prancha';

    await startProject(page, projectName, canvasName);

    // 1. Cancelar o seletor de arquivos não cria cartão de imagem.
    await canvasToolbar(page).getByRole('button', { name: 'Imagem', exact: true }).click();
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.locator('.react-flow__pane').click({ position: { x: 320, y: 210 } }),
    ]);
    await chooser.setFiles([]);
    await expect(imageCards(page)).toHaveCount(0);

    // 2. Insere JPEG real pela barra de ferramentas e valida renderização.
    await triggerImageUpload(
      page,
      { x: 340, y: 210 },
      { name: 'cais-velho.jpg', mimeType: 'image/jpeg', buffer: photoBytes },
    );

    const card = imageCards(page).first();
    await expect(imageCards(page)).toHaveCount(1, { timeout: 10_000 });
    await expectImageBytesRendered(card);

    // 3. Redimensiona pela alça SE de forma intencionalmente desproporcional e valida trava de proporção.
    await selectImageCard(card);
    const seHandle = card.getByTestId('resize-se');
    await expect(seHandle).toBeVisible();

    const img = card.locator('img').first();
    const cardBefore = await card.boundingBox();
    const imgBefore = await img.boundingBox();
    const handleBox = await seHandle.boundingBox();
    expect(cardBefore).not.toBeNull();
    expect(imgBefore).not.toBeNull();
    expect(handleBox).not.toBeNull();

    const ratioBefore = imgBefore!.width / imgBefore!.height;
    const startX = handleBox!.x + handleBox!.width / 2;
    const startY = handleBox!.y + handleBox!.height / 2;

    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX + 70, startY + 7, { steps: 4 });
    await page.mouse.move(startX + 140, startY + 15, { steps: 4 });
    await page.mouse.up();

    await expect(async () => {
      const cardAfter = await card.boundingBox();
      const imgAfter = await img.boundingBox();
      expect(cardAfter).not.toBeNull();
      expect(imgAfter).not.toBeNull();
      const ratioAfter = imgAfter!.width / imgAfter!.height;

      expect(cardAfter!.width).toBeGreaterThan(cardBefore!.width + 60);
      expect(imgAfter!.width).toBeGreaterThan(imgBefore!.width + 40);
      expect(imgAfter!.height).toBeGreaterThan(imgBefore!.height + 20);
      expect(Math.abs(ratioAfter - ratioBefore)).toBeLessThanOrEqual(0.08);
    }).toPass({ timeout: 5_000 });

    await waitForSaved(page);

    // 4. Retorna ao Dashboard e valida persistência da imagem enviada como blob na prévia SVG.
    await breadcrumbNav(page).getByRole('button', { name: projectName }).click();
    await expect(page).toHaveURL(/\/$/);

    const previewSvg = page.getByRole('img', { name: `Prévia de ${canvasName}` });
    await expect(previewSvg).toBeVisible({ timeout: 10_000 });
    const previewImage = previewSvg.locator('image').first();
    await expect(previewImage).toBeVisible({ timeout: 10_000 });
    await expect.poll(() => previewImage.getAttribute('href')).toMatch(/^blob:/);

    await page.reload();
    const reloadedPreviewSvg = page.getByRole('img', { name: `Prévia de ${canvasName}` });
    await expect(reloadedPreviewSvg).toBeVisible({ timeout: 10_000 });
    const reloadedPreviewImage = reloadedPreviewSvg.locator('image').first();
    await expect(reloadedPreviewImage).toBeVisible({ timeout: 10_000 });
    await expect.poll(() => reloadedPreviewImage.getAttribute('href')).toMatch(/^blob:/);

    expect(errors).toEqual([]);
  });

  test('NX-21: permite apagar e redigitar percentuais de recorte, valida e preserva recorte ao cancelar com Esc', async ({ page }) => {
    const errors = trackRuntimeErrors(page);
    await startProject(page, 'B2 NX-21 Recorte', 'Canvas');

    await triggerImageUpload(page, { x: 420, y: 260 }, {
      name: 'cais-velho.jpg',
      mimeType: 'image/jpeg',
      buffer: await readFile(TEST_IMAGE_PATH),
    });
    const card = imageCards(page).first();
    await expect(card).toBeVisible({ timeout: 10_000 });
    await card.click();
    await page.getByRole('button', { name: 'Recortar' }).click();

    const dialog = page.getByRole('dialog', { name: 'Recortar imagem' });
    await expect(dialog).toBeVisible();

    const xInput = dialog.getByLabel('Esquerda (%)');
    const yInput = dialog.getByLabel('Topo (%)');
    const widthInput = dialog.getByLabel('Largura (%)');
    const heightInput = dialog.getByLabel('Altura (%)');

    // Apagar largura e altura não insere "1"
    await widthInput.fill('');
    await heightInput.fill('');
    await expect(widthInput).toHaveValue('');
    await expect(heightInput).toHaveValue('');

    // Confirmar vazio mostra alerta sem fechar o diálogo
    await dialog.getByRole('button', { name: 'Aplicar recorte' }).click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await expect(dialog).toBeVisible();

    // Redigitar valores válidos e aplicar
    await xInput.fill('10');
    await yInput.fill('15');
    await widthInput.fill('60');
    await heightInput.fill('55');
    await dialog.getByRole('button', { name: 'Aplicar recorte' }).click();
    await expect(dialog).toBeHidden();

    // Reabrir, apagar novamente, pressionar Esc e confirmar que o recorte anterior foi preservado
    await page.getByRole('button', { name: 'Recortar' }).click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel('Esquerda (%)')).toHaveValue('10');
    await expect(dialog.getByLabel('Topo (%)')).toHaveValue('15');
    await expect(dialog.getByLabel('Largura (%)')).toHaveValue('60');
    await expect(dialog.getByLabel('Altura (%)')).toHaveValue('55');

    await dialog.getByLabel('Largura (%)').fill('');
    await expect(dialog.getByLabel('Largura (%)')).toHaveValue('');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    await page.getByRole('button', { name: 'Recortar' }).click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel('Esquerda (%)')).toHaveValue('10');
    await expect(dialog.getByLabel('Topo (%)')).toHaveValue('15');
    await expect(dialog.getByLabel('Largura (%)')).toHaveValue('60');
    await expect(dialog.getByLabel('Altura (%)')).toHaveValue('55');
    await page.keyboard.press('Escape');

    expect(errors).toEqual([]);
  });
});
